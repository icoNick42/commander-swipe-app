// Run with node tests/reasons.test.js. Exercise the actual page helpers with core.js.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const CS = require("../core.js");
const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const source = page.slice(page.indexOf("function presentRoleText("), page.indexOf("function whatOutRoles(")) + "\n" + page.slice(page.indexOf("function explainPick("), page.indexOf("function fitDetails("));
const { explainPick, cutLead, giveUp, swapExplanation } = new Function(
  "CS", source + "\nreturn { explainPick, cutLead, giveUp, swapExplanation };"
)(CS);
function slim(name, oracle, type = "Instant") {
  return CS.slimCard({ name, id: name, oracle_text: oracle, type_line: type });
}
const mana = slim("Mana Elf", "{T}: Add {G}.", "Creature - Elf Druid");
const tap = slim("Untap", "Untap target creature.");
const elves = slim("Elf payoff", 'Elves you control have "Whenever this creature becomes tapped during your turn, untap it and put a +1/+1 counter on it. This ability triggers only once each turn."', "Creature - Elf");
const removal = slim("Answer", "Destroy target creature.");
const second = slim("Another answer", "Exile target creature.");
const fit = { roles: ["removal"], reasons: [] };

test("requires a remaining tap source and a legal target type", () => {
  const land = slim("Land", "{T}: Add {G}.", "Land - Forest");
  const other = slim("Bird", "{T}: Add {G}.", "Creature - Bird");
  const costly = slim("Costly", "{T}, Sacrifice this creature: Add {G}.", "Creature - Elf");
  assert.match(explainPick(tap, null, null, [mana]).notes.join(" "), /Mana Elf/);
  assert.equal(explainPick(tap, null, null, [mana], mana).lead, "");
  assert.equal(explainPick(tap, null, null, [land, costly]).lead, "");
  assert.equal(explainPick(slim("Enemy only", "Untap target creature an opponent controls."), null, null, [mana]).lead, "");
  assert.doesNotMatch(explainPick(elves, null, null, [other]).lead, /twice/);
  assert.match(explainPick(elves, null, null, [mana]).lead, /twice on your turn/);
});

test("current counts and commander targets, no gain on like-for-like swaps", () => {
  const profile = { liveRoles: { removal: 1 }, roleTargets: { removal: 6 } };
  const before = JSON.stringify(profile);
  assert.match(explainPick(removal, fit, profile, []).lead, /1 now, ~6 typical/);
  assert.match(giveUp(removal, profile), /1 to 0/);
  const pair = { out: second, add: removal, why: "same job: removal" };
  const result = swapExplanation(pair, fit, profile, []);
  assert.match(result.lead, /Destroy target creature.*Exile target creature/);
  assert.doesNotMatch(result.lead, /same job/);
  assert.doesNotMatch(result.notes.join(" "), /1 to 2/);
  assert.equal(JSON.stringify(profile), before);
  assert.equal(explainPick(removal, fit, { liveRoles: { removal: 9 } }, []).lead, "");
  assert.equal(explainPick(removal, fit, {}, []).lead, "");
});

test("separate outgoing job and incoming shortage, keep reversed plan signal", () => {
  const profile = { liveRoles: { draw: 2 } };
  const pair = { add: removal, out: slim("Read the Notes", "Draw two cards."), why: "ties in to little here" };
  const x = swapExplanation(pair, fit, profile, []);
  assert.match(x.notes.join(" "), /Removal 0 to 1/);
  assert.match(x.notes.join(" "), /Draw \/ Access 2 to 1/);
  assert.match(x.lead, /Destroy target creature.*Draw two cards/);
  assert.doesNotMatch(x.notes.join(" "), /Few links/);
  assert.match(cutLead("weak fit here", true), /back to 100/);
  const offPlan = { roles: ["removal"], reasons: ["Mostly another plan"], plan: -1 };
  assert.equal(explainPick(removal, offPlan, profile, []).lead, offPlan.reasons[0]);
});

test("counter restrictions stay explicit, conditional counters never get unconditional copy", () => {
  const counter = slim("Restricted", "Counter target noncreature spell.");
  assert.equal(explainPick(counter, null, null, []).lead, "Counter a noncreature spell");
  const tax = slim("Tax", "Counter target spell unless its controller pays {3}.");
  assert.equal(explainPick(tax, null, null, []).stack, false);
});
