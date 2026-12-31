// node --test tests/tune-more-goals.test.js
// The Tutors and Recursion Tune goals read existing shared facts only:
// the counted tutor role (CS.liveRoles) and the axis reader's recursion row
// (CS.interactionRows, the same fact as the Recursion chip). Cases come from
// the public fixtures replayed in the pilot.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../core.js");
CS.setCardTags(require("../data/card_tags.json"));
CS.setCardAxes(require("../data/axes.json"));
const fx = f => require("./fixtures/" + f);
const all = [].concat(fx("scryfall_recs.json").data, fx("scryfall_search_all_p1.json").data,
  fx("scryfall_search_all_p2.json").data, fx("scryfall_search_removal.json").data, fx("scryfall_deck.json").data);
const card = name => {
  const c = all.find(x => x.name === name);
  assert.ok(c, name);
  return CS.slimCard(c);
};
const tutor = s => !!CS.liveRoles(null, null, [s]).tutors;
const recursion = s => CS.interactionRows(CS.cardAxes(s.name), null).recursion;
const chip = (s, key) => CS.cardFunctions(s, null, null).some(f => f.key === key);

test("Tutors goal matches library searches and the same card shows the tutor chip", () => {
  for (const name of ["Diabolic Intent", "Diabolic Tutor", "Demonic Tutor", "Buried Alive", "Expedition Map", "Wishclaw Talisman"]) {
    assert.equal(tutor(card(name)), true, name);
    assert.equal(chip(card(name), "tutors"), true, name + " chip");
  }
  // Near misses: sacrifice-for-cards, plain draw, recursion without a search.
  for (const name of ["Village Rites", "Trouble in Pairs", "Victimize", "Reanimate", "Bojuka Bog"]) {
    assert.equal(tutor(card(name)), false, name);
    assert.equal(chip(card(name), "tutors"), false, name);
  }
});

test("Recursion goal matches graveyard returns and the same card shows the recursion chip", () => {
  for (const name of ["Victimize", "Reanimate", "Animate Dead", "Sun Titan", "Goblin Welder", "Portal to Phyrexia", "Sheoldred, Whispering One", "Ninja Teen"]) {
    assert.equal(recursion(card(name)), true, name);
    assert.equal(chip(card(name), "recursion"), true, name + " chip");
  }
  // A library search that fills the graveyard and a graveyard exile each
  // mention that zone without returning or replaying a card.
  for (const name of ["Diabolic Tutor", "Trouble in Pairs", "Buried Alive", "Bojuka Bog", "Parting Gust", "Skyclave Apparition", "Village Rites"]) {
    assert.equal(recursion(card(name)), false, name);
    assert.equal(chip(card(name), "recursion"), false, name);
  }
});

test("Recursion abstains without axis data instead of guessing from text", () => {
  CS.setCardAxes(null);
  try {
    assert.equal(CS.hasCardAxes(), false);
    assert.equal(recursion(card("Reanimate")), false);
  } finally {
    CS.setCardAxes(require("../data/axes.json"));
  }
});

test("Recursion abstains for a missing card even when the axes file loads", () => {
  const data = require("../data/axes.json");
  const cards = { ...data.cards };
  delete cards[CS.nameKey("Reanimate")];
  CS.setCardAxes({ ...data, cards });
  try {
    assert.equal(CS.hasCardAxes(), true);
    assert.equal(recursion(card("Reanimate")), false);
    assert.equal(chip(card("Reanimate"), "recursion"), false);
    assert.equal(recursion(card("Victimize")), true);
  } finally {
    CS.setCardAxes(data);
  }
});

test("new goals abstain when the actual whole-deck bracket projection is unavailable", () => {
  const fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
  const source = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const gate = source.match(/function tuneGoalBracketAllows\(impact\) \{[\s\S]*?\n        \}/)[0];
  const ctx = {isTutorOrRecursionGoal: () => true, S: {build: null}};
  vm.createContext(ctx); vm.runInContext(gate, ctx);
  assert.equal(ctx.tuneGoalBracketAllows(null), false);
  assert.equal(ctx.tuneGoalBracketAllows({diff:{bracket:1},after:{bracket:{n:3}}}), false);
  assert.equal(ctx.tuneGoalBracketAllows({diff:{bracket:0},after:{bracket:{n:2}}}), true);
  ctx.S.build = {rec:{bracket:2}};
  assert.equal(ctx.tuneGoalBracketAllows({diff:{bracket:0},after:{bracket:{n:3}}}), false);
  ctx.isTutorOrRecursionGoal = () => false;
  assert.equal(ctx.tuneGoalBracketAllows(null), true);
});