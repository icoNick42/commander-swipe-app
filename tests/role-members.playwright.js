// node tests/role-members.playwright.js URL chromium|webkit
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const {chromium, webkit} = require("playwright");

const mountain = require("./fixtures/scryfall_deck.json").data.find(card => card.name === "Mountain");
function fixture(number, name, type_line, oracle_text, withArt = true) {
  const id = "00000000-0000-4000-8000-" + String(number).padStart(12, "0");
  return {
    id, oracle_id: id, set: "tst", collector_number: String(number), layout: "normal",
    name, type_line, oracle_text, cmc: 2, mana_cost: "{2}", color_identity: [],
    legalities: {commander: "legal"}, prices: {usd: "0.25"},
    ...(withArt ? {image_uris: {normal: "https://cards.scryfall.io/normal/" + id + ".jpg"}} : {})
  };
}
const commander = {...fixture(1, "Fixture Quartermaster, Keeper of the Long Supply Route",
  "Legendary Creature — Human", "Draw two cards."), mana_cost: "{1}{R}", color_identity: ["R"]};
const repeat = fixture(2, "Fixture Repeatable Supply", "Artifact",
  "{T}: Add {C}.\nA deck can have any number of cards named Fixture Repeatable Supply.", false);
const land = fixture(3, "Fixture Survey Station", "Land", "{T}: Add {C}.\n{2}, {T}: Draw a card.");
const wipe = fixture(4, "Fixture Conditional Sweep", "Sorcery", "Destroy all tapped creatures. Destroy target artifact.");
const removal = fixture(5, "Fixture Direct Answer", "Instant", "Destroy target artifact.");
const incoming = fixture(6, "Fixture Additional Draw", "Sorcery", "Draw two cards.");
const outgoing = fixture(7, "Fixture Ordinary Guard", "Creature — Human", "");
const rocks = [8, 9, 10, 11].map(n => fixture(n, "Fixture Supply Rock " + n, "Artifact", "{T}: Add {C}."));
const cards = [mountain, commander, repeat, land, wipe, removal, incoming, outgoing, ...rocks];
const fullDeck = [
  "Commander", "1 " + commander.name, "", "Deck", "89 Mountain", "2 " + repeat.name,
  ...[land, wipe, removal, outgoing, ...rocks].map(card => "1 " + card.name)
].join("\n");
const knownRamp = [[repeat.name, 2], ...rocks.map(card => [card.name, 1])];
const knownDraw = [[commander.name, 1, true]];
const baseline = {ramp: knownRamp, draw: knownDraw, wipes: [[wipe.name, 1]], removal: [[removal.name, 1]]};
const art = '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#515168"/></svg>';

async function run(browser, url, width, height, engine, caseName) {
  const mobile = width < 900;
  const ctx = await browser.newContext({
    viewport: {width, height}, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce",
    colorScheme: width === 390 || !mobile ? "light" : "dark", serviceWorkers: "block"
  });
  await ctx.route("**/*", route => {
    const req = route.request();
    const target = new URL(req.url());
    if (target.origin === url.origin) return route.continue();
    if (target.hostname === "cards.scryfall.io") return route.fulfill({contentType: "image/svg+xml", body: art});
    if (target.hostname === "iconick42.github.io") return route.fulfill({json: {}});
    if (target.hostname === "json.edhrec.com") {
      const cardviews = [{id: incoming.id, name: incoming.name, num_decks: 30, potential_decks: 100, synergy: 0.1}];
      return route.fulfill({json: {container: {json_dict: {cardlists: [{tag: "top", cardviews}]}}}});
    }
    if (target.hostname !== "api.scryfall.com") return route.abort();
    if (target.pathname === "/cards/named") {
      const card = cards.find(c => c.name === target.searchParams.get("exact"));
      return card ? route.fulfill({json: card}) : route.fulfill({status: 404, json: {}});
    }
    const ids = req.postDataJSON()?.identifiers;
    const data = ids ? ids.map(x => cards.find(c => x.id === c.id || x.name === c.name ||
      (x.set === c.set && x.collector_number === c.collector_number))).filter(Boolean) : [incoming];
    return route.fulfill({json: {data, has_more: false}});
  });

  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", error => errors.push(error.message));
  p.setDefaultTimeout(9000);
  const tap = selector => {
    const node = typeof selector === "string" ? p.locator(selector) : selector;
    return mobile ? node.tap() : node.click();
  };
  const mode = name => tap((mobile ? "#tab" : "#mode") + name);
  const guide = "#deckRoles";
  const strip = "#stripMeters";
  const discovery = "#pileSheet";
  const dialog = p.locator("#roleMembers");
  const close = p.locator("#roleMembersClose");
  const count = (surface, role) => p.locator(surface + ' [data-role-count="' + role + '"]');
  const total = n => p.waitForFunction(n => document.querySelector("#deckTotal")?.textContent.trim() === String(n), n);
  const storage = () => p.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("cs:")).sort());
  async function checkFocus(node) {
    await p.waitForFunction(el => el === document.activeElement, await node.elementHandle());
  }
  async function screenshot(label) {
    if (process.env.SCREENSHOT_DIR) {
      await p.screenshot({path: path.join(process.env.SCREENSHOT_DIR, [engine, width, label].join("-") + ".png")});
    }
  }
  async function layout(surface) {
    const metrics = await p.locator(surface).evaluate(el => {
      const r = el.getBoundingClientRect();
      const targets = Array.from(el.querySelectorAll(".role-count, #roleMembersClose, #roleMembersFind, #roleMemberList button"))
        .map(item => [item.getBoundingClientRect().width, item.getBoundingClientRect().height]);
      const arrowsAligned = Array.from(el.querySelectorAll(".member-arrow")).every(arrow => {
        const a = arrow.getBoundingClientRect(), b = arrow.closest("button").getBoundingClientRect();
        return Math.abs((a.top + a.bottom) - (b.top + b.bottom)) < 2 && a.right > b.right - 10;
      });
      return {left: r.left, right: r.right, width: innerWidth, page: document.documentElement.scrollWidth,
        client: el.clientWidth, scroll: el.scrollWidth, targets, arrowsAligned};
    });
    assert.ok(metrics.left >= -1 && metrics.right <= width + 1 && metrics.page <= metrics.width &&
      metrics.scroll <= metrics.client + 1 && metrics.targets.every(([w,h]) => w >= 44 && h >= 44) && metrics.arrowsAligned,
    surface + " size/overflow " + JSON.stringify(metrics));
  }
  async function list(surface, role, expected, options = {}) {
    const trigger = count(surface, role);
    const displayed = Number((await trigger.locator(".num, b").innerText()).split("/")[0]);
    assert.equal(displayed, expected.reduce((n, [,copies]) => n + copies, 0), surface + " " + role);
    if (options.keyboard) {
      await trigger.focus();
      await p.keyboard.press("Enter");
    } else await tap(trigger);
    await dialog.waitFor();
    await checkFocus(close);
    const rows = await dialog.locator("#roleMemberList li").evaluateAll(items => items.map(row => {
      const meta = row.querySelector("small").textContent;
      return [row.querySelector(".role-member-name").textContent, Number(/×(\d+)/.exec(meta)[1]), meta.includes("Commander")];
    }));
    const byName = rows => rows.sort((a, b) => a[0].localeCompare(b[0]));
    assert.deepEqual(byName(rows), byName(expected.map(([name, copies, cmd]) => [name, copies, !!cmd])));
    if (options.inspect) {
      const card = dialog.getByRole("button", {name: "Inspect " + options.inspect.name + ", 2 copies", exact: true});
      await tap(card);
      await p.locator("#cardView[open]").waitFor();
      assert.equal(await p.locator("#cardViewName").innerText(), options.inspect.name);
      assert.equal(await p.locator("#cardView .effect-details").evaluate(el => el.open), true);
      assert.match(await p.locator("#cardView .effect-note").innerText(), /Add/);
      await tap("#cardViewClose");
      await checkFocus(card);
    }
    if (role === "wipes" && expected.length) assert.match(await dialog.innerText(), /include conditional effects/);
    if (!expected.length) assert.match(await dialog.innerText(), /No cards are counted for this role/);
    if (options.incomplete) assert.match(await dialog.innerText(), /Some cards in your list are unavailable/);
    if (options.screen) { await layout("#roleMembers"); await screenshot(options.screen); }
    if (options.find) {
      await tap("#roleMembersFind");
      assert.equal(await p.locator(discovery).isVisible(), false);
      assert.match(await p.locator("#lookingAt").innerText(), /^Ramp/);
    } else {
      if (options.keyboard) await p.keyboard.press("Escape");
      else await tap(close);
      await dialog.waitFor({state: "hidden"});
      await checkFocus(trigger);
    }
  }
  async function openGuide() {
    if (mobile) await mode("Deck");
    await tap("#sideTabDeck");
    if (await p.locator("#deckEditor").isVisible()) await tap("#cardsGalleryBtn");
    await p.locator(guide).waitFor();
  }

  try {
    await p.goto(url.href);
    if (caseName === "mismatch") {
      // Simulate an older counter that provides totals without member identities.
      await p.evaluate(() => {
        const original = CS.liveRoles;
        CS.liveRoles = (profile, cuts, extra, drop) => original(profile, cuts, extra, drop);
      });
    }
    await p.locator("#exportText").fill(caseName === "incomplete"
      ? "Commander\n1 " + commander.name + "\nDeck\n2 Mountain\n1 Fixture Unknown Card" : fullDeck);
    await tap("#loadBtn");
    await p.locator("#planSkipBtn:visible, #stage .card:visible").first().waitFor();
    if (await p.locator("#planSkipBtn").isVisible()) await tap("#planSkipBtn");
    await p.waitForLoadState("networkidle");
    await total(caseName === "incomplete" ? 3 : 100);
    if (caseName === "incomplete") {
      await list(strip, "removal", [], {incomplete: true});
      await list(strip, "draw", knownDraw, {incomplete: true});
    } else if (caseName === "mismatch") {
      await openGuide();
      await tap(count(guide, "draw"));
      assert.match(await dialog.innerText(), /cards behind this count are unavailable/);
      assert.equal(await dialog.locator("#roleMemberList li").count(), 0);
      await tap(close);
    } else {
      const saved = await storage();
      if (mobile) {
        assert.equal(await p.locator(strip).isVisible(), false, "100-card Add strip stays hidden");
        await tap("#pileBtn");
        await layout(".discovery-meter-grid");
        await screenshot("discovery-counts");
        await list(discovery, "draw", knownDraw, {screen: "discovery-draw"});
        assert.equal(await p.locator(discovery).isVisible(), true);
        await list(discovery, "ramp", baseline.ramp, {find: true});
      }
      await openGuide();
      await layout(guide);
      await screenshot("guide-counts");
      for (const [role, members] of Object.entries(baseline)) {
        await list(guide, role, members, role === "ramp"
          ? {inspect: repeat, keyboard: !mobile, screen: "guide-ramp"} : {});
      }
      assert.deepEqual(await storage(), saved, "Opening role membership and inspecting do not write to the deck");

      if (width === 390 || !mobile) {
        await mode("Add");
        if (mobile) await tap('#quickLists [data-feature="best"]');
        await p.locator("#stage").getByRole("button", {name: "Inspect " + incoming.name, exact: true}).waitFor();
        await tap('#actions [data-choice="add"]');
        await total(101);
        if (!mobile) await openGuide();
        await list(mobile ? strip : guide, "draw", knownDraw.concat([[incoming.name, 1]]),
          mobile ? {screen: "strip-added"} : {});
        await openGuide();
        await tap("#cardsListBtn");
        await p.locator("#deckSearch").fill(repeat.name);
        const repeatedRow = p.locator("#allCardsList li").filter({hasText: repeat.name}).first();
        await tap(repeatedRow.locator("button.cut"));
        await total(100);
        await mode("Cut");
        if (!mobile) await openGuide();
        await list(mobile ? strip : guide, "ramp", [[repeat.name, 1], ...knownRamp.slice(1)]);
        await openGuide();
        if (!(await p.locator("#deckEditor").isVisible())) await tap("#cardsListBtn");
        await p.locator("#deckSearch").fill(repeat.name);
        await tap(p.locator("#allCutsList li").filter({hasText: repeat.name}).locator("button.restore"));
        await total(101);
        await mode("Add");
        if (!mobile) await openGuide();
        await list(mobile ? strip : guide, "ramp", knownRamp);
        await tap("#undoBtn");
        await total(100);
        await openGuide();
        await list(guide, "draw", knownDraw);

        await mode("Tune");
        await tap(p.getByRole("button", {name: "Compare a Specific Card", exact: true}));
        await p.locator("#whatOutFind").fill(incoming.name);
        await tap(p.locator("#whatOutFindMatches .what-row").filter({hasText: incoming.name}));
        await p.locator("#whatOutCutSearch").fill(outgoing.name);
        await tap(p.locator("#whatOutChoices .what-row").filter({hasText: outgoing.name}));
        await tap(p.locator("#tuneView").getByRole("button", {name: /^Make Swap/}));
        await p.locator("#tuneView").getByRole("button", {name: "Undo Swap", exact: true}).waitFor();
        await openGuide();
        await list(guide, "draw", knownDraw.concat([[incoming.name, 1]]));
        await mode("Tune");
        await tap(p.locator("#tuneView .undo-pair"));
        await openGuide();
        await list(guide, "draw", knownDraw);
        await total(100);
      }
      if (!mobile) await list(guide, "ramp", knownRamp, {find: true});
    }
    assert.deepEqual(errors, []);
    console.log("PASS", engine, width, caseName, "exact contributors");
  } finally {
    await ctx.close();
  }
}

(async () => {
  const [address, engine] = process.argv.slice(2);
  const url = new URL(address);
  assert.ok(["chromium", "webkit"].includes(engine));
  const browser = await (engine === "webkit" ? webkit : chromium).launch();
  try {
    for (const [width, height] of [[320, 740], [390, 844], [440, 956], [1366, 900]]) {
      await run(browser, url, width, height, engine, "complete");
    }
    for (const name of ["incomplete", "mismatch"]) await run(browser, url, 390, 844, engine, name);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
