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
  return { best: r.best && r.best.name, names: r.choices.map((c) => c.name), others: r.others.map((c) => c.name) };
}

test("a legend that can't cover the list's colors is kept apart from the ones that can", () => {
  const r = choices([legend("Aaa Mono", "G"), card("Bolt", "R"), card("Bear", "G"), legend("Zed Pair", "RG")]);
  assert.deepEqual(r, { best: "Zed Pair", names: ["Zed Pair"], others: ["Aaa Mono"] });
});

test("every legend that fits equally well stays, in list order", () => {
  const r = choices([legend("First", "RG"), legend("Second", "RG"), legend("Third", "R"), card("Bear", "G"), card("Bolt", "R")]);
  assert.deepEqual(r, { best: "First", names: ["First", "Second"], others: ["Third"] });
});

test("a legend is a card in the list too, so its own colors count against the others", () => {
  const r = choices([legend("First", "RG"), legend("Wider", "RGW"), card("Bear", "G")]);
  assert.deepEqual(r.names, ["Wider"]);
  assert.deepEqual(choices([legend("First", "RG"), legend("Wider", "RGW"), card("Bear", "G")], "First").names, ["First", "Wider"]);
});

test("a stray legend with wider colors never makes the real commander unreachable", () => {
  const r = choices([legend("Far", "U"), legend("Real", "RG"), legend("Stray", "RGWB"), card("Bolt", "R"), card("Bear", "G")]);
  assert.deepEqual(r, { best: "Stray", names: ["Stray"], others: ["Real", "Far"] });
});

test("partners are judged as a pair, and cards that can't pair are not", () => {
  const r = choices([legend("West", "WU", "Partner"), legend("East", "BR", "Partner"), legend("Alone", "WU"), card("Bolt", "R"), card("Swan", "W")]);
  assert.deepEqual(r.names, ["West", "East"]);
});

test("a named or listed commander is always kept, even when the list needs repairs", () => {
  const r = choices([legend("Chosen", "G"), legend("Fits", "RG"), card("Bolt", "R")], "Chosen");
  assert.deepEqual(r, { best: "Fits", names: ["Chosen", "Fits"], others: [] });
});

test("one misplaced card doesn't hide the commander that fits the rest", () => {
  const r = choices([legend("Off", "U"), legend("Real", "RG"), card("Bolt", "R", { qty: 1 }), card("Bear", "G"), card("Stray", "B")]);
  assert.deepEqual(r, { best: "Real", names: ["Real"], others: ["Off"] });
});

test("copies count, so basic lands help decide", () => {
  const r = choices([legend("Blue", "U"), legend("Green", "G"), card("Forest", "G", { type_line: "Basic Land", qty: 30 }), card("Opt", "U")]);
  assert.equal(r.best, "Green");
});

test("banned legends are not offered, and unknown colors are not treated as a conflict", () => {
  const banned = choices([legend("Gone", "RG", "", { legalities: { commander: "banned" } }), legend("Here", "RG"), card("Bolt", "R")]);
  assert.deepEqual(banned.names, ["Here"]);
  assert.deepEqual(banned.others, []);
  const unknown = card("Mystery", "");
  delete unknown.color_identity;
  assert.deepEqual(choices([legend("Mono", "G"), unknown]).names, ["Mono"]);
  const only = choices([legend("Gone", "RG", "", { legalities: { commander: "banned" } }), card("Bolt", "R")]);
  assert.deepEqual(only, { best: "Gone", names: ["Gone"], others: [] });
});

test("an empty list has no choice", () => {
  assert.deepEqual(CS.commanderChoices([], []), { best: null, choices: [], others: [] });
});

test("a Commander heading that names no usable card never falls back to another legend", () => {
  const cards = [legend("Real One", "G"), legend("Other One", "G"), card("Bear", "G"), card("Elk", "G")];
  const headed = (text) => {
    const parsed = CS.parseExport(text), matched = CS.matchCollection(parsed.cards, cards);
    const r = CS.headedCommander(parsed, matched, CS.commanderCandidates(matched));
    return r && [r.leader && r.leader.name, r.line, r.found];
  };
  assert.deepEqual(headed("Commander\n1 Real One\nDeck\n1 Other One\n1 Bear"), ["Real One", "Real One", true]);
  assert.deepEqual(headed("Commander\n1 Rael One\nDeck\n1 Other One\n1 Bear"), [null, "Rael One", false], "misspelled");
  assert.deepEqual(headed("Commander\n1 Bear\nDeck\n1 Other One\n1 Elk"), [null, "Bear", true], "a card that can't lead");
  assert.deepEqual(headed("Commander:\nRael One\nDeck\n1 Other One\n1 Bear"), [null, "Rael One", false], "no quantity");
  assert.deepEqual(headed("Commander\n1 Rael One\n\n1 Other One\n1 Bear\n1 Elk"), [null, "Rael One", false], "no later heading");
  assert.deepEqual(headed("Commander\n1 Real One\n\n1 Other One\n1 Bear\n1 Elk"), ["Real One", "Real One", true], "no later heading");
  assert.deepEqual(headed("Commanders\n1 Rael One\n1 Other One\nDeck\n1 Bear"), ["Other One", "Rael One", false], "one of two partners");
  assert.equal(headed("1 Rael One\n1 Other One\n1 Bear"), null, "no heading");
});

test("only an alphabetical list makes the first line a named commander", () => {
  const candidates = [legend("Zed", "G"), legend("Mid", "RG"), legend("Yan", "G")].map(CS.slimCard);
  const rest = ["Arbor", "Bolt", "Cultivate", "Dive", "Elk", "Forest", "Growth", "Mid"];
  const first = (names) => {
    const found = CS.commanderListedFirst(names.map((name) => ({ name, qty: 1 })), candidates);
    return found && found.name;
  };
  assert.equal(first(["Zed", ...rest]), "Zed");
  assert.equal(first(["Yan", "Zed", ...rest]), "Yan", "two partners ahead of the list");
  assert.equal(first([...rest, "Zed"]), null, "fully alphabetical");
  assert.equal(first(["Zed", "Growth", "Arbor", "Mid", "Bolt", "Forest", "Dive", "Elk", "Cultivate"]), null, "shuffled");
  assert.equal(first(["Zed", ...rest.slice(0, 7), "Aaa"]), null, "one line out of order");
  assert.equal(first(["Zed", ...rest, "Aaa", "Lotus", "Card"]), "Zed", "cards added after the list");
  assert.equal(first(["Zed", ...rest, "D", "C", "B", "A", "I", "H", "G", "F"]), null, "mostly out of order");
  assert.equal(first(["Zed", "Arbor", "Bolt"]), null, "too short to tell");
  assert.equal(first(["Yarrow", ...rest]), null, "not a legend");
  assert.equal(first([]), null);
});
