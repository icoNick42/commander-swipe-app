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
const cards = extra
  .concat(
    decks
      .flatMap((d) => d.cards.map((x) => x.card))
      .filter((c) => c.name !== "Swords to Plowshares"),
  )
  .map((c) => ({
    ...c,
    oracle_id: c.id,
    legalities: { commander: "legal" },
    prices: {},
    artist: "Test artist",
    image_uris: {
      normal: "https://cards.scryfall.io/normal/front/" + c.id + ".jpg",
    },
  }));
/** The service's answer, with its fault: a card already answered also takes any name printed on its other half. */
function answer(ids) {
  const data = [],
    not_found = [];
  ids.forEach((x) => {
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
      if (!ids) return r.fulfill({ json: { data: [], has_more: false } });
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
