"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../core.js");

const source = "{T}: Add one mana of any color in your commander's color identity.";
const leader = {id:"a", name:"A", type_line:"Legendary Creature", color_identity:[], oracle_text:"Vigilance"};
function identity(cards) {
  const [base,partner] = cards.map(CS.slimCard);
  const team = partner ? {base,partner,colorIdentity:CS.teamColors([base,partner])} : base;
  return CS.offerIdentity(team, cards.map(card => ({card})));
}
const empty = identity([leader]);
const rock = CS.slimCard({name:"Mana rock",id:"r",type_line:"Artifact",layout:"normal",oracle_text:source,cmc:2,mana_cost:"{2}"});
const land = {...rock, name:"Source", id:"t", manaCost:"", cmc:0, typeLine:"Land",frontType:"Land"};
const ok = (s,opts=empty) => CS.passesFilters(s,opts);

test("a known empty identity makes a stand-alone commander-color tap unavailable", () => {
  assert.equal(ok(land),false);
  assert.equal(ok(rock),false);
  assert.equal(ok({...land,oracle:"This land enters tapped.\n"+source+" When that mana is spent to cast a creature spell that shares a creature type with your commander, scry 1."}),false);
  assert.equal(ok({...rock,name:"Different printing",id:"elsewhere"}),false);
  assert.equal(ok(rock,{deckColors:[]}),true);
  assert.equal(ok(rock,{...empty,deckColors:["G"]}),true);
});
test("a second independent job, colorless output, colored output and alternate faces survive", () => {
  for (const oracle of ["{T}: Add {C}.","{T}: Add one mana of any color.",source+"\nSacrifice this artifact: Draw a card.","{T}: Add {C}.\n"+source,"{T}: Add one mana of any color that a land an opponent controls could produce."])
    assert.ok(ok({...rock,oracle}),oracle);
  assert.ok(ok({...land,layout:"transform"}));
  assert.ok(ok({...land,frontType:"Land — Island"}));
  assert.ok(ok({...rock,layout:"modal_dfc"}));
  assert.ok(ok({...rock,oracle:""}));
});
test("use the actual team, preserving pregame color choices and incomplete imports", () => {
  const choose = {...leader,id:"b",oracle_text:"If B is your commander, choose a color before the game begins."};
  for (const cards of [[choose],[leader,choose],[{...leader,oracle_text:"  "}],[leader,{...leader,id:"c",color_identity:["U"]}],[{...leader,color_identity:["R"]}],[{...leader,color_identity:null}],[{...leader,oracle_text:undefined}]])
    assert.ok(ok(rock,identity(cards)));
  for (const matched of [undefined,[],[null],[{card:leader,line:{side:true}}],[{card:{...leader,id:"other"}}]])
    assert.ok(ok(rock,CS.offerIdentity(CS.slimCard(leader),matched)));
});
test("eligibility is reversible and preserves saved decisions and order", () => {
  const cards=[{id:"x"},rock,{id:"y"},land,{id:"z"}],state={decisions:{z:"skip"}};
  const info=Object.fromEntries(cards.map(c=>[c.id,c]));
  const context={cards,state,info},snapshot=JSON.stringify(context);
  const next=s=>CS.nextCards({cards},state,s,info,10).map(c=>c.id);
  assert.deepEqual(next(empty),["x","y"]);
  assert.deepEqual(next(identity([{...leader,color_identity:["R"]}])),["x","r","y","t"]);
  assert.equal(JSON.stringify(context),snapshot);
});
