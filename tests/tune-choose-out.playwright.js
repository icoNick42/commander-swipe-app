// node tests/tune-choose-out.playwright.js URL [webkit|chromium]
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require("playwright");

const url = new URL(process.argv[2]);
const apple = process.argv[3] === "webkit";
const deck = require("./fixtures/scryfall_deck.json").data;
const incoming = require("./fixtures/scryfall_recs.json").data.filter(card =>
  !deck.some(owned => owned.name === card.name) && !card.type_line.includes("Land") &&
  !card.name.includes("//") && card.color_identity.every(color => "WBR".includes(color))
).slice(0, 32);
const cardviews = incoming.map(({ id, name }) => ({ id, name, num_decks: 30, potential_decks: 100, synergy: 0.1 }));
const cards = [...deck, ...incoming];
const list = fs.readFileSync(path.join(__dirname, "fixtures/zurgo_export.txt"), "utf8");

async function actualTarget(locator) {
  const result = await locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    const view = visualViewport;
    // Include the corners so a fixed bar clipping the bottom of a control fails.
    const points = [[r.left + 5, r.top + 5], [r.right - 5, r.bottom - 5],
      [r.left + r.width / 2, r.top + r.height / 2]];
    return {
      top: r.top, bottom: r.bottom, height: r.height, width: r.width,
      inside: r.top >= view.offsetTop && r.bottom <= view.offsetTop + view.height &&
        r.left >= view.offsetLeft && r.right <= view.offsetLeft + view.width,
      hits: points.every(([x, y]) => el.contains(document.elementFromPoint(x, y)))
    };
  });
  assert(result.inside && result.hits && result.height >= 44 && result.width >= 44, JSON.stringify(result));
  return result;
}

async function run(browser, width, height) {
  const mobile = width < 900;
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
    serviceWorkers: "block", reducedMotion: "reduce"
  });
  await context.route("**/*", route => {
    const request = route.request();
    const u = new URL(request.url());
    if (u.origin === url.origin) return route.continue();
    if (u.hostname === "json.edhrec.com")
      return route.fulfill({ json: { container: { json_dict: { cardlists: [{ tag: "top", cardviews }] } } } });
    if (u.hostname === "iconick42.github.io") return route.fulfill({ json: {} });
    if (u.hostname === "api.scryfall.com") {
      const ids = request.postDataJSON()?.identifiers;
      const data = ids ? ids.map(x => cards.find(c => c.id === x.id || c.name === x.name ||
        c.name.split(" // ")[0] === x.name || (c.set === x.set && c.collector_number === x.collector_number)))
        .filter(Boolean) : incoming;
      return route.fulfill({ json: { data, has_more: false } });
    }
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  const button = name => page.getByRole("button", { name, exact: true });
  const tap = async (locator, align = true) => {
    if (align) await locator.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    // A newly redrawn button can show the app's explicit anti-double-tap wait.
    // Use the actual displayed target, not Playwright auto-scroll onto the prior tap.
    const handle=await locator.elementHandle();
    await page.waitForFunction(el=>{const r=el.getBoundingClientRect();return el.isConnected&&!el.disabled&&el.getAttribute("aria-disabled")!=="true"&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));},handle);
    const target=await locator.boundingBox();
    if (mobile) await page.touchscreen.tap(target.x+target.width/2,target.y+target.height/2);
    else await page.mouse.click(target.x+target.width/2,target.y+target.height/2);
  };
  const firstChoice = () => page.locator("#whatOutChoices .what-gallery-card:enabled").first();
  const state = async () => page.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith("cs:") && !k.includes("ui"))));
  const pairNames=async()=>page.locator(".comparison-names h3").allInnerTexts();
  const shot=async kind=>{if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR, (apple?"webkit":"chromium")+"-"+width+"-"+kind+".png")});};
  const center=async l=>l.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
  const picker = async () => {
    await page.locator("#whatOutCutSearch").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), "whatOutTitle");
    const searchBox=page.getByRole("searchbox", {name:"Card to remove"});
    await center(searchBox);const search=await actualTarget(searchBox);
    await center(firstChoice());const first=await actualTarget(firstChoice());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= visualViewport.width + 1));
    if (mobile) await actualTarget(page.locator("#tabTune"));
    return { search, first };
  };
  try {
    await page.goto(url.href);
    await page.locator("#exportText").fill(list);
    await tap(page.locator("#loadBtn"));
    await page.waitForFunction(() => document.querySelector("#deckTotal")?.textContent.trim() === "100");
    if (await page.locator("#planSkipBtn").isVisible()) await tap(page.locator("#planSkipBtn"));
    await tap(page.locator(mobile ? "#tabTune" : "#modeTune"));
    const compare = page.locator(".tune-compare-open");
    await compare.waitFor();
    await page.waitForFunction(() => document.querySelector(".tune-compare-open")?.getAttribute("aria-disabled") !== "true");
    const tags = await page.locator(".tune-discover .tune-in .tune-role-tag").allTextContents();
    await tap(compare);
    const change = page.locator(".tune-alt-out");
    await change.waitFor();
    const incomingName = await page.locator(".tune-in .tune-name").innerText();
    const originalPair=await pairNames(), originalState=await state();
    await shot("suggested-compare");
    await tap(change);
    const initial = await picker();
    await shot("alternate-gallery");
    assert.equal(await page.locator(".what-picker-in strong").innerText(), incomingName);
    assert.equal(await page.locator(".what-picker-in small").innerText(), "Add");
    assert.deepEqual(await page.locator("#whatFunctionsIn .tune-role-tag").allTextContents(), tags);
    assert.equal(await page.locator(".what-swap").count(), 0);
    assert.equal(await page.locator(".what-current-out strong").innerText(),originalPair[1]);
    assert.equal(await page.locator("#whatOutChoices .what-gallery-card").count(),8);
    assert.ok(await page.locator("#whatOutChoices .what-gallery-card .choice-card-face").count()===8);
    await tap(button("Show More Cards"));
    assert.equal(await page.locator("#whatOutChoices .what-gallery-card").count(),16);
    await tap(button("Cancel"));
    await change.waitFor();assert.deepEqual(await pairNames(),originalPair);assert.deepEqual(await state(),originalState);
    await tap(change);await picker();

    const search = page.getByRole("searchbox", { name: "Card to remove" });
    await tap(search, false);
    await search.fill("Zurgo Stormrender");
    const commander = page.locator("#whatOutChoices button").filter({ hasText: "Zurgo Stormrender" });
    assert(await commander.isDisabled());
    assert.match(await commander.innerText(), /Your commander stays in the deck/);
    await tap(button("Clear"));
    assert.equal(await search.inputValue(),"");
    await search.fill("Fixture definitely no matching card");
    await page.getByText("No card from your import matches that name.",{exact:true}).waitFor();
    await tap(button("Clear"));
    assert.equal(await page.locator("#whatOutChoices .what-gallery-card").count(),8);
    if (width === 320) {
      // A smaller visible area models the room available after opening a keyboard.
      await page.setViewportSize({ width, height: 335 });
      await search.focus();await center(search);await actualTarget(search);
      await center(firstChoice());await actualTarget(firstChoice());
      await shot("keyboard-gallery");
      assert.equal(await page.evaluate(() => document.activeElement.id), "whatOutCutSearch");
      await page.setViewportSize({ width, height });
    }
    // Choose an alternative, not merely the prior outgoing card.
    const alt=page.locator("#whatOutChoices .what-gallery-card:enabled:not(.current-cut)").first();
    await center(alt);await actualTarget(alt);
    const selected=await alt.locator(".choice-card-name").innerText();
    await tap(alt,false);
    await button("Make Swap").waitFor();
    await button("Back to Suggestions").waitFor();
    assert.deepEqual(await pairNames(),[incomingName,selected]);assert.deepEqual(await state(),originalState);
    await shot("alternate-compare");
    const caveat = page.getByText("This swap isn’t a proven upgrade.", { exact: true });
    await caveat.waitFor({ state: "visible" });
    assert.equal(await page.locator(".comparison-more").getAttribute("open"), null);
    await tap(button("Change Card to Remove"));
    await picker();
    await tap(button("Cancel"));
    await button("Make Swap").waitFor();assert.deepEqual(await pairNames(),[incomingName,selected]);assert.deepEqual(await state(),originalState);
    await tap(button("Back to Suggestions"));
    await page.locator(".tune-alt-out").waitFor();assert.deepEqual(await pairNames(),originalPair);assert.deepEqual(await state(),originalState);
    assert.equal(await page.locator("#deckTotal").textContent(), "100");
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ browser: apple ? "webkit" : "chromium", width, height, ...initial }));
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await (apple ? webkit : chromium).launch({
    executablePath: apple ? process.env.WEBKIT_BIN : process.env.CHROME_BIN
  });
  try {
    for (const [width, height] of [[320, 510], [390, 665], [440, 730], [1363, 850]]) await run(browser, width, height);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
