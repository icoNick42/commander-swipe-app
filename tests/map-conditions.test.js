// Synthetic minimal Oracle-style controls alongside public card fixtures.
// CR 109.2, 115.1, 118.11, 119.4, 121.2, 601.2, 603.2, 603.10a,
// 608.2b/h, 614.6, 700.4, 701.8-9 and 702.174. See https://magic.wizards.com/en/rules.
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

test("spell target, ability target, creature card and creature spell are distinct",()=>{
  const b=ability("Whenever you cast an instant or sorcery spell that targets a creature, put a +1/+1 counter on target creature you control.");
  const link=hit(spell("Put a +1/+1 counter on target creature you control."),b,"cast");
  assert.equal(link.flow.creatureTarget,true);
  assert.equal(link.flow.resultTargets,true);
  for(const effect of ["Destroy all creatures.","Counter target creature spell.",
    "Put target creature card from a graveyard onto the battlefield under your control.",
    "Return target creature card from your graveyard to your hand.","Target player sacrifices a creature."])
    absent(spell(effect),b);
  const c=ability("Whenever you cast a creature spell, you gain 1 life.");
  for(const rules of ["When this creature enters, destroy target creature.","{T}: Tap target creature."]){
    const cast=hit(body(rules),c,"cast");
    assert.equal(cast.flow.sourceTargets,false);
    assert.doesNotMatch(cast.condition,/target/);
  }
  hit(body("As an additional cost to cast green permanent spells, you may pay 2 life."),c,"cast");
});
test("printed eligibility, scope and frequency are separate",()=>{
  const payoff=ability("Whenever one or more creatures you control with mana value 3 or less enter, draw a card. This ability triggers only once each turn.");
  const limit=hit(body(),payoff,"enter");
  assert.deepEqual(limit.flow.valueRule,{bound:3,direction:"less"});
  assert.equal(limit.flow.limit,"onceEachTurn");
  assert.equal(limit.flow.batch,true);
  assert.match(limit.condition,/must not have triggered/);
  absent(body("","Elf",{cmc:null}),payoff);
  absent(body("","Elf",{cmc:4}),payoff);
  const maker=body("Whenever this creature enters or attacks, create two 2/2 black Zombie creature tokens.","Giant",{cmc:6});
  const entry=hit(maker,payoff,"enter");
  assert.equal(entry.flow.object.value,0);
  assert.equal(entry.flow.count,2);
  assert.match(entry.condition,/token.*mana value 0/);
  assert.doesNotMatch(entry.condition,/separately/);
});
test("destruction checks controller, simultaneity and survival",()=>{
  const trigger=body("Whenever a creature an opponent controls dies, put a +1/+1 counter on this creature.");
  const kill=body("When this creature enters, destroy target nonartifact, nonblack creature.");
  const death=hit(kill,trigger,"die");
  assert.match(death.condition,/nonartifact, nonblack creature an opponent controls/);
  assert.match(death.condition,/Exile instead/);
  const all=spell("Destroy all creatures.");
  absent(all,trigger);
  absent(spell("Destroy target creature you control."),trigger);
  absent(spell("Exile target creature an opponent controls."),trigger);
  const watch=body("Whenever one or more other creatures die, draw a card. This ability triggers only once each turn.");
  const result=hit(all,watch,"die");
  assert.equal(result.flow.controllerRule,"either");
  assert.match(result.condition,/own death does not count/i);
  assert.doesNotMatch(result.condition,/opponent/);
  assert.equal(result.flow.limit,"onceEachTurn");
  assert.equal(result.flow.count,null);
});
test("payment choices survive a counter while a draw requires resolution",()=>{
  const watcher=body("Whenever you cycle or discard another card, you gain 1 life.");
  const draw=body("Whenever you draw a card, you gain 1 life.");
  const choice=spell("As an additional cost to cast this spell, sacrifice an artifact or discard a card.\nDraw two cards.");
  const paid=hit(choice,watcher,"discard");
  assert.equal(paid.flow.origin,"cost");
  assert.equal(paid.flow.choice,true);
  assert.match(paid.condition,/Choose the discard option/);
  assert.match(paid.condition,/Countering the spell/);
  const attack=hit(choice,draw,"draw");
  assert.ok(attack.flow.payment.includes("sacrifice an artifact or discard a card"));
  assert.equal(attack.flow.origin,"resolve");
  assert.equal(attack.flow.count,2);
  assert.match(attack.condition,/Resolve/);
  absent(spell("As an additional cost to cast this spell, sacrifice an artifact.\nDraw two cards."),watcher);
  absent(spell("Mill two cards."),watcher);
});
test("life loss distinguishes a cost, resolution, actual amount, and X",()=>{
  const loss=body("Whenever you lose life, draw that many cards.");
  const pay=body("Whenever you pay life, draw that many cards.");
  const x=spell("As an additional cost to cast this spell, pay X life.\nAll creatures get -X/-X until end of turn.");
  const l=hit(x,loss,"lose");
  assert.equal(l.flow.quantity,"X");
  assert.equal(l.flow.amount,null);
  assert.match(l.condition,/above zero.*Countering/);
  assert.match(l.reason,/per life/);
  const two=spell("You lose 2 life.");
  assert.equal(hit(two,loss,"lose").flow.amount,2);
  absent(two,pay);
  assert.equal(hit(x,pay,"lose").flow.paidOnly,true);
  const t=hit(spell("As an additional cost to cast this spell, discard a card or pay 3 life.\nDestroy target creature."),loss,"lose");
  assert.match(t.condition,/Choose the life payment/);
  assert.match(t.reason,/3 cards/);
  absent(spell("Target opponent loses 2 life."),loss);
});
test("gift, targeted opponent and self are separate actors",()=>{
  const them=ability("Whenever an opponent draws a card, that player loses 1 life.");
  const us=ability("Whenever you draw a card, you gain 1 life.");
  const gift=spell("Gift a card\nYou gain 2 life.");
  assert.match(hit(gift,them,"draw").condition,/promise.*does not target/);
  absent(gift,us);
  absent(spell("Draw two cards."),them);
  absent(spell("Target opponent draws a card."),us);
  const each=spell("Each player draws two cards.");
  assert.equal(hit(each,them,"draw").flow.controller,"opponent");
  assert.equal(hit(each,us,"draw").flow.controller,"you");
});
test("a discarded hand has no assumed size and a group trigger fires once",()=>{
  const source=card("Artifact","Discard your hand, Sacrifice this artifact: Add three mana of any one color. Activate only as an instant.");
  const watcher=ability("Whenever you discard one or more cards, create that many tapped 2/2 black Zombie creature tokens.");
  const payment=hit(source,watcher,"discard");
  assert.equal(payment.flow.count,null);
  assert.equal(payment.flow.batch,true);
  assert.match(payment.condition,/priority.*At least one/);
  assert.match(payment.reason,/per card discarded/);
  const gift=spell("Target opponent discards two cards.");
  absent(gift,watcher);
  assert.equal(hit(gift,body("Whenever an opponent discards a card, draw a card."),"discard").flow.count,2);
});
test("artifact loss and death require actual graveyard entry, token permission stays open",()=>{
  const from=card("Artifact","{T}, Sacrifice this artifact: Draw a card.");
  const a=ability("Whenever another creature or artifact you control is put into a graveyard from the battlefield, each opponent loses 1 life.");
  const b=ability("Whenever this creature or another creature or planeswalker you control dies, each opponent loses 1 life and you gain 1 life.");
  assert.match(hit(from,a,"grave").condition,/reach the graveyard/);
  absent(from,b);
  const outlet=card("Land","{T}, Sacrifice a creature: You gain 1 life.");
  const link=hit(outlet,b,"die");
  assert.equal(link.flow.other,false);
  assert.equal(link.flow.object.token,null);
  assert.doesNotMatch(link.condition,/other than the payoff/);
  const other=ability("Whenever another nontoken creature you control dies, you gain 1 life.");
  assert.ok(hit(outlet,other,"die").flow.requiresNontoken);
  absent(card("Land","{T}, Sacrifice a creature token: You gain 1 life."),other);
});

test("follow the drawing and discarding player across an ordered effect",()=>{
  const wheel=spell("Each player discards their hand, then draws seven cards.");
  const second=ability("Whenever an opponent draws their second card each turn, you draw a card.");
  const result=hit(wheel,second,"draw");
  assert.equal(result.flow.actorScope,"Each player");
  assert.equal(result.flow.controller,"opponent");
  assert.equal(result.flow.step,2);
  assert.equal(result.flow.limit,"secondDraw");
  assert.equal(result.flow.count,7);
  assert.match(result.condition,/opponent's second/);
  absent(spell("Draw two cards, then discard a card."),second);
  const them=ability("Whenever an opponent discards a card, you gain 1 life.");
  const us=ability("Whenever you discard a card, you gain 1 life.");
  const source=card("Land","{2}, {T}: Each player draws a card, then discards a card.");
  assert.equal(hit(source,them,"discard").flow.controller,"opponent");
  assert.equal(hit(source,us,"discard").flow.controller,"you");
  const after=ability("At the beginning of each end step, if an opponent discarded a card this turn, you draw a card and you lose 1 life.");
  const history=hit(wheel,after,"discard");
  assert.equal(history.flow.history,"each end step");
  assert.match(history.condition,/earlier this turn.*again on resolution/);
  absent(spell("Discard a card."),after);
});
test("typed discards require a proven restriction or the actual cycling card",()=>{
  const creature=ability("Whenever an opponent discards a creature card, draw a card.");
  const other=ability("Whenever an opponent discards a noncreature, nonland card, draw a card.");
  const hand=spell("Target opponent reveals their hand. You choose a noncreature, nonland card from it. That player discards that card.");
  assert.match(hit(hand,other,"discard").condition,/actually be discarded/);
  absent(hand,creature);
  absent(spell("Target opponent discards a card."),other);
  const mana=ability("Whenever you discard a land card, add {B}{B}.");
  const cycler=card("Land","Cycling {G} ({G}, Discard this card: Draw a card.)",{mana_cost:""});
  const proof=hit(cycler,mana,"discard");
  assert.equal(proof.flow.zone,"hand");
  assert.equal(proof.flow.discardType,"land");
  assert.equal(proof.flow.origin,"cost");
  assert.equal(hit(cycler,ability("Whenever you draw a card, you gain 1 life."),"draw").flow.origin,"activate");
  absent(cycler,ability("Whenever you discard a creature card, you gain 1 life."));
  absent(cycler,ability("Whenever an opponent discards a card, draw a card."));
});
test("optional costs stay with the trigger, distinct from payment to activate",()=>{
  const source=card("Artifact","{3}, {T}, Sacrifice this artifact: Draw three cards.");
  const pay=body("Whenever an artifact is put into a graveyard from the battlefield, you may pay {R}. If you do, draw a card.");
  const fact=hit(source,pay,"grave");
  assert.equal(fact.flow.triggerPayment,"{R}");
  assert.match(fact.flow.cost,/Sacrifice this artifact/);
  assert.match(fact.reason,/may pay red.*If you do/);
  assert.match(fact.condition,/pay as this trigger resolves/);
  const revive=ability("Whenever a nontoken creature is put into your graveyard from the battlefield, you may pay {4}. If you do, return that card to the battlefield.");
  const proof=hit(body("Sacrifice this creature: Scry 1."),revive,"grave");
  assert.equal(proof.flow.ownGrave,true);
  assert.match(proof.condition,/own it.*stay in the graveyard/);
  absent(source,revive);
  absent(spell("Mill three cards."),revive);
  absent(card("Artifact","Sacrifice a creature token: Draw a card."),revive);
});
test("first event, first trigger and taking an optional action are distinct",()=>{
  const first=ability("Whenever you discard one or more cards for the first time each turn, draw that many cards.");
  const result=hit(spell("Draw three cards, then discard two cards."),first,"discard");
  assert.equal(result.flow.batch,true);
  assert.equal(result.flow.limit,"firstEvent");
  const once=ability("Whenever you put one or more +1/+1 counters on a creature you control, you may draw that many cards. Do this only once each turn.");
  const source=body("{G}: Exile target card from a graveyard. If it was a creature card, put a +1/+1 counter on this creature and you gain 1 life.");
  const can=hit(source,once,"counter");
  assert.equal(can.flow.limit,"actionOnce");
  assert.match(can.condition,/creature card in a graveyard.*decline/);
  absent(card("Artifact","{T}: Put a charge counter on this artifact."),once);
});
test("a token batch under your control cannot satisfy opposing control",()=>{
  const make=spell("Create two tapped 1/1 white Spirit creature tokens with flying.");
  const one="Whenever one or more tokens your opponents control enter, for each of them, create a tapped token that's a copy of it. This ability triggers only once each turn.";
  const two="Whenever one or more tokens you control enter, each opponent loses 1 life and you gain 1 life.";
  const f=facts(make,body(one+"\n"+two));
  assert.equal(f.length,1);
  assert.equal(f[0].target,two);
  assert.equal(f[0].flow.batch,true);
  assert.equal(f[0].flow.count,2);
  assert.equal(f[0].flow.controller,"you");
});

test("history precedes the step and an unrestricted observer uses the actual player",()=>{
  const end=ability("At the beginning of your end step, if you drew a card this turn, you gain 1 life.");
  absent(ability("At the beginning of your end step, draw a card."),end);
  absent(ability("At the beginning of each end step, draw a card."),end);
  const early=hit(ability("At the beginning of your upkeep, draw a card."),end,"draw");
  assert.equal(early.flow.history,"your end step");
  const any=ability("Whenever a player draws their second card each turn, you gain 1 life.");
  const gift=hit(spell("Gift a card\nDraw a card."),any,"draw");
  assert.equal(gift.flow.controller,"opponent");
  assert.match(gift.condition,/opponent's second/);
  assert.doesNotMatch(gift.condition,/your second/);
  const bodyRemoval=body("When this creature enters, destroy target creature.");
  const a=hit(bodyRemoval,ability("Whenever a creature an opponent controls dies, draw a card."),"die");
  assert.match(a.condition,/enters, target a creature an opponent controls/);
});

test("alternative sacrifice types respect the actual observer",()=>{
  const spellCost=spell("As an additional cost to cast this spell, sacrifice an artifact or creature.\nDraw two cards.");
  const types=ability("Whenever this creature or another creature or artifact you control dies, you gain 1 life.");
  const dual=hit(spellCost,types,"die");
  assert.match(dual.condition,/Either type/);
  assert.deepEqual(dual.flow.costTypes,["artifact","creature"]);
  const single=hit(spellCost,ability("Whenever a creature you control dies, you gain 1 life."),"die");
  assert.doesNotMatch(single.condition,/Either type/);
  assert.match(single.condition,/Choose a creature/);
});
