"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = p => fs.readFileSync(__dirname + "/" + p, "utf8");
const page=read("../index.html");
const code=page.slice(page.indexOf("var printedFacts ="),page.indexOf("function playerCardText("));
const anchor="function base(mechanic,";
assert.equal(code.split(anchor).length,2);
const patched=code.replace(anchor,"return rows;\n"+anchor);
const extract=new Function("CS",patched+"\nreturn [zoneEvents,interactionReport];");
const [zone,rows]=extract({nameKey:s=>s.toLowerCase()});
const fix = f => JSON.parse(read("fixtures/scryfall_" + f + ".json"));
const fixtures = [].concat(fix("zimone_recs").data,fix("search_all_p2").data,
  fix("2026-11-20_decks").speed,fix("2026-11-30_decks").decks.sidisi.cards,
  fix("2026-12-01_c44").decks.sythis.cards);
function card(name) {
  const r = fixtures.find(s=>s.name===name);
  return Object.freeze({id:r.id,name,layout:r.layout||"normal",frontType:r.type_line,
    oracle:r.oracle_text,manaCost:r.mana_cost,cmc:r.cmc});
}
const [kit,kill,flash,end,raise,draw,hand] = ["Displacer Kitten","Ravenous Chupacabra",
  "Ephemerate","Conjurer's Closet","Reanimate","Spirited Companion","Eternal Witness"].map(card);
function events(...cards) {
  const out=[];
  zone(rows(cards), (r,e)=>{
    assert.equal(r.card,cards[0]);
    assert.ok(r.card.oracle.split("\n").includes(e.proof));
    assert.equal(e.controller,"you");
    assert.equal(e.event,"enterSelf");
    assert.doesNotMatch(e.timing,/[^\x20-\x7E]|[{}]/);
    out.push(e);
  });
  return out;
}
function event(a,b) {
  const list=events(a,b);
  assert.equal(list.length,1);
  assert.equal(list[0].subject.card,b);
  return list[0];
}
test("public blink targets preserve exact proof and timing",()=>{
  assert.equal(events(kit,kill,hand,draw).length,3);
  const k=event(kit,kill);
  assert.equal(k.origin,"blink");
  assert.equal(k.zone,"exile");
  assert.match(k.timing,/cast a noncreature spell.*own and control.*immediately/);
  assert.match(event(end,draw).timing,/your end step/);
  assert.match(event(flash,hand).timing,/white/);
});
test("graveyard return retains the life loss and mana value restriction",()=>{
  const r=event(raise,kill);
  assert.equal(r.origin,"reanimate");
  assert.equal(r.zone,"graveyard");
  assert.match(r.timing,/black.*graveyard.*without casting.*life equal to its mana value/);
  const cap={...raise,oracle:"Return target creature card with mana value 3 or less from your graveyard to the battlefield tapped."};
  assert.match(event(cap,hand).timing,/3 or less.*tapped/);
  for (const cmc of [4,null,undefined,NaN,"1"]) assert.deepEqual(events(cap,{...kill,cmc}),[]);
  const source={...kit,oracle:"When this creature enters, you may return target creature card from your graveyard to the battlefield."};
  assert.match(event(source,draw).timing,/enter under your control/);
  assert.deepEqual(events(source),[]);
});
test("a cast, different name, copy, delayed return or token cannot stand in",()=>{
  for(const subject of ["Argus","Argus, the First"])
    event(kit,{...draw,name:"Argus, the First",oracle:"When "+subject+" enters, draw a card."});
  for(const oracle of ["When this creature enters, if you cast it, draw a card.",
      "When you cast this spell, draw a card.","When another creature enters, draw a card.",
      "When Zeno enters, draw a card.","As this creature enters, choose a color.",
      "When this creature is turned face up, draw a card.","When this creature dies, draw a card.",
      "When this creature enters, draw a card.\nThis ability triggers only once each turn."])
    assert.deepEqual(events(kit,{...draw,oracle}),[]);
  for (const extra of [{layout:"transform"},{frontType:"Token Creature"},{copies:0},
      {frontType:"Land Creature"},{frontType:"Artifact"},{oracle:"Protection from blue\n"+draw.oracle},
      {oracle:"Shroud\n"+draw.oracle}]) assert.deepEqual(events(kit,{...draw,...extra}),[]);
  event(kit,{...draw,oracle:"Hexproof\n"+draw.oracle});
  for(const oracle of ["Exile target creature you control. Return it to the battlefield at the beginning of the next end step.",
      "Return target creature card from your graveyard to your hand.",
      "Return target Elf creature card from your graveyard to the battlefield.",
      "Exile target creature an opponent controls, then return it to the battlefield under your control.",
      "As an additional cost to cast this spell, discard a card.\n"+flash.oracle,
      "Create a token that's a copy of target creature you control."])
    assert.deepEqual(events({...flash,oracle},draw),[]);
});
