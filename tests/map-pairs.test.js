"use strict";
// Public inputs only. Stock Oracle citations: Scryfall /cards/{id} from each source
// and target in manafold_precons_c80.json. Each assertion verifies the literal quote.
// Supplementary template controls below are synthetic and never added to the decks.
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const CS = require("../core");
const page = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const report = new Function("CS", page.slice(page.indexOf("var printedFacts ="), page.indexOf("function playerCardText(")) +
  "\nreturn interactionReport")(CS);
const decks = require("./fixtures/manafold_precons_c80.json").decks.map(d => d.cards.map(x => CS.slimCard(x.card)));
const lookup = name => {
  const card = decks.flat().find(c => c.name === name);
  assert.ok(card, name);
  return card;
};
const asCard = x => typeof x === "string" ? lookup(x) : x;
const supported = (c,s) => !!s && (s === "Type: " + c.frontType || c.oracle.split("\n").includes(s));
const tested = new Set();
function check(from, to, key, ...extra) {
  const a = asCard(from), b = asCard(to);
  const edges = report([a,b,...extra.map(asCard)],a).edges;
  const got = edges.find(e => e.from.id === a.id && e.to.id === b.id);
  const pair = a.name + " -> " + b.name;
  if (!key) {
    assert.ok(!got, pair + " should abstain: " + (got && got.reason));
    return;
  }
  assert.ok(got, pair);
  assert.equal(got.mechanic,key,pair);
  assert.ok(supported(a,got.source),pair + " source");
  assert.ok(supported(b,got.target),pair + " target");
  assert.ok(got.reason && got.condition,pair);
  tested.add(key);
  return got;
}
let next = 0;
function control(type,oracle = "",mana = "{2}") {
  const id = "pair-control-" + (++next);
  return CS.slimCard({layout:"normal", id, name:id, type_line:type, mana_cost:mana, cmc:2, oracle_text:oracle});
}
const creature = "Creature \u2014 Human Wizard";
const gagh = "Gagh Slinger", healer = "Indelicate Healer", landfall = "Baloth Woodcrasher";
const warrior = "Professional Face-Breaker", klingon = "Ambassador K'Ehleyr";
check(warrior,gagh,"warrior-entry");
check(klingon,healer,"warrior-entry");
check(warrior,"Gnarling Targ","warrior-attack");
check("Glory to the Empire!",gagh,"warrior-token");
check("Right of Vengeance",healer,"warrior-token");
assert.match(check("Rite of Ascension","Warleader's Call","warrior-token").condition,/not declared/);
check("Gnarling Targ",gagh,null);
check(control("Creature \u2014 Human","Other Warriors you control get +1/+1."),healer,null);
check(control("Kindred Instant \u2014 Warrior"),gagh,null);
check(control("Creature \u2014 Warrior","As long as your devotion to red is less than five, this isn't a creature."),gagh,null);
// The Warrior itself enters under your control. Only the opponent creates the token.
const rival="Whenever you attack, target opponent creates a 2/1 red Klingon Warrior creature token with haste.";
const ownBody=control("Creature \u2014 Warrior",rival);
assert.equal(check(ownBody,"Warleader's Call","event-enter").source,"Type: "+ownBody.frontType);
check(control("Enchantment",rival),"Warleader's Call",null);
assert.ok(!report([ownBody,lookup("Warleader's Call")],null).evidence.some(e=>e.source===rival));
check(control("Sorcery","Target player creates a 2/1 red Klingon Warrior creature token with haste."),gagh,null);
check(control("Creature \u2014 Half-Warrior"),gagh,null);
check("U.S.S. Defiant, Tough Little Ship","Animar, Soul of Elements",null);
check(control("Artifact \u2014 Spacecraft","Station (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. It's an artifact creature at 5+.)\n5+ | Creature \u2014 Warrior"),gagh,null);
check(warrior,control(creature,"Whenever a Klingon or Warrior you control enters, this creature deals 1 damage to each opponent."),null);
check(warrior,control(creature,"Whenever another Klingon or Warrior an opponent controls enters, this creature deals 1 damage to each opponent."),null);
check("Frantic Search",decks[0][0],"second-draw");
check("Howling Mine","Worf, Son of Mogh","second-draw");
assert.match(check("Thrill of Possibility",decks[0][0],"second-draw").condition,/Discard a card/);
check(control(creature,"Draw two cards."),decks[0][0],null);
check("Commander William Riker","Data, Exploring Humanity","second-draw");
check(control("Instant","Target opponent draws two cards."),decks[0][0],null);
check("Ensign Harry Kim, Operations","Captain Janeway, Endgame","officer-hit");
check("Alhammarret's Archive","Spot, Felis catus","legendary-food");
check("Mind Stone","Spot, Felis catus",null);
check("Seven of Nine, Tertiary Adjunct","U.S.S. Defiant, Tough Little Ship","station-charge");
check("Panoptic Projektor","True Identity","face-discount");
check("Obscuring Aether","Zoetic Cavern","face-discount");
check("True Identity","Ugin's Mastery","face-manifest");
check("Zoetic Cavern","Duskana, the Rage Mother","face-attack");
check("Whisperwood Elemental","Duskana, the Rage Mother",null);
check("Magus of the Vineyard","Animar, Soul of Elements","creature-counter");
check("True Identity","Animar, Soul of Elements","creature-counter");
check("Hunting Pack","Animar, Soul of Elements",null);
check("Magus of the Vineyard",control(creature,"Whenever you cast a creature spell, put a +1/+1 counter on target creature."),null);
for (const card of ["Cultivate","Sakura-Tribe Elder","Explosive Vegetation","Evolving Wilds","Veteran Explorer"]) {
  check(card,landfall,"landfall","Forest");
}
check("Cultivate",landfall,null);
check("Path to Exile",landfall,null,"Forest");
check("Armillary Sphere",landfall,null,"Forest");
check(control(creature,"Search your library for up to two basic land cards, put them onto the battlefield tapped, then shuffle."),landfall,null,"Forest");
check("Cultivate",landfall,null,"Gruul Turf");
check("Cultivate",control(creature,"Landfall \u2014 Whenever a land you control enters, if it's your turn, draw a card."),null,"Forest");
check("Evolving Wilds",control(creature,"Landfall \u2014 Whenever a land you control enters, create a 4/4 green Beast creature token."),"landfall","Forest");
check("Krosan Tusker",landfall,null,"Forest");
check("Garruk Wildspeaker","Gruul Turf","land-untap");
check("Frantic Search","Izzet Boilerworks","land-untap");
check("Garruk Wildspeaker","Temple of the False God",null);
// Narrow Oracle-style controls for Young Pyromancer, Guttersnipe, Vedalken
// Archmage, Sai and Reckless Fireweaver. Public reference URLs for manual checks:
// https://api.scryfall.com/cards/named?exact=Young%20Pyromancer
// https://api.scryfall.com/cards/named?exact=Guttersnipe
// https://api.scryfall.com/cards/named?exact=Vedalken%20Archmage
// https://api.scryfall.com/cards/named?exact=Sai%2C%20Master%20Thopterist
// https://api.scryfall.com/cards/named?exact=Reckless%20Fireweaver
const pyro = control(creature,"Whenever you cast an instant or sorcery spell, create a 1/1 red Elemental creature token.");
const bolt = control(creature,"Whenever you cast an instant or sorcery spell, this creature deals 2 damage to each opponent.");
const arch = control(creature,"Whenever you cast an artifact spell, draw a card.");
const sai = control(creature,"Whenever you cast an artifact spell, create a 1/1 colorless Thopter artifact creature token with flying.");
const fire = control(creature,"Whenever an artifact you control enters, this creature deals 1 damage to each opponent.");
const bridge = control("Artifact Land","{T}: Add {R}.","");
check("Negate",pyro,"spell-cast");
check("Cultivate",bolt,"spell-cast");
check("Mind Stone",arch,"artifact-cast");
check("Panoptic Projektor",sai,"artifact-cast");
check(bridge,fire,"artifact-entry");
check(bridge,arch,null);
check("Hunting Pack",arch,null);
check("Mind Stone",pyro,null);
check(control("Sorcery","",""),pyro,null);
// An artifact token enters without casting an artifact spell.
const treasure=control("Sorcery","Create a Treasure token.");
assert.equal(check(treasure,fire,"event-enter").source,treasure.oracle);
check(treasure,arch,null);
check(control("Sorcery","Create a 1/1 white Human creature token."),fire,null);
const limited=control(creature,"Whenever you cast an instant or sorcery spell, draw a card. This ability triggers only once each turn.");
const capped=check("Negate",limited,"event-cast");
assert.equal(capped.flow.limit,"onceEachTurn");
assert.match(capped.condition,/not have triggered/i);
check("Negate",control(creature,limited.oracle.replace("once each turn","twice each turn")),null);
check("Negate",control(creature,"Whenever you cast or copy an instant or sorcery spell, draw a card."),"spell-copy-draw");
check("Negate",control(creature,"Whenever you copy an instant or sorcery spell, draw a card."),null);
check("Mind Stone",control(creature,"Whenever you cast an artifact spell from your graveyard, draw a card."),null);
check("Mind Stone",control(creature,"Whenever an artifact an opponent controls enters, this creature deals 1 damage to each opponent."),null);
check("Mind Stone",control(creature,"Whenever an artifact you control enters, this creature deals 1 damage to each opponent. Activate only as a sorcery."),null);
for (const deck of decks) {
  const keys = new Set();
  const results = report(deck,deck[0]).edges.filter(e => tested.has(e.mechanic));
  assert.ok(results.length,deck[0].name);
  for (const e of results) {
    const key = [e.from.id,e.to.id].sort().join("|");
    assert.ok(!keys.has(key),key);
    assert.notEqual(e.from.id,e.to.id);
    assert.ok(supported(e.from,e.source),key + " source");
    assert.ok(supported(e.to,e.target),key + " target");
    keys.add(key);
  }
  console.log(deck[0].name,keys.size,"verified extension pairs");
}
console.log("Checked",tested.size,"pair mechanics");
