// node --test tests/commander-copy.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../core.js");
const list = (...lines) => lines.join("\n");

test("a copied list starts with its commander and keeps every line as written", () => {
  const text = list("1 Arbor (ABC) 12 *F*", "1 Real Leader (XYZ) 7", "10 Forest", "", "SIDEBOARD:", "1 Side Card");
  const copy = CS.commanderFirst(text, ["Real Leader"]);
  assert.equal(copy, list("1 Real Leader (XYZ) 7", "1 Arbor (ABC) 12 *F*", "10 Forest", "", "SIDEBOARD:", "1 Side Card"));
  assert.ok(CS.sameList(text, copy));
  assert.equal(CS.commanderFirst(copy, ["Real Leader"]), copy);
});

test("a line copied by name only still leads, and only that line loses its set and number", () => {
  const text = list("1 Arbor (ABC) 12", "1 Real Leader (XYZ) 7", "1 Forest (ABC) 3");
  const copy = CS.commanderFirst(CS.updatedDeckText(text, [], ["New Card"], null, [2]), ["Real Leader"]);
  assert.equal(copy.trim(), list("1 Real Leader", "1 Arbor (ABC) 12", "1 Forest (ABC) 3", "1 New Card"));
});

test("both partners lead, in the chosen order", () => {
  assert.equal(CS.commanderFirst(list("1 Arbor", "1 East", "1 Forest", "1 West"), ["West", "East"]), list("1 West", "1 East", "1 Arbor", "1 Forest"));
});

test("a Commander heading keeps its place and gets the chosen commander", () => {
  assert.equal(CS.commanderFirst(list("Commander", "1 Old", "", "Deck", "1 Arbor", "1 New", "1 Forest"), ["New"]),
    list("Commander", "1 New", "", "Deck", "1 Arbor", "1 Forest", "1 Old"));
  const last = CS.commanderFirst(list("Deck", "1 Arbor", "1 Forest", "Commander", "1 West", "1 East"), ["West"]);
  assert.equal(last, list("Deck", "1 Arbor", "1 Forest", "1 East", "Commander", "1 West"));
  const same = list("Commander", "1 Old", "Deck", "1 Arbor");
  assert.equal(CS.commanderFirst(same, ["Old"]), same);
});

test("a heading with no later heading still leads with the commander", () => {
  assert.equal(CS.commanderFirst(list("Commander", "1 Arbor", "1 Real", "1 Forest", "1 Growth"), ["Real"]), list("Commander", "1 Real", "1 Arbor", "1 Forest", "1 Growth"));
});

test("a commander missing from the text changes nothing", () => {
  const text = list("1 Arbor", "1 Forest", "Sideboard", "1 Real");
  assert.equal(CS.commanderFirst(text, ["Real"]), text);
  assert.equal(CS.commanderFirst(text, []), text);
});

test("lists match by their lines and sections, never by order", () => {
  assert.ok(CS.sameList("1 A\r\n2 B", "2 B\n1 A\n"));
  assert.ok(CS.sameList("Commander\n1 A\nDeck\n2 B", "1 A\n2 B"));
  assert.ok(!CS.sameList("1 A\n2 B", "1 A\n3 B"), "quantity");
  assert.ok(!CS.sameList("1 A (ABC) 1", "1 A (XYZ) 1"), "printing");
  assert.ok(!CS.sameList("1 A (ABC) 1 *F*", "1 A (ABC) 1"), "foil");
  assert.ok(!CS.sameList("1 A\n1 B", "1 A\nSideboard\n1 B"), "section");
  assert.ok(!CS.sameList("1 A\nwhat", "1 A"), "unread line");
});
