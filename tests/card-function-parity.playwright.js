// node tests/card-function-parity.playwright.js URL chromium|webkit
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {chromium, webkit} = require("playwright");

// Use the public Zurgo fixture and the recorded TDC #17 printing of Will of the Mardu.
const deck = require("./fixtures/scryfall_deck.json").data;
const incoming = require("./fixtures/scryfall_recs.json").data.find(card => card.name === "Will of the Mardu");
const stadium = "Stadium Headliner";
const nearMiss = "Fixture Friendly Fire";
const missing = "Fixture Missing Rules";
const replacement = (original, name, id, rules) => {
  const {oracle_text, ...card} = deck.find(card => card.name === original);
  return {...card, name, id, set: "tst", collector_number: id.slice(-1),
    type_line: "Instant", ...(rules === undefined ? {} : {oracle_text: rules})};
};
const cards = deck.concat(incoming,
  replacement("Dawn Charm", nearMiss, "00000000-0000-4000-8000-000000000001",
    "Destroy target creature you control."),
  replacement("Deathgreeter", missing, "00000000-0000-4000-8000-000000000002"));
const list = fs.readFileSync(path.join(__dirname, "fixtures/zurgo_export.txt"), "utf8")
  .replace(/^1 Dawn Charm .*$/m, "1 " + nearMiss)
  .replace(/^1 Deathgreeter .*$/m, "1 " + missing);

// Complete ordered key/label pairs, independent of both the renderer and the core classifier.
const fuel = ["fuel", "Works with Zurgo: Tokens"];
const fodder = ["theme:fodder", "Makes Sacrifice Fodder"];
const removal = ["removal", "Removal"];
const willTags = [fuel, removal, fodder];
// Stadium Headliner's board-answer evidence comes from the shipped data/axes.json.
const stadiumTags = [fuel, removal, fodder];
const noFunctions = "No deck functions available.";
const emptyComparison = "No deck role identified for this card.";
const art = '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>';

async function run(browser, url, mobile) {
  const base = new URL(".", url).href;
  const context = await browser.newContext({
    viewport: mobile ? {width: 390, height: 844} : {width: 1366, height: 900},
    isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce", serviceWorkers: "block"
  });
  const errors = [];
  await context.route("**/*", route => {
    const request = route.request();
    const target = new URL(request.url());
    if (request.url().startsWith(base) && request.method() === "GET") return route.continue();
    if (target.hostname === "cards.scryfall.io") {
      return route.fulfill({contentType: "image/svg+xml", body: art});
    }
    if (target.hostname === "json.edhrec.com") {
      const cardviews = [{id: incoming.id, name: incoming.name, num_decks: 30, potential_decks: 100, synergy: 0.1}];
      return route.fulfill({json: {container: {json_dict: {cardlists: [{tag: "top", cardviews}]}}}});
    }
    if (target.hostname === "iconick42.github.io" && target.pathname.startsWith("/commander-swipe-data/")) {
      return route.fulfill({json: {}});
    }
    if (target.hostname === "api.scryfall.com") {
      if (target.pathname === "/cards/named") {
        const card = cards.find(card => card.name === target.searchParams.get("exact"));
        return card ? route.fulfill({json: card}) : route.fulfill({status: 404, json: {}});
      }
      const identifiers = request.postDataJSON()?.identifiers;
      const data = identifiers ? identifiers.map(entry => cards.find(card =>
        entry.id === card.id || entry.name === card.name || entry.name === card.name.split(" // ")[0] ||
        (entry.set === card.set && entry.collector_number === card.collector_number)
      )).filter(Boolean) : [incoming];
      return route.fulfill({json: {data, has_more: false}});
    }
    errors.push("Unexpected request to " + target.hostname);
    return route.abort();
  });

  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  const click = locator => mobile ? locator.tap() : locator.click();
  const press = selector => click(page.locator(selector));
  const mode = name => press((mobile ? "#tab" : "#mode") + name);
  const button = (scope, name) => scope.getByRole("button", {name, exact: true});
  const stage = page.locator("#stage");
  const dialog = page.locator("#cardView");
  const functions = page.locator("#cardViewFunctions");
  let checks = 0;

  async function tags(surface, expected, label, empty) {
    await surface.waitFor();
    const group = surface.getByRole("group", {name: "Deck functions", exact: true});
    const chips = surface.locator("[data-function-key]:visible");
    if (expected.length) {
      await group.waitFor();
      assert.deepEqual(await group.locator(".tune-role-tag:visible").allInnerTexts(), expected.map(pair => pair[1]), label);
    }
    assert.equal(await group.count(), expected.length ? 1 : 0, label);
    assert.deepEqual(await chips.evaluateAll(nodes => nodes.map(node =>
      [node.getAttribute("data-function-key"), node.innerText])), expected, label);
    if (empty) assert.equal(await surface.innerText(), empty, label);
    checks++;
  }

  async function inspect(opener, name, expected, label, rules) {
    await click(opener);
    await dialog.waitFor();
    assert.equal(await dialog.getByRole("heading", {level: 2}).innerText(), name, label);
    await tags(functions, expected, label, expected.length ? undefined : noFunctions);
    if (rules) {
      await click(dialog.getByText("Card rules", {exact: true}));
      await dialog.getByText(rules, {exact: true}).waitFor();
    }
    await press("#cardViewClose");
    await dialog.waitFor({state: "hidden"});
  }

  async function deckCard(name, expected, rules) {
    if (mobile) await mode("Deck");
    await press("#sideTabDeck");
    const tile = button(page.locator("#deckGallery"), name === "Mountain" ? "2 copies of Mountain" : name);
    await inspect(tile, name, expected, "Deck / " + name, rules);
  }

  try {
    await page.goto(url, {waitUntil: "domcontentloaded"});
    await page.waitForFunction(() => window.CS?.hasCardAxes());
    const [commander, ...library] = list.trim().split(/\r?\n/);
    await page.locator("#exportText").fill(["Commander", commander, "Deck", ...library].join("\n"));
    await press("#loadBtn");
    const addCard = button(stage, "Inspect " + incoming.name);
    await page.locator("#planSkipBtn:visible, #stage .card:visible").first().waitFor();
    if (await page.locator("#planSkipBtn").isVisible()) await press("#planSkipBtn");
    await addCard.waitFor();
    assert.equal(await page.locator("#deckTotal").textContent(), "100");
    await tags(stage, willTags.slice(0, 2), "Add summary");
    await inspect(addCard, incoming.name, willTags, "Add detail");

    await mode("Tune");
    const suggested = page.locator("#tuneView .tune-discover");
    await tags(suggested, willTags.slice(0, 2), "Tune suggested card");
    await inspect(button(suggested, incoming.name), incoming.name, willTags, "Tune suggested detail");
    await click(button(page.locator("#tuneView"), "Compare a Specific Card"));
    await page.locator("#whatOutFind").fill(incoming.name);
    await click(page.locator("#whatOutFindMatches .what-row").filter({hasText: incoming.name}));
    await tags(page.locator("#whatFunctionsIn"), willTags.slice(0, 2), "Tune incoming summary");
    await page.locator("#whatOutCutSearch").fill(stadium);
    await click(page.locator("#whatOutChoices .what-row").filter({hasText: stadium}));
    await click(page.getByText("See All Card Roles and Costs", {exact: true}));
    await tags(page.locator("#whatFunctionsIn"), willTags, "Tune comparison in");
    await tags(page.locator("#whatFunctionsOut"), stadiumTags, "Tune comparison out");
    await inspect(button(page.locator("#tuneView"), "Inspect " + incoming.name), incoming.name, willTags, "Tune detail in");
    await inspect(button(page.locator("#tuneView"), "Inspect " + stadium), stadium, stadiumTags, "Tune detail out");
    await click(button(page.locator("#tuneView"), "Change Card to Remove"));
    await page.locator("#whatOutCutSearch").fill(missing);
    const unavailable = page.locator("#whatOutChoices .what-row").filter({hasText: missing});
    await unavailable.waitFor();
    assert.equal(await unavailable.isEnabled(), false);
    await unavailable.getByText("Rules text or color identity is missing for this card.", {exact: true}).waitFor();
    await page.locator("#whatOutCutSearch").fill(nearMiss);
    await click(page.locator("#whatOutChoices .what-row").filter({hasText: nearMiss}));
    await click(page.getByText("See All Card Roles and Costs", {exact: true}));
    await tags(page.locator("#whatFunctionsOut"), [], "Tune comparison has no role", emptyComparison);
    await inspect(button(page.locator("#tuneView"), "Inspect " + nearMiss), nearMiss, [], "Tune detail has no role");

    await deckCard(stadium, stadiumTags);
    await deckCard(nearMiss, [], "Destroy target creature you control.");
    await button(page.locator('#deckGallery [data-group="Instants"]'), nearMiss).waitFor();
    await deckCard(missing, [], "Rules text unavailable.");
    await deckCard("Mace of the Valiant", [["theme:bodies", "Pays Off Going Wide"]]);
    await deckCard("Mountain", [["land", "Land"]]);
    const guide = page.getByRole("region", {name: "Role guide", exact: true});
    await guide.getByText("Cards / goal", {exact: true}).waitFor();
    const removalRow = guide.locator(".deck-role").filter({has: page.getByText("Removal", {exact: true})});
    assert.equal(await removalRow.locator(".role-identity small b").innerText(), "3",
      "The deck-wide Removal count uses its own role evidence");
    assert.equal(await page.locator("#deckTotal").textContent(), "100");

    await mode("Add");
    await addCard.waitFor();
    await press('#actions [data-choice="add"]');
    await page.waitForFunction(() => document.querySelector("#deckTotal").textContent === "101");
    await mode("Cut");
    await inspect(button(stage, "Inspect " + missing), missing, [], "Cut swipe detail", "Rules text unavailable.");
    await tags(stage, [], "Cut swipe summary");
    await deckCard(incoming.name, willTags);
    await mode("Cut");
    await press("#cutShowList");
    const expand = page.locator("#cutExpand");
    if (await expand.isVisible()) await click(expand);
    const cutRow = name => page.locator("#cutListView .cutideas li").filter({has: button(page, "Show " + name)});
    await tags(cutRow(missing), [], "Cut list missing rules");
    const cut = cutRow(stadium);
    await tags(cut, stadiumTags.slice(0, 2), "Cut list");
    await inspect(button(cut, "Show " + stadium), stadium, stadiumTags, "Cut detail");
    await deckCard(stadium, stadiumTags);
    assert.equal(await page.locator("#deckTotal").textContent(), "101");
    assert.deepEqual(errors, []);
    console.log(checks + " exact rendered function checks passed");
  } finally {
    await context.close();
  }
}

(async () => {
  const [url, engine] = process.argv.slice(2);
  assert.ok(url && ["chromium", "webkit"].includes(engine), "Provide a preview URL and browser engine");
  const mobile = engine === "webkit";
  const browser = await (mobile ? webkit : chromium).launch();
  try {
    await run(browser, url, mobile);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
