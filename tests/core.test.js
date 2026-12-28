// Tests for core.js. Run from the app folder: node tests/core.test.js
// Uses only Node's built-in test runner (Node 18+); no packages.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const CS = require("../core.js");

const FIX = path.join(__dirname, "fixtures");
const read = (f) => fs.readFileSync(path.join(FIX, f), "utf8");
const exportText = read("zurgo_export.txt");
// edhrec_zurgo.json is a full copy of an EDHREC page, so it's kept out of the
// public repo (.gitignore). Tests that need it are skipped when it's missing.
const EDHREC_FILE = path.join(FIX, "edhrec_zurgo.json");
const edhrec = fs.existsSync(EDHREC_FILE)
  ? JSON.parse(fs.readFileSync(EDHREC_FILE, "utf8"))
  : null;
const needsEdhrec = {
  skip: edhrec ? false : "needs tests/fixtures/edhrec_zurgo.json (not in the public repo)",
};
// Two more EDHREC copies (Zurgo's budget and Tokens pages), also kept out of the repo.
const readOptional = (f) =>
  fs.existsSync(path.join(FIX, f)) ? JSON.parse(read(f)) : null;
const edhrecBudget = readOptional("edhrec_zurgo_budget.json");
const edhrecTokens = readOptional("edhrec_zurgo_tokens.json");
const needsSubPages = {
  skip:
    edhrec && edhrecBudget && edhrecTokens
      ? false
      : "needs the EDHREC copies in tests/fixtures (not in the public repo)",
};
const searchAll1 = JSON.parse(read("scryfall_search_all_p1.json"));
const searchAll2 = JSON.parse(read("scryfall_search_all_p2.json"));
const deckScry = JSON.parse(read("scryfall_deck.json"));
const recScry = JSON.parse(read("scryfall_recs.json"));
const removalSearch = JSON.parse(read("scryfall_search_removal.json"));

const parsed = CS.parseExport(exportText);
const deckNames = CS.deckNameSet(parsed.cards);
const matched = CS.matchCollection(parsed.cards, deckScry.data);

// A small in-memory stand-in for localStorage.
function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      m.set(k, String(v));
    },
    removeItem: (k) => {
      m.delete(k);
    },
    keys: () => [...m.keys()],
    // what the page's localStorage offers for listing keys
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    raw: m,
  };
}

// ------------------------------------------------------------- the done-test

test("done-test: export reads 97 lines with none left over", () => {
  assert.equal(parsed.cards.length, 97);
  assert.equal(parsed.unread.length, 0);
  assert.equal(
    parsed.cards.reduce((s, c) => s + c.qty, 0),
    100,
  );
});

test("done-test: commander is Zurgo, slug zurgo-stormrender", () => {
  const cands = CS.commanderCandidates(matched);
  assert.equal(cands[0].name, "Zurgo Stormrender");
  assert.deepEqual(cands[0].colorIdentity.slice().sort(), ["B", "R", "W"]);
  assert.equal(CS.commanderSlug(cands[0].name), "zurgo-stormrender");
  assert.equal(
    CS.edhrecUrl(cands[0].name),
    "https://json.edhrec.com/pages/commanders/zurgo-stormrender.json",
  );
});

test("done-test: no deck card and no basic land in any pile", needsEdhrec, () => {
  const piles = CS.buildEdhrecPiles(edhrec, deckNames);
  const edMap = CS.edhrecById(edhrec);
  piles.push(
    CS.buildRolePile(CS.ROLES[0], removalSearch.data, edMap, deckNames),
  );
  assert.ok(piles.length >= 6);
  for (const p of piles) {
    for (const c of p.cards) {
      assert.ok(
        !deckNames[CS.nameKey(c.name)],
        `${c.name} is in the deck but showed up in ${p.key}`,
      );
      assert.ok(!CS.isBasicLand(c.name), `${c.name} is a basic land`);
    }
  }
  // The sample is a real test of this: EDHREC recommends cards the deck already runs.
  const raw = CS.edhrecLists(edhrec).flatMap((cl) => cl.cardviews);
  assert.ok(
    raw.some((cv) => deckNames[CS.nameKey(cv.name)]),
    "fixture should contain deck cards to remove",
  );
});

test('done-test: copy-out text is one "1 Card Name" per line, nothing else', () => {
  let s = CS.newDeckState("Zurgo Stormrender");
  s = CS.decide(s, "a", "add");
  s = CS.decide(s, "b", "maybe");
  s = CS.decide(s, "c", "add");
  const names = {
    a: "Swords to Plowshares",
    b: "Skullclamp",
    c: "Wear // Tear",
  };
  const text = CS.copyOutText(CS.idsWith(s, "add").map((id) => names[id]));
  assert.equal(text, "1 Swords to Plowshares\n1 Wear // Tear");
  assert.match(text, /^(1 [^\n]+)(\n1 [^\n]+)*$/);
});

// ------------------------------------------------------------- reading exports

test("export: set, number and markers", () => {
  const first = parsed.cards[0];
  assert.deepEqual(
    { qty: first.qty, name: first.name, set: first.set, number: first.number },
    { qty: 1, name: "Zurgo Stormrender", set: "tdc", number: "10" },
  );
  const anim = parsed.cards.find((c) => c.name.startsWith("Anim Pakal"));
  assert.equal(anim.name, "Anim Pakal, Thousandth Moon"); // *F* removed
  assert.equal(anim.number, "300");
});

test("export: Moxfield single-slash double-faced names", () => {
  const seph = parsed.cards.find((c) => c.name.startsWith("Sephiroth"));
  assert.equal(
    seph.name,
    "Sephiroth, Fabled SOLDIER / Sephiroth, One-Winged Angel",
  );
  assert.equal(CS.frontName(seph.name), "Sephiroth, Fabled SOLDIER");
  assert.equal(CS.nameKey("Indulge / Excess"), CS.nameKey("Indulge // Excess"));
});

test("export: headers, comments, blanks, names only, and junk", () => {
  const text = [
    "\uFEFFCommander",
    "1 Zurgo Stormrender",
    "",
    "// a comment",
    "SIDEBOARD:",
    "1x Sol Ring",
    "2 Plains (THB) 250 *F* *E*",
    "  1 Lightning Bolt (2X2) 117  ",
    "this is not a card",
    "Deck",
  ].join("\r\n");
  const r = CS.parseExport(text);
  assert.deepEqual(
    r.cards.map((c) => [c.qty, c.name, c.set, c.number]),
    [
      [1, "Zurgo Stormrender", null, null],
      [1, "Sol Ring", null, null],
      [2, "Plains", "thb", "250"],
      [1, "Lightning Bolt", "2x2", "117"],
    ],
  );
  assert.deepEqual(r.unread, [{ lineNo: 9, text: "this is not a card" }]);
  assert.deepEqual(CS.parseExport("").cards, []);
  assert.deepEqual(CS.parseExport(null).unread, []);
});

// ------------------------------------------------------------- names and slugs

test("slug matches EDHREC for every single-faced card in the sample", needsEdhrec, () => {
  let checked = 0;
  for (const cl of CS.edhrecLists(edhrec)) {
    for (const cv of cl.cardviews) {
      if (cv.name.includes("//")) continue; // split cards keep both halves on EDHREC
      assert.equal(CS.commanderSlug(cv.name), cv.sanitized, cv.name);
      checked++;
    }
  }
  assert.ok(checked > 200);
});

test("slug: accents, apostrophes, double-faced commanders", () => {
  assert.equal(
    CS.commanderSlug("Lim-Dûl the Necromancer"),
    "lim-dul-the-necromancer",
  );
  assert.equal(
    CS.commanderSlug("Caesar, Legion's Emperor"),
    "caesar-legions-emperor",
  );
  assert.equal(
    CS.commanderSlug(
      "Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel",
    ),
    "sephiroth-fabled-soldier",
  );
});

test("basic lands, snow included; nonbasics are not", () => {
  assert.ok(CS.isBasicLand("Mountain"));
  assert.ok(CS.isBasicLand("Snow-Covered Swamp"));
  assert.ok(!CS.isBasicLand("Command Tower"));
  assert.ok(!CS.isBasicLand("Plains of Despair"));
});

// ------------------------------------------------------------- Scryfall

test("deck identifiers: 97, in 2 requests of at most 75", () => {
  const ids = CS.deckIdentifiers(parsed.cards);
  assert.equal(ids.length, 97);
  assert.deepEqual(ids[0], { set: "tdc", collector_number: "10" });
  assert.deepEqual(
    CS.chunk(ids, 75).map((c) => c.length),
    [75, 22],
  );
  assert.deepEqual(CS.deckIdentifiers([{ name: "Indulge / Excess" }]), [
    { name: "Indulge" },
  ]);
});

test("every export line is matched to its Scryfall card", () => {
  assert.equal(matched.filter((m) => !m.card).length, 0);
  const seph = matched.find((m) => m.line.name.startsWith("Sephiroth"));
  assert.equal(
    seph.card.name,
    "Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel",
  );
  // name-only lines match by name, front face included
  const byName = CS.matchCollection(
    [{ name: "Indulge / Excess" }],
    deckScry.data,
  );
  assert.equal(byName[0].card.name, "Indulge // Excess");
});

test("commander candidates are legendary creatures, in deck order, no duplicates", () => {
  const names = CS.commanderCandidates(matched).map((c) => c.name);
  assert.equal(names[0], "Zurgo Stormrender");
  assert.ok(names.includes("Adeline, Resplendent Cathar"));
  assert.ok(
    names.includes("Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel"),
  );
  assert.ok(!names.includes("Sol Ring"));
  assert.equal(new Set(names).size, names.length);
  const text = CS.commanderCandidates([
    {
      card: {
        id: "x",
        name: "Teferi, Temporal Archmage",
        type_line: "Legendary Planeswalker — Teferi",
        oracle_text: "Teferi can be your commander.",
      },
    },
  ]);
  assert.equal(text.length, 1);
});

test("slimCard: front face of double-faced cards, prices, Game Changers", () => {
  const seph = CS.slimCard(
    deckScry.data.find((c) => c.name.startsWith("Sephiroth")),
  );
  assert.ok(seph.image && seph.image.startsWith("https://"));
  assert.equal(seph.front, "Sephiroth, Fabled SOLDIER");
  assert.match(seph.frontType, /^Legendary Creature/);
  const all = recScry.data.map(CS.slimCard);
  assert.ok(
    all.every((c) => c.image),
    "every recommendation has an image",
  );
  assert.ok(all.some((c) => c.gameChanger));
  assert.ok(all.every((c) => !("usd" in c)), "cycle 29: no price kept");
});

test("role query and URL", () => {
  assert.equal(
    CS.roleQuery("removal", ["R", "W", "B"]),
    "id<=rwb f:commander otag:removal order:edhrec",
  );
  assert.equal(
    CS.roleQuery("ramp", []),
    "id<=c f:commander otag:ramp order:edhrec",
  );
  assert.equal(
    CS.roleSearchUrl("removal", ["R"]),
    "https://api.scryfall.com/cards/search?q=id%3C%3Dr%20f%3Acommander%20otag%3Aremoval%20order%3Aedhrec",
  );
});

// ------------------------------------------------------------- piles

test("EDHREC piles: expected piles, each card once per pile, ids match Scryfall", needsEdhrec, () => {
  const piles = CS.buildEdhrecPiles(edhrec, deckNames);
  assert.deepEqual(
    piles.map((p) => p.key),
    ["best", "creatures", "spells", "artifacts", "enchantments", "lands"],
  );
  const recIds = new Set(recScry.data.map((c) => c.id));
  for (const p of piles) {
    const ids = p.cards.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length, `duplicate in ${p.key}`);
    for (const c of p.cards) {
      assert.ok(recIds.has(c.id), `${c.name} has no Scryfall card`);
      assert.ok(c.inclusion >= 0 && c.inclusion <= 1);
    }
  }
  assert.equal(CS.edhrecIdentifiers(edhrec).length, recScry.data.length);
});

test("EDHREC piles: unknown sections go to Other; broken pages give no piles", () => {
  const page = {
    container: {
      json_dict: {
        cardlists: [
          {
            tag: "creatures",
            cardviews: [
              {
                id: "1",
                name: "Grizzly Bears",
                num_decks: 1,
                potential_decks: 2,
              },
            ],
          },
          {
            tag: "somethingnew",
            cardviews: [
              { id: "2", name: "Shock" },
              { id: "3", name: "Island" },
            ],
          },
        ],
      },
    },
  };
  const piles = CS.buildEdhrecPiles(page, {});
  assert.deepEqual(
    piles.map((p) => [p.key, p.cards.map((c) => c.name)]),
    [
      ["creatures", ["Grizzly Bears"]],
      ["other", ["Shock"]],
    ],
  );
  assert.equal(piles[0].cards[0].inclusion, 0.5);
  assert.deepEqual(CS.buildEdhrecPiles(null, {}), []);
  assert.deepEqual(CS.buildEdhrecPiles({ container: {} }, {}), []);
  assert.deepEqual(
    CS.buildEdhrecPiles(
      { container: { json_dict: { cardlists: [{ tag: "lands" }] } } },
      {},
    ),
    [],
  );
});

test("role pile: EDHREC cards first by synergy, then up to 25 Scryfall-only", needsEdhrec, () => {
  const edMap = CS.edhrecById(edhrec);
  const pile = CS.buildRolePile(
    CS.ROLES[0],
    removalSearch.data,
    edMap,
    deckNames,
  );
  const onE = pile.cards.filter((c) => c.onEdhrec);
  const offE = pile.cards.filter((c) => !c.onEdhrec);
  assert.ok(onE.length > 0);
  assert.equal(offE.length, 25);
  assert.equal(
    pile.cards.indexOf(offE[0]),
    onE.length,
    "EDHREC cards come first",
  );
  for (let i = 1; i < onE.length; i++)
    assert.ok(onE[i - 1].synergy >= onE[i].synergy);
  assert.equal(new Set(pile.cards.map((c) => c.id)).size, pile.cards.length);
});

test("role pile works with EDHREC missing", () => {
  const pile = CS.buildRolePile(
    CS.ROLES[0],
    removalSearch.data,
    {},
    deckNames,
    10,
  );
  assert.equal(pile.cards.length, 10);
  assert.ok(pile.cards.every((c) => !c.onEdhrec));
});

// ------------------------------------------------------------- filters

test("filters: Game Changers hidden by default, types; price never filters (cycle 29)", () => {
  const d = CS.defaultSettings();
  const gc = { gameChanger: true, usd: 1, frontType: "Artifact" };
  const bolt = { gameChanger: false, usd: 0.5, frontType: "Instant" };
  const golem = {
    gameChanger: false,
    usd: 30,
    frontType: "Artifact Creature — Golem",
  };
  const noPrice = { gameChanger: false, usd: null, frontType: "Land" };
  assert.equal(CS.passesFilters(gc, d), false);
  assert.equal(CS.passesFilters(gc, { ...d, hideGameChangers: false }), true);
  assert.equal(CS.passesFilters(golem, { ...d, maxPrice: 10 }), true, "an old saved max price does nothing");
  assert.equal(CS.passesFilters(noPrice, { ...d, maxPrice: 10 }), true);
  assert.deepEqual(CS.cardTypes(golem), ["creature", "artifact"]);
  assert.equal(CS.passesFilters(golem, { ...d, types: ["creature"] }), true);
  assert.equal(
    CS.passesFilters(bolt, { ...d, types: ["creature", "land"] }),
    false,
  );
  assert.equal(CS.passesFilters(undefined, d), false);
});

test("nextCards skips decided, missing details, and filtered cards; filters lose no swipes", () => {
  const pile = {
    cards: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "e" }],
  };
  const info = {
    a: { gameChanger: false, frontType: "Instant" },
    b: { gameChanger: true, frontType: "Instant" },
    c: { gameChanger: false, frontType: "Land" },
    e: { gameChanger: false, frontType: "Creature" }, // d has no details
  };
  let s = CS.decide(CS.newDeckState("X"), "a", "skip");
  const d = CS.defaultSettings();
  assert.deepEqual(
    CS.nextCards(pile, s, d, info, 3).map((c) => c.id),
    ["c", "e"],
  );
  assert.deepEqual(
    CS.nextCards(pile, s, { ...d, hideGameChangers: false }, info, 2).map(
      (c) => c.id,
    ),
    ["b", "c"],
  );
  assert.equal(s.decisions.a, "skip", "changing filters kept the swipe");
});

test("real data: Game Changers in the recommendations are hidden by default", needsEdhrec, () => {
  const info = Object.fromEntries(
    recScry.data.map((c) => [c.id, CS.slimCard(c)]),
  );
  const piles = CS.buildEdhrecPiles(edhrec, deckNames);
  const shown = piles.flatMap((p) =>
    CS.nextCards(p, CS.newDeckState("Z"), CS.defaultSettings(), info, 999),
  );
  assert.ok(shown.length > 100);
  assert.ok(shown.every((c) => !info[c.id].gameChanger));
});

// ------------------------------------------------------------- swipes and undo

test("decide, undo, clear, and lists in swipe order", () => {
  let s = CS.newDeckState("Zurgo Stormrender", 1);
  const before = JSON.stringify(s);
  s = CS.decide(s, "a", "add", 2);
  assert.equal(JSON.stringify(CS.newDeckState("Zurgo Stormrender", 1)), before);
  s = CS.decide(s, "b", "skip", 3);
  s = CS.decide(s, "c", "maybe", 4);
  s = CS.decide(s, "d", "add", 5);
  assert.deepEqual(CS.idsWith(s, "add"), ["a", "d"]);
  assert.deepEqual(CS.idsWith(s, "maybe"), ["c"]);
  let u = CS.undo(s, 6);
  assert.equal(u.id, "d");
  assert.deepEqual(CS.idsWith(u.state, "add"), ["a"]);
  assert.equal(s.decisions.d, "add", "undo did not change the old state");
  u = CS.undo(CS.undo(CS.undo(u.state).state).state);
  assert.equal(u.id, "a");
  assert.equal(CS.undo(u.state).id, null);
  const cleared = CS.clearDecision(s, "a");
  assert.equal(cleared.decisions.a, undefined);
  assert.ok(!cleared.history.includes("a"));
  // re-deciding a card moves it to the end and keeps one history entry
  const again = CS.decide(s, "a", "maybe");
  assert.deepEqual(again.history, ["b", "c", "d", "a"]);
  assert.throws(() => CS.decide(s, "x", "love"));
});

test("deck id: same deck gives the same id, in any order; a changed deck does not", () => {
  const id = CS.deckId("Zurgo Stormrender", parsed.cards);
  assert.match(id, /^zurgo-stormrender-[0-9a-f]{8}$/);
  assert.equal(
    CS.deckId("Zurgo Stormrender", parsed.cards.slice().reverse()),
    id,
  );
  assert.notEqual(CS.deckId("Zurgo Stormrender", parsed.cards.slice(1)), id);
});

// ------------------------------------------------------------- saved data

test("store: cs: prefix only, round trip, and other apps' keys untouched", () => {
  const mem = memoryStorage();
  mem.setItem("tb:settings", '{"theme":"dark"}');
  const store = CS.makeStore(mem);
  const deckId = CS.deckId("Zurgo Stormrender", parsed.cards);
  let s = CS.decide(CS.newDeckState("Zurgo Stormrender"), "a", "add", 9);
  assert.ok(CS.saveDeckState(store, deckId, s));
  assert.ok(CS.saveSettings(store, { ...CS.defaultSettings(), maxPrice: 5 }));
  assert.deepEqual(mem.keys().sort(), [
    "cs:deck2:" + deckId,
    "cs:settings",
    "tb:settings",
  ]);
  assert.equal(mem.getItem("tb:settings"), '{"theme":"dark"}');
  assert.deepEqual(CS.loadDeckState(store, deckId, "Zurgo Stormrender"), s);
  assert.equal(CS.loadSettings(store).maxPrice, 5);
  assert.ok(store.remove("settings"));
  assert.deepEqual(CS.loadSettings(store), CS.defaultSettings());
});

test("store: keeps working when storage is missing or throws", () => {
  const missing = CS.makeStore(null);
  assert.equal(missing.ok, false);
  assert.equal(missing.get("x", "fallback"), "fallback");
  assert.equal(missing.set("x", 1), false);
  const throwing = CS.makeStore({
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("blocked");
    },
  });
  assert.equal(throwing.get("x", 7), 7);
  assert.equal(throwing.set("x", 1), false);
  assert.equal(throwing.ok, false);
  assert.equal(throwing.remove("x"), false);
  assert.deepEqual(CS.loadDeckState(throwing, "d", "Z"), CS.newDeckState("Z"));
  assert.deepEqual(CS.loadSettings(throwing), CS.defaultSettings());
  // a page with no localStorage at all (Node has none)
  const auto = CS.makeStore();
  assert.equal(typeof auto.get("x", 1), "number");
});

test("saved data: broken or unknown saves start fresh; bad entries are dropped", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  mem.setItem("cs:deck:d", "not json{");
  assert.deepEqual(CS.loadDeckState(store, "d", "Z"), CS.newDeckState("Z"));
  mem.setItem("cs:deck:d", JSON.stringify({ v: 3, decisions: { a: "add" } }));
  assert.deepEqual(CS.loadDeckState(store, "d", "Z"), CS.newDeckState("Z"));
  mem.setItem(
    "cs:deck:d",
    JSON.stringify({
      v: 1,
      commander: "Z",
      decisions: { a: "add", b: "love", c: "maybe" },
      history: ["a", "b", "c", 5, "zz"],
      updated: 3,
    }),
  );
  // a v1 save (before cycle 8) comes back as v2: no card list, no cuts, no swipe places (cycle 56)
  assert.deepEqual(CS.loadDeckState(store, "d", "Z"), {
    v: 2,
    ctx: {},
    commander: "Z",
    cards: null,
    decisions: { a: "add", c: "maybe" },
    history: ["a", "c"],
    cuts: {},
    removed: [],
    updated: 3,
  });
  mem.setItem(
    "cs:settings",
    JSON.stringify({
      v: 1,
      hideGameChangers: "yes",
      maxPrice: -4,
      types: ["land", "dragon"],
    }),
  );
  assert.deepEqual(CS.loadSettings(store), {
    v: 1,
    hideGameChangers: true,
    maxPrice: null,
    types: ["land"],
  });
});

test("saved state: junk history ids named like built-in properties are dropped", () => {
  const s = CS.migrateDeckState({
    v: 1,
    commander: "Zurgo Stormrender",
    decisions: { abc: "add" },
    history: ["constructor", "abc", "toString", "__proto__"],
    updated: 1,
  });
  assert.deepEqual(s.history, ["abc"]);
  assert.deepEqual(Object.keys(s.decisions), ["abc"]);
});

// ------------------------------------------------------------- cycle 5: deeper data

test("role piles: 13 roles, unique keys, tutors leave lands out", () => {
  assert.equal(CS.ROLES.length, 13);
  assert.equal(new Set(CS.ROLES.map((r) => r.key)).size, 13);
  const tutors = CS.ROLES.find((r) => r.key === "tutors");
  assert.equal(
    CS.roleQuery(tutors.tag, ["R", "W", "B"], tutors.extra),
    "id<=rwb f:commander otag:tutor -t:land -otag:land-ramp order:edhrec",
  );
  const gy = CS.ROLES.find((r) => r.key === "gyhate");
  assert.equal(gy.label, "Graveyard hate");
  assert.equal(CS.roleQuery(gy.tag, ["G", "U"]), "id<=gu f:commander otag:graveyard-hate order:edhrec");
  // the first five are unchanged
  assert.deepEqual(
    CS.ROLES.slice(0, 5).map((r) => r.tag),
    ["removal", "ramp", "draw", "protection", "board-wipe"],
  );
});

test("everything query: colors, Commander-legal, no basics, most played first", () => {
  assert.equal(
    CS.everythingQuery(["R", "W", "B"]),
    "id<=rwb f:commander -t:basic order:edhrec",
  );
  assert.equal(CS.everythingQuery([]), "id<=c f:commander -t:basic order:edhrec");
  assert.equal(
    CS.searchUrl("a b"),
    "https://api.scryfall.com/cards/search?q=a%20b",
  );
});

test("next page: only Scryfall search links get through", () => {
  assert.equal(CS.safeNextPage(searchAll1), searchAll1.next_page);
  assert.equal(CS.safeNextPage({ has_more: false, next_page: searchAll1.next_page }), null);
  assert.equal(CS.safeNextPage({ has_more: true, next_page: "https://evil.example/cards/search?q=x" }), null);
  assert.equal(CS.safeNextPage({ has_more: true, next_page: "https://api.scryfall.com/cards/collection" }), null);
  assert.equal(CS.safeNextPage(null), null);
});

test("EDHREC page URLs: budget and themes; odd slugs refused", () => {
  assert.equal(
    CS.edhrecSubUrl("zurgo-stormrender", "budget"),
    "https://json.edhrec.com/pages/commanders/zurgo-stormrender/budget.json",
  );
  assert.equal(CS.edhrecSubUrl("zurgo-stormrender", "../x"), null);
  assert.equal(CS.edhrecSubUrl("zurgo-stormrender", "a/b"), null);
  assert.equal(CS.edhrecSubUrl("Zurgo", "tokens"), null);
  assert.equal(CS.edhrecSubUrl("zurgo-stormrender", ""), null);
});

test("EDHREC themes: most decks first, small and odd ones left out", needsEdhrec, () => {
  const themes = CS.edhrecThemes(edhrec);
  assert.ok(themes.length > 0 && themes.length <= 15);
  assert.equal(themes[0].slug, "tokens");
  assert.equal(themes[0].label, "Tokens");
  for (let i = 1; i < themes.length; i++)
    assert.ok(themes[i - 1].count >= themes[i].count);
  assert.ok(themes.every((t) => t.count >= 20));
  const made = CS.edhrecThemes({
    panels: {
      taglinks: [
        { slug: "ok", value: "OK", count: 50 },
        { slug: "../bad", value: "Bad", count: 99 },
        { slug: "budget", value: "Budget", count: 99 },
        { slug: "ok", value: "Twice", count: 40 },
        { slug: "few", value: "Few", count: 3 },
        { slug: "noname", count: 70 },
      ],
    },
  });
  assert.deepEqual(made, [{ slug: "ok", label: "OK", count: 50 }]);
  assert.deepEqual(CS.edhrecThemes({}), []);
  assert.deepEqual(CS.edhrecThemes(null), []);
});

test("theme and budget piles: no deck cards or basics, each card once, best first", needsSubPages, () => {
  for (const [key, page] of [["edhrec:budget", edhrecBudget], ["theme:tokens", edhrecTokens]]) {
    const pile = CS.buildEdhrecPagePile(key, "x", page, deckNames);
    assert.ok(pile.cards.length > 100, key + " has cards");
    assert.equal(new Set(pile.cards.map((c) => c.id)).size, pile.cards.length);
    for (const c of pile.cards) {
      assert.ok(!deckNames[CS.nameKey(c.name)], key + ": " + c.name + " is in the deck");
      assert.ok(!CS.isBasicLand(c.name));
      assert.equal(c.section, key);
      assert.equal(c.onEdhrec, true);
    }
  }
  // Top cards lead; New Cards (few decks yet) don't
  const top = CS.edhrecLists(edhrecBudget)
    .find((cl) => cl.tag === "topcards")
    .cardviews.find((cv) => !deckNames[CS.nameKey(cv.name)]);
  assert.equal(CS.buildEdhrecPagePile("b", "B", edhrecBudget, deckNames).cards[0].id, top.id);
  // the pages add cards the main page doesn't have
  const main = CS.edhrecById(edhrec);
  const budget = CS.buildEdhrecPagePile("b", "B", edhrecBudget, deckNames);
  assert.ok(budget.cards.filter((c) => !main[c.id]).length >= 10);
  assert.deepEqual(CS.buildEdhrecPagePile("k", "K", {}, deckNames).cards, []);
});

test("more search cards: only new ones, no deck cards, EDHREC numbers kept", needsEdhrec, () => {
  const edMap = CS.edhrecById(edhrec);
  const pile = { key: "all", cards: [] };
  pile.cards = CS.moreSearchCards(pile, searchAll1.data, edMap, deckNames);
  const n1 = pile.cards.length;
  assert.ok(n1 > 50);
  // page 1 again adds nothing
  assert.deepEqual(CS.moreSearchCards(pile, searchAll1.data, edMap, deckNames), []);
  const more = CS.moreSearchCards(pile, searchAll2.data, edMap, deckNames);
  assert.ok(more.length > 50);
  pile.cards = pile.cards.concat(more);
  assert.equal(new Set(pile.cards.map((c) => c.id)).size, pile.cards.length);
  for (const c of pile.cards) {
    assert.ok(!deckNames[CS.nameKey(c.name)], c.name + " is in the deck");
    assert.ok(!CS.isBasicLand(c.name));
    assert.equal(c.section, "all");
  }
  const onE = pile.cards.filter((c) => c.onEdhrec);
  assert.ok(onE.length > 0 && onE.every((c) => c.numDecks > 0));
  assert.ok(pile.cards.some((c) => !c.onEdhrec));
});

// ------------------------------------------------------------- synergy (Fit)

const deckSlims = deckScry.data.map(CS.slimCard);
const recSlims = recScry.data.map(CS.slimCard);
const byName = (list, n) => list.find((c) => c.name === n);
const zurgoProfile = CS.deckProfile(deckSlims, "Zurgo Stormrender");

test("synergy: reads what cards give and want", () => {
  const t = (n) => CS.cardTraits(byName(deckSlims, n) || byName(recSlims, n));
  const zurgo = t("Zurgo Stormrender");
  assert.ok(zurgo.gives.bodies && zurgo.gives.attacks && zurgo.gives.deaths, "mobilize tokens attack and die");
  assert.ok(zurgo.wants.deaths, "draws when an attacking token leaves");
  const seer = t("Viscera Seer");
  assert.ok(seer.wants.fodder && seer.gives.deaths, "sacrifice outlet");
  assert.ok(t("Blood Artist").wants.deaths, "'this creature or another creature dies'");
  assert.ok(t("Mahadi, Emporium Master").wants.deaths, "'each creature that died this turn'");
  assert.ok(t("The Masamune").wants.deaths, "'a creature dying'");
  assert.ok(t("Grim Hireling").wants.treasure && t("Grim Hireling").gives.treasure, "makes Treasure and sacrifices it");
  assert.ok(!t("Viscera Seer").gives.treasure, "no Treasure in its text");
  assert.ok(t("Pitiless Plunderer").gives.treasure);
  assert.ok(t("Skullclamp").gives.gear);
  assert.ok(t("Cathars' Crusade").wants.bodies && t("Cathars' Crusade").gives.counters);
  assert.ok(t("Sol Ring").roles.ramp);
  assert.ok(t("Swords to Plowshares").roles.removal);
  assert.ok(t("Ruinous Ultimatum").roles.wipes);
  assert.ok(t("Lightning Greaves").roles.protection);
  assert.ok(t("Emeritus of Woe // Demonic Tutor").roles.tutors, "both faces are read");
  const mesa = t("Arid Mesa");
  assert.ok(mesa.land && Object.keys(mesa.roles).length === 0, "lands get no roles");
  assert.ok(t("Stadium Headliner").tokenTypes.warrior, "mobilize makes Warriors");
});

test("synergy: the card's own name never counts as text", () => {
  const fake = { id: "x", name: "Soul Warden", text: "Whenever another creature enters, you gain 1 life." };
  assert.equal(CS.synText(fake), "whenever another creature enters, you gain 1 life.");
  const named = { id: "y", name: "Grim Hireling", text: "Grim Hireling attacks. This creature dies." };
  assert.equal(CS.synText(named), "~ attacks. ~ dies.");
});

test("synergy: deck profile finds the commander, skips basics, counts tribes and roles", () => {
  const p = zurgoProfile;
  assert.equal(p.commander.name, "Zurgo Stormrender");
  assert.ok(p.cards.every((c) => !CS.isBasicLand(c.name)));
  assert.equal(p.cards.length, deckSlims.filter((s) => !CS.isBasicLand(s.name)).length);
  assert.ok(p.typeCount.warrior >= 10, "Warrior creatures plus Warrior tokens, commander counted x3");
  assert.ok(p.roleCount.ramp >= 8 && p.roleCount.removal >= 1);
});

test("synergy: Fit is 0-100 with at most 3 reasons, for every recommendation", () => {
  for (const r of recSlims) {
    const f = CS.fitScore(r, zurgoProfile);
    assert.ok(Number.isInteger(f.score) && f.score >= 0 && f.score <= 100, r.name);
    assert.ok(Array.isArray(f.reasons) && f.reasons.length <= 3, r.name);
    if (f.score === 0) assert.equal(f.reasons.length, 0, r.name + ": no score, no reasons");
    for (const why of f.reasons) assert.ok(!/undefined|NaN/.test(why), r.name + ": " + why);
  }
});

test("synergy: Zurgo's real picks rank the way a player would expect", () => {
  const fit = (n) => CS.fitScore(byName(recSlims, n), zurgoProfile).score;
  // token makers that attack beat plain lands and plain removal
  assert.ok(fit("Legion Warboss") >= 75);
  assert.ok(fit("Legion Warboss") > fit("Path to Exile"));
  assert.equal(fit("Evolving Wilds"), 0);
  // a sacrifice outlet that makes its own fodder ties into the deck's sacrifice plan
  assert.ok(fit("Chittering Witch") >= 75);
  const w = CS.fitScore(byName(recSlims, "War Effort"), zurgoProfile);
  assert.match(w.reasons[0], /^Works with Zurgo Stormrender: /, "commander reason comes first");
  // a role the deck is short on is named
  const path = CS.fitScore(byName(recSlims, "Path to Exile"), zurgoProfile);
  assert.match(path.reasons.join(" "), /Removal \u00b7 deck has \d+, ~8 typical/);
  // Warrior payoff: Kor names Warriors, and the deck has plenty
  const kor = CS.cardTraits(byName(recSlims, "Kor, Cause of Vengeance"));
  assert.ok(/warriors you control/.test(kor.text));
});

test("synergy: the commander counts three times; one card can be left out", () => {
  const cmd = { id: "c", name: "Test Commander", types: "Legendary Creature \u2014 Elf", text: "Whenever a creature you control dies, draw a card." };
  const other = { id: "o", name: "Other Payoff", types: "Enchantment", text: "Whenever a creature you control dies, you gain 1 life." };
  const outlet = { id: "s", name: "Altar", types: "Artifact", text: "Sacrifice a creature: Add {C}{C}." };
  const vanilla = { id: "v", name: "Bear", types: "Creature \u2014 Bear", text: "" };
  const withCmd = CS.deckProfile([cmd, other], "Test Commander");
  const noCmd = CS.deckProfile([cmd, other], "Nobody");
  const a = CS.fitScore(outlet, withCmd);
  const b = CS.fitScore(outlet, noCmd);
  assert.ok(a.raw > b.raw, "linking to the commander is worth more");
  assert.ok(Math.abs(a.raw - (Math.sqrt(4) + 1)) < 1e-9 || a.raw > b.raw);
  assert.match(a.reasons[0], /^Works with Test Commander: death triggers/);
  assert.equal(CS.fitScore(vanilla, withCmd).score, 0);
  // leaving the payoff out drops the link to it
  assert.ok(CS.fitScore(outlet, withCmd, "o").raw < a.raw);
  // the biggest tie-in is named first
  const payoffs = [1, 2, 3, 4].map((i) => ({ id: "p" + i, name: "Payoff " + i, types: "Enchantment", text: "Whenever a creature you control dies, you gain 1 life." }));
  const lifer = { id: "l", name: "Lifer", types: "Enchantment", text: "Whenever you gain life, draw a card." };
  const both = { id: "b", name: "Both", types: "Artifact", text: "Sacrifice a creature: You gain 1 life." };
  const r = CS.fitScore(both, CS.deckProfile(payoffs.concat([lifer]), "")).reasons;
  assert.match(r[0], /^Makes creatures die \u00b7 4 cards use it$/);
  assert.match(r[1], /^Gains life \u00b7 1 card uses it$/);
  // empty or broken input doesn't throw
  assert.equal(CS.fitScore({ id: "z", name: "" }, CS.deckProfile([], "")).score, 0);
  assert.equal(CS.deckSynergy(CS.deckProfile([], ""), []).score, 0);
});

test("synergy: the deck's own score, plan, weakest links and staples", () => {
  const d = CS.deckSynergy(zurgoProfile, deckSlims);
  assert.ok(d.score >= 50 && d.score <= 95, "Zurgo deck score " + d.score);
  const top = d.plan.slice(0, 4).map((p) => p.label).sort();
  assert.deepEqual(top, ["attacks", "bodies", "deaths", "fodder"]);
  assert.ok(d.staples.includes("Sol Ring") && d.staples.includes("Swords to Plowshares"));
  const weakNames = d.weakest.map((w) => w.name);
  assert.ok(!weakNames.includes("Sol Ring"), "role cards aren't weak links");
  assert.ok(!weakNames.includes("Zurgo Stormrender"), "the commander isn't scored");
  for (let i = 1; i < d.weakest.length; i++)
    assert.ok(d.weakest[i - 1].score <= d.weakest[i].score, "weakest first");
  assert.ok(d.weakest.length <= 5 && d.scored > 30);
});

// ------------------------------------------------------------------ combos

// The combo file for Zurgo (made by tools/spellbook_combos.js from Commander
// Spellbook). Cycle 28: a fixed copy of the 2026-11-17 file, so refreshing
// the live combos/ files (as every benchmark now does) can't move the tests.
const comboFile = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures", "combos_zurgo_2026-11-17.json"), "utf8"),
);
const MARDU = ["R", "W", "B"];

// A small find-my-combos reply, shaped like Spellbook's.
function spellbookVariant(id, names, extra) {
  return Object.assign(
    {
      id: id,
      uses: names.map((n) => ({ card: { name: n }, mustBeCommander: false })),
      identity: "B",
      produces: [1, 2, 3, 4].map((i) => ({ feature: { name: "Result " + i } })),
      bracketTag: "E",
      popularity: 10,
      requires: [],
      notablePrerequisites: "",
      description: "Long steps we don't keep.",
    },
    extra || {},
  );
}

test("combos: trimming a Spellbook reply", () => {
  const reply = {
    results: {
      identity: "RWB",
      included: [spellbookVariant("1-2", ["A Card", "B Card"], { popularity: 5 })],
      almostIncluded: [
        spellbookVariant("1-3", ["A Card", "C Card"], {
          popularity: 50,
          notablePrerequisites: "x".repeat(300),
          requires: [{ template: { name: "Persist Creature" } }],
        }),
        spellbookVariant("1-2", ["A Card", "B Card"]), // already seen
        spellbookVariant("9", ["Broken", null].map((n) => n)), // a use without a card
        { id: "8", uses: "nope" },
        null,
      ],
      almostIncludedByAddingColors: [spellbookVariant("7", ["Off Color"])],
    },
  };
  reply.results.almostIncluded[2].uses[1] = {};
  const t = CS.trimSpellbook(reply, "Test Commander", "2026-11-17");
  assert.equal(t.v, 1);
  assert.equal(t.identity, "RWB");
  assert.equal(t.commander, "Test Commander");
  assert.deepEqual(
    t.combos.map((c) => c.id),
    ["1-3", "1-2"],
    "most popular first; duplicates, broken and off-color combos left out",
  );
  const c = t.combos[0];
  assert.deepEqual(c.cards, ["A Card", "C Card"]);
  assert.equal(c.produces.length, 3);
  assert.deepEqual(c.needs, ["Persist Creature"]);
  assert.equal(c.note.length, 200);
  assert.ok(c.note.endsWith("..."));
  assert.equal(c.description, undefined, "Spellbook's steps aren't copied");
  assert.deepEqual(CS.trimSpellbook(null, "X", "").combos, []);
});

test("combos: brackets, colors and the file address", () => {
  assert.deepEqual(CS.comboBracket("E"), { n: 1, label: "Exhibition" });
  assert.equal(CS.comboBracket("R").n, 4);
  assert.equal(CS.comboBracket("?").n, null, "unknown has no bracket");
  assert.ok(CS.identityFits("RB", MARDU));
  assert.ok(CS.identityFits("C", MARDU));
  assert.ok(CS.identityFits("", MARDU));
  assert.ok(!CS.identityFits("G", MARDU));
  assert.ok(CS.identityFits("w", MARDU));
  assert.equal(CS.comboFileUrl("Zurgo Stormrender"), "combos/zurgo-stormrender.json");
  assert.equal(CS.comboFileUrl(""), null);
  assert.equal(CS.comboLink("2577-4050"), "https://commanderspellbook.com/combo/2577-4050/");
});

test("combos: what the deck has and what's one card away", () => {
  const file = {
    v: 1,
    combos: [
      { id: "a", cards: ["Altar", "Engine"], identity: "B", bracket: "E", popularity: 1, needs: [], commanderOnly: [] },
      { id: "b", cards: ["Altar", "Engine"], identity: "B", bracket: "E", popularity: 2, needs: ["Persist Creature"], commanderOnly: [] },
      { id: "c", cards: ["Altar", "Zombie"], identity: "B", bracket: "S", popularity: 99, needs: [], commanderOnly: [] },
      { id: "d", cards: ["Engine", "Loop"], identity: "B", bracket: "E", popularity: 3, needs: [], commanderOnly: [] },
      { id: "e", cards: ["Altar", "Loop"], identity: "RB", bracket: "C", popularity: 4, needs: [], commanderOnly: [] },
      { id: "f", cards: ["Altar", "Zombie"], identity: "B", bracket: "E", popularity: 5, needs: [], commanderOnly: [] },
      { id: "g", cards: ["Altar", "Elf"], identity: "G", bracket: "E", popularity: 50, needs: [], commanderOnly: [] },
      { id: "h", cards: ["Altar", "Boss"], identity: "B", bracket: "E", popularity: 50, needs: [], commanderOnly: ["Boss"] },
      { id: "i", cards: ["Two", "Away"], identity: "B", bracket: "E", popularity: 50, needs: [], commanderOnly: [] },
      { id: "j", cards: ["Altar", "Swamp"], identity: "B", bracket: "E", popularity: 50, needs: [], commanderOnly: [] },
      null,
      { id: "k", cards: [] },
    ],
  };
  const names = CS.deckNameSet([{ name: "Altar" }, { name: "Engine" }]);
  const d = CS.deckCombos(file, names, ["R", "B"]);
  assert.deepEqual(d.inDeck.map((c) => c.id), ["a"]);
  assert.deepEqual(d.needsPiece.map((c) => c.id), ["b"]);
  // cycle 92: each of these is two cards with nothing else needed, so bracket 4 at least (Wizards' Dec 14 2026 rules:
  // no two-card combos in brackets 1-3). Zombie and Loop each complete 2; Zombie's are more popular
  assert.deepEqual(d.oneAway.map((g) => g.name), ["Zombie", "Loop"]);
  const loop = d.oneAway[1];
  assert.equal(loop.best, 4);
  assert.deepEqual(loop.combos.map((c) => c.id), ["e", "d"], "same bracket: more popular first");
  assert.deepEqual(loop.combos[1].others, ["Engine"]);
  assert.equal(loop.combos[1].bracketLabel, "Two-card");
  const zombie = d.oneAway[0];
  assert.deepEqual(zombie.combos.map((c) => c.id), ["c", "f"]);
  // a bigger combo keeps Spellbook's tag, and the lowest bracket still comes first
  const big = {
    v: 1,
    combos: [
      { id: "x", cards: ["Altar", "Engine", "Loop"], identity: "B", bracket: "S", popularity: 1, needs: [], commanderOnly: [] },
      { id: "y", cards: ["Altar", "Loop"], identity: "B", bracket: "E", popularity: 9, needs: [], commanderOnly: [] },
    ],
  };
  assert.deepEqual(CS.deckCombos(big, names, ["B"]).oneAway[0].combos.map((c) => [c.id, c.bracketN]), [["x", 3], ["y", 4]]);
  // nothing for the wrong file version or junk
  assert.deepEqual(CS.deckCombos({ v: 2, combos: file.combos }, names, MARDU).oneAway, []);
  assert.deepEqual(CS.deckCombos(null, names, MARDU).inDeck, []);
});

test("combos: the real Zurgo file against the sample deck", () => {
  assert.equal(comboFile.v, 1);
  assert.equal(comboFile.commander, "Zurgo Stormrender");
  const d = CS.deckCombos(comboFile, deckNames, MARDU);
  assert.equal(d.inDeck.length, 0);
  assert.equal(d.needsPiece.length, 6, "the Cathars' Crusade loops that need a persist creature");
  assert.ok(d.oneAway.length >= 30, "one card away: " + d.oneAway.length);
  assert.equal(d.oneAway[0].name, "Gravecrawler");
  d.oneAway.forEach((g) => {
    assert.ok(!deckNames[g.key], g.name + " is already in the deck");
    g.combos.forEach((c) => assert.ok(CS.identityFits(c.identity, MARDU)));
  });
  for (let i = 1; i < d.oneAway.length; i++)
    assert.ok(d.oneAway[i - 1].best <= d.oneAway[i].best, "lowest bracket first");
});

test("combos: the Combos pile", () => {
  const oneAway = [
    { name: "Loop", key: "loop" },
    { name: "Nowhere", key: "nowhere" },
    { name: "Zombie", key: "zombie" },
    { name: "Altar", key: "altar" },
  ];
  const scry = [
    { id: "s-loop", name: "Loop" },
    { id: "s-zombie", name: "Zombie" },
    { id: "s-altar", name: "Altar" },
  ];
  const edhrecMap = {
    "s-loop": { id: "s-loop", name: "Loop", synergy: 0.3, inclusion: 0.2, onEdhrec: true },
    "e-zombie": { id: "e-zombie", name: "Zombie", synergy: 0.1, inclusion: 0.1, onEdhrec: true },
  };
  const pile = CS.buildComboPile(oneAway, scry, edhrecMap, CS.deckNameSet([{ name: "Altar" }]));
  assert.equal(pile.key, "combos");
  assert.deepEqual(pile.cards.map((c) => c.id), ["s-loop", "e-zombie"], "EDHREC's id wins, even by name");
  assert.equal(pile.cards[0].synergy, 0.3);
  assert.ok(pile.cards.every((c) => c.section === "combos"));
  const plain = CS.buildComboPile(oneAway, scry, {}, {});
  assert.equal(plain.cards.length, 3);
  assert.equal(plain.cards[0].onEdhrec, false);
  assert.deepEqual(CS.buildComboPile(null, null, null, null).cards, []);
});

test("combos: the Zurgo Combos pile from real Scryfall cards", () => {
  const scry = JSON.parse(read("scryfall_combos.json")).data;
  const d = CS.deckCombos(comboFile, deckNames, MARDU);
  const pile = CS.buildComboPile(d.oneAway, scry, CS.edhrecById(edhrec || {}), deckNames);
  assert.equal(pile.cards.length, d.oneAway.length, "every one-away card found on Scryfall");
  assert.equal(pile.cards[0].name, "Gravecrawler");
  assert.equal(new Set(pile.cards.map((c) => c.id)).size, pile.cards.length);
});
// ------------------------------------------------------------- cycle 8: edited decks and cuts

const zurgoSlims = deckSlims; // zurgoProfile (above) is built from these
const zurgoSyn = CS.deckSynergy(zurgoProfile, zurgoSlims);
const BOM = String.fromCharCode(0xfeff);

/** The Zurgo export with some lines dropped and some added (an edited deck). */
function editedExport(drop, add) {
  const lines = exportText
    .split(/\r?\n/)
    .filter((l) => !drop.some((d) => l.startsWith("1 " + d + " ")));
  return lines.concat(add.map((n) => "1 " + n)).join("\n");
}

test("deck state v2: new state, migration from v1, cuts and removed cleaned", () => {
  const keys = CS.deckKeys(parsed.cards);
  assert.equal(keys.length, new Set(keys).size);
  assert.deepEqual(keys, keys.slice().sort());
  const fresh = CS.newDeckState("Zurgo Stormrender", 5, keys);
  assert.equal(fresh.v, 2);
  assert.deepEqual(fresh.cards, keys);
  assert.notEqual(fresh.cards, keys, "a copy, not the caller's array");
  assert.deepEqual(fresh.cuts, {});
  assert.deepEqual(fresh.removed, []);
  const m = CS.migrateDeckState({
    v: 2,
    commander: "Z",
    cards: ["a", 7, "b"],
    decisions: { x: "add" },
    history: ["x"],
    cuts: { "Sol Ring": 1, Bad: 0, Worse: 1.5, Huge: 500, Text: "1", "": 1 },
    removed: ["gone", 3],
    updated: 4,
  });
  assert.deepEqual(m.cards, ["a", "b"]);
  assert.deepEqual(m.cuts, { "Sol Ring": 1 });
  assert.deepEqual(m.removed, ["gone"]);
  const arr = CS.migrateDeckState({
    v: 2,
    commander: "Z",
    decisions: {},
    history: [],
    cuts: ["x"],
    removed: "x",
  });
  assert.deepEqual(arr.cuts, {});
  assert.deepEqual(arr.removed, []);
  assert.equal(arr.cards, null);
  // swipes keep cards and cuts; Undo is for swipes only
  const s = CS.decide(CS.cutOne(fresh, "Spirit Mantle", 1, 6), "id1", "add", 7);
  assert.deepEqual(s.cuts, { "Spirit Mantle": 1 });
  assert.deepEqual(s.cards, keys);
  assert.deepEqual(CS.undo(s, 8).state.cuts, { "Spirit Mantle": 1 });
});

test("saved data: v2 saves use their own key; v1 saves are read, never changed", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  const id = CS.deckId("Zurgo Stormrender", parsed.cards);
  assert.equal(CS.deckKey(id), "deck2:" + id);
  assert.equal(CS.oldDeckKey(id), "deck:" + id);
  const v1 = JSON.stringify({
    v: 1,
    commander: "Zurgo Stormrender",
    decisions: { a: "add" },
    history: ["a"],
    updated: 2,
  });
  mem.setItem("cs:deck:" + id, v1);
  const loaded = CS.loadDeckState(store, id, "Zurgo Stormrender");
  assert.equal(loaded.v, 2);
  assert.deepEqual(loaded.decisions, { a: "add" });
  assert.equal(CS.readDeckState(store, id), null, "no v2 save yet");
  CS.saveDeckState(store, id, CS.decide(loaded, "b", "skip", 3));
  assert.equal(
    mem.getItem("cs:deck:" + id),
    v1,
    "the v1 save is left exactly as it was",
  );
  // a page from before cycle 8 writing its v1 key can't touch the v2 save
  mem.setItem(
    "cs:deck:" + id,
    JSON.stringify({
      v: 1,
      commander: "Zurgo Stormrender",
      decisions: { z: "skip" },
      history: ["z"],
      updated: 9,
    }),
  );
  assert.deepEqual(CS.loadDeckState(store, id, "Zurgo Stormrender").decisions, {
    a: "add",
    b: "skip",
  });
});

test("cuts: one copy at a time, capped, taken back, counted", () => {
  const s0 = CS.newDeckState("Z", 1, []);
  const s1 = CS.cutOne(s0, "Mountain", 2, 2);
  const s2 = CS.cutOne(s1, "Mountain", 2, 3);
  const s3 = CS.cutOne(s2, "Mountain", 2, 4);
  assert.deepEqual(s0.cuts, {}, "the old state is unchanged");
  assert.deepEqual(s2.cuts, { Mountain: 2 });
  assert.deepEqual(s3.cuts, { Mountain: 2 }, "no more cuts than copies");
  assert.equal(CS.cutCount(CS.cutOne(s3, "Sol Ring", 1).cuts), 3);
  const back = CS.uncutOne(s3, "Mountain", 5);
  assert.deepEqual(back.cuts, { Mountain: 1 });
  assert.deepEqual(CS.uncutOne(back, "Mountain").cuts, {});
  assert.deepEqual(
    CS.uncutOne(s0, "constructor").cuts,
    {},
    "unknown names do nothing",
  );
  assert.deepEqual(CS.cutOne(s0, "constructor", 1).cuts, { constructor: 1 });
});

test("cuts: liveCuts drops cards no longer in the main deck and caps at copies", () => {
  const cards = CS.parseExport(
    "1 Sol Ring (C21) 263\n2 Mountain (THB) 253 *F*\n1 Emeritus of Woe / Demonic Tutor (SOS) 324\n\nSIDEBOARD:\n1 Spirit Mantle",
  ).cards;
  const live = CS.liveCuts(
    {
      "Sol Ring": 1,
      Mountain: 5,
      "Spirit Mantle": 1,
      "Emeritus of Woe // Demonic Tutor": 1,
    },
    cards,
  );
  assert.deepEqual(
    live,
    { "Sol Ring": 1, Mountain: 2, "Emeritus of Woe / Demonic Tutor": 1 },
    "a sideboard card isn't in the deck",
  );
  assert.deepEqual(CS.liveCuts(null, cards), {});
});

test("export sections: sideboard and maybeboard cards are marked and not counted", () => {
  const p = CS.parseExport(
    "Commander:\n1 Zurgo Stormrender\nDeck:\n1 Sol Ring\n\nSIDEBOARD:\n2 Shock\nMaybeboard\n1 Bolt",
  );
  assert.deepEqual(
    p.cards.map((c) => c.side),
    [false, false, true, true],
  );
  assert.equal(CS.deckSize(p.cards), 2);
  assert.ok(parsed.cards.every((c) => c.side === false));
});

test("edited deck: the old save is found and carried over", () => {
  const oldKeys = CS.deckKeys(parsed.cards);
  const edited = CS.parseExport(
    editedExport(
      ["Spirit Mantle", "Dawn Charm"],
      ["Teysa Karlov", "Zulaport Cutthroat", "Mondrak, Glory Dominus"],
    ),
  );
  const newKeys = CS.deckKeys(edited.cards);
  assert.notEqual(
    CS.deckId("Zurgo Stormrender", edited.cards),
    CS.deckId("Zurgo Stormrender", parsed.cards),
  );
  let old = CS.newDeckState("Zurgo Stormrender", 1, oldKeys);
  old = CS.decide(old, "teysa", "add", 2);
  old = CS.decide(old, "x", "skip", 3);
  old = CS.cutOne(old, "Spirit Mantle", 1, 4);
  old = CS.cutOne(old, "Ashnod's Altar", 1, 5);
  const oldKey = CS.deckKey(CS.deckId("Zurgo Stormrender", parsed.cards));
  const found = CS.findCarrySource(
    [{ key: oldKey, state: old }],
    "zurgo-stormrender",
    newKeys,
  );
  assert.equal(found.key, oldKey);
  assert.ok(found.overlap > 0.9 && found.overlap < 1, found.overlap);
  const carried = CS.carryOver(found.state, newKeys, edited.cards, 9);
  assert.deepEqual(carried.decisions, old.decisions, "swipes come along");
  assert.deepEqual(carried.history, old.history);
  assert.deepEqual(carried.cards, newKeys);
  assert.deepEqual(
    carried.cuts,
    { "Ashnod's Altar": 1 },
    "Spirit Mantle was cut in Moxfield: done",
  );
  assert.deepEqual(carried.removed, ["dawn charm", "spirit mantle"]);
  assert.equal(carried.updated, 9);
  assert.equal(old.cuts["Spirit Mantle"], 1, "the old state is unchanged");
  // a card put back in the deck comes off `removed`
  const again = CS.carryOver(carried, oldKeys, parsed.cards, 10);
  // and the cards that left this time are added (Dawn Charm and Spirit Mantle are back)
  assert.deepEqual(again.removed, ["mondrak, glory dominus", "teysa karlov", "zulaport cutthroat"]);
});

test("edited deck: which saves can be carried over", () => {
  const keys = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
  const st = (cards, updated, swiped = true) => {
    let s = CS.newDeckState("Z", updated, cards);
    if (swiped) s = CS.decide(s, "id" + updated, "skip", updated);
    return s;
  };
  const k = (h) => "deck2:zurgo-stormrender-" + h;
  const v1 = CS.migrateDeckState({
    v: 1,
    commander: "Z",
    decisions: { a: "add" },
    history: ["a"],
    updated: 99,
  });
  // another commander, a commander whose slug only starts the same, an empty
  // save, too different, a v1 save (no card list), a v1 key name
  assert.equal(
    CS.findCarrySource(
      [
        {
          key: "deck2:adeline-resplendent-cathar-0000000a",
          state: st(keys, 1),
        },
        {
          key: "deck2:zurgo-stormrender-the-second-0000000b",
          state: st(keys, 2),
        },
        { key: k("0000000c"), state: st(keys, 3, false) },
        { key: k("0000000d"), state: st(["a", "b", "c", "x", "y", "z"], 4) },
        { key: k("0000000e"), state: v1 },
        { key: "deck:zurgo-stormrender-0000000f", state: st(keys, 5) },
      ],
      "zurgo-stormrender",
      keys,
    ),
    null,
  );
  // 60% shared is enough; more shared wins over more recent
  const six = keys.slice(0, 6).concat(["p", "q", "r", "s"]);
  const nine = keys.slice(0, 9).concat(["p"]);
  const r = CS.findCarrySource(
    [
      { key: k("00000002"), state: st(six, 50) },
      { key: k("00000003"), state: st(nine, 10) },
    ],
    "zurgo-stormrender",
    keys,
  );
  assert.equal(r.key, k("00000003"));
  assert.equal(r.overlap, 0.9);
  assert.equal(
    CS.findCarrySource(
      [{ key: k("00000002"), state: st(six, 50) }],
      "zurgo-stormrender",
      keys,
    ).overlap,
    0.6,
  );
  // same overlap: the most recent
  const tie = CS.findCarrySource(
    [
      { key: k("00000004"), state: st(nine, 10) },
      { key: k("00000005"), state: st(nine, 20) },
    ],
    "zurgo-stormrender",
    keys,
  );
  assert.equal(tie.key, k("00000005"));
  // a save with only cuts still counts
  const cutsOnly = CS.cutOne(CS.newDeckState("Z", 1, nine), "a", 1, 2);
  assert.ok(
    CS.findCarrySource(
      [{ key: k("00000006"), state: cutsOnly }],
      "zurgo-stormrender",
      keys,
    ),
  );
  assert.equal(CS.findCarrySource(null, "x", null), null);
});

test("store: keys() and savedDecksFor list v2 decks only, and survive broken storage", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  mem.setItem("tb:deck2:zurgo-stormrender-00000001", "{}");
  mem.setItem("cs:deck2:zurgo-stormrender-00000002", "not json{");
  mem.setItem(
    "cs:deck:zurgo-stormrender-00000007",
    JSON.stringify({ v: 1, commander: "Z", decisions: {}, history: [] }),
  );
  store.set("deck2:zurgo-stormrender-00000003", CS.newDeckState("Z", 1, ["a"]));
  store.set(
    "deck2:adeline-resplendent-cathar-00000004",
    CS.newDeckState("A", 1, ["a"]),
  );
  store.set("settings", CS.defaultSettings());
  assert.deepEqual(store.keys().sort(), [
    "deck2:adeline-resplendent-cathar-00000004",
    "deck2:zurgo-stormrender-00000002",
    "deck2:zurgo-stormrender-00000003",
    "deck:zurgo-stormrender-00000007",
    "settings",
  ]);
  const saved = CS.savedDecksFor(store, "zurgo-stormrender");
  assert.deepEqual(
    saved.map((e) => e.key),
    ["deck2:zurgo-stormrender-00000003"],
    "unreadable and v1 saves left out",
  );
  assert.deepEqual(CS.makeStore(null).keys(), []);
  const throwing = CS.makeStore({
    get length() {
      throw new Error("blocked");
    },
    getItem() {
      throw new Error("blocked");
    },
  });
  assert.deepEqual(throwing.keys(), []);
  assert.deepEqual(CS.savedDecksFor(throwing, "z"), []);
});

test("Added list: picks in the deck now, and picks cut from it since, come off", () => {
  const names = {
    a: "Teysa Karlov",
    b: "Sol Ring",
    c: null,
    d: "Mondrak, Glory Dominus",
    e: "Zulaport Cutthroat",
  };
  const split = CS.splitAdded(
    ["a", "b", "c", "d", "e"],
    (id) => names[id],
    deckNames,
    ["zulaport cutthroat"],
  );
  assert.deepEqual(split.inDeck, ["b"]);
  assert.deepEqual(
    split.gone,
    ["e"],
    "added, put in the deck, cut later: not a pick again",
  );
  assert.deepEqual(
    split.pending,
    ["a", "c", "d"],
    "a name still loading counts as still to add",
  );
  assert.deepEqual(CS.splitAdded(["e"], (id) => names[id], deckNames).pending, [
    "e",
  ]);
});

test("whole-deck copy: cuts come off, printings and marks stay, picks after the main list", () => {
  assert.equal(CS.deckSize(parsed.cards), 100);
  const text = CS.updatedDeckText(
    exportText,
    { "Spirit Mantle": 1, Mountain: 1, "Emeritus of Woe // Demonic Tutor": 1 },
    ["Teysa Karlov", "Fell the Profane // Fell Mire"],
  );
  const lines = text.split("\n");
  assert.ok(!lines.some((l) => l.startsWith("1 Spirit Mantle")));
  assert.ok(
    !lines.some((l) => l.includes("Emeritus of Woe")),
    "a '/' card is matched by its front face",
  );
  assert.ok(
    lines.includes("1 Mountain (THB) 253 *F*"),
    "2 Mountains become 1, printing and foil kept",
  );
  assert.ok(
    lines.includes("1 Sol Ring (PFDN) 1 *F*"),
    "untouched lines stay as they were",
  );
  assert.deepEqual(lines.slice(-2), [
    "1 Teysa Karlov",
    "1 Fell the Profane // Fell Mire",
  ]);
  assert.equal(CS.deckSize(CS.parseExport(text).cards), 100 - 3 + 2);
  // section headers, comments and blank lines stay; a BOM is dropped
  const odd = CS.updatedDeckText(
    BOM +
      "// my deck\nCommander:\n1 Zurgo Stormrender\n\nDeck:\n3 Plains\n1 Sol Ring\n\n",
    { Plains: 5, "Sol Ring": 1 },
    [],
  );
  assert.equal(odd, "// my deck\nCommander:\n1 Zurgo Stormrender\n\nDeck:");
  assert.equal(
    CS.updatedDeckText(exportText, {}, []),
    exportText.replace(/\s+$/, ""),
  );
  // picks go before a sideboard; sideboard cards are never cut
  const sb = CS.updatedDeckText(
    "1 Zurgo Stormrender\n1 Sol Ring\n\nSIDEBOARD:\n1 Shock\n1 Sol Ring",
    { "Sol Ring": 2 },
    ["Bolt"],
  );
  assert.equal(
    sb,
    "1 Zurgo Stormrender\n1 Bolt\n\nSIDEBOARD:\n1 Shock\n1 Sol Ring",
  );
});

test("cut ideas: never the commander, lands, staples, role keepers or combo pieces", () => {
  const ideas = CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {});
  const names = ideas.map((x) => x.name);
  // cycle 11: wider labels raised the deck's average Fit (Impact Tremors and
  // Warleader's Call now pay off creatures entering), so fewer weak-fit ideas
  // cycle 15: 3 without EDHREC numbers (Reconnaissance feeds Zurgo's attacks)
  // cycle 23: 2 (Dark Prophecy draws on every death: an engine that ties in isn't spare card draw)
  // cycle 31: 1 (Reconnaissance makes Zurgo's attacks free: attack help, no longer a weak tie-in)
  assert.ok(ideas.length >= 1, ideas.length);
  assert.ok(!names.includes("Reconnaissance"), "cycle 31: Reconnaissance isn't a cut idea in a deck full of attack triggers");
  assert.ok(!names.includes("Zurgo Stormrender"));
  assert.ok(
    !names.some((n) => /Badlands|Command Tower|Arid Mesa|Urza's Saga/.test(n)),
    "no lands",
  );
  assert.ok(
    !names.includes("Sol Ring") && !names.includes("Arcane Signet"),
    "staples are kept",
  );
  assert.ok(
    !names.includes("Swords to Plowshares"),
    "removal is under its typical count, so it's kept",
  );
  // not staples (EDHREC rank over 500), kept only because removal (4) and
  // board wipes (1) are under their typical counts
  assert.ok(
    !names.includes("Grim Hireling") && !names.includes("Ruinous Ultimatum"),
  );
  assert.ok(ideas.every((x) => x.reasons.length && x.fit < 75));
  for (let i = 1; i < ideas.length; i++)
    assert.ok(ideas[i - 1].score >= ideas[i].score);
  // what's protected or already cut drops out
  const first = ideas[0].name;
  // cycle 31: one idea left in this deck, so protecting and cutting are checked one at a time
  const kept = CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, { protect: { [CS.nameKey(first)]: true } }).map((x) => x.name);
  const gone = CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, { cuts: { [first]: 1 } }).map((x) => x.name);
  assert.ok(!kept.includes(first) && !gone.includes(first));
  assert.equal(kept.length, ideas.length - 1);
  assert.equal(gone.length, ideas.length - 1);
  assert.deepEqual(
    CS.cutSuggestions({ cards: [], roleCount: {} }, null, [], null),
    [],
  );
});

test("swap ideas: same job first; a land pairs with a basic", () => {
  // cycle 18: protection is never surplus now, so the swap pool (CS.cutCandidates, as the page uses) supplies one
  // (role cards only: among cards with a job, the same job comes first)
  const sugg = CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {}); // the land checks below use the cut ideas, as before
  const ideas = CS.cutCandidates(zurgoProfile, zurgoSyn, zurgoSlims, {}).filter((x) => x.roles.length);
  const protCut = ideas.find((x) => x.roles.includes("protection"));
  assert.ok(
    protCut,
    "the Zurgo deck has a protection card among its swap candidates",
  );
  const shield = {
    id: "test-shield",
    name: "Test Shield",
    typeLine: "Instant",
    frontType: "Instant",
    types: "Instant",
    oracle: "Creatures you control gain indestructible until end of turn.",
    text: "Creatures you control gain indestructible until end of turn.",
    manaCost: "{1}{W}",
    cmc: 2,
  };
  const swaps = CS.swapSuggestions(
    shield,
    ideas,
    zurgoProfile,
    parsed.cards,
    {},
  );
  assert.ok(swaps.length >= 1 && swaps.length <= 5); // cycle 16: up to 5, so the prompt has other options
  assert.match(swaps[0].why, /same job: protection/);
  const land = recScry.data
    .map(CS.slimCard)
    .find((c) => /^Land/.test(c.typeLine));
  // cycle 15: like for like; a land never pairs with a spell while the deck has its lands
  const landSwaps = CS.swapSuggestions(
    land,
    sugg,
    zurgoProfile,
    parsed.cards,
    {},
  );
  assert.ok(landSwaps.length >= 1);
  // A low estimate cannot on its own justify a spell cut. These inputs lack a live snapshot.
  const zl = CS.landCount(zurgoProfile, parsed.cards, {}, zurgoSlims);
  assert.ok(zl.count < zl.target - 4);
  assert.ok(landSwaps.every((x) => CS.isBasicLand(x.name) && x.id === null), JSON.stringify(landSwaps));
  // Both Mountains are gone. There is still no evidence for cutting a spell.
  const shortSwaps = CS.swapSuggestions(land, sugg, zurgoProfile, parsed.cards, { Mountain: 2 });
  assert.ok(!shortSwaps.some((x) => x.name === "Mountain"), "both Mountains are cut already");
  assert.ok(shortSwaps.length && shortSwaps.every(x => CS.isBasicLand(x.name)), JSON.stringify(shortSwaps));
  assert.deepEqual(
    CS.swapSuggestions(null, ideas, zurgoProfile, parsed.cards, {}),
    [],
  );
});

// ---------------------------------------------------------------- a second commander: Zimone
// Zimone, Mystery Unraveler puts cards face down (manifest dread) on the first
// land each turn and flips one up for free on the next. A deck built around her
// reads as nothing to a scorer that only knows tokens and sacrifice, so these
// tests pin down the face-down, top-of-library, free-cheat and landfall reading.
const zimoneParsed = CS.parseExport(read("zimone_export.txt"));
const zimoneSlims = CS.matchCollection(
  zimoneParsed.cards,
  JSON.parse(read("scryfall_deck_zimone.json")).data,
)
  .filter((m) => m.card)
  .map((m) => CS.slimCard(m.card));
const zimoneRecs = JSON.parse(read("scryfall_zimone_recs.json")).data.map(CS.slimCard);
const zimoneProfile = CS.deckProfile(zimoneSlims, "Zimone, Mystery Unraveler");
const zimoneSyn = CS.deckSynergy(zimoneProfile, zimoneSlims);

test("synergy (Zimone): face-down, top of library, free cheats and landfall are read", () => {
  const t = (n) => CS.cardTraits(byName(zimoneSlims, n) || byName(zimoneRecs, n));
  const z = t("Zimone, Mystery Unraveler");
  assert.ok(z.gives.facedown && z.wants.facedown, "manifests dread and turns cards face up");
  assert.ok(z.wants.landfall && z.wants.top && z.wants.big, "landfall, looks at the top, flips for free");
  assert.ok(t("Misty Rainforest").gives.landfall, "a fetch land that names land types");
  assert.ok(t("Quirion Ranger").gives.landfall, "returns a Forest to replay it");
  assert.ok(t("Azusa, Lost but Seeking").gives.landfall && t("Azusa, Lost but Seeking").roles.ramp, "up to two additional lands");
  assert.ok(t("Ancient Greenwarden").wants.landfall, "'a land entering' doubles landfall");
  assert.ok(t("Farseek").roles.ramp && !t("Farseek").roles.tutors, "fetching a Mountain card is ramp, not a tutor");
  // cycle 45 (EDHREC tester run: counterspells padded removal, so Infernal Grasp was "more removal than the deck needs")
  assert.ok(t("Counterspell").roles.protection && !t("Counterspell").roles.removal && t("Snap").roles.removal, "a counterspell is protection, not removal; bounce is removal");
  assert.ok(!CS.cardTraits({ id: "s", name: "Self", types: "Instant", text: "Return target creature you control to its owner's hand." }).roles.removal, "bouncing your own creature isn't removal");
  assert.ok(t("Scroll Rack").gives.top && t("Sensei's Divining Top").gives.top);
  assert.ok(t("The Reality Chip").wants.top);
  assert.ok(t("Blightsteel Colossus").gives.big && t("Omniscience").gives.big && t("Omniscience").wants.big);
  assert.ok(!t("Koma, World-Eater").gives.big || byName(zimoneSlims, "Koma, World-Eater").cmc >= 7);
  assert.ok(t("Scroll of Fate").gives.facedown && t("Vannifar, Evolved Enigma").gives.facedown, "manifest and cloak from hand");
  // reminder text alone doesn't make a card a payoff
  const plainMorph = CS.cardTraits({ id: "m", name: "Plain Morph", types: "Creature \u2014 Beast", text: "Morph {2}{G} (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)" });
  assert.ok(plainMorph.gives.facedown && !plainMorph.wants.facedown);
  const scryLand = CS.cardTraits({ id: "l", name: "Scry Land", types: "Land", text: "When this land enters, scry 1. (Look at the top card of your library. You may put that card on the bottom.)" });
  assert.ok(!scryLand.gives.top && !scryLand.wants.top, "cycle 74: a one-time scry 1 doesn't set up the top, and reminder text isn't a payoff");
  assert.ok(!scryLand.wants.blink, "cycle 74: a land's enter trigger doesn't want blink");
  const scry2 = CS.cardTraits({ id: "l2", name: "Scry Two", types: "Creature", text: "When this creature enters, scry 2." });
  assert.ok(scry2.gives.top && scry2.wants.blink, "a bigger scry still sets up the top; a creature's enter trigger still wants blink");
  const scryOften = CS.cardTraits({ id: "l3", name: "Scry Often", types: "Land", text: "When this land enters, scry 1.\n{1}, {T}: Scry 1." });
  assert.ok(scryOften.gives.top, "a repeatable scry 1 still counts");
  const payoff = CS.cardTraits({ id: "p", name: "Payoff", types: "Enchantment", text: "Whenever you manifest dread, draw a card." });
  assert.ok(payoff.wants.facedown && !payoff.gives.facedown, "a manifest payoff doesn't manifest");
});

test("synergy (Zimone): the deck's plan and score reflect the engine", () => {
  const plan = zimoneSyn.plan.map((p) => p.label);
  for (const l of ["landfall", "facedown", "top", "big"]) assert.ok(plan.includes(l), "plan has " + l);
  // blink now counts as flipping face-down cards, so the two swap places
  assert.deepEqual(plan.slice(0, 2).sort(), ["facedown", "landfall"]);
  assert.ok(zimoneSyn.score >= 40, "Zimone deck score " + zimoneSyn.score);
  assert.equal(zimoneProfile.roleCount.removal, 2, "cycle 45: bounce counts, counterspells don't (they count as protection)");
  assert.ok(zimoneProfile.roleCount.protection >= 7, "the counterspells are protection");
  // cycle 18: a search for any land card (Crop Rotation, Elvish Reclaimer find Dark Depths) is a tutor;
  // fetching a basic land type (fetch lands, Farseek) still isn't
  assert.deepEqual(
    zimoneProfile.cards.filter((c) => c.roles.tutors).map((c) => c.name).sort(),
    ["Crop Rotation", "Elvish Reclaimer"],
    "only any-land searches count as tutoring",
  );
});

test("synergy (Zimone): big cards she flips for free aren't cut ideas", () => {
  const bs = zimoneProfile.cards.find((c) => c.name === "Blightsteel Colossus");
  assert.ok(CS.isCheatPayload(bs, zimoneProfile));
  // without a card that cheats, a big card is just expensive
  const alone = CS.deckProfile([byName(zimoneSlims, "Blightsteel Colossus")], "");
  assert.ok(!CS.isCheatPayload(alone.cards[0], alone));
  // a payload is a staple, or (since the commander bonus) scores 50+ as a commander card
  for (const n of ["Blightsteel Colossus", "Omniscience"]) {
    const c = zimoneProfile.cards.find((x) => x.name === n);
    assert.ok(zimoneSyn.staples.includes(n) || zimoneSyn.fits[c.id] >= 50, n);
  }
  const ideas = CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, {});
  const top = ideas.slice(0, 8).map((i) => i.name);
  for (const n of ["Blightsteel Colossus", "Darksteel Colossus", "Omniscience", "Quirion Ranger"])
    assert.ok(!top.includes(n), n + " isn't a top cut idea: " + top.join(", "));
  const bsIdea = ideas.find((i) => i.name === "Blightsteel Colossus");
  if (bsIdea) assert.ok(!bsIdea.reasons.some((r) => /\u00b7 off-plan$|\u00b7 tie-in \d+$/.test(r)), bsIdea.reasons.join("; "));
});

test("synergy (Zimone): recommendations that feed the engine beat generic good cards", () => {
  const fit = (n) => CS.fitScore(byName(zimoneRecs, n), zimoneProfile);
  assert.ok(fit("Ancient Greenwarden").score >= 60, "Greenwarden " + fit("Ancient Greenwarden").score);
  assert.ok(fit("Ugin's Mastery").score > fit("Displacer Kitten").score);
  assert.ok(fit("Ancient Greenwarden").score > fit("Displacer Kitten").score);
  assert.match(fit("Ugin's Mastery").reasons[0], /^Works with Zimone: face-down cards/);
  assert.ok(fit("Cryptic Coat").score > 30 && fit("Azusa, Lost but Seeking").score > 30);
  assert.ok(fit("Craterhoof Behemoth").reasons.some((r) => /big cards for free|Big card/.test(r)));
});

// ------------------------------------------------------------- cycle 9

const fakeCard = (name, type, text, cmc) =>
  CS.slimCard({ id: "fake-" + name, name: name, type_line: type, oracle_text: text, cmc: cmc, color_identity: [] });

test("cycle 9: ramp counts steady mana, not every Treasure", () => {
  const roles = (n) => CS.cardTraits(byName(deckSlims, n) || byName(zimoneSlims, n)).roles;
  // a Treasure's reminder text says "add one mana"; that alone isn't ramp
  for (const n of ["Pitiless Plunderer", "Professional Face-Breaker", "Grim Hireling", "Deadly Dispute"])
    assert.ok(!roles(n).ramp, n + " isn't ramp");
  // altars are sacrifice outlets
  assert.ok(!roles("Phyrexian Altar").ramp && !roles("Ashnod's Altar").ramp);
  // Treasure every turn, or with each land, still counts
  for (const n of ["Generous Plunderer", "Black Market Connections", "Tireless Provisioner", "Sol Ring", "Talisman of Conviction"])
    assert.ok(roles(n).ramp, n + " is ramp");
  // Treasure for an opponent, and a land swap, aren't ramp
  assert.ok(!roles("An Offer You Can't Refuse").ramp && !roles("Crop Rotation").ramp);
  assert.ok(roles("An Offer You Can't Refuse").protection && !roles("An Offer You Can't Refuse").removal, "still a counterspell (cycle 45: protection, not removal)");
  assert.equal(zurgoProfile.roleCount.ramp, 10);
  // cycle 23: putting a land from your hand onto the battlefield is ramp too (Sakura-Tribe Scout, Burgeoning)
  assert.ok(zimoneProfile.roleCount.ramp >= 17 && zimoneProfile.roleCount.ramp <= 19, "Zimone ramp " + zimoneProfile.roleCount.ramp);
  // other roles read the same with or without reminder text
  assert.equal(zurgoProfile.roleCount.draw, 14);
  assert.equal(zimoneProfile.roleCount.removal, 2); // cycle 19: Ulamog's cast trigger is a side job (Zimone puts it into play); cycle 45: counterspells aren't removal
});

test("cycle 9: land creatures are lands", () => {
  const arbor = CS.cardTraits(fakeCard("Dryad Arbor", "Land Creature \u2014 Forest Dryad", "", 0));
  assert.ok(arbor.land);
  assert.deepEqual(arbor.roles, {});
  const elf = CS.cardTraits(fakeCard("Llanowar Elves", "Creature \u2014 Elf Druid", "{T}: Add {G}.", 1));
  assert.ok(!elf.land && elf.roles.ramp);
});

test("cycle 9: blink flips face-down cards", () => {
  const t = (n) => CS.cardTraits(byName(zimoneSlims, n));
  assert.ok(t("Deadeye Navigator").wants.facedown, "exile ~, then return it");
  assert.ok(t("Essence Flux").wants.facedown);
  assert.ok(!t("Sol Ring").wants.facedown);
});

test("cycle 9: cut ideas don't call plan cards off the plan", () => {
  const ideas = CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, {});
  for (const n of ["Roil Elemental", "Deadeye Navigator", "Brine Elemental"]) {
    const i = ideas.find((x) => x.name === n);
    if (i) assert.ok(!i.reasons.some((r) => /\u00b7 off-plan$/.test(r)), n + ": " + i.reasons.join("; "));
  }
  // a 6+ drop with none of the plan's labels still gets the reason
  const zIdeas = CS.cutSuggestions(zurgoProfile, CS.deckSynergy(zurgoProfile, deckSlims), deckSlims, {});
  assert.ok(!zIdeas.some((i) => /^Ramp: 19/.test(i.reasons.join(" "))), "ramp no longer reads 19");
  // one-plan engine cards: gentler words
  const guile = ideas.find((x) => x.name === "Mirri's Guile");
  if (guile && /\(tie-in \d+ of 100\)/.test(guile.reasons[0]))
    assert.ok(/^Works with your commander only \u00b7 tie-in \d+$/.test(guile.reasons[0]), guile.reasons[0]);
  // land bouncers and other cards that feed the commander rank below a surplus role card
  const top3 = ideas.slice(0, 3).map((i) => i.name);
  assert.ok(!top3.includes("Quirion Ranger") && !top3.includes("Burgeoning"), top3.join(", "));
});

// ---------------------------------------------------------------- cycle 10: five-deck check
// Real cards from five decks (Zimone, Hamza, Borborygmos Enraged,
// Eight-and-a-Half-Tails, Henzie) where the app and a hand review disagreed.
const five = JSON.parse(read("scryfall_five_decks.json")).data;
const fiveSlims = five.map(CS.slimCard);
const card5 = (n) => {
  const c = byName(fiveSlims, n);
  assert.ok(c, "fixture has " + n);
  return c;
};
const traits5 = (n) => CS.cardTraits(card5(n));
const profile5 = (cmd, names) => CS.deckProfile([cmd].concat(names).map(card5), cmd);

test("cycle 10: a flavor-name printing counts under its real name", () => {
  const p = CS.parseExport("1 Henzie \"Toolbox\" Torre (NCC) 102\n1 Ya viene el coco (SLD) 7027");
  const raw = five.find((c) => c.name === "Tibalt's Trickery");
  const m = CS.matchCollection(p.cards, [raw]);
  const names = CS.matchedNameSet(p.cards, m);
  assert.ok(names[CS.nameKey("Tibalt's Trickery")], "Scryfall's name is in the set");
  assert.ok(names[CS.nameKey("Ya viene el coco")], "the export's name stays too");
  const page = { container: { json_dict: { cardlists: [{ tag: "instants", cardviews: [{ id: raw.id, name: "Tibalt's Trickery", num_decks: 5, potential_decks: 10 }] }] } } };
  assert.equal(CS.buildEdhrecPiles(page, names).length, 0, "not recommended back");
});

test("cycle 10: printings Scryfall can't find by number get a name retry", () => {
  const p = CS.parseExport("1 Tireless Provisioner (PLIST) 789\n1 Sol Ring (2ED) 270\n1 Forest");
  const sol = { set: "2ed", collector_number: "270", name: "Sol Ring", id: "x" };
  assert.deepEqual(CS.retryIdentifiers(p.cards, [sol]), [{ name: "Tireless Provisioner" }]);
  assert.deepEqual(CS.retryIdentifiers(p.cards, [sol, { set: "plist", collector_number: "789" }]), []);
});

test("cycle 10: roles the regexes missed", () => {
  for (const n of ["Utopia Sprawl", "Wild Growth"]) {
    const t = traits5(n);
    assert.ok(t.roles.ramp, n + " is ramp");
    assert.ok(!t.gives.gear, n + " isn't Equipment or an Aura worth carrying");
  }
  assert.ok(traits5("Sylvan Library").roles.draw, "draw two additional cards");
  assert.ok(traits5("Wheel of Fortune").roles.draw && traits5("Wheel of Fortune").gives.graveyard);
  assert.ok(traits5("Council's Judgment").roles.removal);
  assert.ok(traits5("Glare of Heresy").roles.removal, "exile target white permanent");
  assert.ok(traits5("Hapatra, the Desert Fang").roles.removal, "-1/-1 counters on a target creature");
  assert.ok(traits5("Wasteland Raider").roles.removal, "each player sacrifices a creature");
  assert.ok(traits5("Avatar's Wrath").roles.wipes && traits5("Living Death").roles.wipes);
  assert.ok(traits5("Living Death").gives.deaths && traits5("Living Death").wants.deaths);
});

test("cycle 10: +1/+1 counter doublers, movers and 'a counter on it'", () => {
  for (const n of ["Hardened Scales", "Conclave Mentor", "Ozolith, the Shattered Spire"])
    assert.ok(traits5(n).gives.counters && traits5(n).wants.counters, n);
  assert.ok(traits5("The Ozolith").gives.counters && traits5("The Ozolith").wants.counters);
  assert.ok(traits5("Rishkar, Peema Renegade").wants.counters, "with a counter on it");
  // counting creatures that have counters isn't going wide
  assert.ok(!traits5("Inspiring Call").wants.bodies);
  assert.ok(!traits5("Hamza, Guardian of Arashin").wants.bodies);
});

test("cycle 10: lands in the graveyard and lands in hand", () => {
  assert.ok(traits5("Wooded Foothills").gives.landyard, "a fetch land ends in the graveyard");
  assert.ok(traits5("Tranquil Thicket").gives.landyard, "a cycling land");
  for (const n of ["Zuran Orb", "Sylvan Safekeeper", "Orcish Lumberjack"]) assert.ok(traits5(n).gives.landyard, n);
  for (const n of ["Crucible of Worlds", "Ramunap Excavator", "Life from the Loam", "Marwyn, the Preserver"])
    assert.ok(traits5(n).wants.landyard, n);
  const b = traits5("Borborygmos Enraged");
  assert.ok(b.gives.landyard && b.wants.landhand && b.gives.landhand);
  assert.ok(traits5("Life from the Loam").gives.landhand);
  assert.ok(b.gives.discard && traits5("Tranquil Thicket").gives.discard && traits5("Wheel of Fortune").gives.discard, "discarding");
  const prof = profile5("Borborygmos Enraged", ["Life from the Loam", "Crucible of Worlds", "Zuran Orb", "Wooded Foothills"]);
  assert.ok(CS.fitScore(card5("Ramunap Excavator"), prof).score >= 50, "Ramunap ties in");
});

test("cycle 10: color tricks and taxes", () => {
  assert.ok(traits5("Eight-and-a-Half-Tails").gives.color && traits5("Painter's Servant").gives.color);
  for (const n of ["Glare of Heresy", "Gideon's Defeat", "Circle of Protection: White", "Earnest Fellowship", "Mother of Runes"])
    assert.ok(traits5(n).wants.color, n);
  assert.ok(!traits5("Endurance").wants.color, "exiling a green card to evoke isn't a color payoff");
  for (const n of ["Thalia, Guardian of Thraben", "Esper Sentinel", "Ghostly Prison", "Aven Mindcensor"])
    assert.ok(traits5(n).gives.stax && traits5(n).wants.stax, n);
  const prof = profile5("Eight-and-a-Half-Tails", ["Painter's Servant", "Glare of Heresy", "Thalia, Guardian of Thraben", "Esper Sentinel"]);
  assert.ok(CS.fitScore(card5("Circle of Protection: White"), prof).score >= 30);
  const kit = CS.fitScore(card5("Pious Kitsune"), prof);
  assert.ok(kit.reasons.some((r) => /^Names Eight-and-a-Half-Tails/.test(r)), kit.reasons.join("; "));
});

test("cycle 10: Equipment, tutors for it, and what keeps one creature alive", () => {
  assert.ok(traits5("Stoneforge Mystic").wants.gear, "searches for an Equipment card");
  assert.ok(traits5("Sword of Fire and Ice").wants.protect && traits5("Worship").wants.protect);
  assert.ok(traits5("Mother of Runes").gives.protect);
  assert.ok(traits5("Martyr of Sands").gives.lifegain && traits5("Serra Ascendant").wants.lifegain);
  assert.ok(traits5("Prehistoric Pet").gives.blink, "bouncing your own creature re-uses its enter trigger");
});

test("cycle 10: commanders that help cast big creatures", () => {
  assert.deepEqual(CS.commanderHooks(card5("Henzie \"Toolbox\" Torre")), { castMin: 4, oneTurn: true });
  assert.deepEqual(CS.commanderHooks(card5("Hamza, Guardian of Arashin")), { castMin: 4 });
  assert.deepEqual(CS.commanderHooks(card5("Eight-and-a-Half-Tails")), {});
  const prof = profile5("Henzie \"Toolbox\" Torre", ["Gray Merchant of Asphodel", "Massacre Wurm", "Greater Good", "Llanowar Elves"]);
  const gray = prof.cards.find((c) => c.name === "Gray Merchant of Asphodel");
  assert.ok(gray.gives.cast && gray.gives.oneturn, "a 5-drop with an enter trigger");
  const elf = prof.cards.find((c) => c.name === "Llanowar Elves");
  assert.ok(!elf.gives.cast, "a 1-drop isn't");
  const chupa = CS.fitScore(card5("Ravenous Chupacabra"), prof);
  assert.ok(chupa.score >= 40 && /^Works with Henzie/.test(chupa.reasons[0]), chupa.score + " " + chupa.reasons.join("; "));
  const hz = profile5("Hamza, Guardian of Arashin", ["Rishkar, Peema Renegade", "Good-Fortune Unicorn"]);
  assert.ok(CS.fitScore(card5("Ghalta, Primal Hunger"), hz).links.cast, "Hamza makes Ghalta cheaper");
});

test("cycle 10: cut ideas", () => {
  // the Game Changer reason says how many and what that means
  const bor = ["Borborygmos Enraged", "Life from the Loam", "Crucible of Worlds", "Zuran Orb", "Wheel of Fortune", "Endurance", "Tireless Provisioner"];
  const slims = bor.map(card5);
  const prof = CS.deckProfile(slims, "Borborygmos Enraged");
  const syn = CS.deckSynergy(prof, slims);
  CS.cutSuggestions(prof, syn, slims, {}).forEach((i) =>
    i.reasons.filter((r) => /Game Changer/.test(r)).forEach((r) => assert.match(r, /the deck has \d+/)));
  // Mana Drain joined the list after this fixture. Now four Game Changers,
  // but only removing the Cradle clears both count and fast-mana limits.
  const zCands = CS.cutCandidates(zimoneProfile, zimoneSyn, zimoneSlims, {});
  const cropC = zCands.find((i) => i.name === "Crop Rotation");
  assert.ok(cropC && cropC.reasons.includes("Game Changer \u00b7 deck has 4"), cropC && cropC.reasons.join("; "));
  const cradleC = zCands.find((i) => i.name === "Gaea's Cradle");
  assert.ok(cradleC && cradleC.reasons.includes("Game Changer \u00b7 fast mana \u00b7 bracket 3 without it"), cradleC && cradleC.reasons.join("; "));
  assert.ok(!CS.CUT_NOTE_RE.test("Game Changer \u00b7 fast mana \u00b7 bracket 3 without it"), "a reason, not a note");
  // a land swap keeps the bracket reason's capitals (it lowercased the first letter: "game Changer")
  const zBase = zimoneSlims.find((c) => /Land/.test(c.typeLine) && !CS.isBasicLand(c.name) && c.name !== "Gaea's Cradle");
  const zLand = Object.assign({}, zBase, { id: "new-land", name: "New Land", front: "New Land" });
  const zOpts = { slims: zimoneSlims };
  const zSlimCands = CS.cutCandidates(zimoneProfile, zimoneSyn, zimoneSlims, zOpts);
  const cradleSwap = CS.swapSuggestions(zLand, zSlimCands, zimoneProfile, zimoneParsed.cards, {}, zOpts).find((x) => x.name === "Gaea's Cradle");
  assert.ok(cradleSwap && cradleSwap.why === "Game Changer \u00b7 fast mana \u00b7 bracket 3 without it", cradleSwap && cradleSwap.why);
  assert.ok(CS.CUT_NOTE_RE.test("Game Changer \u00b7 deck has 3") && CS.CUT_NOTE_RE.test("Land denial \u00b7 1 of 2 cuts to bracket 4"));
  // cycle 15 (strong cards aren't held back): a Game Changer count is a note, not a reason to cut on its own
  const crop = CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, {}).find((i) => i.name === "Crop Rotation");
  assert.ok(!crop || crop.reasons.some((r) => !/^Game Changer/.test(r)), crop && crop.reasons.join("; "));
  // cycle 23: Zimone's rocks are no longer spare ramp (a lands deck makes lots of mana), so mark a card that is a cut idea
  const firstIdea = CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, {})[0];
  assert.equal(zimoneSlims.filter(CS.gameChangerFlag).length,4);
  assert.ok(CS.gameChangerFlag(byName(zimoneSlims,"Mana Drain")));
  assert.ok(!firstIdea.reasons.some((r) => /^Game Changer/.test(r)), "the first idea isn't a Game Changer yet");
  // A fifth Game Changer alone cannot clear the fast-mana and count limits.
  const gcSlims = zimoneSlims.map((s) => (s.id === firstIdea.id ? Object.assign({}, s, { gameChanger: true }) : s));
  const gcCands = CS.cutCandidates(zimoneProfile, zimoneSyn, gcSlims, {});
  assert.ok(gcCands.find((i) => i.id === firstIdea.id).reasons.includes("Game Changer \u00b7 1 of 2 cuts to bracket 3"));
  assert.ok(gcCands.find((i) => i.name === "Gaea's Cradle").reasons.includes("Game Changer \u00b7 fast mana \u00b7 1 of 2 cuts to bracket 3"));
  // After cutting the Cradle, removing any of four remaining changers clears the limit.
  const gc4 = gcSlims;
  const gc4Cands = CS.cutCandidates(zimoneProfile, zimoneSyn, gc4, { cuts: { "Gaea's Cradle": 1 } });
  const gc4First = gc4Cands.find((i) => i.id === firstIdea.id);
  assert.ok(gc4First.reasons.includes("Game Changer \u00b7 bracket 3 without it"), gc4First.reasons.join("; "));
  assert.ok(gc4First.cut > gcCands.find((i) => i.id === firstIdea.id).cut, "and it pushes the card toward a cut");
  // The two pending picks also count. Six changers take three cuts to reach Clash.
  const picksGc = [slimOf({ name: "Picked Changer", gameChanger: true }), slimOf({ name: "Picked Changer Two", gameChanger: true })];
  const nowCands = CS.cutCandidates(zimoneProfile, zimoneSyn, zimoneSlims, { deckNow: zimoneSlims.concat(picksGc) });
  assert.ok(nowCands.find((i) => i.name === "Gaea's Cradle").reasons.includes("Game Changer \u00b7 fast mana \u00b7 1 of 3 cuts to bracket 3"));
  // with more (8, Unlimited), one cut can't change the bracket: each is 1 of the 2 cuts to High-Power, a note only
  const gcMany = zimoneSlims.map((s, i) => ((i > 0 && i < 4) || s.id === firstIdea.id ? Object.assign({}, s, { gameChanger: true }) : s));
  const manyCands = CS.cutCandidates(zimoneProfile, zimoneSyn, gcMany, {});
  assert.ok(manyCands.some((i) => i.reasons.includes("Game Changer \u00b7 1 of 2 cuts to bracket 4")));
  assert.ok(manyCands.every((i) => i.reasons.every((r) => !/^Game Changer/.test(r) || CS.CUT_NOTE_RE.test(r))), "notes only");
  const manyIdeas = CS.cutSuggestions(zimoneProfile, zimoneSyn, gcMany, {});
  manyIdeas.forEach((i) => assert.ok(!/^Game Changer/.test(i.reasons[0]), i.name + ": a Game Changer count isn't the lead reason"));
  // a role card a little over the usual count isn't a surplus; a strong-fit one isn't cut for it
  const zIdeas = CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, {});
  assert.ok(!zIdeas.some((i) => /^Removal: 9/.test(i.reasons.join(" "))), "9 removal (8 typical) isn't a surplus");
  for (const n of ["Burgeoning", "Quirion Ranger", "Sylvan Library"])
    assert.ok(!zIdeas.some((i) => i.name === n), n + " feeds Zimone (or is card draw)");
  assert.ok(zIdeas.every((i) => i.fit < zimoneSyn.score || !/lower than most/.test(i.reasons[0])));
});

// ---------------------------------------------------------------- cycle 11: 20 strategies, 47 decks
// Real cards from the cycle 11 benchmark where the hand review and the app disagreed.
const c11 = JSON.parse(read("scryfall_c11_strategies.json")).data.map(CS.slimCard);
const card11 = (n) => {
  const c = c11.find((x) => x.name === n || x.name.startsWith(n + ",") || x.name.split(" // ")[0] === n);
  assert.ok(c, "fixture has " + n);
  return c;
};
const t11 = (n) => CS.cardTraits(card11(n));
const prof11 = (cmd, names) => CS.deckProfile([cmd].concat(names).map(card11), card11(cmd).name);

test("cycle 11: death payoffs, tokens you make, self-mill", () => {
  assert.ok(t11("Zulaport Cutthroat").wants.deaths, "~ or another creature you control dies");
  assert.ok(t11("Massacre Wurm").wants.deaths, "a creature an opponent controls dies");
  assert.ok(t11("Plague of Vermin").gives.bodies, "each player creates");
  assert.ok(!t11("Beast Within").gives.fodder, "its controller creates: not your token");
  assert.ok(t11("Grisly Salvage").gives.graveyard && t11("Mesmeric Orb").gives.graveyard);
});

test("cycle 11: opponents drawing, drawing, draining", () => {
  const sh = t11("Sheoldred, the Apocalypse");
  assert.ok(sh.wants.drawing && sh.wants.oppdraw && sh.gives.drain);
  assert.ok(t11("Howling Mine").gives.oppdraw && t11("Nekusar, the Mindrazer").gives.oppdraw);
  assert.ok(t11("Exquisite Blood").wants.drain && t11("Bloodchief Ascension").wants.drain);
  // card draw is Sheoldred's plan, so a pile of draw isn't a surplus
  const names = ["Howling Mine", "Bloodchief Ascension", "Exquisite Blood", "Sol Ring", "Mesmeric Orb"];
  const slims = ["Sheoldred, the Apocalypse"].concat(names).map(card11);
  const prof = CS.deckProfile(slims, "Sheoldred, the Apocalypse");
  prof.roleCount.draw = 30;
  const ideas = CS.cutSuggestions(prof, CS.deckSynergy(prof, slims), slims, {});
  assert.ok(!ideas.some((i) => i.reasons.some((r) => /^Card draw:/.test(r))), "no draw surplus");
});

test("cycle 11: opponents sacrificing or discarding (Tergrid)", () => {
  assert.ok(t11("Tergrid").wants.oppsac);
  assert.ok(t11("Smallpox").gives.oppsac && t11("Divest").gives.oppsac);
  const fit = CS.fitScore(card11("Smallpox"), prof11("Tergrid", ["Divest"]));
  assert.ok(fit.score >= 30 && /^Works with Tergrid/.test(fit.reasons[0]), fit.score + " " + fit.reasons.join("; "));
});

test("cycle 11: commander hooks for big artifacts and enchantments (Bello)", () => {
  assert.deepEqual(CS.commanderHooks(card11("Bello")), { permMin: 4, permTypes: "both" });
  const p = prof11("Bello", ["Chimil, the Inner Sun", "Sol Ring"]);
  assert.ok(p.commander.wants.animate);
  assert.ok(p.cards.find((c) => c.name === "Chimil, the Inner Sun").gives.animate, "MV 6 artifact");
  assert.ok(!p.cards.find((c) => c.name === "Sol Ring").gives.animate, "MV 1 artifact");
});

test("cycle 11: spells, targeting, X spells, dungeons, Sagas, planeswalker-type labels", () => {
  assert.ok(t11("Ms. Bumbleflower").wants.spells, "whenever you cast a spell");
  assert.ok(t11("Ms. Bumbleflower").gives.targets && t11("Willbreaker").wants.targets && t11("Kros, Defense Contractor").wants.targets);
  assert.ok(t11("Zaxara, the Exemplary").wants.xspells && t11("Torment of Hailfire").gives.xspells);
  assert.ok(t11("Hama Pashar, Ruin Seeker").wants.dungeon && t11("Nadaar, Selfless Paladin").gives.dungeon);
  const saga = t11("The Eldest Reborn");
  assert.ok(saga.gives.sagas && !saga.wants.sagas, "a Saga's own chapters aren't a payoff");
  assert.ok(t11("Tom Bombadil").wants.sagas);
});

test("cycle 11: card types count (artifacts), but not on the commander", () => {
  assert.ok(t11("Sol Ring").gives.artifacts, "an artifact card is an artifact");
  assert.ok(t11("Chiss-Goria, Forge Tyrant").wants.artifacts);
  const g = prof11("Giada, Font of Hope", ["Cathars' Crusade"]);
  assert.ok(!g.commander.gives.etb, "the commander being a creature doesn't feed 'creatures entering'");
  assert.ok(t11("Panharmonicon").wants.blink && t11("Panharmonicon").wants.etb);
});

test("cycle 11: noncombat damage, evasion, attack triggers", () => {
  assert.ok(t11("Ojer Axonil").wants.burn && t11("Firebrand Archer").gives.burn);
  assert.ok(t11("Slither Blade").gives.attacks, "can't be blocked");
  const rv = t11("Rottenmouth Viper");
  assert.ok(rv.gives.attacks && rv.wants.attacks, "whenever ~ enters or attacks");
  assert.ok(t11("Satoru Umezawa").wants.attacks && t11("Satoru Umezawa").wants.big, "grants ninjutsu");
  assert.ok(t11("Reyav, Master Smith").wants.gear && t11("Reyav, Master Smith").wants.attacks);
  assert.ok(t11("Isshin, Two Heavens as One").wants.attacks, "a creature attacking causes");
});

test("cycle 11: kindred: land types, changelings, choose-a-type, cut ideas", () => {
  const hz = prof11("Hazezon, Shaper of Sand", ["Sol Ring"]);
  assert.ok(CS.fitScore(card11("Mirage Mesa"), hz).score > 0, "a Desert for a Desert commander");
  const rin = prof11("Rin and Seri, Inseparable", ["Elvish Mystic"]);
  const me = CS.fitScore(card11("Mirror Entity"), rin);
  assert.ok(me.reasons.some((r) => /\u00b7 deck cares about (Cats|Dogs)$/.test(r)), "a changeling is a Cat and a Dog: " + me.reasons.join("; "));
  const elves = ["Elvish Mystic", "Elvish Archdruid", "Llanowar Elves", "Wood Elves"].filter((n) => c11.some((x) => x.name === n));
  const lp = CS.deckProfile(["Lathril, Blade of the Elves"].concat(elves).map(card11), "Lathril, Blade of the Elves");
  for (let i = 0; i < 6; i++) lp.typeCount.elf = (lp.typeCount.elf || 0) + 1; // stand in for a full elf deck
  const vb = CS.fitScore(card11("Vanquisher's Banner"), lp);
  assert.ok(vb.reasons.some((r) => /^Cares about El/.test(r)), "choose a creature type: " + vb.reasons.join("; "));
  // a Dragon in a Dragon commander's deck isn't "off the plan" for costing 6
  const ms = ["Miirym, Sentinel Wyrm", "Lathliss, Dragon Queen", "Dragon Tempest", "Scourge of Valkas", "Sol Ring"].map(card11);
  const mp = CS.deckProfile(ms, "Miirym, Sentinel Wyrm");
  const lath = CS.cutSuggestions(mp, CS.deckSynergy(mp, ms), ms, {}).find((i) => i.name === "Lathliss, Dragon Queen");
  assert.ok(!lath || !lath.reasons.some((r) => /\u00b7 off-plan$/.test(r)), lath && lath.reasons.join("; "));
});

test("cycle 11: token doublers, lands from hand, protection wordings", () => {
  assert.ok(t11("Parallel Lives").wants.bodies);
  assert.ok(t11("Burgeoning").wants.landhand && t11("Hakbal of the Surging Soul").gives.landhand, "explore puts lands in hand");
  assert.ok(t11("Loran's Escape").roles.protection, "target artifact or creature gains hexproof");
  assert.ok(t11("Meren of Clan Nel Toth").gives.blink, "returning a creature card re-uses its enter trigger");
});

test("cycle 11: the deck panel lists the commander's own plan first", () => {
  const names = ["Smallpox", "Divest", "Plague of Vermin", "Zulaport Cutthroat", "Massacre Wurm", "Grisly Salvage"];
  const slims = ["Tergrid, God of Fright // Tergrid's Lantern"].concat(names).map(card11);
  const prof = CS.deckProfile(slims, slims[0].name);
  const plan = CS.deckSynergy(prof, slims).plan.map((p) => p.label);
  assert.ok(plan.indexOf("oppsac") !== -1, plan.join(","));
  const firstOther = plan.findIndex((l) => !prof.commander.wants[l]);
  assert.ok(firstOther === -1 || plan.indexOf("oppsac") < firstOther, plan.join(","));
  // a smaller plan the commander wants still comes before a bigger one it doesn't
  // a bigger plan the commander doesn't want (attacking, 4 and 4) still comes after it
  prof.cards.filter((c) => !c.commander).slice(0, 4).forEach((c) => {
    c.gives.attacks = true;
    c.wants.attacks = true;
  });
  const plan2 = CS.deckSynergy(prof, slims).plan.map((p) => p.label);
  assert.ok(plan2.indexOf("oppsac") < plan2.indexOf("attacks"), plan2.join(","));
});

// ---------------------------------------------------------------- cycle 12: five decks + the hold-out test
// Real cards from the cycle 12 benchmark (Sauron, Gishath, Queen Marchesa,
// The Emperor of Palamecia, Dionus) where the hand review and the app disagreed.
const c12 = JSON.parse(read("scryfall_c12_decks.json")).data.map(CS.slimCard);
const card12 = (n) => {
  const c = c12.find((x) => x.name === n || x.name.split(" // ")[0] === n || x.name.startsWith(n + ",") || x.name.startsWith(n));
  assert.ok(c, "fixture has " + n);
  return c;
};
const t12 = (n) => CS.cardTraits(card12(n));
const prof12 = (cmd, names) => CS.deckProfile([cmd].concat(names).map(card12), card12(cmd).name);

test("cycle 12: the Ring and Armies (Sauron)", () => {
  const sauron = t12("Sauron, the Dark Lord");
  assert.ok(sauron.wants.ring && sauron.gives.ring && sauron.wants.army && sauron.gives.army);
  const naz = t12("Nazg");
  assert.ok(naz.gives.ring && naz.wants.ring, "Nazgul tempts and pays it off");
  assert.ok(t12("Call of the Ring").gives.ring && t12("Ringsight").gives.ring);
  assert.ok(t12("March from the Black Gate").gives.army && t12("March from the Black Gate").wants.army);
  const fit = CS.fitScore(card12("Ringsight"), prof12("Sauron, the Dark Lord", ["Nazg", "Call of the Ring"]));
  assert.ok(fit.score >= 40 && /^Works with Sauron: the Ring/.test(fit.reasons[0]), fit.score + " " + fit.reasons.join("; "));
});

test("cycle 12: an opponent-cast trigger is a tax only with a cost or a punishment", () => {
  assert.ok(!t12("Sauron, the Dark Lord").gives.stax, "amassing on their spells isn't a tax");
  assert.ok(!t12("Kambal").gives.stax && t12("Kambal").gives.drain, "cycle 90: Kambal's life loss on noncreature spells is a punisher (drain), not a tax");
});

test("cycle 12: the monarch and keeping attackers away (Queen Marchesa)", () => {
  const qm = t12("Queen Marchesa");
  assert.ok(qm.gives.monarch && qm.wants.monarch && qm.wants.deter);
  assert.ok(t12("Court of Grace").gives.monarch);
  ["Ghostly Prison", "Deflecting Palm", "Brash Taunter", "Selfless Squire", "Curse of Opulence"].forEach((n) =>
    assert.ok(t12(n).gives.deter, n + " keeps attackers off you"),
  );
  // cycle 43 (cycle 37's rule): a card that goads counts for goad, not pillow fort
  const kz = t12("Karazikar");
  assert.ok(kz.gives.forced && kz.wants.forced, "Karazikar goads and pays off opponents attacking each other");
  assert.ok(!kz.gives.deter && !kz.wants.deter, "Karazikar's goad isn't pillow fort");
  assert.ok(t12("Deflecting Palm").gives.burn && t12("Brash Taunter").gives.burn, "reflected damage hits an opponent");
  assert.ok(t12("Loran of the Third Path").gives.oppdraw, "you and target opponent each draw");
  // Forced Fruition: "that player draws seven cards" (cycle 12 moved it off the tax label)
  assert.ok(CS.cardTraits({ name: "Forced Fruition", text: "Whenever an opponent casts a spell, that player draws seven cards.", types: "Enchantment" }).gives.oppdraw);
  const fit = CS.fitScore(card12("Ghostly Prison"), prof12("Queen Marchesa", ["Court of Grace", "Brash Taunter"]));
  assert.ok(fit.score >= 40 && /^Works with Queen Marchesa/.test(fit.reasons[0]), fit.score + " " + fit.reasons.join("; "));
});

test("cycle 12: noncreature spells with 4+ mana spent (The Emperor of Palamecia)", () => {
  assert.ok(t12("The Emperor of Palamecia").wants.bigspell && t12("Tellah").wants.bigspell);
  assert.ok(t12("Thran Dynamo").gives.bigspell && t12("Fact or Fiction").gives.bigspell, "4-mana noncreature cards");
  assert.ok(t12("Read the Runes").gives.bigspell, "an X spell can have 4 mana spent");
  assert.ok(!t12("Sol Ring").gives.bigspell && !t12("Tellah").gives.bigspell, "cheap spells and creatures don't");
  assert.ok(t12("Spellheart Chimera").wants.spells, "counts instants and sorceries in your graveyard");
  const fit = CS.fitScore(card12("Thran Dynamo"), prof12("The Emperor of Palamecia", ["Fact or Fiction", "Read the Runes"]));
  assert.ok(fit.score >= 30 && /^Works with The Emperor of Palamecia/.test(fit.reasons[0]), fit.score + " " + fit.reasons.join("; "));
});

test("cycle 12: tapping your creatures (Dionus)", () => {
  assert.ok(t12("Dionus").wants.tap);
  ["Smuggler's Copter", "Dawnsire", "Llanowar Elves", "Symbiotic Deployment"].forEach((n) => assert.ok(t12(n).gives.tap, n + " taps creatures"));
  assert.ok(!t12("Kinjalli's Sunwing").gives.tap, "a creature with no tap ability doesn't");
});

test("cycle 12: Gishath reveals the top; a Dinosaur isn't a cut idea for low Fit; costly commanders want more ramp", () => {
  assert.ok(t12("Gishath").wants.top && t12("Scroll Rack").gives.top);
  assert.ok(t12("Don't Move").roles.wipes, "destroy all tapped creatures");
  const ramp = ["Wood Elves", "Kodama's Reach", "Farseek", "Skyshroud Claim", "Three Visits", "Sakura-Tribe Elder", "Sol Ring", "Topiary Stomper", "Hulking Raptor", "Delighted Halfling", "Mirari's Wake", "Regal Behemoth", "Wayward Swordtooth", "Patchwork Banner", "Springbloom Druid"];
  const names = ramp.concat(["Kinjalli's Sunwing", "Agonasaur Rex", "Scroll Rack"]);
  const slims = ["Gishath, Sun's Avatar"].concat(names).map(card12);
  const prof = CS.deckProfile(slims, card12("Gishath").name);
  const syn = CS.deckSynergy(prof, slims);
  const ideas = CS.cutSuggestions(prof, syn, slims, {});
  assert.ok(!ideas.some((i) => i.reasons.some((r) => /^Ramp:/.test(r))), "15 ramp is right for an 8-mana commander");
  // a Dinosaur with an ordinary Fit below the deck's average gets no reasonless
  // "lower than most" idea (a weak-fit one still can, like Temple Altisaur)
  const kin = card12("Kinjalli's Sunwing");
  const syn2 = Object.assign({}, syn, { score: 70, fits: Object.assign({}, syn.fits, { [kin.id]: 45 }) });
  const ideas2 = CS.cutSuggestions(prof, syn2, slims, {});
  assert.ok(!ideas2.some((i) => i.name === kin.name), ideas2.map((i) => i.name + ": " + i.reasons.join("; ")).join(" | "));
});

test("cycle 12: roles and labels from the five-deck review", () => {
  assert.ok(t12("Ruby Medallion").roles.ramp, "cost reducers are ramp");
  assert.ok(t12("Chaos Warp").roles.removal && t12("Ol").roles.removal, "Chaos Warp; each opponent exiles a creature");
  assert.ok(t12("Springbloom Druid").roles.ramp && !t12("Crop Rotation").roles.ramp, "two lands for one is ramp; one for one isn't");
  assert.ok(t12("Rhythm of the Wild").gives.attacks, "riot");
  assert.ok(t12("Congregate").gives.lifegain, "target player gains life");
});

test("cycle 12: recScore orders the Best for your deck pile", () => {
  const e = (inc, syn) => ({ onEdhrec: true, inclusion: inc, synergy: syn });
  const s = card12("Sol Ring");
  assert.ok(CS.recScore(20, e(0.6, 0.1), s) > CS.recScore(95, e(0.2, 0.1), s), "how often it's played leads");
  assert.ok(CS.recScore(90, e(0.3, 0.2), s) > CS.recScore(10, e(0.3, 0.2), s), "Fit breaks near ties");
  assert.ok(CS.recScore(100, null, s) < CS.recScore(0, e(0.25, 0), s), "a card EDHREC doesn't list sits below one it lists at 25%");
  assert.ok(CS.recScore(80, null, { edhrecRank: 5 }) > CS.recScore(80, null, { edhrecRank: 20000 }), "off the page: more played overall first");
  assert.equal(CS.recScore(null, null, null), 0);
});

test("cycle 12: one cut idea per card name (nine Nazgul are one choice)", () => {
  // cycle 45: a creature without flying (Sauron's Army now ties in to fliers)
  const w = card12("Agonasaur Rex");
  const slims = [card12("Sauron, the Dark Lord"), w, Object.assign({}, w, { id: w.id + "-2" }), Object.assign({}, w, { id: w.id + "-3" })];
  const prof = CS.deckProfile(slims, card12("Sauron, the Dark Lord").name);
  const ideas = CS.cutSuggestions(prof, CS.deckSynergy(prof, slims), slims, {});
  assert.equal(ideas.filter((i) => i.name === w.name).length, 1, ideas.map((i) => i.name).join(", "));
});

test("cycle 14: fillCuts gives enough cut ideas to get back to 100", () => {
  const ideas = CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {});
  const need = ideas.length + 5;
  const all = CS.fillCuts(ideas, zurgoProfile, zurgoSyn, zurgoSlims, {}, need);
  assert.equal(all.length, need, "fills up to what's needed");
  assert.deepEqual(all.slice(0, ideas.length).map((x) => x.name), ideas.map((x) => x.name), "the real ideas come first, unchanged");
  const fill = all.slice(ideas.length);
  assert.ok(fill.every((x) => x.filler && x.score === 0 && x.reasons.length), "fillers are marked and have a reason");
  const cmd = zurgoProfile.cards.filter((c) => c.commander)[0].name;
  const lands = new Set(zurgoProfile.cards.filter((c) => c.land).map((c) => c.name));
  const every = CS.fillCuts(ideas, zurgoProfile, zurgoSyn, zurgoSlims, {}, 500); // asks for more than the deck has
  assert.ok(every.length > need && !every.some((x) => x.name === cmd || lands.has(x.name)), "never the commander or a land, even when asked for everything");
  assert.equal(new Set(all.map((x) => CS.nameKey(x.name))).size, all.length, "no card twice");
  const nonRole = fill.filter((x) => !x.roles.length);
  for (let i = 1; i < nonRole.length; i++)
    assert.ok((nonRole[i - 1].fit == null ? 101 : nonRole[i - 1].fit) <= (nonRole[i].fit == null ? 101 : nonRole[i].fit), "lowest Fit first");
  // protected combo pieces and cards already cut are left out
  const first = fill[0].name;
  const cut = CS.fillCuts(ideas, zurgoProfile, zurgoSyn, zurgoSlims, { cuts: { [first]: 1 } }, need);
  assert.ok(!cut.some((x) => x.name === first), "a card already cut isn't offered");
  const prot = CS.fillCuts(ideas, zurgoProfile, zurgoSyn, zurgoSlims, { protect: { [CS.nameKey(first)]: true } }, need);
  assert.ok(!prot.some((x) => x.name === first), "a protected combo piece isn't offered");
  // enough ideas already: unchanged
  assert.deepEqual(CS.fillCuts(ideas, zurgoProfile, zurgoSyn, zurgoSlims, {}, 1).map((x) => x.name), ideas.map((x) => x.name));
  assert.deepEqual(CS.fillCuts(ideas, zurgoProfile, zurgoSyn, zurgoSlims, {}, 0).length, ideas.length);
});

// ---------------------------------------------------------------- cycle 15: strength, one cut model, missed synergies
const fc = (name, type, text, cmc, extra) =>
  Object.assign(CS.slimCard({ id: "c15-" + name, name: name, type_line: type, oracle_text: text, cmc: cmc, color_identity: [] }), extra || {});

test("cycle 15: strength scores what the power sites score", () => {
  const sol = fc("Sol Ring", "Artifact", "{T}: Add {C}{C}.", 1, { edhrecRank: 1 });
  const signet = fc("Arcane Signet", "Artifact", "{T}: Add one mana of any color in your commander's color identity.", 2, { edhrecRank: 3 });
  const cult = fc("Cultivate", "Sorcery", "Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.", 3, { edhrecRank: 30 });
  const swords = fc("Swords", "Instant", "Exile target creature. Its controller gains life equal to its power.", 1, { edhrecRank: 20 });
  const murder = fc("Murder", "Instant", "Destroy target creature.", 3, { edhrecRank: 400 });
  const chupa = fc("Chupacabra", "Creature \u2014 Horror", "When Chupacabra enters, destroy target creature an opponent controls.", 4, { edhrecRank: 400 });
  const vanilla = fc("Vanilla", "Creature \u2014 Bear", "", 2, { edhrecRank: 20000 });
  const st = (c) => CS.strength(c).score;
  assert.ok(st(sol) > st(signet) && st(signet) > st(cult), [st(sol), st(signet), st(cult)].join(" "));
  assert.ok(CS.strength(sol).reasons.includes("Fast mana"));
  assert.ok(st(swords) > st(murder), "cheap removal beats 3-mana removal");
  assert.match(CS.strength(swords).reasons[0], /^Cheap, flexible interaction \u00b7 instant speed$/);
  assert.ok(st(chupa) > st(murder), "removal with a body");
  assert.ok(st(vanilla) < 20, "a little-played card with no job is weak: " + st(vanilla));
  const gc = Object.assign({}, murder, { gameChanger: true });
  assert.ok(st(gc) > st(murder) && CS.strength(gc).reasons.includes("Game Changer"));
  assert.deepEqual(CS.strength(null), { score: 0, reasons: [] });
  for (const c of [sol, signet, cult, swords, murder, chupa, vanilla]) assert.ok(st(c) >= 0 && st(c) <= 100);
});

test("cycle 15: the shown Fit blends tie-in and strength; strength joins the Best for your deck order", () => {
  const f = { score: 80, reasons: ["a", "b", "c"], links: {} };
  const b = CS.blendFit(f, { score: 30, reasons: ["Cheap ramp"] });
  assert.equal(b.score, Math.round(0.6 * 80 + 0.4 * 30));
  assert.equal(b.tieIn, 80);
  assert.equal(b.strength, 30);
  assert.deepEqual(b.reasons, ["a", "b", "Cheap ramp"], "a strength reason takes the last slot");
  assert.deepEqual(CS.blendFit({ score: 10, reasons: [] }, { score: 0, reasons: [] }).reasons, []);
  assert.equal(f.reasons.length, 3, "the tie-in result isn't changed");
  const e = { onEdhrec: true, inclusion: 0.3, synergy: 0.1 };
  assert.ok(CS.recScore(50, e, null, 90) > CS.recScore(50, e, null, 20), "same EDHREC numbers: the stronger card first");
  assert.ok(CS.recScore(50, e, null, 0) > CS.recScore(100, null, null, 100), "a card EDHREC lists at 30% still beats one it doesn't list");
  const d = CS.deckSynergy(zurgoProfile, deckSlims);
  assert.ok(d.blend > 0 && d.blend <= 100 && Object.keys(d.strengths).length === Object.keys(d.fits).length);
});

test("cycle 15: what a land does", () => {
  const li = (n, t, ty) => CS.landInfo({ name: n, text: t, typeLine: ty || "Land" });
  const hollow = li("Jungle Hollow", "Jungle Hollow enters tapped.\nWhen Jungle Hollow enters, you gain 1 life.\n{T}: Add {B} or {G}.");
  assert.deepEqual([hollow.tapped, hollow.utility, !!hollow.colors.B, !!hollow.colors.G], ["always", false, true, true]);
  assert.equal(li("Blood Crypt", "({T}: Add {B} or {R}.)\nAs Blood Crypt enters, you may pay 2 life. If you don't, it enters tapped.", "Land \u2014 Swamp Mountain").tapped, "sometimes");
  assert.equal(li("Summit", "Summit enters tapped unless you control a Swamp or a Mountain.\n{T}: Add {B} or {R}.").tapped, "sometimes");
  assert.ok(li("Command Tower", "{T}: Add one mana of any color in your commander's color identity.").any);
  const mesa = li("Arid Mesa", "{T}, Pay 1 life, Sacrifice Arid Mesa: Search your library for a Mountain or Plains card, put it onto the battlefield, then shuffle.");
  assert.ok(mesa.colors.R && mesa.colors.W && !mesa.utility && !mesa.tapped);
  assert.ok(li("Bog", "Bog enters tapped.\nWhen Bog enters, exile target player's graveyard.\n{T}: Add {B}.").utility);
  assert.ok(li("Reliquary Tower", "You have no maximum hand size.\n{T}: Add {C}.").utility);
  const lc = CS.landCount(zurgoProfile, parsed.cards, {}, deckSlims);
  assert.equal(lc.count, 32);
  assert.ok(lc.target >= 34 && lc.target <= 38, lc.target);
  assert.equal(CS.landCount(zurgoProfile, parsed.cards, { Mountain: 2, "Command Tower": 1 }, deckSlims).count, 29);
});

// A small two-color deck for the cut model: 36 lands (one always tapped), removal and creatures.
function c15Deck() {
  const cards = [
    fc("Cmdr", "Legendary Creature \u2014 Elf", "Whenever Cmdr attacks, draw a card.", 3, { colorIdentity: ["B", "G"], manaCost: "{1}{B}{G}" }),
    fc("Gate", "Land", "Gate enters tapped.\n{T}: Add {B} or {G}.", 0, { edhrecRank: 3000 }),
    fc("Tower", "Land", "{T}: Add one mana of any color in your commander's color identity.", 0, { edhrecRank: 2 }),
    fc("Doom Blade", "Instant", "Destroy target creature.", 2, { edhrecRank: 300, manaCost: "{1}{B}" }),
    fc("Slow Removal", "Sorcery", "Destroy target creature.", 6, { edhrecRank: 9000, manaCost: "{5}{B}" }),
    fc("Off Plan", "Creature \u2014 Bird", "Flying", 4, { edhrecRank: 15000, manaCost: "{3}{G}" }),
    fc("Bear", "Creature \u2014 Bear", "", 2, { edhrecRank: 12000, manaCost: "{1}{G}" }),
  ];
  for (let i = 0; i < 9; i++) cards.push(fc("Removal " + i, "Instant", "Destroy target creature.", 2, { edhrecRank: 500, manaCost: "{1}{B}" }));
  for (let i = 0; i < 10; i++) cards.push(fc("Ramp " + i, "Artifact", "{T}: Add {B}.", 2, { edhrecRank: 800, manaCost: "{2}" }));
  for (let i = 0; i < 10; i++) cards.push(fc("Draw " + i, "Sorcery", "Draw two cards.", 2, { edhrecRank: 900, manaCost: "{1}{G}" }));
  const lines = cards.map((c) => ({ qty: 1, name: c.name }));
  lines.push({ qty: 17, name: "Swamp" }, { qty: 17, name: "Forest" }); // 11 black pips, 12 green
  const prof = CS.deckProfile(cards, "Cmdr");
  const syn = CS.deckSynergy(prof, cards);
  return { cards, lines, prof, syn, opts: { deckCards: lines, slims: cards } };
}

test("cycle 15: one cut model: like for like, the same job, the land count", () => {
  const d = c15Deck();
  const cands = CS.cutCandidates(d.prof, d.syn, d.cards, d.opts);
  assert.ok(!cands.some((x) => x.name === "Cmdr"), "never the commander");
  const gate = cands.find((x) => x.name === "Gate");
  const tower = cands.find((x) => x.name === "Tower");
  assert.ok(gate.land && gate.cut > tower.cut && gate.reasons.includes("Always enters tapped"));
  const swap = (card, cuts) => CS.swapSuggestions(card, CS.cutCandidates(d.prof, d.syn, d.cards, Object.assign({}, d.opts, { cuts: cuts || {} })), d.prof, d.lines, cuts || {}, d.opts);
  // a dual land: the tapped land first, and only lands
  const dual = fc("Dual", "Land \u2014 Swamp Forest", "({T}: Add {B} or {G}.)", 0, { edhrecRank: 100 });
  const ls = swap(dual);
  assert.equal(ls[0].name, "Gate", JSON.stringify(ls));
  assert.ok(ls.every((x) => x.name === "Gate" || x.name === "Tower" || CS.isBasicLand(x.name)), JSON.stringify(ls));
  // with the tapped land gone, a basic
  const ls2 = swap(dual, { Gate: 1 });
  assert.ok(CS.isBasicLand(ls2[0].name) && ls2[0].id === null, JSON.stringify(ls2));
  // removal for removal: the slow one, and the new card costs less
  const bolt = fc("Quick Kill", "Instant", "Destroy target creature.", 1, { edhrecRank: 50, manaCost: "{B}" });
  const rs = swap(bolt);
  assert.equal(rs[0].name, "Slow Removal", JSON.stringify(rs));
  assert.match(rs[0].why, /^same job: removal \u00b7 Quick Kill costs less$/);
  // the same job wins even when the new card isn't cheaper or stronger
  const big = swap(fc("Big Kill", "Sorcery", "Destroy target creature.", 6, { edhrecRank: 20000, manaCost: "{5}{B}" }));
  assert.equal(big[0].name, "Slow Removal", JSON.stringify(big));
  assert.match(big[0].why, /^same job: removal \u00b7 ties in less here$/);
  // a land is offered only lands, even when fewer than 3 are left to offer
  const few = CS.swapSuggestions(dual, CS.cutCandidates(d.prof, d.syn, d.cards, Object.assign({}, d.opts, { protect: { [CS.nameKey("Tower")]: true } })),
    d.prof, d.lines.filter((l) => l.name !== "Forest").concat([{ qty: 17, name: "Swamp" }]), {}, d.opts);
  assert.deepEqual(few.map((x) => x.name).sort(), ["Gate", "Swamp"], JSON.stringify(few));
  // EDHREC can vouch for a land, but a land missing or low on the page isn't marked down for it
  const keepOf = (edh) => CS.cutCandidates(d.prof, d.syn, d.cards, Object.assign({ edhrec: edh }, d.opts)).find((x) => x.name === "Tower").keep;
  const none = keepOf(undefined);
  assert.equal(keepOf({ [CS.nameKey("Tower")]: { inclusion: 0.02 } }), none);
  assert.equal(keepOf({}), none);
  assert.ok(keepOf({ [CS.nameKey("Tower")]: { inclusion: 0.9 } }) > none);
  // a spell never pairs with a land while the deck has its lands
  assert.ok(!swap(fc("Elf", "Creature \u2014 Elf", "", 1, { manaCost: "{G}" })).some((x) => x.id === null || x.name === "Gate"));
  // An incomplete list and eight missing Swamps cannot justify replacing a spell.
  const short = swap(dual, { Swamp: 8 });
  assert.ok(short.length && short.every(s => CS.isBasicLand(s.name) || cands.find(x => x.name === s.name).land), JSON.stringify(short));
});

test("cycle 15: the back-to-100 list gives each pick its own cut, once each", () => {
  const d = c15Deck();
  const cands = CS.cutCandidates(d.prof, d.syn, d.cards, d.opts);
  const dual = fc("Dual", "Land \u2014 Swamp Forest", "({T}: Add {B} or {G}.)", 0);
  const dual2 = fc("Dual 2", "Land \u2014 Swamp Forest", "({T}: Add {B} or {G}.)", 0);
  const kill = fc("Quick Kill", "Instant", "Destroy target creature.", 1, { manaCost: "{B}" });
  const out = CS.cutsForPicks([dual, kill, dual2], cands, d.prof, d.lines, {}, 3, d.opts);
  assert.equal(out.length, 3);
  const by = {};
  out.forEach((x) => (by[x.forName] = x));
  assert.equal(by["Dual 2"].name, "Gate", "newest pick first gets the best match");
  assert.ok(CS.isBasicLand(by["Dual"].name) || by["Dual"].name === "Tower", JSON.stringify(by["Dual"]));
  assert.equal(by["Quick Kill"].name, "Slow Removal");
  assert.equal(by["Quick Kill"].forId, kill.id);
  assert.equal(CS.cutsForPicks([], cands, d.prof, d.lines, {}, 2, Object.assign({ ideas: [{ name: "X", id: "x", reasons: ["r"] }] }, d.opts)).length, 1, "no picks: cut ideas fill in");
});

test("cycle 15: cut ideas weigh EDHREC's numbers and strength, and don't hold strong cards back", () => {
  const d = c15Deck();
  const edh = {};
  edh[CS.nameKey("Doom Blade")] = { inclusion: 0.6 };
  const withE = CS.cutCandidates(d.prof, d.syn, d.cards, Object.assign({ edhrec: edh }, d.opts));
  const off = withE.find((x) => x.name === "Off Plan");
  assert.ok(off.inc === 0 && off.reasons.some((r) => /^Not on this commander's EDHREC page$/.test(r)), off.reasons.join("; "));
  assert.ok(withE.find((x) => x.name === "Doom Blade").keep > withE.find((x) => x.name === "Removal 0").keep, "an often-run card is kept over the same card EDHREC doesn't list");
  const ideas = CS.cutSuggestions(d.prof, d.syn, d.cards, Object.assign({ edhrec: edh }, d.opts));
  // cycle 26: 36 lands at a 2.1 curve with 20 cheap ramp and draw is more than Karsten's count, so a land can be a cut idea
  const dl = CS.landCount(d.prof, d.lines, {}, d.cards);
  assert.ok(ideas.length && ideas.every((x) => x.tie < 75 && !x.locked && !x.staple && (!x.land || dl.count > dl.target)), JSON.stringify(dl));
  assert.ok(!ideas.some((x) => x.reasons.length === 1 && /^Not on this commander's EDHREC page/.test(x.reasons[0]) && x.roles.length), "a note alone doesn't make a role card a cut idea");
});

test("cycle 15: missed synergies: evasion, copying abilities, untapping", () => {
  const t = (n, ty, tx, c) => CS.cardTraits(fc(n, ty, tx, c));
  assert.ok(t("Soul", "Creature \u2014 Spirit", "Soul can't block and can't be blocked.", 1).gives.evasion);
  assert.ok(t("Thopter", "Artifact Creature \u2014 Thopter", "Flying", 0).gives.evasion);
  assert.ok(!t("Big", "Creature \u2014 Beast", "Trample", 5).gives.evasion);
  assert.ok(t("Ninja Lord", "Legendary Creature \u2014 Ninja", "Each creature card in your hand has ninjutsu {2}{U}{B}.", 4).wants.evasion);
  assert.ok(t("Spy", "Legendary Creature", "Whenever one or more creatures you control deal combat damage to a player, draw a card.", 3).wants.evasion);
  assert.ok(t("Resonator", "Artifact", "{2}, {T}: Copy target triggered ability you control.", 2).gives.copyab);
  assert.ok(t("Boots", "Legendary Creature", "If a creature you control dealing combat damage to a player causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.", 4).gives.copyab);
  assert.ok(t("Reversal", "Instant", "Untap all nonland permanents you control.", 2).gives.untap);
  assert.ok(t("Rock", "Artifact", "{T}: Add {C}{C}.", 1).wants.untap && !t("Elf", "Creature \u2014 Elf", "{T}: Add {G}.", 1).wants.untap);
  // a commander with a trigger wants it copied, but copying isn't listed as the deck's plan
  assert.ok(zurgoProfile.commander.wants.copyab);
  assert.ok(!CS.deckSynergy(zurgoProfile, deckSlims).plan.some((p) => p.label === "copyab"));
});

// ---------------------------------------------------------------- cycle 16: synergy audit (10 hand-mapped decks; Nelly Borca, Land Tax)
test("cycle 16: forced combat, opponents entering tapped, attack limits (a Nelly Borca list)", () => {
  const t = (n, ty, tx, c) => CS.cardTraits(fc(n, ty, tx, c));
  const spy = t("Goblin Spymaster", "Creature \u2014 Goblin Rogue", 'First strike\nAt the beginning of each opponent\'s end step, that player creates a 1/1 red Goblin creature token with "Creatures you control attack each combat if able."', 3);
  assert.ok(spy.gives.forced, "a token handed to an opponent that must attack forces combat");
  assert.ok(!spy.gives.bodies, "that token still isn't a body for you");
  const nelly = t("Nelly Borca, Impulsive Accuser", "Legendary Creature \u2014 Human Detective", "Vigilance\nWhenever Nelly Borca attacks, suspect target creature. Then goad all suspected creatures.\nWhenever one or more creatures an opponent controls deal combat damage to one or more of your opponents, you and the controller of those creatures each draw a card.", 4);
  assert.ok(nelly.gives.forced && nelly.wants.forced);
  assert.ok(t("Grand Melee", "Enchantment", "All creatures attack each combat if able.\nAll creatures block each combat if able.", 4).gives.forced);
  assert.ok(!t("Brute", "Creature \u2014 Ogre", "Brute attacks each combat if able.", 2).gives.forced, "a drawback on your own creature isn't forced combat");
  const consuls = t("Authority of the Consuls", "Enchantment", "Creatures your opponents control enter tapped.\nWhenever a creature an opponent controls enters, you gain 1 life.", 1);
  assert.ok(consuls.gives.stax && !consuls.gives.deter && !consuls.gives.forced);
  assert.ok(t("Kismet", "Enchantment", "Artifacts, creatures, and lands your opponents control enter tapped.", 4).gives.stax);
  assert.ok(t("Crawlspace", "Artifact", "No more than two creatures can attack you each combat.", 3).gives.deter);
  const maze = t("Maze of Ith", "Land", "{T}: Untap target attacking creature. Prevent all combat damage that would be dealt to and dealt by that creature this turn.", 0);
  assert.ok(maze.gives.deter && !maze.wants.attacks, "Maze of Ith is defense, not an attack payoff");
});

test("cycle 16: death-trigger doublers, Skullclamp, recursion, catch-up lands", () => {
  const t = (n, ty, tx, c) => CS.cardTraits(fc(n, ty, tx, c));
  const teysa = t("Teysa Karlov", "Legendary Creature \u2014 Human Advisor", "If a creature dying causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.\nCreature tokens you control have vigilance and lifelink.", 4);
  assert.ok(teysa.wants.dietrig);
  assert.ok(t("Opportunist", "Creature \u2014 Human Rogue", "Whenever one or more other creatures die, draw a card. This ability triggers only once each turn.", 3).gives.dietrig, "\"die\" counts as well as \"dies\"");
  assert.ok(t("Traveler", "Creature \u2014 Human Soldier", "When Traveler dies, create a 1/1 white Spirit creature token with flying.", 1).gives.dietrig);
  assert.ok(!t("Bear", "Creature \u2014 Bear", "Trample", 2).gives.dietrig);
  assert.ok(t("Clamp", "Artifact \u2014 Equipment", "Equipped creature gets +1/-1.\nWhenever equipped creature dies, draw two cards.\nEquip {1}", 1).wants.fodder);
  assert.ok(t("Elder", "Creature \u2014 Snake Shaman", "Sacrifice Elder: Search your library for a basic land card, put that card onto the battlefield tapped, then shuffle.", 2).gives.deaths, "a creature that sacrifices itself dies");
  assert.ok(!t("Pod", "Artifact", "{1}{G}, {T}, Sacrifice a creature: Search your library for a creature card with mana value equal to 1 plus the sacrificed creature's mana value, put that card onto the battlefield, then shuffle. Activate only as a sorcery.", 4).gives.blink, "cycle 91: a tutor that puts a creature card onto the battlefield isn't blink");
  assert.ok(t("Order", "Sorcery", "As an additional cost to cast this spell, sacrifice a green creature.\nSearch your library for a green creature card, put it onto the battlefield, then shuffle.", 4).gives.deaths);
  assert.ok(t("Skeleton", "Creature \u2014 Skeleton Warrior", "{1}{B}: Return Skeleton from your graveyard to the battlefield tapped.", 2).gives.fodder);
  assert.ok(t("Pox", "Sorcery", "Each player loses 1 life, discards a card, sacrifices a creature, then sacrifices a land.", 4).wants.fodder);
  assert.ok(t("Dina", "Legendary Creature \u2014 Elf Warlock", "Whenever you sacrifice a creature, draw a card. This ability triggers only once each turn.", 2).wants.deaths);
  assert.ok(t("Mage", "Creature \u2014 Human Wizard", "Whenever a +1/+1 counter is put on Mage, you may draw a card.", 3).wants.counters);
  const tax = t("Land Tax", "Enchantment", "At the beginning of your upkeep, if an opponent controls more lands than you, you may search your library for up to three basic land cards, reveal them, put them into your hand, then shuffle.", 1);
  assert.ok(tax.roles.draw && tax.wants.lowlands, "Land Tax is repeatable card advantage that wants you behind on lands");
  assert.ok(t("Ranger", "Creature \u2014 Elf", "Return a Forest you control to its owner's hand: Untap target creature. Activate only once each turn.", 1).gives.lowlands);
});

test("cycle 16: untapping: creatures vs artifacts, mana creatures, self-untapping rocks", () => {
  const t = (n, ty, tx, c) => CS.cardTraits(fc(n, ty, tx, c));
  const retreat = t("Retreat", "Enchantment", "Landfall \u2014 Whenever a land you control enters, choose one \u2014\n\u2022 You may tap or untap target creature.\n\u2022 Scry 1.", 3);
  assert.ok(retreat.gives.untapc && !retreat.gives.untap, "untapping creatures doesn't help a mana rock");
  const key = t("Key", "Artifact", "{1}, {T}: Untap another target artifact.", 1);
  assert.ok(key.gives.untap && !key.gives.untapc);
  assert.ok(!t("Birds", "Creature \u2014 Bird", "Flying\n{T}: Add one mana of any color.", 1).wants.untapc, "a plain mana creature isn't a tap-ability creature");
  assert.ok(t("Priest", "Creature \u2014 Elf Druid", "{T}: Add {G} for each Elf on the battlefield.", 2).wants.untapc, "a mana creature that grows with the board is worth untapping");
  assert.ok(t("Monolith", "Artifact", "Monolith doesn't untap during your untap step.\n{T}: Add {C}{C}{C}.\n{3}: Untap Monolith.", 3).wants.copyab);
});

test("cycle 16: the Your deck panel's context: deck Fit words, role words, plan examples, grouped combos, other cut options", () => {
  // cycle 33: where the score sits against the usual range, with no "higher than all 57"
  assert.equal(CS.deckFitWords(60), "above the 45-52 range most well-liked decks score");
  assert.match(CS.deckFitWords(48), /^in the 45-52 range/);
  assert.match(CS.deckFitWords(40), /^below the 45-52 range/);
  assert.equal(CS.roleWord(5, 8), "light");
  assert.equal(CS.roleWord(10, 10), "about right");
  assert.equal(CS.roleWord(14, 10), "heavy");
  const syn = CS.deckSynergy(zurgoProfile, deckSlims);
  syn.plan.slice(0, 4).forEach((p) => {
    assert.ok(p.giveNames.length && p.wantNames.length, p.label);
    assert.ok(!p.giveNames.concat(p.wantNames).includes("Zurgo Stormrender") || p.giveNames.length === 1 || p.wantNames.length === 1, "the commander only when it's the one card");
  });
  const g = CS.groupCombos([
    { id: "a", others: ["Crusade", "Altar"], needs: ["Persist Creature"], produces: ["Infinite counters"], bracketN: 1, bracketLabel: "Exhibition" },
    { id: "b", others: ["Crusade", "Seer"], needs: ["Persist Creature"], produces: ["Infinite counters"], bracketN: 2, bracketLabel: "Core" },
    { id: "c", others: ["Crusade", "Seer"], needs: [], produces: ["Infinite mana"], bracketN: 1, bracketLabel: "Exhibition" },
  ]);
  assert.equal(g.length, 2);
  assert.deepEqual(g[0].common, ["Crusade"]);
  assert.deepEqual(g[0].oneOf.sort(), ["Altar", "Seer"]);
  assert.equal(g[0].bracketN, 2, "the group shows its highest bracket");
  const cands = CS.cutCandidates(zurgoProfile, syn, deckSlims, {});
  const alts = CS.cutAlternates([], cands, zurgoProfile, null, {}, [cands[cands.length - 1].name], 4, {});
  // cycle 69: cards that use what the commander makes are its engine now, so this tight deck has fewer plain cards to offer
  assert.ok(alts.length >= 2 && alts.length <= 4);
  assert.ok(!alts.some((x) => x.name === cands[cands.length - 1].name), "never repeats a cut already listed");
  assert.equal(new Set(alts.map((x) => x.name)).size, alts.length);
});

test("cycle 17: sortCards orders the open pile without touching it; cards without the number go last", () => {
  const cards = [
    { id: "a", name: "A", onEdhrec: true, inclusion: 0.2, synergy: 0.1 },
    { id: "b", name: "B", onEdhrec: false, inclusion: 0.9, synergy: 0.9 },
    { id: "c", name: "C", onEdhrec: true, inclusion: 0.6, synergy: -0.2 },
    { id: "d", name: "D", onEdhrec: true, inclusion: 0.6, synergy: 0.4 },
  ];
  const info = { a: { usd: 3, cmc: 4 }, b: { usd: null, cmc: 1 }, c: { usd: 0.25, cmc: 2 }, d: { usd: 1, cmc: 2 } };
  const fit = { a: 70, b: 90, c: null, d: 40 };
  const look = (c) => ({ rec: c, info: info[c.id], fit: fit[c.id] });
  const ids = (k) => CS.sortCards(cards, k, look).map((c) => c.id).join("");
  const before = cards.map((c) => c.id).join("");
  assert.equal(ids("rec"), "abcd", "Recommended keeps the pile's order");
  assert.equal(ids("nope"), "abcd", "an unknown sort keeps the pile's order");
  assert.equal(ids("fit"), "badc", "Fit high first; no Fit last");
  assert.equal(ids("played"), "cdab", "Most played high first, ties keep pile order; not on EDHREC last even with a number");
  assert.equal(ids("synergy"), "dacb");
  assert.equal(ids("cheap"), "abcd", "cycle 29: no Cheapest sort (an old key keeps the pile's order)");
  assert.equal(ids("cmc"), "bcda", "Mana value low first, ties keep pile order");
  assert.equal(cards.map((c) => c.id).join(""), before, "the pile itself is untouched");
  assert.deepEqual(CS.sortCards([], "fit", look), []);
  assert.equal(CS.sortCards(cards, "cmc", () => null).map((c) => c.id).join(""), "abcd", "no details: pile order");
  assert.deepEqual(CS.SORTS.map((x) => x.key), ["rec", "fit", "played", "synergy", "cmc"]);
});

test("cycle 29: Good in any deck leaves out the commander's EDHREC page, strongest first", needsEdhrec, () => {
  const edMap = CS.edhrecById(edhrec);
  const info = {};
  searchAll1.data.forEach((sc) => (info[sc.id] = CS.slimCard(sc)));
  const pile = { key: "any", cards: [] };
  const add = CS.anyDeckCards(pile, searchAll1.data, edMap, deckNames, info);
  assert.ok(add.length > 20, "plenty left after the page's cards: " + add.length);
  const onPage = searchAll1.data.filter((sc) => edMap[sc.id]).length;
  assert.ok(onPage > 20, "the fixture page has EDHREC cards to leave out: " + onPage);
  for (const c of add) {
    assert.ok(!CS.onEdhrecPage(c.id, edMap), c.name + " is on the commander's page");
    assert.ok(!deckNames[CS.nameKey(c.name)], c.name + " is in the deck");
    assert.equal(c.section, "any");
  }
  const st = add.map((c) => CS.strength(info[c.id]).score);
  assert.deepEqual(st, st.slice().sort((a, b) => b - a), "strongest first");
  // EDHREC down: the strongest popular cards in the colors
  const noEd = CS.anyDeckCards({ key: "any", cards: [] }, searchAll1.data, {}, deckNames, info);
  assert.ok(noEd.length > add.length);
  // page 1 again adds nothing
  pile.cards = add;
  assert.deepEqual(CS.anyDeckCards(pile, searchAll1.data, edMap, deckNames, info), []);
  assert.equal(CS.onEdhrecPage("x", { x: { onEdhrec: true } }), true);
  assert.equal(CS.onEdhrecPage("x", { x: { onEdhrec: false } }), false);
  assert.equal(CS.onEdhrecPage("x", null), false);
});

// cycle 18: an Arcades deck and a Speed Demon deck whose game plans the app failed to grasp
const c18 = JSON.parse(read("scryfall_2026-11-20_decks.json"));
const c18card = (n) => CS.slimCard(c18.cards.concat(c18.arcades, c18.speed).find((c) => c.name === n));
const c18deck = (k, cmd) => {
  const slims = c18[k].map(CS.slimCard);
  const profile = CS.deckProfile(slims, cmd);
  return { slims, profile, syn: CS.deckSynergy(profile, slims) };
};

test("cycle 18: roles read from real cards (tutors with a land option, protection, removal, wipes)", () => {
  const roles = (n) => CS.cardTraits(c18card(n)).roles;
  for (const n of ["Starfield Shepherd", "Finale of Devastation", "Demonic Consultation", "Expedition Map", "Crop Rotation"])
    assert.ok(roles(n).tutors, n + " is a tutor");
  assert.ok(!roles("Misty Rainforest").tutors, "a fetch land (a basic land type) isn't a tutor");
  assert.ok(roles("Snuff Out").removal, "nonblack creature removal");
  for (const n of ["Deflecting Swat", "Imp's Mischief", "Sylvan Safekeeper", "Counterspell", "Reprieve"])
    assert.ok(roles(n).protection, n + " protects");
  assert.ok(roles("Archfiend of Depravity").wipes, "sacrifices the rest");
});

test("cycle 18: labels for copies, defenders, colorless and speed", () => {
  const t = (n) => CS.cardTraits(c18card(n));
  for (const n of ["The Jolly Balloon Man", "Kiki-Jiki, Mirror Breaker", "Splinter Twin", "Panharmonicon"])
    assert.ok(t(n).gives.blink, n + " re-uses enter triggers");
  assert.ok(t("Wall of Omens").gives.defender && t("Steel Wall").gives.defender);
  for (const n of ["Tetsuko Umezawa, Fugitive", "Meekstone", "Assault Formation", "High Alert"])
    assert.ok(t(n).wants.defender, n + " helps defenders or low-power creatures");
  assert.ok(t("Skittering Cicada").wants.colorless && t("Sol Ring").gives.colorless);
  assert.ok(!t("Swords to Plowshares").gives.colorless, "a white spell isn't colorless");
  const sd = t("The Speed Demon");
  assert.ok(sd.wants.drain, "speed rises when opponents lose life");
  assert.ok(sd.wants.lifegain, "it costs life every turn");
});

test("cycle 18: game kinds: engines and finishers", () => {
  const g = (n) => CS.gameKinds(CS.cardTraits(c18card(n)), c18card(n));
  assert.deepEqual(g("Nexus of Fate").win, ["takes extra turns"]);
  assert.deepEqual(g("Trouble in Pairs").win, [], "stopping an extra turn isn't taking one");
  assert.ok(g("Lurking Predators").engine.includes("creatures"));
  // cycle 19: a cast trigger repeats only on a commander (recast from the command zone)
  const koz = CS.cardTraits(c18card("Kozilek, the Great Distortion"));
  assert.ok(!CS.gameKinds(koz, c18card("Kozilek, the Great Distortion")).engine.includes("cards"), "in the 99, a cast trigger happens once");
  koz.commander = true;
  assert.ok(CS.gameKinds(koz, c18card("Kozilek, the Great Distortion")).engine.includes("cards"));
  assert.ok(g("Panharmonicon").engine.includes("doubling"));
  assert.ok(g("Walking Ballista").win.length && g("Lumra, Bellow of the Woods").win.length);
  assert.deepEqual(g("Counterspell").engine, [], "an instant is never an engine");
});

test("cycle 18: Arcades reads as defenders that attack using toughness, and keeps its plan cards", () => {
  const { slims, profile, syn } = c18deck("arcades", "Arcades, the Strategist");
  assert.equal(syn.plan[0].label, "defender", "defenders lead the themes");
  const winNames = syn.game.wins.map((w) => w.name);
  assert.ok(winNames.includes("Arcades, the Strategist") && winNames.includes("High Alert"), winNames.join(", "));
  const ideas = CS.cutSuggestions(profile, syn, slims, {});
  for (const n of ["Assault Formation", "Walking Bulwark", "Stalwart Shield-Bearers", "Crystal Barricade"])
    assert.ok(!ideas.some((x) => x.name === n), n + " isn't a cut idea");
  assert.ok(!ideas.some((x) => x.reasons.some((r) => /^Surplus (protection|ramp) \u00b7 /.test(r))), "protection is never surplus; mana engines make ramp the plan");
  assert.ok(syn.game.bigMana);
});

test("cycle 18: The Speed Demon's game plan: drain, find, protect", () => {
  const { slims, profile, syn } = c18deck("speed", "The Speed Demon");
  assert.ok(syn.plan.slice(0, 2).some((p) => p.label === "drain"), syn.plan.map((p) => p.label).join(", "));
  assert.ok(syn.game.wins.some((w) => w.name === "Gray Merchant of Asphodel"));
  assert.ok(syn.game.tutors.length >= 6);
  assert.ok(syn.game.notes.some((n) => /protect/.test(n)), "thin protection is noted");
  const ideas = CS.cutSuggestions(profile, syn, slims, {});
  for (const n of ["Imp's Mischief", "Demonic Consultation"]) assert.ok(!ideas.some((x) => x.name === n), n + " isn't a cut idea");
  // Snuff Out can be an idea only because the deck runs 13 removal, never as "works with almost nothing"
  const snuff = ideas.find((x) => x.name === "Snuff Out");
  assert.ok(!snuff || snuff.reasons.every((r) => /^Surplus removal \u00b7 /.test(r)), snuff && snuff.reasons.join("; "));
  const lines = CS.gamePlanLines(syn.game, 2);
  // cycle 91: paying your own life isn't drain, so the cEDH shape can lead; drain stays in the read, ahead of the life
  // gain the commander only needs to pay for itself
  assert.match(lines[0], /^Plan: .*draining and burning opponents/); // cycle 20: the route line comes first
  assert.ok(profile.route.scores.drain > profile.route.scores.lifegain, JSON.stringify(profile.route.scores));
  assert.match(lines[1], /^Engine: \d+ cards \u00b7 making cards \(The Speed Demon/);
  assert.match(lines[lines.length - 1], / \u00b7 or 1 of 2 combos$/);
});

test("cycle 37: the game plan as short heads, the full lines behind a tap", () => {
  const g = {
    route: { kind: "go-wide", also: ["aristocrats", "aggro"], answered: true },
    engineCount: 20, kinds: { cards: ["A"], mana: [], creatures: [], removal: [], doubling: ["D"], fuel: ["F1", "F2"] },
    protection: ["P1, the First", "P2"], tutors: [], wins: [{ name: "Sephiroth, Fabled SOLDIER", why: "drains" }, { name: "Ping", why: "x", backup: true }],
    ramp: 10, removal: 6, wipes: 1, notes: [],
  };
  assert.equal(CS.planShort(g.route), "going wide + sacrificing creatures; wins by attacking with the team");
  assert.equal(CS.planShort({ kind: "combo" }), "wins by a combo");
  assert.equal(CS.planShort(null), "");
  const items = CS.gamePlanItems(g, 1);
  const lines = CS.gamePlanLines(g, 1);
  assert.deepEqual(items.map((x) => x.key), ["plan", "engine", "protection", "tutors", "mana", "wins"]);
  assert.equal(items[0].head, "Your plan: going wide + sacrificing creatures; wins by attacking with the team");
  assert.equal(items[1].head, "Engine: 20 cards \u00b7 2 feed the commander \u00b7 1 copier or doubler");
  assert.equal(items[2].head, "Protection: 2");
  assert.equal(items[3].head, "Tutors: 0");
  assert.equal(items[3].why, null); // nothing to show behind a 0
  assert.equal(items[4].head, "Mana: 10 \u00b7 removal 6 \u00b7 wipes 1");
  assert.equal(items[5].head, "Wins with: Sephiroth, or a combo");
  // every full line is kept as a reason, in order (nothing the app knows is dropped)
  assert.deepEqual(items.filter((x) => x.why).map((x) => x.why), lines.filter((l) => !/^Tutors: 0$/.test(l)));
  assert.equal(CS.gamePlanItems(Object.assign({}, g, { wins: [], route: null }), 0).slice(-1)[0].head, "Wins with: no clear finisher");
  assert.deepEqual(CS.gamePlanItems(null, 0), []);
});

test("cycle 18: game plan words", () => {
  const g = { engineCount: 1, kinds: { cards: ["A"], mana: [], creatures: [], doubling: [] }, protection: [], tutors: [], wins: [], ramp: 9, removal: 2, wipes: 0, notes: [] };
  const l = CS.gamePlanLines(g, 0);
  assert.equal(l[0], "Engine: 1 card \u00b7 making cards (A)");
  assert.equal(l[1], "Protection: 0");
  assert.equal(l[3], "Mana: 9 sources \u00b7 removal 2 \u00b7 wipes 0");
  assert.equal(l[4], "Wins with: no clear finisher \u00b7 combat or engine value");
  assert.equal(CS.gamePlanLines(g, 1)[4], "Wins with: the 1 combo");
  assert.deepEqual(CS.gamePlanLines(null, 0), []);
});

test("cycle 18: cuts respect the game plan (a finisher, a protection card in a deck heavy on draw)", () => {
  const { slims, profile } = c18deck("arcades", "Arcades, the Strategist");
  const extra = [c18card("Nexus of Fate"), c18card("Reprieve")];
  for (let i = 1; i <= 5; i++)
    extra.push({ id: "c18-draw-" + i, name: "Test Draw " + i, typeLine: "Sorcery", frontType: "Sorcery", types: "Sorcery", oracle: "Draw two cards.", text: "Draw two cards.", manaCost: "{2}{U}", cmc: 3, colorIdentity: ["U"] });
  const all = slims.concat(extra);
  const p2 = CS.deckProfile(all, "Arcades, the Strategist");
  const s2 = CS.deckSynergy(p2, all);
  assert.ok(p2.roleCount.draw > 12.5, "draw is over a quarter past the typical count");
  const cands = CS.cutCandidates(p2, s2, all, {});
  const nexus = cands.find((x) => x.name === "Nexus of Fate");
  assert.equal(nexus.planJob, "win");
  // cycle 43 (agent "sweep", K1): a finisher ties in to little by nature, so that's no reason to cut it
  assert.ok(!nexus.reasons.some((r) => /^Ties in to little|\u00b7 off-plan$/.test(r)), nexus.reasons.join("; "));
  assert.ok(!CS.cutSuggestions(p2, s2, all, {}).some((x) => x.name === "Nexus of Fate"), "not a cut idea without a concrete reason");
  assert.ok(nexus.cut < 0.75, "a finisher's job softens the cut score (0.95 without it): " + nexus.cut);
  const rep = cands.find((x) => x.name === "Reprieve");
  assert.ok(!rep.reasons.some((r) => /^Surplus (card draw|protection) \u00b7 /.test(r)), rep.reasons.join("; "));
  const plain = cands.find((x) => x.name === "Test Draw 1");
  assert.ok(plain.reasons.some((r) => /^Surplus card draw \u00b7 \d+ vs ~\d+/.test(r)), "a plain draw spell still is");
});

test("cycle 18 (held-back decks): clones, Spellskite, transmute, X mana, team finishers", () => {
  const t = (n) => CS.cardTraits(c18card(n));
  const g = (n) => CS.gameKinds(t(n), c18card(n));
  for (const n of ["Phantasmal Image", "Mockingbird", "Spark Double"]) {
    assert.ok(t(n).gives.blink && t(n).gives.copyab, n + " copies a creature");
    assert.ok(g(n).engine.includes("doubling"), n + " doubles an engine piece");
  }
  for (const n of ["Spellskite", "Mindbreak Trap"]) assert.ok(t(n).roles.protection, n + " protects");
  assert.ok(t("Drift of Phantasms").roles.tutors, "transmute is a tutor");
  for (const n of ["Carpet of Flowers", "Goblin Anarchomancer"]) assert.ok(t(n).roles.ramp, n + " is ramp");
  for (const n of ["Mirror Entity", "Jetmir, Nexus of Revels"]) assert.deepEqual(g(n).win, ["pumps your whole team"], n);
});

const DASH = String.fromCharCode(0x2014); // the type-line dash
test("cycle 18: finisher and engine edges (Craterhoof's wording, an off-plan engine)", () => {
  const hoof = { id: "c18-hoof", name: "Test Hoof", typeLine: "Creature " + DASH + " Beast", types: "Creature " + DASH + " Beast", frontType: "Creature " + DASH + " Beast", manaCost: "{5}{G}{G}{G}", cmc: 8, colorIdentity: ["G"],
    text: "Haste\nWhen this creature enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control." };
  assert.deepEqual(CS.gameKinds(CS.cardTraits(hoof), hoof).win, ["pumps your whole team"]);
  // an engine piece that ties in to nothing isn't listed as this deck's engine
  const { slims } = c18deck("speed", "The Speed Demon");
  const lone = { id: "c18-lone", name: "Test Lone Engine", typeLine: "Enchantment", types: "Enchantment", frontType: "Enchantment", manaCost: "{2}{U}", cmc: 3, colorIdentity: ["U"],
    text: "Whenever you cast a Wizard spell, scry 1 and draw a card." };
  const all = slims.concat([lone]);
  const p = CS.deckProfile(all, "The Speed Demon");
  const syn = CS.deckSynergy(p, all);
  assert.ok(CS.gameKinds(CS.cardTraits(lone), lone).engine.includes("cards"));
  assert.ok(!syn.game.engine.some((e) => e.name === "Test Lone Engine"), "off-plan engine left out");
  assert.ok(syn.game.engine.some((e) => e.name === "The Speed Demon"), "the commander is always in");
});

// ---------------------------------------------------------------- cycle 19: the game plan in every part of the app
// Notes on three test decks: Kozilek cut "as card draw" for They Came from the Pipes; Graduation Day cut because
// "few decks with this commander" run it; Rayami's Voltron plan missed.
const c19 = JSON.parse(read("scryfall_2026-11-21_decks.json"));
const c19card = (n) => CS.slimCard(c19.cards.concat(c19.zimone, c19.elsha, c19.rayami).find((c) => c.name === n));
const c19deck = (k, cmd) => {
  const slims = c19[k].map(CS.slimCard);
  const profile = CS.deckProfile(slims, cmd);
  return { slims, profile, syn: CS.deckSynergy(profile, slims) };
};

test("cycle 19: side jobs: a big card's cast trigger and a cantrip don't make a role", () => {
  const t = (n) => CS.cardTraits(c19card(n));
  // a big card's cast trigger: its job when you cast it, a side job in a deck that puts it into play for free
  assert.ok(t("Kozilek, Butcher of Truth").roles.draw && t("Kozilek, Butcher of Truth").castRoles.draw, "cast in a normal deck, it draws four");
  const zim = c19deck("zimone", "Zimone, Mystery Unraveler").profile;
  const zk = (n) => zim.cards.find((c) => c.name === n);
  assert.ok(!zk("Kozilek, Butcher of Truth").roles.draw && zk("Kozilek, Butcher of Truth").sideRoles.draw, "Zimone flips it for free: the draw is a side job");
  assert.ok(zk("Kozilek, Butcher of Truth").gives.drawing, "it still draws, for draw payoffs");
  assert.ok(!zk("Ulamog, the Infinite Gyre").roles.removal && zk("Ulamog, the Infinite Gyre").sideRoles.removal);
  assert.ok(!t("Leap").roles.draw && t("Psychotic Fury").sideRoles.draw, "a pump spell's cantrip");
  const denial = t("Arcane Denial");
  assert.ok(denial.roles.protection && !denial.roles.removal && !denial.roles.draw, "a counterspell is protection, not removal or draw"); // cycle 45
  assert.ok(t("Brainstorm").roles.draw && t("Consider").roles.draw, "a card whose job is drawing still draws");
  assert.ok(t("Rhystic Study").roles.draw);
});

test("cycle 19: labels for borrowed keywords, heroic and big edicts", () => {
  const t = (n) => CS.cardTraits(c19card(n));
  const ray = t("Rayami, First of the Fallen");
  assert.ok(ray.wants.keywords && ray.wants.deaths, "Rayami borrows keywords from creatures that die");
  for (const n of ["Slippery Bogle", "Nightveil Predator", "Sire of Seven Deaths", "Rhonas the Indomitable", "Stonecoil Serpent"])
    assert.ok(t(n).gives.keywords, n + " lends keywords");
  assert.ok(!t("Swords to Plowshares").gives.keywords && !t("Sol Ring").gives.keywords);
  assert.ok(t("Graduation Day").wants.heroic, "Graduation Day pays off spells that target a creature");
  for (const n of ["Brute Force", "Infuriate", "Temur Battle Rage", "Leap"]) assert.ok(t(n).gives.heroic, n + " targets your creature");
  assert.ok(!t("Swords to Plowshares").gives.heroic, "removal on their creature isn't heroic");
  const edict = t("Blasphemous Edict");
  assert.ok(edict.gives.deaths && edict.roles.wipes, "each player sacrifices thirteen creatures");
});

test("cycle 19: Zimone: free-flipped titans are finishers, extra land drops are the engine", () => {
  const { slims, profile, syn } = c19deck("zimone", "Zimone, Mystery Unraveler");
  const wins = syn.game.wins.map((w) => w.name);
  for (const n of ["Kozilek, Butcher of Truth", "Ulamog, the Infinite Gyre", "It That Betrays"]) assert.ok(wins.includes(n), n + " wins: " + wins.join(", "));
  assert.equal(syn.game.ids[c19card("Kozilek, Butcher of Truth").id], "win");
  assert.ok(syn.game.kinds.fuel.length >= 10, "cards that feed Zimone");
  assert.match(CS.gamePlanLines(syn.game, 2)[0], /^Plan: lands and landfall/); // cycle 20
  assert.match(CS.gamePlanLines(syn.game, 2)[1], /feed the commander/);
  const ideas = CS.cutSuggestions(profile, syn, slims, {});
  for (const n of ["Exploration", "Dryad of the Ilysian Grove", "Burgeoning", "Lotus Cobra", "Kozilek, Butcher of Truth", "Ulamog, the Infinite Gyre"])
    assert.ok(!ideas.some((x) => x.name === n), n + " isn't a cut idea");
  // land fetching feeds Zimone's landfall: never "more ramp than the deck needs"
  for (const n of ["Farseek", "Rampant Growth", "Nature's Lore", "Three Visits", "Sakura-Tribe Elder"])
    assert.ok(!ideas.some((x) => x.name === n && x.reasons.some((r) => /^More ramp/.test(r))), n + " feeds Zimone");
  // the swap prompt after adding They Came from the Pipes (as the page builds it)
  const cands = CS.cutCandidates(profile, syn, slims, { slims });
  const swaps = CS.swapSuggestions(c19card("They Came from the Pipes"), cands, profile, CS.parseExport(c19.zimone.map((c) => "1 " + c.name).join("\n")).cards, {}, { slims });
  assert.ok(swaps.length >= 3);
  for (const n of ["Kozilek, Butcher of Truth", "Ulamog, the Infinite Gyre", "It That Betrays", "Blightsteel Colossus", "Darksteel Colossus", "Aesi, Tyrant of Gyre Strait", "Rhystic Study"])
    assert.ok(!swaps.some((x) => x.name === n), n + " isn't offered for the Pipes: " + JSON.stringify(swaps));
  assert.ok(swaps.every((x) => !/^few decks|^game Changer/i.test(x.why)), "a note is never the swap's reason: " + JSON.stringify(swaps));
  // with EDHREC numbers: Mirri's Guile isn't on Zimone's page, but the reason is its tie-in, not the note
  const edh = {};
  const withE = CS.swapSuggestions(c19card("They Came from the Pipes"), CS.cutCandidates(profile, syn, slims, { slims, edhrec: edh }), profile, [], {}, { slims, edhrec: edh });
  assert.ok(withE.every((x) => !/^few decks/i.test(x.why)), JSON.stringify(withE));
  // a staple that does the same job goes only for a card that does it better, even when it's the only one left
  const staple = CS.swapSuggestions(c19card("They Came from the Pipes"), cands.filter((x) => x.name === "Rhystic Study"), profile, [], {}, { slims });
  assert.deepEqual(staple, [], JSON.stringify(staple));
  // a finisher goes only for another finisher, even when it's the only card left to offer
  const lone = CS.swapSuggestions(c19card("They Came from the Pipes"), cands.filter((x) => x.name === "Kozilek, Butcher of Truth"), profile, [], {}, { slims });
  assert.deepEqual(lone, []);
  const titan = CS.swapSuggestions(c19card("Ulamog, the Infinite Gyre"), cands.filter((x) => x.name === "Kozilek, Butcher of Truth"), profile, [], {}, { slims });
  assert.match(titan[0].why, /^same plan job \(finisher\)/);
});

test("cycle 19: Elsha: Graduation Day stays; popularity alone is never why a card goes", () => {
  const { slims, profile, syn } = c19deck("elsha", "Elsha, Threefold Master");
  const grad = c19card("Graduation Day");
  assert.ok(syn.fits[grad.id] >= syn.score, "Graduation Day ties in at or above the deck's average");
  // an engine that ties in above the average isn't told there are better cards for its job (Electro, a new card)
  const electro = CS.cutCandidates(profile, syn, slims, { slims, today: "2026-05-01" }).find((x) => x.name === "Electro, Assaulting Battery");
  assert.ok(CS.isNewCard(c19card("Electro, Assaulting Battery"), "2026-05-01"));
  assert.ok(electro && !electro.reasons.some((r) => /better cards for its job/.test(r)), electro && electro.reasons.join("; "));
  const edhrec = {}; // a page that lists nothing: every card is "missing from it"
  const ideas = CS.cutSuggestions(profile, syn, slims, { edhrec, slims });
  assert.ok(!ideas.some((x) => x.name === "Graduation Day"), JSON.stringify(ideas.map((x) => x.name)));
  assert.ok(!ideas.some((x) => x.reasons.length === 1 && /^Not on this commander's EDHREC page/.test(x.reasons[0])), "a note alone is never the reason");
  // a card in its first year isn't marked down for EDHREC's silence or its low popularity
  const cand = (today) => CS.cutCandidates(profile, syn, slims, { edhrec, slims, today }).find((x) => x.name === "Graduation Day");
  assert.ok(CS.isNewCard(grad, "2026-11-21") && !CS.isNewCard(grad, "2027-06-01"));
  assert.ok(cand("2026-11-21").keep > cand("2027-06-01").keep, "new: neutral popularity");
  // cycle 32: spells first, as the hand label has it (was Voltron through its combat-damage trigger; Elsha
  // decks win by commander damage 10% of the time on Playgroup, in combat 78%)
  assert.equal(profile.route && profile.route.kind, "spells");
  // with a low deck average, a card missing from EDHREC still stays once it ties in at or above it
  const low = Object.assign({}, syn, { score: 30 });
  const lowIdeas = CS.cutSuggestions(profile, low, slims, { edhrec, slims });
  assert.ok(!lowIdeas.some((x) => x.tie >= 30 && !x.roles.length && x.reasons.every((r) => /^Tie-in \d+ and strength|^Few decks/.test(r))),
    lowIdeas.map((x) => x.name + " " + x.tie).join(", "));
});

test("cycle 19: Rayami: Voltron with borrowed keywords", () => {
  const { slims, profile, syn } = c19deck("rayami", "Rayami, First of the Fallen");
  assert.equal(profile.route.kind, "voltron");
  assert.ok(profile.route.gear >= 6, "gear " + profile.route.gear);
  assert.equal(syn.game.wins[0].name, "Rayami, First of the Fallen");
  assert.match(CS.gamePlanLines(syn.game, 0)[5], /^Wins with: Rayami \(commander damage, suited up by \d+ Equipment and Auras\)/);
  const ideas = CS.cutSuggestions(profile, syn, slims, {});
  for (const n of ["Sword of Feast and Famine", "Genji Glove", "Blade of the Bloodchief", "Helm of the Host", "Swiftfoot Boots", "Alpha Authority",
    "Slippery Bogle", "Rhonas the Indomitable", "Wilson, Refined Grizzly", "Venomthrope", "Sire of Seven Deaths", "Nightveil Predator", "Stonecoil Serpent"])
    assert.ok(!ideas.some((x) => x.name === n), n + " isn't a cut idea: " + ideas.map((x) => x.name).join(", "));
  assert.ok(syn.plan.some((p) => p.label === "keywords"), "borrowed keywords is one of the deck's themes");
  // a recommendation says what it does for the plan
  const spear = fc("Test Spear", "Artifact \u2014 Equipment", "Equipped creature gets +1/+1 and has trample and lifelink.\nEquip {2}", 1);
  assert.ok(CS.fitScore(spear, profile).reasons.some((r) => /^Suits up Rayami \u00b7 commander damage$/.test(r)));
});

test("cycle 19: routes only where the deck is built for one", () => {
  // cycle 20: every deck now gets an archetype route; Voltron still only where the deck is built for it
  assert.notEqual(zurgoProfile.route && zurgoProfile.route.kind, "voltron", "Zurgo's tokens deck isn't Voltron");
  const zr = [zurgoProfile.route.kind].concat(zurgoProfile.route.also); // tokens and sacrifice: go wide and aristocrats
  assert.ok(zr.includes("go-wide") && zr.includes("aristocrats"), zr.join(", "));
  assert.equal(c19deck("zimone", "Zimone, Mystery Unraveler").profile.route.kind, "lands");
  // a big body counts as a finisher only when the deck puts it into play for free
  const koz = c19card("Kozilek, Butcher of Truth");
  assert.ok(CS.isBigBody(CS.cardTraits(koz), koz) && !CS.isBigBody(CS.cardTraits(c19card("Sol Ring")), c19card("Sol Ring")));
  assert.notEqual(CS.planJobFor(CS.cardTraits(koz), koz, zurgoProfile), "win", "Zurgo doesn't cheat Kozilek in");
});

// ---- cycle 20: Scryfall Tagger tags, archetype routes, route finishers ----
const sc20 = (name, type, text, cmc, extra) =>
  CS.slimCard(Object.assign({ id: "c20-" + name, name: name, type_line: type, oracle_text: text, cmc: cmc || 0, mana_cost: "", color_identity: [], legalities: { commander: "legal" } }, extra || {}));
const TAGS20 = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "data", "card_tags.json"), "utf8"));

test("cycle 20: Tagger tags fill a reading the text rules miss, and the page works without them", () => {
  const prop = sc20("Propaganda", "Enchantment", "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.", 3);
  CS.setCardTags(null);
  const before = CS.cardTraits(prop);
  assert.ok(CS.setCardTags(TAGS20), "the built file loads");
  const after = CS.cardTraits(prop);
  CS.setCardTags(null);
  assert.ok(!before.gives.deter || after.gives.deter, "never loses a reading");
  assert.ok(after.gives.deter, "Propaganda keeps attackers away (pillow fort)");
  assert.ok(!CS.hasCardTags(), "and the page reads cards without the file");
  // the file only holds what the text rules miss, in short codes
  assert.ok(Object.keys(TAGS20.cards).length > 1000 && TAGS20.codes && TAGS20.v === 1);
});

test("cycle 20: a tag never turns a rider into a main role", () => {
  CS.setCardTags({ v: 1, codes: { a: "draw" }, cards: { "c20 pump": "ra" } });
  const pump = sc20("C20 Pump", "Instant", "Target creature gets +2/+2 until end of turn.\nDraw a card.", 1);
  const t = CS.cardTraits(pump);
  CS.setCardTags(null);
  assert.ok(!t.roles.draw, "a cantrip stays a side job: " + JSON.stringify(t.roles));
});

test("cycle 20: alternate wins from tags count as finishers", () => {
  CS.setCardTags({ v: 1, codes: { w: "win" }, cards: { "c20 odd win": "jw" } });
  const odd = sc20("C20 Odd Win", "Enchantment", "At the beginning of your upkeep, if you control seven or more Plains, something happens.", 4);
  const kinds = CS.gameKinds(CS.cardTraits(odd), odd);
  CS.setCardTags(null);
  assert.ok(kinds.win.length, "reads as a win");
});

test("cycle 20: route finishers follow the deck's archetype", () => {
  const artist = sc20("Blood Artist", "Creature \u2014 Vampire", "Whenever Blood Artist or another creature dies, target player loses 1 life and you gain 1 life.", 2, { power: "0", toughness: "1" });
  const t = CS.cardTraits(artist);
  assert.match(String(CS.routeWin(t, artist, { kind: "aristocrats", also: [] })), /drains the table/);
  assert.equal(CS.routeWin(t, artist, { kind: "lands", also: [] }), null, "not a finisher in a lands deck");
  assert.ok(CS.ROUTE_WORDS.combo && CS.ROUTE_WORDS.lands);
});

test("cycle 20: a tag adds a reading the text doesn't have", () => {
  const bland = sc20("C20 Bland Wall", "Enchantment", "When this enchantment enters, scry 1.", 2);
  CS.setCardTags({ v: 1, codes: { d: "deter" }, cards: { "c20 bland wall": "gd" } });
  const t = CS.cardTraits(bland);
  CS.setCardTags(null);
  assert.ok(t.gives.deter, "the tag's label is read");
  assert.ok(!CS.cardTraits(bland).gives.deter, "and only while the tags are loaded");
});

test("cycle 20: a card's type is fuel when the commander pays off that type (Sagas for a Saga commander)", () => {
  const cmd = sc20("C20 Lorekeeper", "Legendary Creature \u2014 Human Wizard", "Whenever you cast a Saga spell, draw a card. Sagas you control have hexproof.", 3);
  const saga = sc20("C20 Old Tale", "Enchantment \u2014 Saga", "I \u2014 Scry 2.\nII \u2014 Draw a card.\nIII \u2014 You gain 3 life.", 2);
  const p = CS.deckProfile([cmd, saga], "C20 Lorekeeper");
  assert.equal(CS.planJobFor(CS.cardTraits(saga), saga, p), "fuel");
});

test("cycle 21: fit in words follows tie-in (strong from 70, some from 30)", () => {
  assert.equal(CS.fitTier(100).word, "Strong fit");
  assert.equal(CS.fitTier(70).key, "strong");
  assert.equal(CS.fitTier(69).key, "some");
  assert.equal(CS.fitTier(30).key, "some");
  assert.equal(CS.fitTier(29).word, "Little fit");
  assert.equal(CS.fitTier(0).key, "little");
  assert.equal(CS.fitTier(null), null, "no tie-in, no words");
  assert.equal(CS.fitTier(NaN), null);
  const f = CS.blendFit(CS.fitScore(byName(recSlims, "Will of the Mardu"), zurgoProfile), CS.strength(byName(recSlims, "Will of the Mardu")));
  assert.equal(CS.fitTier(f.tieIn).key, f.tieIn >= 70 ? "strong" : f.tieIn >= 30 ? "some" : "little", "the page reads tie-in, not the blend");
});

test("cycle 21: a commander's short name for the stats line", () => {
  assert.equal(CS.shortCommander("Zurgo Stormrender"), "Zurgo");
  assert.equal(CS.shortCommander("Kinnan, Bonder Prodigy"), "Kinnan");
  assert.equal(CS.shortCommander("The Wise Mothman"), "The Wise Mothman");
  assert.equal(CS.shortCommander("Tom Bombadil"), "Tom Bombadil");
  assert.equal(CS.shortCommander("Rin and Seri, Inseparable"), "Rin and Seri");
  assert.equal(CS.shortCommander(""), "");
  assert.equal(CS.shortCommander(null), "");
});

test("cycle 21: no Fit number in cut reasons or the sort menu", () => {
  const fitSort = CS.SORTS.filter((x) => x.key === "fit")[0];
  assert.equal(fitSort.label, "Fits your list"); // cycle 65 (was Fits your deck)
  const ideas = CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {});
  const all = CS.fillCuts(ideas, zurgoProfile, zurgoSyn, zurgoSlims, {}, ideas.length + 5);
  assert.ok(all.some((x) => x.filler), "fillers are in the list");
  all.forEach((x) => assert.ok(!/\bFit (\d|unknown)/.test(x.reasons.join(" ")), x.reasons.join(" ")));
});

test("cycle 65: sort names say what each order does, with the commander's short name", () => {
  assert.deepEqual(CS.SORTS.map((x) => CS.sortLabel(x.key, "Zurgo Stormrender")), ["Best overall", "Fits your list", "Popular with Zurgo", "Signature cards", "Lowest mana cost"]);
  assert.equal(CS.sortHint("played", "Zurgo Stormrender"), "What most Zurgo decks run");
  assert.equal(CS.sortHint("synergy", "Zurgo Stormrender"), "Far more common in Zurgo decks than elsewhere");
  assert.equal(CS.sortHint("fit", "Zurgo Stormrender"), "Ties into your plan and themes, popularity ignored");
  assert.equal(CS.sortLabel("played", "The Ur-Dragon"), "Popular with Ur-Dragon", "no leading The");
  assert.equal(CS.sortHint("played", "The Ur-Dragon"), "What most Ur-Dragon decks run");
  assert.equal(CS.sortLabel("played", "The Wandering Minstrel"), "Popular with this commander", "too long: this commander");
  assert.equal(CS.sortHint("played", "The Wandering Minstrel"), "What most decks for this commander run");
  assert.equal(CS.sortHint("synergy", "The Wandering Minstrel"), "Far more common in decks for this commander than elsewhere");
  assert.equal(CS.sortLabel("played", ""), "Popular with this commander");
  assert.equal(CS.sortLabel("nope", "Zurgo Stormrender"), "");
  CS.SORTS.forEach((x) => {
    ["Zurgo Stormrender", "The Ur-Dragon", "The Wandering Minstrel"].forEach((n) => {
      assert.ok(CS.sortLabel(x.key, n).length <= 27, CS.sortLabel(x.key, n));
      assert.ok(!/[{}]|Recommended|Fits your deck/.test(CS.sortLabel(x.key, n) + CS.sortHint(x.key, n)));
    });
  });
});

// ---- cycle 23: plan shapes from five Most Likes decks (Winota, K'rrik, Ovika, Wilhelt, Shroofus) ----
const c23 = JSON.parse(read("scryfall_2026-11-23_decks.json"));
const c23deck = (k, cmd) => {
  const slims = c23[k].map(CS.slimCard);
  const profile = CS.deckProfile(slims, cmd);
  return { slims, profile, syn: CS.deckSynergy(profile, slims) };
};
const c23find = (d, n) => d.profile.cards.find((c) => c.name === n);
const c23slim = (d, n) => d.slims.find((s) => s.name === n);

test("cycle 23: Winota: non-Humans attack to find Humans; both halves are the plan", () => {
  const d = c23deck("winota", "Winota, Joiner of Forces");
  assert.equal(d.profile.hooks.attackNot, "human");
  assert.ok(d.profile.commander.wants.attacks, "Winota pays off attacking");
  for (const n of ["Kitesail Scout", "Ornithopter", "Raise the Alarm"])
    assert.ok(c23find(d, n).gives.attacks, n + " attacks for Winota (a non-Human, or non-Human tokens)");
  assert.ok(!c23find(d, "Th\u00e9oden, King of Rohan").gives.attacks, "a Human is what she finds, not what triggers her");
  assert.equal(CS.planJobFor(c23find(d, "Kitesail Scout"), c23slim(d, "Kitesail Scout"), d.profile), "fuel");
  const ideas = CS.cutSuggestions(d.profile, d.syn, d.slims, {}).map((x) => x.name);
  for (const n of ["Kitesail Scout", "Raise the Alarm", "Hop to It", "Th\u00e9oden, King of Rohan", "Fallaji Vanguard"])
    assert.ok(!ideas.includes(n), n + " is part of the plan: " + ideas.join(", "));
  // the commander names Humans, so Humans count as its type even though Human is too common elsewhere
  const thc = CS.cutCandidates(d.profile, d.syn, d.slims, {}).find((x) => x.name === "Th\u00e9oden, King of Rohan");
  assert.ok(thc.engine, "a Human in Winota's deck is the commander's own type");
});

test("cycle 23: Shroofus: a commander whose own type has the combat-damage trigger is a Voltron plan", () => {
  const d = c23deck("shroofus", "Shroofus Sproutsire");
  assert.equal(d.profile.route.kind, "voltron");
  assert.ok(!d.profile.route.also.includes("combo"), "mana Elves and land droppers aren't the cEDH shape: " + d.profile.route.also);
  assert.ok(d.profile.commander.wants.heroic && d.profile.commander.wants.gear, "a Voltron commander wants what suits it up");
  const ideas = CS.cutSuggestions(d.profile, d.syn, d.slims, {}).map((x) => x.name);
  for (const n of ["Primal Bellow", "Invigorate", "Tyvar's Stand", "Overprotect"])
    assert.ok(!ideas.includes(n), n + " suits up Shroofus: " + ideas.join(", "));
  assert.ok(ideas.includes("Savage Summoning"), "a weak card still goes");
  for (const n of ["Sakura-Tribe Scout", "Elvish Pioneer", "Arboreal Grazer"])
    assert.ok(c23find(d, n).roles.ramp, n + " puts a land from your hand onto the battlefield: ramp");
  // but a land dropper doesn't make a deck "built to make a lot of mana": Zimone's rocks can still be spare ramp
  assert.ok(!zimoneSyn.game.bigMana, "Zimone: " + zimoneProfile.roleCount.ramp + " ramp, not a big-mana deck");
  assert.ok(CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, {}).some((x) => x.name === "Simic Signet"));
});

test("cycle 23: Ovika: noncreature spells feed it, and a rock that draws by sacrificing itself is ramp", () => {
  const d = c23deck("ovika", "Ovika, Enigma Goliath");
  assert.ok(d.profile.commander.wants.noncreature && d.profile.commander.wants.bigspell, "noncreature spells, more mana value = more Goblins");
  const mind = c23find(d, "Mind Stone");
  assert.ok(mind.roles.ramp && !mind.roles.draw && mind.sideRoles.draw, "Mind Stone: ramp, its draw a side job");
  assert.ok(c23find(d, "Coveted Jewel").roles.draw, "drawing three when it enters is still card draw");
  assert.ok(!c23find(d, "Dig Through Time").gives.noncreature, "instants link through spells, not twice");
  assert.equal(CS.planJobFor(mind, c23slim(d, "Mind Stone"), d.profile), "fuel");
  assert.ok(d.profile.roleCount.draw <= 16, "draw " + d.profile.roleCount.draw);
  const ideas = CS.cutSuggestions(d.profile, d.syn, d.slims, {});
  for (const n of ["Mind Stone", "Commander's Sphere", "Hedron Archive", "Izzet Locket", "Dreamstone Hedron", "Stonespeaker Crystal"])
    assert.ok(!ideas.some((x) => x.name === n && x.reasons.some((r) => /More card draw/.test(r))), n + " isn't spare card draw");
});

test("cycle 23: Wilhelt: Grave Pact is the engine; Gravecrawler is fodder that comes back", () => {
  const d = c23deck("wilhelt", "Wilhelt, the Rotcleaver");
  const gp = c23find(d, "Grave Pact");
  assert.ok(CS.gameKinds(gp, c23slim(d, "Grave Pact")).engine.includes("removal"));
  assert.equal(d.syn.game.ids[gp.id], "engine");
  assert.ok(!CS.cutSuggestions(d.profile, d.syn, d.slims, {}).some((x) => x.name === "Grave Pact"));
  assert.ok(c23find(d, "Gravecrawler").gives.fodder, "castable from the graveyard: fodder");
  assert.match(CS.gamePlanLines(d.syn.game, 0)[1], /opponents sacrifice \(Grave Pact\)/);
  // an engine piece that ties in is never "more X than the deck needs" (Dark Prophecy draws on every death in Zurgo)
  const dp = zurgoProfile.cards.find((c) => c.name === "Dark Prophecy");
  assert.equal(zurgoSyn.game.ids[dp.id], "engine");
  assert.ok(!CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {}).some((x) => x.name === "Dark Prophecy"));
});

test("cycle 23: K'rrik: Necropotence and Asmodeus are draw engines; Necrotic Ooze uses graveyards", () => {
  const d = c23deck("krrik", "K'rrik, Son of Yawgmoth");
  for (const n of ["Necropotence", "Asmodeus the Archfiend"])
    assert.ok(CS.gameKinds(c23find(d, n), c23slim(d, n)).engine.includes("cards"), n);
  assert.ok(c23find(d, "Necrotic Ooze").wants.graveyard, "creature cards in all graveyards");
  assert.equal(d.profile.route.kind, "combo");
});

// ---------------------------------------------------------------- cycle 25: outcome check fixes
// Playgroup win methods for ~1,500 commanders (tools/benchmark/outcomes.js) showed three general misses.
const sc25 = (name, type, text, cmc, extra) =>
  CS.slimCard(Object.assign({ id: "c25-" + name, name: name, type_line: type, oracle_text: text, cmc: cmc || 0, mana_cost: "", color_identity: [], legalities: { commander: "legal" } }, extra || {}));
const c25filler = (n, type, text) => Array.from({ length: n }, (_, i) => sc25(type.split(" ")[0] + " Filler " + i, type, text, 3));

test("cycle 25: a legendary card's first name is its own name (Karlov of the Ghost Council)", () => {
  const karlov = sc25("Karlov of the Ghost Council", "Legendary Creature — Spirit Advisor", "Whenever you gain life, put two +1/+1 counters on Karlov.", 2, { power: 2, toughness: 2 });
  assert.match(CS.cardTraits(karlov).text, /counters on ~/);
  const lord = sc25("Lord of the Pit", "Creature — Demon", "At the beginning of your upkeep, sacrifice a creature other than Lord of the Pit.", 7);
  assert.ok(!/~ of the pit/.test(CS.cardTraits(lord).text), "nonlegendary names stay whole");
});

test("cycle 25: commanders that grow themselves read as a commander-damage threat", () => {
  const t = (name, text, power) => CS.cardTraits(sc25(name, "Legendary Creature — Test", text, 3, { power: power || 2, toughness: 2 }));
  assert.ok(CS.selfGrows(t("Karlov of the Ghost Council", "Whenever you gain life, put two +1/+1 counters on Karlov.")));
  assert.ok(CS.selfGrows(t("Tifa Lockhart", "Trample\nLandfall — Whenever a land you control enters, double Tifa Lockhart's power until end of turn.")));
  assert.ok(CS.selfGrows(t("Omnath, Locus of Mana", "Omnath gets +1/+1 for each unspent green mana you have.")));
  assert.ok(!CS.selfGrows(t("Grow Others", "Whenever you gain life, put a +1/+1 counter on target creature.")), "pumping others isn't growing itself");
  // a Karlov deck: life gain feeds the commander, so Voltron joins the plan with no Equipment
  const cmd = sc25("Karlov of the Ghost Council", "Legendary Creature — Spirit Advisor", "Whenever you gain life, put two +1/+1 counters on Karlov.", 2, { power: 2, toughness: 2 });
  const deck = [cmd].concat(c25filler(30, "Creature — Cleric", "Lifelink\nWhenever this creature attacks, you gain 1 life."), c25filler(5, "Instant", "Target creature you control gains hexproof and indestructible until end of turn."));
  const prof = CS.deckProfile(deck, cmd.name);
  assert.ok(prof.route.kind === "voltron" || prof.route.also.includes("voltron"), JSON.stringify(prof.route.scores));
  assert.ok(prof.route.grows);
  const syn = CS.deckSynergy(prof, deck);
  assert.match(syn.game.wins[0].why, /^commander damage, it grows itself/);
});

test("cycle 25: milling opponents is its own route, apart from filling your graveyard", () => {
  const opp = CS.cardTraits(sc25("Opp Mill", "Sorcery", "Each opponent mills four cards.", 2));
  assert.ok(opp.gives.oppmill && !opp.gives.graveyard, JSON.stringify(opp.gives));
  const self = CS.cardTraits(sc25("Self Mill", "Sorcery", "Mill four cards. Return a creature card from your graveyard to your hand.", 2));
  assert.ok(self.gives.graveyard && !self.gives.oppmill, JSON.stringify(self.gives));
  const either = CS.cardTraits(sc25("Either Mill", "Artifact", "{T}: Target player mills two cards.", 1));
  assert.ok(either.gives.graveyard && either.gives.oppmill, "target player: either");
  const bruvac = sc25("Bruvac the Grandiloquent", "Legendary Creature — Human Advisor", "If an opponent would mill one or more cards, they mill twice that many cards instead. (To mill a card, a player puts the top card of their library into their graveyard.)", 3, { power: 1, toughness: 5 });
  const bt = CS.cardTraits(bruvac);
  assert.ok(bt.wants.oppmill && !bt.gives.graveyard, "the reminder text isn't self-mill: " + JSON.stringify(bt.gives));
  const deck = [bruvac].concat(c25filler(20, "Sorcery", "Target opponent mills three cards."), c25filler(10, "Creature — Crab", "Whenever a land you control enters, target player mills three cards."));
  const prof = CS.deckProfile(deck, bruvac.name);
  assert.equal(prof.route.kind, "mill");
  assert.ok(CS.deckSynergy(prof, deck).game.wins.some((w) => /mills opponents/.test(w.why)));
});

test("cycle 25: one ping card is a backup finisher unless the deck is built to drain", () => {
  const cmd = sc25("Artifact Boss", "Legendary Creature — Artificer", "Whenever an artifact you control enters, draw a card.", 4, { power: 3, toughness: 3 });
  const tremors = sc25("Ping Tremors", "Enchantment", "Whenever a creature you control enters, this enchantment deals 1 damage to each opponent.", 2);
  const merchant = sc25("Devotion Drain", "Creature — Zombie", "When this creature enters, each opponent loses X life, where X is your devotion to black.", 5, { power: 2, toughness: 4 });
  const base = [cmd].concat(c25filler(30, "Artifact", "{T}: Add {C}. Artifacts you control have hexproof."));
  const winsOf = (extra) => {
    const deck = base.concat(extra);
    const prof = CS.deckProfile(deck, cmd.name);
    assert.ok(!["drain", "aristocrats", "lifegain", "spells", "wheels"].includes(prof.route.kind), prof.route.kind);
    const game = CS.deckSynergy(prof, deck).game;
    return { main: game.wins.filter((w) => !w.backup).map((w) => w.name), backup: game.wins.filter((w) => w.backup).map((w) => w.name), game };
  };
  const one = winsOf([tremors, merchant]);
  assert.ok(!one.main.includes("Ping Tremors") && one.backup.includes("Ping Tremors"), "one ping card: a backup finisher, not the plan");
  assert.ok(one.main.includes("Devotion Drain"), "a drain that scales still is");
  assert.equal(one.game.ids["c25-Ping Tremors"], "win", "still a finisher's job, so cut ideas keep it");
  assert.match(CS.gamePlanLines(one.game, 0).slice(-1)[0], /backup Ping Tremors/);
  const four = [0, 1, 2, 3].map((i) => sc25("Ping Tremors " + i, "Enchantment", "Whenever a creature you control enters, this enchantment deals 1 damage to each opponent.", 2));
  assert.equal(winsOf(four).main.filter((n) => /^Ping Tremors/.test(n)).length, 4, "four add up");
});

// ---------------------------------------------------------------- cycle 26: review notes, fixed at the rule
test("cycle 26: a creature that borrows your creatures' activated abilities wants untappers (Marvin)", () => {
  const marvin = CS.cardTraits(sc25("Marvin, Murderous Mimic", "Legendary Artifact Creature — Toy", "Marvin has all activated abilities of creatures you control that don't have the same name as this creature.", 2, { power: 2, toughness: 2 }));
  assert.ok(marvin.wants.untapc && marvin.wants.tap, JSON.stringify(marvin.wants));
});

test("cycle 26: half a life loop isn't a finisher without the other half", () => {
  const cmd = sc25("Loop Boss", "Legendary Creature — Vampire", "Flying", 3, { power: 3, toughness: 3 });
  const half = sc25("Loss Half", "Creature — Vampire Knight", "Flying, deathtouch\nWhenever an opponent loses life, you gain that much life.", 4, { power: 3, toughness: 3 });
  const other = sc25("Gain Half", "Enchantment", "Whenever you gain life, target opponent loses that much life.", 6);
  const base = [cmd].concat(c25filler(30, "Creature — Vampire", "Lifelink"));
  const ids = (extra) => {
    const deck = base.concat(extra);
    const prof = CS.deckProfile(deck, cmd.name);
    return CS.deckSynergy(prof, deck).game.wins.map((w) => w.name);
  };
  assert.ok(!ids([half]).includes("Loss Half"), "alone it only gains life");
  const both = ids([half, other]);
  assert.ok(both.includes("Loss Half") && both.includes("Gain Half"), both.join(", "));
});

test("cycle 26: other cuts are offered only with a reason that's true of the card", () => {
  const cands = [
    { name: "Protect Spell", id: "a", cut: 0.6, tie: 30, roles: ["protection"], reasons: [], planJob: null },
    { name: "Big Finisher", id: "b", cut: 0.5, tie: 40, roles: [], reasons: [], planJob: "win" },
    { name: "Plain Low", id: "c", cut: 0.55, tie: 30, roles: [], reasons: [], planJob: null },
    { name: "Plain High", id: "d", cut: 0.5, tie: 80, roles: [], reasons: [], planJob: null },
    { name: "Extra Draw", id: "e", cut: 0.4, tie: 50, roles: ["draw"], reasons: ["Surplus card draw \u00b7 13 vs ~10 typical"], planJob: null },
  ];
  const alts = CS.cutAlternates([], cands, zurgoProfile, null, {}, [], 10, { avgTie: 60 });
  const names = alts.map((a) => a.name);
  assert.deepEqual(names.sort(), ["Extra Draw", "Plain Low"], names.join(", "));
  assert.ok(alts.every((a) => !/weaker ties/.test(a.why)));
});

test("cycle 26: a card with no role isn't called weak; its cut reason says what strength means for it", () => {
  const ideas = CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, {}).concat(CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {}));
  const plain = ideas.filter((x) => !x.roles.length && !x.land);
  assert.ok(plain.length, "some plain cut ideas");
  assert.ok(plain.every((x) => !/^Tie-in \d+ and strength/.test(x.reasons[0])), plain.map((x) => x.name + ": " + x.reasons[0]).join("; "));
});

test("cycle 26: the land count weighs the curve and cheap ramp and draw (Karsten)", () => {
  const mk = (n, cmc, text) => Array.from({ length: n }, (_, i) => fc("C26 " + cmc + " " + text.slice(0, 6) + i, "Creature \u2014 Elf", text, cmc));
  const cmd = fc("C26 Cmdr", "Legendary Creature \u2014 Elf", "Trample", 3);
  const elves = [cmd].concat(mk(20, 1, "{T}: Add {G}."), mk(20, 4, "Trample"));
  const fatties = [cmd].concat(mk(40, 4, "Trample"));
  const lines = (cards) => cards.map((c) => ({ qty: 1, name: c.name })).concat([{ qty: 35, name: "Forest" }]);
  const t = (cards) => CS.landCount(CS.deckProfile(cards, cmd.name), lines(cards), {}, cards);
  const a = t(elves), b = t(fatties);
  assert.equal(a.cheap, 20);
  assert.ok(a.target < b.target - 5, JSON.stringify([a, b]));
  assert.ok(a.target >= 31 && b.target <= 42);
});

// ---------------------------------------------------- start over (cycle 30)

test("cycle 30: Start over clears this deck and versions that would carry into it, not other decks", () => {
  const mem = memoryStorage();
  mem.setItem("tb:settings", '{"theme":"dark"}');
  mem.setItem("cs:settings", '{"v":1,"hideGameChangers":true,"maxPrice":null,"types":[]}');
  const store = CS.makeStore(mem);
  const slug = "zurgo-stormrender";
  const keys = CS.deckKeys(parsed.cards);
  const id = CS.deckId("Zurgo Stormrender", parsed.cards);
  let st = CS.newDeckState("Zurgo Stormrender", 1, keys);
  st = CS.decide(st, "a", "add", 2);
  st = CS.decide(st, "b", "add", 3);
  st = CS.decide(st, "c", "maybe", 4);
  st = CS.decide(st, "d", "skip", 5);
  st = CS.cutOne(st, "Spirit Mantle", 1, 6);
  CS.saveDeckState(store, id, st);
  store.set(CS.oldDeckKey(id), { v: 1, commander: "Zurgo Stormrender", decisions: { z: "add" }, history: ["z"] });
  // an earlier version of the same list (one card different): would carry over
  const edited = CS.parseExport(editedExport(["Dawn Charm"], ["Teysa Karlov"]));
  const oldId = CS.deckId("Zurgo Stormrender", edited.cards);
  let olds = CS.newDeckState("Zurgo Stormrender", 1, CS.deckKeys(edited.cards));
  olds = CS.decide(olds, "q", "add", 2);
  CS.saveDeckState(store, oldId, olds);
  // another Zurgo deck: shares few cards, stays
  const otherKeys = ["zurgo stormrender", "sol ring", "a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"];
  let other = CS.newDeckState("Zurgo Stormrender", 1, otherKeys);
  other = CS.decide(other, "w", "add", 2);
  store.set("deck2:zurgo-stormrender-00000000", other);
  // another commander whose slug starts the same: stays
  store.set("deck2:zurgo-stormrender-ii-11111111", st);
  const plan = CS.startOverPlan(store, slug, id, keys, st);
  assert.deepEqual(plan.counts, { add: 2, maybe: 1, skip: 1, cuts: 1 });
  assert.deepEqual(plan.keys.slice().sort(), [CS.oldDeckKey(id), CS.deckKey(id), CS.deckKey(oldId)].sort());
  const before = JSON.stringify(mem.keys().sort());
  const backup = CS.startOver(store, plan, id, 9);
  assert.equal(store.get(CS.deckKey(id), null), null);
  assert.equal(store.get(CS.oldDeckKey(id), null), null);
  assert.equal(store.get(CS.deckKey(oldId), null), null);
  assert.ok(store.get("deck2:zurgo-stormrender-00000000", null), "the other Zurgo deck stays");
  assert.ok(store.get("deck2:zurgo-stormrender-ii-11111111", null), "another commander stays");
  assert.ok(store.get("settings", null), "settings stay");
  assert.equal(mem.getItem("tb:settings"), '{"theme":"dark"}', "other apps' keys untouched");
  assert.equal(CS.findCarrySource(CS.savedDecksFor(store, slug), slug, keys), null, "nothing carries back in on the next paste");
  // the undo copy survives a JSON round trip (tab storage) and puts everything back
  const copy = JSON.parse(JSON.stringify(backup));
  assert.ok(CS.checkStartOverBackup(copy, id));
  assert.equal(CS.checkStartOverBackup(copy, oldId), null, "only for its own deck");
  assert.equal(CS.undoStartOver(store, copy), true);
  assert.deepEqual(CS.readDeckState(store, id).decisions, st.decisions);
  assert.ok(store.get(CS.oldDeckKey(id), null));
  assert.deepEqual(CS.readDeckState(store, oldId).decisions, { q: "add" });
  assert.equal(JSON.stringify(mem.keys().sort()), before);
  // review Should 1: a second Start over before Undo keeps the first copy's values,
  // so one Undo goes all the way back
  const first = CS.startOver(store, CS.startOverPlan(store, slug, id, keys, st), id, 10);
  let fresh = CS.decide(CS.newDeckState("Zurgo Stormrender", 11, keys), "n", "add", 12);
  CS.saveDeckState(store, id, fresh);
  const second = CS.startOver(store, CS.startOverPlan(store, slug, id, keys, fresh), id, 13, JSON.parse(JSON.stringify(first)));
  assert.equal(second.at, 10);
  assert.deepEqual(second.saves[CS.deckKey(id)].decisions, st.decisions, "the first copy's value wins");
  assert.ok(second.saves[CS.deckKey(oldId)], "the earlier version is still in the copy");
  assert.equal(CS.startOver(store, { deckId: id, keys: [], counts: {} }, id, 14, { v: 1, deckId: oldId, saves: {} }).at, 14, "another deck's copy is ignored");
  assert.equal(CS.undoStartOver(store, second), true);
  assert.deepEqual(CS.readDeckState(store, id).decisions, st.decisions);
});

test("Dec 1 2026: the Start over undo lasts 30 minutes from the latest Start over, then a new one begins fresh", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  const keys = CS.deckKeys(parsed.cards);
  const id = CS.deckId("Zurgo Stormrender", parsed.cards);
  const W = CS.START_OVER_UNDO_MS;
  assert.equal(W, 30 * 60 * 1000);
  let st = CS.decide(CS.newDeckState("Zurgo Stormrender", 1, keys), "a", "add", 2);
  CS.saveDeckState(store, id, st);
  const t0 = 1764590000000;
  const first = CS.startOver(store, CS.startOverPlan(store, "zurgo-stormrender", id, keys, st), id, t0);
  assert.equal(first.last, t0);
  assert.equal(CS.startOverUndoLeft(first, t0), W, "the full window right after");
  assert.equal(CS.startOverUndoLeft(first, t0 + W - 1000), 1000);
  assert.equal(CS.startOverUndoLeft(first, t0 + W), 0, "gone at 30 minutes");
  assert.equal(CS.startOverUndoLeft(first, t0 - 5 * W), W, "a clock set back can't stretch it");
  // a second Start over inside the window keeps the first copy's saves (one Undo goes all the way back)
  // but restarts the window from the second one
  const fresh = CS.decide(CS.newDeckState("Zurgo Stormrender", t0 + 1, keys), "n", "add", t0 + 2);
  CS.saveDeckState(store, id, fresh);
  const second = CS.startOver(store, CS.startOverPlan(store, "zurgo-stormrender", id, keys, fresh), id, t0 + W - 60000, JSON.parse(JSON.stringify(first)));
  assert.equal(second.at, t0);
  assert.equal(second.last, t0 + W - 60000);
  assert.ok(CS.startOverUndoLeft(second, t0 + W + 60000) > 0, "counts from the latest Start over");
  assert.deepEqual(second.saves[CS.deckKey(id)].decisions, st.decisions);
  // copies saved before this change have no `last`: their `at` counts
  assert.equal(CS.startOverUndoLeft({ v: 1, deckId: id, at: t0, saves: {} }, t0 + 1000), W - 1000);
  for (const bad of [null, undefined, 7, "x", {}, { at: "soon" }, { last: NaN }])
    assert.equal(CS.startOverUndoLeft(bad, t0), 0, JSON.stringify(bad));
  // the page drops a copy past its window, so the next Start over passes no `older` and begins fresh
  CS.saveDeckState(store, id, fresh);
  const later = CS.startOver(store, CS.startOverPlan(store, "zurgo-stormrender", id, keys, fresh), id, t0 + 3 * W, null);
  assert.equal(later.at, t0 + 3 * W);
  assert.deepEqual(later.saves[CS.deckKey(id)].decisions, fresh.decisions, "only the swipes since");
});

test("cycle 30: Start over with nothing saved, odd undo copies, and storage that throws", () => {
  const store = CS.makeStore(memoryStorage());
  const keys = CS.deckKeys(parsed.cards);
  const id = CS.deckId("Zurgo Stormrender", parsed.cards);
  const plan = CS.startOverPlan(store, "zurgo-stormrender", id, keys, CS.newDeckState("Zurgo Stormrender", 1, keys));
  assert.deepEqual(plan, { deckId: id, keys: [], counts: { add: 0, maybe: 0, skip: 0, cuts: 0 } });
  for (const bad of [null, 5, { v: 2, deckId: id, saves: {} }, { v: 1, deckId: id, saves: [] }, { v: 1, deckId: id, saves: { "settings": {} } }])
    assert.equal(CS.checkStartOverBackup(bad, id), null, JSON.stringify(bad));
  assert.equal(CS.undoStartOver(store, { v: 1, deckId: id, saves: { settings: { v: 9 } } }), false, "never writes outside deck saves");
  assert.equal(store.get("settings", null), null);
  const throwing = CS.makeStore({
    getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); },
    removeItem() { throw new Error("no"); }, key() { throw new Error("no"); }, length: 0,
  });
  const p2 = CS.startOverPlan(throwing, "zurgo-stormrender", id, keys, null);
  assert.deepEqual(p2.keys, []);
  assert.deepEqual(CS.startOver(throwing, p2, id, 1).saves, {});
  // a remove that fails is reported (review Note)
  const mem3 = memoryStorage();
  const sticky = CS.makeStore({ ...mem3, getItem: mem3.getItem, setItem: mem3.setItem, key: (i) => mem3.keys()[i], get length() { return mem3.keys().length; }, removeItem() { throw new Error("no"); } });
  sticky.set(CS.deckKey(id), CS.decide(CS.newDeckState("Zurgo Stormrender", 1, keys), "a", "add", 2));
  const p3 = CS.startOverPlan(sticky, "zurgo-stormrender", id, keys, null);
  assert.deepEqual(CS.startOver(sticky, p3, id, 1).failed, [CS.deckKey(id)]);
  assert.equal(CS.undoStartOver(throwing, { v: 1, deckId: id, saves: { ["deck2:" + id]: {} } }), false);
});

test("cycle 31: making attacks free (Reconnaissance, vigilance for the team) rewards an attacking deck", () => {
  const recon = CS.cardTraits({ id: "r", name: "Reconnaissance", types: "Enchantment", text: "{0}: Remove target attacking creature you control from combat and untap it. (If you activate during end of combat, the creature will untap after it deals combat damage.)" });
  assert.ok(recon.gives.attacks, "Reconnaissance helps attacking");
  const gust = CS.cardTraits({ id: "g", name: "Gustcloak Savior", types: "Creature \u2014 Bird Soldier", text: "Flying\nWhenever a creature you control becomes blocked, you may untap that creature and remove it from combat." });
  assert.ok(gust.gives.attacks, "untap that creature and remove it from combat");
  const brave = CS.cardTraits({ id: "b", name: "Brave the Sands", types: "Enchantment", text: "Creatures you control have vigilance.\nEach creature you control can block an additional creature each combat." });
  assert.ok(brave.gives.attacks, "vigilance for the team");
  const maze = CS.cardTraits({ id: "m", name: "Maze of Ith", types: "Land", text: "{T}: Untap target attacking creature. Prevent all combat damage that would be dealt to and dealt by that creature this turn." });
  assert.ok(!maze.gives.attacks && maze.gives.deter, "Maze of Ith stays defense");
  const own = CS.cardTraits({ id: "o", name: "Lone Guard", types: "Creature \u2014 Human", text: "Vigilance" });
  assert.ok(!own.gives.attacks, "a creature with vigilance itself isn't team attack help");
});

test("cycle 31: a word for card strength, shown beside a low fit", () => {
  assert.equal(CS.strengthWord(75), "strong in most decks");
  assert.equal(CS.strengthWord(CS.STRONG_CARD), "strong in most decks");
  assert.equal(CS.strengthWord(59), null);
  assert.equal(CS.strengthWord(undefined), null);
});

test("cycle 32: finishers owners file that the app missed (Archidekt tag test)", () => {
  const sl = (name, type, text, extra) => Object.assign(CS.slimCard({ id: "c32-" + name, name: name, type_line: type, oracle_text: text, cmc: 4, color_identity: [] }), extra || {});
  const kinds = (s) => CS.gameKinds(CS.cardTraits(s), s).win;
  const torment = sl("Torment of Hailfire", "Sorcery", "Repeat the following process X times. Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card.");
  assert.deepEqual(kinds(torment), ["turns spare mana into damage"]);
  const crackle = sl("Crackle with Power", "Sorcery", "Crackle with Power deals five times X damage to each of up to X targets.");
  assert.deepEqual(kinds(crackle), ["turns spare mana into damage"]);
  const shock = sl("Small Shock", "Instant", "Small Shock deals 2 damage to any target.");
  assert.deepEqual(kinds(shock), [], "a fixed burn spell isn't a finisher");
  const route = (kind) => ({ kind: kind, also: [] });
  const win = (s, kind) => CS.routeWin(CS.cardTraits(s), s, route(kind));
  const assault = sl("Aggravated Assault", "Enchantment", "{3}{R}{R}: Untap all creatures you control. After this main phase, there is an additional combat phase followed by an additional main phase. Activate only as a sorcery.");
  assert.equal(win(assault, "aggro"), "gives an extra combat");
  assert.equal(win(assault, "go-wide"), "gives an extra combat");
  assert.equal(win(assault, "spells"), null, "an extra combat closes games only in a deck built to attack");
  const hammer = sl("Colossus Hammer", "Artifact \u2014 Equipment", "Equipped creature gets +10/+10 and loses flying.\nEquip {8}");
  assert.equal(win(hammer, "voltron"), "makes your commander lethal");
  assert.equal(win(hammer, "go-wide"), null);
  const boots = sl("Plain Boots", "Artifact \u2014 Equipment", "Equipped creature gets +1/+1 and has haste.\nEquip {1}");
  assert.equal(win(boots, "voltron"), null, "small gear isn't the finisher");
  const awaken = sl("Cyberdrive Awakener", "Artifact Creature \u2014 Construct", "Flying\nOther artifact creatures you control have flying.\nWhen this creature enters, until end of turn, each noncreature artifact you control becomes an artifact creature with base power and toughness 4/4.", { power: 4, toughness: 4 });
  assert.equal(win(awaken, "artifacts"), "turns your artifacts into an army");
});

test("cycle 33: the Your deck panel in plain words (summary, roles, combos)", () => {
  assert.match(CS.deckScoreLine(62), /^Deck score 62\/100 \u00b7 tie-in and strength \u00b7 above /);
  assert.deepEqual(CS.roleAdvice(1, 3), { word: "fewer than most", advice: "consider 1-2 more" });
  assert.deepEqual(CS.roleAdvice(4, 10), { word: "fewer than most", advice: "consider 2-3 more" });
  assert.deepEqual(CS.roleAdvice(14, 10), { word: "more than most", advice: "fine, unless you need room" });
  assert.deepEqual(CS.roleAdvice(10, 10), { word: "about right", advice: "" });
  // cycle 85: short is under the usual count, as on the strip's meters and in Best's gap cards
  assert.equal(CS.roleWord(6, 7), "light");
  assert.deepEqual(CS.roleAdvice(6, 7), { word: "fewer than most", advice: "consider 1 more" });
  assert.deepEqual(CS.roleAdvice(5, 7), { word: "fewer than most", advice: "consider 1-2 more" });
  assert.equal(CS.roleWord(7, 7), "about right");
  assert.equal(CS.roleWord(9, 7), "about right");
  // cycle 37 (explanations ran long): short lines, each with its reason (if any) behind a tap
  const sum = CS.deckSummary(62, { ramp: 10, draw: 14, removal: 8, wipes: 1, tutors: 2, protection: 3 }, "Plan: going wide", { inDeck: 0, oneAway: 45 }, 1);
  assert.equal(sum.length, 4);
  assert.equal(sum[0].text, "Deck score 62/100 \u00b7 above most popular decks");
  assert.equal(sum[0].why, "Tie-in and card strength \u00b7 well-liked decks: 45-52");
  assert.deepEqual(sum[1], { text: "Plan: going wide", why: null });
  assert.deepEqual(sum[2], { text: "Short on: board wipes 1 \u00b7 Plenty of: card draw 14", why: "Most decks: ~10 card draw, ~3 board wipes" });
  assert.equal(sum[3].text, "Combos: 0 in the deck, 45 cards would finish one \u00b7 1 cut idea");
  assert.equal(CS.deckSummary(48, {}, "", null, 0)[0].text, "Deck score 48/100 \u00b7 about the same as most popular decks");
  assert.equal(CS.deckSummary(40, {}, "", null, 0)[0].text, "Deck score 40/100 \u00b7 below most popular decks");
  const fine = CS.deckSummary(48, { ramp: 10, draw: 10, removal: 8, wipes: 3, tutors: 2, protection: 3 }, "", null, 0);
  assert.equal(fine[1].text, "Roles: all typical");
  assert.match(fine[1].why, /^Ramp, card draw/);
  for (const line of sum) assert.ok(line.text.split(/\s+/).length <= 14, "short: " + line.text);
  assert.equal(CS.comboWords(["Infinite creature ETB", "Infinite creature LTB"]), "Infinite creatures entering, creatures leaving");
  assert.equal(CS.comboWords(["Infinite artifact ETB", "Lock"]), "Infinite artifacts entering, a lock (opponents can't do much)");
  assert.equal(CS.comboWords(["a", "b", "c", "d", "e"]), "A, b, c, and 2 more");
  assert.equal(CS.comboNeedWords("Persist Creature"), "a creature with persist (it comes back when it dies)");
  assert.equal(CS.comboNeedWords("Haste Enabler"), "a card that gives haste");
  assert.equal(CS.comboNeedWords("Zombie Creature"), "a zombie Creature");
  assert.equal(CS.comboBracketWords(1), "fine at casual tables (bracket 1)");
  assert.equal(CS.comboBracketWords(3), "for Clash tables and up (bracket 3)"); // cycle 92: the Dec 14 2026 names
  assert.equal(CS.comboBracketWords(4), "High-Power tables and up (bracket 4)");
  assert.equal(CS.comboBracketWords(5), "Unlimited tables only (bracket 5)");
});

test("cycle 33: a land that tutors counts as a tutor in the game plan, as in Roles", () => {
  const sl = (name, type, text) => CS.slimCard({ id: "c33-" + name, name: name, type_line: type, oracle_text: text, cmc: 0, color_identity: [] });
  const saga = sl("Test Saga Land", "Land", "{T}: Add {C}.\n{2}, {T}: Search your library for an artifact card with mana value 0 or 1, put it onto the battlefield, then shuffle.");
  // (Urza's Saga's tutor role comes from its Scryfall Tagger tag, which the tests don't load, so it's set here)
  const base = CS.deckProfile(deckSlims, "Zurgo Stormrender");
  const land = Object.assign(CS.cardTraits(saga), { id: saga.id, name: saga.name, roles: { tutors: true } });
  const prof = Object.assign({}, base, { cards: base.cards.concat([land]), roleCount: Object.assign({}, base.roleCount, { tutors: (base.roleCount.tutors || 0) + 1 }) });
  const syn = CS.deckSynergy(prof, deckSlims.concat([saga]));
  assert.equal(syn.game.tutors.length, prof.roleCount.tutors, "the game plan and Roles count the same tutors");
  assert.ok(syn.game.tutors.includes("Test Saga Land"));
});

test("cycle 34: a saved plan answer is checked before use", () => {
  assert.equal(CS.cleanPlanAnswer(null), null);
  assert.equal(CS.cleanPlanAnswer({ v: 2, runs: ["go-wide"] }), null);
  assert.equal(CS.cleanPlanAnswer(["go-wide"]), null);
  assert.deepEqual(CS.cleanPlanAnswer({ v: 1, runs: ["go-wide", "nonsense", "go-wide", "spells", "lands"], wins: "voltron", updated: 5 }),
    { v: 1, runs: ["go-wide", "spells"], wins: "voltron", skipped: false, updated: 5 });
  assert.deepEqual(CS.cleanPlanAnswer({ v: 1, runs: "go-wide", wins: "go-wide" }), { v: 1, runs: [], wins: null, skipped: false, updated: 0 });
  assert.deepEqual(CS.cleanPlanAnswer({ v: 1, skipped: true, runs: ["spells"], wins: "drain" }), { v: 1, runs: [], wins: null, skipped: true, updated: 0 });
  assert.equal(CS.planKey("Zurgo Stormrender"), "plan:" + CS.commanderSlug("Zurgo Stormrender"));
  assert.ok(CS.samePlan({ runs: ["a", "b"], wins: null }, { runs: ["b", "a"] }));
  assert.ok(!CS.samePlan({ runs: ["a"], wins: "drain" }, { runs: ["a"], wins: null }));
  assert.equal(CS.listWords(["a", "b", "c"]), "a, b and c");
  // every route the app can read is a choice in one of the two questions
  Object.keys(CS.ROUTE_WORDS).forEach((k) => assert.ok(CS.PLAN_RUNS.indexOf(k) + CS.PLAN_WINS.indexOf(k) > -2, k));
  Object.keys(CS.ROUTE_WORDS).forEach((k) => assert.ok(CS.PLAN_WORDS[k], k));
});

test("cycle 34: saying yes to the app's read changes nothing; a different answer steers recs and cuts", () => {
  const base = CS.deckProfile(deckSlims, "Zurgo Stormrender");
  const read = CS.planRead(base.route);
  assert.deepEqual(read, { runs: ["aristocrats", "go-wide"], wins: "aggro" });
  const yes = CS.deckProfile(deckSlims, "Zurgo Stormrender", CS.cleanPlanAnswer(Object.assign({ v: 1 }, read)));
  assert.equal(yes.route.answered, true);
  assert.equal(yes.route.steer, undefined);
  const synB = CS.deckSynergy(base, deckSlims), synY = CS.deckSynergy(yes, deckSlims);
  assert.deepEqual(synY.fits, synB.fits);
  assert.deepEqual(CS.cutSuggestions(yes, synY, deckSlims, {}).map((x) => x.name), CS.cutSuggestions(base, synB, deckSlims, {}).map((x) => x.name));
  assert.match(CS.gamePlanLines(synY.game, 0)[0], /^Your plan: aristocrats/);
  // a skipped check and an empty answer are no answer
  assert.equal(CS.deckProfile(deckSlims, "Zurgo Stormrender", CS.cleanPlanAnswer({ v: 1, skipped: true })).route.answered, undefined);
  assert.equal(CS.deckProfile(deckSlims, "Zurgo Stormrender", CS.cleanPlanAnswer({ v: 1, runs: [], wins: null })).route.answered, undefined);

  // "it goes wide and wins by commander damage": Voltron added, aristocrats and attacking turned down
  const volt = CS.deckProfile(deckSlims, "Zurgo Stormrender", CS.cleanPlanAnswer({ v: 1, runs: ["go-wide"], wins: "voltron" }));
  assert.equal(volt.route.kind, "voltron");
  assert.deepEqual(volt.route.also, ["go-wide"]);
  assert.deepEqual(volt.route.steer.added, ["voltron"]);
  assert.deepEqual(volt.route.steer.dropped.sort(), ["aggro", "aristocrats"]);
  assert.equal(volt.commander.wants.gear, true, "the commander wants gear once Voltron is the plan");
  const synV = CS.deckSynergy(volt, deckSlims);
  const lines = CS.gamePlanLines(synV.game, 0);
  assert.match(lines[0], /^Your plan: Voltron .* \u00b7 my read: sacrificing creatures, going wide and attacking with the team$/);
  assert.match(lines[lines.length - 1], /Zurgo Stormrender \(commander damage, suited up by \d+ Equipment/);
  const sl = (name) => deckSlims.find((s) => s.name === name);
  const tr = (name) => volt.cards.find((c) => c.name === name);
  assert.deepEqual(CS.planMatch(tr("Mace of the Valiant"), sl("Mace of the Valiant"), volt), { match: 1, kind: "voltron" });
  assert.deepEqual(CS.planMatch(tr("Blood Artist"), sl("Blood Artist"), volt), { match: -1, kind: "aristocrats" });
  assert.equal(CS.planMatch(tr("Blood Artist"), sl("Blood Artist"), base), null, "no answer: no plan match");
  // a card that feeds the commander's own ability is never off the plan (Zurgo wants creatures dying)
  assert.deepEqual(CS.planMatch(tr("Phyrexian Altar"), sl("Phyrexian Altar"), volt), { match: 0 });
  // gear that doesn't suit up the commander isn't a Voltron piece
  assert.notEqual((CS.planMatch(tr("Lightning Greaves"), sl("Lightning Greaves"), volt) || {}).match, 1);
  // a card with a role is never off the plan (it does its job whatever the theme)
  const sw = tr("Swords to Plowshares");
  assert.notEqual((CS.planMatch(sw, sl("Swords to Plowshares"), volt) || {}).match, -1);
  // cuts: a card only for the plan you turned down gets the reason and a higher cut score, but one that
  // ties in strongly (Blood Artist, tie-in 80) still isn't a cut idea
  const altar = CS.cutCandidates(volt, synV, deckSlims, {}).find((x) => x.name === "Blood Artist");
  const altar0 = CS.cutCandidates(base, synB, deckSlims, {}).find((x) => x.name === "Blood Artist");
  assert.equal(altar.offPlan, true);
  assert.equal(altar0.offPlan, false);
  assert.ok(altar.reasons.includes("Mostly sacrificing creatures \u00b7 not your plan"));
  assert.ok(altar.cut > altar0.cut);
  assert.ok(!CS.cutSuggestions(volt, synV, deckSlims, {}).some((x) => x.name === "Blood Artist"));
  // a pick: the fit reason and the rec score
  const blade = CS.slimCard({ id: "c34-blade", name: "Test Blade", type_line: "Artifact \u2014 Equipment", oracle_text: "Equipped creature gets +3/+0 and has double strike.\nEquip {2}", cmc: 2, color_identity: [] });
  const f = CS.fitScore(blade, volt);
  assert.equal(f.plan, 1);
  assert.equal(f.reasons[0], "Your plan: commander damage (Voltron)");
  assert.equal(CS.fitScore(blade, base).plan, 0);
  const rec = { onEdhrec: true, inclusion: 0.3, synergy: 0.1 };
  assert.ok(Math.abs(CS.recScore(50, rec, blade, 50, 1) - CS.recScore(50, rec, blade, 50) - CS.PLAN_REC_WEIGHT) < 1e-9);
  assert.ok(Math.abs(CS.recScore(50, null, blade, 50, -1) - CS.recScore(50, null, blade, 50) + CS.PLAN_REC_WEIGHT) < 1e-9);
});

test("cycle 34: an answer for a deck with no read, and a creature type answer", () => {
  const base = CS.deckProfile(deckSlims, "Zurgo Stormrender");
  const kin = CS.deckProfile(deckSlims, "Zurgo Stormrender", CS.cleanPlanAnswer({ v: 1, runs: ["kindred", "go-wide"], wins: "aggro" }));
  assert.equal(kin.route.topType, base.route.topType);
  assert.deepEqual(kin.route.steer.added, ["kindred"]);
  const human = kin.cards.find((c) => !c.commander && !c.land && c.subtypes[kin.route.topType]);
  assert.equal(CS.planMatch(human, deckSlims.find((s) => s.id === human.id), kin).match, 1);
});

test("cycle 34 review: steer only by what the player changed from the read they saw", () => {
  const base = CS.deckProfile(deckSlims, "Zurgo Stormrender");
  // "not sure" keeps the read's win plan (Must 2)
  const ns = CS.deckProfile(deckSlims, "Zurgo Stormrender", CS.cleanPlanAnswer({ v: 1, runs: ["go-wide", "aristocrats"], wins: null }));
  assert.equal(ns.route.steer, undefined);
  assert.deepEqual([ns.route.kind].concat(ns.route.also).sort(), [base.route.kind].concat(base.route.also).sort());
  // a "Looks right" saved for another version of the deck adds nothing this version doesn't read (Must 1)
  const agreed = CS.cleanPlanAnswer({ v: 1, runs: ["aristocrats", "lands"], wins: "drain", read: { runs: ["aristocrats", "lands"], wins: "drain" } });
  assert.deepEqual(agreed.read, { runs: ["aristocrats", "lands"], wins: "drain" });
  const p = CS.deckProfile(deckSlims, "Zurgo Stormrender", agreed);
  assert.equal(p.route.steer, undefined);
  assert.equal(p.route.kind, base.route.kind);
  // a change from that read still counts: turning down attacking, adding Voltron
  const ch = CS.deckProfile(deckSlims, "Zurgo Stormrender", CS.cleanPlanAnswer({ v: 1, runs: ["go-wide", "aristocrats"], wins: "voltron", read: { runs: ["go-wide", "aristocrats"], wins: "aggro" } }));
  assert.deepEqual(ch.route.steer.added, ["voltron"]);
  assert.deepEqual(ch.route.steer.dropped, ["aggro"]);
  // junk in the saved read is dropped
  assert.deepEqual(CS.cleanPlanAnswer({ v: 1, runs: ["spells"], wins: null, read: { runs: ["x", "spells"], wins: 5 } }).read, { runs: ["spells"], wins: null });
  assert.equal(CS.cleanPlanAnswer({ v: 1, runs: ["spells"], read: [1] }).read, undefined);
});

test("cycle 35: the cut deal puts cut ideas first, then the weakest others, and stays put as cards are cut", () => {
  const ideas = CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {});
  const pool = CS.cutCandidates(zurgoProfile, zurgoSyn, zurgoSlims, {});
  const deal = CS.cutDeal(ideas, pool, {});
  assert.ok(deal.length > ideas.length);
  assert.deepEqual(deal.slice(0, ideas.length).map((d) => d.name), ideas.map((x) => x.name));
  const extras = deal.filter((d) => d.kind === "weak");
  assert.ok(extras.length <= CS.DEAL_EXTRAS);
  extras.forEach((d) => {
    assert.ok(!d.x.land && !d.x.locked && !d.x.staple);
    assert.ok(d.reasons.length >= 1);
    assert.ok(d.stays.length <= 3);
  });
  // cutting a card takes it out without dealing a new weak card in its place (review Should 4)
  const first = extras[0].name;
  const after = CS.cutDeal(CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, { cuts: { [first]: 1 } }), pool, { cuts: { [first]: 1 } });
  const extrasAfter = after.filter((d) => d.kind === "weak").map((d) => d.name);
  assert.ok(extrasAfter.indexOf(first) === -1);
  extrasAfter.forEach((n) => assert.ok(extras.some((d) => d.name === n)));
  // kept cards aren't dealt; "not sure" goes to the back in order
  const keep = CS.keepCard(CS.emptyKeep(), deal[0].name, true, 5);
  const kept = CS.cutDeal(ideas, pool, { kept: keep.kept });
  assert.ok(!kept.some((d) => d.name === deal[0].name));
  const later = CS.cutDeal(ideas, pool, { later: [CS.nameKey(deal[1].name), CS.nameKey(deal[0].name)] });
  assert.equal(later.length, deal.length);
  assert.deepEqual(later.slice(-2).map((d) => d.name), [deal[1].name, deal[0].name]);
});

test("cycle 43: while the deck is over 100, the cut deal goes on through the whole deck", () => {
  const ideas = CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {});
  const pool = CS.cutCandidates(zurgoProfile, zurgoSyn, zurgoSlims, {});
  const short = CS.cutDeal(ideas, pool, {});
  const long = CS.cutDeal(ideas, pool, { over: 4 });
  const names = long.map((d) => d.name);
  assert.equal(new Set(names).size, names.length, "each card once");
  assert.deepEqual(names.slice(0, short.length), short.map((d) => d.name), "the same deal first");
  assert.equal(long.length, new Set(pool.map((x) => CS.nameKey(x.name)).concat(ideas.map((x) => CS.nameKey(x.name)))).size, "then every other card");
  assert.ok(long.some((d) => d.x.land) && long.some((d) => d.x.locked || d.x.staple), "lands and role cards too, last");
  const tail = long.slice(short.length);
  const firstRole = tail.findIndex((d) => d.x.land || d.x.locked || d.x.staple);
  assert.ok(firstRole > 0 && tail.slice(firstRole).every((d) => d.x.land || d.x.locked || d.x.staple), "every weak card before role cards and lands");
  const plain = tail.filter((d) => !(d.x.reasons && d.x.reasons.length));
  assert.ok(plain.length && plain.every((d) => /^Over 100 \u00b7 next weakest \u00b7 (weak fit here|weaker card)$/.test(d.reasons[0])), "says why it's dealt");
  const rest = long.filter((d) => d.x.land || d.x.locked || d.x.staple).map((d) => d.x.cut);
  rest.slice(0, -1).forEach((c, i) => assert.ok(c >= rest[i + 1], "the rest of the deck comes weakest first"));
  const keep = CS.keepCard(CS.emptyKeep(), long[long.length - 1].name, true, 5);
  assert.ok(!CS.cutDeal(ideas, pool, { over: 4, kept: keep.kept }).some((d) => d.name === long[long.length - 1].name), "kept cards stay out");
  assert.equal(CS.cutDeal(ideas, pool, { over: 0 }).length, short.length, "at 100 or under, the usual deal");
});

test("cycle 35: keep saves are checked, capped and never written over when newer", () => {
  assert.equal(CS.keepKey("Zurgo Stormrender"), "keep:zurgo-stormrender");
  assert.equal(CS.cleanKeep(null), null);
  assert.equal(CS.cleanKeep([1]), null);
  assert.equal(CS.cleanKeep({ v: 1, kept: [] }), null);
  const newer = CS.cleanKeep({ v: 2, kept: { x: 1 } });
  assert.equal(newer.newer, true);
  assert.deepEqual(newer.kept, {});
  // writing from a newer save starts from empty instead of keeping its contents
  assert.equal(CS.keepCard(newer, "Sol Ring", false, 1).newer, undefined);
  const k = CS.cleanKeep({
    v: 1,
    updated: 9,
    kept: {
      "sol ring": { name: "Sol Ring", why: "pet", idea: true, at: 3 },
      "wrong key": { name: "Arcane Signet", why: "pet", idea: true, at: 3 },
      "skullclamp": { name: "Skullclamp", why: "nonsense", at: "x" },
    },
  });
  assert.deepEqual(Object.keys(k.kept).sort(), ["skullclamp", "sol ring"]);
  assert.equal(k.kept["skullclamp"].why, null);
  assert.equal(k.kept["skullclamp"].at, 0);
  assert.equal(k.updated, 9);
  let big = CS.emptyKeep();
  for (let i = 0; i < CS.KEEP_MAX + 5; i++) big = CS.keepCard(big, "Card " + i, false, i + 1);
  assert.equal(Object.keys(big.kept).length, CS.KEEP_MAX);
  assert.ok(!big.kept[CS.nameKey("Card 0")]);
  assert.ok(big.kept[CS.nameKey("Card " + (CS.KEEP_MAX + 4))]);
  // review N4: an oversize save keeps its newest cards when read
  const raw = { v: 1, kept: {} };
  for (let i = 0; i < CS.KEEP_MAX + 3; i++) raw.kept[CS.nameKey("Card " + i)] = { name: "Card " + i, at: i + 1 };
  const trimmed = CS.cleanKeep(raw);
  assert.equal(Object.keys(trimmed.kept).length, CS.KEEP_MAX);
  assert.ok(!trimmed.kept[CS.nameKey("Card 2")] && trimmed.kept[CS.nameKey("Card 3")]);
  const why = CS.keepWhy(CS.keepCard(CS.emptyKeep(), "Sol Ring", true, 1), "Sol Ring", "combo", 2);
  assert.equal(why.kept["sol ring"].why, "combo");
  assert.equal(CS.unkeepCard(why, "Sol Ring", 3).kept["sol ring"], undefined);
});

test("cycle 35: keep notes list the cut ideas kept, with their reasons", () => {
  let k = CS.keepCard(CS.emptyKeep(), "Blood Artist", true, 1);
  k = CS.keepWhy(k, "Blood Artist", "table", 2);
  k = CS.keepCard(k, "Sol Ring", false, 3); // not a cut idea: not in the notes
  k = CS.keepCard(k, "Deathgreeter", true, 4);
  assert.equal(
    CS.keepNotes(k, "Zurgo Stormrender"),
    "Command Craft keep notes for Zurgo Stormrender (cut ideas I kept):\n- Blood Artist: For my table\n- Deathgreeter: no reason given",
  );
  assert.equal(CS.keepNotes(CS.emptyKeep(), "Zurgo Stormrender"), "");
  assert.deepEqual(CS.whyStay({ planJob: "win", engine: true, roles: ["draw"], tie: 80, strength: 90, inc: 0.5 }), [
    "Finisher",
    "Works with your commander",
    "Role: card draw",
  ]);
});
// ---------------------------------------------------------------- cycle 42
// Benchmark of 10 real decks from the sims-branch pools (Archidekt most viewed, Game Knights), run in the cloud.
// Real cards from four of them: tests/fixtures/scryfall_2026-11-30_decks.json.
const C42 = JSON.parse(read("scryfall_2026-11-30_decks.json"));
function c42deck(key) {
  const d = C42.decks[key];
  const parsed = CS.parseExport(d.export);
  const matched = CS.matchCollection(parsed.cards, d.cards);
  const slims = CS.deckSlimsFrom(matched);
  const profile = CS.deckProfile(slims, d.commander, null);
  const syn = CS.deckSynergy(profile, slims);
  const card = (n) => slims.find((s) => s.name.indexOf(n) === 0);
  const cuts = () =>
    CS.cutCandidates(profile, syn, slims, {
      deckCards: parsed.cards,
      today: "2026-11-30",
    });
  const cutOf = (n) => cuts().find((c) => c.name.indexOf(n) === 0);
  return { d, parsed, matched, slims, profile, syn, card, cuts, cutOf };
}
function withTags(fn) {
  CS.setCardTags(TAGS20);
  try {
    fn();
  } finally {
    CS.setCardTags(null);
  }
}

test("cycle 42: copies of one card count as that many (Marrow-Gnawer's 29 Rat Colony)", () => {
  withTags(() => {
    const m = c42deck("marrow");
    assert.equal(
      m.card("Rat Colony").copies,
      29,
      "the export line's quantity rides on the slim card",
    );
    assert.equal(
      m.card("Pack Rat").copies,
      undefined,
      "a single copy has no count",
    );
    assert.ok(
      m.profile.typeCount.rat >= 30,
      "Rats: " + m.profile.typeCount.rat,
    );
    assert.equal(
      m.profile.route.kind,
      "kindred",
      "a Rat deck, not aristocrats first",
    );
    const ideas = CS.cutSuggestions(m.profile, m.syn, m.slims, {
      deckCards: m.parsed.cards,
      today: "2026-11-30",
    });
    assert.ok(
      !ideas.some((x) => x.name === "Rat Colony"),
      "the deck's 29-copy core isn't a cut idea",
    );
    // a card's own other copies count for it
    assert.ok(CS.fitScore(m.card("Rat Colony"), m.profile).score >= 60);
  });
});

test("cycle 42: same-name payoffs tie in to the copies (Mirror Box, Thrumming Stone, Echoing Return)", () => {
  withTags(() => {
    const m = c42deck("marrow");
    assert.ok(CS.cardTraits(m.card("Rat Colony")).gives.samename);
    [
      "Mirror Box",
      "Thrumming Stone",
      "Locket of Yesterdays",
      "Echoing Return",
      "Secret Salvage",
    ].forEach((n) => {
      assert.ok(
        CS.cardTraits(m.card(n)).wants.samename,
        n + " pays off copies",
      );
    });
    const f = CS.fitScore(m.card("Mirror Box"), m.profile);
    assert.ok(f.score >= 50, "Mirror Box tie-in " + f.score);
    assert.ok(
      f.reasons.some((r) => /copies of one card \u00b7 29 cards/.test(r)),
      f.reasons.join(" | "),
    );
  });
});

test("cycle 42: a card that finds the commander's type, and 'each player chooses a creature type', are the plan", () => {
  withTags(() => {
    const m = c42deck("marrow");
    const rc = m.cutOf("Ratcatcher");
    assert.ok(
      !rc.reasons.some((r) => /\u00b7 off-plan$/.test(r)),
      rc.reasons.join(" | "),
    );
    assert.ok(rc.engine, "Ratcatcher searches for a Rat card");
    const pb = CS.fitScore(m.card("Patriarch's Bidding"), m.profile);
    assert.ok(
      pb.reasons.some((r) => /Cares about Rats/.test(r)),
      pb.reasons.join(" | "),
    );
  });
});

test("cycle 42: a land back face isn't ramp, graveyard exile isn't removal, a card named X isn't a tutor", () => {
  withTags(() => {
    const s = c42deck("sidisi");
    const m = c42deck("marrow");
    const roles = (slim) => CS.cardTraits(slim).roles;
    assert.ok(
      !roles(s.card("Boggart Trawler")).ramp,
      "Boggart Bog is a land drop",
    );
    assert.ok(!roles(s.card("Glasspool Mimic")).ramp);
    assert.ok(
      roles(s.card("Tangled Florahedron")).ramp,
      "its front face is a mana creature",
    );
    assert.ok(
      roles(s.card("Studious First-Year")).ramp,
      "its other face is Rampant Growth",
    );
    assert.ok(
      !roles(m.card("Secret Salvage")).removal,
      "exiles a card from your own graveyard",
    );
    assert.ok(roles(m.card("Infernal Grasp")).removal);
    assert.ok(roles(m.card("Feed the Swarm")).removal);
    assert.ok(!roles(s.card("Tower Winder")).tutors, "it finds Command Tower");
    assert.ok(roles(m.card("Vampiric Tutor")).tutors);
    assert.ok(roles(m.card("Ratcatcher")).tutors);
  });
});

test("cycle 42: creature-spell payoffs tie in to a creature deck (Beast Whisperer in Sidisi)", () => {
  withTags(() => {
    const s = c42deck("sidisi");
    const bw = s.card("Beast Whisperer");
    assert.ok(CS.cardTraits(bw).wants.crspell);
    assert.ok(CS.cardTraits(s.card("Grave Titan")).gives.crspell);
    assert.ok(
      !CS.cardTraits(s.card("Living Death")).gives.crspell,
      "a sorcery isn't a creature spell",
    );
    const f = CS.fitScore(bw, s.profile);
    assert.ok(f.score >= 60, "Beast Whisperer tie-in " + f.score);
  });
});

test("cycle 42: one keyword that matters (Aveline's deathtouch creatures)", () => {
  withTags(() => {
    const a = c42deck("aveline");
    const t = (n) => CS.cardTraits(a.card(n));
    assert.ok(
      t(a.d.commander.split(" ")[0]).wants.kwdeathtouch,
      "Aveline pays off deathtouch creatures",
    );
    assert.ok(t("Hit-Monkey").gives.kwdeathtouch);
    assert.ok(
      t("Hooded Blightfang").wants.kwdeathtouch &&
        t("Hooded Blightfang").gives.kwdeathtouch,
    );
    assert.ok(
      t("Ohran Frostfang").gives.kwdeathtouch,
      "it gives attackers deathtouch",
    );
    assert.ok(!t("Sol Ring").gives.kwdeathtouch);
    assert.ok(CS.fitScore(a.card("Hit-Monkey"), a.profile).score >= 40);
    assert.ok(CS.fitScore(a.card("Hooded Blightfang"), a.profile).score >= 60);
    // removal that names a keyword isn't a payoff
    const plummet = {
      id: "c42-plummet",
      name: "C42 Plummet",
      typeLine: "Instant",
      text: "Destroy target creature with flying.",
      cmc: 2,
    };
    assert.ok(!CS.cardTraits(plummet).wants.kwflying);
    assert.ok(
      CS.SYN_LABELS.kwdeathtouch && CS.SYN_LABELS.kwfirststrike,
      "words for each keyword label",
    );
  });
});

test("cycle 42: Yennett's free casts follow odd mana values, big spells included", () => {
  withTags(() => {
    const y = c42deck("yennett");
    assert.equal(y.profile.hooks.parity, "odd");
    assert.ok(y.profile.hooks.freeSpell);
    const big = (n) =>
      !!y.profile.cards.find((c) => c.name.indexOf(n) === 0).gives.big;
    assert.ok(big("Triplicate Titan"), "a 9");
    assert.ok(big("Skull Storm"), "a 9-mana sorcery Yennett can cast free");
    assert.ok(!big("One with the Multiverse"), "an 8 never gets the free cast");
  });
});

test("cycle 42: in cuts, a finisher isn't spare removal and a land-back spell isn't filler (Yennett)", () => {
  withTags(() => {
    const y = c42deck("yennett");
    const ss = y.cutOf("Skull Storm");
    assert.ok(
      !ss.reasons.some((r) => /^Surplus removal \u00b7 /.test(r)),
      ss.reasons.join(" | "),
    );
    const bt = y.cutOf("Boggart Trawler");
    assert.ok(
      !bt.reasons.some((r) => /^Ties in to little/.test(r)),
      bt.reasons.join(" | "),
    );
    assert.ok(bt.keep >= 0.5, "kept like a spell-or-land card: " + bt.keep);
  });
});

test("cycle 42: copies reach links, type payoffs, role counts, plan scores and the deck score", () => {
  withTags(() => {
    const m = c42deck("marrow");
    // the deck score counts each copy (63 with every card once)
    assert.ok(m.syn.score >= 68, "deck score " + m.syn.score);
    const sn = m.syn.plan.find((x) => x.label === "samename");
    assert.ok(sn && sn.gives === 29 && sn.wants === 5, JSON.stringify(sn));
    // Pack Rat ties in more next to 29 Rat Colony than next to one
    const single = m.slims.map((s) => {
      const c = Object.assign({}, s);
      delete c.copies;
      return c;
    });
    const p1 = CS.deckProfile(single, m.d.commander, null);
    const pack = m.card("Pack Rat");
    assert.ok(
      CS.fitScore(pack, m.profile, pack.id).raw >
        CS.fitScore(pack, p1, pack.id).raw + 2,
    );
  });
  const EM = String.fromCharCode(8212);
  const cmd = {
    id: "c42-cmd",
    name: "C42 Ratlord",
    typeLine: "Legendary Creature " + EM + " Rat",
    text: "Rats you control get +1/+1.",
    cmc: 3,
  };
  const rats = {
    id: "c42-rr",
    name: "C42 Relentless",
    typeLine: "Creature " + EM + " Rat",
    cmc: 3,
    copies: 20,
    text: "C42 Relentless gets +1/+1 for each other creature you control named C42 Relentless.\nA deck can have any number of cards named C42 Relentless.",
  };
  const bolt = {
    id: "c42-bolt",
    name: "C42 Bolt",
    typeLine: "Instant",
    cmc: 1,
    copies: 25,
    text: "C42 Bolt deals 3 damage to any target.",
  };
  const prof = CS.deckProfile([cmd, rats, bolt], cmd.name, null);
  // a card's own other copies are links for it
  assert.equal(CS.fitScore(rats, prof, rats.id).links.samename, 19);
  assert.equal(
    prof.roleCount.removal,
    25,
    "25 copies of a removal spell are 25 removal",
  );
  assert.ok(
    prof.route.scores.spells >= 7,
    "25 instants make a spells deck: " + prof.route.scores.spells,
  );
  // each copy of a card that names Rats counts for a Rat (a vanilla Rat next to 10 copies of a Rat payoff)
  const colony = {
    id: "c42-col",
    name: "C42 Colony",
    typeLine: "Creature " + EM + " Rat",
    cmc: 2,
    copies: 10,
    text: "This creature gets +1/+0 for each other Rat you control.",
  };
  const ratling = {
    id: "c42-rl",
    name: "C42 Ratling",
    typeLine: "Creature " + EM + " Rat",
    cmc: 1,
    text: "",
  };
  const many = CS.deckProfile([cmd, colony], cmd.name, null);
  const one = CS.deckProfile(
    [cmd, Object.assign({}, colony, { copies: 1 })],
    cmd.name,
    null,
  );
  assert.ok(CS.fitScore(ratling, many).raw > CS.fitScore(ratling, one).raw + 1);
});

test("cycle 42: searching for one named card isn't a tutor", () => {
  const winder = {
    id: "c42-tw",
    name: "C42 Winder",
    typeLine: "Creature",
    cmc: 2,
    text: "When this creature enters, you may search your library for a card named Command Tower, reveal it, put it into your hand, then shuffle.",
  };
  assert.ok(!CS.cardTraits(winder).roles.tutors);
  const demonic = {
    id: "c42-dt",
    name: "C42 Tutor",
    typeLine: "Sorcery",
    cmc: 2,
    text: "Search your library for a card, put that card into your hand, then shuffle.",
  };
  assert.ok(CS.cardTraits(demonic).roles.tutors);
});

test("cycle 42: two additional combat phases are an extra combat (Full Throttle)", () => {
  const ft = {
    id: "c42-ft",
    name: "C42 Full Throttle",
    typeLine: "Sorcery",
    cmc: 6,
    text: "After this main phase, there are two additional combat phases. At the beginning of each combat this turn, untap all creatures that attacked this turn.",
  };
  assert.ok(CS.cardTraits(ft).gives.attacks);
});

// ---------------------------------------------------------------- cycle 43
// Real cards: tests/fixtures/scryfall_2026-11-30_c43.json (public Archidekt pool decks and a precon).
const C43 = JSON.parse(read("scryfall_2026-11-30_c43.json"));
const s43 = (n) => CS.slimCard(C43.cards[n] || Object.values(C43.decks).flatMap((d) => d.cards).find((c) => c.name === n));
function c43deck(key, names) {
  const d = C43.decks[key];
  const parsed = CS.parseExport(d.export);
  const matched = CS.matchCollection(parsed.cards, d.cards);
  const slims = CS.deckSlimsFrom(matched);
  const profile = CS.deckProfile(slims, names === undefined ? d.commanders : names, null);
  const syn = CS.deckSynergy(profile, slims);
  const ideas = () => CS.cutSuggestions(profile, syn, slims, { deckCards: parsed.cards, protect: {}, cuts: {}, edhrec: null }).map((x) => x.name);
  return { d, parsed, slims, profile, syn, ideas, card: (n) => slims.find((s) => s.name === n) };
}

test("cycle 43: each way two cards share the command zone", () => {
  const kind = (n) => (CS.pairRule(s43(n)) || {}).kind || null;
  assert.equal(kind("Burakos, Party Leader"), "chooser");
  assert.equal(kind("Karlach, Fury of Avernus"), "chooser");
  assert.equal(kind("Folk Hero"), "background");
  assert.equal(kind("Sword Coast Sailor"), "background");
  assert.equal(kind("Thrasios, Triton Hero"), "partner", "Partner on its last line, reminder text dropped");
  assert.equal(kind("Vial Smasher the Fierce"), "partner");
  assert.deepEqual(CS.pairRule(s43("Ukkima, Stalking Shadow")), { kind: "with", name: "cazur, ruthless stalker" });
  assert.deepEqual(CS.pairRule(s43("Kratos, Stoic Father")), { kind: "variant", variant: "father & son" });
  assert.equal(kind("Dan Lewis"), "companion");
  assert.equal(kind("The First Doctor"), "doctor");
  assert.equal(kind("Gallia of the Endless Dance"), null);
  assert.equal(kind("Grizzly Bears"), null);
});

test("cycle 43: which pairs are legal", () => {
  const ok = (a, b) => CS.canPair(s43(a), s43(b));
  [["Burakos, Party Leader", "Folk Hero"], ["Sword Coast Sailor", "Karlach, Fury of Avernus"], ["Thrasios, Triton Hero", "Vial Smasher the Fierce"],
    ["Kraum, Ludevic's Opus", "Tymna the Weaver"], ["Kratos, Stoic Father", "Atreus, Impulsive Son"], ["Ukkima, Stalking Shadow", "Cazur, Ruthless Stalker"],
    ["Sam, Loyal Attendant", "Frodo, Adventurous Hobbit"], ["Pir, Imaginative Rascal", "Toothy, Imaginary Friend"], ["The First Doctor", "Dan Lewis"]].forEach(([a, b]) =>
    assert.ok(ok(a, b) && ok(b, a), a + " + " + b));
  [["Thrasios, Triton Hero", "Ukkima, Stalking Shadow"], ["Burakos, Party Leader", "Thrasios, Triton Hero"], ["Folk Hero", "Sword Coast Sailor"],
    ["Kratos, Stoic Father", "Thrasios, Triton Hero"], ["Ukkima, Stalking Shadow", "Sam, Loyal Attendant"], ["Gallia of the Endless Dance", "Thrasios, Triton Hero"],
    ["Dan Lewis", "Thrasios, Triton Hero"], ["Thrasios, Triton Hero", "Thrasios, Triton Hero"]].forEach(([a, b]) =>
    assert.ok(!ok(a, b), a + " + " + b + " can't pair"));
});

test("cycle 43: the second commander's menu, colors, name and EDHREC page", () => {
  const b = c43deck("burakos", "Burakos, Party Leader");
  const opts = CS.pairOptions(b.card("Burakos, Party Leader"), b.slims).map((s) => s.name);
  assert.equal(opts[0], "Folk Hero", "the deck's own Background first (it's listed first)");
  assert.ok(opts.every((n) => CS.pairRule(b.card(n)).kind === "background"));
  assert.deepEqual(CS.teamColors([s43("Karlach, Fury of Avernus"), s43("Sword Coast Sailor")]), ["U", "R"]);
  assert.equal(CS.teamName(["Karlach, Fury of Avernus", "Sword Coast Sailor"]), "Karlach + Sword Coast Sailor");
  assert.equal(CS.edhrecUrl(["Sword Coast Sailor", "Karlach, Fury of Avernus"]), "https://json.edhrec.com/pages/commanders/karlach-fury-of-avernus-sword-coast-sailor.json");
  assert.equal(CS.edhrecUrl("Karlach, Fury of Avernus"), "https://json.edhrec.com/pages/commanders/karlach-fury-of-avernus.json");
});

test("cycle 43: a pair reads as one team, and neither is a deck card", () => {
  const b = c43deck("burakos");
  const team = b.profile.commander;
  assert.deepEqual(team.team, ["Burakos, Party Leader", "Folk Hero"]);
  assert.equal(team.id, b.card("Burakos, Party Leader").id, "saves stay keyed to the main commander");
  assert.ok(team.gives.drawing, "Folk Hero's card draw is the team's");
  assert.equal(b.profile.cards.filter((c) => c.commander).length, 2);
  assert.ok(!b.ideas().includes("Folk Hero"));
  const k = c43deck("kratos");
  assert.ok(!k.ideas().includes("Atreus, Impulsive Son"));
  const alone = c43deck("kratos", "Kratos, Stoic Father");
  assert.equal(alone.profile.commander.team, undefined, "one commander: the card itself");
  const u = c43deck("ukkima");
  assert.ok(u.profile.commander.gives.lifegain && u.profile.commander.gives.counters && u.profile.commander.wants.evasion, "both commanders' labels");
});

test("cycle 43: a pairing line and its reminder aren't card text (Partner with read as an enter trigger)", () => {
  ["Sam, Loyal Attendant", "Ukkima, Stalking Shadow", "Cazur, Ruthless Stalker"].forEach((n) => {
    const t = CS.cardTraits(s43(n));
    assert.ok(!t.wants.blink, n + " has no enter trigger of its own");
    assert.ok(!/partner/.test(t.text), n);
  });
  assert.ok(!/choose a background/.test(CS.cardTraits(s43("Karlach, Fury of Avernus")).text));
  const resto = { id: "c43-ra", name: "C43 Angel", typeLine: "Creature - Angel", cmc: 4, text: "Flash\nFlying\nWhen this creature enters, exile target non-Angel creature you control, then return that card to the battlefield under your control." };
  assert.ok(CS.cardTraits(resto).wants.blink, "a real enter trigger stays");
  // still read as pairs: pairing comes from the card's own text, not the label text
  assert.ok(CS.canPair(s43("Sam, Loyal Attendant"), s43("Frodo, Adventurous Hobbit")));
});

test("cycle 43: a Background pair's EDHREC page is the creature's, then the Background's", () => {
  assert.equal(CS.pairSlug([s43("Raised by Giants"), s43("Wilson, Refined Grizzly")]), "wilson-refined-grizzly-raised-by-giants");
  assert.equal(CS.pairSlug([s43("Vial Smasher the Fierce"), s43("Thrasios, Triton Hero")]), "thrasios-triton-hero-vial-smasher-the-fierce");
  assert.equal(CS.edhrecUrl([s43("Wilson, Refined Grizzly"), s43("Raised by Giants")]), "https://json.edhrec.com/pages/commanders/wilson-refined-grizzly-raised-by-giants.json");
});

test("cycle 43: commanders from a Commander heading, Vehicles, and no companion in the 100", () => {
  const text = "Commander\n1 Burakos, Party Leader\n1 Folk Hero\n\nDeck\n1 Sol Ring\n\nCompanion\n1 Lutri, the Spellchaser\n";
  const parsed = CS.parseExport(text);
  assert.deepEqual(parsed.cards.filter((c) => c.cmdSection).map((c) => c.name), ["Burakos, Party Leader", "Folk Hero"]);
  assert.ok(parsed.cards.find((c) => c.name === "Lutri, the Spellchaser").side, "a companion sits outside the 100");
  assert.equal(CS.deckSize(parsed.cards), 3);
  const lutri = { id: "c43-lu", name: "Lutri, the Spellchaser", type_line: "Legendary Creature \u2014 Elemental Otter", oracle_text: "Companion", color_identity: ["U", "R"] };
  const matched = CS.matchCollection(parsed.cards, [lutri]);
  assert.equal(CS.commanderCandidates(matched).length, 0, "not offered as the commander");
  assert.equal(CS.deckSlimsFrom(matched).length, 0, "not read into the plan");
  const shorikai = { id: "c43-sh", name: "C43 Vehicle", type_line: "Legendary Artifact \u2014 Vehicle", oracle_text: "Crew 8", power: "8", toughness: "8", color_identity: ["W", "U"] };
  const ds9 = { id: "c43-ds", name: "C43 Station", type_line: "Legendary Artifact \u2014 Spacecraft", oracle_text: "Station", color_identity: [] };
  const vm = CS.matchCollection(CS.parseExport("1 C43 Vehicle\n1 C43 Station").cards, [shorikai, ds9]);
  assert.deepEqual(CS.commanderCandidates(vm).map((c) => c.name), ["C43 Vehicle"], "a Spacecraft with no power/toughness box can't");
});

test("cycle 43: toughness matters is its own plan, and its pieces aren't cuts", () => {
  const doran = CS.cardTraits(s43("Doran, the Siege Tower"));
  assert.ok(doran.wants.tough && !doran.wants.defender);
  const wall = { id: "c43-wl", name: "C43 Wall", typeLine: "Creature - Wall", cmc: 2, power: 0, toughness: 6, text: "Defender" };
  const wt = CS.cardTraits(wall);
  assert.ok(wt.gives.tough && wt.typeOnly.tough && wt.gives.defender, "a sturdy body counts for fit, by type only");
  const pump = { id: "c43-tp", name: "C43 Tower", typeLine: "Instant", cmc: 2, text: "Creatures you control get +0/+5 until end of turn." };
  assert.ok(CS.cardTraits(pump).gives.tough);
  const growth = { id: "c43-gg", name: "C43 Growth", typeLine: "Instant", cmc: 1, text: "Target creature gets +3/+3 until end of turn." };
  assert.ok(!CS.cardTraits(growth).gives.tough, "an even pump isn't");
  assert.ok(CS.PLAN_RUNS.includes("toughness") && CS.PLAN_WORDS.toughness);
  // the Abzan Armor precon (Felothar): toughness, not going wide
  const a = c43deck("abzan");
  const read = CS.planRead(a.profile.route);
  assert.ok(read.runs.includes("toughness") && !read.runs.includes("go-wide"), JSON.stringify(a.profile.route.scores));
});

test("cycle 43: triggers that name a creature type pay off like creature triggers", () => {
  const card = (text) => CS.cardTraits({ id: "c43-t", name: "C43 Lord", typeLine: "Creature - Human", cmc: 3, text });
  assert.ok(card("Whenever another Human you control enters, put a +1/+1 counter on it.").wants.etb);
  assert.ok(card("Whenever another Human you control enters, put a +1/+1 counter on it.").wants.bodies);
  assert.ok(card("Whenever another Zombie you control dies, each opponent loses 1 life.").wants.deaths);
  assert.ok(card("Whenever a Dragon you control attacks, it gets +2/+0 until end of turn.").wants.attacks);
  assert.ok(!card("Whenever a land you control enters, you gain 1 life.").wants.etb, "a land isn't a creature type");
  assert.ok(!card("Whenever an artifact you control enters, scry 1.").wants.etb);
});

test("cycle 43: kindred, amass, casting from exile, and a drawback attack", () => {
  // kindred across every type the commander names (Raphael-style), changelings count
  const cmd = { id: "c43-rp", name: "C43 Fiend", typeLine: "Legendary Creature " + DASH + " Devil", cmc: 4, text: "Other Demons, Devils and Imps you control get +1/+0." };
  const mk = (i, type, text) => ({ id: "c43-k" + i, name: "C43 K" + i, typeLine: "Creature " + DASH + " " + type, cmc: 2, text: text || "" });
  const deck = [cmd];
  for (let i = 0; i < 6; i++) deck.push(mk(i, "Human Soldier"));
  for (let i = 6; i < 9; i++) deck.push(mk(i, "Demon"));
  for (let i = 9; i < 12; i++) deck.push(mk(i, "Imp"));
  deck.push(mk(12, "Shapeshifter", "Changeling"));
  const route = CS.deckProfile(deck, "C43 Fiend").route;
  assert.equal(route.scores.kindred, 7 + CS.CMD_WEIGHT, JSON.stringify(route.scores)); // cycle 91: one commander weight (was 8)
  assert.deepEqual(route.topTypes.slice().sort(), ["demon", "imp"], "both named types the deck runs, kept for the plan words");
  // amass grows one Army (counters), it doesn't go wide
  const am = CS.cardTraits({ id: "c43-am", name: "C43 Amass", typeLine: "Sorcery", cmc: 2, text: "Amass Orcs 2. Draw a card." });
  assert.ok(am.gives.counters && !am.gives.bodies);
  // impulse draw is casting from exile, not theft; taking an opponent's creature is theft
  const imp = CS.cardTraits({ id: "c43-ip", name: "C43 Impulse", typeLine: "Sorcery", cmc: 2, text: "Exile the top two cards of your library. Until the end of your next turn, you may play those cards." });
  assert.ok(imp.gives.exile && !imp.gives.theft);
  const steal = CS.cardTraits({ id: "c43-st", name: "C43 Steal", typeLine: "Sorcery", cmc: 4, text: "Gain control of target creature an opponent controls." });
  assert.ok(steal.gives.theft);
  assert.ok(CS.PLAN_RUNS.includes("exile"));
  // "~ attacks each combat if able" is a drawback (Toski), not keeping attackers away
  const toski = CS.cardTraits({ id: "c43-to", name: "C43 Toski", typeLine: "Legendary Creature - Squirrel", cmc: 2, text: "Indestructible\nThis creature attacks each combat if able." });
  assert.ok(!toski.gives.deter);
  const melee = CS.cardTraits({ id: "c43-gm", name: "C43 Melee", typeLine: "Enchantment", cmc: 4, text: "Creatures your opponents control attack each combat if able." });
  assert.ok(melee.gives.forced, "opponents' creatures forced to attack is goad's");
});

test("cycle 43: a card with two pairing abilities can use either (Amy Pond)", () => {
  const amy = { id: "c43-amy", name: "C43 Amy", typeLine: "Legendary Creature - Human", text: "Partner with C43 Rory (When this creature enters, target player may put C43 Rory into their hand from their library, then shuffle.)\nDoctor's companion (You can have two commanders if the other is the Doctor.)" };
  const rory = { id: "c43-rory", name: "C43 Rory", typeLine: "Legendary Creature - Human", text: "Partner with C43 Amy" };
  const doctor = s43("The First Doctor");
  assert.ok(CS.canPair(amy, rory) && CS.canPair(amy, doctor));
  assert.ok(!CS.canPair(rory, doctor));
});

test("cycle 43: a type grant covers the whole team, read from the sentence's start", () => {
  const jasper = { id: "c43-jf", name: "C43 Jasper", typeLine: "Legendary Creature - Lizard Mercenary", text: "Creatures you control but don't own are Mercenaries in addition to their other types." };
  assert.equal(CS.commanderHooks(jasper).grantType, undefined, "only creatures you took");
  const all = { id: "c43-mc", name: "C43 Captain", typeLine: "Legendary Creature - Human Mercenary", text: "Other creatures you control are Mercenaries in addition to their other types." };
  assert.equal(CS.commanderHooks(all).grantType, "mercenary");
  const those = { id: "c43-sg", name: "C43 Sire", typeLine: "Legendary Creature - Vampire", text: "Whenever another creature you control dies, return it to the battlefield at the beginning of the next end step. Those creatures are Vampires in addition to their other types." };
  assert.equal(CS.commanderHooks(those).grantType, undefined, "Shilgengar-style: only the creatures it returns");
});

test("cycle 43: small-creature triggers, discard as a pile-on, and blink needs blinkers", () => {
  const ezuri = { id: "c43-ez", name: "C43 Ezuri", typeLine: "Legendary Creature - Elf", cmc: 4, text: "Whenever a creature you control with power 2 or less enters, you get an experience counter." };
  assert.equal(CS.commanderHooks(ezuri).smallMax, 2);
  const kudoHooks = CS.commanderHooks(s43("Kudo, King Among Bears"));
  assert.ok(kudoHooks.level && kudoHooks.level.p <= 3);
  const reverence = { id: "c43-rv", name: "C43 Reverence", typeLine: "Enchantment", cmc: 4, text: "Creatures with power 2 or less can't attack you." };
  assert.ok(CS.cardTraits(reverence).wants.small);
  const skeins = { id: "c43-ds", name: "C43 Skeins", typeLine: "Sorcery", cmc: 3, text: "Each player discards three cards." };
  const st = CS.cardTraits(skeins);
  assert.ok(st.gives.oppsac && st.wants.oppsac);
  // Kudo's list has creatures with enter triggers but almost nothing that blinks them
  const k = c43deck("kudo");
  assert.ok(k.profile.route.scores.blink <= 9, JSON.stringify(k.profile.route.scores));
  assert.ok(!CS.planRead(k.profile.route).runs.includes("blink"));
});

test("cycle 43: goad counts for goad, and a goad deck wins by letting opponents fight", () => {
  const va = CS.cardTraits(s43("Vengeful Ancestor"));
  assert.ok(va.gives.forced && !va.gives.deter, "goad isn't pillow fort");
  assert.ok(CS.cardTraits(s43("Grand Melee")).gives.forced);
  const aura = { id: "c43-ga", name: "C43 Goad Aura", typeLine: "Enchantment - Aura", cmc: 2, text: "Enchant creature\nEnchanted creature gets +2/+2 and is goaded." };
  assert.ok(CS.cardTraits(aura).gives.forced, "is goaded goads");
  const g = c43deck("blame");
  const read = CS.planRead(g.profile.route);
  assert.ok(read.runs.includes("goad"), JSON.stringify(read));
  assert.equal(read.wins, "fights");
  assert.equal(CS.cleanPlanAnswer({ v: 1, runs: ["goad", "combats"], wins: "fights" }).wins, "fights");
});

test("cycle 43: extra combats, and a Background that makes its commander huge", () => {
  assert.ok(CS.cardTraits(s43("Karlach, Fury of Avernus")).gives.combats);
  const w = CS.cardTraits(s43("Wilson, Refined Grizzly"));
  const rbg = CS.cardTraits(s43("Raised by Giants"));
  assert.equal(CS.selfGrows({ text: w.text + "\n" + rbg.text }), "is a 10/10 from its Background");
  assert.equal(CS.selfGrows(w), null);
  const h = CS.commanderHooks(s43("Raised by Giants"));
  assert.ok(!h.level && !h.grantType, "its own commander only: not a leveler or a type for the team");
});

test("cycle 43: Kudo levels the table, so the deck wins by pumping its own team", () => {
  const h = CS.commanderHooks(s43("Kudo, King Among Bears"));
  assert.deepEqual(h.level, { p: 2, t: 2 });
  assert.equal(h.grantType, "bear");
  const k = c43deck("kudo");
  const route = k.profile.route;
  assert.equal(route.kind, "pump", JSON.stringify(route.scores));
  assert.equal(CS.planRead(route).wins, "aggro");
  assert.ok(k.profile.commander.wants.pump);
  assert.ok(CS.cardTraits(s43("King Darien XLVIII")).gives.pump, "an anthem");
  assert.ok(CS.cardTraits(s43("Beorn the Fierce")).gives.pump, "a lord");
  assert.ok(CS.cardTraits(s43("Kutzil, Malamet Exemplar")).wants.pump, "power greater than base power");
  const norn = k.profile.cards.find((c) => c.name === "Elesh Norn, Grand Cenobite");
  assert.equal(CS.routeWin(norn, k.card("Elesh Norn, Grand Cenobite"), route), "pumps the team");
  const shrink = { id: "c43-sh", name: "C43 Shrink", typeLine: "Enchantment", cmc: 4, text: "Creatures your opponents control get -2/-2." };
  assert.equal(CS.routeWin(CS.cardTraits(shrink), shrink, route), "wipes opponents' creatures (yours stay bigger)");
  // every creature is a Bear: a Bear payoff counts the whole team, and the anthems aren't cut ideas
  const fitBears = CS.fitScore(s43("Grizzly Bears"), k.profile);
  assert.ok(k.profile.typeCount.bear >= 40, "the whole team counts as Bears for fit");
  assert.ok(fitBears.score >= 0);
  const ideas = k.ideas();
  ["Elesh Norn, Grand Cenobite", "King Darien XLVIII", "Beorn the Fierce", "Beastmaster Ascension"].forEach((n) => assert.ok(!ideas.includes(n), n + " isn't a cut idea"));
  // "with mana value 3 or less enter" pays off small creatures entering, like "with power 2 or less"
  assert.ok(k.profile.cards.find((c) => c.name === "Tocasia's Welcome").wants.bodies);
  // the counters it adds grow creatures past the level
  assert.ok(k.profile.cards.find((c) => c.name === "Dancing from Dark to Dawn").gives.pump);
});

// ---- cycle 44: the tester run (seven helper agents, each with a deck it knows well) ----
const C44 = JSON.parse(read("scryfall_2026-12-01_c44.json"));
const s44 = (n) => CS.slimCard(C44.cards[n] || Object.values(C44.decks).flatMap((d) => d.cards).find((c) => c.name === n));
function c44deck(key) {
  const d = C44.decks[key];
  const parsed = CS.parseExport(d.export);
  const slims = CS.deckSlimsFrom(CS.matchCollection(parsed.cards, d.cards));
  const profile = CS.deckProfile(slims, d.commanders.length > 1 ? d.commanders : d.commanders[0], null);
  const syn = CS.deckSynergy(profile, slims);
  const opts = (extra) => Object.assign({ deckCards: parsed.cards, protect: {}, cuts: {}, edhrec: null }, extra || {});
  const ideas = (extra) => CS.cutSuggestions(profile, syn, slims, opts(extra)).map((x) => x.name);
  return { d, parsed, slims, profile, syn, opts, ideas };
}
const roles44 = (n) => Object.keys(CS.cardTraits(s44(n)).roles);

test("cycle 44: role patterns (bite, fight, divided damage, lockdown Auras, investigate, an opponent's draw, lands, Scapeshift)", () => {
  ["Ram Through", "Rabid Bite", "Electrolyze", "Pacifism", "Fire // Ice"].forEach((n) => assert.ok(roles44(n).includes("removal"), n + " is removal"));
  assert.ok(roles44("Tireless Tracker").includes("draw"), "investigate is card draw");
  assert.ok(roles44("Harrow").includes("ramp"), "Harrow still ramps");
  CS.setCardTags(TAGS20);
  try {
    assert.ok(!roles44("Smothering Tithe").includes("draw"), "an opponent's draw isn't yours");
    ["Ghost Quarter", "Strip Mine"].forEach((n) => assert.ok(!roles44(n).includes("removal"), n + ": a land isn't counted as removal"));
    assert.ok(!roles44("Scapeshift").includes("ramp"), "Scapeshift swaps lands, it doesn't ramp");
    assert.ok(roles44("Darksteel Mutation").includes("removal"), "the tags still read a removal Aura");
  } finally {
    CS.setCardTags(null);
  }
  // an Aura that shuts a creature down is removal, not gear; Rancor is still gear
  ["Pacifism", "Darksteel Mutation"].forEach((n) => assert.ok(!CS.cardTraits(s44(n)).gives.gear, n + " isn't gear"));
  assert.ok(CS.cardTraits(s44("Rancor")).gives.gear);
});

test("cycle 44: role targets from the commander's EDHREC decks", () => {
  // a made-up commander page: 50 nonland cards, each in half the decks; 10 draw, 10 removal, 30 ramp
  const map = {};
  const info = {};
  for (let i = 0; i < 50; i++) {
    const base = s44(i < 10 ? "Tireless Tracker" : i < 20 ? "Lightning Bolt" : "Sol Ring");
    const id = "c44-target-" + i;
    info[id] = Object.assign({}, base, { id: id });
    map[id] = { id: id, name: base.name, inclusion: 0.5 };
  }
  // 25 cards' worth over 62 nonland slots: the 37 unlisted places are filled at the unlisted cards' own rates, so a
  // ramp-heavy page doesn't turn the rest of the deck into ramp
  const t = CS.edhrecRoleTargets(map, info, { lands: 37 });
  assert.equal(t.draw, 10);
  assert.equal(t.removal, 9);
  assert.equal(t.ramp, 19);
  // the trained order keeps the whole-page scaling it learned from (at most 2x)
  const trained = CS.trainedTargets(t);
  assert.equal(trained.draw, 10);
  assert.equal(trained.removal, 10);
  assert.equal(trained.ramp, 30);
  assert.deepEqual(trained, CS.edhrecRoleTargets(map, info, { lands: 37, blendV1: true }));
  // a page that already lists a whole deck adds nothing
  const full = {};
  Object.keys(map).forEach((id) => (full[id] = Object.assign({}, map[id], { inclusion: 1.3 })));
  assert.equal(CS.edhrecRoleTargets(full, info, { lands: 37 }).ramp, 39);
  assert.equal(t.wipes, 1, "never below 1");
  // too thin a page keeps the fixed targets
  const thin = {};
  Object.keys(map).slice(0, 30).forEach((id) => (thin[id] = map[id]));
  assert.equal(CS.edhrecRoleTargets(thin, info, {}), null);
  // a profile uses them when set, the rule of thumb when not
  const v = c44deck("veyran");
  assert.equal(CS.roleTarget(v.profile, "draw"), 10);
  const before = v.ideas();
  const surplusDraw = (ideas) => CS.cutSuggestions(v.profile, v.syn, v.slims, v.opts()).filter((x) => x.reasons.some((r) => /^Surplus card draw \u00b7 /.test(r)));
  assert.ok(surplusDraw().length > 0, "18 draw cards against the rule of thumb of 10");
  v.profile.roleTargets = { ramp: 13, draw: 17, removal: 11, wipes: 2, tutors: 1, protection: 4 };
  assert.equal(CS.roleTarget(v.profile, "draw"), 17);
  assert.equal(surplusDraw().length, 0, "Veyran's decks run about 17");
  const said = CS.cutSuggestions(v.profile, v.syn, v.slims, v.opts()).flatMap((x) => x.reasons).filter((r) => /^Surplus /.test(r));
  said.forEach((r) => assert.ok(/decks with this commander run about/.test(r), r));
  assert.ok(before.length > 0);
  const sum = CS.deckSummary(60, { draw: 3 }, null, null, null, { draw: 17 });
  assert.ok(sum.some((x) => /^This commander's decks: .*\b17 card draw\b/.test(x.why || "")), JSON.stringify(sum));
});

test("cycle 44: free spells count, Game Changers past 4 are a note, a fast combo deck keeps its cheap cards", () => {
  const k = c44deck("kraum");
  assert.equal(k.profile.route.kind, "combo");
  assert.ok(k.profile.route.power.free >= 5, "Force of Will, Fierce Guardianship...: " + JSON.stringify(k.profile.route.power));
  const pool = CS.cutCandidates(k.profile, k.syn, k.slims, k.opts());
  assert.ok(!pool.some((x) => x.reasons.some((r) => /over 3 means/.test(r))), "with 20+ Game Changers one cut can't change the bracket");
  const ideas = k.ideas();
  ["Thassa's Oracle", "Demonic Consultation", "Tainted Pact", "Grim Monolith", "Brain Freeze", "Underworld Breach", "Necropotence", "Wheel of Fortune", "Snuff Out"].forEach((n) =>
    assert.ok(!ideas.includes(n), n + " isn't a cut idea"),
  );
});

test("cycle 44: plan misreads (planeswalker ultimates, land recursion, the enchantress Voltron shortcut, spell support, graveyard hate)", () => {
  const lw = CS.cardTraits(s44("Lord Windgrace"));
  assert.ok(!lw.wants.deaths, "returning land cards isn't a death payoff");
  assert.ok(!lw.gives.bodies && !lw.gives.fodder, "its -11 (six Cat tokens) isn't what it does");
  const full = Object.assign({}, s44("Lord Windgrace"), { loyalty: null });
  assert.ok(CS.cardTraits(full).gives.fodder, "without its starting loyalty the ultimate still reads");
  assert.ok(!CS.cardTraits(s44("Splendid Reclamation")).wants.deaths, "returning lands isn't a death payoff");
  assert.ok(CS.cardTraits(s44("Reassembling Skeleton")).wants.deaths, "a creature that returns itself still is");
  const sy = c44deck("sythis");
  assert.notEqual(sy.profile.route.kind, "voltron");
  assert.ok(!/Voltron/.test(CS.planShort(sy.profile.route)), CS.planShort(sy.profile.route));
  ["Dualcaster Mage", "Archaeomancer", "Goblin Electromancer"].forEach((n) => assert.ok(CS.cardTraits(s44(n)).wants.spells, n + " is the spells plan"));
  assert.ok(!CS.cardTraits(s44("Secrets of the Dead")).wants.spells, "casting from the graveyard isn't an instants and sorceries payoff");
  assert.ok(!CS.cardTraits(s44("Scavenging Ooze")).wants.graveyard, "exiling cards from a graveyard isn't using yours");
  assert.ok(CS.cardTraits(s44("Fact or Fiction")).gives.graveyard, "the other pile goes to your graveyard");
  assert.ok(CS.cardTraits(s44("Realms Uncharted")).gives.landyard, "the rest of its lands go to your graveyard");
  // a lands deck's land ramp and utility lands aren't cut ideas
  const w = c44deck("windgrace");
  const wi = w.ideas();
  ["Burgeoning", "Oracle of Mul Daya", "Strip Mine", "Ghost Quarter", "Field of the Dead", "Three Visits", "Nature's Lore"].forEach((n) => assert.ok(!wi.includes(n), n + " isn't a cut idea"));
  assert.ok(CS.cardTraits(s44("Field of the Dead")).wants.landfall, "\"~ or another land you control enters\" pays off landfall");
  // "Wins with" says when there are more finishers than the three it names
  const wins = CS.gamePlanLines(w.syn.game, 0).filter((l) => /^Wins with/.test(l));
  assert.ok(wins.length && / \u00b7 \+\d+ more$/.test(wins[0]), JSON.stringify(wins));
  // a commander that plays from its graveyard: a sacrifice outlet fills it (Muldrotha)
  const mk44 = (name, type, text, colors) =>
    CS.slimCard({ id: "c44-" + name, name: name, type_line: type, oracle_text: text, cmc: 2, mana_cost: "{1}{G}", color_identity: colors || ["G"] });
  const mul = [s44("Muldrotha, the Gravetide"), s44("Viscera Seer")].concat(Array.from({ length: 20 }, (_, i) => mk44("Bear " + i, "Creature \u2014 Bear", "Trample.")));
  const mp = CS.deckProfile(mul, "Muldrotha, the Gravetide", null);
  const seer = CS.cutCandidates(mp, CS.deckSynergy(mp, mul), mul, { protect: {}, cuts: {}, edhrec: null }).find((x) => x.name === "Viscera Seer");
  assert.ok(seer && seer.engine, "Viscera Seer feeds Muldrotha's graveyard");
  // a lord for the deck's main type is worth more than a member
  const gobs = [mk44("Goblin Boss", "Legendary Creature \u2014 Goblin", "{T}: Create a 1/1 red Goblin creature token.", ["R"])].concat(
    Array.from({ length: 12 }, (_, i) => mk44("Gob " + i, "Creature \u2014 Goblin", "Haste.", ["R"])),
  );
  const gp = CS.deckProfile(gobs, "Goblin Boss", null);
  assert.ok(CS.fitScore(s44("Goblin King"), gp).score >= CS.fitScore(s44("Goblin Sledder"), gp).score + 10);
  // the short-on line names the commander's own count
  const vp = c44deck("veyran").profile;
  vp.roleTargets = { ramp: 13, draw: 40, removal: 11, wipes: 2, tutors: 1, protection: 4 };
  const why = CS.fitScore(s44("Tireless Tracker"), vp).reasons.join(" | ");
  assert.ok(/Card draw \u00b7 deck has \d+, ~40 typical/.test(why), why);
  // the front face decides a land; a split card is as strong as its better half
  assert.equal(CS.cardTraits(s44("Primal Amulet // Primal Wellspring")).land, false);
  assert.ok(CS.strength(s44("Fire // Ice")).score >= 35, String(CS.strength(s44("Fire // Ice")).score));
});

test("cycle 44: off-color jobs, pooled combos, and cut mode's weakest others", () => {
  const off = (n, colors) => CS.offColorJob(C44.cards[n], colors);
  assert.ok(off("Jet Medallion", ["U", "R"]));
  assert.equal(off("Sapphire Medallion", ["U", "R"]), null);
  assert.ok(off("Farseek", ["G"]), "Farseek can't find a Forest");
  assert.equal(off("Farseek", ["G", "U"]), null);
  assert.ok(off("Windswept Heath", ["U", "R"]));
  assert.equal(off("Windswept Heath", ["G"]), null);
  assert.equal(off("Prismatic Vista", ["U"]), null);
  assert.ok(off("Urborg, Tomb of Yawgmoth", ["G"]));
  assert.equal(off("Urborg, Tomb of Yawgmoth", ["B"]), null);
  assert.equal(off("Sol Ring", []), null);
  // the pooled lists find combos already whole in a deck whose commander has none of its own
  const pool = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "combos", "_pool.json"), "utf8"));
  const v = c44deck("veyran");
  const names = {};
  v.slims.forEach((s) => (names[CS.nameKey(s.name)] = true));
  const file = CS.withPooledCombos(null, pool, names, ["U", "R"]);
  const dc = CS.deckCombos(file, names, ["U", "R"]);
  const has = (a, b) => dc.inDeck.some((c) => c.cards.includes(a) && c.cards.includes(b));
  assert.ok(has("Dualcaster Mage", "Twinflame") && has("Isochron Scepter", "Dramatic Reversal"), dc.inDeck.map((c) => c.cards.join(" + ")).join("; "));
  assert.equal(CS.withPooledCombos(null, pool, {}, ["U"]), null, "nothing whole, no list");
  file.combos.forEach((c) => assert.ok(Array.isArray(c.needs) && Array.isArray(c.commanderOnly) && Array.isArray(c.produces) && typeof c.note === "string", "a pooled combo has every field the page reads"));
  const own = { v: 1, made: "x", combos: [dc.inDeck[0]] };
  assert.equal(CS.withPooledCombos(own, pool, names, ["U", "R"]).combos.filter((c) => c.id === dc.inDeck[0].id).length, 1, "no combo twice");
  const protect = {};
  dc.inDeck.forEach((c) => c.cards.forEach((n) => (protect[CS.nameKey(n)] = true)));
  const vi = v.ideas({ protect });
  ["Dualcaster Mage", "Twinflame", "Isochron Scepter", "Dramatic Reversal"].forEach((n) => assert.ok(!vi.includes(n), n + " is a combo piece"));
  // cut mode's weakest others: never a card the deck clearly wants, an engine piece or a finisher
  ["veyran", "windgrace", "sythis", "kraum"].forEach((key) => {
    const k = c44deck(key);
    const ideas = CS.cutSuggestions(k.profile, k.syn, k.slims, k.opts());
    const deal = CS.cutDeal(ideas, CS.cutCandidates(k.profile, k.syn, k.slims, k.opts()), {});
    deal.filter((d) => d.kind === "weak" && !d.deep).forEach((d) => {
      const x = d.x || d;
      assert.ok(!(x.tie >= 75 || x.keep >= 0.7 || x.planJob === "engine" || x.planJob === "win"), key + ": " + d.name + " isn't one of the weakest");
    });
  });
});

test("cycle 45 review: an opponent's second spell, a self-only equip discount and incidental legendary checks", () => {
  const card = (name, types, text) => CS.cardTraits({ id: name, name: name, types: types, text: text });
  const mangara = card("Mangara, the Diplomat", "Legendary Creature \u2014 Human Cleric", "Lifelink\nWhenever an opponent attacks you and/or planeswalkers you control with two or more creatures, draw a card.\nWhenever an opponent casts their second spell each turn, draw a card.");
  assert.ok(!mangara.wants.spells, "an opponent's second spell isn't a spells payoff for you");
  const taigam = card("Taigam, Master Opportunist", "Legendary Creature \u2014 Human Monk", "Flurry \u2014 Whenever you cast your second spell each turn, copy it, then exile the spell you cast with four time counters on it.");
  assert.ok(taigam.wants.spells, "your own second spell still is");
  const champ = card("Fervent Champion", "Creature \u2014 Human Knight", "First strike, haste\nWhenever Fervent Champion attacks, another target attacking Equipped creature you control gets +1/+0 until end of turn.\nEquip abilities you activate that target Fervent Champion cost {3} less to activate.");
  assert.ok(!champ.gives.gear, "an equip discount for itself only isn't gear for the deck");
  const boseiju = card("Boseiju, Who Endures", "Legendary Land", "{T}: Add {G}.\nChannel \u2014 {1}{G}, Discard Boseiju, Who Endures: Destroy target artifact, enchantment, or nonbasic land an opponent controls. This ability costs {1} less to activate for each legendary creature you control.");
  const shire = card("The Shire", "Legendary Land", "The Shire enters tapped unless you control a legendary creature.\n{T}: Add {G}.");
  assert.ok(!boseiju.wants.legend && !shire.wants.legend, "a channel discount or an untapped-land check isn't a legends plan");
  const plaza = card("Plaza of Heroes", "Land", "{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a legendary spell.");
  assert.ok(plaza.wants.legend, "mana only for legendary spells still is");
});

// cycle 46: the wording sweep. Each tester-run Must from waves 5 and 6 was a commander's want read in one wording
// while its enablers use others. Real oracle text (Scryfall, Nov 21 2026) for the cards each Must named.
const C46 = JSON.parse(read("cards_2026-12-04_c46.json"));
const t46 = (n) => CS.cardTraits(C46[n]);

test("cycle 46: damage to a player is life loss (Valgavoth); 'each lose exactly 1 life' pays it off (Ob Nixilis)", () => {
  assert.ok(t46("Valgavoth, Harrower of Souls").wants.drain);
  ["Manabarbs", "Sulfuric Vortex", "Underworld Dreams"].forEach((n) => assert.ok(t46(n).gives.drain, n + " makes opponents lose life"));
  assert.ok(t46("Ob Nixilis, Captive Kingpin").wants.drain);
});

test("cycle 46: Ashling's evoke and 'whenever you sacrifice a nontoken Elemental'", () => {
  const a = t46("Ashling, the Limitless");
  assert.ok(a.wants.evoke && a.wants.deaths, JSON.stringify(a.wants));
  assert.ok(t46("Mulldrifter").gives.evoke);
});

test("cycle 46: discard in every wording (Hashaton): landcycling, each player discards, a creature card, connive", () => {
  assert.ok(t46("Hashaton, Scarab's Fist").wants.discard);
  ["Troll of Khazad-dûm", "Lore Broker", "Tortured Existence", "Ledger Shredder"].forEach((n) => assert.ok(t46(n).gives.discard, n + " discards"));
});

test("cycle 46: a token-replacement commander makes every token maker a body maker (Chatterfang)", () => {
  const ch = C46["Chatterfang, Squirrel General"];
  const hooks = CS.commanderHooks(ch);
  assert.ok(hooks.tokenReplace && CS.cardTraits(ch).wants.bodies);
  ["Academy Manufactor", "Tireless Tracker"].forEach((n) => {
    const t = t46(n);
    assert.ok(!t.gives.bodies, n + " makes no creature tokens by itself");
    CS._applyHooks(t, C46[n], hooks);
    assert.ok(t.gives.bodies, n + " makes Squirrels under Chatterfang");
  });
  const ring = t46("Sol Ring");
  CS._applyHooks(ring, C46["Sol Ring"], hooks);
  assert.ok(!ring.gives.bodies, "a card that makes no tokens stays out");
});

test("cycle 46: creatures that make others hard to block are evasion (Yuriko: Tetsuko, Wingcrafter)", () => {
  assert.ok(t46("Yuriko, the Tiger's Shadow").wants.evasion);
  ["Tetsuko Umezawa, Fugitive", "Wingcrafter"].forEach((n) => assert.ok(t46(n).gives.evasion, n));
});

test("cycle 46: activated-ability cost reducers and mana-sink commanders (Kenrith, Training Grounds)", () => {
  assert.ok(t46("Kenrith, the Returned King").wants.actcost);
  assert.ok(t46("Training Grounds").gives.actcost);
  assert.ok(!t46("Takenuma, Abandoned Mire").gives.actcost, "a channel land's own discount isn't for the deck");
});

test("cycle 46: attacks on you and 'a Samurai or Warrior attacks alone' (Isshin); attacks on you stay apart from attacking", () => {
  const isshin = t46("Isshin, Two Heavens as One");
  assert.ok(isshin.wants.attacked && isshin.wants.attacks);
  assert.ok(t46("Hissing Miasma").gives.attacked && !t46("Hissing Miasma").gives.attacks);
  assert.ok(t46("Heiko Yamazaki, the General").gives.attacks);
  assert.ok(!t46("Trouble in Pairs").gives.attacks, "a card that draws when you're attacked doesn't help Zurgo attack");
});
// ------------------------------------------------------------- cycle 47: the deck builder

const slimOf = (o) =>
  Object.assign(
    {
      id: o.name,
      name: o.name,
      front: o.name,
      typeLine: "Sorcery",
      frontType: "Sorcery",
      oracle: "",
      text: "",
      types: "Sorcery",
      manaCost: "",
      cmc: 3,
      colorIdentity: [],
      keywords: [],
    },
    o,
    {
      oracle: o.text || "",
      types: o.typeLine || "Sorcery",
      frontType: o.frontType || o.typeLine || "Sorcery",
    },
  );

test("cycle 47: bracket rules and what a card means for a bracket", () => {
  assert.equal(CS.bracketRules().n, 3, "Clash by default");
  // cycle 92: the Dec 14 2026 names
  assert.deepEqual(CS.BRACKETS.map((b) => b.name), ["Exhibition", "Battlecruiser", "Clash", "High-Power", "Unlimited"]);
  assert.deepEqual([CS.bracketRules(4).gc, CS.bracketRules(4).fast, CS.bracketRules(4).mld, CS.bracketRules(4).combo2], [6, 3, false, true]);
  assert.equal(CS.GC_FAST.length, 12);
  assert.equal(CS.bracketRules(9).n, 3);
  assert.equal(CS.bracketRules(2).gc, 0);
  assert.equal(CS.bracketRules(3).gc, 3);
  const flag = (name, text, extra) =>
    CS.bracketFlags(
      slimOf(Object.assign({ name: name, text: text }, extra || {})),
    );
  [
    "Destroy all lands.",
    "Destroy all artifacts, creatures, and lands. They can't be regenerated.",
    "Nonbasic lands are Mountains.",
    "As long as Winter Orb is untapped, players can't untap more than one land during their untap steps.",
    "Nonbasic lands don't untap during their controllers' untap steps.",
    "Each player sacrifices four lands.",
    "Players skip their untap steps.",
  ].forEach((t, i) => {
    assert.ok(flag("mld" + i, t).mld, t);
  });
  [
    "Destroy target land.",
    "Destroy all creatures. They can't be regenerated.",
    "Lands you control don't untap during your untap step.",
  ].forEach((t, i) => {
    assert.ok(!flag("notmld" + i, t).mld, t);
  });
  assert.ok(
    flag("Time Warp", "Target player takes an extra turn after this one.")
      .extra,
  );
  assert.ok(flag("gc", "", { gameChanger: true }).gc);
  // cycle 92: the fast-mana Game Changers by name, a Game Changer even before Scryfall flags it
  const vault = flag("Mana Vault", "");
  assert.ok(vault.fast && vault.gc);
  assert.ok(!flag("Sol Ring", "").fast, "Sol Ring isn't a Game Changer");
});

test("cycle 47: a build's filters: Game Changers to the bracket's count, no mass land denial below 5, one extra turn", () => {
  const gc = slimOf({ name: "Rhystic Study", gameChanger: true });
  const mld = slimOf({ name: "Armageddon", text: "Destroy all lands." });
  const turn = slimOf({
    name: "Time Warp",
    text: "Target player takes an extra turn after this one.",
  });
  const plain = CS.defaultSettings();
  const f3 = CS.buildFilters(plain, 3, { gc: 2, extra: 0 });
  assert.ok(
    CS.passesFilters(gc, f3),
    "bracket 3 with 2 Game Changers has room for a third",
  );
  assert.ok(!CS.passesFilters(gc, CS.buildFilters(plain, 3, { gc: 3 })));
  assert.ok(!CS.passesFilters(gc, CS.buildFilters(plain, 2, {})));
  // cycle 92: High-Power holds 6, Unlimited any
  assert.ok(
    CS.passesFilters(
      gc,
      CS.buildFilters({ ...plain, hideGameChangers: true }, 4, { gc: 5 }),
    ),
    "bracket 4 shows them even with the filter on, up to 6",
  );
  assert.ok(!CS.passesFilters(gc, CS.buildFilters(plain, 4, { gc: 6 })));
  assert.ok(CS.passesFilters(gc, CS.buildFilters(plain, 5, { gc: 9 })));
  // fast mana: none up to Clash, 3 in High-Power
  const vault = slimOf({ name: "Mana Vault", typeLine: "Artifact", gameChanger: true });
  assert.ok(!CS.passesFilters(vault, f3), "Clash has room for a Game Changer, not fast mana");
  assert.ok(CS.passesFilters(vault, CS.buildFilters(plain, 4, { gc: 2, fast: 2 })));
  assert.ok(!CS.passesFilters(vault, CS.buildFilters(plain, 4, { gc: 3, fast: 3 })));
  assert.ok(
    !CS.passesFilters(mld, f3) &&
      !CS.passesFilters(mld, CS.buildFilters(plain, 4, {})) &&
      CS.passesFilters(mld, CS.buildFilters(plain, 5, {})),
    "mass land denial only in Unlimited",
  );
  assert.ok(
    CS.passesFilters(turn, f3) &&
      !CS.passesFilters(turn, CS.buildFilters(plain, 3, { extra: 1 })),
  );
  // cycle 92: brackets 1-3 all allow one extra-turn card (no intent to take more than one)
  assert.ok(CS.passesFilters(turn, CS.buildFilters(plain, 1, {})) && !CS.passesFilters(turn, CS.buildFilters(plain, 1, { extra: 1 })));
  assert.ok(
    CS.passesFilters(mld, plain),
    "the saved filters alone never hide mass land denial",
  );
});

test("cycle 47: the curve: buckets, EDHREC's panel scaled to the slots, and the stand-in", () => {
  assert.deepEqual([0, 1, 2, 3, 6, 9].map(CS.curveBucket), [0, 0, 1, 2, 5, 5]);
  const c = CS.curveTargets(
    {
      panels: {
        mana_curve: { 1: 4, 2: 13, 3: 14, 4: 8, 5: 9, 6: 7, 7: 3, 8: 2, 11: 1 },
      },
    },
    61,
  );
  assert.equal(c.from, "edhrec");
  assert.deepEqual(c.counts, [4, 13, 14, 8, 9, 13]);
  const half = CS.curveTargets(
    {
      panels: {
        mana_curve: { 1: 4, 2: 13, 3: 14, 4: 8, 5: 9, 6: 7, 7: 3, 8: 2, 11: 1 },
      },
    },
    30,
  );
  assert.equal(
    half.counts.reduce((a, b) => a + b, 0),
    30,
  );
  const d = CS.curveTargets(null, 62);
  assert.equal(d.from, "default");
  assert.deepEqual(d.counts, [9, 18, 15, 10, 5, 5]);
});

test("cycle 47: For your build alternates the biggest gap with Best's order, lands last", () => {
  const mk = (name, roles, land) => ({
    id: name,
    slim: slimOf({ name: name, typeLine: land ? "Land" : "Creature" }),
    roles: roles,
  });
  const ranked = [
    mk("A"),
    mk("B"),
    mk("L", {}, true),
    mk("W1", { wipes: true }),
    mk("R1", { ramp: true }),
    mk("C"),
    mk("W2", { wipes: true }),
  ];
  const byId = {};
  ranked.forEach((r) => (byId[r.id] = r.roles || {}));
  const q = CS.buildQueue(ranked, {
    roles: {
      ramp: 10,
      draw: 10,
      removal: 8,
      wipes: 0,
      tutors: 2,
      protection: 3,
    },
    targets: {
      ramp: 10,
      draw: 10,
      removal: 8,
      wipes: 3,
      tutors: 2,
      protection: 3,
    },
    rolesOf: (s) => byId[s.id],
  });
  assert.deepEqual(q, ["W1", "A", "W2", "B", "R1", "C", "L"]);
  const skipped = CS.buildQueue(ranked, {
    roles: { ramp: 10, draw: 10, removal: 8, wipes: 0, tutors: 2, protection: 3 },
    targets: { ramp: 10, draw: 10, removal: 8, wipes: 1, tutors: 2, protection: 3 },
    skip: (id) => id === "W1",
    rolesOf: (s) => byId[s.id],
  });
  assert.ok(skipped.indexOf("W1") === -1 && skipped[0] === "W2");
});

test("cycle 47: land values for a mana base and basics by the spells' symbols", () => {
  const land = (name, text, typeLine) =>
    slimOf({ name: name, text: text, typeLine: typeLine || "Land", cmc: 0 });
  const tower = land(
    "Command Tower",
    "{T}: Add one mana of any color in your commander's color identity.",
  );
  const tri = land(
    "Savai Triome",
    "({T}: Add {R}, {G}, or {W}.)\nSavai Triome enters tapped.\nCycling {3}",
    "Land \u2014 Mountain Forest Plains",
  );
  const shock = land(
    "Sacred Foundry",
    "({T}: Add {R} or {W}.)\nAs Sacred Foundry enters, you may pay 2 life. If you don't, it enters tapped.",
    "Land \u2014 Mountain Plains",
  );
  const wastes = land("Rogue's Passage", "{T}: Add {C}.\n{4}, {T}: Target creature can't be blocked this turn.");
  const off = land(
    "Breeding Pool",
    "({T}: Add {G} or {U}.)",
    "Land \u2014 Forest Island",
  );
  const mardu = ["W", "B", "R"];
  assert.ok(CS.landValue(tower, mardu) >= CS.LAND_BAR);
  assert.ok(CS.landValue(shock, mardu) > CS.landValue(wastes, mardu));
  assert.ok(
    CS.landValue(wastes, mardu) < CS.LAND_BAR,
    "a colorless land in three colors needs a reason",
  );
  assert.ok(CS.landValue(off, mardu) < 0);
  assert.ok(
    CS.landValue(wastes, ["R"], 80) >= CS.LAND_BAR,
    "a utility land that ties in earns a slot in mono-red",
  );
  assert.ok(
    CS.landValue(tri, ["R", "G", "W"]) < CS.landValue(shock, ["R", "W"]),
    "always tapped costs",
  );
  const spells = [
    slimOf({ name: "a", manaCost: "{W}{W}" }),
    slimOf({ name: "b", manaCost: "{B}" }),
    slimOf({ name: "c", manaCost: "{1}{W}" }),
  ];
  const b = CS.basicsFor(spells, mardu, 20);
  assert.equal(
    Object.values(b).reduce((x, y) => x + y, 0),
    20,
  );
  assert.ok(
    b.Plains > b.Swamp && b.Swamp >= 1 && !b.Mountain,
    JSON.stringify(b),
  );
  assert.deepEqual(CS.basicsFor(spells, [], 3), { Wastes: 3 });
  assert.deepEqual(CS.basicsFor([], [], 2, { Wastes: 5 }), { Wastes: 2 });
  assert.deepEqual(CS.basicsFor([slimOf({ name: "d", manaCost: "{G}{G}" })], ["G"], 4, { Forest: 9 }), { Forest: 4 });
  assert.deepEqual(CS.basicsFor(spells, mardu, 0), {});
});

test("cycle 47: Fill the rest finishes Zurgo from the commander alone, inside bracket 2", () => {
  const all = recScry.data.concat(deckScry.data || deckScry).map(CS.slimCard);
  const zurgo = all.find((s) => s.name === "Zurgo Stormrender");
  assert.ok(zurgo);
  const pool = all
    .filter((s) => s.id !== zurgo.id)
    .map((s) => ({ id: s.id, slim: s, rec: null }));
  const res = CS.fillBuild({
    deck: [zurgo],
    commander: zurgo.name,
    pool: pool,
    colors: zurgo.colorIdentity,
    bracket: 2,
    combos: [],
    page: {},
  });
  const basics = Object.values(res.basics).reduce((a, b) => a + b, 0);
  assert.equal(1 + res.adds.length + basics, 100, "exactly 100");
  const byId = {};
  all.forEach((s) => (byId[s.id] = s));
  const added = res.adds.map((a) => byId[a.id]);
  assert.equal(
    new Set(added.map((s) => CS.nameKey(s.name))).size,
    added.length,
    "one of each",
  );
  assert.ok(!added.some((s) => s.gameChanger), "no Game Changers in bracket 2");
  assert.ok(
    added.every((s) =>
      s.colorIdentity.every((c) => zurgo.colorIdentity.includes(c)),
    ),
    "inside Zurgo's colors",
  );
  Object.keys(res.basics).forEach((n) =>
    assert.ok(["Plains", "Swamp", "Mountain"].includes(n), n),
  );
  const jobs = new Set(res.adds.map((a) => a.job));
  ["ramp", "removal", "plan", "land"].forEach((j) => assert.ok(jobs.has(j), j));
  assert.ok(res.reads >= 3, "the deck is read again as it fills");
  const gcCard = pool.find((p) => p.slim.gameChanger && !/Land/.test(p.slim.frontType));
  assert.ok(gcCard, "the fixture has a Game Changer spell");
  const only = (bracket) => CS.fillBuild({ deck: [zurgo], commander: zurgo.name, pool: [gcCard], colors: zurgo.colorIdentity, bracket: bracket, page: {} });
  assert.ok(only(4).adds.some((a) => a.id === gcCard.id), "bracket 4 may take a Game Changer");
  assert.ok(!only(2).adds.some((a) => a.id === gcCard.id), "bracket 2 never does");
});

test("cycle 47: Fill lands alone, a combo over the bracket stays incomplete, and a refill for the same job", () => {
  const all = recScry.data.concat(deckScry.data || deckScry).map(CS.slimCard);
  const byName = {};
  all.forEach((s) => (byName[s.name] = s));
  const zurgo = byName["Zurgo Stormrender"];
  const spells = all
    .filter((s) => !/Land/.test(s.frontType) && s.id !== zurgo.id)
    .slice(0, 60);
  const deck = [zurgo].concat(spells);
  const pool = all
    .filter((s) => !deck.includes(s))
    .map((s) => ({ id: s.id, slim: s, rec: null }));
  const lands = CS.fillBuild({
    deck: deck,
    commander: zurgo.name,
    pool: pool,
    colors: zurgo.colorIdentity,
    bracket: 3,
    only: "lands",
    page: {},
  });
  assert.ok(lands.adds.every((a) => a.job === "land"));
  const total =
    deck.length +
    lands.adds.length +
    Object.values(lands.basics).reduce((a, b) => a + b, 0);
  assert.ok(total >= 92 && total <= 103, String(total));
  // a two-card combo tagged Ruthless (bracket 4) with one piece in the deck: the other piece stays out below bracket 4
  const piece = pool.find((p) => !/Land/.test(p.slim.frontType));
  const combos = [{ cards: [spells[0].name, piece.slim.name], bracket: "R" }];
  const small = [zurgo].concat(spells.slice(0, 40)); // room for more spells
  const top = (bracket) =>
    CS.fillBuild({
      deck: small,
      commander: zurgo.name,
      pool: [piece],
      colors: zurgo.colorIdentity,
      bracket: bracket,
      combos: combos,
      page: {},
    });
  assert.ok(
    !top(3).adds.some((a) => a.id === piece.id),
    "bracket 3 doesn't complete a Ruthless combo",
  );
  assert.ok(
    top(4).adds.some((a) => a.id === piece.id),
    "bracket 4 does",
  );
  const r = CS.refillBuild(
    {
      deck: deck,
      commander: zurgo.name,
      pool: pool,
      colors: zurgo.colorIdentity,
      bracket: 3,
      page: {},
    },
    "removal",
  );
  assert.ok(r && !deck.some((s) => s.id === r.id));
  assert.ok(r.job === "removal" || r.job === "plan");
});

test("cycle 47: build records: cs:build:<deck id>, checked when read, listed newest first", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  const id = CS.newBuildId("Zurgo Stormrender", 1765000000000);
  assert.ok(/^build-zurgo-stormrender-[0-9a-z]+$/.test(id), id);
  assert.ok(
    !/^zurgo-stormrender-[0-9a-f]{8}$/.test(id),
    "never taken for a pasted deck's save (carry-over)",
  );
  const rec = CS.newBuild(
    {
      commander: "Zurgo Stormrender",
      text: "1 Zurgo Stormrender",
      search: true,
      bracket: 2,
    },
    5,
  );
  rec.basics = { Plains: 7, Island: 0, "Sol Ring": 3, Swamp: 6.6 };
  rec.filled = [{ id: "x", job: "ramp" }, { id: 3 }, null];
  assert.ok(store.set(CS.buildKey(id), rec));
  assert.ok(mem.keys().includes("cs:build:" + id));
  const back = CS.cleanBuild(store.get(CS.buildKey(id), null));
  assert.deepEqual(back.basics, { Plains: 7, Swamp: 6 });
  assert.deepEqual(back.filled, [{ id: "x", job: "ramp" }]);
  assert.equal(back.bracket, 2);
  assert.deepEqual(CS.cleanBuild({ v: 3 }), { newer: true });
  // cycle 92: v2. A v1 record's bracket 4 (the old Optimized, no card limits) reads as 5 (Unlimited); 1-3 and 5 keep theirs
  assert.equal(rec.v, 2);
  assert.equal(back.v, 2);
  const v1 = (b) => CS.cleanBuild(Object.assign({}, rec, { v: 1, bracket: b }));
  assert.deepEqual([1, 2, 3, 4, 5].map((b) => v1(b).bracket), [1, 2, 3, 5, 5]);
  assert.equal(v1(4).v, 2, "written back as v2");
  assert.equal(CS.cleanBuild(Object.assign({}, rec, { v: 2, bracket: 4 })).bracket, 4, "a v2 record's 4 is High-Power");
  assert.equal(CS.cleanBuild(v1(4)).bracket, 5, "read again, it stays 5");
  assert.equal(CS.cleanBuild({ v: 0 }), null);
  assert.equal(CS.cleanBuild("x"), null);
  store.set(
    CS.buildKey("older"),
    CS.newBuild(
      { commander: "Zimone", text: "1 Zimone, Mystery Unraveler" },
      1,
    ),
  );
  store.set(CS.buildKey("blank"), CS.newBuild({ commander: "Kenrith" }, 9));
  assert.deepEqual(
    CS.savedBuilds(store).map((b) => b.id),
    [id, "older"],
    "newest first; one with no list can't be opened again",
  );
});

test("cycle 47: Copy whole deck with a build's basics; a build is a list under 90 cards", () => {
  const text = "1 Zurgo Stormrender\n1 Sol Ring\n2 Mountain (THB) 253";
  assert.equal(
    CS.updatedDeckText(text, {}, ["Swords to Plowshares"]),
    "1 Zurgo Stormrender\n1 Sol Ring\n2 Mountain (THB) 253\n1 Swords to Plowshares",
  );
  assert.equal(
    CS.updatedDeckText(text, {}, ["Swords to Plowshares"], {
      Mountain: 5,
      Plains: 3,
    }),
    "1 Zurgo Stormrender\n1 Sol Ring\n2 Mountain (THB) 253\n1 Swords to Plowshares\n5 Mountain\n3 Plains",
  );
  assert.ok(CS.isBuildList(CS.parseExport("1 Zurgo Stormrender").cards));
  assert.ok(
    !CS.isBuildList(parsed.cards),
    "the Zurgo list is a deck to tune",
  );
});

test("cycle 47: fundamentals: basics go to the colors the other lands make least of; color sources counted", () => {
  const land = (name, text, typeLine) => slimOf({ name: name, text: text, typeLine: typeLine || "Land", cmc: 0 });
  const spells = [slimOf({ name: "w", manaCost: "{W}{W}" }), slimOf({ name: "b", manaCost: "{B}{B}" })];
  // eight lands that make white already: basics go to black first
  const whites = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => land("White land " + i, "{T}: Add {W}."));
  const b = CS.basicsFor(spells.concat(whites), ["W", "B"], 10);
  // Imported sources and basics already added to the draft have identical effects.
  const existing = Object.freeze({ Plains: 8 });
  assert.deepEqual(CS.basicsFor(spells, ["W", "B"], 10, existing), { Plains: 1, Swamp: 9 });
  assert.deepEqual(CS.basicsFor(spells.concat(whites.slice(0, 4)), ["W", "B"], 10, { Plains: 4 }), b);
  assert.ok(b.Swamp > (b.Plains || 0), JSON.stringify(b));
  assert.equal(Object.values(b).reduce((x, y) => x + y, 0), 10);
  const cs = CS.colorSources(spells.concat(whites, [land("Godless Shrine", "({T}: Add {W} or {B}.)", "Land \u2014 Plains Swamp")]), { Swamp: 3 }, ["W", "B"]);
  assert.deepEqual(cs.sources, { W: 9, B: 4 });
  assert.equal(cs.lands, 12);
  assert.equal(cs.share.W, 0.5);
});

test("cycle 47: the game plan: finishers read by the deck's route, and For your build deals what the plan lacks", () => {
  const all = recScry.data.concat(deckScry.data || deckScry).map(CS.slimCard);
  const byName = {};
  all.forEach((s) => (byName[s.name] = s));
  const zurgo = byName["Zurgo Stormrender"];
  const prof = CS.deckProfile([zurgo], zurgo.name);
  const fin = all.filter((s) => CS.isFinisher(s, prof)).map((s) => s.name);
  assert.ok(fin.length >= 3, "Zurgo's pool has finishers: " + fin.slice(0, 5).join(", "));
  assert.ok(!CS.isFinisher(byName["Sol Ring"] || all.find((s) => /Land/.test(s.frontType)), prof));
  const mk = (name, roles) => ({ id: name, slim: slimOf({ name: name, typeLine: "Creature" }), roles: roles });
  const ranked = [mk("A"), mk("B"), mk("Win1", { win: true }), mk("C")];
  const byId = {};
  ranked.forEach((r) => (byId[r.id] = r.roles || {}));
  const full = { ramp: 10, draw: 10, removal: 8, wipes: 3, tutors: 2, protection: 3 };
  const q = CS.buildQueue(ranked, { roles: full, targets: full, extra: [{ key: "win", target: 2, have: 0 }], rolesOf: (s) => byId[s.id] });
  assert.equal(q[0], "Win1", "a build with no way to win is dealt a finisher first");
  const q2 = CS.buildQueue(ranked, { roles: full, targets: full, extra: [{ key: "win", target: 2, have: 2 }], rolesOf: (s) => byId[s.id] });
  assert.equal(q2[0], "A", "with two ways to win, Best's order");
});

test("cycle 47 review: a search build never takes over a pasted one-card list's save, and a finished build pasted back finds its swipes", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  const one = CS.parseExport("1 Zurgo Stormrender").cards;
  const keys1 = CS.deckKeys(one);
  const pastedId = CS.deckId("Zurgo Stormrender", one);
  let old = CS.newDeckState("Zurgo Stormrender", 1, keys1);
  old = CS.decide(old, "sol", "add", 2);
  CS.saveDeckState(store, pastedId, old);
  const buildId = CS.newBuildId("Zurgo Stormrender", 1765000000000);
  // Start over on the search build clears its own save only (M1)
  const plan = CS.startOverPlan(store, "zurgo-stormrender", buildId, keys1, CS.newDeckState("Zurgo Stormrender", 3, keys1));
  assert.deepEqual(plan.keys, []);
  const planPasted = CS.startOverPlan(store, "zurgo-stormrender", pastedId, keys1, old);
  assert.deepEqual(planPasted.keys, [CS.deckKey(pastedId)]);
  // the build, its picks named in the record (S2)
  let st = CS.newDeckState("Zurgo Stormrender", 4, keys1);
  const picks = ["Sol Ring", "Arcane Signet", "Swords to Plowshares", "Skullclamp", "Blood Artist", "Zulaport Cutthroat", "Viscera Seer", "Mentor of the Meek", "Path to Exile", "Lightning Greaves"];
  picks.forEach((n, i) => (st = CS.decide(st, "id" + i, "add", 5 + i)));
  CS.saveDeckState(store, buildId, st);
  const rec = CS.newBuild({ commander: "Zurgo Stormrender", text: "1 Zurgo Stormrender", search: true }, 9);
  rec.names = picks.map(CS.nameKey);
  store.set(CS.buildKey(buildId), rec);
  assert.deepEqual(CS.cleanBuild(store.get(CS.buildKey(buildId), null)).names, picks.map(CS.nameKey));
  const finished = CS.parseExport(["Zurgo Stormrender"].concat(picks, ["Mountain"]).map((n) => "1 " + n).join("\n")).cards;
  const found = CS.findBuildSource(store, "Zurgo Stormrender", CS.deckKeys(finished));
  assert.ok(found && found.id === buildId && found.key === CS.deckKey(buildId), JSON.stringify(found && found.id));
  assert.equal(CS.findBuildSource(store, "Zimone, Mystery Unraveler", CS.deckKeys(finished)), null, "never another commander's build");
  const unrelated = CS.parseExport("1 Zurgo Stormrender\n1 Lightning Bolt\n1 Shock\n1 Opt\n1 Ponder\n1 Brainstorm\n1 Duress").cards;
  assert.equal(CS.findBuildSource(store, "Zurgo Stormrender", CS.deckKeys(unrelated)), null, "below 60% shared");
  // repeat review note 1: a build with only a few picks is never found by a one-card paste
  const thinId = CS.newBuildId("Zurgo Stormrender", 1765000999000);
  let thin = CS.newDeckState("Zurgo Stormrender", 4, keys1);
  thin = CS.decide(thin, "x1", "skip", 5);
  CS.saveDeckState(store, thinId, thin);
  store.set(CS.buildKey(thinId), CS.newBuild({ commander: "Zurgo Stormrender", text: "1 Zurgo Stormrender", search: true }, 9));
  const again = CS.findBuildSource(store, "Zurgo Stormrender", keys1);
  assert.ok(!again || again.id !== thinId, "an empty build is not a one-card paste coming back");
});

// ---------------------------------------------------------------- cycle 48: the Voltron sweep
const c48 = (name, type, text, extra) => sc25(name, type, text, 3, extra);
const c48many = (prefix, n, type, text) => Array.from({ length: n }, (_, i) => c48(prefix + " " + i, type, text));
const c48plan = (deck, cmdName) => {
  const prof = CS.deckProfile(deck, cmdName);
  const r = prof.route || {};
  return { prof, r, plan: r.kind ? [r.kind].concat(r.also || []) : [] };
};

test("cycle 48: a commander that grows itself wins by commander damage, but it isn't Voltron and isn't sold gear", () => {
  const cmd = c48("Karlov of the Ghost Council", "Legendary Creature \u2014 Spirit Advisor", "Whenever you gain life, put two +1/+1 counters on Karlov.", { power: 2, toughness: 2 });
  const blade = c48("Plain Blade", "Artifact \u2014 Equipment", "Equipped creature gets +2/+2.\nEquip {2}");
  const deck = [cmd, blade].concat(c48many("Lifelinker", 30, "Creature \u2014 Cleric", "Lifelink\nWhenever this creature attacks, you gain 1 life."), c48many("Shield", 5, "Instant", "Target creature you control gains hexproof and indestructible until end of turn."));
  const { prof, r, plan } = c48plan(deck, cmd.name);
  assert.ok(plan.includes("voltron"), JSON.stringify(r.scores));
  assert.equal(r.suit, "self");
  assert.equal(CS.planWord("voltron", r), "commander damage (it grows itself)");
  assert.equal(CS.planWord("voltron", r, true), "a commander that grows itself, for commander damage");
  assert.ok(!/Voltron/.test(CS.planShort(r)), CS.planShort(r));
  const syn = CS.deckSynergy(prof, deck);
  assert.ok(!CS.gamePlanLines(syn.game, 0).some((l) => /Voltron/.test(l)), CS.gamePlanLines(syn.game, 0).join(" | "));
  assert.ok(!prof.commander.wants.gear, "no suit-up wants for a commander that grows itself");
  const bt = prof.cards.find((c) => c.name === "Plain Blade");
  assert.notEqual(CS.planJobFor(bt, blade, prof), "voltron");
});

test("cycle 48: Voltron is Equipment and Auras on one creature; goad Auras go on opponents' creatures and don't count", () => {
  const cmd = c48("Test Champion", "Legendary Creature \u2014 Human Warrior", "Whenever Test Champion deals combat damage to a player, draw a card.", { power: 3, toughness: 3 });
  const team = c48many("Squire", 10, "Creature \u2014 Human", "Vigilance");
  const suits = c48many("Battle Aura", 8, "Enchantment \u2014 Aura", "Enchant creature\nEnchanted creature gets +2/+2 and has trample.");
  const goads = c48many("Spite Aura", 8, "Enchantment \u2014 Aura", "Enchant creature\nEnchanted creature gets +2/+2 and is goaded. (It attacks each combat if able and attacks a player other than you if able.)");
  const a = c48plan([cmd].concat(team, suits), cmd.name);
  assert.equal(a.r.kind, "voltron");
  assert.equal(a.r.suit, "gear");
  assert.equal(CS.planWord("voltron", a.r), "commander damage (Voltron)");
  assert.match(CS.planWord("voltron", a.r, true), /^Voltron \(one creature suited up with Equipment and Auras\)$/);
  const b = c48plan([cmd].concat(team, goads), cmd.name);
  assert.ok(!b.plan.includes("voltron"), b.plan.join("+"));
});

test("cycle 48: Equipment spread over a big team isn't Voltron unless the commander keeps one creature alive", () => {
  const gear = c48many("Team Sword", 8, "Artifact \u2014 Equipment", "Equipped creature gets +2/+2 and has trample.\nEquip {2}");
  const team = c48many("Soldier", 30, "Creature \u2014 Human Soldier", "Vigilance");
  const leader = c48("Test Marshal", "Legendary Creature \u2014 Human Soldier", "Whenever another creature you control enters, it gains haste until end of turn.", { power: 2, toughness: 2 });
  const wide = c48plan([leader].concat(team, gear), leader.name);
  assert.ok(!wide.plan.includes("voltron"), wide.plan.join("+"));
  const guard = c48("Test Warden", "Legendary Creature \u2014 Cat Cleric", "{1}{W}: Target creature you control gains protection from the color of your choice until end of turn.", { power: 2, toughness: 2 });
  const kept = c48plan([guard].concat(team, gear), guard.name);
  assert.equal(kept.r.kind, "voltron", kept.plan.join("+"));
  assert.equal(kept.r.suit, "gear");
});

test("cycle 48: a deck carried by pump spells wins by commander damage and says pump spells, not Voltron", () => {
  const cmd = c48("Test Paladin", "Legendary Creature \u2014 Human Knight", "Whenever you cast a spell that targets Test Paladin, Test Paladin gains double strike until end of turn.", { power: 3, toughness: 3 });
  const pumps = c48many("Surge", 10, "Instant", "Target creature you control gets +3/+3 and gains trample until end of turn.");
  const gear = c48many("Pike", 2, "Artifact \u2014 Equipment", "Equipped creature gets +1/+1.\nEquip {1}");
  const team = c48many("Page", 12, "Creature \u2014 Human", "Vigilance");
  const deck = [cmd].concat(pumps, gear, team);
  const { prof, r } = c48plan(deck, cmd.name);
  assert.equal(r.kind, "voltron", JSON.stringify(r));
  assert.equal(r.suit, "pump");
  assert.equal(CS.planWord("voltron", r), "commander damage (pump spells)");
  const syn = CS.deckSynergy(prof, deck);
  const w = syn.game.wins.find((x) => x.commander);
  assert.match(w.why, /^commander damage, pumped by 10 spells that target it and 2 Equipment and Auras$/);
  const f = CS.fitScore(pumps[0], prof);
  assert.ok(f.reasons.some((x) => /^Pumps Test Paladin \u00b7 commander damage$/.test(x)), f.reasons.join(" | "));
});

test("cycle 48: a commander that pays off spells targeting it by name wants pump spells (the ~ word-boundary fix)", () => {
  const zada = c48("Zada, Hedron Grinder", "Legendary Creature \u2014 Goblin Ally", "Whenever you cast an instant or sorcery spell that targets only Zada, Hedron Grinder, copy that spell for each other creature you control that the spell could target. Each copy targets a different one of those creatures.");
  assert.equal(CS.cardTraits(zada).wants.heroic, true);
  const knight = c48("Test Paladin", "Legendary Creature \u2014 Human Knight", "Whenever you cast a spell that targets Test Paladin, Test Paladin gains double strike until end of turn.");
  assert.equal(CS.cardTraits(knight).wants.heroic, true);
  // Zada's pump spells go to the whole team, so a Zada deck full of them isn't a commander-damage plan
  const zadaDeck = [zada].concat(c48many("Zap", 12, "Instant", "Target creature you control gets +2/+0 and gains haste until end of turn."), c48many("Goblin", 20, "Creature \u2014 Goblin", "Haste"));
  assert.ok(!c48plan(zadaDeck, zada.name).plan.includes("voltron"), c48plan(zadaDeck, zada.name).plan.join("+"));
});

// ---------------------------------------------------------------- cycle 49: the terminology audit
test("cycle 49: aristocrats needs both sides, sacrifice outlets and death payoffs (Playgroup's definition)", () => {
  const cmd = c48("Test Baron", "Legendary Creature \u2014 Human Noble", "Vigilance", { power: 2, toughness: 2 });
  const outlets = c48many("Altar", 8, "Artifact", "Sacrifice a creature: Add {C}.");
  const pays = (n) => c48many("Mourner", n, "Creature \u2014 Human Cleric", "Whenever another creature you control dies, each opponent loses 1 life and you gain 1 life.");
  const fodder = c48many("Peasant", 10, "Creature \u2014 Human Peasant", "When this creature dies, create a 1/1 white Spirit creature token with flying.");
  const full = c48plan([cmd].concat(outlets, pays(8), fodder), cmd.name);
  assert.ok(full.plan.includes("aristocrats"), full.plan.join("+") + " " + JSON.stringify(full.r.scores));
  const thin = c48plan([cmd].concat(outlets, pays(2), fodder), cmd.name);
  assert.ok(!thin.plan.includes("aristocrats"), thin.plan.join("+"));
  assert.match(CS.ROUTE_WORDS.aristocrats, /sacrificing creatures for death-trigger payoffs/);
});

test("cycle 49: life gain is a plan only with cards that pay it off", () => {
  const cmd = c48("Test Abbess", "Legendary Creature \u2014 Human Cleric", "Vigilance", { power: 2, toughness: 2 });
  const linkers = c48many("Lifelinker", 14, "Creature \u2014 Human Cleric", "Lifelink");
  const pays = c48many("Celebrant", 6, "Creature \u2014 Human Cleric", "Whenever you gain life, each opponent loses 1 life.");
  const without = c48plan([cmd].concat(linkers, pays.slice(0, 1)), cmd.name);
  assert.ok(!without.plan.includes("lifegain"), without.plan.join("+"));
  const withPay = c48plan([cmd].concat(linkers, pays), cmd.name);
  assert.ok(withPay.plan.includes("lifegain"), withPay.plan.join("+") + " " + JSON.stringify(withPay.r.scores));
});

test("cycle 49: going wide takes 8+ cards that make creatures or tokens, unless the commander makes or wants them", () => {
  const cmd = c48("Test Reeve", "Legendary Creature \u2014 Human Advisor", "Vigilance", { power: 2, toughness: 2 });
  const makers = (n) => c48many("Muster", n, "Sorcery", "Create two 1/1 white Soldier creature tokens.");
  const anthems = c48many("Banner", 4, "Enchantment", "Creatures you control get +1/+1.");
  const few = c48plan([cmd].concat(makers(5), anthems, c48many("Guard", 12, "Creature \u2014 Human Soldier", "Vigilance")), cmd.name);
  assert.ok(!few.plan.includes("go-wide"), few.plan.join("+"));
  const many = c48plan([cmd].concat(makers(12), anthems, c48many("Guard", 12, "Creature \u2014 Human Soldier", "Vigilance")), cmd.name);
  assert.ok(many.plan.includes("go-wide"), many.plan.join("+") + " " + JSON.stringify(many.r.scores));
});

test("cycle 49: plan names say what the community means by them", () => {
  assert.match(CS.ROUTE_WORDS.blink, /^blink \(exiling and returning creatures to reuse their enter effects\)$/);
  assert.ok(!/big mana/.test(CS.ROUTE_WORDS.big), "the big plan measures big creatures, not ramp");
  assert.ok(!/\bfight/.test(CS.PLAN_WORDS.fights), "fight is a card mechanic (Prey Upon); goaded creatures attack");
  assert.match(CS.ROUTE_WORDS["go-wide"], /many small creatures and tokens for one big attack/);
});

// ------------------------------------------------------------- cycle 52: Your decks

test("cycle 52: Your decks keeps pasted decks, opened last first, ten at most", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  const rec = (commander, text, size, t) => CS.newRecent({ commander, text, size }, t);
  assert.ok(CS.rememberDeck(store, "zurgo-a", rec("Zurgo Stormrender", exportText, 100, 10)));
  assert.ok(mem.keys().includes("cs:recent:zurgo-a"));
  const back = CS.savedRecents(store);
  assert.deepEqual(back.map((e) => [e.id, e.rec.commander, e.rec.size, e.rec.opened]), [["zurgo-a", "Zurgo Stormrender", 100, 10]]);
  assert.equal(back[0].rec.text, exportText);
  // an edited version of a list that was never swiped (90%+ shared) replaces it
  const cut = exportText.split("\n").filter((l) => !/Sol Ring/.test(l)).join("\n");
  assert.ok(CS.rememberDeck(store, "zurgo-b", rec("Zurgo Stormrender", cut, 99, 20)));
  assert.deepEqual(CS.savedRecents(store).map((e) => e.id), ["zurgo-b"]);
  // the same list read with another commander replaces it too (line endings and a last newline don't matter)
  assert.ok(CS.rememberDeck(store, "other-b", rec("Other Legend", cut.replace(/\n/g, "\r\n") + "\r\n", 99, 30)));
  assert.deepEqual(CS.savedRecents(store).map((e) => e.id), ["other-b"]);
  // other decks stay alongside; past ten, the oldest go
  const small = (i) => "1 Card A\n1 Card B\n1 Extra " + i;
  for (let i = 0; i < 11; i++) assert.ok(CS.rememberDeck(store, "d" + i, rec("Legend " + i, small(i), 3, 100 + i)));
  const ids = CS.savedRecents(store).map((e) => e.id);
  assert.equal(ids.length, CS.RECENT_MAX);
  assert.deepEqual(ids.slice(0, 2), ["d10", "d9"]);
  assert.ok(!ids.includes("other-b") && !ids.includes("d0"), ids.join(","));
  // opening one again moves it to the top
  assert.ok(CS.rememberDeck(store, "d3", rec("Legend 3", small(3), 3, 500)));
  assert.equal(CS.savedRecents(store)[0].id, "d3");
  assert.equal(CS.savedRecents(store).length, CS.RECENT_MAX);
});

test("cycle 52 (review M1): two decks for one commander stay listed, unless the older is an unswiped near-copy", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  const rec = (text, t) => CS.newRecent({ commander: "Zurgo Stormrender", text, size: 100 }, t);
  const lines = exportText.split("\n").filter((l) => l.trim());
  // a second Zurgo deck sharing about two thirds of the cards (a precon and its upgrade)
  const other = lines.slice(0, 66).concat(Array.from({ length: 34 }, (_, i) => "1 Upgrade Card " + i)).join("\n");
  assert.ok(CS.rememberDeck(store, "zurgo-a", rec(exportText, 1)));
  assert.ok(CS.rememberDeck(store, "zurgo-b", rec(other, 2)));
  assert.ok(CS.rememberDeck(store, "zurgo-a", rec(exportText, 3)));
  assert.deepEqual(CS.savedRecents(store).map((e) => e.id), ["zurgo-a", "zurgo-b"], "neither pushes the other off");
  // a near-copy (one card changed) of a deck that HAS swipes stays too: it leaves only once the carry is final
  assert.ok(CS.saveDeckState(store, "zurgo-a", CS.decide(CS.newDeckState("Zurgo Stormrender"), "x", "add", 9)));
  const edited = lines.filter((l) => !/Sol Ring/.test(l)).join("\n");
  assert.ok(CS.rememberDeck(store, "zurgo-c", rec(edited, 4)));
  assert.deepEqual(CS.savedRecents(store).map((e) => e.id), ["zurgo-c", "zurgo-a", "zurgo-b"]);
  assert.ok(CS.forgetDeck(store, "zurgo-a")); // what the page does once the carried-over swipes are kept (noteChange)
  assert.deepEqual(CS.savedRecents(store).map((e) => e.id), ["zurgo-c", "zurgo-b"]);
});

test("cycle 52 (review note 2): full storage makes room first; unusable entries are cleared", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  for (let i = 0; i < CS.RECENT_MAX; i++)
    assert.ok(CS.rememberDeck(store, "d" + i, CS.newRecent({ commander: "Legend " + i, text: "1 Card " + i }, 10 + i)));
  mem.setItem("cs:recent:junk", '{"v":1,"commander":"","text":"1 Sol Ring"}');
  mem.setItem("cs:recent:later", '{"v":7,"what":"a newer page"}');
  // a storage that refuses the next write while it holds ten entries
  const set = mem.setItem;
  mem.setItem = (k, v) => {
    if (k.indexOf("cs:recent:") === 0 && mem.keys().filter((x) => x.indexOf("cs:recent:d") === 0).length >= CS.RECENT_MAX)
      throw new Error("QuotaExceededError");
    set(k, v);
  };
  assert.ok(CS.rememberDeck(store, "new", CS.newRecent({ commander: "New Legend", text: "1 New Card" }, 99)));
  const ids = CS.savedRecents(store).map((e) => e.id);
  assert.equal(ids[0], "new");
  assert.ok(!ids.includes("d0") && ids.length <= CS.RECENT_MAX, ids.join(","));
  assert.ok(!mem.keys().includes("cs:recent:junk"), "an unusable entry is cleared");
  assert.ok(mem.keys().includes("cs:recent:later"), "a newer page's entry stays");
});

test("cycle 52: Remove takes a deck off Your decks and leaves its swipes", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  const deckId = CS.deckId("Zurgo Stormrender", parsed.cards);
  assert.ok(CS.saveDeckState(store, deckId, CS.decide(CS.newDeckState("Zurgo Stormrender"), "a", "add", 9)));
  assert.ok(CS.rememberDeck(store, deckId, CS.newRecent({ commander: "Zurgo Stormrender", text: exportText, size: 100 }, 5)));
  assert.ok(CS.forgetDeck(store, deckId));
  assert.deepEqual(CS.savedRecents(store), []);
  assert.ok(mem.keys().includes("cs:deck2:" + deckId), "the swipes stay saved");
  assert.ok(CS.readDeckState(store, deckId));
});

test("cycle 52: Your decks never changes a newer page's entry and skips unusable ones", () => {
  const mem = memoryStorage();
  const store = CS.makeStore(mem);
  const newer = { v: 2, commander: "Zurgo Stormrender", text: exportText, opened: 1, extra: "kept" };
  assert.ok(store.set(CS.recentKey("future"), newer));
  assert.deepEqual(CS.cleanRecent(newer), { newer: true });
  assert.equal(CS.rememberDeck(store, "future", CS.newRecent({ commander: "Zurgo Stormrender", text: "1 Sol Ring" }, 9)), false);
  assert.equal(CS.forgetDeck(store, "future"), false);
  // the same list and a full list don't remove it either
  for (let i = 0; i < 12; i++) CS.rememberDeck(store, "n" + i, CS.newRecent({ commander: "L", text: exportText.slice(0, 50) + i }, 10 + i));
  CS.rememberDeck(store, "same", CS.newRecent({ commander: "Zurgo Stormrender", text: exportText }, 99));
  assert.deepEqual(store.get(CS.recentKey("future"), null), newer);
  assert.ok(!CS.savedRecents(store).some((e) => e.id === "future"), "a newer page's entry isn't listed");
  // unusable entries are left out of the list
  assert.equal(CS.cleanRecent({ v: 1, commander: "", text: "1 Sol Ring" }), null);
  assert.equal(CS.cleanRecent({ v: 1, commander: "X", text: "   " }), null);
  assert.equal(CS.cleanRecent({ v: 1, commander: "X", text: "x".repeat(CS.RECENT_TEXT_MAX + 1) }), null);
  assert.equal(CS.cleanRecent({ v: 0, commander: "X", text: "1 Sol Ring" }), null);
  assert.equal(CS.cleanRecent([1]), null);
  assert.deepEqual(CS.cleanRecent({ v: 1, commander: "X", text: "1 Sol Ring", size: -3, opened: "x", partner: 4 }), {
    v: 1, commander: "X", partner: "", text: "1 Sol Ring", size: 0, opened: 0,
  });
  // too long or empty lists aren't saved
  assert.equal(CS.rememberDeck(store, "big", CS.newRecent({ commander: "X", text: "x".repeat(CS.RECENT_TEXT_MAX + 1) }, 1)), false);
  assert.equal(CS.rememberDeck(store, "empty", CS.newRecent({ commander: "X", text: " " }, 1)), false);
});

test("cycle 52: Your decks works without storage (nothing saved, nothing thrown)", () => {
  const missing = CS.makeStore(null);
  assert.equal(CS.rememberDeck(missing, "a", CS.newRecent({ commander: "X", text: "1 Sol Ring" }, 1)), false);
  assert.deepEqual(CS.savedRecents(missing), []);
  assert.equal(CS.forgetDeck(missing, "a"), false);
  const throwing = CS.makeStore({
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("full"); },
    removeItem() { throw new Error("blocked"); },
    key() { throw new Error("blocked"); },
    get length() { throw new Error("blocked"); },
  });
  assert.equal(CS.rememberDeck(throwing, "a", CS.newRecent({ commander: "X", text: "1 Sol Ring" }, 1)), false);
  assert.deepEqual(CS.savedRecents(throwing), []);
  assert.equal(CS.forgetDeck(throwing, "a"), false);
});

// cycle 55 (stage 1, the interaction pilot): data/axes.json's compact strings, the meter rows, tags and the swipe log
const AXES_SAMPLE = {
  v: 1,
  cards: {
    counterspell: "a50 s o r",
    "swords to plowshares": "700 c o r",
    "wrath of god": "a00 c a h",
    "cyclonic rift": "a00 acep x r",
    "beast within": "a00 acelp o r",
    reanimate: "00a - - -",
    "eternal witness": "008 - - -",
    "teferi's protection": "0a0 - - r",
    "ghostly prison": "060 - - w",
    "weak card": "300 c o h",
  },
};

test("cycle 55: card axes decode from data/axes.json and are off without it", () => {
  assert.equal(CS.setCardAxes(null), false);
  assert.equal(CS.cardAxes("Counterspell"), null);
  assert.equal(CS.interactionCounts([{ name: "Counterspell" }], null), null);
  assert.equal(CS.setCardAxes({ v: 3, cards: {} }), false); // a newer format isn't read
  assert.equal(CS.setCardAxes(AXES_SAMPLE), true);
  assert.deepEqual(CS.cardAxes("Counterspell"), {
    answers: 1,
    protection: 0.5,
    recursion: 0,
    mana: 0,
    cardflow: 0,
    bodies: 0,
    pump: 0,
    reach: ["stack"],
    scope: "one",
    timing: "response",
  }); // a v 1 file: the cycle 56 axes read 0
  assert.deepEqual(CS.cardAxes("Cyclonic Rift").reach, ["artifact", "creature", "enchantment", "planeswalker"]);
  assert.equal(CS.cardAxes("Cyclonic Rift").scope, "one-sided all");
  assert.equal(CS.cardAxes("Ghostly Prison").timing, "always");
  assert.equal(CS.cardAxes("Reanimate").recursion, 1);
  assert.equal(CS.cardAxes("Not A Card"), null);
  CS.setCardAxes(null);
});

// cycle 56 (swipe log part 2): cs:deck2 v2's optional ctx keeps where each swipe was made
test("cycle 56: a swipe keeps its pile, place and sort; undo, clear and a swipe without one drop it", () => {
  let s = CS.newDeckState("Zurgo", 1, ["sol ring"]);
  s = CS.decide(s, "a", "add", 2, { pile: "edhrec", pos: 3, shown: 1, sort: "rec" });
  s = CS.decide(s, "b", "skip", 3, { pile: "role:ramp", pos: 1 });
  s = CS.decide(s, "c", "maybe", 4, { pile: "", pos: 2 }); // bad: none kept
  assert.deepEqual(s.ctx, { a: { pile: "edhrec", pos: 3, shown: 1, sort: "rec" }, b: { pile: "role:ramp", pos: 1 } });
  assert.deepEqual(CS.undo(CS.decide(s, "d", "add", 5, { pile: "fit", pos: 9 }), 6).state.ctx, s.ctx);
  assert.deepEqual(Object.keys(CS.clearDecision(s, "a", 7).ctx), ["b"]);
  assert.deepEqual(CS.decide(s, "a", "skip", 8).ctx.a, s.ctx.a, "moved on a list (no place): the swipe's place stays");
  assert.deepEqual(CS.decide(s, "a", "skip", 8, { pile: "fit", pos: 2 }).ctx.a, { pile: "fit", pos: 2 }, "swiped again: the new place");
  // limits: pos and shown whole numbers 1-100000, pile up to 80 characters, sort up to 20
  const lim = (w) => CS.decide(CS.newDeckState("Z"), "x", "add", 1, w).ctx.x;
  assert.deepEqual(lim({ pile: "p", pos: 100000, shown: 100000 }), { pile: "p", pos: 100000, shown: 100000 });
  assert.equal(lim({ pile: "p", pos: 100001 }), undefined);
  assert.equal(lim({ pile: "x".repeat(81), pos: 1 }), undefined);
  assert.deepEqual(lim({ pile: "x".repeat(80), pos: 1, shown: 0, sort: "y".repeat(21) }), { pile: "x".repeat(80), pos: 1 });
  const log = JSON.parse(CS.swipeLog(s, { nameOf: () => "" }));
  assert.deepEqual(log.swipes.map((x) => [x.id, x.pile, x.pos, x.shown, x.sort]), [
    ["a", "edhrec", 3, 1, "rec"],
    ["b", "role:ramp", 1, null, null],
    ["c", null, null, null, null],
  ]);
  // a saved ctx reads back cleaned: places only for decided cards, bad entries dropped
  const m = CS.migrateDeckState({
    v: 2,
    commander: "Z",
    decisions: { a: "add", b: "skip", c: "add" },
    history: ["a", "b", "c"],
    ctx: { a: { pile: "edhrec", pos: 2, sort: "fit" }, b: { pile: "x", pos: 0 }, c: { pile: "x", pos: 1.5 }, gone: { pile: "x", pos: 1 } },
  });
  assert.deepEqual(m.ctx, { a: { pile: "edhrec", pos: 2, sort: "fit" } });
  assert.deepEqual(CS.migrateDeckState({ v: 2, decisions: {}, history: [], ctx: [1] }).ctx, {});
  assert.equal(CS.migrateDeckState({ v: 3, decisions: {}, history: [] }), null);
  assert.deepEqual(CS.migrateDeckState({ v: 1, decisions: { a: "add" }, history: [], ctx: { a: { pile: "x", pos: 1 } } }).ctx, {}, "v1 never had places");
  // a v2 save from before cycle 56 reads with no places and keeps everything else
  const v2 = CS.migrateDeckState({ v: 2, commander: "Z", cards: ["a"], decisions: { x: "add" }, history: ["x"], cuts: { "Sol Ring": 1 }, removed: ["r"], updated: 9 });
  assert.equal(v2.v, 2);
  assert.deepEqual(v2.ctx, {});
  assert.deepEqual([v2.cards, v2.cuts, v2.removed, v2.updated], [["a"], { "Sol Ring": 1 }, ["r"], 9]);
  // the carried save of an edited deck keeps the places
  assert.deepEqual(CS.carryOver(s, ["sol ring", "opt"], [{ name: "Sol Ring" }, { name: "Opt" }], 10).ctx, s.ctx);
});

// cycle 56 (stage 2): v 2 strings carry seven digits; wants, haves and the need match
const AXES_V2 = {
  v: 2,
  cards: {
    "swords to plowshares": "7000000 c o r",
    "sol ring": "000a000 - - -",
    "arcane signet": "0009000 - - -",
    "harmonize": "0000a00 - - -",
    "llanowar elves": "0007030 - - -",
    "beast within": "a000000 acelp o r",
    "big beater": "000002a - - -",
  },
};
const WANTS_SAMPLE = {
  v: 1,
  axes: ["answers", "protection", "recursion", "mana", "cardflow", "bodies", "pump"],
  plans: {
    "go-wide": { answers: 8, protection: 3, recursion: 2, mana: 10, cardflow: 9, bodies: 20, pump: 4 },
    combo: { answers: 6, protection: 6, recursion: 4, mana: 14, cardflow: 14, bodies: 6, pump: 1 },
  },
  all: { answers: 8, protection: 4, recursion: 3, mana: 11, cardflow: 10, bodies: 12, pump: 3 },
};

test("cycle 56: v 2 card axes, plan wants and a deck's gaps", () => {
  assert.equal(CS.setCardAxes(AXES_V2), true);
  const so = CS.cardAxes("Sol Ring");
  assert.equal(so.mana, 1);
  assert.equal(so.answers, 0);
  assert.equal(CS.cardAxes("Llanowar Elves").bodies, 0.3);
  assert.equal(CS.setPlanWants({ v: 2, plans: {}, all: {} }), false);
  assert.equal(CS.planWants({ kind: "combo" }), null);
  assert.equal(CS.setPlanWants(WANTS_SAMPLE), true);
  assert.equal(CS.planWants({ kind: "combo" }).mana, 14);
  // main plan twice, the other once: (2 x 14 + 10) / 3
  assert.ok(Math.abs(CS.planWants({ kind: "combo", also: ["go-wide"] }).mana - 38 / 3) < 1e-9);
  assert.equal(CS.planWants({ kind: "unknown-plan" }).mana, 11); // falls back to all decks
  const deck = [{ name: "Sol Ring" }, { name: "Arcane Signet", copies: 1 }, { name: "Swords to Plowshares" }, { name: "Cmdr" }];
  const needs = CS.deckNeeds(deck, { kind: "go-wide" }, (s) => s.name === "Cmdr", null);
  assert.ok(Math.abs(needs.has.mana - 1.9) < 1e-9);
  assert.equal(needs.want.answers, 8);
  // commander wants blend half and half
  const blend = CS.deckNeeds(deck, { kind: "go-wide" }, null, { answers: 2, protection: 1, recursion: 0, mana: 20, cardflow: 9, bodies: 20, pump: 4 });
  assert.equal(blend.want.answers, 5);
  assert.equal(blend.want.mana, 15);
  CS.setPlanWants(null);
  CS.setCardAxes(null);
});

test("cycle 56: the need match favours what the deck is short on, less as the gap closes", () => {
  CS.setCardAxes(AXES_V2);
  CS.setPlanWants(WANTS_SAMPLE);
  const needs = { want: { answers: 8, protection: 0, recursion: 0, mana: 10, cardflow: 10, bodies: 0, pump: 0 }, has: { answers: 1, protection: 0, recursion: 0, mana: 9.5, cardflow: 2, bodies: 0, pump: 0 } };
  const bw = CS.needScore({ name: "Beast Within" }, needs);
  const so = CS.needScore({ name: "Sol Ring" }, needs);
  assert.ok(bw.score > so.score, "answers gap 7/8 beats mana gap 0.5/10");
  assert.equal(bw.axis, "answers");
  assert.equal(bw.short, 7);
  assert.equal(CS.needTag(bw), "fills answers gap" + CS.DOT + "has 1 of ~8");
  assert.equal(CS.needTag(so), ""); // fills little
  // a deck card leaves the haves when scored as if it weren't there
  const withMe = { want: needs.want, has: Object.assign({}, needs.has, { answers: 8 }) };
  assert.equal(CS.needScore({ name: "Beast Within" }, withMe).score, 0);
  assert.ok(CS.needScore({ name: "Beast Within" }, withMe, { name: "Beast Within" }).score > 0);
  assert.equal(CS.needScore({ name: "Not A Card" }, needs).score, 0);
  assert.equal(CS.needScore({ name: "Sol Ring" }, null), null);
  // recScore adds the need term with CS.NEED_WEIGHT
  const keep = CS.NEED_WEIGHT;
  CS.NEED_WEIGHT = 0.2;
  const slim = { name: "Beast Within", type_line: "Instant", cmc: 2 };
  const base = CS.recScore(50, { inclusion: 0.3, synergy: 0 }, slim, 50, 0);
  assert.ok(Math.abs(CS.recScore(50, { inclusion: 0.3, synergy: 0 }, slim, 50, 0, bw) - base - 0.2 * bw.score) < 1e-9);
  assert.equal(CS.recScore(50, { inclusion: 0.3, synergy: 0 }, slim, 50, 0, null), base);
  CS.NEED_WEIGHT = keep;
  CS.setPlanWants(null);
  CS.setCardAxes(null);
});

test("cycle 55: counterspells count as Answers, or as Protection in combo and Voltron plans", () => {
  CS.setCardAxes(AXES_SAMPLE);
  const cs = CS.cardAxes("Counterspell");
  assert.deepEqual(CS.interactionRows(cs, { kind: "go-wide" }), { answers: "stack", protection: false, recursion: false });
  assert.deepEqual(CS.interactionRows(cs, { kind: "combo" }), { answers: null, protection: true, recursion: false });
  assert.deepEqual(CS.interactionRows(cs, { kind: "aristocrats", also: ["voltron"] }), { answers: null, protection: true, recursion: false });
  assert.equal(CS.interactionRows(CS.cardAxes("Weak Card"), null).answers, null); // under 0.5 doesn't count
  assert.equal(CS.interactionRows(CS.cardAxes("Swords to Plowshares"), null).answers, "board");
  CS.setCardAxes(null);
});

test("cycle 55: the meter rows count copies, skip the commanders, and split board from stack", () => {
  CS.setCardAxes(AXES_SAMPLE);
  const deck = [
    { id: "c", name: "Counterspell" },
    { id: "s", name: "Swords to Plowshares", copies: 2 },
    { id: "w", name: "Wrath of God" },
    { id: "r", name: "Reanimate" },
    { id: "e", name: "Eternal Witness" },
    { id: "t", name: "Teferi's Protection" },
    { id: "x", name: "Weak Card" },
    { id: "k", name: "Beast Within" },
  ];
  const skip = (s) => s.id === "k"; // the commander
  const n = CS.interactionCounts(deck, { kind: "go-wide" }, skip);
  assert.equal(n.answers, 4);
  assert.equal(n.board, 3);
  assert.equal(n.stack, 1);
  assert.equal(n.protection, 1);
  assert.equal(n.recursion, 2);
  assert.deepEqual(n.names.recursion, ["Reanimate", "Eternal Witness"]);
  const combo = CS.interactionCounts(deck, { kind: "combo" }, skip);
  assert.equal(combo.answers, 3);
  assert.equal(combo.stack, 0);
  assert.equal(combo.protection, 2);
  CS.setCardAxes(null);
});

test("cycle 61: the live deck counts match the read deck until it changes, then follow cuts and picks", () => {
  const prof = CS.deckProfile(deckSlims, "Zurgo Stormrender");
  const syn = CS.deckSynergy(prof, deckSlims);
  // nothing changed: the same numbers as the read
  assert.deepEqual(CS.liveRoles(prof, {}, [], {}), prof.roleCount);
  assert.equal(CS.liveScore(prof, syn, {}, [], {}), syn.blend);
  // cut a removal card: removal goes down by one; the score leaves it out
  const rem = prof.cards.find((c) => !c.commander && !c.land && c.roles.removal && !c.roles.wipes && !(c.copies > 1));
  assert.ok(rem, "the deck has a removal card");
  const cut = {};
  cut[rem.name] = 1;
  assert.equal(CS.liveRoles(prof, cut, [], {}).removal, prof.roleCount.removal - 1);
  // a pick that is removal: back up by one
  const pick = recSlims.find((s) => CS.cardTraits(s).roles.removal && !CS.cardTraits(s).roles.wipes);
  assert.ok(pick, "a removal pick in the recs");
  assert.equal(CS.liveRoles(prof, cut, [pick], {}).removal, prof.roleCount.removal);
  // a dropped card (a read pick taken back) is out too
  assert.equal(CS.liveRoles(prof, {}, [], { [rem.id]: true }).removal, prof.roleCount.removal - 1);
  // a pick's score counts in the live score
  assert.ok(CS.liveScore(prof, syn, {}, [100], {}) >= syn.blend);
  assert.ok(CS.liveScore(prof, syn, {}, [0], {}) <= syn.blend);
  // captions and cut ideas read the live count once the page sets it
  const live = Object.assign({}, prof, { liveRoles: Object.assign({}, prof.roleCount, { removal: 0 }) });
  const fitLive = CS.fitScore(pick, live);
  assert.ok(fitLive.reasons.some((r) => /^Removal \u00b7 deck has 0, ~\d+ typical$/.test(r)), fitLive.reasons.join(" | "));
});

test("cycle 62: damage to a target creature 'equal to' something is removal (Will of the Mardu); your own creature isn't", () => {
  const roles = (text) => Object.keys(CS.cardTraits({ id: "x", name: "X", typeLine: "Sorcery", text, cmc: 3 }).roles);
  assert.ok(roles("Choose one.\n\u2022 Create a number of 1/1 red Warrior creature tokens equal to the number of creatures target player controls.\n\u2022 X deals damage to target creature equal to the number of creatures you control.").includes("removal"));
  assert.ok(roles("X deals that much damage to target creature or planeswalker equal to the number of cards in your hand.").includes("removal"));
  assert.ok(!roles("X deals damage to target creature you control equal to its power.").includes("removal"));
});

test("cycle 62: the gap layer puts a short role's best card in every third place, and steps aside once full", () => {
  const mk = (id, role) => ({ id, slim: { id, name: id, typeLine: "Instant" }, role });
  const ranked = [mk("a"), mk("b"), mk("c"), mk("r1", "removal"), mk("d"), mk("r2", "removal"), mk("w1", "wipes"), mk("e")];
  const rolesOf = (s) => { const c = ranked.find((x) => x.id === s.id); return c.role ? { [c.role]: true } : {}; };
  const o = { roles: { removal: 3, wipes: 1, ramp: 10, draw: 12 }, targets: { removal: 6, wipes: 2, ramp: 10, draw: 8 }, rolesOf };
  const q = CS.gapQueue(ranked, o);
  // removal is 3 short and wipes 1 short, so removal gets the first two places and wipes a later one
  assert.deepEqual(q.slice(0, 6), ["a", "r1", "b", "c", "r2", "d"]);
  assert.ok(q.indexOf("w1") > q.indexOf("r2"));
  assert.equal(new Set(q).size, ranked.length);
  // every role at its target: the plain order
  assert.deepEqual(CS.gapQueue(ranked, Object.assign({}, o, { roles: { removal: 6, wipes: 2, ramp: 10, draw: 12 } })), ranked.map((c) => c.id));
});

test("cycle 62: with the live count, the swap prompt never cuts a card from a role at or under its target, and prefers surplus", () => {
  const prof = CS.deckProfile(deckSlims, "Zurgo Stormrender");
  const syn = CS.deckSynergy(prof, deckSlims);
  const pick = recSlims.find((s) => CS.cardTraits(s).roles.removal && !CS.cardTraits(s).roles.wipes);
  // removal short (live 3 of a higher target): no removal card offered, even as "the same job"
  const live = Object.assign({}, prof.roleCount, { removal: 3, draw: 14 });
  const p2 = Object.assign({}, prof, { liveRoles: live, roleTargets: { removal: 6, ramp: 10, draw: 8, wipes: 2, tutors: 2, protection: 3 } });
  const cands = CS.cutCandidates(p2, syn, deckSlims, { deckCards: parsed.cards });
  const sw = CS.swapSuggestions(pick, cands, p2, parsed.cards, {}, { slims: deckSlims });
  const byName = {};
  cands.forEach((c) => (byName[c.name] = c));
  assert.ok(sw.length > 0);
  assert.ok(sw.every((x) => !x.id || !(byName[x.name].roles || []).includes("removal")), sw.map((x) => x.name + ": " + x.why).join(" | "));
  // a card kept this visit isn't offered again
  const first = sw.find((x) => x.id);
  const kept = {};
  kept[CS.nameKey(first.name)] = true;
  const cands2 = CS.cutCandidates(p2, syn, deckSlims, { deckCards: parsed.cards, kept });
  assert.ok(!cands2.some((c) => c.name === first.name));
  // without the live count (the benchmark's path), the old like-for-like rule stands: nothing here changes it
  const plain = CS.swapSuggestions(pick, CS.cutCandidates(prof, syn, deckSlims, { deckCards: parsed.cards }), prof, parsed.cards, {}, { slims: deckSlims });
  assert.ok(plain.length > 0);
});

test("cycle 62: a card EDHREC has play data for isn't 'new, so little play data' (Demonic Tutor's 2026 printing)", () => {
  const prof = CS.deckProfile(deckSlims, "Zurgo Stormrender");
  const syn = CS.deckSynergy(prof, deckSlims);
  const c = prof.cards.find((x) => !x.commander && !x.land && Object.keys(x.roles).length);
  const slims = deckSlims.map((s) => (s.id === c.id ? Object.assign({}, s, { released: "2026-11-01" }) : s));
  const edh = {};
  edh[CS.nameKey(c.name)] = { inclusion: 0.3 };
  const x = CS.cutCandidates(prof, syn, slims, { today: "2026-12-06", edhrec: edh }).find((y) => y.id === c.id);
  assert.ok(x && !x.reasons.some((r) => /new, so little play data/.test(r)), x && x.reasons.join(" | "));
});

test("cycle 55: interaction tags are short tags, not sentences", () => {
  CS.setCardAxes(AXES_SAMPLE);
  const tags = (n, route) => CS.interactionTags(CS.cardAxes(n), route || { kind: "go-wide" }).join(CS.DOT);
  assert.equal(tags("Beast Within"), "answers anything" + CS.DOT + "in response");
  assert.equal(tags("Swords to Plowshares"), "answers creatures" + CS.DOT + "in response");
  assert.equal(tags("Wrath of God"), "board wipe");
  assert.equal(tags("Cyclonic Rift"), "one-sided wipe" + CS.DOT + "in response");
  assert.equal(tags("Counterspell"), "counters spells" + CS.DOT + "in response");
  assert.equal(tags("Counterspell", { kind: "combo" }), "counters to protect" + CS.DOT + "in response");
  assert.equal(tags("Teferi's Protection"), "protects your board" + CS.DOT + "in response");
  assert.equal(tags("Ghostly Prison"), "protection" + CS.DOT + "always on");
  assert.equal(tags("Reanimate"), "recursion to battlefield");
  assert.equal(tags("Eternal Witness"), "recursion");
  assert.equal(tags("Weak Card"), "");
  assert.deepEqual(CS.interactionTags(null, null), []);
  Object.keys(AXES_SAMPLE.cards).forEach((k) => {
    CS.interactionTags(CS.cardAxes(k), { kind: "go-wide" }).forEach((t) => assert.ok(!/[.]$/.test(t) && t.split(" ").length <= 4, t));
  });
  CS.setCardAxes(null);
});

test("cycle 55: the rows' usual counts come from the commander's EDHREC decks, or none from a thin page", () => {
  CS.setCardAxes(AXES_SAMPLE);
  const map = {};
  const info = {};
  for (let i = 0; i < 50; i++) {
    const name = i < 10 ? "Swords to Plowshares" : i < 15 ? "Reanimate" : "Grizzly Bears";
    map["id" + i] = { inclusion: 0.5 };
    info["id" + i] = { id: "id" + i, name, typeLine: "Creature", frontType: "Creature" };
  }
  const t = CS.axisTargets(map, info, null, { lands: 37 });
  assert.ok(t && t.answers > t.recursion && t.recursion >= 1, JSON.stringify(t));
  assert.equal(CS.axisTargets({ a: { inclusion: 1 } }, { a: { id: "a", name: "Swords to Plowshares" } }, null), null);
  CS.setCardAxes(null);
  assert.equal(CS.axisTargets(map, info, null), null);
});

test("cycle 55: the swipe log lists swipes in the order made, then any the history lost", () => {
  const state = {
    v: 2,
    commander: "Zurgo",
    cards: ["sol ring"],
    decisions: { a: "add", b: "skip", c: "maybe", d: "add" },
    history: ["b", "a", "c"],
  };
  const names = { a: "Lightning Bolt", b: "Shock", c: "Opt" };
  const log = JSON.parse(CS.swipeLog(state, { deckId: "zurgo-12345678", nameOf: (id) => names[id] }));
  assert.equal(log.v, 2); // cycle 56: pile and place per swipe
  assert.equal(log.commander, "Zurgo");
  assert.equal(log.deck, "zurgo-12345678");
  assert.deepEqual(log.deckCards, ["sol ring"]);
  assert.deepEqual(log.counts, { add: 2, skip: 1, maybe: 1 });
  assert.deepEqual(log.swipes.map((x) => [x.n, x.id, x.decision, x.name, x.ordered]), [
    [1, "b", "skip", "Shock", true],
    [2, "a", "add", "Lightning Bolt", true],
    [3, "c", "maybe", "Opt", true],
    [4, "d", "add", "", false],
  ]);
  assert.equal(log.swipes[0].pile, null); // a v2 save has no places
  // junk in, an empty log out (nothing thrown)
  assert.deepEqual(JSON.parse(CS.swipeLog(null)).swipes, []);
  assert.deepEqual(JSON.parse(CS.swipeLog({ decisions: [1], history: "x" })).swipes, []);
});

// ---------------------------------------------------------------- cycle 69: swaps pass the cut list's gate
// In a Wise Mothman deck: The Ozolith, Devoted Druid, Incubation Druid, Scavenging Ooze and Squirming Emergence were
// offered as "weak fit here". The swaps read the raw pool and labeled whatever came out on top.
test("cycle 69: a swap with no reason of its own is only a card the cut list would offer", () => {
  const DEFAULT = /^(weak fit here|fits less than most here|one of the weaker cards)$/;
  for (const [prof, syn, slims, parsedCards] of [
    [zurgoProfile, zurgoSyn, zurgoSlims, parsed.cards],
    [zimoneProfile, zimoneSyn, zimoneSlims, zimoneParsed.cards],
  ]) {
    const cands = CS.cutCandidates(prof, syn, slims, {});
    const listed = new Set(CS.cutSuggestions(prof, syn, slims, {}).map((x) => x.name));
    const byName2 = {};
    cands.forEach((x) => (byName2[x.name] = x));
    let seen = 0;
    for (const pick of recScry.data.slice(0, 40).map(CS.slimCard)) {
      for (const s of CS.swapSuggestions(pick, cands, prof, parsedCards, {}, { slims })) {
        seen++;
        if (!DEFAULT.test(s.why)) continue;
        assert.ok(listed.has(s.name), s.name + " for " + pick.name + ": offered with a default reason, but not a cut idea");
        if (s.why === "weak fit here") assert.ok(byName2[s.name].tie < 40, s.name + ": called weak at fit " + byName2[s.name].tie);
      }
    }
    assert.ok(seen > 0);
  }
});

test("cycle 69: a card that uses what the commander makes is its engine; counter doublers pay off counters", () => {
  const card = (name, type_line, oracle_text, cmc) => CS.slimCard({ id: "t-" + name, name, type_line, oracle_text, cmc, mana_cost: "", color_identity: [], keywords: [] });
  const t = (c) => CS.cardTraits(c);
  assert.ok(t(card("Winding Constrictor", "Creature — Snake", "If one or more counters would be put on an artifact or creature you control, that many plus one of each of those kinds of counters are put on that permanent instead.", 2)).wants.counters);
  assert.ok(t(card("Vorinclex, Monstrous Raider", "Legendary Creature — Phyrexian Praetor", "Trample, haste\nIf you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.", 6)).wants.counters);
  assert.ok(t(card("Incubation Druid", "Creature — Elf Druid", "{T}: Add one mana of any type that a land you control could produce. If Incubation Druid has a +1/+1 counter on it, add three mana of that type instead.\n{3}{G}{G}: Adapt 3.", 2)).wants.counters);
  assert.ok(!t(card("Grizzly Bears", "Creature — Bear", "", 2)).wants.counters);
  // the gate itself
  const plain = { roles: [], engine: false, planJob: null, tie: 30, cut: 0.7, cmc: 3 };
  assert.equal(CS.cutOfferable(plain, { score: 60 }, false), true);
  assert.equal(CS.cutOfferable(Object.assign({}, plain, { engine: true }), { score: 60 }, false), false);
  assert.equal(CS.cutOfferable(Object.assign({}, plain, { roles: ["ramp"] }), { score: 60 }, false), false);
  assert.equal(CS.cutOfferable(Object.assign({}, plain, { planJob: "engine" }), { score: 60 }, false), false);
  assert.equal(CS.cutOfferable(Object.assign({}, plain, { tie: 60 }), { score: 60 }, false), false, "at the deck's average");
  assert.equal(CS.cutOfferable(Object.assign({}, plain, { tie: 60, avgTie: 60 }), null, false), false, "the average from the candidate");
  assert.equal(CS.cutOfferable(Object.assign({}, plain, { cut: 0.5 }), { score: 60 }, false), false);
});

test("cycle 69: mill as fuel is a plan a deck can run on, and the commander's own plans are offered", () => {
  assert.ok(CS.PLAN_RUNS.includes("milling") && CS.PLAN_WINS.includes("mill"));
  assert.ok(CS.PLAN_WORDS.milling);
  const a = CS.cleanPlanAnswer({ v: 1, runs: ["counters", "milling"], wins: null, updated: 1 });
  assert.deepEqual(a.runs, ["counters", "milling"]);
  assert.deepEqual(CS.cleanPlanAnswer({ v: 1, runs: ["counters"], wins: "mill", updated: 1 }).wins, "mill", "an older save still reads");
  const moth = CS.slimCard({ id: "t-moth", name: "The Wise Mothman", type_line: "Legendary Creature — Insect Mutant", cmc: 4, mana_cost: "{1}{B}{G}{U}", color_identity: ["B", "G", "U"], keywords: ["Flying"],
    oracle_text: "Flying\nWhenever The Wise Mothman enters or attacks, each player gets a rad counter.\nWhenever one or more nonland cards are milled, put a +1/+1 counter on each of up to X target creatures, where X is the number of nonland cards milled this way." });
  const plans = CS.commanderPlans(CS.deckProfile([moth], "The Wise Mothman"));
  for (const k of ["counters", "graveyard", "milling"]) assert.ok(plans.includes(k), k);
  assert.ok(!CS.commanderPlans(zurgoProfile).includes("milling"));
  assert.deepEqual(CS.commanderPlans(null), []);
});

test("cycle 75: a commander's table reads, and a deck's cards pull other cards in", () => {
  assert.equal(CS.tableKey("Fire // Ice"), "fire");
  assert.equal(CS.tableKey("Lim-Dul's Vault"), "lim dul s vault");
  assert.equal(CS.tableUrl("atraxa-praetors-voice"), CS.TABLE_BASE + "atraxa-praetors-voice.json");
  assert.equal(CS.tableUrl(""), null);
  // three cards; above the diagonal: (0,1) = 5, (0,2) = 0, (1,2) = -3
  const file = { v: 2, n: 500, cards: ["Sol Ring", "Arcane Signet", "Fire // Ice"], sh: [900, 600, 40], a: { "Opt": 20 }, s: 0.1, d: [9999, 5000, 2500], t: "Da<" };
  const tab = CS.tableRead(file);
  assert.ok(tab);
  assert.equal(tab.V, 3);
  assert.deepEqual(Array.from(tab.q), [0, 5, 0, 5, 0, -3, 0, -3, 0]);
  assert.equal(tab.share["arcane signet"], 0.6);
  assert.equal(tab.share.opt, 0.02);
  assert.equal(tab.idx.fire, 2);
  // a run of zeros may cross rows; "b" is two zeros
  assert.deepEqual(Array.from(CS.tableRead(Object.assign({}, file, { t: "b<" })).q), [0, 0, 0, 0, 0, -3, 0, -3, 0]);
  assert.deepEqual(Array.from(CS.tableRead(Object.assign({}, file, { t: "c" })).q), [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  // not a table: wrong version, too short, too long, a bad scale
  assert.equal(CS.tableRead(null), null);
  assert.equal(CS.tableRead(Object.assign({}, file, { v: 1 })), null);
  assert.equal(CS.tableRead(Object.assign({}, file, { t: "D" })), null);
  assert.equal(CS.tableRead(Object.assign({}, file, { t: "Da<D" })), null);
  assert.equal(CS.tableRead(Object.assign({}, file, { t: "d" })), null);
  assert.equal(CS.tableRead(Object.assign({}, file, { d: [1, 0, 1] })), null);
  assert.equal(CS.tableRead(Object.assign({}, file, { s: 0 })), null);
  // the deck holds Sol Ring and Fire (twice, and a card the table doesn't know)
  const ts = CS.tableScores(tab, ["Sol Ring", "Fire // Ice", "fire", "Island"]);
  assert.equal(ts.kept, 2);
  assert.equal(ts.e[0], 0);
  assert.ok(Math.abs(ts.e[1] - ((5 * 9999 - 3 * 2500) * 0.1) / 5000) < 1e-12);
  assert.equal(ts.e[2], 0);
  assert.equal(CS.tableScores(tab, []).kept, 0);
});

test("cycle 75: the blend orders the pile; lands keep today's places and a new card takes the better place", () => {
  const tab = CS.tableRead({ v: 2, n: 500, cards: ["Sol Ring", "Arcane Signet", "Fire // Ice"], sh: [900, 600, 40], a: {}, s: 0.1, d: [9999, 5000, 2500], t: "Da<" });
  // a one-step "net": ten times the table's pull
  const model = { feats: ["t_e", "rec"], cand: ["rec", "t_e"], topk: 150, mu: [0, 0], sd: [1, 1], layers: [{ w: [[10, 0]], b: [0] }] };
  const it = (name, rec, more) => Object.assign({ name, rec, on: 1, inc: rec, syn: 0, fit: 50, str: 50, plan: 0, pop: 0.5, isNew: false, land: false }, more || {});
  const order = (items, sc) => items.map((x, i) => i).sort((a, b) => sc[b] - sc[a] || items[b].rec - items[a].rec).map((i) => items[i].name);
  const deck = ["Sol Ring", "Fire // Ice"];
  const items = [it("Aaa", 0.9), it("Command Tower", 0.5, { land: true }), it("Arcane Signet", 0.1)];
  // today: Aaa, Command Tower, Arcane Signet. The blend lifts Arcane Signet; the land stays second.
  assert.deepEqual(order(items, CS.blendScores(items, model, tab, deck)), ["Arcane Signet", "Command Tower", "Aaa"]);
  // no model or no table: null, and the page keeps today's order
  assert.equal(CS.blendScores(items, null, tab, deck), null);
  assert.equal(CS.blendScores(items, model, null, deck), null);
  assert.equal(CS.blendScores([], model, tab, deck), null);
  // a new card the table has never seen: it sinks on the blend alone, keeps today's place under "best"
  const withNew = [it("Newcomer", 0.95, { isNew: true }), it("Aaa", 0.9), it("Arcane Signet", 0.1), it("Bbb", 0.05)];
  assert.deepEqual(order(withNew, CS.blendScores(withNew, model, tab, deck)), ["Arcane Signet", "Newcomer", "Aaa", "Bbb"]);
  const best = Object.assign({}, model, { newRule: "best" });
  assert.deepEqual(order(withNew, CS.blendScores(withNew, best, tab, deck)), ["Newcomer", "Arcane Signet", "Aaa", "Bbb"]);
  // ... and takes the blend's place when that is the better one
  const lifted = [it("Aaa", 0.9), it("Bbb", 0.8), it("Arcane Signet", 0.1, { isNew: true })];
  assert.deepEqual(order(lifted, CS.blendScores(lifted, best, tab, deck)), ["Arcane Signet", "Aaa", "Bbb"]);
  // cards outside the candidates keep today's order below them
  const many = [];
  for (let i = 0; i < 6; i++) many.push(it("Card " + i, 0.9 - i * 0.1));
  const small = Object.assign({}, model, { cand: ["rec"], topk: 2, layers: [{ w: [[0, -1]], b: [0] }] });
  assert.deepEqual(order(many, CS.blendScores(many, small, tab, deck)), ["Card 1", "Card 0", "Card 2", "Card 3", "Card 4", "Card 5"]);
});

test("cycle 76: a card that fills a role the deck is clearly short on takes the better of today's place and the blend's", () => {
  const tab = CS.tableRead({ v: 2, n: 500, cards: ["Sol Ring", "Arcane Signet", "Fire // Ice"], sh: [900, 600, 40], a: {}, s: 0.1, d: [9999, 5000, 2500], t: "Da<" });
  const model = { feats: ["t_e", "rec"], cand: ["rec", "t_e"], topk: 150, mu: [0, 0], sd: [1, 1], layers: [{ w: [[10, 0]], b: [0] }], newRule: "best" };
  const it = (name, rec, more) => Object.assign({ name, rec, on: 1, inc: rec, syn: 0, fit: 50, str: 50, plan: 0, pop: 0.5, isNew: false, land: false, need: 0 }, more || {});
  const order = (items, sc) => items.map((x, i) => i).sort((a, b) => sc[b] - sc[a] || items[b].rec - items[a].rec).map((i) => items[i].name);
  const deck = ["Sol Ring", "Fire // Ice"];
  // today: Rampant Growth, Aaa, Arcane Signet. The blend alone lifts Arcane Signet over both.
  const items = [it("Rampant Growth", 0.9, { need: 0.8 }), it("Aaa", 0.8), it("Arcane Signet", 0.1)];
  assert.deepEqual(order(items, CS.blendScores(items, model, tab, deck)), ["Arcane Signet", "Rampant Growth", "Aaa"], "no rule in the model");
  const ruled = Object.assign({}, model, { needMin: 0.5 });
  assert.deepEqual(order(items, CS.blendScores(items, ruled, tab, deck)), ["Rampant Growth", "Arcane Signet", "Aaa"], "the short role's card keeps its better place");
  // a weak need match, or a land, is not held
  const weak = [it("Rampant Growth", 0.9, { need: 0.4 }), it("Aaa", 0.8), it("Arcane Signet", 0.1)];
  assert.deepEqual(order(weak, CS.blendScores(weak, ruled, tab, deck)), ["Arcane Signet", "Rampant Growth", "Aaa"]);
  // the blend's place when that is the better one
  const up = [it("Aaa", 0.9), it("Bbb", 0.8), it("Arcane Signet", 0.1, { need: 0.9 })];
  assert.deepEqual(order(up, CS.blendScores(up, ruled, tab, deck)), ["Arcane Signet", "Aaa", "Bbb"]);
  // blendItem carries the need match, from fitScore's object or a number
  const slim = { name: "X", frontType: "Sorcery" };
  assert.equal(CS.blendItem(slim, null, 10, 20, 0, 0.3, { score: 0.7 }).need, 0.7);
  assert.equal(CS.blendItem(slim, null, 10, 20, 0, 0.3, 0.6).need, 0.6);
  assert.equal(CS.blendItem(slim, null, 10, 20, 0, 0.3).need, 0);
  assert.equal(CS.blendItem(slim, null, 10, 20, 0, 0.3, null).need, 0);
});

// ---------------------------------------------------------------- cycle 70: an interaction job is a job
// Scavenging Ooze is in a deck to exile cards from opponents' graveyards; Roil Elemental was a cut
// idea in Zimone though the axis data says it answers creatures. The cut model only knew the six text roles.
test("cycle 70: answers, protection, recursion and graveyard hate keep a no-role card off the reasonless cut list", () => {
  const card = (name, oracle_text) => Object.assign(CS.cardTraits(CS.slimCard({ id: "t70-" + name, name, type_line: "Creature", oracle_text, cmc: 2, mana_cost: "", color_identity: [], keywords: [] })), { name });
  const ooze = card("Scavenging Ooze", "{G}: Exile target card from a graveyard. If it was a creature card, put a +1/+1 counter on Scavenging Ooze and you gain 1 life.");
  assert.equal(CS.cardJob(ooze, null), "graveyard hate");
  for (const t of [
    "{T}, Sacrifice Soul-Guide Lantern: Exile each opponent's graveyard.",
    "If a card would be put into an opponent's graveyard from anywhere, exile it instead.",
    "{1}, Exile Relic of Progenitus: Exile all cards from all graveyards. Draw a card.",
    "When Bojuka Brute enters, exile target player's graveyard.",
  ]) assert.equal(CS.cardJob(card("Hate " + t.length, t), null), "graveyard hate", t);
  for (const t of ["Delve", "Exile a creature card from your graveyard: Draw a card.", "Return target creature card from your graveyard to your hand.", "Flying"])
    assert.equal(CS.cardJob(card("Plain " + t.length, t), null), null, t);
  // the axis reader's answer counts where no text role does
  const roil = card("Roil Elemental", "Flying\nLandfall \u2014 Whenever a land you control enters, you may gain control of target creature for as long as you control Roil Elemental.");
  assert.equal(CS.cardJob(roil, null), null, "no axes file loaded: nothing to go on");
  try {
    assert.ok(CS.setCardAxes({ v: 1, cards: { "roil elemental": "700 c o r", "eternal witness": "008 - - -", "it that betrays": "700 c o h", "kozilek, butcher of truth": "700 c o h", "ulamog, the infinite gyre": "a00 acep o h" } }));
    assert.equal(CS.cardJob(roil, null), "answers");
    assert.equal(CS.cardJob(card("Eternal Witness", "When Eternal Witness enters, you may return target card from your graveyard to your hand."), null), "recursion");
    assert.equal(CS.cardJob(Object.assign({}, roil, { land: true }), null), null);
    const before = CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, {}).map((x) => x.name);
    assert.ok(!before.includes("Roil Elemental"), "Roil Elemental answers creatures: not a cut idea without a reason");
    const c = CS.cutCandidates(zimoneProfile, zimoneSyn, zimoneSlims, {}).find((x) => x.name === "Roil Elemental");
    assert.equal(c.job, "answers");
    // a job keeps a card only when the card also serves the deck's plan (the PC's labeled cut test, Dec 9): an off-plan
    // card with a job is a flex slot; graveyard hate is kept either way
    assert.ok(CS.setCardAxes({ v: 1, cards: { "roil elemental": "700 c o r", "mirri's guile": "008 - - -" } }));
    const cz = CS.cutCandidates(zimoneProfile, zimoneSyn, zimoneSlims, {});
    assert.equal(cz.find((x) => x.name === "Roil Elemental").job, "answers", "a landfall card in a lands deck");
    assert.equal(cz.find((x) => x.name === "Mirri's Guile").job, null, "not part of the lands, big or graveyard plans");
    assert.ok(CS.setCardAxes({ v: 1, cards: { "roil elemental": "700 c o r", "eternal witness": "008 - - -", "it that betrays": "700 c o h", "kozilek, butcher of truth": "700 c o h", "ulamog, the infinite gyre": "a00 acep o h" } }));
    // spare answers: a concrete reason when the deck has far more than its target, for an answer off the deck's plans.
    // cycle 73: not for the on-plan one (Roil Elemental came back as "Surplus answers" on the page, where the target is passed)
    assert.ok(CS.setCardAxes({ v: 1, cards: { "roil elemental": "700 c o r", "essence flux": "700 c o r", "it that betrays": "700 c o h", "kozilek, butcher of truth": "700 c o h", "ulamog, the infinite gyre": "a00 acep o h" } }));
    const spareAll = CS.cutCandidates(zimoneProfile, zimoneSyn, zimoneSlims, { axisTargets: { answers: 0 } });
    const spare = spareAll.find((x) => x.name === "Essence Flux"); // (stands in for an answer here: no role, off the lands, big and graveyard plans)
    assert.ok(spare.reasons.some((r) => /^Surplus answers/.test(r)), spare.reasons.join(" / "));
    assert.ok(!spareAll.find((x) => x.name === "Roil Elemental").reasons.some((r) => /^Surplus answers/.test(r)), "the landfall answer in a lands deck is the plan");
    assert.ok(!CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, { axisTargets: { answers: 0 } }).some((x) => x.name === "Roil Elemental"));
  } finally {
    CS.setCardAxes(null);
  }
  const plain = { roles: [], engine: false, planJob: null, tie: 30, cut: 0.7, cmc: 3 };
  assert.equal(CS.cutOfferable(Object.assign({}, plain, { job: "graveyard hate" }), { score: 60 }, false), false);
});

// cycle 70, the sweep (not just spot checks): every cut idea across the test decks was read through
test("cycle 70 sweep: -1/-1 self counters and persist want +1/+1 counters; any creature card milled pays off mill; popularity isn't held against an average fit", () => {
  const t = (name, type_line, oracle_text) => CS.cardTraits(CS.slimCard({ id: "t70b-" + name, name, type_line, oracle_text, cmc: 2, mana_cost: "", color_identity: [], keywords: [] }));
  assert.ok(t("Devoted Druid", "Creature \u2014 Elf Druid", "{T}: Add {G}.\nPut a -1/-1 counter on Devoted Druid: Untap Devoted Druid.").wants.counters);
  assert.ok(t("River Kelpie", "Creature \u2014 Beast", "Whenever River Kelpie or another permanent enters from a graveyard, draw a card.\nPersist").wants.counters);
  assert.ok(!t("Llanowar Elves", "Creature \u2014 Elf Druid", "{T}: Add {G}.").wants.counters);
  assert.ok(t("Profane Memento", "Artifact", "Whenever a creature card is put into an opponent's graveyard from anywhere, you gain 1 life.").wants.oppmill);
  for (const [prof, syn, slims] of [[zurgoProfile, zurgoSyn, zurgoSlims], [zimoneProfile, zimoneSyn, zimoneSlims]])
    for (const x of CS.cutSuggestions(prof, syn, slims, {}))
      if (x.reasons.some((r) => /^Weak for its job/.test(r))) assert.ok(x.tie < syn.score, x.name + ": weak for its job at fit " + x.tie + " vs " + syn.score);
});

// ---------------------------------------------------------------- cycle 73: a card that works from the graveyard
// The cut reasons on Wonder and Zhalfirin Void in the Zimone test deck, checked. Wonder was read
// as a plain flier: nothing read "as long as this card is in your graveyard", so manifest dread (which puts it there)
// didn't count as a link, and the cut list said "few decks play it" of every card that reached its last line.
test("cycle 73: a card that works while it is in the graveyard wants the graveyard; 'few decks play it' only when true", () => {
  const raw = (name, type_line, oracle_text, edhrec_rank) => ({ id: "t73-" + name, name, type_line, oracle_text, cmc: 4, mana_cost: "{3}{U}", color_identity: ["U"], keywords: [], edhrec_rank });
  const t = (name, type_line, oracle_text) => CS.cardTraits(CS.slimCard(raw(name, type_line, oracle_text, 900)));
  const wonderText = "Flying\nAs long as this card is in your graveyard and you control an Island, creatures you control have flying.";
  assert.ok(t("Wonder", "Creature \u2014 Incarnation", wonderText).wants.graveyard);
  assert.ok(t("Genesis", "Creature \u2014 Incarnation", "At the beginning of your upkeep, if Genesis is in your graveyard, you may pay {2}{G}. If you do, return target creature card from your graveyard to your hand.").wants.graveyard);
  assert.ok(t("Ichorid", "Creature \u2014 Horror", "Haste\nAt the beginning of the end step, sacrifice Ichorid.\nAt the beginning of your upkeep, if Ichorid is in your graveyard, you may exile a black creature card other than Ichorid from your graveyard. If you do, return Ichorid to the battlefield.").wants.graveyard);
  assert.ok(!t("Wind Drake", "Creature \u2014 Drake", "Flying").wants.graveyard);
  assert.ok(!t("Gaea's Blessing", "Sorcery", "Draw a card.\nWhen Gaea's Blessing is put into your graveyard from your library, shuffle your graveyard into your library.").wants.graveyard);
  // in Zimone (manifest dread puts one of the top two cards into the graveyard) Wonder is part of the engine
  const wonder = CS.slimCard(raw("Wonder", "Creature \u2014 Incarnation", wonderText, 841));
  const slims = zimoneSlims.filter((s) => s.name !== "Brine Elemental").concat([wonder]);
  const prof = CS.deckProfile(slims, "Zimone, Mystery Unraveler");
  const syn = CS.deckSynergy(prof, slims);
  const c = CS.cutCandidates(prof, syn, slims, {}).find((x) => x.name === "Wonder");
  assert.ok(c.engine, "uses the graveyard Zimone fills");
  assert.ok(c.tie >= syn.score, "fit " + c.tie + " vs the deck's " + syn.score);
  assert.ok(!CS.cutSuggestions(prof, syn, slims, {}).some((x) => x.name === "Wonder"));
  // the default line: "few decks play it" only for a card that few decks play, and never against the commander's own page
  const plain = (name, rank) => CS.slimCard(raw(name, "Creature \u2014 Bird", "Flying\nWhenever this creature attacks, put a +1/+1 counter on it.", rank));
  const slims2 = zimoneSlims.concat([plain("Well Played Bird", 150), plain("Rarely Played Bird", 9000)]);
  const prof2 = CS.deckProfile(slims2, "Zimone, Mystery Unraveler");
  const syn2 = CS.deckSynergy(prof2, slims2);
  const ideas = CS.cutSuggestions(prof2, syn2, slims2, {});
  const well = ideas.find((x) => x.name === "Well Played Bird");
  const rare = ideas.find((x) => x.name === "Rarely Played Bird");
  assert.ok(well && rare, "both plain off-plan birds are cut ideas: " + ideas.map((x) => x.name).join(", "));
  assert.equal(well.reasons[0], "Ties in less than most of the deck");
  assert.equal(rare.reasons[0], "Ties in less than most of the deck, and few decks play it");
  const onPage = CS.cutSuggestions(prof2, syn2, slims2, { edhrec: { "rarely played bird": { inclusion: 0.3 } } }).find((x) => x.name === "Rarely Played Bird");
  if (onPage) assert.equal(onPage.reasons[0], "Ties in less than most of the deck", "30% of this commander's decks play it");
  // the sweep on the PC (86 decks): one of the two lands ever told "Colorless mana only" fetches two basics of any color
  const land = (oracle_text) => CS.landInfo(CS.slimCard({ id: "t73-land", name: "Test Land", type_line: "Land", oracle_text, cmc: 0, mana_cost: "", color_identity: [], keywords: [] }));
  assert.ok(land("{T}: Add {C}.\n{3}{G}, {T}, Sacrifice this land: Search your library for up to two basic land cards, put them onto the battlefield tapped, then shuffle.").any, "Blighted Woodland");
  assert.ok(land("{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.").any, "Evolving Wilds, as before");
  const voidLand = land("When this land enters, scry 1.\n{T}: Add {C}.");
  assert.ok(!voidLand.any && !voidLand.utility, "Zhalfirin Void is still a plain colorless land (0.1% of Zimone decks run it)");
});

// ---------------------------------------------------------------- cycle 78
// Dec 10: show the function(s) a card serves rather than percentages, and match swaps card function for
// card function. CS.cardFunctions reads roles, the axis reader and graveyard hate; swaps match job for job.
test("cycle 78: a card's functions, and swaps matched function for function", () => {
  const AX = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "data", "axes.json"), "utf8"));
  const findCard = (n) => {
    const c44 = JSON.parse(read("scryfall_2026-12-01_c44.json"));
    const all = Object.values(c44.decks).flatMap((x) => x.cards).concat(Object.values(c44.cards || {}));
    const c = all.find((x) => x && x.name === n);
    return c ? CS.slimCard(c) : null;
  };
  CS.setCardTags(TAGS20);
  CS.setCardAxes(AX);
  try {
    const d = c42deck("sidisi");
    const words = (s) => CS.cardFunctions(s, d.profile, d.syn.plan).map((f) => f.key);
    const ooze = findCard("Scavenging Ooze");
    assert.ok(ooze, "fixture has Scavenging Ooze");
    assert.ok(words(ooze).indexOf("gyhate") !== -1, "Scavenging Ooze is graveyard hate");
    assert.deepEqual(words(d.card("Birds of Paradise")), ["ramp"]);
    assert.equal(CS.functionLine([]), "");
    // a counterspell is its own job, not protection
    const misstep = findCard("Mental Misstep");
    if (misstep) assert.deepEqual(CS.cardFunctions(misstep, d.profile, d.syn.plan).map((f) => f.key), ["counter"]);
    // the swap for graveyard hate is another graveyard hate card, said as the shared job; before, it was spare ramp
    const opts = { plan: d.syn.plan, slims: d.slims, deckCards: d.parsed.cards, today: "2026-12-10" };
    const cands = CS.cutCandidates(d.profile, d.syn, d.slims, opts);
    const sw = CS.swapSuggestions(ooze, cands, d.profile, d.parsed.cards, {}, opts);
    assert.match(sw[0].why, /^same job: graveyard hate/, JSON.stringify(sw[0]));
    assert.ok(sw[0].fns.indexOf("graveyard hate") !== -1, "the cut's own functions travel with it");
    // cut ideas carry their functions; no reason or keep note shows a percentage
    const ideas = CS.cutSuggestions(d.profile, d.syn, d.slims, opts);
    assert.ok(ideas.every((x) => typeof x.fns === "string"));
    ideas.forEach((x) => {
      assert.ok(!x.reasons.some((r) => /%/.test(r)), x.name + ": " + x.reasons.join(" | "));
      assert.ok(!CS.whyStay(x).some((r) => /%/.test(r)), x.name);
    });
    assert.ok(CS.CUT_NOTE_RE.test("Uncommon with this commander"), "still a note, never a cut reason alone");
    assert.deepEqual(CS.whyStay({ fnList: [{ key: "ramp", word: "ramp" }], inc: 0.4 }), ["Ramp", "Popular with this commander"]);
  } finally {
    CS.setCardTags(null);
    CS.setCardAxes(null);
  }
});

// ---------------------------------------------------------------- cycle 80: deck strength (Manafold's reading)

test("cycle 80: CS.deckPower matches Manafold's own power on four of its precons", () => {
  const fx = JSON.parse(read("manafold_precons_c80.json"));
  assert.equal(fx.decks.length, 4);
  fx.decks.forEach((d) => {
    const slims = d.cards.map((c) => Object.assign(CS.slimCard(c.card), { copies: c.qty }));
    const dp = CS.deckPower(slims, null);
    assert.equal(dp.power, d.manafold.power, d.name + ": power");
    assert.equal(dp.band, d.manafold.bracket, d.name + ": band");
    assert.equal(dp.level, d.manafold.sub.charAt(0).toUpperCase() + d.manafold.sub.slice(1), d.name + ": level");
    assert.equal(dp.counts.gc, d.manafold.gc, d.name + ": Game Changers");
  });
  const mirror = fx.decks.find((d) => d.name === "Mirror Mastery");
  const dpm = CS.deckPower(mirror.cards.map((c) => Object.assign(CS.slimCard(c.card), { copies: c.qty })), null);
  assert.ok(dpm.landDenial.length, "Mirror Mastery's land denial lifts it to band 4 at power 44");
  assert.equal(dpm.ten, 8);
});

test("cycle 80: CS.deckPower counts basics once, lifts for combos and land denial, maps to 1-10", () => {
  const card = (name, type_line, oracle_text, cmc, gc) =>
    CS.slimCard({ id: "c80-" + name, name, type_line, oracle_text, cmc, mana_cost: "", color_identity: [], keywords: [], game_changer: !!gc });
  const forest = Object.assign(card("Forest", "Basic Land \u2014 Forest", "({T}: Add {G}.)", 0), { copies: 30 });
  const bear = Object.assign(card("Grizzly Bears", "Creature \u2014 Bear", "", 2), { copies: 1 });
  const ring = card("Sol Ring", "Artifact", "{T}: Add {C}{C}.", 1);
  const tutor = card("Demonic Tutor", "Sorcery", "Search your library for a card, put that card into your hand, then shuffle.", 2, true);
  const base = CS.deckPower([forest, bear], null);
  assert.equal(base.power, 34, "26 + 5 x (3.5 - 2.0) = 33.5, rounded");
  assert.equal(base.band, 2);
  assert.equal(base.level, "Mid");
  assert.equal(base.ten, 2);
  const rats = Object.assign(card("Rat Test", "Creature \u2014 Rat", "A deck can have any number of cards named Rat Test.\nWhen this creature enters, draw a card.", 2), { copies: 10 });
  assert.equal(CS.deckPower([forest, bear, rats], null).counts.draw, 1, "a card allowed in multiples counts once");
  const up = CS.deckPower([forest, bear, ring, tutor], null);
  assert.equal(up.counts.fastMana, 1);
  assert.equal(up.counts.tutors, 1);
  assert.equal(up.counts.gc, 1);
  assert.equal(up.power, 45, "26 + 3.2 + 4.6 + 2 + 0.5 + 5 x (3.5 - 1.7)");
  assert.equal(up.band, 3, "one Game Changer");
  assert.equal(up.level, "Low");
  assert.equal(up.ten, 5);
  assert.equal(CS.deckPower([forest, bear], [{ cards: ["A", "B"], bracket: "S" }]).band, 3, "a two-card combo lifts to 3");
  assert.equal(CS.deckPower([forest, bear], [{ cards: ["A", "B"], bracket: "R" }]).band, 4, "a Ruthless one to 4");
  assert.equal(CS.deckPower([forest, bear], [{ cards: ["A", "B", "C"], bracket: "R" }]).band, 2, "three-card combos don't count");
  const geddon = CS.deckPower([forest, bear, card("Armageddon", "Sorcery", "Destroy all lands.", 4)], null);
  assert.equal(geddon.band, 4, "Manafold's land-denial list lifts to 4");
  assert.equal(geddon.ten, 8);
  assert.equal(CS.deckPower([], null).power, 44, "an empty list reads as 26 + 5 x 3.5, no crash");
  // the summary line: short tags, no sentences, no percentages, never the word bracket
  const line = CS.deckPowerLine(up);
  assert.equal(line.text, ["Strength 5/10", "Low", "1 Game Changer", "1 fast mana", "1 tutor", "fast curve"].join(CS.DOT));
  assert.ok(!/%|bracket|\./i.test(line.text), line.text);
  assert.ok(!/bracket/i.test(line.why), line.why);
  assert.equal(CS.deckPowerLine(null), null);
});

test("cycle 83: labels in title case, short joining words small, inner capitals kept", () => {
  assert.equal(CS.titleCase("Best for your deck"), "Best for Your Deck");
  assert.equal(CS.titleCase("Popular with Zurgo"), "Popular with Zurgo");
  assert.equal(CS.titleCase("the plan you picked"), "The Plan You Picked");
  assert.equal(CS.titleCase("Instants and sorceries"), "Instants and Sorceries");
  assert.equal(CS.titleCase("+1/+1 counters"), "+1/+1 Counters");
  assert.equal(CS.titleCase("Show all 103 cards"), "Show All 103 Cards");
  assert.equal(CS.titleCase("roles vs. this commander's decks"), "Roles vs. This Commander's Decks");
  assert.equal(CS.titleCase("EDHREC top cards"), "EDHREC Top Cards");
  assert.equal(CS.titleCase("Self-mill"), "Self-Mill");
  assert.equal(CS.titleCase(""), "");
  assert.equal(CS.titleCase(null), "");
});

test("cycle 80: Power up pile: file read, deck cards and basics left out, reasons are short tags", () => {
  assert.equal(CS.powerUrl("zurgo-stormrender"), CS.POWER_BASE + "zurgo-stormrender.json");
  assert.equal(CS.powerUrl(""), null);
  assert.equal(CS.powerRead(null), null);
  assert.equal(CS.powerRead({ v: 2, cards: [["Sol Ring", 300]] }), null, "an unknown format is ignored");
  const list = CS.powerRead({ v: 1, n: 500, high: 60, cards: [["Demonic Tutor", 520], ["Sol Ring", 300], ["Plains", 200], ["Bad", "x"], ["Mana Vault", 150]] });
  assert.deepEqual(list.map((x) => x.name), ["Demonic Tutor", "Sol Ring", "Plains", "Mana Vault"]);
  assert.equal(list[0].score, 0.52);
  const sc = (name, id) => ({ id, name });
  const deckNames = CS.deckNameSet ? CS.deckNameSet([{ name: "Sol Ring" }]) : { "sol ring": true };
  const pile = CS.buildPowerPile(list, [sc("Demonic Tutor", "dt"), sc("Sol Ring", "sr"), sc("Plains", "pl"), sc("Mana Vault", "mv")], { mv: { id: "mv", name: "Mana Vault", inclusion: 0.2, synergy: 0.1, onEdhrec: true } }, deckNames);
  assert.deepEqual(pile.cards.map((c) => c.id), ["dt", "mv"], "Sol Ring is in the deck; Plains is a basic");
  assert.equal(pile.key, "power");
  assert.equal(pile.cards[1].inclusion, 0.2, "EDHREC's numbers kept when the page has the card");
  assert.equal(pile.cards[0].section, "power");
  const card = (name, type_line, oracle_text, cmc, gc) =>
    CS.slimCard({ id: "r80-" + name, name, type_line, oracle_text, cmc, mana_cost: "", color_identity: [], keywords: [], game_changer: !!gc });
  assert.equal(CS.powerReason(card("Sol Ring", "Artifact", "{T}: Add {C}{C}.", 1)), ["ramp", "fast mana"].join(CS.DOT));
  const dt = CS.powerReason(card("Demonic Tutor", "Sorcery", "Search your library for a card, put that card into your hand, then shuffle.", 2, true));
  assert.ok(/tutor/.test(dt) && /Game Changer/.test(dt), dt);
  assert.ok(!/%|\./.test(dt), dt);
});

test("cycle 85: All Cards in type groups the way deck sites list them", () => {
  assert.equal(CS.cardGroup("Artifact Creature \u2014 Golem"), "Creatures");
  assert.equal(CS.cardGroup("Artifact Land"), "Lands");
  assert.equal(CS.cardGroup("Legendary Enchantment Creature \u2014 God"), "Creatures");
  assert.equal(CS.cardGroup("Kindred Instant \u2014 Elf"), "Instants");
  assert.equal(CS.cardGroup("Legendary Planeswalker \u2014 Karn"), "Planeswalkers");
  assert.equal(CS.cardGroup("Sorcery // Land"), "Sorceries");
  assert.equal(CS.cardGroup("Artifact \u2014 Equipment"), "Artifacts");
  assert.equal(CS.cardGroup(""), "Other");
  const g = CS.groupDeckRows([
    { name: "Swamp", qty: 3, typeLine: "Basic Land \u2014 Swamp" },
    { name: "Sol Ring", qty: 1, typeLine: "Artifact" },
    { name: "Blood Artist", qty: 1, typeLine: "Creature \u2014 Vampire" },
    { name: "arcane Signet", qty: 1, typeLine: "Artifact" },
  ]);
  assert.deepEqual(g.map((x) => [x.group, x.count, x.rows.map((r) => r.name)]), [
    ["Creatures", 1, ["Blood Artist"]],
    ["Artifacts", 2, ["arcane Signet", "Sol Ring"]],
    ["Lands", 3, ["Swamp"]],
  ]);
  assert.deepEqual(CS.groupDeckRows([]), []);
});

// ---------------------------------------------------------------- cycle 86: a same-job swap doesn't cost the plan
// Roil Elemental (a landfall payoff that also takes a creature) led the swaps for every removal pick in Zimone:
// cycle 78's job-for-job match went past the gates that keep a plan card. Job for job is like for like only when
// the pick also does what the cut card does for the deck's plan.
test("cycle 86: a card that serves the deck's plan isn't the same-job swap for a pick that doesn't", () => {
  const pick = { gives: {}, wants: {} };
  const fn = (...keys) => keys.map((k) => ({ key: k, word: k }));
  // a theme the pick doesn't touch is lost; one it shares isn't; a weak fit's theme word doesn't count
  assert.ok(CS.swapLosesPlan(fn("removal", "theme:landfall"), { tie: 60, avgTie: 67 }, pick, null, 20));
  assert.ok(!CS.swapLosesPlan(fn("removal", "theme:landfall"), { tie: 60, avgTie: 67 }, { gives: {}, wants: { landfall: 1 } }, null, 20));
  assert.ok(!CS.swapLosesPlan(fn("draw", "theme:tokens"), { tie: 27, avgTie: 60 }, pick, null, 20));
  // plain removal for plain removal is like for like
  assert.ok(!CS.swapLosesPlan(fn("removal"), { tie: 19, avgTie: 67 }, pick, null, 20));
  // a card that works with the commander, or has a job in the plan, goes only for a pick with a job of its own
  assert.ok(CS.swapLosesPlan(fn("fuel", "removal"), { tie: 97, planJob: "fuel", engine: true, avgTie: 87 }, pick, null, 20));
  assert.ok(CS.swapLosesPlan(fn("ramp", "draw"), { tie: 71, planJob: "engine", avgTie: 80 }, pick, null, 20));
  assert.ok(!CS.swapLosesPlan(fn("ramp"), { tie: 57, planJob: "engine", avgTie: 67 }, pick, "fuel", 60));
  // the engine flag alone counts only on a card that fits at least as well as the deck's average
  assert.ok(!CS.swapLosesPlan(fn("wipes"), { tie: 34, engine: true, avgTie: 70 }, pick, null, 20), "Austere Command in Sythis");
  assert.ok(CS.swapLosesPlan(fn("removal"), { tie: 73, engine: true, avgTie: 70 }, pick, null, 20));
  // a strong tie-in (75 and up) goes only for a pick that ties in strongly too
  assert.ok(CS.swapLosesPlan(fn("draw"), { tie: 87, avgTie: 85 }, pick, null, 40));
  assert.ok(!CS.swapLosesPlan(fn("draw"), { tie: 87, avgTie: 85 }, pick, null, 80));
  assert.ok(!CS.swapLosesPlan(fn("removal"), null, pick, null, 20));
  // on the page's build (tags and the axis reader loaded): Roil Elemental reads as removal and as a landfall payoff
  const AX = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "data", "axes.json"), "utf8"));
  CS.setCardTags(TAGS20);
  CS.setCardAxes(AX);
  try {
    const prof = CS.deckProfile(zimoneSlims, "Zimone, Mystery Unraveler");
    const syn = CS.deckSynergy(prof, zimoneSlims);
    const opts = { plan: syn.plan, slims: zimoneSlims };
    const cands = CS.cutCandidates(prof, syn, zimoneSlims, opts);
    const roil = cands.find((x) => x.name === "Roil Elemental");
    assert.ok(roil, "the fixture deck runs Roil Elemental");
    assert.ok(roil.fnList.some((f) => f.key === "removal") && roil.fnList.some((f) => f.key === "theme:landfall"), roil.fns);
    const beast = CS.slimCard({ id: "t86", name: "Beast Within", type_line: "Instant", mana_cost: "{2}{G}", cmc: 3, colors: ["G"], color_identity: ["G"],
      oracle_text: "Destroy target permanent. Its controller creates a 3/3 green Beast creature token." });
    assert.deepEqual(CS.cardFunctions(beast, prof, syn.plan).map((f) => f.key), ["removal"]);
    const sw = CS.swapSuggestions(beast, cands, prof, zimoneParsed.cards, {}, opts);
    assert.ok(sw.length > 0, "there is still a swap to offer");
    assert.ok(!sw.some((x) => x.name === "Roil Elemental"), sw.map((x) => x.name + ": " + x.why).join(" | "));
    assert.match(sw[0].why, /^same job: removal/, "plain removal still pairs with the pick: " + sw[0].name + ": " + sw[0].why);
  } finally {
    CS.setCardTags(null);
    CS.setCardAxes(null);
  }
});

// ---------------------------------------------------------------- cycle 88: the plan review's rules (milling, finishers)
// Synthetic decks (type lines with a plain hyphen) and real oracle text where a card is named.
const c88 = (id, typeLine, text, cmc, power) => ({ id: "c88-" + id, name: "C88 " + id, typeLine, cmc: cmc == null ? 2 : cmc, text: text || "", power, toughness: power });
const c88Many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const c88Route = (d) => CS.deckProfile(d, d[0].name).route;

test("cycle 88: milling as fuel is a runs-on plan; milling opponents out is a win only with the pressure", () => {
  const crab = (i) => c88("crab" + i, "Creature - Crab", "Landfall - Whenever a land you control enters, each opponent mills three cards.", 1, 0);
  const selfMill = (i) => c88("mill" + i, "Sorcery", "Mill four cards. You may put a creature card from among them into your hand.", 2);
  const grow = (i) => c88("grow" + i, "Creature - Snake", "When this creature enters, put a +1/+1 counter on target creature.", 2, 2);
  // The Wise Mothman: its mill, the table's included, feeds its counters
  const moth = { id: "c88-moth", name: "The Wise Mothman", typeLine: "Legendary Creature - Insect Mutant", cmc: 4, power: 3, toughness: 3,
    text: "Flying\nWhenever The Wise Mothman enters or attacks, each player gets a rad counter.\nWhenever one or more nonland cards are milled, put a +1/+1 counter on each of up to X target creatures, where X is the number of nonland cards milled this way." };
  const md = [moth].concat(c88Many(6, crab), c88Many(10, selfMill), c88Many(20, grow));
  const mr = c88Route(md);
  const read = CS.planRead(mr);
  assert.deepEqual(read.runs, ["counters", "milling"], JSON.stringify(mr.scores));
  assert.notEqual(read.wins, "mill");
  assert.ok(mr.scores.mill <= 7, "its own mill isn't pressure on opponents");
  assert.ok(mr.scores.graveyard < mr.scores.milling, "milling as fuel, not the graveyard plan");
  assert.equal(CS.routeWin(CS.cardTraits(md[1]), md[1], mr), null, "not 'mills opponents out'");
  // with no milling payoff in the deck or the command zone, milling isn't a plan
  const cap = { id: "c88-cap", name: "C88 Captain", typeLine: "Legendary Creature - Human Soldier", cmc: 3, power: 3, toughness: 3, text: "Whenever C88 Captain attacks, draw a card." };
  assert.ok(c88Route([cap].concat(c88Many(10, selfMill), c88Many(20, grow))).scores.milling <= 7);
  // a commander that mills opponents, with the pressure: mill is the win, and its millers are finishers
  const miller = { id: "c88-mlr", name: "C88 Miller", typeLine: "Legendary Creature - Human Wizard", cmc: 3, power: 1, toughness: 3, text: "Whenever C88 Miller attacks, each opponent mills five cards." };
  const ld = [miller].concat(c88Many(10, crab), c88Many(20, grow));
  const lr = c88Route(ld);
  assert.equal(CS.planRead(lr).wins, "mill");
  const ct = CS.cardTraits(ld[1]);
  assert.equal(CS.routeWin(ct, ld[1], lr), "mills opponents out");
  // "mills opponents out" only when mill is the read's win plan, not just somewhere in it
  assert.equal(CS.routeWin(ct, ld[1], { kind: "counters", also: ["aggro", "mill"] }), null);
  assert.ok(CS.PLAN_WORDS.milling && CS.ROUTE_WORDS.milling);
});

test("cycle 88: goad reads 'is also goaded', and a deck lists closers when its win isn't the main plan", () => {
  const hot = { id: "c88-hp", name: "Hot Pursuit", typeLine: "Enchantment", cmc: 2,
    text: "When Hot Pursuit enters, suspect target creature an opponent controls. As long as Hot Pursuit remains on the battlefield, that creature is also goaded.\nAt the beginning of combat on your turn, if two or more players have lost the game, gain control of all goaded and/or suspected creatures until end of turn. Untap them. They gain haste until end of turn." };
  const ht = CS.cardTraits(hot);
  assert.ok(ht.gives.forced && ht.wants.forced);
  const goad = { kind: "goad", also: ["fights"] };
  assert.equal(CS.routeWin(ht, hot, goad), "makes forced attacks pay off");
  const quasit = { id: "c88-bq", name: "Bothersome Quasit", typeLine: "Creature - Demon", cmc: 3, power: 3, toughness: 2,
    text: "Menace\nGoaded creatures your opponents control can't block.\nWhenever you cast a noncreature spell, goad target creature an opponent controls." };
  assert.equal(CS.routeWin(CS.cardTraits(quasit), quasit, goad), "makes forced attacks pay off");
  const plain = { id: "c88-pg", name: "C88 Goad", typeLine: "Instant", cmc: 1, text: "Goad target creature. Draw a card." };
  assert.equal(CS.routeWin(CS.cardTraits(plain), plain, goad), null, "goading alone isn't a finisher");
  const duo = { id: "c88-fd", name: "Fiendish Duo", typeLine: "Creature - Devil", cmc: 6, power: 4, toughness: 4,
    text: "First strike\nIf a source would deal damage to an opponent, it deals double that damage to that player instead." };
  assert.equal(CS.routeWin(CS.cardTraits(duo), duo, goad), "doubles the damage that gets through");
  // a team swing: the team gets through, or grows all at once
  const herald = { id: "c88-hs", name: "Herald of Secret Streams", typeLine: "Creature - Merfolk Warrior", cmc: 4, power: 2, toughness: 3, text: "Creatures you control with +1/+1 counters on them can't be blocked." };
  assert.equal(CS.routeWin(CS.cardTraits(herald), herald, { kind: "counters", also: [] }), "gets the team through");
  const crusade = c88("crusade", "Enchantment", "Whenever a creature you control enters, put a +1/+1 counter on each creature you control.", 5);
  assert.equal(CS.routeWin(CS.cardTraits(crusade), crusade, { kind: "go-wide", also: [] }), "grows the whole team");
  // commander damage: gear that gets the commander through, not "can't be blocked by more than one"
  const volt = { kind: "voltron", also: [] };
  const cloak = { id: "c88-wc", name: "Whispersilk Cloak", typeLine: "Artifact - Equipment", cmc: 3, text: "Equipped creature can't be blocked and has shroud.\nEquip {2}" };
  assert.equal(CS.routeWin(CS.cardTraits(cloak), cloak, volt), "gets your commander through");
  const alpha = { id: "c88-aa", name: "Alpha Authority", typeLine: "Enchantment - Aura", cmc: 2, text: "Enchant creature\nEnchanted creature has hexproof and can't be blocked by more than one creature." };
  assert.equal(CS.routeWin(CS.cardTraits(alpha), alpha, volt), null);
});

test("cycle 88 review: an aimed mill keeps the mill win; counters on a few targets aren't the team; low-precision closers are backup", () => {
  const crab = (i) => c88("rcrab" + i, "Creature - Crab", "Landfall - Whenever a land you control enters, each opponent mills three cards.", 1, 0);
  const grow = (i) => c88("rgrow" + i, "Creature - Snake", "When this creature enters, put a +1/+1 counter on target creature.", 2, 2);
  // a commander that pays off milling and mills a player or each opponent aims at their libraries (The Wise Mothman, which
  // gives every player rad counters, is the milling engine: the cycle 88 test above)
  const zellix = { id: "c88-zx", name: "Zellix, Sanity Flayer", typeLine: "Legendary Creature - Horror", cmc: 3, power: 2, toughness: 3,
    text: "Whenever a player mills one or more creature cards, you create a 1/1 black Horror creature token.\n{1}, {T}: Target player mills three cards." };
  const saruman = { id: "c88-sa", name: "Saruman of Many Colors", typeLine: "Legendary Creature - Avatar Wizard", cmc: 6, power: 5, toughness: 4,
    text: "Whenever you cast your second spell each turn, each opponent mills two cards. When one or more cards are milled this way, exile target enchantment, instant, or sorcery card with equal or lesser mana value than that spell from an opponent's graveyard. Copy the exiled card. You may cast the copy without paying its mana cost." };
  [zellix, saruman].forEach((cmd) => {
    const d = [cmd].concat(c88Many(10, crab), c88Many(20, grow));
    const r = c88Route(d);
    assert.equal(CS.planRead(r).wins, "mill", cmd.name + " " + JSON.stringify(r.scores));
    assert.equal(CS.routeWin(CS.cardTraits(d[1]), d[1], r), "mills opponents out", cmd.name);
  });
  // Rishkar, Peema Renegade: counters on each of up to two targets don't grow the whole team
  const rish = { id: "c88-rk", name: "Rishkar, Peema Renegade", typeLine: "Legendary Creature - Elf Druid", cmc: 3, power: 2, toughness: 2,
    text: "When Rishkar, Peema Renegade enters, put a +1/+1 counter on each of up to two target creatures.\nEach creature you control with a counter on it has \"{T}: Add {G}.\"" };
  assert.equal(CS.routeWin(CS.cardTraits(rish), rish, { kind: "counters", also: ["go-wide"] }), null);
  // trample alone on gear doesn't get the commander through (Shadowspear); evasion gear and team-wide counters are backup
  // finishers, the commander and a team that gets through stay main
  const spear = { id: "c88-ss", name: "Shadowspear", typeLine: "Legendary Artifact - Equipment", cmc: 1,
    text: "Equipped creature gets +1/+1 and has trample and lifelink.\n{1}: Permanents your opponents control lose hexproof and indestructible until end of turn.\nEquip {2}" };
  const cloak = { id: "c88-wc", name: "Whispersilk Cloak", typeLine: "Artifact - Equipment", cmc: 3, text: "Equipped creature can't be blocked and has shroud.\nEquip {2}" };
  const crusade = { id: "c88-cc", name: "Cathars' Crusade", typeLine: "Enchantment", cmc: 5, text: "Whenever a creature you control enters, put a +1/+1 counter on each creature you control." };
  const herald = { id: "c88-hs", name: "Herald of Secret Streams", typeLine: "Creature - Merfolk Warrior", cmc: 4, power: 2, toughness: 3, text: "Creatures you control with +1/+1 counters on them can't be blocked." };
  const volt = { kind: "voltron", also: ["counters"], gear: 2, heroic: 0 };
  assert.equal(CS.routeWin(CS.cardTraits(spear), spear, volt), null, "trample alone");
  const cap = { id: "c88-vc", name: "C88 Champion", typeLine: "Legendary Creature - Human Knight", cmc: 3, power: 3, toughness: 3, text: "Whenever C88 Champion attacks, it gets +2/+0 until end of turn." };
  const deck = [cap, spear, cloak, crusade, herald].concat(c88Many(20, grow));
  const prof = CS.deckProfile(deck, cap.name);
  prof.route = volt;
  const byId = {}, fits = {};
  deck.forEach((s) => {
    byId[s.id] = s;
    fits[s.id] = 50;
  });
  const wins = CS.gamePlan(prof, byId, fits).wins;
  const of = (name) => wins.find((w) => w.name === name);
  const show = wins.map((w) => w.name + ": " + w.why + (w.backup ? " (backup)" : "")).join(" | ");
  assert.ok(!of("Shadowspear"), show);
  assert.ok(of("Whispersilk Cloak") && of("Whispersilk Cloak").why === "gets your commander through" && of("Whispersilk Cloak").backup, show);
  assert.ok(of("Cathars' Crusade") && of("Cathars' Crusade").why === "grows the whole team" && of("Cathars' Crusade").backup, show);
  assert.ok(of("Herald of Secret Streams") && !of("Herald of Secret Streams").backup, show);
  assert.ok(of(cap.name) && of(cap.name).commander && !of(cap.name).backup, show);
  assert.equal(wins.filter((w) => !w.backup).length, 2, "the backups don't count toward CS.WIN_MIN: " + show);
});

// ---------------------------------------------------------------- cycle 84: the cut order reads the commander's table
// Labs 68-71 (the scoring work): today's cut score plus the share of the commander's own decks that run a card finds a
// card planted from another deck far more often, and an owner's staple almost never leads. The lab ranked the raw
// pool; here the order is used inside the lists the app shows (cut ideas, the back-to-100 fill, cut mode's extras).
test("cycle 84: with the commander's table the cut order follows the share of its decks; without one today's order stands", () => {
  assert.equal(CS.shareTerm(1), 1);
  assert.equal(CS.shareTerm(0), 0);
  assert.equal(CS.shareTerm(0.001), 0);
  assert.ok(Math.abs(CS.shareTerm(0.01) - 1 / 3) < 1e-9 && Math.abs(CS.shareTerm(0.1) - 2 / 3) < 1e-9);
  assert.ok(Math.abs(CS.cutOrder(0.6, 0.1) - (0.15 * 0.6 - 0.4 * (2 / 3))) < 1e-9);
  // Dec 10: no numbers; "popular with this commander" and its deviations
  assert.equal(CS.shareTag(0), "rare with this commander");
  assert.equal(CS.shareTag(0.005), "rare with this commander");
  assert.equal(CS.shareTag(0.034), "uncommon with this commander");
  assert.equal(CS.shareTag(0.099), "uncommon with this commander");
  assert.equal(CS.shareTag(0.2), null);
  assert.equal(CS.shareTag(0.25), "popular with this commander");
  assert.equal(CS.shareTag(0.25, true), null, "the lists that offer cuts only say when a card is off the beaten path");
  assert.equal(CS.shareReason(0.5), "Popular with this commander");
  assert.equal(CS.shareReason(0.2), null);
  assert.equal(CS.shareReason(null), null);
  // no table: order is the cut score and nothing moves
  const plain = CS.cutCandidates(zimoneProfile, zimoneSyn, zimoneSlims, {});
  assert.ok(plain.every((x) => x.order === x.cut && x.share === null));
  // a table where half the commander's decks run every card but one
  const tail = {};
  zimoneSlims.forEach((sl) => { if (sl.name !== "Scroll of Fate") tail[sl.name] = 500; });
  const tab = CS.tableRead({ v: 2, n: 500, cards: ["Sol Ring", "Arcane Signet", "Counterspell"], sh: [900, 600, 400], a: tail, s: 0.1, d: [9999, 5000, 2500], t: "Da<" });
  assert.ok(tab);
  // (every card dated before the table's snapshot, as a pasted deck's older printings are)
  const dated = zimoneSlims.map((sl) => Object.assign({}, sl, { released: null, printed: "2024-01-01" }));
  const dProf = CS.deckProfile(dated, "Zimone, Mystery Unraveler");
  const dSyn = CS.deckSynergy(dProf, dated);
  const withT = CS.cutCandidates(dProf, dSyn, dated, { table: tab });
  const by = (n) => withT.find((x) => x.name === n);
  assert.equal(by("Scroll of Fate").share, 0);
  assert.equal(by("Sol Ring").share, 0.9);
  assert.equal(by("Mirri's Guile").share, 0.5);
  assert.ok(Math.abs(by("Sol Ring").order - CS.cutOrder(by("Sol Ring").cut, 0.9)) < 1e-9);
  assert.equal(by("Sol Ring").cut, plain.find((x) => x.name === "Sol Ring").cut, "the cut score itself is unchanged");
  assert.ok(withT.filter((x) => !x.land).every((x) => x.name === "Scroll of Fate" || by("Scroll of Fate").order > x.order), "the one card no deck runs goes first");
  // EDHREC's page is newer than the table: where it shows more decks, its number stands
  const edh = {};
  edh[CS.nameKey("Scroll of Fate")] = { inclusion: 0.8 };
  assert.equal(CS.cutCandidates(dProf, dSyn, dated, { table: tab, edhrec: edh }).find((x) => x.name === "Scroll of Fate").share, 0.8);
  // a card newer than the table has no share: the middle share of the deck's spells, so its cut score places it
  const young = dated.map((sl) => (sl.name === "Scroll of Fate" ? Object.assign({}, sl, { released: "2026-02-01", printed: "2026-02-01" }) : sl));
  const yProf = CS.deckProfile(young, "Zimone, Mystery Unraveler");
  const ySyn = CS.deckSynergy(yProf, young);
  const y = CS.cutCandidates(yProf, ySyn, young, { table: tab }).find((x) => x.name === "Scroll of Fate");
  assert.equal(y.share, null);
  assert.ok(Math.abs(y.order - CS.cutOrder(y.cut, 0.5)) < 1e-9, "the deck's middle share is 50% here");
  // a reprint hides the first date: off the table with a printing newer than the table (or no date) is unknown, not zero
  for (const p of ["2025-11-21", null]) {
    const re = dated.map((sl) => (sl.name === "Scroll of Fate" ? Object.assign({}, sl, { released: null, printed: p }) : sl));
    assert.equal(CS.cutCandidates(CS.deckProfile(re, "Zimone, Mystery Unraveler"), dSyn, re, { table: tab }).find((x) => x.name === "Scroll of Fate").share, null, String(p));
  }
  assert.equal(CS.slimCard({ id: "t76", name: "Reprinted", type_line: "Artifact", oracle_text: "", reprint: true, released_at: "2025-11-21" }).printed, "2025-11-21");
  assert.equal(CS.slimCard({ id: "t76", name: "Reprinted", type_line: "Artifact", oracle_text: "", reprint: true, released_at: "2025-11-21" }).released, null);
  // a card printed two months before the snapshot has too little of it to say "almost no decks" (Mog, Moogle Warrior)
  const mog = dated.map((sl) => (sl.name === "Scroll of Fate" ? Object.assign({}, sl, { released: "2025-06-13", printed: "2025-06-13" }) : sl));
  assert.equal(CS.cutCandidates(CS.deckProfile(mog, "Zimone, Mystery Unraveler"), dSyn, mog, { table: tab }).find((x) => x.name === "Scroll of Fate").share, null);
  // a card kept for its interaction job isn't one of "the weakest others" in cut mode or the fill
  assert.ok(CS.cutWanted({ tie: 60, keep: 0.4, planJob: null, job: "answers" }));
  assert.ok(!CS.cutWanted({ tie: 60, keep: 0.4, planJob: null, job: null }));
  // the lists: cut ideas in the order, the fill follows it and says what the table says
  const ideas = CS.cutSuggestions(dProf, dSyn, dated, { table: tab });
  for (let i = 1; i < ideas.length; i++) assert.ok(ideas[i - 1].order >= ideas[i].order);
  // the fill deals in cut mode's tiers: the weakest others by the order, then cards the deck wants, then role cards
  // it is short on. Scroll of Fate (no deck runs it here) leads its tier
  const all = CS.fillCuts(ideas, dProf, dSyn, dated, { table: tab }, 99).slice(ideas.length);
  const tierOf = (f) => { const x = by(f.name); return x.locked || x.staple ? 2 : CS.cutWanted(x) ? 1 : 0; };
  for (let i = 1; i < all.length; i++) {
    assert.ok(tierOf(all[i - 1]) <= tierOf(all[i]), all[i - 1].name + " before " + all[i].name);
    if (tierOf(all[i - 1]) === tierOf(all[i])) assert.ok(by(all[i - 1].name).order >= by(all[i].name).order, "order within a tier");
  }
  const scroll = all.find((f) => f.name === "Scroll of Fate");
  assert.equal(all.filter((f) => tierOf(f) === tierOf(scroll))[0].name, "Scroll of Fate");
  assert.ok(scroll.filler && /^One of the weakest cards left \u00b7 rare with this commander/.test(scroll.reasons[0]) && scroll.reasons.length === 1, scroll.reasons.join(" / ")); // the label follows the reason
  const half = all.find((f) => f.name !== "Scroll of Fate" && !f.roles.length);
  assert.equal(half.reasons[0], "One of the weakest cards left in the deck", "at 50% the table has nothing to say");
  const roleLow = CS.fillCuts([], dProf, dSyn, dated, { table: CS.tableRead({ v: 2, n: 500, cards: ["Sol Ring", "Arcane Signet", "Counterspell"], sh: [900, 600, 5], a: tail, s: 0.1, d: [9999, 5000, 2500], t: "Da<" }) }, 99).find((f) => f.name === "Counterspell");
  assert.equal(roleLow.reasons[0], "One of the weakest cards left \u00b7 rare with this commander \u00b7 fills a role, so check it");
  const noT = CS.cutSuggestions(zimoneProfile, zimoneSyn, zimoneSlims, {});
  const fill0 = CS.fillCuts(noT, zimoneProfile, zimoneSyn, zimoneSlims, {}, noT.length + 3);
  assert.ok(fill0.slice(noT.length).every((x) => /^One of the weakest cards left in the deck/.test(x.reasons[0])));
  // cut mode's extras: weakest first by the same order
  const deal = CS.cutDeal([], withT.filter((x) => !x.land && !x.locked && !x.staple), { cuts: {}, kept: {}, over: 0 });
  const dealt = deal.map((d) => d.x.order);
  for (let i = 1; i < dealt.length; i++) assert.ok(dealt[i - 1] >= dealt[i], "deal order");
  // the label follows the reason and isn't said twice (the cut note carries the same words)
  const twice = CS.cutDeal([], [{ id: "x1", name: "X", cut: 0.5, order: 0.1, tie: 50, keep: 0.3, share: 0.03, reasons: ["Uncommon with this commander", "Only in 3% of this commander's decks"] }], { cuts: {}, kept: {}, over: 0 });
  assert.equal(twice.length, 1);
  // why it might stay: the table's share counts where the page has no number for the card
  assert.deepEqual(CS.whyStay({ share: 0.4, inc: null }), ["Popular with this commander"]);
  assert.deepEqual(CS.whyStay({ share: 0.2, inc: 0.2 }), []);
  assert.deepEqual(CS.whyStay({ share: null, inc: 0.3 }), ["Popular with this commander"]);
  assert.deepEqual(twice[0].reasons, ["Among the weakest \u00b7 weaker card \u00b7 uncommon with this commander"]);
});
// ---------------------------------------------------------------- cycle 89: how it closes
const c89mk = (name, type, text, o) =>
  CS.slimCard(
    Object.assign(
      {
        id: "c89-" + name,
        name: name,
        type_line: type,
        oracle_text: text,
        color_identity: ["G"],
        mana_cost: "{2}{G}",
        cmc: 3,
      },
      o || {},
    ),
  );
const c89fill = (n) =>
  Array.from({ length: n }, (_, i) =>
    c89mk("Filler Bear " + i, "Creature", "", {
      power: "2",
      toughness: "2",
    }),
  );
const C89_HOOF = c89mk(
  "Test Hoof",
  "Creature",
  "Trample\nWhen this creature enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.",
  { power: "5", toughness: "5" },
);
const C89_CMD = c89mk("Plain Leader", "Legendary Creature", "", {
  power: "2",
  toughness: "2",
});
const C89_DATA = {
  v: 1,
  codes: { a: "overrun", b: "extra-turn", c: "force-attacker" },
  cards: {
    "plain beast": "40",
    "swing spell": "a",
    "turn spell": "b",
    "goad card": "c",
    "small ping": "20",
  },
};

test("cycle 89: the closer chance is a hypergeometric draw, a tutor is half a copy", () => {
  // 3 closers in a 99-card library, 15 cards seen by turn 8: 1 - (84*83*82)/(99*98*97)
  assert.ok(
    Math.abs(CS.drawChance(3, 15, 99) - (1 - (84 * 83 * 82) / (99 * 98 * 97))) <
      1e-12,
  );
  assert.equal(CS.drawChance(0, 15, 99), 0);
  assert.equal(
    CS.drawChance(2, 15, 12),
    1,
    "a library smaller than the cards seen",
  );
  assert.ok(
    CS.drawChance(1.5, 15, 99) > CS.drawChance(1, 15, 99) &&
      CS.drawChance(1.5, 15, 99) < CS.drawChance(2, 15, 99),
  );
  assert.equal(CS.CLOSE_SEEN, 15);
});

test("cycle 89: closer types from the finisher reasons, win combos and the plan's own closing types", () => {
  assert.equal(CS.closerTypeOf("drains the table as creatures die"), "drain");
  assert.equal(CS.closerTypeOf("gives an extra combat"), "swing");
  assert.equal(
    CS.closerTypeOf("commander damage, it grows itself with counters"),
    "cmdr",
  );
  assert.equal(CS.closerTypeOf("mills opponents out"), "mill");
  assert.equal(CS.closerTypeOf("something new"), "other");
  assert.equal(
    CS.comboWins({ produces: ["Exile your library", "Win the game"] }),
    true,
  );
  assert.equal(CS.comboWins({ produces: ["Near-infinite mill"] }), true);
  assert.equal(
    CS.comboWins({
      produces: ["Infinite colorless mana", "Infinite storm count"],
    }),
    false,
  );
  assert.deepEqual(CS.closeTypesFor({ kind: "aggro", also: [] }, null), [
    "swing",
  ]);
  assert.deepEqual(CS.closeTypesFor({ kind: "milling", also: [] }, "cmdr"), [
    "cmdr",
    "swing",
  ]);
  assert.deepEqual(CS.closeTypesFor(null, null), ["swing", "drain"]);
});

test("cycle 89: closers from the finisher rules, the owner propensity and Tagger tags; nothing breaks without the file", () => {
  CS.setClosers(null);
  assert.equal(CS.hasClosers(), false);
  assert.equal(CS.closerInfo("Plain Beast"), null);
  const deck = [C89_CMD, C89_HOOF].concat(c89fill(30));
  const prof = CS.deckProfile(deck, "Plain Leader");
  const hoof = CS.closerOf(C89_HOOF, prof);
  assert.equal(hoof.type, "swing");
  assert.equal(hoof.main, true);
  const beast = c89mk("Plain Beast", "Creature", "", {
    power: "3",
    toughness: "3",
  });
  assert.equal(
    CS.closerOf(beast, prof),
    null,
    "no file: a vanilla creature is no closer",
  );
  const noFile = CS.closingCheck(prof, deck, {});
  assert.ok(
    noFile.closers.some((x) => x.name === "Test Hoof"),
    "the finisher rules work alone",
  );
  assert.equal(CS.setClosers(C89_DATA), true);
  try {
    const b = CS.closerOf(beast, prof);
    assert.equal(b.main, true);
    assert.equal(b.p, 0.4);
    assert.equal(b.type, "other", "owners file it, no rule types it");
    assert.equal(b.why, null, "no filler reason: the type is the reason");
    const swing = c89mk("Swing Spell", "Sorcery", "Draw a card.");
    assert.equal(CS.closeCombat(prof, deck), true, "30 creatures");
    assert.equal(
      CS.closerOf(swing, prof, { combat: CS.closeCombat(prof, deck) }).type,
      "swing",
      "a team-swing tag counts in a creature deck",
    );
    const spells = CS.deckProfile(
      [C89_CMD].concat(
        Array.from({ length: 30 }, (_, i) =>
          c89mk("Spell " + i, "Instant", "Draw a card."),
        ),
      ),
      "Plain Leader",
    );
    assert.equal(
      CS.closerOf(swing, spells),
      null,
      "and not in a deck with no creatures",
    );
    const turns = CS.closerOf(
      c89mk("Turn Spell", "Sorcery", "Draw a card."),
      spells,
    );
    assert.equal(turns.type, "turns");
    assert.equal(turns.main, true);
    const goad = CS.closerOf(
      c89mk("Goad Card", "Enchantment", "Draw a card."),
      prof,
    );
    assert.equal(goad.type, "goad");
    assert.equal(goad.main, false, "forced attacks are backup");
    const forces = (text) => CS.closerOf(c89mk("Goad Card", "Artifact", text), prof);
    assert.equal(forces("{2}, Sacrifice this artifact: Choose one \u2014\n\u2022 Goad target creature.\n\u2022 Draw a card."), null, "one goad, once, closes nothing");
    ["Goad all creatures you don't control.", "Whenever a creature you control attacks, goad target creature.", "Goad up to two target creatures."].forEach((text) =>
      assert.equal(forces(text).type, "goad", text));
    // a small drain the rules call backup is main when owners file it as a finisher often enough
    const ping = c89mk(
      "Small Ping",
      "Creature",
      "Whenever a creature you control dies, each opponent loses 1 life.",
      { power: "1", toughness: "1" },
    );
    CS.setClosers({ v: 1, codes: {}, cards: {} });
    assert.equal(CS.closerOf(ping, prof).main, false);
    CS.setClosers(C89_DATA);
    assert.equal(CS.closerOf(ping, prof).main, true);
    assert.equal(CS.closerOf(ping, prof).type, "drain");
  } finally {
    CS.setClosers(null);
  }
});

test("cycle 89: the commander counts when it closes", () => {
  const zc = CS.closingCheck(zurgoProfile, deckSlims, {});
  assert.equal(zc.cmd.type, "drain", "Zurgo's own drain");
  assert.equal(zc.closers[0].commander, true);
  assert.equal(
    zc.closers[0].copies,
    0,
    "the commander isn't drawn from the 99",
  );
  assert.ok(zc.tags.indexOf("commander closes") !== -1);
  const flier = c89mk(
    "Sky Grower",
    "Legendary Creature",
    "Flying\nWhenever Sky Grower attacks, put a +1/+1 counter on each of up to two target creatures.",
    { power: "3", toughness: "3" },
  );
  const deck = [flier].concat(c89fill(40));
  const prof = CS.deckProfile(deck, "Sky Grower");
  const hit = CS.commanderCloses(prof, deck, CS.deckSynergy(prof, deck).game);
  assert.equal(hit.type, "cmdr");
  const ground = c89mk(
    "Ground Grower",
    "Legendary Creature",
    "Whenever Ground Grower attacks, put a +1/+1 counter on target creature.",
    { power: "3", toughness: "3" },
  );
  const gdeck = [ground].concat(c89fill(40));
  const gprof = CS.deckProfile(gdeck, "Ground Grower");
  assert.equal(
    CS.commanderCloses(gprof, gdeck, CS.deckSynergy(gprof, gdeck).game),
    null,
    "no evasion, no commander damage closer",
  );
});

test("cycle 89: the check counts closers from the 99, tutors that find one at half, and flags a thin deck", () => {
  const ctutor = c89mk(
    "Beast Finder",
    "Sorcery",
    "Search your library for a creature card, reveal it, put it into your hand, then shuffle.",
  );
  const atutor = c89mk(
    "Relic Finder",
    "Sorcery",
    "Search your library for an artifact card, reveal it, put it into your hand, then shuffle.",
  );
  const deck = [C89_CMD, C89_HOOF, ctutor, atutor].concat(c89fill(95));
  const prof = CS.deckProfile(deck, "Plain Leader");
  const ck = CS.closingCheck(prof, deck, {});
  assert.equal(ck.library, 98);
  assert.equal(ck.main, 1);
  assert.deepEqual(
    ck.tutors,
    ["Beast Finder"],
    "a tutor that can't find the closer doesn't count",
  );
  assert.equal(ck.copies, 1.5);
  assert.ok(Math.abs(ck.chance - CS.drawChance(1.5, 15, 98)) < 1e-12);
  assert.equal(ck.low, true);
  assert.ok(ck.tags.indexOf("aim for " + CS.WIN_MIN + "+") !== -1);
  assert.equal(ck.byType[0].type, "swing");
  // two main closers but under 50% by turn 8 still flags
  const hoof2 = c89mk(
    "Test Hoof Two",
    "Creature",
    "When this creature enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.",
    { power: "5", toughness: "5" },
  );
  const deck2 = [C89_CMD, C89_HOOF, hoof2].concat(c89fill(96));
  const ck2 = CS.closingCheck(CS.deckProfile(deck2, "Plain Leader"), deck2, {});
  assert.equal(ck2.main, 2);
  assert.ok(
    ck2.chance < 0.5 &&
      ck2.low === true &&
      ck2.tags.indexOf("few to draw") !== -1,
  );
  // eight closers: no flag
  const many = Array.from({ length: 8 }, (_, i) =>
    c89mk(
      "Hoof " + i,
      "Creature",
      "When this creature enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.",
      { power: "5", toughness: "5" },
    ),
  );
  const deck3 = [C89_CMD].concat(many, c89fill(90));
  const ck3 = CS.closingCheck(CS.deckProfile(deck3, "Plain Leader"), deck3, {});
  assert.ok(ck3.chance > 0.5 && ck3.low === false, String(ck3.chance));
  // win combos: one in the deck counts as a main way to win; a one-card-away win combo points to the Combos pile
  const combos = {
    inDeck: [{ cards: ["A", "B"], produces: ["Infinite lifeloss"] }],
    oneAway: [
      { name: "Missing Piece", combos: [{ produces: ["Win the game"] }] },
      {
        name: "Mana Piece",
        combos: [{ produces: ["Infinite colorless mana"] }],
      },
    ],
  };
  const ck4 = CS.closingCheck(CS.deckProfile(deck, "Plain Leader"), deck, {
    combos: combos,
  });
  assert.equal(ck4.main, 2);
  assert.equal(ck4.combosIn, 1);
  assert.deepEqual(ck4.combosAway, ["Missing Piece"]);
});

test("cycle 89: the Closers pile keeps to cards not in the deck, in the colors, of the deck's closing type, with no popularity words", () => {
  const off = CS.CLOSER_OFFTYPE;
  CS.CLOSER_OFFTYPE = 0;
  try {
    const deck = [C89_CMD, C89_HOOF].concat(c89fill(40));
    const prof = CS.deckProfile(deck, "Plain Leader");
    const ck = CS.closingCheck(prof, deck, {});
    ck.types = ["swing"];
    const inColor = c89mk(
      "Green Hoof",
      "Sorcery",
      "Creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.",
    );
    const offColor = c89mk(
      "Red Hoof",
      "Sorcery",
      "Creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.",
      { color_identity: ["R"], mana_cost: "{2}{R}" },
    );
    const alt = c89mk(
      "Green Win",
      "Enchantment",
      "At the beginning of your upkeep, if you control 100 creatures, you win the game.",
    );
    const plain = c89mk("Green Draw", "Sorcery", "Draw two cards.");
    const forest = c89mk("Forest", "Basic Land", "({T}: Add {G}.)", {
      color_identity: ["G"],
    });
    const deckNames = {};
    deck.forEach((s) => (deckNames[CS.nameKey(s.name)] = true));
    const pile = CS.closerPile(
      ck,
      prof,
      [C89_HOOF, inColor, offColor, alt, plain, forest],
      { deckNames: deckNames, colors: ["G"] },
    );
    assert.deepEqual(
      pile.map((x) => x.name),
      ["Green Hoof"],
    );
    assert.equal(pile[0].type, "swing");
    assert.equal(pile[0].label, "team swing");
    pile.forEach((x) =>
      x.tags.forEach((t) => {
        assert.ok(
          !/popular|decks|share|staple|%|play rate|run it|common/i.test(t),
          t,
        );
        assert.ok(t.length <= 40 && !/\.$/.test(t), t);
      }),
    );
    ck.types = ["swing", "alt"];
    const both = CS.closerPile(ck, prof, [inColor, alt], {
      deckNames: deckNames,
      colors: ["G"],
      best: { "green win": 0, "green hoof": 1 },
    });
    assert.deepEqual(
      both.map((x) => x.name),
      ["Green Win", "Green Hoof"],
      "best place leads when propensity is unknown",
    );
  } finally {
    CS.CLOSER_OFFTYPE = off;
  }
});

test("cycle 89: a closer of another type follows the deck's own at CLOSER_OFFTYPE; the shipped closer file loads", () => {
  assert.ok(CS.CLOSER_OFFTYPE > 0 && CS.CLOSER_OFFTYPE < 1, "other closer types are kept, weighted down");
  const deck = [C89_CMD, C89_HOOF].concat(c89fill(40));
  const prof = CS.deckProfile(deck, "Plain Leader");
  const ck = CS.closingCheck(prof, deck, {});
  ck.types = ["swing"];
  const swing = c89mk(
    "Green Hoof",
    "Sorcery",
    "Creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.",
  );
  const alt = c89mk(
    "Green Win",
    "Enchantment",
    "At the beginning of your upkeep, if you control 100 creatures, you win the game.",
  );
  const pile = CS.closerPile(ck, prof, [alt, swing], {
    deckNames: {},
    colors: ["G"],
    best: { "green win": 0, "green hoof": 1 },
  });
  assert.deepEqual(
    pile.map((x) => x.name),
    ["Green Hoof", "Green Win"],
    "the deck's own closing type leads a close second place",
  );
  assert.ok(pile[1].score < pile[0].score);
  const raw = fs.readFileSync(path.join(__dirname, "..", "data", "closers.json"), "utf8");
  assert.ok(/^[\x20-\x7e]*$/.test(raw), "plain ASCII");
  assert.ok(raw.length < 64000, "small enough to load with the page");
  const file = JSON.parse(raw);
  try {
    assert.equal(CS.setClosers(file), true);
    Object.keys(file.cards).forEach((k) => {
      assert.ok(/^(\d{1,2})?[a-z]*$/.test(file.cards[k]) && file.cards[k], k);
      assert.equal(k, CS.nameKey(k), "keys are name keys");
    });
    Object.keys(file.codes).forEach((ch) => assert.ok(/^[a-z]$/.test(ch) && typeof file.codes[ch] === "string"));
    assert.ok(Object.keys(file.cards).length > 500);
    const hoof = CS.closerInfo("Craterhoof Behemoth");
    assert.ok(hoof && hoof.p >= CS.CLOSER_PROP, "Craterhoof is a closer by propensity");
    assert.equal(CS.closerInfo("Lightning Greaves"), null);
    assert.deepEqual(Object.keys(file).sort(), ["built", "cards", "codes", "p0", "source", "v"], "no other data (no prices)");
  } finally {
    CS.setClosers(null);
  }
});

test("cycle 89 page: the closing check as a game plan line (CS.closeItem, CS.gamePlanItems' last line)", () => {
  const D = CS.DOT;
  const check = {
    main: 6,
    backup: 3,
    chance: 0.722,
    cmd: { type: "drain", why: "drains the table" },
    low: false,
    byType: [
      { type: "swing", label: "team swing", main: 0, backup: 2 },
      { type: "drain", label: "drain", main: 5, backup: 0 },
      { type: "big", label: "big threat", main: 1, backup: 1 },
      { type: "other", label: "closer", main: 0, backup: 0 },
    ],
  };
  const it = CS.closeItem(check);
  assert.equal(it.key, "close");
  assert.equal(it.head, "Closers: 6 main" + D + "3 backup" + D + "72% by turn 8" + D + "commander closes");
  assert.equal(it.why, "Main: Drain 5, Big Threat 1" + D + "Backup: Team Swing 2, Big Threat 1");
  assert.equal(it.low, false);
  assert.equal(it.flag, "");
  // short tags, no sentences, no popularity words
  [it.head, it.why].forEach((t) => {
    assert.ok(!/\.$/.test(t), "no closing period: " + t);
    assert.ok(!/decks|popular|staple|%\s*of/i.test(t), "no popularity words: " + t);
  });
  // low: fewer than CS.WIN_MIN main closers, or under half a chance; "other" reads as Other
  const few = CS.closeItem({ main: 1, backup: 0, chance: 0.31, cmd: null, low: true, byType: [{ type: "other", label: "closer", main: 1, backup: 0 }] });
  assert.equal(few.head, "Closers: 1 main" + D + "31% by turn 8");
  assert.equal(few.why, "Main: Other 1");
  assert.equal(few.low, true);
  assert.equal(few.flag, "aim for " + CS.WIN_MIN + "+");
  const thin = CS.closeItem({ main: 3, backup: 0, chance: 0.42, cmd: null, low: true, byType: [{ type: "burn", label: "burn", main: 3, backup: 0 }] });
  assert.equal(thin.flag, "few to draw");
  assert.equal(CS.closeItem({ main: 0, backup: 0, chance: 0, cmd: null, low: true, byType: [] }).why, "no closer found");
  assert.equal(CS.closeItem(null), null);
  // the game plan's items: the same lines as before, then the check's line last
  const deck = [C89_CMD, C89_HOOF].concat(c89fill(40));
  const prof = CS.deckProfile(deck, "Plain Leader");
  const game = CS.deckSynergy(prof, deck).game;
  const before = CS.gamePlanItems(game, 0);
  const real = CS.closingCheck(prof, deck, { game });
  const after = CS.gamePlanItems(game, 0, real);
  assert.deepEqual(after.slice(0, before.length), before, "the other lines don't change");
  assert.equal(after.length, before.length + 1);
  assert.deepEqual(after[after.length - 1], CS.closeItem(real));
  assert.ok(/^Closers: \d+ main/.test(after[after.length - 1].head));
  assert.ok(/^[\x20-\x7e]*$/.test(after[after.length - 1].head.split(D).join(" ")), "plain text apart from the dots");
});

// ---------------------------------------------------------------- cycle 89 fix round: the review's findings
// Synthetic decks as cycle 88's (type lines with a plain hyphen); real oracle text where a card is named.
const c89f = (id, typeLine, text, cmc, power) => ({ id: "c89f-" + id, name: id, typeLine, cmc: cmc == null ? 2 : cmc, text: text || "", power, toughness: power });
const c89fCrab = (i) => c88("fcrab" + i, "Creature - Crab", "Landfall - Whenever a land you control enters, each opponent mills three cards.", 1, 0);
const c89fSelfMill = (i) => c88("fmill" + i, "Sorcery", "Mill four cards. You may put a creature card from among them into your hand.", 2);
const c89fGrow = (i) => c88("fgrow" + i, "Creature - Snake", "When this creature enters, put a +1/+1 counter on target creature.", 2, 2);
const C89F_MOTH = { id: "c89f-moth", name: "The Wise Mothman", typeLine: "Legendary Creature - Insect Mutant", cmc: 4, power: 3, toughness: 3,
  text: "Flying\nWhenever The Wise Mothman enters or attacks, each player gets a rad counter.\nWhenever one or more nonland cards are milled, put a +1/+1 counter on each of up to X target creatures, where X is the number of nonland cards milled this way." };
const C89F_ZELLIX = { id: "c89f-zx", name: "Zellix, Sanity Flayer", typeLine: "Legendary Creature - Horror", cmc: 3, power: 2, toughness: 3,
  text: "Whenever a player mills one or more creature cards, you create a 1/1 black Horror creature token.\n{1}, {T}: Target player mills three cards." };
const c89fPileCands = (cards) => cards.map((s) => Object.assign({}, s, { id: s.id + "-pile", colorIdentity: [] }));

test("cycle 89 fix (review M1): milling as fuel makes no mill closers; a mill win keeps them, in the check and the pile", () => {
  const altar = c89f("Altar of the Brood", "Artifact", "Whenever another permanent you control enters, each opponent mills a card.", 1);
  const tagOnly = c89f("C89 Mill Tag", "Enchantment", "Draw a card.", 3);
  const ownerMill = c89f("C89 Owner Mill", "Enchantment", "Draw a card.", 3);
  const data = { v: 1, codes: { m: "mill-opponent", e: "mill-each" }, cards: { "altar of the brood": "21m", "c89 mill tag": "m", "c89 owner mill": "40e" } };
  const crabs = c88Many(6, c89fCrab);
  crabs.forEach((c) => (data.cards[CS.nameKey(c.name)] = "m"));
  CS.setClosers(data);
  try {
    // The Wise Mothman (its engine grows itself and the team through repeated, separate mill instances;
    // the win is a team swing or its commander damage)
    const md = [C89F_MOTH].concat(crabs, c88Many(10, c89fSelfMill), c88Many(20, c89fGrow), [altar, tagOnly, ownerMill]);
    const mp = CS.deckProfile(md, C89F_MOTH.name);
    assert.notEqual(CS.planRead(mp.route).wins, "mill");
    [altar, tagOnly, ownerMill, crabs[0]].forEach((c) => assert.equal(CS.closerOf(c, mp), null, c.name));
    const mck = CS.closingCheck(mp, md, {});
    assert.equal(mck.backup, 0, "no mill backups");
    assert.ok(!mck.byType.some((t) => t.type === "mill"));
    assert.equal(mck.cmd.type, "cmdr", "the commander closes by commander damage");
    assert.equal(mck.chance, 0);
    assert.equal(mck.low, true, "the flag fires");
    // with a win combo in the deck (Mothman wjus): 2 main, 0 backup, few to draw
    const wjus = CS.closingCheck(mp, md, { combos: { inDeck: [{ produces: ["Infinite lifeloss"] }], oneAway: [] } });
    assert.equal(wjus.main, 2);
    assert.equal(CS.closeItem(wjus).flag, "few to draw");
    const cands = c89fPileCands([altar, tagOnly, ownerMill]);
    assert.deepEqual(CS.closerPile(mck, mp, cands, { deckNames: {}, colors: [] }), [], "no mill cards in the Closers pile");
    // Zellix mills opponents out: the same cards close
    const zd = [C89F_ZELLIX].concat(c88Many(10, c89fCrab), c88Many(20, c89fGrow), [altar, tagOnly]);
    const zp = CS.deckProfile(zd, C89F_ZELLIX.name);
    assert.equal(CS.planRead(zp.route).wins, "mill");
    assert.deepEqual(CS.closerOf(altar, zp), { type: "mill", why: "mills opponents out", main: true, p: 0.21 });
    assert.deepEqual(CS.closerOf(tagOnly, zp), { type: "mill", why: "mills opponents", main: false, p: null });
    assert.equal(CS.closerOf(ownerMill, zp).type, "mill");
    const zck = CS.closingCheck(zp, zd, {});
    assert.ok(zck.byType.some((t) => t.type === "mill" && t.main >= 10), JSON.stringify(zck.byType));
    assert.deepEqual(CS.closerPile(zck, zp, cands, { deckNames: {}, colors: [] }).map((x) => x.name).sort(), ["Altar of the Brood", "C89 Mill Tag", "C89 Owner Mill"]);
    // review S5: when the player answers that milling them out is the win, the answer counts
    const ans = Object.assign({}, mp.route, { kind: "mill", also: ["counters", "milling"], answered: true, read: ["counters", "milling"] });
    assert.equal(CS.closerOf(tagOnly, Object.assign({}, mp, { route: ans })).type, "mill");
  } finally {
    CS.setClosers(null);
  }
});

test("cycle 89 fix (review S2): a card owners finish with takes its type from its own text before a Tagger tag's", () => {
  const ulamog = c89f("Ulamog, the Defiler", "Legendary Creature - Eldrazi",
    "When you cast this spell, target opponent exiles the top half of their library, rounded up.\nWard-Sacrifice two permanents.\nUlamog enters with a number of +1/+1 counters on it equal to the greatest mana value among cards in exile.\nUlamog has annihilator X, where X is the number of +1/+1 counters on it.", 10, 7);
  const plain = c89f("C89 Owner Burn", "Enchantment", "Draw a card.", 3);
  CS.setClosers({ v: 1, codes: { m: "mill-opponent", b: "burn-player-each" }, cards: { "ulamog, the defiler": "37m", "c89 owner burn": "40b" } });
  try {
    const cap = c89f("C89 Captain", "Legendary Creature - Human Knight", "Whenever C89 Captain attacks, it gets +2/+0 until end of turn.", 3, 3);
    const cp = CS.deckProfile([cap].concat(c88Many(30, c89fGrow)), cap.name);
    assert.deepEqual(CS.closerOf(ulamog, cp), { type: "big", why: null, main: true, p: 0.37 }, "a big threat, not mill, in a counters deck");
    const zd = [C89F_ZELLIX].concat(c88Many(10, c89fCrab), c88Many(20, c89fGrow));
    assert.equal(CS.closerOf(ulamog, CS.deckProfile(zd, C89F_ZELLIX.name)).type, "big", "its text first in a mill deck too");
    // the tag's type when the text says nothing
    assert.deepEqual(CS.closerOf(plain, cp), { type: "burn", why: "hits every opponent", main: true, p: 0.4 });
  } finally {
    CS.setClosers(null);
  }
});

test("cycle 89 fix (review S1): a tutor finds what its search names: no closer from a land search, a creature type is a creature, a mana value limit holds", () => {
  const tr = (c) => CS.cardTraits(c);
  const tempt = c89f("Tempt with Discovery", "Sorcery", "Tempting offer - Search your library for a land card and put it onto the battlefield. Each opponent may search their library for a land card and put it onto the battlefield.", 4);
  const map = c89f("Expedition Map", "Artifact", "{2}, {T}, Sacrifice this artifact: Search your library for a land card, reveal it, put it into your hand, then shuffle.", 1);
  const harb = c89f("Elvish Harbinger", "Creature - Elf Druid", "When this creature enters, you may search your library for an Elf card, reveal it, then shuffle and put that card on top.\n{T}: Add one mana of any color.", 3, 1);
  const finale = c89f("Finale of Devastation", "Sorcery", "Search your library and/or graveyard for a creature card with mana value X or less and put it onto the battlefield.", 2);
  const dt = c89f("Demonic Tutor", "Sorcery", "Search your library for a card, put that card into your hand, then shuffle.", 2);
  const saga = c89f("Urza's Saga", "Enchantment Land - Urza's Saga", "III - Search your library for an artifact card with mana cost {0} or {1}, put it onto the battlefield, then shuffle.", 0);
  assert.deepEqual(CS.tutorFinds(tr(tempt)), ["land"]);
  assert.deepEqual(CS.tutorFinds(tr(map)), ["land"]);
  assert.deepEqual(CS.tutorFinds(tr(harb)), ["elf"]);
  assert.deepEqual(CS.tutorFinds(tr(finale)), ["creature"], "and/or graveyard");
  assert.deepEqual(CS.tutorFinds(tr(dt)), ["any"]);
  const st = tr(saga);
  st.roles = Object.assign({}, st.roles, { tutors: true }); // Tagger marks Urza's Saga a tutor
  const sf = CS.tutorFinds(st);
  assert.deepEqual(sf.slice(), ["artifact"]);
  assert.deepEqual(sf.mv, [0, 1]);
  // in the check: land searches never count; Elvish Harbinger finds a creature closer, not an artifact one; Urza's Saga
  // finds a 1-mana artifact closer, not a 3-mana one (Angel's Trumpet in Nelly)
  const lead = c89f("C89 Lead", "Legendary Creature - Human", "", 3, 2);
  const bears = c88Many(60, (i) => c88("fbear" + i, "Creature - Bear", "", 2, 2));
  const pinger = (name, cmc) => c89f(name, "Artifact", "Whenever a creature you control attacks, this artifact deals 1 damage to each opponent.", cmc);
  const check = (closer) => {
    const d = [lead, closer, tempt, map, harb, saga].concat(bears);
    const p = CS.deckProfile(d, lead.name);
    const sc = p.cards.find((c) => c.name === "Urza's Saga");
    sc.roles = Object.assign({}, sc.roles, { tutors: true });
    return CS.closingCheck(p, d, {});
  };
  const three = check(pinger("C89 Trumpet", 3));
  assert.ok(three.closers.some((x) => x.name === "C89 Trumpet"), JSON.stringify(three.closers));
  assert.deepEqual(three.tutors, []);
  assert.deepEqual(check(pinger("C89 Trinket", 1)).tutors, ["Urza's Saga"]);
  const stampede = c89f("C89 Stampede", "Creature - Beast", "When this creature enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.", 5, 5);
  assert.deepEqual(check(stampede).tutors, [], "an Elf search can't find a Beast");
  const elfhoof = c89f("C89 Elfhoof", "Creature - Elf Warrior", "When this creature enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.", 5, 5);
  assert.deepEqual(check(elfhoof).tutors, ["Elvish Harbinger"]);
  // re-check of the fix round: quantity words are filler, a land search stays a land search, a second "or a ... card" counts
  const forced = (c) => {
    const t = tr(c);
    t.roles = Object.assign({}, t.roles, { tutors: true });
    return CS.tutorFinds(t);
  };
  const shift = c89f("C89 Shift", "Sorcery", "As an additional cost to cast this spell, sacrifice any number of lands. Search your library for up to that many land cards, put them onto the battlefield tapped, then shuffle.", 4);
  const reshape = c89f("C89 Reshape", "Sorcery", "Search your library for up to ten land cards, put them onto the battlefield tapped, then shuffle.", 8);
  const tome = c89f("C89 Tome", "Artifact", "When this artifact enters, search your library for five cards, exile them in a face-down pile, then shuffle.", 3);
  const exact = c89f("C89 Exact", "Creature - Demon", "When this creature enters, you may search your library for exactly two cards not named C89 Exact that have different names. If you do, reveal those cards.", 6, 6);
  const shep = c89f("C89 Shepherd", "Creature - Angel", "When this creature enters, you may search your library for a basic Plains card or a creature card with mana value 1 or less, reveal it, put it into your hand, then shuffle.", 3, 2);
  assert.deepEqual(forced(shift), ["land"]);
  assert.deepEqual(forced(reshape), ["land"]);
  assert.deepEqual(forced(tome), ["any"]);
  assert.deepEqual(forced(exact), ["any"]);
  const sh = forced(shep);
  assert.deepEqual(sh.slice(), ["creature"]);
  assert.deepEqual(sh.mv, [0, 1]);
});

test("cycle 89 fix (review S4): with a commander that closes by commander damage, gear and lands that get it through are backup closers", () => {
  const fist = c89f("Power Fist", "Artifact - Equipment", "Equipped creature has trample and \"Whenever this creature deals combat damage to a player, put that many +1/+1 counters on it.\"\nEquip {2}", 2);
  const passage = c89f("Rogue's Passage", "Land", "{T}: Add {C}.\n{4}, {T}: Target creature can't be blocked this turn.", 0);
  const spear = c89f("Shadowspear", "Legendary Artifact - Equipment", "Equipped creature gets +1/+1 and has trample and lifelink.\n{1}: Permanents your opponents control lose hexproof and indestructible until end of turn.\nEquip {2}", 1);
  const wings = c89f("C89 Wings", "Enchantment - Aura", "Enchant creature\nEnchanted creature gets +1/+1 and has flying.", 2);
  const mask = c89f("C89 Mask", "Artifact - Equipment", "Equipped creature gets +1/+0 and has menace.\nEquip {1}", 1);
  const gear = [fist, passage, spear, wings, mask];
  const md = [C89F_MOTH].concat(c88Many(6, c89fCrab), c88Many(10, c89fSelfMill), c88Many(20, c89fGrow), gear);
  const mp = CS.deckProfile(md, C89F_MOTH.name);
  const ck = CS.closingCheck(mp, md, {});
  assert.equal(ck.cmd.type, "cmdr");
  const got = ck.closers.filter((x) => !x.commander).map((x) => x.name + ": " + x.type + (x.main ? "" : " backup") + ", " + x.why);
  assert.deepEqual(got.sort(), ["C89 Mask: cmdr backup, gets your commander through", "Power Fist: cmdr backup, gets your commander through", "Rogue's Passage: cmdr backup, gets your commander through"],
    "not plain trample gear (Shadowspear), not flying for a flier");
  assert.ok(ck.chance > 0 && ck.backup === 3);
  const pile = CS.closerPile(ck, mp, c89fPileCands(gear), { deckNames: {}, colors: [] });
  assert.deepEqual(pile.map((x) => x.name).sort(), ["C89 Mask", "Power Fist", "Rogue's Passage"]);
  assert.deepEqual(pile[0].tags, ["commander damage", "gets your commander through", "backup"]);
  // a commander that doesn't close: the same cards close nothing (outside a voltron read)
  const plain = c89f("C89 Plain", "Legendary Creature - Human", "", 3, 2);
  const pd = [plain].concat(c88Many(30, c89fGrow), gear);
  const pck = CS.closingCheck(CS.deckProfile(pd, plain.name), pd, {});
  assert.equal(pck.cmd, null);
  assert.deepEqual(pck.closers.map((x) => x.name), []);
});

test("cycle 89 fix (review S5): the closer types follow the player's answer, as routeWin does", () => {
  assert.deepEqual(CS.closeTypesFor({ kind: "drain", also: [] }, null), ["drain", "burn"]);
  // the player answered voltron over the app's drain read: route.read keeps the app's read, the closers follow the answer
  const answered = { kind: "voltron", also: [], answered: true, read: ["drain"] };
  assert.equal(CS.planRead(answered).wins, "drain", "planRead still gives the app's own read");
  assert.deepEqual(CS.closeTypesFor(answered, null), ["cmdr"]);
  assert.deepEqual(CS.closeTypesFor({ kind: "aggro", also: [], answered: true }, null), ["swing"], "a Looks right answer");
});

test("cycle 89 fix (review S6): a pile reason is a short tag that adds to the closer type", () => {
  assert.equal(CS.pileWhy("drains the table", "drain"), null);
  assert.equal(CS.pileWhy("mills opponents out", "mill"), null);
  assert.equal(CS.pileWhy("takes extra turns", "extra turns"), null);
  assert.equal(CS.pileWhy("wins the game outright", "alt win"), null);
  assert.equal(CS.pileWhy("drains the table as creatures die", "drain"), "drains the table as creatures die");
  assert.equal(CS.pileWhy("wins another way (an alternate win, extra turns or poison)", "alt win"), "wins another way");
  assert.equal(CS.pileWhy("wipes opponents' creatures (yours stay bigger)", "team swing"), "wipes opponents' creatures");
  assert.equal(CS.pileWhy("gives an extra combat", "team swing"), "gives an extra combat");
  assert.equal(CS.pileWhy(null, "drain"), null);
  ["a huge body, put into play for free", "turns land drops into damage or an army", "hits every opponent again and again", "doubles the damage that gets through"].forEach((w) => {
    const s = CS.pileWhy(w, "closer");
    assert.ok(s && s.length <= CS.PILE_TAG_MAX && !/\.$/.test(s), w);
  });
  // in the pile: "drain . backup", not "drain . drains the table . backup"
  const deck = [C89_CMD, C89_HOOF].concat(c89fill(40));
  const prof = CS.deckProfile(deck, "Plain Leader");
  const ck = Object.assign({}, CS.closingCheck(prof, deck, {}), { types: ["drain"] });
  const blood = c89mk("C89 Blood", "Creature", "Whenever a creature you control dies, each opponent loses 1 life and you gain 1 life.", { power: "1", toughness: "1" });
  const pile = CS.closerPile(ck, prof, [blood], { deckNames: {}, colors: ["G"] });
  assert.deepEqual(pile.map((x) => x.tags), [["drain", "backup"]]);
});

// ---- cycle 90 zones: graveyard, milling, opponent mill, exile, lands and theft wording rules
const c90z = (name, typeLine, text, cmc) => ({ id: "c90z-" + name, name: name, typeLine: typeLine, cmc: cmc == null ? 3 : cmc, text: text, power: 2, toughness: 2 });
const c90zT = (name, typeLine, text) => CS.cardTraits(c90z(name, typeLine, text));
const c90zPlans = (card) => CS.commanderPlans(CS.deckProfile([card], card.name));

test("cycle 90 zones: graveyard payoffs for cards put there from your library, not every 'from anywhere'", () => {
  assert.ok(c90zT("C90 Sidisi", "Legendary Creature - Naga Shaman", "Whenever one or more creature cards are put into your graveyard from your library, create a 2/2 black Zombie creature token.").wants.graveyard);
  assert.ok(c90zT("C90 Narcomoeba", "Creature - Illusion", "Flying\nWhen C90 Narcomoeba is put into your graveyard from your library, you may put it onto the battlefield.").wants.graveyard, "the ~ form");
  assert.ok(c90zT("C90 Disa", "Legendary Creature - Human Cleric", "Whenever a Lhurgoyf permanent card is put into your graveyard from anywhere other than the battlefield, put it onto the battlefield.").wants.graveyard);
  assert.ok(c90zT("C90 Gitrog", "Legendary Creature - Frog Horror", "Whenever one or more land cards are put into your graveyard from anywhere, draw a card.").wants.graveyard);
  assert.ok(c90zT("C90 Mimeoplasm", "Legendary Creature - Ooze", "As C90 Mimeoplasm enters, you may exile two creature cards from graveyards. If you do, it enters as a copy of one of those cards.").wants.graveyard);
  // a creature card "from anywhere" includes dying (Raphael); replacement effects aren't payoffs
  assert.ok(!c90zT("C90 Raphael", "Legendary Creature - Devil", "At the beginning of each end step, if a creature card was put into your graveyard from anywhere this turn, create a 1/1 red Devil creature token.").wants.graveyard);
  assert.ok(!c90zT("C90 Dominance", "Enchantment", "If a card or token would be put into your graveyard from anywhere, exile it instead.").wants.graveyard);
  assert.ok(!c90zT("C90 Blessing", "Sorcery", "Draw a card.\nWhen C90 Blessing is put into your graveyard from your library, shuffle your graveyard into your library.").wants.graveyard, "cycle 73: it undoes the graveyard");
});

test("cycle 90 zones: graveyard fillers: a tutor that puts it there, optional discards, a target player's loot", () => {
  assert.ok(c90zT("C90 Engineer", "Creature - Goblin Artificer", "When C90 Engineer enters, you may search your library for an artifact card, put it into your graveyard, then shuffle.").gives.graveyard);
  assert.ok(c90zT("C90 Neheb", "Legendary Creature - Zombie Minotaur", "Whenever C90 Neheb deals combat damage to a player, you may discard any number of cards. If you do, draw that many cards.").gives.graveyard);
  assert.ok(c90zT("C90 Command", "Instant", "Target player draws two cards, then discards two cards.").gives.graveyard);
  assert.ok(!c90zT("C90 Artillerist", "Creature - Human Wizard", "Whenever you discard one or more cards, C90 Artillerist deals 1 damage to each opponent.").gives.graveyard, "a discard payoff");
  assert.ok(!c90zT("C90 Balor", "Creature - Demon", "Target opponent draws three cards, then discards three cards at random.").gives.graveyard, "an opponent's loot");
});

test("cycle 90 zones: dredge serves milling (its mill is only in reminder text)", () => {
  assert.ok(c90zPlans(c90z("C90 Thug", "Legendary Creature - Human Warrior", "When C90 Thug dies, put target creature card from your graveyard on top of your library.\nDredge 4 (If you would draw a card, you may mill four cards instead.)")).includes("milling"));
  assert.ok(!c90zPlans(c90z("C90 Plain", "Legendary Creature - Human", "When C90 Plain dies, draw a card.")).includes("milling"));
});

test("cycle 90 zones: lands: earthbend, land tokens, land-type enters", () => {
  assert.ok(c90zT("C90 Badger", "Creature - Badger Mole", "When C90 Badger enters, earthbend 2. (Target land you control becomes a 0/0 creature with haste that's still a land.)").gives.landfall);
  assert.ok(c90zT("C90 Woods", "Sorcery", "Create X 1/1 green Forest Dryad land creature tokens.").gives.landfall);
  assert.ok(!c90zT("C90 Saproling", "Sorcery", "Create X 1/1 green Saproling creature tokens.").gives.landfall);
  const neck = c90zT("C90 Necklace", "Artifact", "Whenever a Forest you control enters, put a +1/+1 counter on target creature you control.");
  assert.ok(neck.wants.landfall, "a land-type enter is landfall");
  assert.ok(!neck.wants.bodies && !neck.wants.etb, "a Forest isn't a creature type");
  const elf = c90zT("C90 Elf Lord", "Creature - Elf", "Whenever another Elf you control enters, you gain 1 life.");
  assert.ok(elf.wants.bodies && !elf.wants.landfall, "a creature type still is");
});

test("cycle 90 zones: exile: cascade, discover, exile-until, choose-one impulse and payoffs; not graveyard casting or hideaway", () => {
  assert.ok(c90zT("C90 Wanderer", "Legendary Creature - Elemental", "Creatures you control have haste.\nCascade, cascade").gives.exile);
  assert.ok(c90zT("C90 Carnosaur", "Creature - Dinosaur", "When C90 Carnosaur enters, discover 5.").gives.exile);
  assert.ok(c90zT("C90 Loki", "Legendary Creature - God", "Whenever you cast a spell, exile cards from the top of your library until you exile a nonland card. You may cast that card without paying its mana cost.").gives.exile);
  assert.ok(c90zT("C90 Giant", "Creature - Elemental Giant", "Whenever C90 Giant attacks, exile the top two cards of your library. Choose one of them. Until the end of your next turn, you may play that card.").gives.exile);
  assert.ok(c90zT("C90 Iteration", "Instant", "Look at the top three cards of your library. Put one of them into your hand, put one of them on the bottom of your library, and exile one of them. You may play the exiled card this turn.").gives.exile);
  assert.ok(c90zT("C90 Prosper", "Legendary Creature - Tiefling Warlock", "Whenever you play a card from exile, create a Treasure token.").wants.exile);
  assert.ok(c90zT("C90 Fireball", "Sorcery", "C90 Fireball deals 2 damage to each opponent. If this spell was cast from exile, it deals 5 damage to each opponent instead.").wants.exile);
  assert.ok(!c90zT("C90 Emry", "Legendary Creature - Merfolk Wizard", "{T}, Tap an untapped artifact you control: Choose target artifact card in your graveyard. You may cast that card this turn.").gives.exile, "cast from the graveyard");
  assert.ok(!c90zT("C90 Bridge", "Land", "Hideaway 4\n{T}: Add {G}.\n{G}, {T}: You may play the exiled card without paying its mana cost if creatures you control have total power 10 or greater.").gives.exile, "hideaway");
  const etali = c90zT("C90 Etali", "Legendary Creature - Elder Dinosaur", "Whenever C90 Etali attacks, exile the top card of each player's library, then you may cast any number of spells from among those cards without paying their mana costs.");
  assert.ok(!etali.gives.exile && etali.gives.theft, "every player's library is theft");
  const peek = c90zT("C90 Peek", "Creature - Human Rogue", "Whenever C90 Peek deals combat damage to a player, look at the top card of that player's library and exile it. You may play the exiled card this turn.");
  assert.ok(!peek.gives.exile && peek.gives.theft, "an opponent's library is theft");
  assert.ok(!c90zT("C90 Blink", "Instant", "If one or more creatures would enter from exile or after being cast from exile this turn, their owners shuffle them into their libraries instead.").wants.exile);
});

test("cycle 90 zones: opponent mill: enchanted player, any number of target players each", () => {
  assert.ok(c90zT("C90 Sanity", "Enchantment - Aura", "Enchant player\nAt the beginning of each end step, enchanted player mills X cards.").gives.oppmill);
  assert.ok(c90zT("C90 Rupture", "Sorcery", "Destroy all creatures, then any number of target players each mill half their library, rounded down.").gives.oppmill);
  assert.ok(!c90zT("C90 Gift", "Enchantment - Aura", "Enchant player\nAt the beginning of each end step, enchanted player draws a card.").gives.oppmill);
});

test("cycle 90 zones: theft: an opponent's library, then 'you may play / cast / put it onto the battlefield under your control'; not their casting or reminder text", () => {
  assert.ok(c90zT("C90 Sower", "Creature - Eldrazi", "When you cast this spell, target opponent exiles the top four cards of their library, then you may put any number of land cards that player owns from exile onto the battlefield under your control.").gives.theft);
  assert.ok(c90zT("C90 Bribery", "Sorcery", "Search target opponent's library for a creature card and put that card onto the battlefield under your control. Then that player shuffles.").gives.theft, "no 'you may'");
  assert.ok(c90zT("C90 Lonis", "Legendary Creature - Snake Elf", "{G}{U}, Sacrifice a Clue: Look at the top card of target opponent's library. You may put it onto the battlefield under your control.").gives.theft, "the next sentence");
  assert.ok(!c90zT("C90 Trickery", "Instant", "Counter target spell. Its controller mills three cards, then exiles cards from the top of their library until they exile a nonland card. They may cast that card without paying its mana cost.").gives.theft, "they cast it, not you");
  assert.ok(!c90zT("C90 Echo", "Sorcery", "Each player shuffles their hand and graveyard into their library, then draws seven cards.\nFlashback {2}{R} (You may cast this card from your graveyard for its flashback cost. Then exile it.)").gives.theft, "reminder text");
});

// ---------------------------------------------------------------- cycle 90 permanents: plan-read wording
// (artifacts, Treasure payoffs, kindred, group hug, opponents drawing, enchantments, spells). Synthetic cards; type lines
// get the real dash from a char code so subtypes are read.
const C90P_DASH = String.fromCharCode(8212);
const c90p = (id, typeLine, text, cmc, power) => ({ id: "c90p-" + id, name: "C90 " + id, typeLine: typeLine.replace(" - ", " " + C90P_DASH + " "), cmc: cmc == null ? 2 : cmc, text: text || "", power, toughness: power });
const c90pT = (id, typeLine, text) => CS.cardTraits(c90p(id, typeLine, text));
const c90pMany = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const c90pScores = (deck) => (CS.deckProfile(deck, deck[0].name).route || { scores: {} }).scores; // no route: nothing scored

test("cycle 90 permanents: Treasure / Food / Clue payoffs, artifact-token replacement and historic spells want artifacts", () => {
  assert.ok(c90pT("Goldspan", "Creature - Dragon", "Flying, haste\nWhenever this creature attacks, create a Treasure token.\nTreasures you control have \"{T}, Sacrifice this artifact: Add two mana of any one color.\"").wants.artifacts);
  assert.ok(c90pT("Breaker", "Creature - Human Warrior", "Menace\nSacrifice a Treasure: Exile the top card of your library. You may play that card this turn.").wants.artifacts);
  assert.ok(c90pT("Manufactor", "Artifact Creature - Construct", "If you would create a Clue, Food, or Treasure token, instead create one of each.").wants.artifacts);
  assert.ok(c90pT("Familiar", "Artifact Creature - Bird", "Flying\nHistoric spells you cast cost {1} less to cast. (Artifacts, legendaries, and sagas are historic.)").wants.artifacts);
  // not: removal, a doubler for any token, a Treasure maker alone, "target historic permanent"
  assert.ok(!c90pT("Smash", "Instant", "Destroy target artifact creature.").wants.artifacts);
  assert.ok(!c90pT("Doubler", "Enchantment", "If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.").wants.artifacts);
  const maker = c90pT("Maker", "Creature - Goblin", "When this creature enters, create a Treasure token.");
  assert.ok(maker.gives.artifacts && !maker.wants.artifacts && !maker.wants.treasure);
  assert.ok(!c90pT("Lost", "Instant", "Put target nonland historic permanent into its owner's library fourth from the top.").wants.artifacts);
});

test("cycle 90 permanents: counting Treasures wants treasure, and Treasure payoffs (not makers) read as the artifacts plan", () => {
  assert.ok(c90pT("Riches", "Enchantment", "At the beginning of your upkeep, if you control ten or more Treasures, you win the game.").wants.treasure);
  assert.ok(c90pT("Hoard", "Creature - Dragon", "This creature gets +1/+0 for each Treasure you control.").wants.treasure);
  assert.ok(!c90pT("Forgemaster", "Artifact Creature - Construct", "{T}, Sacrifice three artifacts: Search your library for an artifact card, put it onto the battlefield, then shuffle.").wants.treasure, "the bigger counts are Treasures only");
  const lead = c90p("Leader", "Legendary Creature - Human Noble", "Vigilance", 3, 3);
  const pay = (i) => c90p("pay" + i, "Creature - Goblin", "Sacrifice an artifact: Add {C}{C}.", 2, 2);
  const mk = (i) => c90p("mk" + i, "Creature - Goblin", "When this creature enters, create a Treasure token.", 2, 2);
  assert.equal(c90pScores([lead].concat(c90pMany(14, pay))).artifacts, 14);
  assert.ok(!c90pScores([lead].concat(c90pMany(14, mk))).artifacts, "Treasure makers alone are not the artifacts plan");
});

test("cycle 90 permanents: kindred support cards, Oracle plurals, Kindred spells and changelings count for the tribe", () => {
  const elf = (i) => c90p("elf" + i, "Creature - Elf", "", 2, 2);
  const horn = (i) => c90p("horn" + i, "Artifact", "As this artifact enters, choose a creature type.\nCreature spells you cast of the chosen type cost {1} less to cast.", 3);
  const plain = c90p("Plain", "Legendary Creature - Human Noble", "Vigilance", 3, 3);
  // 15+ of one type and 3+ support cards read kindred even when the commander doesn't share or name the type
  const s3 = c90pScores([plain].concat(c90pMany(16, elf), c90pMany(3, horn)));
  assert.equal(s3.kindred, 19, JSON.stringify(s3));
  assert.ok(!c90pScores([plain].concat(c90pMany(16, elf), c90pMany(2, horn))).kindred, "two support cards and no commander tie");
  // "Other Mice you control": the commander names the type in its Oracle plural
  const mouse = (i) => c90p("mouse" + i, "Creature - Mouse", "", 2, 1);
  const mabel = c90p("Mabel", "Legendary Creature - Human Warrior", "Other Mice you control get +1/+1.", 3, 3);
  assert.equal(c90pScores([mabel].concat(c90pMany(10, mouse))).kindred, 10 + CS.CMD_WEIGHT); // cycle 91: one commander weight
  const anthem = c90p("Anthem", "Legendary Creature - Human Warrior", "Other creatures you control get +1/+1.", 3, 3);
  assert.ok(!c90pScores([anthem].concat(c90pMany(10, mouse))).kindred);
  // a Kindred (Tribal) spell is a member of its tribe; an Aura's subtype is not a creature type
  assert.ok(c90pT("Blossom", "Kindred Enchantment - Faerie", "At the beginning of your upkeep, you lose 1 life.").subtypes.faerie);
  assert.deepEqual(Object.keys(c90pT("Wings", "Enchantment - Aura", "Enchant creature").subtypes), []);
  // changelings count for the commander's tribe; a Shapeshifter without changeling doesn't
  const lord = c90p("Lord", "Legendary Creature - Elf Druid", "Vigilance", 3, 3);
  const ch = (i) => c90p("ch" + i, "Creature - Shapeshifter", "Changeling (This card is every creature type.)", 2, 2);
  const shape = (i) => c90p("sh" + i, "Creature - Shapeshifter", "", 2, 2);
  assert.equal(c90pScores([lord].concat(c90pMany(8, elf))).kindred, 8);
  assert.equal(c90pScores([lord].concat(c90pMany(8, elf), c90pMany(4, ch))).kindred, 12);
  assert.equal(c90pScores([lord].concat(c90pMany(8, elf), c90pMany(4, shape))).kindred, 8);
});

test("cycle 90 permanents: group hug from the text: giving permanents away, tempting offer, each player may draw", () => {
  assert.ok(c90pT("Offering", "Instant", "Target opponent gains control of target permanent you control.").gives.hug);
  assert.ok(c90pT("Tempt", "Sorcery", "Tempting offer - Search your library for a land card and put it onto the battlefield. Each opponent may search their library for a land card and put it onto the battlefield.").gives.hug);
  assert.ok(c90pT("Truce", "Instant", "Each player may draw up to two cards.").gives.hug);
  assert.ok(!c90pT("Steal", "Sorcery", "Gain control of target creature an opponent controls.").gives.hug);
});

test("cycle 90 permanents: 'target player draws' is you; optional, pronoun and triggered draws are the opponents'", () => {
  assert.ok(!c90pT("Blood", "Sorcery", "Target player draws two cards and loses 2 life.").gives.oppdraw);
  assert.ok(c90pT("Prosper", "Sorcery", "Each player draws X cards.").gives.oppdraw);
  assert.ok(c90pT("Technique", "Sorcery", "Each player may discard their hand and draw seven cards.").gives.oppdraw);
  assert.ok(c90pT("Contract", "Creature - Human Rogue", "Whenever this creature attacks, defending player may discard their hand. If they do, they draw seven cards.").gives.oppdraw);
  assert.ok(c90pT("Greed", "Artifact", "Whenever a player plays a land, that player draws a card.").gives.oppdraw);
  assert.ok(!c90pT("Gift", "Instant", "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nCreatures you control gain hexproof until end of turn.").gives.oppdraw, "gift's reminder text");
  assert.ok(!c90pT("Monarch", "Creature - Human", "When this creature enters, you become the monarch.\nAt the beginning of the monarch's end step, that player draws a card.").gives.oppdraw, "the monarch is you");
  assert.ok(c90pT("Thief", "Creature - Human Rogue", "Flash\nIf an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card.").wants.oppdraw);
});

test("cycle 90 permanents: enchantment tutors, enchantment creatures and Shrines want enchantments", () => {
  assert.ok(c90pT("Tutor", "Instant", "Search your library for an artifact or enchantment card, reveal it, then shuffle and put that card on top.").wants.enchantments);
  assert.ok(c90pT("Bestow", "Enchantment Creature - Nymph", "Other enchantment creatures you control get +1/+1.").wants.enchantments);
  assert.ok(c90pT("Shrine", "Legendary Enchantment - Shrine", "At the beginning of your upkeep, draw a card for each Shrine you control.").wants.enchantments);
  assert.ok(!c90pT("Disenchant", "Instant", "Destroy target artifact or enchantment.").wants.enchantments);
});

test("cycle 90 permanents: a payoff for any player's noncreature spell that grows it wants spells", () => {
  const med = { id: "c90p-med", name: "C90 Medusa", typeLine: "Legendary Creature " + C90P_DASH + " Gorgon", cmc: 3, power: 2, toughness: 4,
    text: "Reach, vigilance\nWhenever a player casts a noncreature spell, put a +1/+1 counter on C90 Medusa." };
  assert.ok(CS.cardTraits(med).wants.spells);
  assert.ok(!c90pT("Levy", "Enchantment", "Whenever a player casts a noncreature spell, put a collection counter on this enchantment.").wants.spells, "a counter that isn't growth");
  assert.ok(!c90pT("Taxer", "Creature - Human", "Noncreature spells cost {1} more to cast.").wants.spells);
});

test("a job named beside a card is one its printed words show", () => {
  const card = (name, type, text) => CS.slimCard({ id: "job-" + name, name, type_line: type, oracle_text: text, cmc: 3, mana_cost: "{3}", color_identity: [], legalities: { commander: "legal" } });
  const jobs = c => CS.printedRoles(c).map(r => r.key);
  CS.setCardTags({ v: 1, codes: { r: "removal", t: "tutors" }, cards: { "polite aura": "rr", "land eater": "rt" } });
  try {
    const aura = card("Polite Aura", "Enchantment - Aura", "Enchant creature\nEnchanted creature gets +2/+2 and can't attack you or planeswalkers you control.");
    assert.ok(CS.buildRoles(aura).removal, "the tag still counts in the deck");
    assert.deepEqual(jobs(aura), [], "the creature stays in play");
    assert.deepEqual(jobs(card("Land Eater", "Creature - Beast", "When this creature enters, you may search your library for any number of land cards, exile them, then shuffle.")), []);
  } finally { CS.setCardTags(null); }
  assert.deepEqual(jobs(card("Jail Aura", "Enchantment - Aura", "Enchant creature\nEnchanted creature can't attack or block.")), ["removal"]);
  assert.deepEqual(jobs(card("Color Prism", "Artifact", "When this artifact enters, draw a card.\n{1}, {T}: Add one mana of any color.")), ["draw"], "one mana for one paid");
  assert.deepEqual(jobs(card("Color Seal", "Artifact", "{1}, {T}: Add {G}{U}.")), ["ramp"], "two mana for one paid");
  assert.deepEqual(jobs(card("Plain Rock", "Artifact", "{T}: Add one mana of any color.\n{2}, {T}: Draw a card.")), ["ramp", "draw"]);
});

// ---------------------------------------------------------------- cycle 90 wrongreads: wrong plan reads
const c90w = (name, type, text, cmc) =>
  CS.slimCard({ id: "c90w-" + name, name: name, type_line: type, oracle_text: text || "", cmc: cmc || 3, mana_cost: "{2}{W}", color_identity: ["W"], legalities: { commander: "legal" }, power: "2", toughness: "2" });
const c90wMany = (n, prefix, type, text, cmc) => Array.from({ length: n }, (_, i) => c90w(prefix + " " + i, type, text, cmc));
const c90wRead = (deck, cmdName) => {
  const p = CS.deckProfile(deck, cmdName);
  return { read: CS.planRead(p.route), scores: p.route ? p.route.scores : {} };
};

test("cycle 90 wrongreads: clones and token copies stay in the blink score but aren't blinkers for the floor", () => {
  const lead = c90w("C90W Leader", "Legendary Creature - Human Wizard", "When this creature enters, draw a card.");
  const etb = c90wMany(12, "C90W Seer", "Creature", "When this creature enters, draw a card.");
  const clones = c90wMany(3, "C90W Mimic", "Creature - Shapeshifter", "You may have this creature enter as a copy of a creature you control.");
  const twins = c90wMany(2, "C90W Twin", "Sorcery", "Create a token that's a copy of target creature you control.");
  const flick = c90wMany(4, "C90W Flicker", "Instant", "Exile target creature you control, then return that card to the battlefield under its owner's control.");
  const fill = c90wMany(40, "C90W Bear", "Creature", "");
  // a clone and a token copy still give blink (they re-use enter triggers) and still serve the plan
  assert.ok(CS.cardTraits(clones[0]).gives.blink && CS.cardTraits(twins[0]).gives.blink);
  // five copy cards and no card that blinks: under the floor of 4 blinkers, blink isn't named
  const copies = c90wRead([lead].concat(etb, clones, twins, fill), "C90W Leader");
  assert.ok(!copies.read.runs.includes("blink"), JSON.stringify(copies.read));
  assert.ok(!(copies.scores.blink > 3), JSON.stringify(copies.scores));
  // four cards that exile and return your creatures make it a blink deck, and the copies add to its score
  const real = c90wRead([lead].concat(etb, clones, twins, flick, fill), "C90W Leader");
  assert.ok(real.read.runs.includes("blink"), JSON.stringify(real.read));
  assert.equal(real.scores.blink, 12 + 12 + 5 + 4);
  // a commander that only copies doesn't lift the floor; one that blinks does
  const copier = c90w("C90W Copier", "Legendary Creature - Human Wizard", "At the beginning of combat on your turn, create a token that's a copy of target creature you control, except it isn't legendary.");
  const cp = c90wRead([copier].concat(etb, clones, twins, fill), "C90W Copier");
  assert.ok(!cp.read.runs.includes("blink"), JSON.stringify(cp.read));
  const blinker = c90w("C90W Blinker", "Legendary Creature - Human Wizard", "At the beginning of your end step, exile up to one other target creature you control, then return that card to the battlefield under its owner's control.");
  const bl = c90wRead([blinker].concat(etb, clones, twins, fill), "C90W Blinker");
  assert.ok(bl.read.runs.includes("blink"), JSON.stringify(bl.read));
});

test("cycle 90 wrongreads: a flicker written as two sentences gives blink; exile until it leaves doesn't", () => {
  const wisp = CS.cardTraits(c90w("C90W Wisp", "Creature - Elemental", "Flying\nWhen this creature enters, exile another target permanent. Return that card to the battlefield under its owner's control at the beginning of the next end step."));
  assert.ok(wisp.gives.blink, "exile, then return that card");
  const oath = CS.cardTraits(c90w("C90W Oath", "Legendary Enchantment", "When this enchantment enters, exile another target permanent you control. Return it to the battlefield under its owner's control at the beginning of the next end step."));
  assert.ok(oath.gives.blink, "exile, then return it");
  const hunter = CS.cardTraits(c90w("C90W Hunter", "Creature - Human Cleric", "When this creature enters, you may exile another target creature.\nWhen this creature leaves the battlefield, return the exiled card to the battlefield under its owner's control."));
  assert.ok(!hunter.gives.blink, "exile until this leaves is removal, not a flicker");
});

test("cycle 90 wrongreads: the monarch isn't a pillow-fort piece; a creature that damages you and is destroyed is", () => {
  const queen = c90w("C90W Queen", "Legendary Creature - Human Noble", "Deathtouch, haste\nWhen this creature enters, you become the monarch.");
  const courts = c90wMany(6, "C90W Court", "Enchantment", "When this enchantment enters, you become the monarch.\nAt the beginning of your upkeep, draw a card.");
  const prison = c90wMany(9, "C90W Prison", "Enchantment", "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you.");
  const fill = c90wMany(40, "C90W Bear", "Creature", "");
  const court = CS.cardTraits(courts[0]);
  assert.ok(court.gives.monarch && court.wants.monarch, "the monarch keeps its own label");
  assert.ok(court.wants.deter && !court.gives.deter, "a monarch card still wants attackers kept off you (card pairs)");
  // a monarch commander and Courts with 3 pillow-fort cards: not a pillow-fort deck, and the commander doesn't offer it
  const crown = CS.deckProfile([queen].concat(courts, prison.slice(0, 3), fill), "C90W Queen");
  assert.ok(!CS.planRead(crown.route).runs.includes("pillowfort"), JSON.stringify(CS.planRead(crown.route)));
  assert.ok(!CS.commanderPlans(crown).includes("pillowfort"));
  // nine cards that keep attackers away are
  const fort = c90wRead([queen].concat(courts, prison, fill), "C90W Queen");
  assert.ok(fort.read.runs.includes("pillowfort"), JSON.stringify(fort.read));
  assert.equal(fort.scores.pillowfort, 9);
  const mercy = CS.cardTraits(c90w("C90W Mercy", "Enchantment", "Whenever a creature deals damage to you, destroy it."));
  assert.ok(mercy.gives.deter, "a creature that damages you is destroyed");
  const envoy = CS.cardTraits(c90w("C90W Envoy", "Legendary Creature - Human Advisor", "Vigilance, protection from creatures\nWhenever a creature deals combat damage to you, destroy that creature. Create a 1/1 white and black Spirit creature token with flying."));
  assert.ok(envoy.gives.deter, "combat damage to you, destroy that creature");
  const lord = CS.cardTraits(c90w("C90W Lord", "Legendary Creature - Human Cleric", "Other Human creatures you control get +1/+1.\nWhenever a Human deals damage to you, destroy it."));
  assert.ok(!lord.gives.deter, "a typed trigger isn't a deterrent against every attacker");
});

test("cycle 90 wrongreads: punisher triggers are drain, not stax; taxes stay stax", () => {
  const dreams = CS.cardTraits(c90w("C90W Dreams", "Enchantment", "Whenever an opponent draws a card, this enchantment deals 1 damage to that player."));
  assert.ok(!dreams.gives.stax && !dreams.wants.stax && dreams.gives.drain, "damage on an opponent's draw is drain");
  const apo = CS.cardTraits(c90w("C90W Apocalypse", "Legendary Creature - Phyrexian Praetor", "Deathtouch\nWhenever you draw a card, you gain 2 life.\nWhenever an opponent draws a card, they lose 2 life."));
  assert.ok(!apo.gives.stax && apo.gives.drain, "life loss on an opponent's draw is drain");
  const striker = CS.cardTraits(c90w("C90W Striker", "Legendary Creature - Human Warrior", "First strike\nWhenever a player casts a noncreature spell, they lose 2 life."));
  assert.ok(!striker.gives.stax && striker.gives.drain, "life loss on any player's cast is drain");
  const shirriff = CS.cardTraits(c90w("C90W Shirriff", "Legendary Creature - Halfling Rogue", "Whenever a player casts their second spell each turn, you lose 1 life and create a Treasure token."));
  assert.ok(!shirriff.gives.stax, "losing life yourself isn't a tax on opponents");
  const study = CS.cardTraits(c90w("C90W Study", "Enchantment", "Whenever an opponent casts a spell, you may draw a card unless that player pays {1}."));
  assert.ok(study.gives.stax && study.wants.stax, "a payment or else is still a tax");
  const remora = CS.cardTraits(c90w("C90W Remora", "Enchantment", "Cumulative upkeep {1}\nWhenever an opponent casts a noncreature spell, you may draw a card unless that player pays {4}."));
  assert.ok(remora.gives.stax);
});

test("cycle 90 wrongreads: proliferate reads as a poison plan only next to 3+ cards that give poison", () => {
  const sage = c90w("C90W Oil Sage", "Legendary Creature - Phyrexian Advisor", "At the beginning of your end step, proliferate.");
  const prol = c90wMany(10, "C90W Spreader", "Instant", "Proliferate. Draw a card.");
  const tox = c90wMany(4, "C90W Stinger", "Creature - Phyrexian", "Toxic 1");
  const fill = c90wMany(40, "C90W Bear", "Creature", "");
  const two = c90wRead([sage].concat(prol, tox.slice(0, 2), fill), "C90W Oil Sage");
  assert.notEqual(two.read.wins, "poison", JSON.stringify(two.read));
  assert.ok(two.scores.poison <= 7, JSON.stringify(two.scores));
  const four = c90wRead([sage].concat(prol, tox, fill), "C90W Oil Sage");
  assert.equal(four.read.wins, "poison", JSON.stringify(four.read));
  // a commander that gives poison itself needs no floor
  const skrelv = c90w("C90W Toxic Lead", "Legendary Creature - Phyrexian Soldier", "Toxic 1\nAt the beginning of your end step, proliferate.");
  const own = c90wRead([skrelv].concat(prol, tox.slice(0, 1), fill), "C90W Toxic Lead");
  assert.equal(own.read.wins, "poison", JSON.stringify(own.read));
});

test("cycle 90 wrongreads: a Tagger damage doubler for noncombat or spell damage doesn't pay off attacking", () => {
  // review of cycle 90: the card's own text wins over the built tag file's attacks code, so a rebuild can't bring it back
  const TEXT = {
    "Solphim, Mayhem Dominus": "If a source you control would deal noncombat damage to an opponent or a permanent an opponent controls, it deals double that damage to that player or permanent instead.",
    "The Rollercrusher Ride": "Delirium - If a source you control would deal noncombat damage to a permanent or player while there are four or more card types among cards in your graveyard, it deals double that damage instead.\nWhen The Rollercrusher Ride enters, it deals X damage to each of up to X target creatures.",
    "Fire Servant": "If a red instant or sorcery spell you control would deal damage, it deals double that damage instead.",
    "Bloodletter of Aclazotz": "Flying\nIf an opponent would lose life during your turn, they lose twice that much life instead.",
    "Selenia, the Cursed Heart": "Flying, lifelink\nIf you would gain life, you gain twice that much life instead.",
    "City on Fire": "Convoke\nIf a source you control would deal damage to a permanent or player, it deals triple that damage instead.",
  };
  const sl = (n) => sc20(n, "Creature", TEXT[n], 3);
  CS.setCardTags(TAGS20);
  try {
    assert.ok(/(^| )ww( |$)/.test(TAGS20.cards["solphim, mayhem dominus"] || ""), "the built file still has the attacks code");
    for (const n of ["Solphim, Mayhem Dominus", "The Rollercrusher Ride", "Fire Servant"]) assert.ok(!CS.cardTraits(sl(n)).wants.attacks, n);
    assert.ok(CS.cardTraits(sl("Fire Servant")).wants.burn, "it still pays off burn");
    for (const n of ["Bloodletter of Aclazotz", "Selenia, the Cursed Heart", "City on Fire"]) assert.ok(CS.cardTraits(sl(n)).wants.attacks, n + " doubles combat damage or life loss too");
  } finally {
    CS.setCardTags(null);
  }
});

// ---------------------------------------------------------------- cycle 90 combat: plan wording (drain, aggro, goad, aristocrats, go-wide)
const c90t = (name, types, text) => CS.cardTraits({ id: "c90-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name: name, types: types, typeLine: types, text: text });

test("cycle 90 combat: drain reads more loss subjects, two times X, any other target, and who lost life this turn", () => {
  assert.ok(c90t("Test Blade", "Creature", "Whenever this creature attacks, defending player loses 1 life and you gain 1 life.").gives.drain, "defending player loses");
  assert.ok(c90t("Test Debt", "Sorcery", "Each opponent loses two times X life. You gain life equal to the life lost this way.").gives.drain, "two times X");
  assert.ok(c90t("Test Luck", "Enchantment", "At the beginning of your end step, two target players each reveal the top card of their library. They each lose life equal to the mana value of the card revealed by the other player.").gives.drain, "they each lose life equal to");
  assert.ok(!c90t("Test Tempest", "Sorcery", "Destroy all creatures. Each player loses life equal to the number of creatures they controlled that were destroyed this way.").gives.drain, "every player's own loss isn't a drain");
  assert.ok(c90t("Test Crackle", "Sorcery", "Test Crackle deals five times X damage to each of up to X targets.").gives.burn, "each of up to X targets");
  assert.ok(c90t("Test Nemesis", "Creature", "Haste\nWhenever this creature is dealt damage, it deals that much damage to any other target.").gives.burn, "any other target");
  assert.ok(!c90t("Test Shock", "Instant", "Test Shock deals 2 damage to target creature.").gives.burn, "damage to a creature isn't burn");
  assert.ok(c90t("Test Oligarch", "Creature", "At the beginning of your end step, investigate for each opponent who lost life this turn.").wants.drain, "each opponent who lost life this turn");
  assert.ok(c90t("Test Eternal", "Creature", "At the beginning of each of your postcombat main phases, add {R} for each 1 life your opponents have lost this turn.").wants.drain, "life your opponents have lost this turn");
  assert.ok(!c90t("Test Ledger", "Enchantment", "At the beginning of your end step, draw a card for each 1 life you lost this turn.").wants.drain, "your own lost life is not a drain payoff");
});

test("cycle 90 combat: attack payoffs: enters or attacks, when you next attack, and sneak", () => {
  assert.ok(c90t("Test Discovery", "Enchantment", "As this enchantment enters, choose a creature type.\nWhenever a creature you control of the chosen type enters or attacks, draw a card.").wants.attacks, "a creature of the chosen type enters or attacks");
  assert.ok(c90t("Test Tome", "Artifact", "Whenever your commander enters or attacks, put a page counter on this artifact.").wants.attacks, "your commander enters or attacks");
  assert.ok(!c90t("Test Ranks", "Sorcery", "For each opponent, you create a 2/1 black Villain creature token with menace.\nWhenever your commander enters or attacks, you may pay {1}{B}. If you do, return this card from your graveyard to your hand.").wants.attacks, "a trigger that only returns the card isn't an attack payoff");
  assert.ok(c90t("Test Landing", "Enchantment", "When you attack with three or more creatures, transform this enchantment.").wants.attacks, "when you attack with");
  assert.ok(!c90t("Test Truce", "Enchantment - Aura", "Enchant opponent\nWhen you attack enchanted opponent or a planeswalker they control, sacrifice this enchantment.").wants.attacks, "a drawback isn't a payoff");
  assert.ok(c90t("Test Ninja", "Creature", "Sneak {1}{R}{R} (You may cast this spell for {1}{R}{R} if you also return an unblocked attacker you control to hand during the declare blockers step.)\nAttacking creatures you control have double strike.").wants.evasion, "sneak");
  assert.ok(!c90t("Test Rogue", "Creature", "Sneak Attack - Whenever this creature attacks, roll a d20.").wants.evasion, "the Sneak Attack ability word isn't sneak");
});

test("cycle 90 combat: forced attacks for more subjects and for one turn, and attacks on your opponents", () => {
  assert.ok(c90t("Test Bident", "Legendary Enchantment Artifact", "Whenever a creature you control deals combat damage to a player, you may draw a card.\n{1}{U}, {T}: Creatures your opponents control attack this turn if able.").gives.forced, "creatures your opponents control attack this turn");
  assert.ok(c90t("Test Rowan", "Legendary Planeswalker - Rowan", "+2: During target player's next turn, each creature that player controls attacks if able.").gives.forced, "each creature that player controls attacks");
  const curse = c90t("Test Hunt", "Enchantment - Aura Curse", "Enchant player\nCreatures enchanted player controls attack each combat if able.");
  assert.ok(curse.gives.forced && !curse.gives.deter, "enchanted player's creatures: goad, not pillow fort");
  assert.ok(c90t("Test Turlough", "Legendary Creature", "When this creature enters, you may have an opponent gain control of it. If you do, it's goaded for as long as they control it.").gives.forced, "it's goaded");
  const gahiji = c90t("Test Gahiji", "Legendary Creature", "Whenever a creature attacks one of your opponents or a planeswalker an opponent controls, that creature gets +2/+0 until end of turn.");
  assert.ok(gahiji.wants.forced && CS.commanderPlans({ commander: gahiji }).includes("goad"), "a creature attacking one of your opponents");
  assert.ok(!c90t("Test Brute", "Creature", "This creature attacks each combat if able.").gives.forced, "your own creature's drawback isn't goad");
  assert.ok(!c90t("Test Charge", "Instant", "Creatures you control get +1/+0 until end of turn and attack this turn if able.").gives.forced, "your own creatures attacking isn't goad");
});

test("cycle 90 combat: death payoffs: a creature leaving the battlefield or put into a graveyard, never the card itself", () => {
  const siege = c90t("Test Siege", "Enchantment", "Whenever a creature you control leaves the battlefield, this enchantment deals 1 damage to any target.");
  assert.ok(siege.wants.deaths && CS.commanderPlans({ commander: siege }).includes("aristocrats"), "a creature you control leaves the battlefield");
  assert.ok(c90t("Test Kingpin", "Legendary Creature", "Menace\nWhenever you sacrifice Test Kingpin or another creature, create two Treasure tokens.").wants.deaths, "sacrifice ~ or another creature");
  assert.ok(!c90t("Test Nightblade", "Creature", "Whenever a token you control leaves the battlefield, each opponent loses 1 life and you gain 1 life.").wants.deaths, "any token leaving (Treasure, Food) isn't a death");
  assert.ok(!c90t("Test Wanderer", "Creature", "Whenever another creature you control leaves the battlefield without dying, draw a card.").wants.deaths, "leaving without dying");
  assert.ok(c90t("Test Bridge", "Enchantment", "Whenever a nontoken creature is put into your graveyard from the battlefield, if this enchantment is in your graveyard, create a 2/2 black Zombie creature token.").wants.deaths, "a creature put into your graveyard");
  assert.ok(c90t("Test Witch", "Creature - Goblin Shaman", "Whenever a Goblin you control is put into a graveyard from the battlefield, you may put a +1/+1 counter on this creature.").wants.deaths, "a creature type put into a graveyard");
  assert.ok(!c90t("Test Rancor", "Enchantment - Aura", "Enchant creature\nEnchanted creature gets +2/+0 and has trample.\nWhen this Aura is put into a graveyard from the battlefield, return it to its owner's hand.").wants.deaths, "the card itself");
  assert.ok(!c90t("Test Spirit", "Enchantment Creature - Spirit", "Flying\nAfterlife 1 (When this permanent is put into a graveyard from the battlefield, create a 1/1 white and black Spirit creature token with flying.)").wants.deaths, "an afterlife reminder");
  assert.ok(!c90t("Test Disciple", "Artifact Creature", "Whenever an artifact is put into a graveyard from the battlefield, you may have target opponent lose 1 life.").wants.deaths, "an artifact put there isn't a creature death");
  assert.ok(!c90t("Test Titan", "Creature", "Whenever a land you control is put into a graveyard from the battlefield, create a 5/3 green Elemental creature token.").wants.deaths, "a land put there");
});

test("cycle 90 combat: offspring and reminder-named creature tokens make bodies", () => {
  const mage = c90t("Test Mage", "Creature - Otter Wizard", "Offspring {2} (You may pay an additional {2} as you cast this spell. If you do, when this creature enters, create a 1/1 token copy of it.)\nWhenever you cast a noncreature spell, this creature deals 1 damage to each opponent.");
  assert.ok(mage.gives.bodies && mage.gives.fodder && CS.commanderPlans({ commander: mage }).includes("go-wide"), "offspring");
  assert.ok(c90t("Test Ginger", "Legendary Creature", "At the beginning of each upkeep, if you're the monarch, create a Gingerbrute token. (It's a 1/1 colorless Food Golem artifact creature with haste.)").gives.bodies, "a named token whose creature part is in its reminder");
  assert.ok(!c90t("Test Baker", "Creature", "When this creature enters, create a Food token. (It's an artifact with \"{2}, {T}, Sacrifice this token: You gain 3 life.\")").gives.bodies, "a Food token isn't a body");
});

// ---- cycle 90 threats: threat gear, pump spells, cheat wording, a legend's own name, a self-grower that pays off the
// team, a card turning over, life gain and keyword grants
const c90th = (name, type, text, extra) =>
  CS.slimCard(Object.assign({ id: "c90th-" + name, name: name, type_line: type, oracle_text: text, cmc: 3, mana_cost: "", color_identity: [], legalities: { commander: "legal" } }, extra || {}));
const c90thT = (name, type, text, extra) => CS.cardTraits(c90th(name, type, text, extra));
const c90thVolt = { route: { steer: { added: ["voltron"], dropped: [], picked: [] } } };
const c90thSuits = (s) => {
  const m = CS.planMatch(CS.cardTraits(s), s, c90thVolt);
  return !!(m && m.match === 1 && m.kind === "voltron");
};

test("cycle 90 threats: gear that grows its wearer by X is threat gear; a creature that only helps gear isn't", () => {
  assert.ok(c90thSuits(c90th("C90 Hoard", "Artifact - Equipment", "Equipped creature gets +X/+X, where X is the number of creature cards in all graveyards.\nEquip {2}")));
  assert.ok(c90thSuits(c90th("C90 Pact", "Artifact - Equipment", "Whenever equipped creature attacks, draw a card and reveal it. The creature gets +X/+X until end of turn and you lose X life, where X is that card's mana value.\nEquip {3}")));
  assert.ok(!c90thSuits(c90th("C90 Trainer", "Creature - Fox Samurai", "Aura and Equipment spells you cast cost {X} less to cast, where X is this creature's power.\nWhenever this creature attacks, other modified creatures you control get +X/+X until end of turn, where X is this creature's power.", { power: 2, toughness: 2 })));
});

test("cycle 90 threats: pump spells that double a target's power or pump several targets; a spell // land is cast as a spell", () => {
  assert.ok(c90thT("C90 Bulk", "Instant", "Double target creature's power until end of turn.").gives.heroic);
  assert.ok(c90thT("C90 Fight", "Instant", "Up to two target creatures you control each get +2/+2 and gain trample until end of turn.").gives.heroic);
  assert.ok(!c90thT("C90 Overrun", "Sorcery", "Double the power of each creature you control until end of turn.").gives.heroic, "a team pump");
  const mdfc = (name, front) => CS.cardTraits(CS.slimCard({ id: "c90th-" + name, name: name + " // " + name + " Ruins", type_line: front + " // Land", cmc: 2, mana_cost: "", color_identity: [], legalities: { commander: "legal" },
    card_faces: [{ name: name, type_line: front, oracle_text: "Target creature gets +2/+2 and gains trample until end of turn." }, { name: name + " Ruins", type_line: "Land", oracle_text: "{T}: Add {G}." }] }));
  assert.ok(mdfc("C90 Battle", "Instant").gives.heroic);
  assert.ok(!mdfc("C90 Beast", "Creature - Beast").gives.heroic, "a creature // land isn't a pump spell");
});

test("cycle 90 threats: cheat and reanimation wording wants big; not a capped size or an owner's put", () => {
  assert.ok(c90thT("C90 Gate", "Sorcery", "Put any number of creature cards from your hand onto the battlefield.").wants.big);
  assert.ok(c90thT("C90 Call", "Sorcery", "Search your library for a creature card, reveal it, then put it onto the battlefield. Then shuffle.").wants.big);
  assert.ok(c90thT("C90 Animate", "Enchantment - Aura", "Enchant creature card in a graveyard\nWhen this Aura enters, if it's on the battlefield, return enchanted creature card to the battlefield under your control and attach this Aura to it.").wants.big);
  assert.ok(!c90thT("C90 Recall", "Sorcery", "Return target creature card with mana value 3 or less from your graveyard to the battlefield.").wants.big, "a capped size");
  assert.ok(!c90thT("C90 Warp", "Instant", "The owner of target permanent shuffles it into their library, then reveals the top card of their library. If it's a permanent card, they put it onto the battlefield.").wants.big, "the owner puts it");
});

test("cycle 90 threats: a legend's short name, first word or title and last word is the card itself", () => {
  const syn = (name, type, text) => CS.synText(c90th(name, type, text));
  assert.match(syn("Zed, the Test Dean", "Legendary Creature - Human Wizard", "Whenever another creature you control dies, put a +1/+1 counter on Zed."), /counter on ~/);
  assert.match(syn("Quorvo Brightblade", "Legendary Creature - Human Warrior", "Whenever Quorvo attacks, it gets +1/+0."), /whenever ~ attacks/);
  assert.match(syn("Captain Dax Rook", "Legendary Creature - Human Soldier", "When Captain Rook enters, draw a card. Whenever Rook attacks, scry 1."), /when ~ enters[^]*whenever ~ attacks/);
  assert.match(syn("Zed, the Test Dean", "Legendary Creature - Human Wizard", "Zed pays the zedonk tax."), /zedonk/, "whole words only");
  assert.match(syn("Wizard Supreme", "Legendary Creature - Human Wizard", "Whenever you cast a Wizard spell, draw a card."), /a wizard spell/, "a word that is its own type");
  assert.match(syn("Quorvo Brightblade", "Creature - Human Warrior", "Whenever Quorvo attacks, it gets +1/+0."), /whenever quorvo attacks/, "not legendary");
});

test("cycle 90 threats: a commander that counters itself but pays off the whole team isn't a lone grower", () => {
  const t = (text) => CS.cardTraits(c90th("Zedrin, the Test Dean", "Legendary Creature - Human Wizard", text, { power: 2, toughness: 2 }));
  assert.ok(!CS.selfGrows(t("Whenever another creature you control dies, put a +1/+1 counter on Zedrin. Creatures you control with +1/+1 counters on them have trample.")));
  assert.ok(!CS.selfGrows(t("At the beginning of combat on your turn, put a +1/+1 counter on Zedrin. Other creatures you control enter with an additional +1/+1 counter on them.")));
  assert.equal(CS.selfGrows(t("Whenever you gain life, put a +1/+1 counter on Zedrin.")), "grows itself with counters", "a life gain grower keeps the cycle 25 rule");
  assert.equal(CS.selfGrows(t("At the beginning of combat on your turn, put a +1/+1 counter on Zedrin. Then if creatures you control have total power 8 or greater, draw a card.")), "grows itself with counters", "total power isn't a team payoff");
});

test("cycle 90 threats: a card turning over ('return it to the battlefield transformed') isn't a blink", () => {
  assert.ok(c90thT("C90 Flicker", "Instant", "Exile target creature you control, then return it to the battlefield under its owner's control.").gives.blink);
  assert.ok(!c90thT("C90 Saga", "Enchantment - Saga", "III - Exile this Saga, then return it to the battlefield transformed under your control.").gives.blink, "turning over");
  assert.ok(!c90thT("C90 Praetor", "Legendary Creature - Phyrexian Praetor", "At the beginning of your upkeep, exile this creature, then return it to the battlefield transformed under its owner's control.").wants.facedown);
});

test("cycle 90 threats: 'if you gained or lost life this turn' pays off life gain", () => {
  assert.ok(c90thT("C90 Mentor", "Creature - Vampire Warlock", "At the beginning of your end step, if you gained or lost life this turn, target opponent loses 3 life.", { power: 3, toughness: 5 }).wants.lifegain);
  assert.ok(!c90thT("C90 Lost", "Creature - Vampire Warlock", "At the beginning of your end step, if you lost life this turn, draw a card.", { power: 3, toughness: 5 }).wants.lifegain);
});

test("cycle 90 threats: keyword grants to one creature, tokens made with it and keyword counters; not an opponent's tokens or a condition", () => {
  assert.ok(c90thT("C90 Touch", "Instant", "Target creature gains deathtouch until end of turn. Draw a card.").gives.kwdeathtouch);
  const nest = c90thT("C90 Nest", "Creature - Insect", "Defender\nWhenever this creature is dealt damage, create that many 1/1 green Insect creature tokens with flying and deathtouch.", { power: 0, toughness: 2 });
  assert.ok(nest.gives.kwflying && nest.gives.kwdeathtouch);
  assert.ok(c90thT("C90 Viper", "Instant", "Put a deathtouch counter on target creature. Draw a card.").gives.kwdeathtouch);
  assert.ok(!c90thT("C90 Song", "Instant", "Counter target noncreature spell. Its controller creates a 2/2 blue Bird creature token with flying.").gives.kwflying, "an opponent's token");
  assert.ok(!c90thT("C90 Snipe", "Instant", "C90 Snipe deals 2 damage to target creature. If that creature has flying, it deals 4 damage instead.").gives.kwflying, "a condition");
});

// ---------------------------------------------------------------- review of cycle 90: fixes from the code and label review
const c90r = (id, typeLine, text, cmc) => ({ id: "c90r-" + id, name: "C90R " + id, typeLine: typeLine.replace(" - ", " " + String.fromCharCode(8212) + " "), cmc: cmc == null ? 3 : cmc, text: text || "", power: 2, toughness: 2 });
const c90rT = (id, typeLine, text, cmc) => CS.cardTraits(c90r(id, typeLine, text, cmc));
const c90rServes = (plan, card, extra) =>
  (CS.planMatch(CS.cardTraits(card), card, { route: Object.assign({ steer: { added: [plan], dropped: [], picked: [] } }, extra || {}) }) || {}).match === 1;

test("review of cycle 90: a punisher reads drain, not stax, even with a Tagger stax code; a tax keeps it", () => {
  CS.setCardTags({ v: 1, codes: { 1: "stax" }, cards: { "c90r visions": "g1 w1", "c90r revel": "g1 w1", "c90r study": "g1 w1", "c90r bear": "g1 w1" } });
  try {
    const visions = c90rT("Visions", "Enchantment", "At the beginning of each player's draw step, that player draws an additional card.\nWhenever a player draws a card, this enchantment deals 1 damage to that player.");
    assert.ok(!visions.gives.stax && !visions.wants.stax, JSON.stringify(visions.gives));
    assert.ok(visions.gives.drain, "it reads drain");
    const revel = c90rT("Revel", "Enchantment Creature - Spirit", "Whenever a player casts a spell with mana value 3 or less, this creature deals 2 damage to that player.");
    assert.ok(!revel.gives.stax && !revel.wants.stax, JSON.stringify(revel.gives));
    const study = c90rT("Study", "Enchantment", "Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.");
    assert.ok(study.gives.stax && study.wants.stax, "a payment is a tax");
    assert.ok(c90rT("Bear", "Creature - Human", "First strike").gives.stax, "the tag still adds where the text says nothing else");
  } finally {
    CS.setCardTags(null);
  }
});

test("review of cycle 90: '~ is every creature type' is a member of every tribe (Mistform Ultimus)", () => {
  const mist = c90r("Mist", "Legendary Creature - Illusion", "C90R Mist is every creature type (even if this card isn't on the battlefield).");
  assert.ok(c90rServes("kindred", mist, { topType: "elf" }));
  assert.ok(!c90rServes("kindred", c90r("Plainwall", "Creature - Wall", "Defender"), { topType: "elf" }));
});

test("review of cycle 90: tribal hosers aren't kindred support; kinship supports only its own tribe", () => {
  const elfTop = { topType: "elf" };
  assert.ok(c90rServes("kindred", c90r("Horn", "Artifact", "As this artifact enters, choose a creature type.\nCreature spells you cast of the chosen type cost {1} less to cast."), elfTop));
  assert.ok(c90rServes("kindred", c90r("Dominance", "Sorcery", "Choose a creature type. Destroy all creatures that aren't of the chosen type."), elfTop), "a one-sided wrath for the tribe");
  for (const [id, text] of [
    ["Engineer", "Deathtouch\nAs this creature enters, choose a creature type.\nCreatures of the chosen type your opponents control get -1/-1."],
    ["Extinction", "Destroy all creatures of the creature type of your choice."],
    ["Killer", "C90R Killer deals 3 damage to target creature and each other creature that shares a creature type with it."],
    ["Snare", "Return X target creatures of the creature type of your choice to their owner's hand."],
    ["Riders", "As this creature enters, choose a creature type.\nHuman creatures you control have protection from creatures of the chosen type."],
    ["Ruins", "As this land enters, choose a creature type.\nCreatures of the chosen type don't untap during their controllers' untap steps."],
  ])
    assert.ok(!c90rServes("kindred", c90r(id, "Sorcery", text), elfTop), id);
  const kin = "Kinship - At the beginning of your upkeep, you may look at the top card of your library. If it shares a creature type with this creature, you may reveal it. If you do, create a 2/2 green Wolf creature token.";
  assert.ok(c90rServes("kindred", c90r("Shaman", "Creature - Elf Shaman", kin), elfTop), "kinship serves its own tribe");
  assert.ok(!c90rServes("kindred", c90r("Gorger", "Creature - Goblin Shaman", kin), elfTop), "not another tribe");
  assert.ok(c90rServes("kindred", c90r("Animosity", "Enchantment", "Whenever a creature you control attacks, it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it."), elfTop), "'with it' is another creature");
  assert.ok(c90rServes("kindred", c90r("Hero", "Legendary Enchantment - Background", "Commander creatures you own have \"Whenever you cast a spell that shares a creature type with this creature, draw a card.\""), elfTop), "a granted ability");
  // hosers don't lift a tribe without a commander tie
  const plain = c90r("Plain", "Legendary Creature - Human Noble", "Vigilance");
  const elves = Array.from({ length: 16 }, (_, i) => c90r("elf" + i, "Creature - Elf", "", 2));
  const eng = Array.from({ length: 3 }, (_, i) => c90r("eng" + i, "Creature - Phyrexian Carrier", "Deathtouch\nAs this creature enters, choose a creature type.\nCreatures of the chosen type your opponents control get -1/-1."));
  const sc = (CS.deckProfile([plain].concat(elves, eng), plain.name).route || { scores: {} }).scores;
  assert.ok(!sc.kindred, JSON.stringify(sc));
});

test("review of cycle 90: group hug is donating a target permanent, not a card that gives itself away", () => {
  for (const [id, type, text] of [
    ["Horse", "Artifact Creature - Horse", "Defender\nWhen this creature enters, an opponent gains control of it."],
    ["Idol", "Artifact", "At the beginning of your upkeep, this artifact deals 2 damage to you.\nSacrifice a creature: Target opponent gains control of this artifact."],
    ["Agent", "Creature - Phyrexian Minion", "When this creature enters, target opponent gains control of it.\nAt the beginning of your upkeep, this creature deals 2 damage to you."],
    ["Xantcha", "Legendary Creature - Phyrexian Minion", "C90R Xantcha enters under the control of an opponent of your choice."],
    ["Swallower", "Creature - Leviathan", "Flying\nWhen this creature enters, target opponent gains control of all other permanents you control."],
    ["Twist", "Sorcery", "You and target opponent each gain control of all creatures the other controls until end of turn. Untap those creatures. Those creatures gain haste until end of turn."],
  ])
    assert.ok(!c90rT(id, type, text).gives.hug, id);
  assert.ok(c90rT("Zedruu", "Legendary Creature - Minotaur Monk", "{U}{R}{W}: Target opponent gains control of target permanent you control.").gives.hug);
  assert.ok(c90rT("Donate", "Sorcery", "Target player gains control of target permanent you control.").gives.hug);
  assert.ok(c90rT("Trader", "Creature - Goblin", "{T}: Target player gains control of target artifact, creature, or land you control.").gives.hug);
  assert.ok(c90rT("Moogle", "Legendary Creature - Moogle", "Lifelink\n{2}, {T}: Target opponent gains control of another target permanent you control. If they do, you draw a card.").gives.hug, "another target");
  assert.ok(c90rT("Defector", "Creature - Human Rogue", "{T}: Draw two cards. Target opponent gains control of this creature. Activate only during your turn.").gives.hug, "a gift that draws for whoever holds it");
  assert.ok(!c90rT("Engine", "Creature - Horror", "{T}: Add {B}{B}{B}{B}. Target opponent gains control of this creature. Activate only as an instant.").gives.hug, "a drawback gift");
  assert.ok(c90rT("Pact", "Sorcery", "You and target opponent each draw three cards.").gives.hug, "each draw still counts");
});

test("review of cycle 90: a card that casts itself from exile isn't a cast-from-exile payoff", () => {
  assert.ok(!c90rT("Outlaw", "Creature - Vampire Rogue", "When this creature enters, it deals 2 damage to each opponent and you scry 2.\n{2}, Exile this card from your hand: Target land gains \"{T}: Add {U}, {B}, or {R}\" until this card is cast from exile. You may cast this card for as long as it remains exiled.").wants.exile);
  assert.ok(c90rT("Fireball", "Sorcery", "C90R Fireball deals 2 damage to each opponent and each creature they control. If this spell was cast from exile, C90R Fireball deals 5 damage instead.").wants.exile, "being cast from exile pays off");
});

test("review of cycle 90: an optional 'sacrifice an artifact or creature' doesn't want artifacts; a required one does", () => {
  for (const [id, type, text] of [
    ["Precision", "Sorcery", "As an additional cost to cast this spell, pay {4} or sacrifice an artifact or creature.\nDestroy target creature."],
    ["Trouble", "Sorcery", "As an additional cost to cast this spell, sacrifice an artifact or creature or pay {4}.\nDestroy target creature."],
    ["Warp", "Instant", "Kicker - Sacrifice an artifact or creature. (You may sacrifice an artifact or creature in addition to any other costs as you cast this spell.)\nTarget creature gets -2/-2 until end of turn. If this spell was kicked, that creature gets -6/-6 until end of turn instead."],
  ])
    assert.ok(!c90rT(id, type, text).wants.treasure, id);
  assert.ok(c90rT("Oblivion", "Sorcery", "As an additional cost to cast this spell, sacrifice an artifact or creature.\nDestroy target creature or Spacecraft.").wants.treasure, "a required sacrifice needs the fodder");
  assert.ok(c90rT("Dispute", "Instant", "As an additional cost to cast this spell, sacrifice an artifact or creature.\nDraw two cards and create a Treasure token.").wants.treasure);
  assert.ok(c90rT("Blast", "Instant", "As an additional cost to cast this spell, sacrifice an artifact.\nC90R Blast deals 5 damage to any target.").wants.treasure, "an artifact alone");
  assert.ok(c90rT("Ironworks", "Artifact", "Sacrifice an artifact or creature: Add {C}{C}.").wants.treasure, "a permanent's sacrifice outlet");
});

test("review of cycle 90: a cheat capped at mana value 6 or a paid X isn't a big payoff", () => {
  assert.ok(!c90rT("Hulk", "Creature - Beast", "When this creature dies, search your library for any number of creature cards with total mana value 6 or less, put them onto the battlefield, then shuffle.", 7).wants.big);
  assert.ok(!c90rT("Zenith", "Sorcery", "Search your library for a green creature card with mana value X or less, put it onto the battlefield, then shuffle.").wants.big);
  assert.ok(c90rT("Piper", "Creature - Elf Shaman", "{G}, {T}: You may put a creature card from your hand onto the battlefield.").wants.big, "no cap");
  assert.ok(c90rT("Sentry", "Creature - Kithkin Soldier", "Whenever this creature attacks, you may put a creature card with mana value X or less from your hand onto the battlefield tapped and attacking, where X is the number of attacking creatures you control.").wants.big, "X is not what you pay");
});

test("review of cycle 90: 'that doesn't have' a keyword grants nothing; Gaea's Blessing isn't milling; death payoffs worded with permanents", () => {
  const p = c90rT("Path", "Legendary Enchantment", "When C90R Path enters, it deals 1 damage to each creature that doesn't have first strike, double strike, vigilance, or haste.");
  assert.ok(!p.gives.kwfirststrike && !p.gives.kwdoublestrike && !p.gives.kwvigilance && !p.gives.kwhaste, JSON.stringify(p.gives));
  assert.ok(c90rServes("milling", c90r("Moeba", "Creature - Illusion", "Flying\nWhen this card is put into your graveyard from your library, you may put it onto the battlefield.")));
  assert.ok(!c90rServes("milling", c90r("Blessing", "Sorcery", "Draw a card.\nWhen this card is put into your graveyard from your library, shuffle your graveyard into your library.")));
  assert.ok(c90rT("Feng", "Legendary Creature - Human Advisor", "Whenever another creature you control or a land you control is put into a graveyard from the battlefield, put a +1/+1 counter on target creature you control.").wants.deaths);
  assert.ok(c90rT("Bond", "Enchantment", "Whenever this enchantment or another nonland permanent you control is put into a graveyard from the battlefield, each opponent sacrifices a permanent of their choice that shares a card type with it.").wants.deaths);
  assert.ok(c90rT("Laugh", "Enchantment", "Whenever a permanent other than this enchantment is put into a graveyard from the battlefield, this enchantment deals 1 damage to each creature and each player.").wants.deaths);
  assert.ok(!c90rT("Rancor", "Enchantment - Aura", "Enchant creature\nEnchanted creature gets +2/+0 and has trample.\nWhen this Aura is put into a graveyard from the battlefield, return it to its owner's hand.").wants.deaths, "the card itself");
});

test("review of cycle 90: a legend's name word is never a rules word or its own type; a Kindred Vehicle isn't a tribe", () => {
  const syn = (name, type, text) => CS.synText({ name: name, typeLine: type, text: text });
  assert.equal(syn("Your Favorite Character", "Legendary Creature - Human", "If your commander is tapped, draw a card."), "if your commander is tapped, draw a card.");
  assert.equal(syn("The Queen of Wolves", "Legendary Creature - Wolf Noble", "Other Wolves and Werewolves you control get +1/+1."), "other wolves and werewolves you control get +1/+1.");
  assert.equal(syn("Shang-Chi Rising", "Legendary Creature - Human Monk", "Whenever Shang-Chi attacks, draw a card."), "whenever ~ attacks, draw a card.", "a first-word swap still works");
  assert.deepEqual(Object.keys(c90rT("Barge", "Legendary Kindred Artifact - Wizard Vehicle", "Crew 1").subtypes), ["wizard"]);
});

// ---------------------------------------------------------------- cycle 92: the Dec 14 2026 Commander Brackets

test("cycle 92: two-card combos", () => {
  assert.ok(CS.isTwoCardCombo({ cards: ["A", "B"], needs: [] }));
  assert.ok(CS.isTwoCardCombo({ cards: ["A", "B"] }));
  assert.ok(!CS.isTwoCardCombo({ cards: ["A", "B"], needs: ["Persist Creature"] }), "needs a third kind of card");
  // Edge page check: a third card asked for only in Spellbook's prerequisites (the note) counts too
  assert.ok(!CS.isTwoCardCombo({ cards: ["Gravecrawler", "Phyrexian Altar"], needs: [], note: "You control an additional Zombie." }));
  assert.ok(!CS.isTwoCardCombo({ cards: ["A", "B"], note: "Priest of Titania does not have summoning sickness. There are at least five Elves on the battlefield." }));
  assert.ok(!CS.isTwoCardCombo({ cards: ["A", "B"], note: "You control four or more Squirrels." }));
  assert.ok(!CS.isTwoCardCombo({ cards: ["A", "B"], note: "An opponent cannot block creatures you control. You control at least five Deserts." }), "Deserts are cards it adds");
  assert.ok(!CS.isTwoCardCombo({ cards: ["A", "B"], note: "You have an additional instant or sorcery card in hand." }), "a kind of card in hand");
  assert.ok(!CS.isTwoCardCombo({ cards: ["A", "B"], note: "At least 10 total Gates with different names in your library and/or on the battlefield." }));
  assert.ok(!CS.isTwoCardCombo({ cards: ["A", "B"], note: "You have a way to cast an additional instant or sorcery, or an opponent is casting one." }));
  // a game state, mana, lands, an opponent's board, a single permanent of a kind or an optional extra don't
  ["You have a way to gain life.", "Devoted Druid does not have summoning sickness.", "Nonland permanents you control can tap to produce at least {3}.",
    "You control at least one additional land without summoning sickness.", "At least seven Swamps under your control.", "another card in hand.", "Opponents control at least seven artifacts and/or enchantments; additional permanents beyond this minimum can reduce the mana needed.",
    "You control at least one creature.", "Optionally, you control an additional creature with power 2 or greater.", "Curiosity attached to Niv-Mizzet. You have a way to draw a card.",
    "All modes but \"Abandon Ship\" and one other have been chosen for Kobayashi Maru Scenario.", "Walking Ballista has at least two +1/+1 counters on it."].forEach((note) =>
    assert.ok(CS.isTwoCardCombo({ cards: ["A", "B"], note }), note));
  assert.equal(CS.comboBracketOf({ cards: ["Gravecrawler", "Phyrexian Altar"], bracket: "E", note: "You control an additional Zombie." }).n, 1, "Spellbook's tag decides");
  assert.ok(!CS.isTwoCardCombo({ cards: ["A", "B", "C"], needs: [] }));
  assert.ok(!CS.isTwoCardCombo(null) && !CS.isTwoCardCombo({ cards: [] }));
  assert.deepEqual(CS.comboBracketOf({ cards: ["A", "B"], bracket: "E" }), { n: 4, label: "Two-card" });
  assert.deepEqual(CS.comboBracketOf({ cards: ["A", "B"], bracket: "B" }), { n: null, label: "Marked banned in snapshot" });
  assert.deepEqual(CS.comboBracketOf({ cards: ["A", "B", "C"], bracket: "C" }), { n: 2, label: "Core" });
});

test("cycle 92: the deck's bracket from its cards, and the cuts that bring it down one", () => {
  const s = (name, o) => slimOf(Object.assign({ name: name }, o || {}));
  const gc = (name) => s(name, { gameChanger: true });
  const line = (b) => CS.deckBracketLine(b);
  // nothing that raises it: 2 (cards can't tell 1 from 2)
  let b = CS.deckBracket([s("Boss"), s("Llanowar Elves")], null, { boss: true });
  assert.equal(b.n, 2);
  assert.equal(b.down, null);
  assert.deepEqual(line(b), {
    text: "2 Battlecruiser \u00b7 no Game Changers or pairs found",
    why: "Brackets 1 and 2 share card limits \u00b7 Exhibition is about the deck's theme",
  });
  // 1-3 Game Changers: Clash; all of them out is Battlecruiser
  b = CS.deckBracket([gc("Rhystic Study"), gc("Smothering Tithe"), s("Opt")], null, {});
  assert.equal(b.n, 3);
  assert.deepEqual([b.down.n, b.down.count], [2, 2]);
  assert.deepEqual(b.drop, {}, "no one cut does it");
  assert.deepEqual(line(b), { text: "3 Clash \u00b7 2 Game Changers", why: "Battlecruiser with 2 cuts \u00b7 Rhystic Study \u00b7 Smothering Tithe" });
  // 4: High-Power, and any one of them out is Clash
  b = CS.deckBracket([gc("G1"), gc("G2"), gc("G3"), gc("G4")], null, {});
  assert.equal(b.n, 4);
  assert.deepEqual(b.drop, { g1: 3, g2: 3, g3: 3, g4: 3 });
  assert.equal(line(b).why, "Clash with 1 cut \u00b7 1 of 4 Game Changers");
  // 7: Unlimited
  assert.equal(CS.deckBracket(["a", "b", "c", "d", "e", "f", "g"].map(gc), null, {}).n, 5);
  // fast mana: one is High-Power (Clash allows none), named even without Scryfall's flag; four is Unlimited
  b = CS.deckBracket([s("Mana Vault"), gc("Rhystic Study")], null, {});
  assert.equal(b.n, 4);
  assert.deepEqual(b.fast, ["Mana Vault"]);
  assert.deepEqual(b.drop, { "mana vault": 3 });
  assert.deepEqual(line(b), { text: "4 High-Power \u00b7 2 Game Changers \u00b7 fast mana: Mana Vault", why: "Clash with 1 cut \u00b7 Mana Vault" });
  b = CS.deckBracket(["Mana Vault", "Mox Diamond", "Chrome Mox", "Ancient Tomb"].map((n) => s(n)), null, {});
  assert.equal(b.n, 5);
  assert.equal(line(b).why, "High-Power with 1 cut \u00b7 1 of 4 fast mana");
  assert.equal(line(b).text, "5 Unlimited \u00b7 4 Game Changers \u00b7 4 of them fast mana");
  // mass land denial: Unlimited only; extra turns: one card up to Clash, a second is High-Power
  b = CS.deckBracket([s("Armageddon", { text: "Destroy all lands." }), s("Opt")], null, {});
  assert.equal(b.n, 5);
  assert.deepEqual(b.drop, { armageddon: 2 });
  assert.equal(line(b).text, "5 Unlimited \u00b7 land denial");
  const xt = (n) => s(n, { text: "Take an extra turn after this one." });
  assert.equal(CS.deckBracket([xt("Time Warp")], null, {}).n, 2);
  assert.equal(CS.deckBracket([xt("Time Warp"), xt("Temporal Manipulation")], null, {}).n, 4);
  // two-card combos: High-Power. The cut breaks the most combos first, offers the other piece where it would do too,
  // and never takes a commander; bigger combos, ones that need another kind of card, and ones not whole don't count
  const deck = ["Boss", "Piece", "Staff of Domination", "Elf A", "Elf B", "Umbral Mantle", "Elf C", "Brine Elemental", "Vesuvan Shapeshifter"].map((n) => s(n));
  const combos = [
    { cards: ["Staff of Domination", "Elf A"], needs: [] },
    { cards: ["Staff of Domination", "Elf B"], needs: [] },
    { cards: ["Elf A", "Staff of Domination"], needs: [], id: "same pair again" },
    { cards: ["Umbral Mantle", "Elf C"], needs: [] },
    { cards: ["Brine Elemental", "Vesuvan Shapeshifter"], needs: [] },
    { cards: ["Boss", "Piece"], needs: [] },
    { cards: ["Elf A", "Elf B", "Elf C"], needs: [] },
    { cards: ["Elf A", "Elf C"], needs: ["Haste Enabler"] },
    { cards: ["Elf B", "Missing"], needs: [] },
  ];
  b = CS.deckBracket(deck, combos, { boss: true });
  assert.equal(b.n, 4);
  assert.equal(b.combos.length, 5);
  assert.deepEqual(line(b), {
    text: "4 High-Power \u00b7 5 two-card combos",
    why: "Clash with 4 cuts \u00b7 Staff of Domination \u00b7 Brine Elemental or Vesuvan Shapeshifter \u00b7 Elf C or Umbral Mantle \u00b7 Piece",
  });
  assert.ok(b.down.keys.piece && !b.down.keys.boss);
  // a combo of two commanders: nothing brings the deck down
  b = CS.deckBracket([s("Boss"), s("Partner")], [{ cards: ["Boss", "Partner"], needs: [] }], { boss: true, partner: true });
  assert.equal(b.n, 4);
  assert.equal(b.down, null);
  assert.equal(line(b).why, "A commander holds it here");
  // a Game Changer that is also a combo piece is one cut for both
  b = CS.deckBracket([gc("Thassa's Oracle"), gc("Demonic Consultation"), gc("Rhystic Study"), gc("Cyclonic Rift")], [{ cards: ["Thassa's Oracle", "Demonic Consultation"], needs: [] }], {});
  assert.equal(b.n, 4);
  assert.equal(b.down.count, 1);
  assert.deepEqual(b.drop, { "demonic consultation": 3, "thassa's oracle": 3 });
  // review: the other piece is a choice only when it does the same job (here only the Game Changer piece also brings
  // the count down)
  b = CS.deckBracket([gc("A"), s("B"), gc("C"), gc("D"), gc("E"), gc("F")], [{ cards: ["A", "B"], needs: [] }], {});
  assert.equal(line(b).why, "Clash with 2 cuts \u00b7 A \u00b7 1 of 4 Game Changers");
  b = CS.deckBracket([s("A"), s("B")], [{ cards: ["A", "B"], needs: [] }], {});
  assert.equal(line(b).why, "Clash with 1 cut \u00b7 A or B");
  assert.equal(CS.deckBracketLine(null), null);
});

test("cycle 92: Fill keeps to the Dec 14 2026 brackets: fast mana, two-card combos, Game Changer lands", () => {
  const all = recScry.data.concat(deckScry.data || deckScry).map(CS.slimCard);
  const zurgo = all.find((s) => s.name === "Zurgo Stormrender");
  const rock = (n) => slimOf({ name: n, typeLine: "Artifact", text: "{T}: Add {C}{C}.", gameChanger: true, cmc: 1 });
  const fastPool = ["Mana Vault", "Grim Monolith", "Chrome Mox", "Mox Diamond"].map((n) => ({ id: n, slim: rock(n), rec: null }));
  const took = (bracket) =>
    CS.fillBuild({ deck: [zurgo], commander: zurgo.name, pool: fastPool, colors: zurgo.colorIdentity, bracket: bracket, page: {} }).adds.filter((a) =>
      fastPool.some((p) => p.id === a.id),
    ).length;
  assert.equal(took(3), 0, "Clash: no fast mana");
  assert.equal(took(4), 3, "High-Power: three at most");
  assert.equal(took(5), 4);
  // two-card combos stay out below bracket 4 whatever Spellbook's tag; a bigger combo, or one that needs another kind
  // of card, isn't a Fill limit
  const spells = all.filter((s) => !/Land/.test(s.frontType) && s.id !== zurgo.id).slice(0, 60);
  const deck = [zurgo].concat(spells);
  const piece = all.filter((s) => !deck.includes(s)).find((s) => !/Land/.test(s.frontType));
  const small = [zurgo].concat(spells.slice(0, 40));
  const fill = (bracket, combos) =>
    CS.fillBuild({ deck: small, commander: zurgo.name, pool: [{ id: piece.id, slim: piece, rec: null }], colors: zurgo.colorIdentity, bracket: bracket, combos: combos, page: {} }).adds.some(
      (a) => a.id === piece.id,
    );
  const two = [{ cards: [spells[0].name, piece.name], bracket: "E", needs: [] }];
  assert.ok(!fill(3, two), "an Exhibition-tagged two-card combo is still a two-card combo");
  assert.ok(fill(4, two));
  assert.ok(fill(3, [{ cards: [spells[0].name, spells[1].name, piece.name], bracket: "R", needs: [] }]), "three cards");
  assert.ok(fill(3, [{ cards: [spells[0].name, piece.name], bracket: "R", needs: ["Persist Creature"] }]), "needs a third card");
  // a Game Changer land counts for the bracket too (Gaea's Cradle is fast mana)
  const cradle = slimOf({ name: "Gaea's Cradle", typeLine: "Legendary Land", gameChanger: true });
  const c = CS.buildCounts([zurgo, cradle], CS.deckProfile([zurgo, cradle], zurgo.name), {}, {});
  assert.deepEqual([c.gc, c.fast, c.lands], [1, 1, 1]);
});

// ---------------------------------------------------------------- cycle 91: card wording
// Card-level label wording, on real Oracle text typed in ASCII: " - " in a type line and " --" in text are the dash, a
// loyalty "-N:" is the minus sign and "* " at the start of a line is a mode bullet, all built from char codes.
const C91_DASH = String.fromCharCode(8212);
const C91_MINUS = String.fromCharCode(8722);
const C91_BULLET = String.fromCharCode(8226);
const c91 = (name, typeLine, text, cmc, power) => ({
  id: "c91-" + name,
  name: name,
  typeLine: typeLine.split(" - ").join(" " + C91_DASH + " "),
  cmc: cmc == null ? 3 : cmc,
  text: text
    .replace(/ --(?= |\n|$)/g, " " + C91_DASH)
    .replace(/(^|\n)-(\d+:)/g, "$1" + C91_MINUS + "$2")
    .replace(/(^|\n)\* /g, "$1" + C91_BULLET + " "),
  power: power,
  toughness: power,
});
const c91T = (name, typeLine, text, cmc, power) => CS.cardTraits(c91(name, typeLine, text, cmc, power));
const c91Win = (s, kind) => CS.routeWin(CS.cardTraits(s), s, { kind: kind, also: [] });

test("cycle 91: card wording: board damage must reach a player; damage equal to a creature's power to any target is burn", () => {
  const BOARD = "turns your board into damage";
  const win = (s) => c91Win(s, "go-wide");
  assert.equal(win(c91("Dragon Tempest", "Enchantment", "Whenever a creature you control with flying enters, it gains haste until end of turn.\nWhenever a Dragon you control enters, it deals X damage to any target, where X is the number of Dragons you control.", 2)), BOARD, "X damage where X counts your creatures");
  assert.equal(win(c91("Dogpile", "Instant", "Dogpile deals damage to any target equal to the number of attacking creatures you control.", 4)), BOARD);
  assert.notEqual(win(c91("Outnumber", "Instant", "Outnumber deals damage to target creature equal to the number of creatures you control.", 1)), BOARD, "a creature only");
  assert.notEqual(win(c91("Generous Plunderer", "Creature - Human Rogue", "Menace\nAt the beginning of your upkeep, you may create a Treasure token. When you do, target opponent creates a tapped Treasure token.\nWhenever this creature attacks, it deals damage to defending player equal to the number of artifacts they control.", 2, 2)), BOARD, "counts their artifacts, not your board");
  assert.ok(c91T("Fling", "Instant", "As an additional cost to cast this spell, sacrifice a creature.\nFling deals damage equal to the sacrificed creature's power to any target.", 2).gives.burn);
  assert.ok(c91T("Soul's Fire", "Instant", "Target creature you control deals damage equal to its power to any target.", 3).gives.burn);
  assert.ok(!c91T("Rabid Bite", "Sorcery", "Target creature you control deals damage equal to its power to target creature you don't control.", 2).gives.burn, "a bite at a creature is removal");
});

test("cycle 91: card wording: a finisher reason ties the damage to the death or cast trigger it names", () => {
  const DRAINS = "drains the table as creatures die";
  const SPELLS = "deals damage as you cast spells";
  // one-shot death damage, a death trigger that only transforms, a spell's own damage next to a reanimation mode
  assert.notEqual(c91Win(c91("Juri, Master of the Revue", "Legendary Creature - Human Shaman", "Whenever you sacrifice a permanent, put a +1/+1 counter on Juri.\nWhen Juri dies, it deals damage equal to its power to any target.", 2, 1), "aristocrats"), DRAINS);
  assert.notEqual(c91Win(c91("Kolaghan's Command", "Instant", "Choose two --\n* Return target creature card from your graveyard to your hand.\n* Target player discards a card.\n* Destroy target artifact.\n* Kolaghan's Command deals 2 damage to any target.", 3), "aristocrats"), DRAINS);
  assert.equal(c91Win(c91("Ajani, Nacatl Pariah // Ajani, Nacatl Avenger", "Legendary Creature - Cat Warrior // Legendary Planeswalker - Ajani", "When Ajani enters, create a 2/1 white Cat Warrior creature token.\nWhenever one or more other Cats you control die, you may exile Ajani, then return him to the battlefield transformed under his owner's control.\n+2: Put a +1/+1 counter on each Cat you control.\n0: Create a 2/1 white Cat Warrior creature token. When you do, if you control a red permanent other than Ajani, he deals damage equal to the number of creatures you control to any target.\n-4: Each opponent chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest.", 2, 1), "go-wide"), "turns your board into damage");
  // damage from a death trigger or a sacrifice, on one line or fed to an ability that spends it
  assert.equal(c91Win(c91("Goblin Sharpshooter", "Creature - Goblin", "This creature doesn't untap during your untap step.\nWhenever a creature dies, untap this creature.\n{T}: This creature deals 1 damage to any target.", 3, 1), "aristocrats"), DRAINS);
  assert.equal(c91Win(c91("Deathbringer Thoctar", "Creature - Zombie Beast", "Whenever another creature dies, you may put a +1/+1 counter on this creature.\nRemove a +1/+1 counter from this creature: It deals 1 damage to any target.", 6, 3), "aristocrats"), DRAINS);
  assert.equal(c91Win(c91("Blood Artist", "Creature - Vampire", "Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.", 2, 0), "aristocrats"), DRAINS);
  assert.equal(c91Win(c91("Mayhem Devil", "Creature - Devil", "Whenever a player sacrifices a permanent, this creature deals 1 damage to any target.", 3, 3), "aristocrats"), DRAINS);
  // spells: a death or attack trigger isn't a cast trigger; untapping or life fed by casting is
  assert.notEqual(c91Win(c91("Cyclops Superconductor", "Creature - Cyclops Wizard", "Prowess (Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.)\nWhen this creature enters, you get {E}{E}{E} (three energy counters).\nWhen this creature dies, you may pay {E}{E}{E}. When you do, this creature deals damage equal to its power to any target.", 3, 2), "spells"), SPELLS);
  assert.equal(c91Win(c91("Thor, God of Thunder", "Legendary Creature - God Warrior Hero", "Flying\nWhen Thor enters, exile target Equipment, instant, or sorcery card from your graveyard. Until the end of your next turn, you may play that card.\nWhenever you cast a noncreature spell, Thor deals damage equal to that spell's mana value to any target.", 5, 5), "spells"), SPELLS);
  assert.equal(c91Win(c91("Guttersnipe", "Creature - Goblin Shaman", "Whenever you cast an instant or sorcery spell, this creature deals 2 damage to each opponent.", 3, 2), "spells"), SPELLS);
  assert.equal(c91Win(c91("Thermo-Alchemist", "Creature - Human Shaman", "Defender\n{T}: This creature deals 1 damage to each opponent.\nWhenever you cast an instant or sorcery spell, untap this creature.", 2, 0), "spells"), SPELLS);
  assert.equal(c91Win(c91("Aetherflux Reservoir", "Artifact", "Whenever you cast a spell, you gain 1 life for each spell you've cast this turn.\nPay 50 life: This artifact deals 50 damage to any target.", 4), "spells"), SPELLS);
  assert.equal(c91Win(c91("Crypt Ghast", "Creature - Spirit", "Extort (Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain that much life.)\nWhenever you tap a Swamp for mana, add an additional {B}.", 4, 2), "spells"), SPELLS);
});

test("cycle 91: card wording: a one-turn pump of the other attackers doesn't stop a commander growing itself", () => {
  const t = (name, type, text, cmc, power) => CS.cardTraits(c91(name, type, text, cmc, power));
  assert.equal(CS.selfGrows(t("Qala, Ajani's Pridemate", "Legendary Creature - Cat Warrior", "Whenever Qala attacks, other attacking creatures you control get +X/+0 until end of turn, where X is the number of counters on Qala.\nWhenever you gain life, put a +1/+1 counter on Qala.\n{3}{W}: You gain 1 life.", 4, 3)), "grows itself with counters");
  assert.ok(CS.selfGrows(t("Black Panther, Most Dangerous", "Legendary Creature - Human Warrior Hero", "Whenever Black Panther is dealt damage, he deals that much damage to any other target.\nPower-up -- {5}{W}{W}: Put two +1/+1 counters on Black Panther. Other creatures you control get +2/+2 until end of turn. (Activate each power-up ability only once. Reduce the cost by his mana cost if he entered this turn.)", 3, 3)));
  // the guard stays for commanders that grow the whole team for good
  assert.equal(CS.selfGrows(t("Gorma, the Gullet", "Legendary Creature - Pest Frog", "Lifelink\nWhenever another creature you control dies, put a +1/+1 counter on Gorma.\nNontoken creatures you control enter with an additional +1/+1 counter on them for each creature that died under your control this turn.", 3, 1)), null);
  assert.equal(CS.selfGrows(t("Mikaeus, the Lunarch", "Legendary Creature - Human Cleric", "Mikaeus enters with X +1/+1 counters on it.\n{T}: Put a +1/+1 counter on Mikaeus.\n{T}, Remove a +1/+1 counter from Mikaeus: Put a +1/+1 counter on each other creature you control.", 1, 0)), null);
});

test("cycle 91: card wording: what an opponent's emblem, their blockers or their goaded creature get isn't yours", () => {
  const garruk = c91T("Garruk, Apex Predator", "Legendary Planeswalker - Garruk", "+1: Destroy another target planeswalker.\n+1: Create a 3/3 black Beast creature token with deathtouch.\n-3: Destroy target creature. You gain life equal to its toughness.\n-8: Target opponent gets an emblem with \"Whenever a creature attacks you, it gets +5/+5 and gains trample until end of turn.\"", 7);
  assert.ok(!garruk.gives.kwtrample && !garruk.gives.attacked);
  const alms = c91T("Alms Beast", "Creature - Beast", "Creatures blocking or blocked by this creature have lifelink.", 4, 6);
  assert.ok(!alms.gives.kwlifelink && !alms.gives.lifegain);
  assert.ok(!c91T("Kitt Kanto, Mayhem Diva", "Legendary Creature - Cat Bard Druid", "When Kitt Kanto enters, create a 1/1 green and white Citizen creature token.\nAt the beginning of combat on each player's turn, you may tap two untapped creatures you control. When you do, target creature that player controls gets +2/+2 and gains trample until end of turn. Goad that creature.", 4, 3).gives.kwtrample);
  // real grants stay, and so does what this card does to its blockers
  assert.ok(c91T("Craterhoof Behemoth", "Creature - Beast", "Haste\nWhen this creature enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.", 8, 5).gives.kwtrample);
  assert.ok(c91T("Vault of the Archangel", "Land", "{T}: Add {C}.\n{2}{W}{B}, {T}: Creatures you control gain deathtouch and lifelink until end of turn.", 0).gives.kwlifelink);
  assert.ok(c91T("Knight of Dusk", "Creature - Human Knight", "{B}{B}: Destroy target creature blocking this creature.", 3, 2).gives.targets);
});

test("cycle 91: card wording: 'its controller creates' after any creature enters; 'same name' in removal and hate isn't a payoff", () => {
  const dual = c91T("Dual Nature", "Enchantment", "Whenever a nontoken creature enters, its controller creates a token that's a copy of that creature.\nWhenever a nontoken creature leaves the battlefield, exile all tokens with the same name as that creature.\nWhen this enchantment leaves the battlefield, exile all tokens created with this enchantment.", 6);
  assert.ok(dual.gives.bodies, "your creatures are copied too");
  assert.ok(!dual.wants.deaths, "exiling its own tokens isn't a death payoff");
  assert.ok(!dual.wants.samename);
  assert.ok(c91T("Genesis Chamber", "Artifact", "Whenever a nontoken creature enters, if this artifact is untapped, that creature's controller creates a 1/1 colorless Myr artifact creature token.", 2).gives.bodies, "your creatures enter too");
  // a copy handed to another player stays out
  assert.ok(!c91T("Fractured Identity", "Sorcery", "Exile target nonland permanent. Each player other than its controller creates a token that's a copy of it.", 5).gives.bodies);
  assert.ok(!c91T("Maelstrom Pulse", "Sorcery", "Destroy target nonland permanent and all other permanents with the same name as that permanent.", 3).wants.samename);
  assert.ok(!c91T("Cornered Market", "Enchantment", "Players can't cast spells with the same name as a nontoken permanent.\nPlayers can't play nonbasic lands with the same name as a nontoken permanent.", 3).wants.samename);
  assert.ok(c91T("Mirror Box", "Artifact", "The \"legend rule\" doesn't apply to permanents you control.\nEach legendary creature you control gets +1/+1.\nEach nontoken creature you control gets +1/+1 for each other creature you control with the same name as that creature.", 3).wants.samename);
});

test("cycle 91: card wording: a cheat capped by another card's mana value isn't big; an X set in a later sentence is", () => {
  const big = (name, type, text, cmc, power) => !!c91T(name, type, text, cmc, power).wants.big;
  assert.ok(!big("Birthing Pod", "Artifact", "({G/P} can be paid with either {G} or 2 life.)\n{1}{G/P}, {T}, Sacrifice a creature: Search your library for a creature card with mana value equal to 1 plus the sacrificed creature's mana value, put that card onto the battlefield, then shuffle. Activate only as a sorcery.", 4));
  assert.ok(!big("Birthing Ritual", "Enchantment", "At the beginning of your end step, if you control a creature, look at the top seven cards of your library. Then you may sacrifice a creature. If you do, you may put a creature card with mana value X or less from among those cards onto the battlefield, where X is 1 plus the sacrificed creature's mana value. Put the rest on the bottom of your library in a random order.", 2), "where X is 1 plus");
  assert.ok(!big("Kodama of the East Tree", "Legendary Creature - Spirit", "Reach\nWhenever another permanent you control enters, if it wasn't put onto the battlefield with this ability, you may put a permanent card with equal or lesser mana value from your hand onto the battlefield.\nPartner (You can have two commanders if both have partner.)", 6, 6), "equal or lesser mana value");
  assert.ok(!big("Arni Metalbrow", "Legendary Creature - Human Berserker", "Whenever a creature you control attacks or enters attacking, you may pay {1}{R}. If you do, you may put a creature card with mana value less than that creature's mana value from your hand onto the battlefield tapped and attacking.", 3, 3), "less than that creature's mana value");
  assert.ok(!big("Scrap Welder", "Creature - Goblin Artificer", "{T}, Sacrifice an artifact with mana value X: Return target artifact card with mana value less than X from your graveyard to the battlefield. It gains haste until end of turn.", 3, 3), "less than X");
  assert.ok(!big("Smelting Vat", "Artifact", "{1}, {T}, Sacrifice another artifact: Reveal the top eight cards of your library. Put up to two noncreature artifact cards with total mana value less than or equal to the sacrificed artifact's mana value from among them onto the battlefield and the rest on the bottom of your library in a random order.", 4));
  assert.ok(big("Emergent Woodwurm", "Creature - Wurm", "Backup 3 (When this creature enters, put three +1/+1 counters on target creature. If that's another creature, it gains the following ability until end of turn.)\nWhenever this creature attacks, look at the top X cards of your library, where X is its power. You may put a permanent card with mana value X or less from among them onto the battlefield. Put the rest on the bottom of your library in a random order.", 7, 4), "where X is its power, a sentence earlier");
  assert.ok(big("Hatchery Spider", "Creature - Spider", "Reach\nUndergrowth -- When you cast this spell, reveal the top X cards of your library, where X is the number of creature cards in your graveyard. You may put a green permanent card with mana value X or less from among them onto the battlefield. Put the rest on the bottom of your library in a random order.", 7, 5));
  assert.ok(big("Sneak Attack", "Enchantment", "{R}: You may put a creature card from your hand onto the battlefield. That creature gains haste. Sacrifice the creature at the beginning of the next end step.", 4));
});

test("cycle 91: card wording: deterrents: no life lost to damage, damage dealt elsewhere for good, attack taxes and punishers", () => {
  const deter = (name, type, text, cmc, power) => !!c91T(name, type, text, cmc, power).gives.deter;
  assert.ok(deter("Kazuul, Tyrant of the Cliffs", "Legendary Creature - Ogre Warrior", "Whenever a creature an opponent controls attacks, if you're the defending player, create a 3/3 red Ogre creature token unless that creature's controller pays {3}.", 5, 5));
  assert.ok(deter("Archon of Coronation", "Creature - Archon", "Flying\nWhen this creature enters, you become the monarch.\nAs long as you're the monarch, damage doesn't cause you to lose life. (When a creature deals combat damage to you, its controller still becomes the monarch.)", 6, 5));
  assert.ok(deter("Pariah", "Enchantment - Aura", "Enchant creature\nAll damage that would be dealt to you is dealt to enchanted creature instead.", 3));
  assert.ok(deter("Briar Patch", "Enchantment", "Whenever a creature attacks you, it gets -1/-0 until end of turn.", 3));
  assert.ok(deter("Cunning Rhetoric", "Enchantment", "Whenever an opponent attacks you and/or one or more planeswalkers you control, exile the top card of that player's library. You may play that card for as long as it remains exiled, and you may spend mana as though it were mana of any color to cast it.", 3));
  assert.ok(deter("Struggle for Project Purity", "Enchantment", "As this enchantment enters, choose Brotherhood or Enclave.\n* Brotherhood -- At the beginning of your upkeep, each opponent draws a card. You draw a card for each card drawn this way.\n* Enclave -- Whenever a player attacks you with one or more creatures, that player gets twice that many rad counters.", 4));
  assert.ok(deter("MacCready, Lamplight Mayor", "Legendary Creature - Human Advisor", "Whenever a creature you control with power 2 or less attacks, it gains skulk until end of turn. (It can't be blocked by creatures with greater power.)\nWhenever a creature with power 4 or greater attacks you, its controller loses 2 life and you gain 2 life.", 2, 1));
  assert.ok(deter("Tomik, Wielder of Law", "Legendary Creature - Human Advisor", "Affinity for planeswalkers (This spell costs {1} less to cast for each planeswalker you control.)\nFlying, vigilance\nWhenever an opponent attacks with creatures, if two or more of those creatures are attacking you and/or planeswalkers you control, that opponent loses 3 life and you draw a card.", 3, 2));
  assert.ok(deter("Raking Canopy", "Enchantment", "Whenever a creature with flying attacks you, this enchantment deals 4 damage to it.", 3));
  assert.ok(deter("Lost in the Woods", "Enchantment", "Whenever a creature attacks you or a planeswalker you control, reveal the top card of your library. If it's a Forest card, remove that creature from combat. Then put the revealed card on the bottom of your library.", 5));
  assert.ok(deter("Boarded Window", "Artifact", "Creatures attacking you get -1/-0.\nAt the beginning of each end step, if you were dealt 4 or more damage this turn, exile this artifact.", 3));
  // not: voltron gear's redirect, a one-turn redirect or fog, the monarch alone, an attack trick
  assert.ok(!deter("With Great Power . . .", "Enchantment - Aura", "Enchant creature you control\nEnchanted creature gets +2/+2 for each Aura and Equipment attached to it.\nAll damage that would be dealt to you is dealt to enchanted creature instead.", 4));
  assert.ok(!deter("Heroic Sacrifice", "Instant", "Choose target creature you control. Until end of turn, all damage that would be dealt to you and creatures you control is dealt to the chosen creature instead (if it's still on the battlefield). When that creature dies this turn, put its counters on up to one target creature you control and draw a card.", 2));
  assert.ok(!deter("Fog", "Instant", "Prevent all combat damage that would be dealt this turn.", 1));
  assert.ok(!deter("Palace Jailer", "Creature - Human Soldier", "When this creature enters, you become the monarch.\nWhen this creature enters, exile target creature an opponent controls until an opponent becomes the monarch.", 4, 2));
  assert.ok(!deter("Leery Fogbeast", "Creature - Beast", "Whenever this creature becomes blocked, prevent all combat damage that would be dealt this turn.", 3, 4));
});

test("cycle 91: card wording: a tutor that puts a creature card onto the battlefield isn't a blinker", () => {
  assert.ok(!c91T("Green Sun's Zenith", "Sorcery", "Search your library for a green creature card with mana value X or less, put it onto the battlefield, then shuffle. Shuffle Green Sun's Zenith into its owner's library.", 1).gives.blink);
  assert.ok(!c91T("Natural Order", "Sorcery", "As an additional cost to cast this spell, sacrifice a green creature.\nSearch your library for a green creature card, put it onto the battlefield, then shuffle.", 4).gives.blink);
  assert.ok(!c91T("Birthing Pod", "Artifact", "({G/P} can be paid with either {G} or 2 life.)\n{1}{G/P}, {T}, Sacrifice a creature: Search your library for a creature card with mana value equal to 1 plus the sacrificed creature's mana value, put that card onto the battlefield, then shuffle. Activate only as a sorcery.", 4).gives.blink);
  assert.ok(c91T("Ephemerate", "Instant", "Exile target creature you control, then return it to the battlefield under its owner's control.\nRebound (If you cast this spell from your hand, exile it as it resolves. At the beginning of your next upkeep, you may cast this card from exile without paying its mana cost.)", 1).gives.blink);
});

test("cycle 91: card wording: Fit counts a changeling for the tribe, not a card that makes changeling tokens", () => {
  const lord = c91("C91 Lord", "Legendary Creature - Elf Druid", "Other Elves you control get +1/+1.", 3, 3);
  const elves = Array.from({ length: 14 }, (_, i) => c91("C91 Elf " + i, "Creature - Elf Warrior", "", 2, 2));
  const profile = CS.deckProfile([lord].concat(elves), lord.name);
  const tribal = (s) => CS.fitScore(s, profile).reasons.some((r) => /deck cares about Elves/.test(r));
  assert.ok(tribal(c91("Changeling Outcast", "Creature - Shapeshifter", "Changeling (This card is every creature type.)\nThis creature can't block and can't be blocked.", 1, 1)));
  assert.ok(!tribal(c91("Belonging", "Creature - Elemental Incarnation", "When this creature enters, create three 1/1 colorless Shapeshifter creature tokens with changeling. (They're every creature type.)\nEncore {6}{W}{W} ({6}{W}{W}, Exile this card from your graveyard: For each opponent, create a token copy that attacks that opponent this turn if able. They gain haste. Sacrifice them at the beginning of the next end step. Activate only as a sorcery.)", 6, 6)), "a token maker");
});

test("cycle 91: card wording: group hug: an offer the other players may take; not bait for a punisher or a goad, nor a drawback when cast", () => {
  const hug = (name, type, text, cmc, power) => !!c91T(name, type, text, cmc, power).gives.hug;
  assert.ok(hug("Tempting Contract", "Artifact", "At the beginning of your upkeep, each opponent may create a Treasure token. For each opponent who does, you create a Treasure token.", 4));
  assert.ok(hug("Tataru Taru", "Legendary Creature - Dwarf Advisor", "When Tataru Taru enters, you draw a card and target opponent may draw a card.\nScions' Secretary -- Whenever an opponent draws a card, if it isn't that player's turn, create a tapped Treasure token. This ability triggers only once each turn.", 2, 0));
  assert.ok(hug("Ghirapur Orrery", "Artifact", "Each player may play an additional land on each of their turns.\nAt the beginning of each player's upkeep, if that player has no cards in hand, that player draws three cards.", 4));
  assert.ok(hug("Orzhov Advokist", "Creature - Human Advisor", "At the beginning of your upkeep, each player may put two +1/+1 counters on a creature they control. If a player does, creatures that player controls can't attack you or planeswalkers you control until your next turn.", 3, 1));
  assert.ok(hug("Peace in Our Time", "Enchantment", "At the beginning of combat on each player's turn, that player may draw a card. If they do, they can't attack this turn and you put a peace counter on this enchantment.\nAt the beginning of your upkeep, if this enchantment has twelve or more peace counters on it, you win the game.", 4));
  assert.ok(hug("Willie Lumpkin, Postman", "Legendary Creature - Human Citizen", "Willie Lumpkin can't be blocked.\nWhenever Willie Lumpkin deals combat damage to an opponent, you draw a card and that player may draw a card. If they do, that player can't attack you or permanents you control during their next turn.", 2, 1));
  assert.ok(hug("Curse of Echoes", "Enchantment - Aura Curse", "Enchant player\nWhenever enchanted player casts an instant or sorcery spell, each other player may copy that spell and may choose new targets for the copy they control.", 5));
  // not: a punisher choice, a goad, "may have you draw", a drawback when cast
  assert.ok(!hug("Kuroki, Thief of Talents", "Legendary Creature - Spirit", "Menace\nAt the beginning of your end step, target opponent may draw four cards. If they do, look at that player's hand and you may cast a spell from their hand without paying its mana cost. If they don't, put two +1/+1 counters on Kuroki.", 5, 4));
  assert.ok(!hug("Agitator Ant", "Creature - Insect", "At the beginning of your end step, each player may put two +1/+1 counters on a creature they control. Goad each creature that had counters put on it this way. (Until your next turn, those creatures attack each combat if able and attack a player other than you if able.)", 3, 2));
  assert.ok(!hug("Combustible Gearhulk", "Artifact Creature - Construct", "First strike\nWhen this creature enters, target opponent may have you draw three cards. If the player doesn't, you mill three cards, then this creature deals damage to that player equal to the total mana value of those cards.", 6, 6), "may have you draw");
  assert.ok(!hug("Wumpus Aberration", "Creature - Eldrazi Beast", "Devoid (This card has no color.)\nWhen you cast this spell, if {C} wasn't spent to cast it, target opponent may put a creature card from their hand onto the battlefield.\nTrample", 4, 6), "a drawback when cast");
  // donation and its payoffs read as before: a borrow is theft, giving an opponent's creature to another isn't hug
  const zidane = c91T("Zidane, Tantalus Thief", "Legendary Creature - Human Mutant Scout", "When Zidane enters, gain control of target creature an opponent controls until end of turn. Untap it. It gains lifelink and haste until end of turn.\nWhenever an opponent gains control of a permanent from you, you create a Treasure token.", 5, 3);
  assert.ok(zidane.gives.theft && !zidane.gives.hug);
  const wrong = c91T("Wrong Turn", "Instant", "Target opponent gains control of target creature. (If an attacking or blocking creature changes controllers, it's removed from combat.)", 3);
  assert.ok(!wrong.gives.hug && !wrong.gives.theft);
});

test("cycle 91: card wording: theft: Threaten effects on any permanent, control for any time, exchanges, one sentence at a time", () => {
  const theft = (name, type, text, cmc, power) => !!c91T(name, type, text, cmc, power).gives.theft;
  assert.ok(theft("Threaten", "Sorcery", "Untap target creature and gain control of it until end of turn. That creature gains haste until end of turn. (It can attack and {T} this turn.)", 3));
  assert.ok(theft("Dragonlord Silumgar", "Legendary Creature - Elder Dragon", "Flying, deathtouch\nWhen Dragonlord Silumgar enters, gain control of target creature or planeswalker for as long as you control Dragonlord Silumgar.", 6, 3));
  assert.ok(theft("Hellkite Tyrant", "Creature - Dragon", "Flying, trample\nWhenever this creature deals combat damage to a player, gain control of all artifacts that player controls.\nAt the beginning of your upkeep, if you control twenty or more artifacts, you win the game.", 6, 6));
  assert.ok(theft("Vedalken Shackles", "Artifact", "You may choose not to untap this artifact during your untap step.\n{2}, {T}: Gain control of target creature with power less than or equal to the number of Islands you control for as long as this artifact remains tapped.", 3));
  assert.ok(theft("Treasure Nabber", "Creature - Goblin Rogue", "Whenever an opponent taps an artifact for mana, gain control of that artifact until the end of your next turn.", 3, 3));
  assert.ok(theft("Insurrection", "Sorcery", "Untap all creatures and gain control of them until end of turn. They gain haste until end of turn.", 8));
  assert.ok(theft("Seize the Spotlight", "Sorcery", "Each opponent chooses fame or fortune. For each player who chose fame, gain control of a creature that player controls until end of turn. Untap those creatures and they gain haste until end of turn. For each player who chose fortune, you draw a card and create a Treasure token.", 3));
  assert.ok(theft("Mass Manipulation", "Sorcery", "Gain control of X target creatures and/or planeswalkers.", 4));
  assert.ok(theft("Olivia Voldaren", "Legendary Creature - Vampire", "Flying\n{1}{R}: Olivia Voldaren deals 1 damage to another target creature. That creature becomes a Vampire in addition to its other types. Put a +1/+1 counter on Olivia Voldaren.\n{3}{B}{B}: Gain control of target Vampire for as long as you control Olivia Voldaren.", 4, 3));
  assert.ok(theft("Gilded Drake", "Creature - Drake", "Flying\nWhen this creature enters, exchange control of this creature and up to one target creature an opponent controls. If you don't or can't make an exchange, sacrifice this creature. This ability still resolves if its target becomes illegal.", 2, 3));
  assert.ok(theft("Infernal Denizen", "Creature - Demon", "At the beginning of your upkeep, sacrifice two Swamps. If you can't, tap this creature, and an opponent may gain control of a creature you control of their choice for as long as this creature remains on the battlefield.\n{T}: Gain control of target creature for as long as this creature remains on the battlefield.", 8, 5), "giving one away in another sentence");
  // not: giving your own permanent away, another player taking it, control of a player's turn
  assert.ok(!theft("Harmless Offering", "Sorcery", "Target opponent gains control of target permanent you control.", 3));
  assert.ok(!theft("Stardew Valley", "Land", "{T}: Add {C}.\n{2}, {T}, Tap an untapped creature you control: Create a Food token.\n{3}, {T}: Choose target permanent you control. Draw a card, then another player of your choice may gain control of that permanent. Activate only as a sorcery.", 0));
  assert.ok(!theft("Emrakul, the Promised End", "Legendary Creature - Eldrazi", "This spell costs {1} less to cast for each card type among cards in your graveyard.\nWhen you cast this spell, you gain control of target opponent during that player's next turn. After that turn, that player takes an extra turn.\nFlying, trample, protection from instants", 13, 13));
  // playing the top of an opponent's library stays both theft and the exile plan, as before
  const rag = c91T("Ragavan, Nimble Pilferer", "Legendary Creature - Monkey Pirate", "Whenever Ragavan deals combat damage to a player, create a Treasure token and exile the top card of that player's library. Until end of turn, you may cast that card.\nDash {1}{R} (You may cast this spell for its dash cost. If you do, it gains haste, and it's returned from the battlefield to its owner's hand at the beginning of the next end step.)", 1, 2);
  assert.ok(rag.gives.exile && rag.gives.theft);
});

// ---------------------------------------------------------------- cycle 91: the deck read
// Synthetic decks (c90p type lines) and real Oracle text where a card is named.
const c91r = (d) => CS.deckProfile(d, d[0].name).route;

test("cycle 91 deck read: drain is opponents losing life; paying your own life isn't drain", () => {
  const capt = c90p("Read Captain", "Legendary Creature - Human Soldier", "Whenever this creature attacks, draw a card.", 3, 3);
  const drainer = (i) => c90p("drainer" + i, "Creature - Vampire", "When this creature enters, each opponent loses 1 life and you gain 1 life.", 3, 2);
  const payer = (i) => c90p("payer" + i, "Instant", "Destroy target creature. You lose 2 life.", 2);
  const deluge = (i) => c90p("deluge" + i, "Sorcery", "As an additional cost to cast this spell, pay X life.\nAll creatures get -X/-X until end of turn.", 3);
  const r = c91r([capt].concat(c90pMany(10, drainer), c90pMany(8, payer), c90pMany(4, deluge)));
  assert.equal(r.scores.drain, 10, JSON.stringify(r.scores));
  assert.equal(CS.planRead(r).wins, "drain");
  // the commander alone isn't a plan: an attack trigger in a deck with nothing else that attacks
  assert.ok(!(r.scores.aggro >= 8), JSON.stringify(r.scores));
});

test("cycle 91 deck read: a tribe that leads the read doesn't push the win plan out", () => {
  const lord = c90p("Goblin Lord", "Legendary Creature - Goblin Warrior", "Other Goblins you control get +1/+1.", 3, 2);
  const gob = (i) => c90p("gob" + i, "Creature - Goblin", "Haste", 1, 1);
  const swing = (i) => c90p("swing" + i, "Creature - Goblin Berserker", "Whenever this creature attacks, it gets +2/+0 until end of turn.", 2, 2);
  const wide = (i) => c90p("wide" + i, "Sorcery", "Create two 1/1 red Goblin creature tokens.", 2);
  const r = c91r([lord].concat(c90pMany(25, gob), c90pMany(22, swing), c90pMany(6, wide)));
  assert.equal(r.kind, "kindred");
  assert.ok(r.scores.aggro < 0.6 * r.scores.kindred && r.scores.aggro >= CS.WIN_BARS.aggro, JSON.stringify(r.scores));
  // cycle 91 (win bars): 16 attack cards clear the general bar but not aggro's own
  const r16 = c91r([lord].concat(c90pMany(25, gob), c90pMany(16, swing), c90pMany(6, wide)));
  assert.equal(CS.planRead(r16).wins, null, JSON.stringify(r16.scores));
  assert.equal(CS.planRead(r).wins, "aggro", "the win gets its own slot");
  // under the bar no win is named
  const r2 = c91r([lord].concat(c90pMany(25, gob), c90pMany(6, swing), c90pMany(6, wide)));
  assert.equal(CS.planRead(r2).wins, null, JSON.stringify(r2.scores));
});

test("cycle 91 deck read: the commander first: a commander that names its tribe and grows it reads both", () => {
  const chief = c90p("Elf Chief", "Legendary Creature - Elf Druid", "Whenever another Elf you control enters, put a +1/+1 counter on it.", 3, 2);
  const elf = (i) => c90p("elf" + i, "Creature - Elf", "", 1, 1);
  const grow = (i) => c90p("grow" + i, "Creature - Snake", "When this creature enters, put a +1/+1 counter on target creature.", 2, 2);
  const art = (i) => c90p("art" + i, "Artifact", "{T}: Add {C}.", 2);
  const artPay = (i) => c90p("artpay" + i, "Creature - Construct", "Whenever an artifact you control enters, draw a card.", 3, 2);
  const r = c91r([chief].concat(c90pMany(18, elf), c90pMany(16, grow), c90pMany(20, art), c90pMany(8, artPay)));
  assert.deepEqual(CS.planRead(r).runs, ["kindred", "counters"], JSON.stringify(r.scores));
  assert.equal(r.scores.kindred, 18 + CS.CMD_WEIGHT, "a named tribe weighs as much as any plan the commander touches");
});

test("cycle 91 deck read: an opponent's life loss after another clause is drain; 'target player draws and loses' isn't", () => {
  const junji = c91T("Junji, the Midnight Sky", "Legendary Creature - Dragon Spirit", "Flying, menace\nWhen Junji dies, choose one --\n* Each opponent discards two cards and loses 2 life.\n* Put target non-Dragon creature card from a graveyard onto the battlefield under your control. You lose 2 life.", 5, 5);
  assert.ok(junji.gives.drain);
  const tiny = c91T("Tinybones, Trinket Thief", "Legendary Creature - Skeleton Rogue", "At the beginning of each end step, if an opponent discarded a card this turn, you draw a card and you lose 1 life.\n{4}{B}{B}: Each opponent with no cards in hand loses 10 life.", 2, 1);
  assert.ok(tiny.gives.drain);
  assert.ok(!c91T("Sign in Blood", "Sorcery", "Target player draws two cards and loses 2 life.", 2).gives.drain, "usually your own draw");
});

// ------------------------------------------------------------------ cycle 93: places, counts and lists

test("cycle 93: CS.deckStep gives the deck's next step from its count", () => {
  assert.deepEqual(CS.deckStep({ total: 103, picks: 3, cuts: 0, basics: 0 }), { over: 3, label: "Cut 3", action: "cut" });
  assert.deepEqual(CS.deckStep({ total: 98, picks: 0, cuts: 2, basics: 0 }), { over: -2, label: "Add 2", action: "add" });
  assert.deepEqual(CS.deckStep({ total: 100, picks: 2, cuts: 2, basics: 0 }), { over: 0, label: "Done", action: "copy" });
  assert.equal(CS.deckStep({ total: 100, picks: 0, cuts: 0, basics: 3 }).label, "Done", "a build's basic lands are a change");
  assert.deepEqual(
    CS.deckStep({ total: 100, picks: 0, cuts: 0, basics: 0 }),
    { over: 0, label: "At 100", action: "copy" },
    "a pasted 100 left as it is copies too",
  );
  assert.deepEqual(CS.deckStep({ total: 99 }), { over: -1, label: "Add 1", action: "add" });
  assert.equal(CS.deckStep(null).action, "add");
});

test("cycle 93: CS.cutTitle: Cut Cards only cuts back to 100", () => {
  assert.equal(CS.cutTitle(3), "Cut to 100" + CS.DOT + "3 to go");
  assert.equal(CS.cutTitle(0), "At 100" + CS.DOT + "nothing to cut");
  assert.equal(CS.cutTitle(-2), "2 under 100" + CS.DOT + "nothing to cut");
  assert.equal(CS.cutTitle(CS.deckStep({ total: 101, picks: 1 }).over), "Cut to 100" + CS.DOT + "1 to go");
  [CS.cutTitle(3), CS.cutTitle(0), CS.cutTitle(-2)].forEach((t) => assert.ok(!/\.$/.test(t), "short tags, no closing period: " + t));
});

test("cycle 93: CS.listGroups puts every list in one group, in one order", () => {
  const P = (key, group) => ({ key, group });
  const roles = CS.ROLES.map((r) => P("role:" + r.key, "role"));
  // the page's order: Best for your deck, EDHREC's piles, Closers, Combos, Good in any deck, the roles, themes, Power up
  const main = ["fit", "best", "creatures", "spells", "artifacts", "enchantments", "lands", "other", "closers", "combos", "any"].map((k) => P(k, "main"));
  const piles = main.concat(roles, [P("theme:tokens", "theme"), P("theme:aristocrats", "theme"), P("power", "theme")]);
  const flat = (gs) => gs.flatMap((x) => x.keys);
  const g = CS.listGroups(piles, "fit");
  assert.deepEqual(
    g.map((x) => x.head),
    ["Best for Your Deck", "By Job", "By Type", "Closers and Combo Pieces", "Themes"],
  );
  assert.deepEqual(g.map((x) => x.head), CS.LIST_GROUP_HEADS);
  assert.deepEqual(g[0].keys, ["fit", "best", "any"]);
  assert.deepEqual(g[1].keys, CS.ROLES.map((r) => "role:" + r.key), "the roles in CS.ROLES order");
  assert.deepEqual(g[2].keys, ["creatures", "spells", "artifacts", "enchantments", "lands", "other"]);
  assert.deepEqual(g[3].keys, ["closers", "combos"]);
  assert.deepEqual(g[4].keys, ["theme:tokens", "theme:aristocrats", "power"], "themes as listed, then Power up");
  assert.deepEqual(flat(g).slice().sort(), piles.map((p) => p.key).sort(), "every list exactly once");
  // the input order of the fixed groups doesn't matter
  assert.deepEqual(flat(CS.listGroups(main.slice().reverse().concat(roles.slice().reverse()), "fit")), flat(CS.listGroups(main.concat(roles), "fit")));
  // a build: For your build leads, then Filled for you, then Best for your deck
  const build = [P("fills", "main"), P("build", "main")].concat(piles);
  const gb = CS.listGroups(build, () => "build");
  assert.deepEqual(gb[0].keys, ["build", "fills", "fit", "best", "any"]);
  assert.equal(new Set(flat(gb)).size, build.length);
  assert.equal(flat(gb).length, build.length);
  // no Closers or Combos list: left out, and so is the empty group
  const none = CS.listGroups(piles.filter((p) => p.key !== "closers" && p.key !== "combos"), "fit");
  assert.ok(!none.some((x) => x.head === "Closers and Combo Pieces"));
  assert.ok(!flat(none).includes("closers") && !flat(none).includes("combos"));
  // only Combos: the group stays with one list
  assert.deepEqual(CS.listGroups([P("fit", "main"), P("combos", "main")], "fit")[1], { head: "Closers and Combo Pieces", keys: ["combos"] });
  // no EDHREC page: Best for your deck, Good in any deck and the roles
  assert.deepEqual(CS.listGroups([P("fit", "main"), P("any", "main")].concat(roles), "fit").map((x) => x.head), ["Best for Your Deck", "By Job"]);
  // a list no group names still shows once, by its group; a repeated key counts once
  const odd = CS.listGroups([P("fit", "main"), P("role:new", "role"), P("theme:x", "theme"), P("mystery", "main"), "fit"], "fit");
  assert.deepEqual(
    odd.map((x) => x.head + ": " + x.keys.join(",")),
    ["Best for Your Deck: fit", "By Job: role:new", "By Type: mystery", "Themes: theme:x"],
  );
  assert.deepEqual(CS.listGroups(null, "fit"), []);
});

test("cycle 93: CS.filterCount counts card types and Hide Game Changers, not Game Changers in a build", () => {
  const set = (types, gc) => ({ v: 1, hideGameChangers: gc, maxPrice: null, types });
  assert.equal(CS.filterCount(set([], false), false), 0);
  assert.equal(CS.filterCount(set([], true), false), 1);
  assert.equal(CS.filterCount(set([CS.TYPES[1], CS.TYPES[2]], true), false), 3);
  assert.equal(CS.filterCount(set([CS.TYPES[1]], true), true), 1, "in a build the bracket decides Game Changers");
  assert.equal(CS.filterCount(set([CS.TYPES[1]], false), true), 1);
  assert.equal(CS.filterCount(null, false), 0);
  assert.equal(CS.filterCount({ hideGameChangers: true }, false), 1);
});

test("cycle 93: CS.liveNameSet reads the deck as it stands: cut lines out, picks in", () => {
  const lines = CS.parseExport("1 Sol Ring\n2 Rat Colony\n1 Fire // Ice\n1 Ya viene el coco\nSIDEBOARD:\n1 Side Card").cards;
  lines[3].alt = "Tibalt's Trickery"; // the flavor name's card, as Scryfall names it
  const deck = Object.assign(CS.deckNameSet(lines), { [CS.nameKey("Tibalt's Trickery")]: true });
  const before = JSON.stringify(deck);
  const linesBefore = JSON.stringify(lines);
  let live = CS.liveNameSet(deck, lines, { "Sol Ring": 1, "Rat Colony": 1 }, ["Bitter Triumph"]);
  assert.equal(live[CS.nameKey("Sol Ring")], undefined, "a line with every copy cut drops out");
  assert.equal(live[CS.nameKey("Rat Colony")], true, "a line with copies left stays");
  assert.equal(live[CS.nameKey("Bitter Triumph")], true, "picks are added");
  assert.equal(JSON.stringify(deck), before, "the pasted set isn't changed");
  assert.equal(JSON.stringify(lines), linesBefore);
  assert.equal(CS.liveNameSet(deck, lines, { "Rat Colony": 2 }, [])[CS.nameKey("Rat Colony")], undefined);
  // a split card cut under its full name or its front face drops either way; a pick in full is found by its front
  assert.equal(CS.liveNameSet(deck, lines, { "Fire // Ice": 1 }, [])[CS.nameKey("Fire")], undefined);
  assert.equal(CS.liveNameSet(deck, lines, { Fire: 1 }, [])[CS.nameKey("Fire // Ice")], undefined);
  assert.equal(CS.liveNameSet(deck, lines, {}, ["Wear // Tear"])[CS.nameKey("Wear")], true);
  // a flavor-name printing cut under either spelling: both names leave
  [{ "Ya viene el coco": 1 }, { "Tibalt's Trickery": 1 }].forEach((cut) => {
    const l = CS.liveNameSet(deck, lines, cut, []);
    assert.ok(!l[CS.nameKey("Ya viene el coco")] && !l[CS.nameKey("Tibalt's Trickery")], JSON.stringify(cut));
  });
  // a sideboard line is never part of the count
  assert.equal(CS.liveNameSet(deck, lines, { "Side Card": 1 }, [])[CS.nameKey("Side Card")], true);
  // nothing cut and nothing picked: the same names
  assert.deepEqual(CS.liveNameSet(deck, lines, {}, []), deck);
  assert.deepEqual(CS.liveNameSet(deckNames, parsed.cards, {}, []), deckNames);
  assert.deepEqual(CS.liveNameSet(null, null, null, null), {});
});

test("cycle 93: CS.restoreDecision puts a Maybe or a Skip back after a list's Add is undone", () => {
  const where = (pile, pos) => ({ pile, pos, shown: pos, sort: "rec" });
  let s = CS.newDeckState("Zurgo Stormrender", 1, []);
  s = CS.decide(s, "a", "add", 2, where("fit", 1));
  s = CS.decide(s, "b", "maybe", 3, where("role:removal", 4));
  s = CS.decide(s, "c", "skip", 4, where("fit", 2));
  s = CS.decide(s, "d", "add", 5, where("fit", 3));
  const start = JSON.stringify(s);
  ["b", "c"].forEach((id) => {
    const saved = { choice: s.decisions[id], ctx: s.ctx[id] || null, index: s.history.indexOf(id) };
    // the list's Add (no place given: the card keeps its ctx) moves it to the end of history; Undo drops it
    const moved = CS.decide(s, id, "add", 6);
    assert.equal(moved.history[moved.history.length - 1], id);
    const u = CS.undo(moved, 7);
    assert.equal(u.id, id);
    assert.equal(u.state.ctx[id], undefined, "CS.undo drops the ctx");
    const uBefore = JSON.stringify(u.state);
    const r = CS.restoreDecision(u.state, id, saved, 8);
    assert.equal(JSON.stringify(u.state), uBefore, "the old state is unchanged");
    assert.equal(r.decisions[id], saved.choice);
    assert.deepEqual(r.ctx[id], saved.ctx);
    assert.deepEqual(r.history, s.history, "back in its place in history");
    assert.equal(r.updated, 8);
    // the next Undo takes the card swiped last before the Add, not the restored one
    const u2 = CS.undo(r, 9);
    assert.equal(u2.id, "d");
    assert.equal(u2.state.decisions[id], saved.choice);
    // still a valid save
    const back = CS.migrateDeckState(JSON.parse(JSON.stringify(r)));
    assert.deepEqual(back.history, r.history);
    assert.deepEqual(back.ctx[id], saved.ctx);
    // called with the card still in history (no Undo first): that copy is taken out
    assert.deepEqual(CS.restoreDecision(moved, id, saved, 8).history, s.history);
  });
  assert.equal(JSON.stringify(s), start);
  // the place is clamped; no ctx clears it; an unknown choice changes nothing
  const u = CS.undo(CS.decide(s, "b", "add", 6), 7).state;
  assert.equal(CS.restoreDecision(u, "b", { choice: "maybe", ctx: null, index: 99 }, 8).history.slice(-1)[0], "b");
  const first = CS.restoreDecision(u, "b", { choice: "maybe", ctx: null, index: -3 }, 8);
  assert.equal(first.history[0], "b");
  assert.equal(first.ctx.b, undefined);
  assert.deepEqual(CS.restoreDecision(u, "b", { choice: "nope", ctx: null, index: 1 }, 8), CS.restoreDecision(u, "b", null, 8));
  assert.equal(CS.restoreDecision(u, "b", { choice: "nope" }, 8).decisions.b, undefined);
});

test("cycle 93: over 100 with one pick waiting, the slot's prompt and the first Cut List row name the same card", () => {
  const prof = CS.deckProfile(deckSlims, "Zurgo Stormrender");
  const syn = CS.deckSynergy(prof, deckSlims);
  const cands = CS.cutCandidates(prof, syn, deckSlims, { deckCards: parsed.cards });
  const opts = { slims: deckSlims };
  const withIdeas = Object.assign({ ideas: [{ name: "Idea", id: "idea", reasons: ["weak fit here"] }] }, opts);
  const picks = recSlims.filter((s) => !deckNames[CS.nameKey(s.name)]).slice(0, 12);
  let n = 0;
  picks.forEach((pick) => {
    const prompt = CS.swapSuggestions(pick, cands, prof, parsed.cards, {}, opts);
    if (!prompt.length) return;
    n++;
    [opts, withIdeas].forEach((o) => {
      const row = CS.cutsForPicks([pick], cands, prof, parsed.cards, {}, 1, o)[0];
      assert.equal(row.name, prompt[0].name, pick.name);
      assert.equal(row.forId, pick.id);
    });
  });
  assert.ok(n >= 5, "enough picks had a prompt: " + n);
});


test("Opening estimates use a 99-card library and ten cards by multiplayer turn three", () => {
  const slims = [
    { name: "Captain", colorIdentity: ["U"], typeLine: "Legendary Creature" },
    { name: "Island", typeLine: "Basic Land - Island", copies: 33 },
    { name: "Nonland", typeLine: "Instant", copies: 63 },
  ];
  const before = JSON.stringify(slims);
  const e = CS.openingEstimate(slims, { total: 100, commanders: "Captain", basics: { "Snow-Covered Island": 3 } });
  assert.equal(e.ok, true);
  assert.equal(e.library, 99);
  assert.equal(e.lands, 36);
  // Independent ratios of integer combinations, summed over 2..4 of seven and 3..10 of ten.
  assert.ok(Math.abs(e.opening - 0.7402683424447777) < 1e-12);
  assert.ok(Math.abs(e.turnThree - 0.7804926579185809) < 1e-12);
  assert.equal(e.sources[0].count, 36);
  assert.ok(Math.abs(e.sources[0].byTurnThree - 0.9917964413491656) < 1e-12);
  assert.equal(JSON.stringify(slims), before);
});

test("Opening estimates separate playable modal backs from transform backs and partners", () => {
  const twoFaces = (layout) => CS.slimCard({
    name: layout + " // Back",
    layout, type_line: "Creature // Land",
    card_faces: [{ type_line: "Creature" }, { type_line: "Land", oracle_text: "{T}: Add {G}." }]
  });
  const slims = [
    { name: "First // Back", typeLine: "Legendary Creature", colorIdentity: ["G"] },
    { name: "Second", typeLine: "Legendary Enchantment", colorIdentity: ["W"] },
    { name: "Forest", typeLine: "Basic Land", copies: 35 },
    { name: "Other", typeLine: "Artifact", copies: 61 },
    twoFaces("modal_dfc"), twoFaces("transform")
  ];
  const e = CS.openingEstimate(slims, { commanders: ["First", "Second"] });
  assert.equal(e.library, 98);
  assert.equal(e.modalLands, 1);
  assert.equal(e.lands, 35);
  assert.ok(Math.abs(e.turnThree - 0.7671971389611507) < 1e-12);
  assert.ok(Math.abs(e.turnThreeWithModal - 0.7880900973228266) < 1e-12);
  assert.ok(Math.abs(e.openingWithModal - 0.7436189411845606) < 1e-12);
  assert.deepEqual(e.sources.map((x) => [x.color, x.count]), [["W", 0], ["G", 35]]);
});

test("Opening sources count direct printed colors once, not conditional, filtered or fetch mana", () => {
  const land = (name, oracle) => ({ name, typeLine: "Land", oracle });
  const slims = [
    { name: "Captain", typeLine: "Legendary Creature", colorIdentity: ["U", "G"] },
    { name: "Dual", typeLine: "Land - Forest Island", oracle: "{T}: Add {G} or {U}." },
    land("Tapped", "This land enters tapped.\n{T}: Add {U}."),
    land("Command", "{T}: Add one mana of any color in your commander's color identity."),
    land("Opponent", "{T}: Add one mana of any color that a land an opponent controls could produce."),
    land("Conditional", "{T}: Add {G}. Activate only if you control five or more lands."),
    land("Filter", "{1}, {T}: Add {G}{U}."),
    land("Restricted", "{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a creature spell."),
    land("Fetch", "{T}, Sacrifice this land: Search your library for a basic land card."),
    { name: "Other", typeLine: "Artifact", copies: 91 },
  ];
  const e = CS.openingEstimate(slims, { commanders: "Captain" });
  assert.equal(e.lands, 8);
  assert.equal(e.otherLands, 5);
  assert.deepEqual(e.sources.map((s) => [s.color, s.count]), [["U", 3], ["G", 2]]);
});

test("Opening estimates suppress missing, unresolved and malformed lists, allow Wastes and extremes", () => {
  const cmd = { name: "Captain", typeLine: "Legendary Creature" };
  const wastes = { name: "Wastes", typeLine: "Basic Land", copies: 99 };
  const opts = { commanders: "Captain", total: 100 };
  const e = CS.openingEstimate([cmd, wastes], opts);
  assert.equal(e.opening, 0);
  assert.equal(e.turnThree, 1);
  assert.deepEqual(e.sources, [{ color: "C", count: 99, byTurnThree: 1 }]);
  assert.equal(CS.openingEstimate([cmd, { name: "Other", typeLine: "Sorcery", copies: 99 }], opts).turnThree, 0);
  for (const bad of [[cmd], [cmd, cmd, wastes], [wastes], [cmd, { name: "Unknown", copies: 99 }], [cmd, null]]) {
    assert.equal(CS.openingEstimate(bad, opts).ok, false);
  }
  for (const total of [99, 101]) {
    assert.equal(CS.openingEstimate([cmd, wastes], { ...opts, total }).ok, false);
  }
  assert.equal(CS.openingEstimate([cmd, wastes], { ...opts, basics: { Island: -1 } }).ok, false);
  assert.equal(CS.openingEstimate([cmd, wastes], { ...opts, basics: { Placeholder: 1 } }).ok, false);
});


function evidenceCard(name, typeLine, text, cmc) {
  return {id:name, name, typeLine, text, cmc:cmc || 3};
}

test("Draw sources, rewards, and other players are different jobs", () => {
  for (const text of [
    "Whenever you draw a card, you gain 2 life.",
    "Each opponent draws two cards.",
    "Exile target nonland permanent. Its controller draws a card.",
    "If you would draw a card, you may skip that draw instead."
  ]) {
    const s=evidenceCard("Observer","Enchantment",text);
    const t=CS.cardTraits(s);
    assert.ok(!t.roles.draw && !t.gives.drawing);
    assert.ok(!CS.effectRecord(s).events.includes("event:draw"));
  }
  for (const text of [
    "Whenever you draw a card, draw a card.",
    "At the beginning of each player's draw step, that player draws an additional card.",
    "Each player draws two cards.",
    "If an opponent would draw a card, instead you draw a card."
  ]) assert.ok(CS.cardTraits(evidenceCard("Supplier","Enchantment",text)).roles.draw, text);
});

test("Casting, entering, and nontoken entry are separate events", () => {
  const rock = evidenceCard("Totem","Artifact","{T}: Add {C}.");
  const loot = evidenceCard("Cache","Sorcery","Create two Treasure tokens.");
  const hooks = [
    ["Whenever you cast an artifact spell, draw a card.", "cast:artifact", false],
    ["Whenever a nontoken artifact enters under your control, draw a card.", "card:artifact", false],
    ["Whenever an artifact enters under your control, draw a card.", "enter:artifact", true]
  ];
  for (const [text,key,accepts] of hooks) {
    const cmd = evidenceCard("Chief","Legendary Creature",text);
    const ctx = CS.deckContext([cmd],"Chief");
    const linked=s=>CS.contextEvidence(s,ctx).links.some(x=>x.key===key && x.commander && x.feeds);
    assert.equal(linked(loot),accepts);
    assert.ok(linked(rock));
  }
  const capped=evidenceCard("Thrifty","Creature","Whenever you cast an artifact spell with mana value 2 or less, draw a card.");
  assert.ok(!CS.effectRecord(capped).rewards.includes("cast:artifact"));
  const gift=evidenceCard("Gift","Instant","Its controller creates a Treasure token.");
  assert.ok(!CS.effectRecord(gift).events.includes("enter:artifact"));
});

test("Targets have to pass the printed type and mana restrictions", () => {
  const probe=evidenceCard("Probe","Creature","",7);
  function rule(text){return CS.effectRecord(evidenceCard("Look","Sorcery",text)).library;}
  const search="Look at the top six cards of your library. You may put ";
  const end=" from among them onto the battlefield.";
  const cap=rule(search+"a permanent card with mana value 4 or less"+end);
  assert.equal(CS.libraryTarget(cap,probe),false);
  assert.equal(CS.libraryTarget(cap,{...probe,cmc:4}),true);
  assert.equal(CS.libraryTarget(cap,{...probe,cmc:2,typeLine:"Instant"}),false);
  assert.equal(CS.libraryTarget(rule(search+"a permanent card with mana value X or less"+end),probe),null);
  const type=rule(search+"an Aura or Equipment card"+end);
  assert.equal(CS.libraryTarget(type,probe),false);
  assert.equal(CS.libraryTarget(type,{...probe,typeLine:"Artifact - Equipment"}),true);
  assert.equal(CS.libraryTarget(rule(search+"a land card"+end),probe),false);
  assert.equal(rule("Cascade"),null);
});

test("Context goes both directions, never uses prices or the card itself, and keeps table scores separate", () => {
  const source=evidenceCard("Spring","Artifact","{T}: You gain 1 life.");
  const reward=evidenceCard("Listener","Creature","Whenever you gain life, draw a card.");
  const ctx=CS.deckContext([source],"Spring");
  const evidence=CS.contextEvidence(reward,ctx);
  assert.ok(evidence.links.some(x=>!x.feeds && x.other==="Spring"));
  assert.ok(CS.contextEvidence(source,CS.deckContext([reward],"Listener")).links.some(x=>x.feeds));
  assert.deepEqual(CS.contextEvidence({...reward,price:5000,prices:{usd:"5000"}},ctx),evidence);
  assert.deepEqual(CS.contextOrder([source],"Spring",[reward],true),[0]);
  assert.equal(CS.contextEvidence(source,ctx).bonus,0);
  assert.deepEqual(CS.contextEvidence(reward,CS.deckContext([source,reward],"Spring"),true),evidence);
  assert.equal(CS.contextEvidence(reward,CS.deckContext([reward],"Other"),true).bonus,0);
  assert.equal(CS.contextEvidence(reward,CS.deckContext([],"Other")).bonus,0);
});

test("A cast from exile is not a library hit and a qualified enter trigger abstains", () => {
  assert.ok(CS.effectRecord(evidenceCard("Impulse","Sorcery","Exile the top card of your library. You may play it this turn.")).events.includes("event:exile"));
  const c=evidenceCard("Tracker","Creature","When this creature enters the battlefield, if you cast it, draw a card.");
  assert.ok(!CS.effectRecord(c).events.includes("trigger:entry"));
});

test("A current list preserves the calibrated table-free order and all locked or staple cuts", () => {
  const pool = CS.cutCandidates(zurgoProfile, zurgoSyn, zurgoSlims, {deckNow:zurgoSlims});
  assert.ok(pool.length > 0);
  assert.ok(pool.every(x=>x.order===x.cut));
  const ideas = CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {deckNow:zurgoSlims});
  assert.ok(ideas.every(x=>!x.locked && !x.staple));
  assert.deepEqual(ideas.map(x=>x.id), CS.cutSuggestions(zurgoProfile, zurgoSyn, zurgoSlims, {}).map(x=>x.id));
  assert.ok(pool.filter(x=>x.land||x.locked||x.staple).every(x=>x.order===x.cut));
});

test("Token payoffs in both Oracle word orders respect nontoken and control requirements", () => {
  const s=evidenceCard("Maker","Instant","Create two 1/1 green Elf creature tokens.");
  const read=text=>CS.contextEvidence(s,CS.deckContext([evidenceCard("Reward","Creature",text)],"Reward")).links;
  assert.ok(read("Whenever another creature you control enters, draw a card.").length);
  assert.ok(read("Whenever a creature enters under your control, draw a card.").length);
  assert.equal(read("Whenever another nontoken creature you control enters, draw a card.").length,0);
  assert.equal(read("Whenever a creature an opponent controls enters, draw a card.").length,0);
  assert.equal(read("Whenever another nontoken creature you control dies, draw a card.").length,0);
});

test("V1 model features stay frozen while draw payoffs lose the draw job", () => {
  const s=evidenceCard("Reward","Enchantment","Whenever you draw a card, you gain 1 life.");
  const v1=CS.blendV1Card(s);
  assert.ok(CS.cardTraits(v1).roles.draw);
  assert.ok(!CS.cardTraits(s).roles.draw);
  assert.equal(s._blendSchema, undefined);
  assert.ok(CS.effectRecord(s).rewards.includes("event:draw"));
  assert.ok(!CS.effectRecord(s).events.includes("event:draw"));
  assert.equal(CS.deckProfile([s],s.name).roleCount.draw, undefined);
  assert.equal(CS.deckProfile([v1],s.name).roleCount.draw,1);
});

test("Combo evidence checks named pieces after picks and cuts and keeps setup distinct from victory", () => {
  const pool = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "combos", "_pool.json"), "utf8"));
  const black = ["B"];
  const slims = names => names.map(name => ({ name }));
  const parts = slims(["Gravecrawler", "Phyrexian Altar"]);
  const d = CS.comboEvidence(null, pool, parts, "A", black);
  assert.equal(d.inDeck.length, 1);
  assert.equal(d.inDeck[0].id, "2577-4050");
  assert.match(d.inDeck[0].note, /additional Zombie/i);
  assert.deepEqual(d.inDeck[0].examples, []);
  assert.equal(d.finishes.inDeck.length, 0);
  const more = CS.comboEvidence(null, pool, parts.concat({ name: "Other", frontType: "Creature - Zombie" }), "A", black);
  assert.deepEqual(more.inDeck[0].examples, ["Other"]);
  assert.equal(CS.comboEvidence(null, pool, parts.slice(1), "A", black).inDeck.length, 0);
  const win = slims(["Demonic Consultation", "Thassa's Oracle"]);
  assert.equal(CS.comboEvidence(null, pool, win, "A", black).inDeck.length, 0);
  assert.equal(CS.comboEvidence(null, pool, win, "A", ["U", "B"]).finishes.inDeck.length, 1);
});

test("Combo evidence never assumes a template is satisfied or a resource loop wins", () => {
  const row = { id: "628-2034--5", cards: ["Mikaeus, the Unhallowed", "Ashnod's Altar"], identity: "B",
    needs: ["Persist Creature"], produces: ["Infinite colorless mana"] };
  const file = { v: 1, combos: [row, row] };
  const pieces = row.cards.map(name => ({ name }));
  const extra = [{name: "Printed", frontType: "Creature", oracle: "Persist (When this creature dies...)"},
    {name: "Grants", frontType: "Creature", oracle: "Other creatures have persist."}];
  const d = CS.comboEvidence(file, file, pieces.concat(extra), "A", ["B"]);
  assert.equal(d.inDeck.length, 0);
  assert.equal(d.needsPiece.length, 1);
  assert.deepEqual(d.needsPiece[0].examples, ["Printed"]);
  assert.equal(d.finishes.inDeck.length, 0);
  assert.equal(row.examples, undefined);
  const one = CS.comboEvidence(file, file, pieces.slice(1), "A", ["B"]);
  assert.equal(one.oneAway.length, 1);
  assert.equal(one.finishes.oneAway.length, 0);
});

test("Combo evidence checks commander-only cards, rejects single-opponent wins and preserves the bracket API", () => {
  const row = { id: "a", cards: ["Captain", "Spell"], commanderOnly: ["Captain"], produces: ["Each opponent loses the game"] };
  const file = { v: 1, combos: [row] };
  const slims = row.cards.map(name => ({ name }));
  const read = cmd => CS.comboEvidence(file, null, slims, cmd, ["B"]);
  assert.equal(read("Other").inDeck.length, 0);
  assert.equal(read(["Other", "Captain"]).finishes.inDeck.length, 1);
  row.produces = ["Target opponent loses the game"];
  assert.equal(read("Captain").finishes.inDeck.length, 0);
  row.produces = ["Infinite damage"];
  row.note = "You control another creature.";
  assert.equal(read("Captain").finishes.inDeck.length, 0);
  assert.equal(read("Captain").inDeck.length, 1);
  assert.equal(CS.isTwoCardCombo(row), false);
});

test("Page targets keep draw payoffs out of the meter while preserving trained inputs", () => {
  const page = {}, info = {};
  for (let i = 0; i < 45; i++) {
    const c = { id: String(i), name: "Observer " + i, typeLine: "Enchantment",
      text: "Whenever you draw a card, you gain 1 life.", cmc: 3 };
    page[c.id] = {onEdhrec: true, inclusion: 0.5};
    info[c.id] = c;
  }
  const current = CS.edhrecRoleTargets(page, info, {lands: 37});
  const frozen = CS.edhrecRoleTargets(page, info, {lands: 37, blendV1: true});
  // the payoffs add no draw: the same page with blank cards gives the same count
  const blank = {};
  for (const id of Object.keys(info)) blank[id] = Object.assign({}, info[id], {text: "Flying"});
  assert.equal(current.draw, CS.edhrecRoleTargets(page, blank, {lands: 37}).draw);
  assert.ok(frozen.draw > current.draw);
  assert.equal(CS.edhrecRoleTargets(page, info).draw, current.draw);
});

test("Cut context distinguishes keeping lands in hand from drawing extra cards and gifting cards", () => {
  const read = (text, commander, extra) => {
    const list = [commander, text].concat(extra || []).map((s,i) => ({
      id: String(i), name: "Reference " + i, typeLine: i ? "Enchantment" : "Legendary Creature - Wizard",
      text: s, oracle: s, cmc: 3, colorIdentity: ["G"]
    }));
    const p = CS.deckProfile(list, list[0].name);
    const x = CS.cutCandidates(p, CS.deckSynergy(p, list), list, {}).find(v => v.id === "1");
    return x;
  };
  const select = "If you would draw a card, you may instead choose land or nonland and reveal cards from the top of your library until you reveal a card of the chosen kind. Put that card into your hand and put all other cards revealed this way on the bottom of your library in any order.";
  const want = "Discard a land card: You gain 1 life.";
  assert.equal(read(select, want).job, "land selection");
  assert.equal(read(select, want).roles.includes("draw"), false);
  assert.notEqual(read(select, "Flying").job, "land selection");
  const gift = "At the beginning of your upkeep, each opponent draws a card.";
  const tax = "Whenever an opponent draws a card, that player loses 1 life.";
  const flagged = x => x.reasons.some(r => r.includes("free cards"));
  assert.ok(flagged(read(gift, "Flying")));
  assert.ok(!flagged(read(gift, tax)));
  assert.ok(!flagged(read(gift, "Flying", [tax])));
  assert.ok(!flagged(read(gift.replace("each opponent", "each player"), "Flying")));
  assert.ok(!flagged(read(gift.replace("each opponent draws", "each opponent may draw"), "Flying")));
});

test("Typed events keep opponents' resources separate and allow plural sacrifices", () => {
  const read = text => CS.effectRecord({name:"Sample", typeLine:"Artifact", text});
  assert.ok(!read("Your opponents each create a Food token.").events.includes("event:token"));
  assert.ok(!read("Each other player creates a Treasure token.").events.includes("event:token"));
  assert.ok(read("Each player creates a Food token.").events.includes("event:token"));
  assert.ok(read("Each player draws a card.").events.includes("event:draw"));
  assert.ok(!read("Each other player draws a card.").events.includes("event:draw"));
  assert.ok(!read("Whenever a player draws a card, you gain 1 life.").events.includes("event:draw"));
  const multi = read("{T}, Sacrifice two creatures: Draw a card.");
  assert.ok(multi.events.includes("event:sacrifice"));
  assert.ok(!multi.rewards.includes("token:creature"));
  assert.ok(!read("Each opponent sacrifices two creatures.").events.includes("event:sacrifice"));
});

test("Page role versions are isolated by page read and preserve the independently computed snapshot", () => {
  const info = {}, page = {};
  for (let i=0; i<50; i++) {
    info[i]={name:"Observer "+i, id:String(i), text:"Whenever you draw a card, you gain 1 life.",typeLine:"Enchantment",cmc:2};
    page[i]={inclusion:0.5,onEdhrec:true};
  }
  const a = CS.edhrecRoleTargets(page,info,{lands:34});
  const v = CS.edhrecRoleTargets(page,info,{lands:34,blendV1:true});
  assert.deepEqual(CS.trainedTargets(a),v);
  assert.notDeepEqual(a,v);
  for (const s of Object.values(info)) s.text="Flying";
  const b=CS.edhrecRoleTargets(page,info,{lands:41});
  assert.deepEqual(CS.trainedTargets(b),CS.edhrecRoleTargets(page,info,{lands:41,blendV1:true}));
  assert.deepEqual(CS.trainedTargets(a),v);
  assert.equal(CS.trainedTargets({...a}),undefined);
});
test("Scoring a card once does not share commander hooks or mutate the candidate", () => {
  const a={id:"c",name:"Captain",typeLine:"Legendary Creature - Wizard",text:"Whenever you cast a noncreature spell with mana value 3 or greater, draw a card.",cmc:2};
  const s=Object.freeze({id:"s",name:"Sample",typeLine:"Instant",cmc:4,text:"Draw two cards."});
  for (const t of [a,{...a,text:"Flying"},a]) {
    const p=CS.deckProfile([t],a.name);
    assert.deepEqual(CS.rankFit(s,p),CS.blendFit(CS.fitScore(s,p),CS.strength(s)));
  }
});

test("Import resolves smart punctuation, preserving the original export, ID and saved keeps", () => {
  const name = "Kodama\u2019s Reach", plain = "Kodama's Reach";
  const cards = [{ name, qty: 1 }, { name: "Missing", qty: 2 }, { name: "Side", side: true }];
  assert.equal(CS.deckId("F", cards.slice(0,1)), "f-559dd739");
  assert.equal(CS.deckIdentifiers(cards)[0].name, plain);
  assert.equal(CS.retryIdentifiers([{ name, set: "chk", number: "1" }], [])[0].name, plain);
  const m = CS.matchCollection(cards, [{ name: plain, id: "p" }]);
  assert.deepEqual(CS.importCounts(m), { resolved: 1, unresolved: 2 });
  assert.equal(m[0].line.name, name);
  const kept = CS.cleanKeep({ v: 1, kept: { [name.toLowerCase()]: { name, at: 3 }, [plain.toLowerCase()]: { name: plain, at: 1 } } });
  assert.equal(kept.kept[CS.nameKey(plain)].at, 3);
  const st = CS.newDeckState("F", 1, [name.toLowerCase()]);
  st.removed = [name.toLowerCase()];
  const migrated = CS.migrateDeckState(st);
  assert.deepEqual(migrated.removed, [CS.nameKey(plain)]);
  assert.deepEqual(migrated.cards, [CS.nameKey(plain)]);
});
test("Art cards cannot displace game cards, exact printings survive and Oracle copies combine", () => {
  const name = "Forest", line = { name, qty: 3 };
  const card = { name, set: "a", collector_number: "1", oracle_id: "forest", id: "a" };
  const other = { ...card, set: "b", id: "b" };
  const art = { ...card, layout: "art_series", id: "art", oracle_id: "art" };
  for (const rows of [[card,art],[art,card]]) {
    assert.equal(CS.matchCollection([line], rows)[0].card.id, "a");
  }
  const m = CS.matchCollection([{ ...line, set:"b", number:"1" }, { ...line, set:"a", number:"1" }], [art,card,other]);
  assert.deepEqual(m.map(x=>x.card.id), ["b","a"]);
  assert.deepEqual(CS.deckSlimsFrom(m).map(c=>[c.oracleId,c.id,c.copies]), [["forest","b",6]]);
  assert.equal(CS.matchCollection([line], [card,{ ...other, oracle_id:"ambiguous" }])[0].card, null);
});
test("A name the card service answered with another card is asked again, and only that name", () => {
  const two = { name: "Aged Scholar // Small Spark", oracle_id: "two", id: "two" };
  const one = { name: "Small Spark", oracle_id: "one", id: "one" };
  const cards = CS.parseExport("1 Aged Scholar\n1 Small Spark\n1 Mispelled").cards;
  const asked = CS.deckIdentifiers(cards), missing = [{ name: "Mispelled" }];
  // Scryfall can answer both names with the two-part card.
  assert.deepEqual(CS.unansweredNames(asked, [two, two], missing), [{ name: "Small Spark" }]);
  assert.deepEqual(CS.unansweredNames(asked, [two, one], missing), []);
  assert.deepEqual(CS.matchCollection(cards, [two, two, one]).map(m => m.card && m.card.id), ["two", "one", null]);
  // Printings and ids are exact, a name counts once, and spelling differences the app already reads still match.
  assert.deepEqual(CS.unansweredNames([{ set: "abc", collector_number: "1" }, { id: "x" }], [], []), []);
  assert.deepEqual(CS.unansweredNames([{ name: "Small Spark" }, { name: "small  spark" }], [two], []), [{ name: "Small Spark" }]);
  assert.deepEqual(CS.unansweredNames([{ name: "Lim-Dul" }, { name: "Aged Scholar / Small Spark" }],
    [{ name: "Lim-D\u00fbl" }, two], []), []);
  // An art card is not the card, and an empty answer is safe.
  assert.deepEqual(CS.unansweredNames([{ name: "Small Spark" }],
    [{ name: "Small Spark // Small Spark", layout: "art_series" }], []), [{ name: "Small Spark" }]);
  assert.deepEqual(CS.unansweredNames(null, null, null), []);
});
test("When a line's name and its printing are different cards, the name wins and the line says so", () => {
  const ring = { name: "Plain Ring", oracle_id: "ring", id: "ring", set: "abc", collector_number: "263" };
  const bolt = { name: "Quick Spark", oracle_id: "bolt", id: "bolt", set: "def", collector_number: "1" };
  const cards = CS.parseExport("1 Quick Spark (ABC) 263\n1 Plain Ring (ABC) 263").cards;
  assert.deepEqual(CS.retryIdentifiers(cards, [ring]), [{ name: "Quick Spark" }]);
  const m = CS.matchCollection(cards, [ring, bolt]);
  assert.deepEqual(m.map(x => [x.card.id, x.other ? x.other.id : null]), [["bolt", "ring"], ["ring", null]]);
  // With no other card to point to (the name is unknown or the second lookup failed), the printing stands, and the line says so.
  assert.deepEqual(CS.matchCollection(cards, [ring]).map(x => [x.card.id, !!x.other, !!x.unnamed]), [["ring", false, true], ["ring", false, false]]);
  // A reversible printing has its identity on its halves only.
  const both = { name: "Bird // Bird", set: "abc", collector_number: "9", id: "both", card_faces: [{ name: "Bird", oracle_id: "bird" }, { name: "Bird", oracle_id: "bird" }] };
  const [wrong, right] = CS.matchCollection(CS.parseExport("1 Quick Spark (ABC) 9\n1 Bird (ABC) 9").cards, [both, bolt]);
  assert.deepEqual([wrong.card.id, wrong.other.id, right.card.id, right.other], ["bolt", "both", "both", undefined]);
  // Two cards that answer to the written name are never guessed between.
  assert.equal(CS.matchCollection(cards, [ring, bolt, { ...bolt, id: "b2", oracle_id: "b2", collector_number: "2" }])[0].card.id, "ring");
});
test("A printing's own names never count as a different card", () => {
  const at = { set: "abc", collector_number: "7" };
  const renamed = { ...at, name: "Plain Ring", flavor_name: "Ring of the Movie", printed_name: "Anillo", oracle_id: "r" };
  const two = { ...at, name: "Old House // Older House", oracle_id: "h", card_faces: [
    { name: "Old House", flavor_name: "Casa" }, { name: "Older House", printed_name: "Casa Vieja" }] };
  for (const [sc, names] of [[renamed, ["Plain Ring", "Ring of the Movie", "ring of the movie", "Anillo"]],
    [two, ["Old House", "Old House / Older House", "Old House // Older House", "Casa", "Casa Vieja"]]])
    for (const name of names) {
      const line = { name, set: "abc", number: "7", qty: 1 };
      assert.deepEqual(CS.retryIdentifiers([line], [sc]), [], name);
      // Even beside another card that really has that name, the exact printing is right.
      assert.equal(CS.matchCollection([line], [sc, { name, oracle_id: "x", id: "x" }])[0].other, undefined, name);
    }
  // A second half's name can belong to another card, so it is looked up. With no such card the printing stands.
  const half = { name: "Older House", set: "abc", number: "7", qty: 1 }, own = { name: "Older House", oracle_id: "x", id: "x" };
  assert.deepEqual(CS.retryIdentifiers([half], [two]), [{ name: "Older House" }]);
  assert.deepEqual(CS.matchCollection([half], [two, two])[0], { line: half, card: two });
  assert.deepEqual(CS.matchCollection([half], [two, own])[0], { line: half, card: own, other: two });
  // A token or a pack insert with that name is not the card the list means.
  for (const type_line of ["Token Artifact \u2014 House", "Card // Card", "Card"])
    assert.deepEqual(CS.matchCollection([half], [two, { ...own, type_line }])[0], { line: half, card: two });
  // If the second lookup failed, nobody checked whether another card owns that name.
  assert.deepEqual(CS.matchCollection([half], [two], true)[0], { line: half, card: two, unnamed: true });
  // The same card found again by name keeps the printing the player chose.
  const line = { name: "Unlisted Name", set: "abc", number: "7", qty: 1 };
  assert.equal(CS.matchCollection([line], [renamed, { name: "Unlisted Name", oracle_id: "r", id: "again" }])[0].card, renamed);
});
test("Copying the deck leaves the wrong set and number off the reported lines only", () => {
  const text = "Deck\n2 Quick Spark (ABC) 263 *F*\n1 Plain Ring (ABC) 263\n1 Quick (Odd) Name (P1) 4p\n\nSideboard\n1 Quick Spark (ABC) 263";
  const copy = (lines, cuts) => CS.updatedDeckText(text, cuts || {}, [], null, lines).split("\n");
  assert.equal(copy([]).join("\n"), text);
  assert.deepEqual(copy([2, 4, 7]), ["Deck", "2 Quick Spark *F*", "1 Plain Ring (ABC) 263", "1 Quick (Odd) Name", "", "Sideboard", "1 Quick Spark"]);
  assert.equal(copy([2], { "Quick Spark": 1 })[1], "1 Quick Spark *F*");
});
test("Updating draft quantities absorbs generated copies once and rejects ambiguous increments", () => {
  const start = "1 Forest\n1 Island";
  const b = Object.freeze({Forest:2, Island:3});
  const update = text => CS.remainingBasics(start, CS.parseExport(text).cards, b);
  assert.deepEqual(update(start+"\n2 Forest\n3 Island"), {});
  assert.deepEqual(update("3 Forest\n1 Island"), {Island:3});
  assert.deepEqual(update("1 Forest (M21) 272\n1 Island"), b);
  assert.equal(update("2 Forest\n4 Island"),null);
});

test("Full fill respects existing land copies and lands-only respects existing spells", () => {
  const cmd = { id:"capt", name:"Captain", typeLine:"Legendary Creature - Wizard", frontType:"Legendary Creature", cmc:3, text:"" };
  const forest = { id:"f", name:"Forest", frontType:"Basic Land - Forest", typeLine:"Basic Land - Forest", copies:45, text:"" };
  const spell = { id:"s", name:"Spell", typeLine:"Sorcery", frontType:"Sorcery", cmc:2, text:"Draw a card." };
  const pool = Array.from({length:84}, (_,i)=>({ id:"s"+i, slim:{...spell, name:"Card "+i, id:"s"+i} }));
  const basics=Object.freeze({Forest:41, Island:4});
  const held=CS.fillBuild({deck:[cmd], commander:cmd.name, colors:["G","U"], basics, page:{land:35}, pool});
  assert.deepEqual(held.basics, basics);
  assert.equal(held.adds.length,54);
  for (const [lands,spells,only] of [[45,4,null],[15,83,"lands"],[45,54,null]]) {
    const deck = [cmd, { ...forest,copies:lands }, { ...spell,copies:spells }];
    const r = CS.fillBuild({deck, commander:cmd.name, colors:["G"], page:{land:35}, pool, only});
    assert.equal(1+lands+spells+r.adds.length+Object.values(r.basics).reduce((a,b)=>a+b,0),100);
  }
});
