// node tests/import-names.playwright.js URL [webkit|chromium]
// The card service can answer a card's name with a two-part card whose second half has that name, when the two-part
// card comes first in the same request. The list must still load whole. Card services are synthetic, profiles fresh.
"use strict";
const assert = require("node:assert/strict");
const { webkit, chromium } = require("playwright");
const decks = require("./fixtures/manafold_precons_c80.json").decks;
const url = process.argv[2] || "http://127.0.0.1:8622/",
  apple = process.argv[3] === "webkit";
const deck = decks.find((d) => d.name === "Deadly Disguise");
const leader = deck.commanders[0];
const spare = deck.cards
  .filter(
    (x) =>
      x.qty === 1 &&
      !/Land|Legendary/.test(x.card.type_line) &&
      x.card.name !== "Swords to Plowshares",
  )
  .slice(0, 2);
const lines = deck.cards
  .filter((x) => !spare.includes(x) && x.card.name !== "Swords to Plowshares" && x.card.name !== leader)
  .map((x) => x.qty + " " + x.card.name);
const count = lines.reduce((n, l) => n + parseInt(l, 10), 1);
// The heading names the commander, so the app never has to ask who leads.
const named = (rows) => ["Commander", "1 " + leader, "", "Deck"].concat(rows).join("\n");
const own = ["1 Emeritus of Truce", "1 Swords to Plowshares"];
const list = named(own.concat(lines)),
  size = count + 2;
const exile =
  "Exile target creature. Its controller gains life equal to its power.";
const extra = [
  {
    id: "9869a753-5e41-4098-ab41-e75b4396ec50",
    name: "Emeritus of Truce // Swords to Plowshares",
    layout: "prepare",
    type_line: "Creature \u2014 Cat Cleric // Instant",
    mana_cost: "{1}{W}{W} // {W}",
    cmc: 3,
    color_identity: ["W"],
    keywords: ["Prepared"],
    card_faces: [
      {
        name: "Emeritus of Truce",
        type_line: "Creature \u2014 Cat Cleric",
        mana_cost: "{1}{W}{W}",
        power: "3",
        toughness: "3",
        oracle_text:
          "When this creature enters, target player creates a 1/1 white and black Inkling creature token with flying. " +
          "Then if an opponent controls more creatures than you, this creature becomes prepared.",
      },
      {
        name: "Swords to Plowshares",
        type_line: "Instant",
        mana_cost: "{W}",
        oracle_text: exile,
      },
    ],
  },
  {
    id: "c5b1a5c0-0000-4000-8000-000000000001",
    name: "Swords to Plowshares",
    layout: "normal",
    type_line: "Instant",
    mana_cost: "{W}",
    cmc: 1,
    color_identity: ["W"],
    keywords: [],
    oracle_text: exile,
  },
];
extra[0].set = "tst";
extra[0].collector_number = "1";
extra.push({
  ...extra[0],
  id: "c5b1a5c0-0000-4000-8000-000000000002",
  oracle_id: extra[0].id,
  collector_number: "2",
  card_faces: extra[0].card_faces.map((f, i) => ({ ...f, flavor_name: i ? "Swords of Truth" : "Cats of Truth" })),
});
const cards = extra
  .concat(
    decks
      .flatMap((d) => d.cards.map((x) => x.card))
      .filter((c) => c.name !== "Swords to Plowshares"),
  )
  .map((c) => ({
    ...c,
    oracle_id: c.oracle_id || c.id,
    legalities: { commander: "legal" },
    prices: {},
    artist: "Test artist",
    image_uris: {
      normal: "https://cards.scryfall.io/normal/front/" + c.id + ".jpg",
    },
  }));
// Cards to suggest on Add Cards: nothing from the pasted list.
const mine = new Set(deck.cards.map((x) => x.card.name));
const others = cards.slice(extra.length).filter((c) => !mine.has(c.name) && !/Land/.test(c.type_line)).slice(0, 40);
/** The service's answer, with its fault: a card already answered also takes any name printed on its other half. */
function answer(ids) {
  const data = [],
    not_found = [];
  ids.forEach((x) => {
    if (x.set) {
      const c = cards.find((c) => c.set === x.set && c.collector_number === x.collector_number);
      return c ? data.push(c) : not_found.push(x);
    }
    const c = x.id
      ? cards.find((c) => c.id === x.id)
      : data.find((c) => c.name.split(" // ").includes(x.name)) ||
        cards.find((c) => c.name.split(" // ")[0] === x.name);
    if (c) data.push(c);
    else not_found.push(x);
  });
  return { data, not_found };
}
assert.deepEqual(
  answer([
    { name: "Emeritus of Truce" },
    { name: "Swords to Plowshares" },
  ]).data.map((c) => c.id),
  [extra[0].id, extra[0].id],
);
async function open(browser, width, height, text, failAgain) {
  const mobile = width < 900,
    errors = [],
    asked = [];
  const ctx = await browser.newContext({
    viewport: { width, height },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await ctx.route("**/*", (r) => {
    const req = r.request(),
      u = new URL(req.url());
    if (req.url().startsWith(url) && req.method() === "GET")
      return r.continue();
    if (u.hostname === "json.edhrec.com")
      return r.fulfill({
        json: { container: { json_dict: { cardlists: [] } } },
      });
    if (u.hostname === "iconick42.github.io") return r.fulfill({ json: {} });
    if (u.hostname === "api.scryfall.com") {
      const ids = req.postDataJSON()?.identifiers;
      if (!ids) return r.fulfill({ json: { data: /search/.test(u.pathname) ? others : [], has_more: false } });
      asked.push(ids);
      if (
        failAgain &&
        ids.length === 1 &&
        ids[0].name === "Swords to Plowshares"
      )
        return r.fulfill({ status: 500, json: { details: "down" } });
      return r.fulfill({ json: answer(ids) });
    }
    if (u.hostname === "cards.scryfall.io")
      return r.fulfill({
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',
        contentType: "image/svg+xml",
      });
    return r.abort();
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(url.startsWith("https:") ? 30000 : 10000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url, { waitUntil: "domcontentloaded" });
  await p.fill("#exportText", text);
  await (mobile ? p.tap("#loadBtn") : p.click("#loadBtn"));
  await p.waitForFunction(() => !document.getElementById("app").hidden);
  await p.waitForLoadState("networkidle");
  return { ctx, p, errors, asked };
}
/** On a phone the notice waits on one line and leaves the card and its choices on screen. Returns it opened. */
async function notice(p, width, count) {
  const box = p.locator("#importIssues");
  if (width < 900) {
    const line = box.locator(".issue-line");
    assert.equal(await line.innerText(), "Check " + count + (count === 1 ? " import line" : " import lines"));
    await p.waitForSelector("#stage .card");
    await p.waitForTimeout(400);
    const at = await p.evaluate(() => {
      const box = (q) => document.querySelector(q).getBoundingClientRect();
      const c = box("#stage .card"), s = box("#stage"), a = box("#actions");
      return { notice: box("#importIssues").height, wide: c.width, above: s.top - c.top, below: c.bottom - a.top, choices: a.bottom - box("#tabBar").top };
    });
    assert.ok(at.notice <= 60 && at.wide >= 250 && at.above <= 1 && at.below <= 1 && at.choices <= 1, JSON.stringify(at));
    await line.tap();
  }
  return box.innerText();
}
async function check(browser, width, height) {
  const both = await open(browser, width, height, list);
  assert.equal(
    +(await both.p.textContent("#deckTotal")),
    size,
    "every line counts",
  );
  assert.equal(
    await both.p.locator("#importIssues").evaluate((el) => el.hidden),
    true,
    "no card is reported missing",
  );
  const again = both.asked.filter(
    (ids) => ids.length === 1 && ids[0].name === "Swords to Plowshares",
  );
  assert.equal(again.length, 1, "the lost name is asked once more, on its own");
  assert.deepEqual(both.errors, []);
  await both.ctx.close();
  // A list without the clash asks nothing extra. A real miss is still reported, once.
  const plain = await open(
    browser,
    width,
    height,
    named(lines.concat("1 Swords to Plowshares", "1 Not A Card")),
  );
  assert.equal(+(await plain.p.textContent("#deckTotal")), count + 1);
  assert.equal(
    plain.asked.filter((ids) => ids.some((x) => x.name === "Not A Card"))
      .length,
    1,
    "no second request for a card nobody knows",
  );
  assert.match(
    await plain.p.locator("#importIssues").textContent(),
    /Not A Card/,
  );
  assert.deepEqual(plain.errors, []);
  await plain.ctx.close();
  // If the second request fails, the deck still opens and says which card is missing.
  const down = await open(browser, width, height, list, true);
  assert.equal(+(await down.p.textContent("#deckTotal")), size - 1);
  assert.match(
    await down.p.locator("#importIssues").textContent(),
    /Swords to Plowshares/,
  );
  assert.deepEqual(down.errors, []);
  await down.ctx.close();
  // The name and the printing are different cards: the name is used and the player is told which line to check.
  const text = named(lines.concat("1 Swords to Plowshares (TST) 1", "1 Cats of Truth (TST) 2"));
  const mixed = await open(browser, width, height, text);
  assert.equal(+(await mixed.p.textContent("#deckTotal")), count + 2);
  const note = await notice(mixed.p, width, 1);
  const at = text.split("\n").indexOf("1 Swords to Plowshares (TST) 1") + 1;
  assert.ok(note.includes("Line " + at + " says Swords to Plowshares, but its set and number are Emeritus of Truce. We used Swords to Plowshares."), note);
  assert.doesNotMatch(note, /Cats of Truth/, "a printing's own name is not a mistake");
  assert.doesNotMatch(note, /not counted/);
  if (process.env.UX_VIEWS) await mixed.p.screenshot({ path: process.env.UX_VIEWS + "/" + width + "-import-name.png" });
  const button = mixed.p.locator("#importIssues").getByRole("button", { name: "Update List" });
  const box = await button.boundingBox();
  assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= width + 1);
  assert.ok(await mixed.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  // The copy must not hand the wrong printing to the next app. Other lines keep theirs.
  const copied = async (p) => {
    await p.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.copied = t; } } });
      document.getElementById("copyDeckBtn").click();
    });
    await p.waitForFunction(() => window.copied);
    return p.evaluate(() => window.copied.split("\n"));
  };
  const out = await copied(mixed.p);
  assert.ok(out.includes("1 Swords to Plowshares") && out.includes("1 Cats of Truth (TST) 2"), out.slice(-3).join("\n"));
  assert.ok(!out.some((l) => /\(TST\) 1$/.test(l)));
  assert.match(await mixed.p.locator("#totalSec .copyhint").textContent(), /by name only/);
  assert.deepEqual(mixed.errors, []);
  await mixed.ctx.close();
  // A name nobody knows, or a second lookup that fails, leaves only the set and number to go by. The page says that too.
  for (const [row, used, fail] of [["1 Swrods to Plowshares (TST) 1", "Emeritus of Truce", false], ["1 Swords to Plowshares (TST) 1", "Emeritus of Truce", true]]) {
    const list = named(lines.concat(row, "1 Cats of Truth (TST) 2")),
      name = row.slice(2, -8);
    const odd = await open(browser, width, height, list, fail);
    assert.equal(+(await odd.p.textContent("#deckTotal")), count + 2);
    const said = await notice(odd.p, width, 1);
    const want = "Line " + (list.split("\n").indexOf(row) + 1) + " says " + name + ". We couldn't find that name, so we used its set and number: " + used + ".";
    assert.ok(said.includes(want), said);
    assert.doesNotMatch(said, /Cats of Truth/);
    if (process.env.UX_VIEWS && !fail) await odd.p.screenshot({ path: process.env.UX_VIEWS + "/" + width + "-unknown-name.png" });
    assert.ok((await copied(odd.p)).includes(row), "the printing is all this line has, so the copy keeps it");
    assert.deepEqual(odd.errors, []);
    await odd.ctx.close();
  }
  // Over 100 with bad lines, Cut Cards still shows the whole card to cut. The notice waits on one line.
  const over = named(lines.concat("1 Swrods to Plowshares (TST) 1", "1 Swords to Plowshares (TST) 1", "1 Not A Card", "4 Plains"));
  for (const high of width < 900 ? [844, 760] : [height]) {
    const cut = await open(browser, width, high, over);
    const p = cut.p, tap = (l) => (width < 900 ? l.tap() : l.click());
    await tap(p.locator(width < 900 ? "#tabCut" : "#modeCut"));
    await p.waitForSelector("#stage .card");
    const line = p.locator("#importIssues .issue-line");
    const seen = () => p.evaluate(() => {
      const card = document.querySelector("#stage .card"), stage = document.getElementById("stage");
      stage.scrollTop = 0;
      const c = card.getBoundingClientRect(), s = stage.getBoundingClientRect(), a = document.getElementById("actions").getBoundingClientRect();
      const n = document.getElementById("importIssues").getBoundingClientRect();
      return { above: s.top - c.top, below: c.bottom - Math.min(s.bottom, a.top), notice: n.height };
    });
    for (let i = 0; i < 3; i++) {
      await p.waitForTimeout(700);
      const at = await seen();
      if (width < 900) {
        assert.ok(at.above <= 1 && at.below <= 1, "the whole card shows: " + width + "x" + high + " " + JSON.stringify(at));
        assert.ok(at.notice <= 60, "the notice is one line: " + at.notice);
        assert.equal(await line.innerText(), "Check 3 import lines");
      } else assert.equal(await line.isVisible(), false);
      if (i < 2) await tap(p.locator("#actions [data-choice=add]"));
    }
    if (process.env.UX_VIEWS) await p.screenshot({ path: process.env.UX_VIEWS + "/" + width + "x" + high + "-cut-notice.png" });
    if (width < 900) {
      assert.ok((await line.boundingBox()).height >= 44);
      await tap(line);
      await p.waitForTimeout(400);
      assert.equal(await line.getAttribute("aria-expanded"), "true");
      assert.ok(await p.locator("#importIssues").getByRole("button", { name: "Update List" }).isVisible());
      assert.ok((await seen()).above <= 1, "with the notice open the top of the card can still be reached");
      await tap(line);
      assert.equal(await p.locator("#importIssues").getByRole("button", { name: "Update List" }).isVisible(), false);
    }
    // Your Deck names the card that is in the deck, not the misspelled line.
    await p.evaluate(() => {
      document.getElementById("tabDeck").click();
      document.getElementById("cardsListBtn").click();
    });
    const rows = await p.locator("#allCardsList li span:not(.grpn)").allInnerTexts();
    assert.ok(rows.includes("Emeritus of Truce") && !rows.some((r) => /Swrods/.test(r)), rows.join());
    assert.match(await p.locator("#totalSec .copyhint").textContent(), /not found.*as written/);
    assert.deepEqual(cut.errors, []);
    await cut.ctx.close();
  }
  console.log(
    width,
    "a card sharing a name with another card's second half loads, misses stay honest",
  );
}
(async () => {
  const browser = await (apple ? webkit : chromium).launch({
    executablePath:
      (apple ? process.env.WEBKIT_BIN : process.env.CHROME_BIN) || undefined,
  });
  try {
    for (const [w, h] of [
      [390, 844],
      [1363, 936],
    ])
      await check(browser, w, h);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
