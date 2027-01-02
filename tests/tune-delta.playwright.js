// node tests/tune-delta.playwright.js URL chromium|webkit
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {chromium, webkit} = require("playwright");
const CS = require("../core");

const deck = require("./fixtures/scryfall_deck.json").data;
const picks = require("./fixtures/scryfall_recs.json").data.filter(card =>
  !deck.some(owned => owned.name === card.name) && !card.type_line.includes("Land") &&
  !card.name.includes("//") && card.color_identity.every(color => "WBR".includes(color))
).slice(0, 20);

function fixture(number, name, oracle_text, cmc) {
  const id = "00000000-0000-4000-8000-00000000000" + number;
  return {id, oracle_id: id, set: "tst", collector_number: String(number), name, oracle_text, cmc, type_line: "Instant",
    color_identity: [], legalities: {commander: "legal"}};
}
const selfOnly = "Destroy target creature you control.";
const noRole = fixture(1, "Fixture No Identified Role", selfOnly, 2);
const noMana = fixture(2, "Fixture Unknown Mana Value", selfOnly);
const noRules = fixture(3, "Fixture Missing Rules", undefined, 2);
const reducer = {...fixture(4, "Fixture Spell Discount", "Black spells you cast cost {1} less to cast.", 2),
  type_line:"Artifact", layout:"normal", mana_cost:"{2}"};
const cards = [...deck, ...picks, noRole, noMana, noRules, reducer];
const original = fs.readFileSync(path.join(__dirname, "fixtures/zurgo_export.txt"), "utf8").trim();
const [commander, ...library] = original.split(/\r?\n/);
const manualList = ["Commander", commander, "Deck", ...library].join("\n")
  .replace(/^1 Deathgreeter .*$/m, "1 " + noRules.name)
  .replace(/^1 Mace of the Valiant .*$/m, "1 " + noMana.name);
const art = '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#574c62"/></svg>';
const [address, engine] = process.argv.slice(2);
const url = new URL(address);

async function run(browser, width, height, manual) {
  const mobile = width < 900;
  const list = manual ? manualList : original;
  const context = await browser.newContext({viewport: {width, height}, isMobile: mobile, hasTouch: mobile,
    colorScheme: width === 390 || width === 1363 ? "light" : "dark", serviceWorkers: "block",
    reducedMotion: "reduce"});
  await context.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    value: {writeText: async text => { window.copied = text; }}
  }));
  const errors = [];
  await context.route("**/*", route => {
    const request = route.request();
    const target = new URL(request.url());
    if (target.origin === url.origin && request.method() === "GET") return route.continue();
    if (target.hostname === "json.edhrec.com") return route.fulfill({status: 503, json: {}});
    if (target.hostname === "iconick42.github.io") return route.fulfill({json: {}});
    if (target.hostname === "cards.scryfall.io") return route.fulfill({contentType: "image/svg+xml", body: art});
    if (target.hostname === "api.scryfall.com") {
      if (target.pathname === "/cards/named") {
        const card = cards.find(entry => entry.name === target.searchParams.get("exact"));
        return card ? route.fulfill({json: card}) : route.fulfill({status: 404, json: {}});
      }
      const ids = request.postDataJSON()?.identifiers;
      const data = ids ? ids.map(id => cards.find(card => id.id === card.id || id.name === card.name ||
        id.name === card.name.split(" // ")[0] || (id.set && id.set === card.set && id.collector_number === card.collector_number)
      )).filter(Boolean) : picks;
      return route.fulfill({json: {data, has_more: false}});
    }
    errors.push("Unexpected request to " + target.hostname);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", error => errors.push(error.message));
  const view = page.locator("#tuneView");
  const button = name => view.getByRole("button", {name, exact: true});
  const press = selector => {
    const locator = typeof selector === "string" ? page.locator(selector) : selector;
    return mobile ? locator.tap() : locator.click();
  };
  const mode = name => press((mobile ? "#tab" : "#mode") + name);
  const roles = view.locator(".comparison-functions");
  const details = view.locator(".comparison-more");
  const summary = details.locator("summary");
  const makeSwap = view.locator(".tune-swap:not([aria-disabled=true])");
  const exportList = async () => {
    if (mobile) await mode("Deck");
    await press("#sideTabDeck");
    await page.evaluate(() => { window.copied = null; });
    await press("#copyDeckBtn");
    await page.waitForFunction(() => window.copied);
    return page.evaluate(() => window.copied.trim());
  };
  const stateKey = "cs:" + CS.deckKey(CS.deckId("Zurgo Stormrender", CS.parseExport(list).cards));
  const state = () => page.evaluate(key => localStorage.getItem(key), stateKey);
  const count = async () => assert.equal(await page.locator("#deckTotal").textContent(), "100");
  const shot = async label => {
    if (!process.env.SCREENSHOT_DIR) return;
    const filename = `${engine}-${width}-${manual ? "manual" : "ordinary"}-${label}.png`;
    await page.screenshot({path: path.join(process.env.SCREENSHOT_DIR, filename)});
  };

  async function checkSummary(names, differences, mana) {
    await view.locator(".tune-delta").waitFor();
    await makeSwap.waitFor();
    assert.deepEqual(await view.locator(".comparison-names h3").allInnerTexts(), names);
    assert.deepEqual(await view.locator(".tune-delta > span").allInnerTexts(), differences);
    assert.deepEqual(await view.locator(".tune-delta-mana").allInnerTexts(), mana ? [mana] : []);
    assert.equal(await view.locator(".comparison-caveat").innerText(), "This swap isn’t a proven upgrade.");
    assert.equal(await roles.count(), 1);
    assert.equal(await roles.isVisible(), true);
    assert.ok(await details.count() <= 1);
    if(await details.count()) assert.equal(await details.getAttribute("open"), null);
    assert.equal(await details.locator("[data-function-key],.tune-delta-mana").count(),0);
    if(mana && await details.count()) assert.ok(!(await details.textContent()).includes(mana),"No duplicated mana value in details");
    const overflow = await view.locator(".comparison").evaluate(comparison => {
      const elements = [document.documentElement, comparison, ...comparison.querySelectorAll(
        ".comparison-names h3, .tune-delta, .tune-delta > span, .tune-delta-mana, .tune-actions button"
      )];
      return elements.filter(el => el.scrollWidth > el.clientWidth + 1 ||
        el.getBoundingClientRect().right > innerWidth + 1).map(el => el.className);
    });
    assert.deepEqual(overflow, []);
    await count();
  }

  async function checkControls() {
    const back = view.locator(".tune-back");
    await makeSwap.waitFor();
    await back.focus();
    await page.keyboard.press("Tab");
    assert.equal(await makeSwap.evaluate(el => el === document.activeElement), true);
    for (const control of [back, makeSwap, ...(await view.locator(".comparison-card-controls button").all()), ...(await summary.count()?[summary]:[])]) {
      await control.evaluate(el => el.scrollIntoView({block: "center", behavior: "instant"}));
      assert.equal(await control.evaluate(el => {
        const {left, top, right, bottom, width, height} = el.getBoundingClientRect();
        return width >= 44 && height >= 44 && top >= 0 && bottom <= innerHeight &&
          [[left + 5, top + 5], [right - 5, bottom - 5]].every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
      }), true, "Control is an unobstructed touch target");
      if (control === makeSwap) await shot("actions");
    }
    if(await summary.count()) {
      await summary.focus();
      await page.keyboard.press("Enter");
      assert.notEqual(await details.getAttribute("open"), null, "Keyboard opens unique comparison details");
      assert.equal(await summary.evaluate(el => el === document.activeElement), true);
    }
  }

  async function chooseOutgoing(name) {
    await page.locator("#whatOutCutSearch").fill(name);
    await press(page.locator("#whatOutChoices .what-row").filter({hasText: name}));
  }

  try {
    await page.goto(url.href, {waitUntil: "domcontentloaded"});
    await page.locator("#exportText").fill(list);
    await press("#loadBtn");
    await page.locator("#planSkipBtn:visible, #stage .card:visible").first().waitFor();
    if (await page.locator("#planSkipBtn").isVisible()) await press("#planSkipBtn");
    const initialExport = await exportList();
    const initialState = await state();
    await mode("Tune");
    if (manual) {
      await press(button("Compare a Specific Card"));
      await page.locator("#whatOutFind").fill(reducer.name);
      await press(button("Look Up Full Name"));
      await chooseOutgoing("Arcane Signet");
      await checkSummary([reducer.name,"Arcane Signet"],
        ["Add · Black spells you cast cost {1} less to cast.",
          "Remove · Taps for one mana of any color in your commander's color identity."]);
      assert.equal(await state(), initialState);
      await shot("different-mana-functions");
      await press(button("Change Card to Add"));
      await page.locator("#whatOutFind").fill("Will of the Mardu");
      await press(page.locator("#whatOutFindMatches .what-row").filter({hasText: "Will of the Mardu"}));
      await chooseOutgoing("Dawn Charm");
      await checkSummary(["Will of the Mardu", "Dawn Charm"],
        ["Gain · Possible Plan Synergy, Removal, and more", "Give up · Counterspell"], "Mana value goes from 2 to 3.");
      await shot("summary");
      if(await summary.count())assert.equal(await summary.innerText(), "Comparison Details");
      await checkControls();
      assert.deepEqual(await roles.locator("#whatFunctionsIn .tune-role-tag").allInnerTexts(),
        ["Possible Plan Synergy", "Removal", "Sacrifice Synergy"]);
      assert.deepEqual(await roles.locator("#whatFunctionsOut .tune-role-tag").allInnerTexts(), ["Counterspell"]);
      await shot("details");
      await press(button("Change Card to Remove"));
      await chooseOutgoing("Stadium Headliner");
      const same = ["Same identified roles. Check each card’s rules for how it fills them."];
      await checkSummary(["Will of the Mardu", "Stadium Headliner"], same, "Mana value goes from 1 to 3.");
      await press(button("Change Card to Add"));
      await page.locator("#whatOutFind").fill(noRole.name);
      await press(button("Look Up Full Name"));
      await page.locator("#whatOutCutSearch").waitFor();
      await page.locator("#whatOutCutSearch").fill(noRules.name);
      const missing = page.locator("#whatOutChoices .what-row").filter({hasText: noRules.name});
      await missing.waitFor();
      assert.equal(await missing.isDisabled(), true);
      assert.match(await missing.innerText(), /Rules text or color identity is missing/);
      await chooseOutgoing("Stadium Headliner");
      await checkSummary([noRole.name, "Stadium Headliner"], ["Give up · Possible Plan Synergy, Removal, and more"],
        "Mana value goes from 1 to 2.");
      assert.deepEqual(await roles.locator("#whatFunctionsOut .tune-role-tag").allInnerTexts(),
        ["Possible Plan Synergy", "Removal", "Sacrifice Synergy"]);
      await press(button("Change Card to Remove"));
      await chooseOutgoing(noMana.name);
      await checkSummary([noRole.name, noMana.name], ["This comparison found no clear difference in card roles."]);
      await press(view.locator(".tune-back"));
    } else {
      const compare = ".tune-compare-open:not([aria-disabled=true])";
      const names = ["Kor, Cause of Vengeance", "Trouble in Pairs"];
      await press(compare);
      await checkSummary(names, ["Gain · Possible Plan Synergy, Pays Off Going Wide"]);
      await shot("summary");
      await checkControls();
      assert.deepEqual(await roles.locator("section").first().locator(".tune-role-tag").allInnerTexts(),
        ["Possible Plan Synergy", "Card Draw / Access", "Pays Off Going Wide"]);
      await shot("details");
      await press(view.locator(".tune-back"));
      await page.locator(compare).waitFor();
      assert.equal(await page.locator(".tune-delta").count(), 0);
      assert.equal(await state(), initialState);
      assert.equal(await exportList(), initialExport);
      await mode("Tune");
      await press(compare);
      await checkSummary(names, ["Gain · Possible Plan Synergy, Pays Off Going Wide"]);
      await press(makeSwap);
      await count();
      const updated = await exportList();
      assert.ok(updated.includes(names[0]) && !updated.includes(names[1]));
      await mode("Tune");
      await press(view.locator(".undo-pair"));
    }
    await count();
    assert.equal(await exportList(), initialExport);
    if (manual) assert.equal(await state(), initialState);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({engine, width, height, route: manual ? "manual" : "ordinary",
      exactExport: true, swapUndo: !manual, mainArt: "placeholder", sources: "fixtures only"}));
  } finally {
    await context.close();
  }
}

(async () => {
  assert.ok(["chromium", "webkit"].includes(engine), "Provide chromium or webkit");
  const browser = await (engine === "webkit" ? webkit : chromium).launch();
  try {
    const views = engine === "webkit" ? [[320, 568], [390, 844], [440, 956]] : [[390, 844], [1363, 900]];
    for (const [width, height] of views) {
      await run(browser, width, height, false);
      await run(browser, width, height, true);
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
