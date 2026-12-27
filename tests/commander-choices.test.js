// node --test tests/commander-choices.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../core.js");

let next = 0;
function card(name, colors, extra) {
  return Object.assign({ id: "c" + ++next, oracle_id: "o" + next, name, type_line: "Creature", oracle_text: "", color_identity: colors.split("").filter(Boolean),
    legalities: { commander: "legal" }, cmc: 2, mana_cost: "{2}" }, extra);
}
const legend = (name, colors, text, extra) => card(name, colors, Object.assign({ type_line: "Legendary Creature", oracle_text: text || "" }, extra));
const rows = (cards) => cards.map((c) => ({ card: c, line: { name: c.name, qty: c.qty || 1 } }));
function choices(cards, keep) {
  const m = rows(cards);
  const candidates = CS.commanderCandidates(m);
  const r = CS.commanderChoices(candidates, CS.deckSlimsFrom(m), keep && candidates.find((c) => c.name === keep));
  return { best: r.best && r.best.name, names: r.choices.map((c) => c.name) };
}

test("a legend that can't cover the list's colors is neither the default nor offered", () => {
  const r = choices([legend("Aaa Mono", "G"), card("Bolt", "R"), card("Bear", "G"), legend("Zed Pair", "RG")]);
  assert.deepEqual(r, { best: "Zed Pair", names: ["Zed Pair"] });
});

test("every legend that fits equally well stays, in list order", () => {
  const r = choices([legend("First", "RG"), legend("Second", "RG"), legend("Third", "R"), card("Bear", "G"), card("Bolt", "R")]);
  assert.deepEqual(r, { best: "First", names: ["First", "Second"] });
});

test("a legend is a card in the list too, so its own colors count against the others", () => {
  const r = choices([legend("First", "RG"), legend("Wider", "RGW"), card("Bear", "G")]);
  assert.deepEqual(r.names, ["Wider"]);
  assert.deepEqual(choices([legend("First", "RG"), legend("Wider", "RGW"), card("Bear", "G")], "First").names, ["First", "Wider"]);
});

test("partners are judged as a pair, and cards that can't pair are not", () => {
  const r = choices([legend("West", "WU", "Partner"), legend("East", "BR", "Partner"), legend("Alone", "WU"), card("Bolt", "R"), card("Swan", "W")]);
  assert.deepEqual(r.names, ["West", "East"]);
});

test("a named or listed commander is always kept, even when the list needs repairs", () => {
  const r = choices([legend("Chosen", "G"), legend("Fits", "RG"), card("Bolt", "R")], "Chosen");
  assert.deepEqual(r, { best: "Fits", names: ["Chosen", "Fits"] });
});

test("one misplaced card doesn't hide the commander that fits the rest", () => {
  const r = choices([legend("Off", "U"), legend("Real", "RG"), card("Bolt", "R", { qty: 1 }), card("Bear", "G"), card("Stray", "B")]);
  assert.deepEqual(r, { best: "Real", names: ["Real"] });
});

test("copies count, so basic lands help decide", () => {
  const r = choices([legend("Blue", "U"), legend("Green", "G"), card("Forest", "G", { type_line: "Basic Land", qty: 30 }), card("Opt", "U")]);
  assert.equal(r.best, "Green");
});

test("banned legends are not offered, and unknown colors are not treated as a conflict", () => {
  const banned = choices([legend("Gone", "RG", "", { legalities: { commander: "banned" } }), legend("Here", "RG"), card("Bolt", "R")]);
  assert.deepEqual(banned.names, ["Here"]);
  const unknown = card("Mystery", "");
  delete unknown.color_identity;
  assert.deepEqual(choices([legend("Mono", "G"), unknown]).names, ["Mono"]);
  const only = choices([legend("Gone", "RG", "", { legalities: { commander: "banned" } }), card("Bolt", "R")]);
  assert.deepEqual(only, { best: "Gone", names: ["Gone"] });
});

test("an empty list has no choice", () => {
  assert.deepEqual(CS.commanderChoices([], []), { best: null, choices: [] });
});

test("a commander on the first line of an alphabetical export counts as named", () => {
  const candidates = [legend("Zed", "G"), legend("Mid", "RG")].map(CS.slimCard);
  const lines = (names) => names.map((name) => ({ name, qty: 1 }));
  assert.equal(CS.commanderListedFirst(lines(["Zed", "Arbor", "Bolt", "Mid"]), candidates).name, "Zed");
  assert.equal(CS.commanderListedFirst(lines(["Arbor", "Bolt", "Mid", "Zed"]), candidates), null);
  assert.equal(CS.commanderListedFirst(lines(["Mid", "Zed"]), candidates), null);
  assert.equal(CS.commanderListedFirst([], candidates), null);
});
