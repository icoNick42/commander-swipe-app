"use strict";
// Version 2 plan answers: any number of themes and ways to win, and only an explicit "not my plan" turns a plan down.
const test = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../core.js");

const DECKS = [
  // {name, commander, cards: [[name, type line, mana value, text, power?]]}: small made-up decks, one general shape each
  { name: "wide and sacrifice", commander: ["Test Marshal", "Legendary Creature — Human", 3, "Whenever you attack, create a 1/1 red Warrior creature token.\nWhenever a creature token you control leaves the battlefield, draw a card if it was attacking. Otherwise, each opponent loses 1 life."],
    cards: [
      ["Token Maker", "Creature — Human", 2, "At the beginning of your end step, create a 1/1 white Soldier creature token.", 9],
      ["Death Drain", "Creature — Vampire", 2, "Whenever Death Drain or another creature dies, target player loses 1 life and you gain 1 life.", 9],
      ["Free Outlet", "Creature — Goblin", 1, "Sacrifice a creature: Scry 1.", 9],
      ["Token Counters", "Enchantment", 3, "Whenever a creature enters the battlefield under your control, you gain 1 life.", 3],
      ["Attack Payoff", "Creature — Warrior", 3, "Whenever Attack Payoff attacks, creatures you control get +1/+0 until end of turn.", 5],
      ["Stack Tax", "Artifact", 2, "Noncreature spells cost {1} more to cast.", 1],
    ] },
  { name: "spells", commander: ["Test Magus", "Legendary Creature — Wizard", 3, "Whenever you cast an instant or sorcery spell, each opponent loses 1 life."],
    cards: [
      ["Cast Ping", "Creature — Wizard", 2, "Whenever you cast an instant or sorcery spell, Cast Ping deals 1 damage to each opponent.", 6],
      ["Plain Bolt", "Instant", 1, "Plain Bolt deals 3 damage to any target.", 6],
      ["Cast Draw", "Enchantment", 2, "Whenever you cast an instant or sorcery spell, draw a card.", 8],
      ["Mill Stone", "Artifact", 2, "{2}, {T}: Target player mills two cards.", 4],
      ["Token Maker", "Creature — Human", 2, "At the beginning of your end step, create a 1/1 white Soldier creature token.", 4],
    ] },
];
function build(d) {
  const slims = [];
  const add = (c, id) => slims.push(CS.slimCard({ id, name: c[0], type_line: c[1], cmc: c[2], oracle_text: c[3], color_identity: [], power: "2", toughness: "2" }));
  add(d.commander, d.name + "-cmd");
  d.cards.forEach((c, i) => { for (let n = 0; n < c[4]; n++) add([c[0] + (n ? " " + n : "")].concat(c.slice(1)), d.name + i + "-" + n); });
  return { slims, cmd: d.commander[0], profile: (ans) => CS.deckProfile(slims, d.commander[0], ans ? CS.cleanPlanAnswer(ans) : null) };
}
const kinds = (r) => (r && r.kind ? [r.kind] : []).concat((r && r.also) || []);
const built = DECKS.map(build);

test("version 2 keeps every known theme and win, in one fixed order, and round-trips unchanged", () => {
  const a = CS.cleanPlanAnswer({ v: 2, runs: ["spells", "junk", "go-wide", "aristocrats", "go-wide"], wins: ["drain", "aggro"], off: ["stax", "go-wide", "nope"], updated: 3 });
  assert.deepEqual(a, { v: 2, runs: ["go-wide", "aristocrats", "spells"], wins: ["aggro", "drain"], off: ["stax"], skipped: false, updated: 3 });
  assert.equal(JSON.stringify(CS.cleanPlanAnswer(JSON.parse(JSON.stringify(a)))), JSON.stringify(a));
  assert.deepEqual(CS.cleanPlanAnswer({ v: 2, skipped: true, runs: ["spells"], wins: ["drain"], off: ["stax"] }), { v: 2, runs: [], wins: [], off: [], skipped: true, updated: 0 });
  assert.deepEqual(CS.cleanPlanAnswer({ v: 2, runs: "spells", wins: "drain" }), { v: 2, runs: [], wins: [], off: [], skipped: false, updated: 0 });
  assert.equal(CS.cleanPlanAnswer({ v: 3, runs: ["spells"] }), null);
});

test("samePlan reads one win, several wins and none alike", () => {
  assert.ok(CS.samePlan({ runs: ["a"], wins: "drain" }, { runs: ["a"], wins: ["drain"] }));
  assert.ok(CS.samePlan({ runs: [], wins: ["drain", "aggro"] }, { runs: [], wins: ["aggro", "drain"] }));
  assert.ok(CS.samePlan({ runs: [], wins: null }, { runs: [], wins: [] }));
  assert.ok(!CS.samePlan({ runs: [], wins: ["drain", "aggro"] }, { runs: [], wins: ["drain"] }));
});

test("leaving any suggestion unpicked turns nothing down", () => {
  for (const d of built) {
    const base = d.profile(null), all = CS.planReadAll(base.route), read = kinds(base.route);
    assert.ok(read.length > 1, "the deck has a read to leave alone");
    for (const k of CS.PLAN_RUNS.concat(CS.PLAN_WINS)) {
      const isRun = CS.PLAN_RUNS.includes(k);
      const p = d.profile({ v: 2, runs: isRun ? [k] : [], wins: isRun ? [] : [k], read: all });
      for (const was of read) assert.ok(kinds(p.route).includes(was), k + " picked keeps " + was);
      assert.deepEqual((p.route.steer || { dropped: [] }).dropped, []);
      for (const c of p.cards) {
        const hit = CS.planMatch(c, d.slims.find((s) => s.id === c.id), p);
        assert.ok(!hit || hit.match !== -1, k + ": " + c.name);
      }
    }
  }
});

test("only an explicit no turns a plan down, and picking it again wins over the no", () => {
  const d = built[0], all = CS.planReadAll(d.profile(null).route);
  assert.ok(all.runs.includes("aristocrats"));
  const p = d.profile({ v: 2, runs: ["go-wide"], wins: [], off: ["aristocrats"], read: all });
  assert.deepEqual(p.route.steer.dropped, ["aristocrats"]);
  assert.ok(!kinds(p.route).includes("aristocrats"));
  assert.equal(d.profile({ v: 2, runs: ["aristocrats"], wins: [], off: ["aristocrats"], read: all }).route.steer, undefined);
  // a no on its own is an answer too
  assert.deepEqual(d.profile({ v: 2, runs: [], wins: [], off: ["aristocrats"] }).route.steer.dropped, ["aristocrats"]);
});

test("the order choices are tapped in never changes the plan", () => {
  const d = built[0], one = ["go-wide", "aristocrats", "artifacts", "spells"], w = ["drain", "aggro", "mill"];
  const a = d.profile({ v: 2, runs: one, wins: w }), b = d.profile({ v: 2, runs: one.slice().reverse(), wins: w.slice().reverse() });
  assert.deepEqual(a.route, b.route);
  one.concat(w).forEach((k) => assert.ok(kinds(a.route).includes(k), k));
});

test("every picked win counts, not only the first", () => {
  const d = built[1], stone = d.slims.find((s) => s.name === "Mill Stone");
  const why = (ans) => { const p = d.profile(ans); return CS.routeWin(p.cards.find((c) => c.id === stone.id), stone, p.route); };
  assert.equal(why({ v: 2, runs: [], wins: ["mill"] }), "mills opponents out");
  assert.equal(why({ v: 2, runs: [], wins: ["drain", "mill"] }), "mills opponents out");
  assert.equal(why({ v: 2, runs: [], wins: ["drain"] }), null);
  const p = d.profile({ v: 2, runs: ["spells"], wins: ["drain", "mill"] });
  assert.match(CS.planShort(p.route), /wins by draining the table and milling$/);
  // the closer types follow both wins too
  const both = CS.closeTypesFor(p.route, null, []);
  for (const k of ["drain", "mill"]) CS.closeTypesFor(d.profile({ v: 2, runs: ["spells"], wins: [k] }).route, null, []).forEach((t) => assert.ok(both.includes(t), k + " " + t));
});

test("the plan line names only what the player picked as theirs", () => {
  const d = built[0], base = d.profile(null);
  assert.ok(kinds(base.route).includes("aristocrats"));
  const p = d.profile({ v: 2, runs: ["go-wide"], wins: ["drain"], read: CS.planReadAll(base.route) });
  const line = CS.gamePlanLines(CS.deckSynergy(p, d.slims).game, 0)[0];
  assert.doesNotMatch(line.split("my read:")[0], /aristocrats/);
  assert.match(line, /my read: .*sacrificing creatures/);
});

test("agreeing with the whole read changes no fit and no cut score", () => {
  for (const d of built) {
    const base = d.profile(null), yes = d.profile(Object.assign({ v: 2, read: CS.planReadAll(base.route) }, CS.planReadAll(base.route)));
    const a = CS.deckSynergy(base, d.slims), b = CS.deckSynergy(yes, d.slims);
    assert.deepEqual(b.fits, a.fits);
    assert.deepEqual(CS.cutCandidates(yes, b, d.slims, {}).map((x) => [x.name, x.cut]), CS.cutCandidates(base, a, d.slims, {}).map((x) => [x.name, x.cut]));
  }
});
