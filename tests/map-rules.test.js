// Exercise the interaction rules from the shipped page. No score, API or saved list is needed.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const CS = require("../core.js");
const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const body = page.slice(page.indexOf("var printedFacts ="), page.indexOf("function playerCardText("));
const verify = new Function("CS", body + "\nreturn verifiedLinks;")(CS);
const decks = require("./fixtures/manafold_precons_c80.json").decks
  .map(deck => deck.cards.map(({card,qty}) => ({...CS.slimCard(card), copies: qty})));
const [picard, worf, kaust, riku] = decks.map(deck => deck[0]);
const pick = name => decks.flat().find(s => s.name === name);
const publicCards = require("./fixtures/tune-oracle.json").cards;
const control = name => CS.slimCard({...publicCards[name],layout:"normal"});
function one(a,b,kind) {
  const links = verify([b,a],b);
  assert.equal(links.length,1,a.name + " and " + b.name);
  const e = links[0];
  assert.equal(e.from,a);
  assert.equal(e.to,b);
  assert.equal(e.kind,kind);
  return e;
}
function none(a,b) {
  assert.deepEqual(verify([a,b],a),[],a.name + " and " + b.name);
}

test("public stock links cite actual endpoints, retain conditions and do not mutate cards",()=>{
  for (const deck of decks) {
    const before = JSON.stringify(deck);
    const found = verify(deck,deck[0]);
    const pairs = new Set();
    assert.ok(found.some(e=>e.from===deck[0]||e.to===deck[0]));
    for (const {from,to,kind,source,target,reason,condition} of found) {
      assert.ok(deck.includes(from)&&deck.includes(to)&&from!==to);
      const key = [from.id,to.id].sort().join("/");
      assert.ok(!pairs.has(key)); pairs.add(key);
      for(const [card,excerpt] of [[from,source],[to,target]]) {
        assert.ok(excerpt && (card.oracle.includes(excerpt)||excerpt==="Type: "+card.frontType));
      }
      assert.ok(["setup","engine","payoff","damage"].includes(kind));
      assert.ok(reason&&condition);
      assert.doesNotMatch(reason+condition,/guaranteed|always win|popular|rank|EDHREC|[{}]/i);
    }
    assert.equal(JSON.stringify(deck),before);
    assert.deepEqual(verify(deck,deck[0]),found);
  }
});

test("the attacker must still be a creature and connect with a player after turning up",()=>{
  const sidar = pick("Sidar Kondo of Jamuraa");
  const first = verify(decks[2],kaust)[0];
  assert.equal(first.from,sidar);
  assert.equal(first.to,kaust);
  assert.match(first.source,/without flying or reach/);
  assert.match(first.target,/face-down attacking creature/);
  assert.match(first.condition,/blockers.*tap.*before damage.*player/);
  assert.match(one(pick("Krosan Colossus"),kaust,"setup").condition,/combat damage to a player/);
  for (const name of ["True Identity","Branch of Vitu-Ghazi","Zoetic Cavern"]) none(pick(name),kaust);
  none(control("Tetsuko Umezawa, Fugitive"),kaust);
  none(sidar,{...kaust,oracle:kaust.oracle.split("\n")[0]});
  for(const b of [sidar,pick("Deathmist Raptor"),pick("Trail of Mystery")]) {
    if (b.name.startsWith("Deathmist")) assert.match(one(b,kaust,"setup").condition,/megamorph/);
    else none(kaust,b);
    const e=verify([kaust,b,pick("Krosan Colossus")],kaust).find(e=>[e.to,e.from].includes(b));
    assert.match(e.condition,/Krosan Colossus/);
    assert.match(e.condition,b===sidar?/tap/:b.name.startsWith("Deathmist")?/already.*graveyard/:/survive/);
  }
  assert.match(one(pick("Den Protector"),kaust,"setup").condition,/no .*counter from megamorph/);
  assert.match(one(kaust,control("Pyrotechnic Performer"),"damage").condition,/separate from combat/);
  assert.match(one(sidar,pick("Toski, Bearer of Secrets"),"setup").condition,/power.*2/i);
});

test("casting face down, entering, and turning face up have different consequences",()=>{
  const h=pick("Beast Whisperer"), paid=pick("Lifecrafter's Bestiary"), land=pick("Zoetic Cavern");
  for (const body of [land,pick("Branch of Vitu-Ghazi"),pick("True Identity")]) {
    assert.match(one(body,h,"engine").condition,/Only casting this as a face-down 2\/2.*turning it up does not/);
    assert.match(one(body,paid,"engine").reason,/pay green/);
    none(body,riku);
  }
  assert.match(one(pick("Krosan Colossus"),h,"engine").condition,/face down as a creature.*Turning it face up does not/);
  assert.match(one(kaust,paid,"engine").reason,/pay green/);
  assert.match(one(kaust,h,"engine").condition,/straight onto the battlefield is not casting/);
  none(pick("Forest"),h);
  const once=one(kaust,{...h,oracle:h.oracle+" This ability triggers only once each turn."},"engine");
  assert.equal(once.mechanic,"event-cast");
  assert.equal(once.flow.limit,"onceEachTurn");
  assert.match(once.condition,/once each turn/i);
  none(kaust,{...h,oracle:h.oracle+" This ability triggers only twice each turn."});
  const large=control("Garruk's Uprising"), morph=control("Boltbender");
  assert.match(one(morph,large,"engine").condition,/Actual power.*4.*Turning face up is not an entry/);
  none({...morph,power:3},large);
  none({...morph,power:null},large);
  none({...morph,power:"*"},large);
  none({...morph,power:4,manaCost:"{X}{R}"},large);
  none(kaust,{...h,oracle:h.oracle+"\nThis ability triggers only once each turn."});
  none({...morph,power:6},control("Elemental Bond"));
});

// CR 115.1d, 608.2h and 707.10. The spell-copy trigger has no target.
test("copy uses the last known spell or a nontoken creature entering, with correct payments",()=>{
  const storm=one(pick("Hunting Pack"),riku,"engine");
  assert.match(storm.reason,/blue plus red/);
  assert.match(storm.condition,/countered.*last existed on the stack.*not cast/);
  const legend=one(pick("Animar, Soul of Elements"),riku,"engine");
  assert.match(legend.reason,/nontoken.*green plus blue/);
  assert.match(legend.condition,/legend rule/);
  none({...kaust,layout:"token"},riku);
  none(pick("Fire // Ice"),riku);
  none(pick("Forest"),riku);
  none(pick("Brainstorm"),{...riku,oracle:riku.oracle.replace("instant or sorcery","noncreature")});
});

test("other historic entries require mana value 3+, second draw is an additional requirement",()=>{
  const artifact=pick("Commander's Sphere");
  assert.match(one(artifact,picard,"engine").condition,/mana value at least 3/);
  // The Sphere also draws via sacrifice. That draw can be the second
  // draw even when there is no historic-entry trigger.
  const low={...artifact,cmc:2};
  const second=one(low,picard,"payoff");
  assert.equal(second.mechanic,"event-draw");
  assert.match(second.source,/Sacrifice/);
  assert.match(second.condition,/second/);
  for(const altered of [low,{...artifact,cmc:null},{...artifact,manaCost:"{X}{3}"},{...artifact,frontType:"Legendary Sorcery"}]) {
    assert.ok(!verify([altered,picard],picard).flatMap(e=>[e,...(e.also||[])]).some(e=>e.mechanic==="historic-entry"));
    none({...altered,oracle:""},picard);
  }
  none({...artifact,frontType:"Enchantment"},picard);
  assert.match(one(picard,pick("Dr. Pulaski, Cynical Clinician"),"payoff").condition,/exactly your second/);
});

test("extra combat needs declared attackers, a Warrior token enters once",()=>{
  for(const name of ["Combat Celebrant","Own the Day","World at War"])
    assert.match(one(pick(name),worf,"setup").condition,/declare an attacker again/);
  none(pick("Rite of Ascension"),worf);
  assert.match(one(worf,pick("Gagh Slinger"),"damage").condition,/enters just once/);
  assert.match(one(worf,pick("Warleader's Call"),"damage").reason,/each opponent/);
  assert.match(one(worf,pick("Indelicate Healer"),"payoff").reason,/lifelink/);
  // Removing the token text leaves Worf's own printed Warrior type intact.
  const noToken={...worf,oracle:worf.oracle.replace("Klingon Warrior","Goblin")};
  assert.equal(one(noToken,pick("Gagh Slinger"),"damage").mechanic,"warrior-entry");
  none({...noToken,frontType:"Legendary Creature"},pick("Gagh Slinger"));
});

test("untap needs a creature source and an unrestricted legal target",()=>{
  const source={...kaust,oracle:"{T}: Add {G}."}, spell={...pick("Brainstorm"),oracle:"Untap target creature."};
  assert.match(one(spell,source,"setup").condition,/summoning sickness/);
  none({...spell,oracle:"Untap target creature an opponent controls."},source);
  none(spell,{...source,oracle:"{T}, Sacrifice this creature: Add {G}."});
  none(spell,{...source,frontType:"Land"});
});

test("no edge from names, tags, popularity, duplication, a removed card or a missing commander",()=>{
  const sidar=pick("Sidar Kondo of Jamuraa");
  none({...sidar,oracle:"",edhrecRank:1,keywords:["morph"]},kaust);
  none({...sidar,copies:0},kaust);
  none({...sidar,layout:"transform"},kaust);
  none({...sidar,id:kaust.id},kaust);
  assert.deepEqual(verify([sidar],kaust),[]);
  assert.deepEqual(verify([],null),[]);
  assert.equal(verify([kaust,sidar,{...sidar,id:"other printing"},pick("Krosan Colossus")],kaust).length,2);
});

test("conditional creature types and entry suppressors do not promise creature triggers",()=>{
  const draw=control("Garruk's Uprising"), body=pick("Animar, Soul of Elements");
  for(const oracle of ["As long as your devotion to white is less than five, Heliod isn't a creature.",
    "Creatures entering the battlefield or dying don't cause abilities to trigger."]) {
    const creature={...body,oracle,power:5};
    none(creature,riku);
    none(creature,draw);
    assert.ok(one(creature,pick("Beast Whisperer"),"engine"));
  }
});

test("haste can help the turn-up ability while both draw triggers need different hit states",()=>{
  const haste=control("Yarus, Roar of the Old Gods");
  const cards=[kaust,haste,pick("Boltbender")];
  const edge=verify(cards,kaust).find(e=>e.from===haste && e.to===kaust);
  assert.match(edge.reason,/Haste.*tap/);
  assert.match(edge.condition,/hits a player face down.*before damage.*cannot satisfy both/);
  none(kaust,haste);
  const restricted={...haste,oracle:haste.oracle.replace("Other creatures","Other Warriors")};
  assert.ok(!verify([kaust,restricted,cards[2]],kaust).some(e=>e.from===restricted));
});
