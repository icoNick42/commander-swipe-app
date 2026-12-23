// Run with node tests/opening.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../core.js");
const cmd = (name, manaCost) => ({ name, typeLine: "Legendary Creature", colorIdentity: ["G", "U"], manaCost });
const land = (name, oracle, copies = 1) => ({ name, typeLine: "Land", oracle, copies });
const path = CS.slimCard({
  name: "Front // Back", type_line: "Land // Land", layout: "modal_dfc",
  card_faces: [{ type_line: "Land", oracle_text: "{T}: Add {G}." }, { type_line: "Land", oracle_text: "{T}: Add {U}." }]
});
function report(leaders, lands) {
  const n = 100 - leaders.length - lands.reduce((s, x) => s + (x.copies || 1), 0);
  const cards = leaders.concat(lands, n ? [{ name: "Spells", typeLine: "Sorcery", copies: n }] : []);
  const snapshot = JSON.stringify(cards);
  const result = CS.openingEstimate(cards, { commanders: leaders.map(x => x.name), total: 100 });
  assert.ok(result.ok);
  assert.equal(JSON.stringify(cards), snapshot);
  return result;
}
function close(a,b) { assert.ok(Math.abs(a-b) < 1e-12, a + " vs " + b); }

test("one modal land can be played for either color but never fills two slots", () => {
  const leaders = [cmd("A", "{2}{G}{U}")];
  const e = report(leaders, [path, land("Wastes", "", 35)]);
  assert.deepEqual(e.sources.map(x => x.count), [1, 1]);
  assert.equal(e.lands, 36);
  assert.equal(e.modalLands, 0);
  assert.equal(e.coverage[0].chance, 0);
  const reverse = report(leaders, [{ ...path, layout: "transform" }]);
  assert.deepEqual(reverse.sources.map(x => x.count), [0, 1]);
  // A forest and a dual can match either order. Three lands total means all must be drawn.
  for (const duo of [[path, land("Forest")], [land("Forest"), path]]) {
    const x = report(leaders, duo.concat(land("Wastes")));
    close(x.coverage[0].chance, 10 * 9 * 8 / (99 * 98 * 97));
  }
});

test("color replacements, conditional mana and filters stay out, same-color quantity changes stay in", () => {
  const e = report([cmd("A", "{U}")], [
    land("Alternate", "{T}: Add {U}. If you played a land this turn, add {B} instead."),
    land("Double", "{T}: Add {U}. If you control an Island, add {U}{U} instead."),
    land("Conditional", "{T}: Add {U}. Activate only if you control an Island."),
    land("Filter", "{1}, {T}: Add {U}."),
    land("Restricted", "{T}: Add {U}. Spend this mana only to cast a creature spell.")
  ]);
  assert.equal(e.sources[0].count, 1);
  assert.equal(e.otherLands, 4);
});

test("different partner costs use the same 98-card library and each land once", () => {
  const e = report([cmd("A", "{G}{U}"),cmd("B", "{1}{U}{U}")], [path, land("Forest", "", 97)]);
  close(e.coverage[0].chance, 10/98);
  assert.equal(e.coverage[1].chance, 0);
  assert.deepEqual(e.coverage[1].pips, ["U","U"]);
  const c = report([cmd("A", "{U}{U}")], [land("Island", "", 2), land("Forest", "", 97)]);
  close(c.coverage[0].chance, 10 * 9 / (99 * 98));
});

test("multiple assignments of the same three lands count only once, insufficient distinct sources fail", () => {
  const leaders = [cmd("A", "{G}{U}{U}")];
  const dual = land("Dual","{T}: Add {G} or {U}.", 3);
  close(report(leaders, [dual]).coverage[0].chance, 10 * 9 * 8 / (99 * 98 * 97));
  assert.equal(report(leaders, [land("Forest", "", 98), path]).coverage[0].chance, 0);
  assert.equal(report(leaders, [land("Dual", dual.oracle, 99)]).coverage[0].chance, 1);
  assert.equal(report([cmd("A", "{5}{C}")], [land("Wastes", "", 99)]).coverage[0].chance, 1);
});

test("no combined claim for variable, flexible, absent or more than three required symbols", () => {
  for (const cost of ["", undefined, "{5}", "{G/U}", "{U/P}", "{X}{U}", "{W}{U}{B}{G}"]) {
    const x = report([cmd("A", cost)], [path]);
    assert.deepEqual(x.coverage, []);
    assert.equal(x.sources[0].count, 1);
  }
});
