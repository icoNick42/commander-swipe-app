// Usage: node tests/tyvar-feedback.playwright.js URL [chromium|webkit] [empty]
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require("playwright");
const deck = require("./fixtures/scryfall_deck.json").data;
const list = fs.readFileSync(path.join(__dirname, "fixtures/zurgo_export.txt"), "utf8");
const picks = require("./fixtures/scryfall_recs.json").data.filter(card =>
  !deck.some(owned => owned.name === card.name) && !card.type_line.includes("Land") &&
  !card.name.includes("//") && card.color_identity.every(color => "WBR".includes(color))
).slice(0, 32);
const url = new URL(process.argv[2]);
const apple = process.argv[3] === "webkit";

async function fixture(browser, width, height, search, { text = list, candidates = picks, edhrec, date } = {}) {
  const mobile = width < 900;
  const cards = deck.concat(candidates);
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
    serviceWorkers: "block", reducedMotion: "reduce"
  });
  await context.route("**/*", route => {
    const req = route.request();
    const address = new URL(req.url());
    if (address.origin === url.origin) return route.continue();
    if (address.hostname === "json.edhrec.com") {
      return route.fulfill(edhrec && address.pathname === "/pages/commanders/zurgo-stormrender.json"
        ? { json: edhrec } : { status: 503, json: {} });
    }
    if (address.hostname === "iconick42.github.io") return route.fulfill({ json: {} });
    if (address.hostname === "api.scryfall.com") {
      const ids = req.postDataJSON()?.identifiers;
      if (!ids) {
        if (address.pathname === "/cards/named") {
          const card = cards.find(c => c.name === address.searchParams.get("exact"));
          return route.fulfill(card ? { json: card } : { status: 404, json: {} });
        }
        return route.fulfill(search(address));
      }
      const data = ids.map(x => cards.find(c => c.id === x.id || c.name === x.name ||
        c.name.split(" // ")[0] === x.name || (c.set === x.set && c.collector_number === x.collector_number)))
        .filter(Boolean);
      return route.fulfill({ json: { data, has_more: false } });
    }
    if (address.hostname === "cards.scryfall.io") {
      return route.fulfill({ contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>' });
    }
    return route.abort();
  });
  const page = await context.newPage();
  if (date) await page.clock.setFixedTime(new Date(date));
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const press = async selector => {
    const control = typeof selector === "string" ? page.locator(selector) : selector;
    await control.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    if (mobile) await control.tap();
    else await control.click();
  };
  const button = name => page.getByRole("button", { name, exact: true });
  const tune = () => press(mobile ? "#tabTune" : "#modeTune");
  const openDeckCard = async name => {
    if (mobile && !(await page.locator("#deckSearch").isVisible())) await press("#tabDeck");
    await press("#sideTabDeck");
    await page.locator("#deckSearch").fill(name);
    await press(page.locator("#deckEditor li:not(.is-cut) .thumb").first());
  };
  const state = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)
    .filter(([key]) => key.startsWith("cs:deck2:"))));
  await page.goto(url.href);
  await page.locator("#exportText").fill(text);
  await press("#loadBtn");
  await page.waitForFunction(() => document.querySelector("#deckTotal")?.textContent.trim() === "100");
  if (await page.locator("#planSkipBtn").isVisible()) await press("#planSkipBtn");
  await page.waitForLoadState("networkidle");
  return { context, page, mobile, press, button, tune, openDeckCard, errors, state };
}

const loaded = () => ({ json: { data: picks, has_more: false } });
const empty = () => ({ json: { data: [], has_more: false } });
const plains = "Commander\n1 Zurgo Stormrender\n\nDeck\n99 Plains";

async function assertSortFits(sort) {
  const lengths = await sort.evaluate(async el => {
    await document.fonts.ready;
    const style = getComputedStyle(el);
    const mobile = el.closest("#quickLists");
    const canvas = document.createElement("canvas").getContext("2d");
    canvas.font = `${style.fontWeight} ${mobile ? "16px" : style.fontSize} ${style.fontFamily}`;
    const available = mobile ? visualViewport.width - 64 :
      el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return { text: el.selectedOptions[0].text, width: canvas.measureText(el.selectedOptions[0].text).width, available };
  });
  assert(lengths.width <= lengths.available, JSON.stringify(lengths));
}

async function run(browser, width, height) {
  const { context, page, mobile, press, button, tune, openDeckCard, errors, state } =
    await fixture(browser, width, height, loaded);
  const size = width + "x" + height;
  try {
    await page.locator("#stage .card").first().waitFor();
    const saved = await state();
    const sort = page.getByRole("combobox", { name: "Sort", exact: true });
    const options = await sort.locator("option").evaluateAll(elements => elements.map(opt => [opt.value, opt.text]));
    assert.deepEqual(options, [
      ["rec", "Suggested order"], ["fit", "Closest deck fit"], ["played", "Commander play rate"],
      ["synergy", "Play rate vs. other decks"], ["cmc", "Lowest mana value"]
    ]);
    const first = () => page.locator("#stage .card img").first().getAttribute("alt");
    const defaultCard = await first();
    if (mobile) {
      const rect = await sort.boundingBox();
      assert(rect.height >= 44 && rect.width >= 44);
      await press(sort);
      await page.keyboard.press("Escape");
    } else {
      await sort.focus();
      await sort.press("End");
      assert.equal(await sort.inputValue(), "cmc");
      assert.equal(await page.evaluate(() => document.activeElement.id), "sortSelect");
      await sort.press("Home");
    }
    for (const [key] of options) {
      await sort.selectOption(key);
      assert.equal(await sort.inputValue(), key);
      await assertSortFits(sort);
      assert.ok(await first());
    }
    await sort.selectOption("rec");
    assert.equal(await first(), defaultCard);
    assert.deepEqual(await state(), saved);
    assert.equal(await page.locator("#deckTotal").innerText(), "100");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    await tune();
    await page.locator(".tune-compare-open").waitFor();
    await press("#tuneView .round-restart");
    await press('#goalChoices [data-goal="ramp"]');
    await page.locator("#fManaMin").press("End");
    assert.equal(await page.locator("#fManaMin").inputValue(), "20");
    await press("#filterDone");
    const status = page.locator(".round-empty [role=status]");
    assert.match(await status.innerText(), /No available cards match the Ramp goal and current filters/);
    await press("#tuneView .round-restart");
    await press("#filterReset");
    await press("#filterDone");
    await page.locator(".tune-compare-open").waitFor();

    // The fixed outgoing search must survive an empty render. Set an incoming
    // filter that excludes every card in this source-off fixture.
    await openDeckCard("Mentor of the Meek");
    await press(page.locator("#cardView").getByRole("button", { name: "Compare", exact: true }));
    await press("#tuneView .round-restart");
    await page.locator("#fManaMin").press("End");
    assert.equal(await page.locator("#fManaMin").inputValue(), "20");
    await press("#filterDone");
    assert.equal(await page.locator(".round-empty h2").innerText(), "No Replacement Suggested for Mentor of the Meek");
    assert.match(await status.innerText(), /No available cards match the current filters/);

    await press(button("Compare a Replacement by Name"));
    await page.getByRole("searchbox", { name: "Card to add" }).fill(picks[0].name);
    await press(button("Look Up Full Name"));
    assert.equal(await page.getByRole("searchbox", { name: "Card to remove" }).inputValue(), "Mentor of the Meek");
    assert.equal(await page.locator(".what-swap").count(), 0);
    await press(button("Back to Suggestions"));
    await press(button("Clear Replacement Search for Mentor of the Meek"));
    assert.equal(await page.getByRole("button", { name: /Clear Replacement Search/ }).count(), 0);
    assert.match(await status.innerText(), /No available cards match the current filters/);
    await press("#tuneView .round-restart");
    await press("#filterReset");
    await press("#filterDone");

    let skipped = 0;
    await page.locator(".tune-pass:visible,.round-empty").first().waitFor();
    while (await page.locator(".tune-pass:visible").count()) {
      assert(++skipped <= picks.length);
      await press(page.locator(".tune-pass:visible").first());
    }
    assert(skipped > 0);
    await press(button("Review Skipped Cards"));
    await page.locator(".tune-compare-open").waitFor();
    assert.deepEqual(await state(), saved);
    assert.deepEqual(errors, []);
    console.log(size, "sort and Tune recovery passed");
  } catch (error) {
    console.error(size, errors, await page.locator("#tuneView").innerText());
    throw error;
  } finally {
    await context.close();
  }
}

async function failedLookup(browser) {
  let failed = true;
  const { context, page, press, button, tune, errors } = await fixture(browser, 390, 844,
    () => failed ? { status: 503, json: {} } : empty(), { candidates: [] });
  try {
    await tune();
    assert.match(await page.locator(".round-empty [role=status]").innerText(), /Scryfall couldn’t load/);
    failed = false;
    await press(button("Retry Card Lookup"));
    await page.getByRole("heading", { name: "No Cards Loaded for Swaps" }).waitFor();
    assert.equal(await button("Retry Card Lookup").count(), 0);
    assert.deepEqual(errors, []);
    console.log("failed lookup retried to a loaded empty result");
  } catch (error) {
    console.error("lookup failure fixture", errors, await page.locator("body").innerText());
    throw error;
  } finally {
    await context.close();
  }
}

async function reviewedGoal(browser) {
  const card = picks.find(card => card.name === "Morbid Opportunist");
  assert(card);
  const { context, page, press, button, tune, errors } = await fixture(browser, 390, 844,
    () => ({ json: { data: [card], has_more: false } }), { candidates: [card] });
  try {
    await tune();
    const goals = page.getByRole("group", {name: "Swap goal", exact: true});
    await press(goals.getByRole("button", {name: "Draw", exact: true}));
    assert.equal(await page.locator(".tune-discover .tune-name").innerText(), card.name);
    await press(page.getByRole("button", { name: /^Skip Suggestion\./ }));
    assert.match(await page.locator(".round-empty [role=status]").innerText(), /already reviewed all matching cards/);
    await press(goals.getByRole("button", {name: "Any Role", exact: true}));
    assert.match(await page.locator(".round-empty [role=status]").innerText(), /already reviewed all matching cards/);
    await press(button("Review Skipped Cards"));
    assert.equal(await page.locator(".tune-discover .tune-name").innerText(), card.name);
    assert.deepEqual(errors, []);
    console.log("review history carried across goals and the skipped card reopened");
  } finally {
    await context.close();
  }
}

async function protectedDeck(browser, width) {
  const { context, page, press, button, tune, openDeckCard, errors, state } =
    await fixture(browser, width, 844, loaded, { text: plains });
  try {
    await openDeckCard("Plains");
    await press("#cardViewActions .pin-action");
    const saved = await state();
    await tune();
    const emptyPanel = page.locator(".round-empty");
    assert.match(await emptyPanel.locator("[role=status]").innerText(), /no available card to remove.*plan and combo protections/);
    assert.deepEqual(await emptyPanel.getByRole("button").allTextContents(), ["Review Deck Cards"]);
    assert.equal(await emptyPanel.locator(".primary").innerText(), "Review Deck Cards");
    assert.equal(await page.locator(".tune-swap").count(), 0);
    await press(button("Review Deck Cards"));
    assert.equal(await page.evaluate(() => document.activeElement.id), "deckSearch");
    assert.equal(await page.locator("#deckSearch").inputValue(), "");
    await openDeckCard("Plains");
    assert.match(await page.locator("#cardViewActions").innerText(), /Compare unavailable: Pinned in this deck/);
    assert.equal(await page.locator("#cardViewActions .pin-action").innerText(), "Unpin");
    assert.equal(await page.locator("#deckTotal").innerText(), "100");
    assert.deepEqual(await state(), saved);
    assert.deepEqual(errors, []);
    console.log(width, "all outgoing cards protected; review opens the pinned card details");
  } finally {
    await context.close();
  }
}

async function failedSwapChecks(browser) {
  const bog = require("./fixtures/scryfall_recs.json").data.find(card => card.name === "Bojuka Bog");
  // The only incoming card cannot replace the deck's only white source type.
  const { context, page, tune, state, errors } = await fixture(browser, 390, 844,
    () => ({ json: { data: [bog], has_more: false } }), { text: plains, candidates: [bog] });
  try {
    const saved = await state();
    await tune();
    const status = page.locator(".round-empty [role=status]");
    assert.match(await status.innerText(), /unreviewed cards that match this search didn’t pass the swap checks/);
    assert.equal(await page.locator(".tune-swap,.what-swap").count(), 0);
    assert.deepEqual(await state(), saved);
    assert.deepEqual(errors, []);
    console.log("loaded candidate reached the swap checks and failed");
  } finally {
    await context.close();
  }
}

async function protectedReplacement(browser) {
  const { context, page, press, button, tune, openDeckCard, state, errors } =
    await fixture(browser, 390, 844, loaded);
  try {
    const name = "Mentor of the Meek";
    await openDeckCard(name);
    await press("#cardViewActions .pin-action");
    const saved = await state();
    await tune();
    await press(button("Compare a Specific Card"));
    await page.getByRole("searchbox", { name: "Card to add" }).fill(picks[0].name);
    await press(button("Look Up Full Name"));
    await page.getByRole("searchbox", { name: "Card to remove" }).fill(name);
    const target = page.locator("#whatOutChoices").getByRole("button", { name: /Mentor of the Meek/ });
    assert(await target.isDisabled());
    assert.match(await target.innerText(), /Protected from cuts/);
    assert.equal(await page.locator(".what-swap").count(), 0);
    assert.deepEqual(await state(), saved);
    assert.deepEqual(errors, []);
    console.log("manual replacement picker explains and blocks the pinned target");
  } finally {
    await context.close();
  }
}

async function comparisonSorts(browser) {
  const names = ["Ingris Stingerquill", "Path to Exile", "Twilight Drover"];
  const source = require("./fixtures/scryfall_recs.json").data;
  const candidates = names.map(name => source.find(card => card.name === name));
  const archived = process.env.TYVAR_EDHREC_RECORDING;
  const recorded = archived ? JSON.parse(fs.readFileSync(archived, "utf8"))
    .container.json_dict.cardlists.flatMap(section => section.cardviews) : null;
  // Replay just these three rows from the project's optional Zurgo recording.
  // The default fixture uses synthetic counts with the same distinct winners.
  const cardviews = candidates.map(({ id, name }, i) => {
    if (recorded) {
      const row = recorded.find(card => card.id === id);
      assert(row, `Recorded EDHREC row missing for ${name}`);
      const { num_decks, potential_decks, synergy } = row;
      return { id, name, num_decks, potential_decks, synergy };
    }
    return { id, name, num_decks: [10, 60, 30][i], potential_decks: 100, synergy: [0.07, -0.04, 0.22][i] };
  });
  const edhrec = { container: { json_dict: { cardlists: [{ tag: "fixture", cardviews }] } } };
  // Fixed clock and release metadata for an independent, paginated Radar response.
  const radar = candidates.slice(0, 2).map((card, i) => ({ ...card, reprint: false, games: ["paper"],
    released_at: ["2026-11-20", "2026-11-06"][i] }));
  const search = address => address.searchParams.get("q")?.includes("order:released")
    ? { json: { data: radar, has_more: true, next_page: "https://api.scryfall.com/cards/search?page=2" } } : empty();
  const { context, page, press, state, errors } = await fixture(browser, 390, 844, search,
    { candidates, edhrec, date: "2026-12-01T12:00:00Z" });
  try {
    const saved = await state();
    const sort = page.getByRole("combobox", { name: "Sort", exact: true });
    const first = () => page.locator("#stage .card").getAttribute("aria-label");
    await press("#pileBtn");
    await press(page.getByRole("tab", { name: "Discovery", exact: true }));
    await press('#pileSheet [data-pile="other"]');
    assert.equal(await first(), `Inspect ${names[0]}`);
    await sort.selectOption("played");
    assert.equal(await first(), `Inspect ${names[1]}`);
    await sort.selectOption("synergy");
    assert.equal(await first(), `Inspect ${names[2]}`);
    await sort.selectOption("rec");
    assert.equal(await first(), `Inspect ${names[0]}`);

    await press("#pileBtn");
    await press('#pileSheet [data-pile="radar"]');
    assert.equal(await first(), `Inspect ${names[0]}`);
    assert.equal(await sort.locator('option[value="rec"]').textContent(), "Newest first printings");
    await assertSortFits(sort);
    await sort.selectOption("cmc");
    assert.equal(await first(), `Inspect ${names[1]}`);
    assert.match(await page.locator("#status").textContent(), /Sorted 2 cards loaded so far/);
    await sort.selectOption("rec");
    assert.equal(await first(), `Inspect ${names[0]}`);
    assert.deepEqual(await state(), saved);
    assert.deepEqual(errors, []);
    console.log(archived ? "recorded EDHREC" : "synthetic EDHREC", "comparator order, Radar order and partial-load status passed");
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await (apple ? webkit : chromium).launch({
    executablePath: (apple ? process.env.WEBKIT_BIN : process.env.CHROME_BIN) || undefined
  });
  try {
    if (process.argv[4] !== "empty") {
      for (const [width, height] of [[320, 640], [390, 844], [440, 956], [1024, 768], [1363, 936]]) {
        await run(browser, width, height);
      }
    }
    await failedLookup(browser);
    await reviewedGoal(browser);
    await protectedDeck(browser, 390);
    await protectedDeck(browser, 1024);
    await failedSwapChecks(browser);
    await protectedReplacement(browser);
    await comparisonSorts(browser);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
