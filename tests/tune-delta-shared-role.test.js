// Verify the actual shared presentation function without starting a browser.
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const start = source.indexOf("        function comparisonMana(");
const end = source.indexOf("        function tuneEmpty(", start);
assert.ok(start >= 0 && end > start);
const el = (tag, attrs, children) => ({tag, attrs, children});
const tuneDelta = new Function("el", "CS", "functionWord", source.slice(start, end) + "\nreturn tuneDelta;")(el, {DOT: " · "}, fn => fn.word);
const fn = (key, word = key) => ({key, word});
const text = node => typeof node === "string" ? node : node.attrs?.text ?? (node.children || []).map(text).join("");
const rows = (incoming, outgoing) => tuneDelta(incoming, outgoing, {cmc:3}, {cmc:7}).children[0].children.map(text);
const same = "Same identified roles. Check each card’s rules for how it fills them.";
const empty = "This comparison found no clear difference in card roles.";

test("equal nonempty keys use the role caveat, independent of ordering or card words", () => {
  assert.deepEqual(rows([fn("a"), fn("b")], [fn("b"), fn("a", "another word")]), [same]);
  assert.deepEqual(rows([fn("k")], [fn("k")]), [same]);
});
test("two empty lists retain abstention", () => assert.deepEqual(rows([], []), [empty]));
test("different keys retain gain and give-up even when the visible words match", () => {
  assert.deepEqual(rows([fn("a", "Shared word"), fn("b"), fn("x", "Shared word")], [fn("a", "Shared word"), fn("b"), fn("y", "Shared word")]), ["Gain · Shared word", "Give up · Shared word"]);
  assert.deepEqual(rows([fn("a")], []), ["Gain · a"]);
  assert.deepEqual(rows([], [fn("a")]), ["Give up · a"]);
});
test("same roles still report actual mana differences and no proven upgrade", () => {
  const view = tuneDelta([fn("a")], [fn("a")], {cmc:3}, {cmc:7});
  assert.equal(text(view.children[1]), "Mana value goes from 7 to 3.");
  assert.equal(text(view.children[2]), "This swap isn’t a proven upgrade.");
  assert.equal(tuneDelta([fn("a")], [fn("a")], {}, {cmc:7}).children[1], null);
});
