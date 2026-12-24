// Synthetic minimal Oracle-style controls alongside public card fixtures.
// CR 105.2, 111.7-8, 115.1, 118.11, 121.2, 400.7, 508.3, 601-603,
// 608.2b/h, 614.6, 700.4 and 707.10. See https://magic.wizards.com/en/rules.
"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),CS=require("../core");
const pg=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8");
const read=new Function("CS",pg.slice(pg.indexOf("var printedFacts ="),pg.indexOf("function playerCardText("))+
  "\nreturn interactionReport")(CS);
let id=0;
const card=(type,oracle="",more={})=>CS.slimCard({name:"example "+(++id),id:"id-"+id,layout:"normal",
  type_line:type,oracle_text:oracle,mana_cost:"{2}",cmc:2,...more});
const ability=s=>card("Enchantment",s);
const spell=s=>card("Instant",s);
const body=(s="",type="Wizard",extra={})=>card("Creature "+String.fromCharCode(8212)+" "+type,s,extra);
const run=(a,b)=>read([a,b],null);
const facts=(a,b)=>run(a,b).evidence.filter(e=>e.from.id===a.id&&e.to.id===b.id);
function hit(a,b,event) {
  const link=facts(a,b).find(e=>e.flow?.event===event);
  assert.ok(link,[a.oracle,b.oracle,event].join("/"));
  assert.ok(link.source==="Type: "+a.frontType||a.oracle.split("\n").includes(link.source));
  assert.ok(b.oracle.split("\n").includes(link.target));
  assert.doesNotMatch(link.reason+link.condition,/[{}]|\bnull\b|undefined/);
  return link;
}
const absent=(a,b)=>assert.deepEqual(facts(a,b),[]);

test("cast, entry and copy require the right event and card type",()=>{
  const draw=ability("Whenever you cast an Aura, Equipment, or Vehicle spell, draw a card.");
  hit(card("Artifact \u2014 Equipment"),draw,"cast");
  absent(card("Artifact","Equipped creature gets +2/+0."),draw);
  absent(card("Artifact Land \u2014 Vehicle"),draw);
  const non=ability("Whenever you cast a noncreature spell, draw a card.");
  hit(spell("Draw two cards."),non,"cast");
  absent(card("Artifact Creature \u2014 Construct"),non);
  const castOrCopy=body("Magecraft \u2014 Whenever you cast or copy an instant or sorcery spell, create a Treasure token.");
  const copy=spell("Copy target instant or sorcery spell. You may choose new targets for the copy.");
  assert.deepEqual(facts(copy,castOrCopy).map(x=>x.flow.event),["cast","copy"]);
  assert.equal(run(copy,castOrCopy).edges.length,1);
  assert.match(hit(copy,castOrCopy,"copy").condition,/separate events/);
  absent(copy,ability("Whenever you cast a spell from your graveyard, draw a card."));
  const capped=ability("Whenever you cast an instant spell, draw a card. This ability triggers only once each turn.");
  const cappedHit=hit(copy,capped,"cast");
  assert.equal(cappedHit.flow.limit,"onceEachTurn");
  assert.match(cappedHit.condition,/once each turn/i);
  assert.equal(facts(copy,capped).length,1);
  absent(copy,ability(capped.oracle.replace("This ability triggers","Do this")));
});
test("printed mana, actual subtypes and abilities supply distinct conditions",()=>{
  const red=ability("Whenever you cast a red spell, you gain 2 life.");
  hit(body("","Wizard",{mana_cost:"{2}{R}"}),red,"cast");
  absent(body("{R}: This creature gains haste until end of turn.","Wizard",{color_identity:["R"]}),red);
  absent(body("Devoid","Eldrazi",{mana_cost:"{1}{R}"}),red);
  const defender=body("Whenever a creature you control with defender enters, draw a card.");
  hit(body("Defender"),defender,"enter");
  absent(body("Flying","Bird",{power:"0"}),defender);
  const land=body("Whenever you tap a Swamp for mana, add an additional {B}.");
  hit(card("Land \u2014 Swamp Mountain","",{mana_cost:""}),land,"mana");
  absent(card("Land","{T}: Add {B}.",{mana_cost:""}),land);
});
test("direct entry and a created token can both feed one printed ability",()=>{
  const creator=body("When this creature enters, create a 1/1 green Elf creature token.");
  const target=ability("Whenever another creature you control enters, you gain 2 life.");
  const pair=facts(creator,target);
  assert.equal(pair.length,2);
  assert.equal(run(creator,target).edges.length,1);
  assert.equal(pair[1].flow.origin,"create");
  const elf=ability("Whenever another nontoken Elf you control enters, draw a card.");
  absent(creator,elf);
  hit(body("","Elf"),elf,"enter");
  const gifts=spell("Destroy target permanent. Its controller creates a 3/3 green Elephant creature token.");
  absent(gifts,target);
  const other=ability("Whenever a creature an opponent controls enters, you gain 1 life.");
  assert.match(hit(gifts,other,"enter").condition,/opponent.*control/);
  hit(gifts,ability("Whenever another creature enters, you gain 2 life."),"enter");
  absent(creator,other);
  const attack=ability("Whenever a nontoken creature you control attacks, draw a card.");
  absent(spell("Create a 1/1 red Goblin creature token that's tapped and attacking."),attack);
  absent(body("Defender"),attack);
  hit(creator,attack,"attack");
});
test("sacrifice is distinct from death and payments precede resolution",()=>{
  const spellCost=spell("As an additional cost to cast this spell, sacrifice a creature.\nDraw two cards.");
  const dies=ability("Whenever a creature you control dies, each opponent sacrifices a creature of their choice.");
  const paid=hit(spellCost,dies,"die");
  assert.equal(paid.flow.origin,"cost");assert.match(paid.condition,/Exile instead/);
  const land=card("Land","{T}, Pay 1 life, Sacrifice this land: Draw a card.",{mana_cost:""});
  absent(land,dies);
  const sacrificed=body("Whenever a player sacrifices a permanent, this creature deals 1 damage to any target.");
  assert.match(hit(land,sacrificed,"sacrifice").condition,/pay 1 life.*exile/i);
  absent(spell("Mill three cards."),dies);
  absent(spellCost,body("Whenever another creature dies, or a creature card leaves your graveyard, draw a card."));
  absent(spellCost,body("When this creature dies, you lose 2 life."));
  const replacement=ability("If a card or token would be put into a graveyard from anywhere, exile it instead.");
  const draw=ability("Whenever a creature you control dies, draw a card.");
  assert.ok(run(replacement,draw).conflicts.some(e=>e.mechanic==="graveyard-exile"));
  assert.equal(run(replacement,sacrificed).conflicts.length,0);
});
test("individual events, groups and amounts differ",()=>{
  const draw=body("Whenever you draw a card, each opponent loses 1 life.");
  assert.equal(hit(spell("Draw two cards."),draw,"draw").flow.count,2);
  absent(spell("Put the top two cards of your library into your hand."),draw);
  const discard=body("Whenever you discard a card, create a Treasure token.");
  assert.equal(hit(spell("Draw two cards, then discard two cards."),discard,"discard").flow.count,2);
  absent(spell("Target opponent discards a card."),discard);
  const gain=body("Whenever you gain life, put a +1/+1 counter on this creature.");
  const life=hit(spell("You gain 3 life."),gain,"gain");
  assert.equal(life.flow.amount,3);assert.equal(life.flow.count,1);
  const counters=ability("Whenever one or more +1/+1 counters are put on a creature you control, draw a card.");
  const tap=card("Land","{2}{G}{W}, {T}: Put a +1/+1 counter on each creature you control.");
  assert.match(hit(tap,counters,"counter").condition,/per qualifying creature/);
  const feeder=body("Sacrifice a creature: Put a +1/+1 counter on this creature.");
  assert.equal(hit(feeder,counters,"counter").flow.subject,feeder.id);
  const brothers=body("Whenever you attack, for each opponent, create a 1/1 white Human creature token that's tapped and attacking that player or a planeswalker they control.");
  const payoff=ability("Whenever you create one or more creature tokens, draw a card.");
  const flow=hit(brothers,payoff,"token").flow;
  assert.equal(flow.batch,true);assert.equal(flow.count,null);assert.equal(flow.perOpponent,true);
});
test("an entry needs legal timing, target and zone",()=>{
  const revive=card("Sorcery","Return target creature card from your graveyard to the battlefield.");
  const mage=body("When this creature enters, copy target instant or sorcery spell. You may choose new targets for the copy.");
  absent(revive,mage);
  const draw=body("When this creature enters, draw a card.");
  assert.match(hit(revive,draw,"enterSelf").condition,/without casting/);
  absent(spell("Return target creature card from your graveyard to your hand."),draw);
  absent(revive,body("When this creature enters, if you cast it, draw a card."));
  const mana=body("{T}: Add {G}.");
  assert.match(hit(ability("{2}{W}{U}: Untap target creature."),mana,"untap").condition,/Summoning sickness/);
  absent(ability("{U}: Untap target creature."),body("Shroud\n{T}: Add {G}."));
});

test("spell and trigger costs and targets are kept separate",()=>{
  const payment="As an additional cost to cast this spell, pay X life.";
  const paid=hit(spell(payment+"\nDraw a card."),ability("Whenever you cast an instant spell, draw a card."),"cast");
  assert.equal(paid.flow.cost,payment);
  assert.ok(paid.condition.includes(payment));
  assert.doesNotMatch(paid.condition,/target/);
  const cost="As an additional cost to cast this spell, discard a card.";
  const discard=hit(spell(cost+"\nDraw two cards."),ability("Whenever you cast an instant spell, you gain 1 life."),"cast");
  assert.ok(discard.condition.includes(cost));
  const draw=hit(spell("Draw two cards."),ability("Whenever you draw a card, you gain 2 life."),"draw");
  assert.match(draw.condition,/2 draws/);
});

test("an attack with no matching teammate supplies no shared-type bonus",()=>{
  const aura=ability("Whenever a creature you control attacks, it gets +1/+0 until end of turn for each other attacking creature that shares a creature type with it.");
  const solo=body("","Beast"), second=body("","Beast Warrior"), other=body("","Scout");
  absent(solo,aura);
  assert.equal(read([solo,other,aura]).edges.length,0);
  const link=read([solo,other,aura,second]).evidence.find(e=>e.from===solo);
  assert.match(link.condition,/when the trigger resolves/);
  assert.ok(link.condition.includes(second.name));
});
test("recurring token entries remain separate from the original body",()=>{
  const payoff=body("Whenever another creature you control enters, you gain 1 life.");
  for(const [trigger,cue] of [["Whenever this creature enters or attacks",/declare/],
    ["At the beginning of each upkeep",/each upkeep/],["At the beginning of your end step",/your end step/]]){
    const maker=body(trigger+", create two 1/1 red Goblin creature tokens.");
    const links=facts(maker,payoff);
    assert.equal(links.length,2);
    assert.ok(links.some(e=>e.flow?.origin==="create"&&e.flow.count===2&&cue.test(e.condition)));
    assert.ok(links.some(e=>e.source.startsWith("Type: ")));
    absent({...maker,oracle:maker.oracle.replace("create","an opponent creates")},ability("Whenever a Goblin you control enters, draw a card."));
  }
});

test("activation, discard and draw trigger order",()=>{
  const seek=ability("Whenever you draw your second card each turn, you gain 1 life.");
  const loot=body("{1}, {T}: Draw a card, then discard a card.");
  const first=hit(loot,seek,"draw");
  assert.match(first.condition,/haste/);
  assert.match(first.condition,/Finish discarding/);
  const paid=hit(body("{1}, {T}, Discard a card: Draw a card."),seek,"draw");
  assert.match(paid.condition,/discard a card to activate/i);
  assert.doesNotMatch(paid.condition,/Finish discarding/);
});
