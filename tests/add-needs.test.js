// Run with node tests/add-needs.test.js. General fit, what the deck needs now, and how well a card does its job.
// Every card here is made up: the rules may only read counts and printed words.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../core.js");

let n = 0;
function card(text, o = {}) {
  n++;
  const cost = o.cost || "{2}{B}";
  const cmc = cost.match(/\{[^}]+\}/g).reduce((a, x) => a + (/\d/.test(x) ? +x.slice(1, -1) : 1), 0);
  return CS.slimCard({ id: "c" + n, name: o.name || "Test Card " + n, oracle_text: text, type_line: o.type || "Instant", mana_cost: cost, cmc });
}
const targets = { ramp: 10, draw: 8, removal: 7, wipes: 2, tutors: 2, protection: 3 };
function deck(live, o = {}) {
  return { cards: o.cards || [], commander: o.commander || null, roleTargets: o.general ? null : targets,
    liveRoles: Object.assign({ ramp: 10, draw: 8, removal: 7, wipes: 2, tutors: 2, protection: 3 }, live) };
}
const order = (cards, profile) => CS.needOrder(cards.map((c) => ({ id: c.id, slim: c })), {
  profile, roles: profile.liveRoles, targets, keys: ["removal", "ramp", "draw", "wipes"] });
const engine = () => card("{T}: Draw a card. Activate only if you created a token this turn.", { type: "Artifact", cost: "{2}" });

test("need: short, usual and well covered come from the counts, and a second job the deck lacks counts", () => {
  const draw = engine();
  assert.equal(CS.deckNeed(draw, deck({ draw: 5 })).state, "short");
  assert.equal(CS.deckNeed(draw, deck({ draw: 8 })).state, "usual");
  assert.equal(CS.deckNeed(draw, deck({ draw: 10 })).state, "usual"); // a little over is not plenty
  assert.equal(CS.deckNeed(draw, deck({ draw: 14 })).state, "covered");
  const both = card("Destroy target creature. Draw a card.");
  assert.equal(CS.deckNeed(both, deck({ draw: 14 })).state, "usual");
  const short = CS.deckNeed(both, deck({ draw: 14, removal: 3 }));
  assert.deepEqual([short.state, short.role], ["short", "removal"]);
  // protection is never "too much", and has no meter to be short on
  assert.equal(CS.deckNeed(card("Counter target spell."), deck({ protection: 9 })), null);
  assert.equal(CS.deckNeed(card("Creatures you control have hexproof.\n{T}: Draw a card.", { type: "Artifact" }), deck({ protection: 9, draw: 14 })).state, "usual");
  assert.equal(CS.deckNeed(card("Flying", { type: "Creature - Bird" }), deck({})), null);
  assert.equal(CS.deckNeed(draw, { cards: [] }), null);
});

test("need: commanders and lands in the meter's count can't make a job look covered", () => {
  const rock = card("{T}: Add {C}{C}.", { type: "Artifact" });
  const lands = Array.from({ length: 4 }, (_, i) => ({ id: "l" + i, land: true, roles: { ramp: true } }));
  assert.equal(CS.deckNeed(rock, deck({ ramp: 14 })).state, "covered");
  assert.equal(CS.deckNeed(rock, deck({ ramp: 14 }, { cards: lands })).state, "usual");
  assert.equal(CS.addReason(rock, deck({ ramp: 8 }, { cards: lands })).counts.lands, 4);
});

test("need: a commander that rewards the job, or a plan the player picked, is never told it has plenty", () => {
  const draw = engine();
  const wants = { id: "cmd", commander: true, roles: {}, wants: { drawing: 1 }, gives: {} };
  assert.equal(CS.deckNeed(draw, deck({ draw: 14 }, { commander: wants })).state, "usual");
  assert.equal(CS.deckNeed(draw, deck({ draw: 14 }), 1).state, "usual");
});

test("order: a covered card waits in proportion, nothing is dropped, and a balanced deck keeps the ranking", () => {
  const plain = Array.from({ length: 12 }, () => card("Flying", { type: "Creature - Bird" }));
  const draw = engine();
  const list = plain.slice(0, 3).concat(draw, plain.slice(3));
  const ids = (x) => x.map((r) => r.id);
  const covered = order(list, deck({ draw: 16 }));
  const row = covered.find((x) => x.id === draw.id);
  assert.deepEqual([row.rank, row.place, row.moved], [4, 7, "covered"]); // twice the usual count: it waits until the 8th card is next
  assert.deepEqual(ids(covered).sort(), list.map((c) => c.id).sort());
  assert.deepEqual(ids(order(list, deck({}))), list.map((c) => c.id));
  assert.ok(order(list, deck({})).every((x) => x.moved === "" && x.rank === x.place));
  // the top card stays at the top end of the list
  assert.ok(order([draw].concat(plain), deck({ draw: 16 })).find((x) => x.id === draw.id).place <= 2);
});

test("order: places for short jobs follow how many cards each is short", () => {
  const plain = Array.from({ length: 30 }, () => card("Flying", { type: "Creature - Bird" }));
  const kill = Array.from({ length: 8 }, () => card("Destroy target creature."));
  const wipe = Array.from({ length: 8 }, () => card("Destroy all creatures.", { type: "Sorcery" }));
  const got = order(plain.concat(wipe, kill), deck({ removal: 3, wipes: 1 })).filter((x) => x.moved === "gap").slice(0, 5).map((x) => x.role);
  assert.equal(got.filter((r) => r === "removal").length, 4);
  assert.equal(got.filter((r) => r === "wipes").length, 1);
});

test("jobs: a card fills a gap only when its own words show the job", () => {
  const keepAway = card("Enchant creature\nEnchanted creature gets +2/+2 and has flying. It can't attack you or planeswalkers you control.", { type: "Enchantment - Aura", name: "Tagged Vow" });
  const swap = card("Enchant creature\nEnchanted creature loses all abilities and has base power and toughness 0/1.", { type: "Enchantment - Aura", name: "Tagged Shrink" });
  CS.setCardTags({ v: 1, codes: { a: "removal" }, cards: { "tagged vow": "ra", "tagged shrink": "ra" } });
  try {
    assert.ok(CS.buildRoles(keepAway).removal && CS.buildRoles(swap).removal, "both are tagged");
    assert.deepEqual(CS.needRoles(keepAway), {});
    assert.deepEqual(CS.addReason(keepAway, deck({ removal: 3 })).tagOnly, ["removal"]);
    assert.equal(CS.addReason(keepAway, deck({ removal: 3 })).lead, "");
    assert.equal(CS.needRoles(swap).removal, true);
  } finally {
    CS.setCardTags(null);
  }
  assert.deepEqual(CS.needRoles(card("{T}: Add {G}.", { type: "Land" })), {});
});

test("jobs: an effect aimed at your own card is not removal, whatever a tag says", () => {
  const type = { type: "Creature - Cat" };
  const own = [
    card("Whenever you cast a noncreature spell, exile up to one target nonland permanent you control, then return that card to the battlefield under its owner's control.", { ...type, name: "Own One" }),
    card("When this creature enters, put two -1/-1 counters on target creature you control.", { ...type, name: "Own Two" }),
  ];
  const theirs = [
    card("When this creature enters, exile up to one other target creature.", { ...type, name: "Their One" }),
    card("When this creature enters, target creature you control fights target creature you don't control.", { ...type, name: "Their Two" }),
    card("When this creature enters, put a +1/+1 counter on target creature you control, then destroy another target creature.", { ...type, name: "Their Three" }),
  ];
  CS.setCardTags({ v: 1, codes: { a: "removal" }, cards: { "own one": "ra", "own two": "ra", "their one": "ra", "their two": "ra", "their three": "ra" } });
  try {
    own.forEach((c) => assert.ok(!CS.needRoles(c).removal, c.name));
    theirs.forEach((c) => assert.ok(CS.needRoles(c).removal, c.name));
  } finally {
    CS.setCardTags(null);
  }
});

test("removal: exile, speed, targets, limits and prices are read from the text; other text means not compared", () => {
  const r = CS.removalRead(card("Destroy target nonland permanent. Its controller creates a 1/1 white Human creature token.", { cost: "{2}{W}" }));
  assert.deepEqual([r.how, r.instant, r.mv, r.price.key, r.full], ["destroy", true, 3, "token 1/1", true]);
  assert.ok(r.hits.includes("artifact") && !r.hits.includes("land"));
  assert.equal(CS.removalRead(card("Destroy target nonland permanent with mana value 3 or less.")).limit, "with mana value 3 or less");
  assert.equal(CS.removalRead(card("Exile target creature you control, then return it to the battlefield under its owner's control.")), null);
  assert.equal(CS.removalRead(card("Exile target creature. Return it at the beginning of the next end step.")).full, false);
  assert.equal(CS.removalRead(card("Whenever a creature dies, draw a card.", { type: "Enchantment" })), null);
  assert.equal(CS.removalRead(card("{X} is odd. Destroy target creature.", { cost: "{X}{B}" })), null);
});

test("removal: better means better or equal on every printed fact; a trade-off is not better", () => {
  const murder = card("Destroy target creature.", { cost: "{1}{B}{B}" });
  const wider = card("Destroy target creature or planeswalker.", { cost: "{1}{B}{B}" });
  const cheapLimited = card("Destroy target nonblack creature.", { cost: "{1}{B}" });
  const slow = card("Destroy target creature.", { cost: "{1}{B}{B}", type: "Sorcery" });
  const exile = card("Exile target creature.", { cost: "{1}{B}{B}" });
  const exileLife = card("Exile target creature. You lose 3 life.", { cost: "{1}{B}{B}" });
  const odd = card("Exile target creature. Shuffle your hand into your library.", { cost: "{B}" });
  assert.ok(CS.betterRemoval(wider, murder) && CS.betterRemoval(exile, murder) && CS.betterRemoval(murder, slow));
  [[murder, wider], [cheapLimited, murder], [murder, cheapLimited], [exileLife, murder], [murder, exileLife], [odd, murder], [murder, murder]].forEach(([a, b]) =>
    assert.equal(CS.betterRemoval(a, b), false));
  const list = [murder, exile, wider, cheapLimited, slow, exileLife, odd];
  list.forEach((a) => list.forEach((b) => assert.ok(!(CS.betterRemoval(a, b) && CS.betterRemoval(b, a)))));
  // the better card takes the place, and the other still comes later
  const plain = Array.from({ length: 6 }, () => card("Flying", { type: "Creature - Bird" }));
  const got = order(plain.concat(murder, exile), deck({ removal: 3 })).map((x) => x.id);
  assert.ok(got.indexOf(exile.id) < got.indexOf(murder.id));
});

test("removal: whose permanents a card may target is read, and unknown wording is not compared", () => {
  const scope = (phrase) => {
    const r = CS.removalRead(card("Destroy target " + phrase + "."));
    return r && r.full ? r.scope.ctrl + "/" + r.scope.own : null;
  };
  assert.equal(scope("creature"), "any/any");
  for (const who of ["an opponent controls", "that an opponent controls", "your opponents control", "you don't control"])
    assert.equal(scope("creature " + who), "opp/any", who);
  assert.equal(scope("nonland permanent your opponents control with mana value 3 or less"), "opp/any");
  assert.equal(scope("creature you control"), "you/any");
  assert.equal(scope("creature you own"), "any/you");
  assert.equal(scope("creature you don't own"), "any/opp");
  for (const unsure of ["creature that player controls", "creature defending player controls", "creature you own but don't control",
    "creature with mana value less than or equal to the number of artifacts you control", "creature if you control an artifact"])
    assert.equal(scope(unsure), null, unsure);
  // the types it can hit follow the words too
  assert.deepEqual(CS.removalRead(card("Destroy target noncreature permanent.")).hits, ["artifact", "enchantment", "planeswalker", "battle", "land"]);
  assert.ok(CS.removalRead(card("Test Bolt deals 3 damage to any target.", { name: "Test Bolt" })).hits.includes("player"));
});

test("removal: better needs every target the other card has, by type, controller and owner", () => {
  const land = "Its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle.\nDraw a card.";
  const type = { type: "Sorcery", cost: "{1}{R}" };
  const free = card("Destroy target land. " + land, { ...type, name: "Any Land" });
  const theirs = card("Destroy target artifact or land an opponent controls. " + land, { ...type, name: "Their Land" });
  const slow = card("Destroy target land. " + land, { type: "Sorcery", cost: "{2}{R}", name: "Slow Land" });
  assert.equal(CS.betterRemoval(theirs, free, "removal"), false);
  assert.equal(CS.betterRemoval(theirs, slow, "removal"), false);
  assert.equal(CS.betterRemoval(free, theirs, "removal"), false);
  assert.equal(CS.betterRemoval(free, slow, "removal"), true);
  assert.deepEqual(CS.removalTrade(theirs, free).gains, ["can also hit artifacts"]);
  assert.deepEqual(CS.removalTrade(theirs, free).losses, ["can't target lands you control"]);
  assert.deepEqual(CS.removalTrade(free, theirs).gains, ["can also target lands you control"]);
  assert.deepEqual(CS.removalTrade(free, theirs).losses, ["can't hit artifacts"]);
  // the deal: nothing moves ahead of a land spell that can also target your own lands
  const list = [card("{T}: Add {C}{C}.", { type: "Artifact", cost: "{1}" }), free, theirs, slow];
  CS.setCardTags({ v: 1, codes: { a: "removal" }, cards: { "any land": "ra", "their land": "ra", "slow land": "ra" } });
  try {
    assert.deepEqual(order(list, deck({ removal: 0 })).map((x) => x.id), [list[0].id, free.id, theirs.id, slow.id]);
  } finally {
    CS.setCardTags(null);
  }
  // one target set inside the other is a real difference; two that don't meet are not compared
  const any = card("Destroy target creature.");
  const foe = card("Destroy target creature you don't control.");
  const mine = card("Destroy target creature you control.");
  const owned = card("Destroy target creature an opponent owns.");
  assert.ok(CS.betterRemoval(any, foe) && !CS.betterRemoval(foe, any));
  assert.ok(!CS.betterRemoval(foe, owned) && !CS.betterRemoval(owned, foe));
  assert.equal(CS.removalTrade(foe, mine), null);
  assert.ok(!CS.betterRemoval(foe, card("Destroy target creature an opponent controls.")), "the same permanents, so neither is better");
  // being able to target your own cards isn't offered as a reason on its own
  assert.equal(CS.addReason(foe, deck({ removal: 3 }), { others: [any] }).compare, null);
});

test("reason: the short job's count, then the closest alternative with what it gains and gives up", () => {
  const shown = card("Destroy target nonland permanent. Its controller creates a 1/1 white Human creature token.", { cost: "{2}{W}" });
  const narrow = card("Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle.", { cost: "{W}", name: "Narrow" });
  const close = card("Exile target nonland permanent. You lose 3 life.", { cost: "{1}{W}{B}", name: "Close" });
  const r = CS.addReason(shown, deck({ removal: 4 }), { tieIn: 15, commander: "Leader", others: [narrow, close] });
  assert.equal(r.lead, "Fills a gap: removal 4 of about 7");
  assert.equal(r.notes[0], "Your deck has 4 removal cards. The usual count for Leader decks is about 7.");
  assert.equal(r.notes[1], "Compare Close. It exiles instead of destroying, but it costs you 3 life.");
  assert.deepEqual([r.fit, r.source], ["little", "commander"]);
  const free = card("If you control a commander, you may cast this spell without paying its mana cost.\nExile target creature.", { cost: "{3}{B}" });
  const t = CS.removalTrade(free, narrow);
  assert.deepEqual(t.gains, ["is free while you control a commander", "has no drawback"]);
  assert.deepEqual(t.losses, ["costs 3 more mana without one"]);
  assert.equal(CS.addReason(shown, deck({ removal: 6 })).lead, "A little under usual: removal 6 of about 7");
  assert.match(CS.addReason(shown, deck({ removal: 4 }), { others: [narrow] }).notes[1], /costs 2 less mana.*but it can't hit artifacts, enchantments or planeswalkers/);
  assert.match(CS.addReason(shown, deck({ removal: 4 }, { general: true })).notes[0], /The usual count for a deck is about 8\./);
});

test("reason: a good fit for a covered job says both, and says what the draw waits for", () => {
  const r = CS.addReason(engine(), deck({ draw: 14 }), { tieIn: 87, commander: "Leader" });
  assert.equal(r.state, "covered");
  assert.equal(r.lead, "Fits your deck, but card draw is well covered");
  assert.ok(r.notes.includes("It can draw only if you created a token this turn."));
  assert.equal(CS.addReason(engine(), deck({ draw: 14 }), { tieIn: 5 }).lead, "You already have plenty of card draw");
  // the same card in a deck that needs draw fills a gap, with the same condition
  const s = CS.addReason(engine(), deck({ draw: 4 }), { tieIn: 87 });
  assert.match(s.lead, /^Fills a gap: card draw 4 of about 8$/);
  assert.ok(s.notes.includes("It can draw only if you created a token this turn."));
  assert.equal(CS.addReason(engine(), deck({}), { tieIn: 87 }).lead, "");
});

test("waits: only a printed condition on a lasting card is reported", () => {
  const w = (text, type = "Enchantment") => CS.jobWaits(card(text, { type }), "draw");
  assert.equal(w("Whenever a creature you control dies, draw a card."), "It can draw only when a creature you control dies.");
  assert.equal(w("When this creature enters, draw a card.", "Creature - Bird"), "");
  assert.equal(w("Draw two cards.", "Sorcery"), "");
  assert.equal(w("Whenever a creature you control dies, draw a card.\nCycling {2}"), "");
  assert.equal(w("Whenever you draw a card, you gain 1 life."), "");
  assert.equal(w("When this enchantment enters, draw a card.\nWhenever a creature dies, draw a card."), "");
});
