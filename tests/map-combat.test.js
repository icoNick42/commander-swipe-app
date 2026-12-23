// Public Klingon Fury list. Printed stats supplement only the matching Worf
// printing. CR 510.4 (two hits), 611.2a (until end of turn), 702.4b (double
// strike), 704.6c and 903.10a (21 from the same designated commander).
"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), CS=require("../core.js");
const src=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
const report=new Function("CS",src.slice(src.indexOf("var printedFacts ="),src.indexOf("function playerCardText("))+"\nreturn interactionReport;")(CS);
const stock=require("./fixtures/manafold_precons_c80.json").decks.find(d=>d.name==="Klingon Fury");
const {printed}=require("./fixtures/map-combat.json");
const deck=stock.cards.map(({card})=>CS.slimCard(card.id===printed.id?{...card,...printed}:card));
const [worf]=deck;
const find=name=>deck.find(c=>c.name===name);
const targ=find("Gnarling Targ"), heritage=find("Duelist's Heritage");
const own=find("Own the Day"), world=find("World at War");
const route=(cards,leader)=>report(cards,leader).paths.filter(p=>p.id==="double-combat");

test("a single commander clearing 21 needs the same player and two unblocked combats",()=>{
  assert.equal(worf.id,printed.id);
  const [p]=route(deck,worf);
  assert.equal(p.kind,"win");
  assert.deepEqual(p.steps.map(s=>s.card.id),[worf.id,targ.id,heritage.id,own.id]);
  assert.deepEqual(p.steps[3].options.map(o=>o.card.id).sort(),[own.id,world.id].sort());
  assert.match(p.need,/three generic plus two red/);
  assert.match(p.outcome,/5 power deal 10.*7 add 14.*24.*21/);
  assert.match(p.risk,/no blocks.*prevention/);
  assert.match(p.steps[3].action,/same player/);
  const five={...worf,power:5};
  const [early]=route([five,targ,heritage,world],five);
  assert.match(early.outcome,/14.*next hit at 9.*23.*No fourth hit/);
  assert.doesNotMatch(early.outcome,/32/);
  for(const spell of [own,world]){
    const found=route([spell,worf,targ,heritage],{base:worf});
    assert.equal(found.length,1);
    assert.equal(found[0].steps[3].card.id,spell.id);
  }
});

test("missing power, off-tribe body or a different commander cannot claim the route",()=>{
  const rejected=(changes,leader=worf)=>route([{...worf,...changes},targ,heritage,world],leader).length===0;
  assert.ok(rejected({power:null}));
  assert.ok(rejected({power:2})); // 2 * 4 + 2 * 6 = 20
  assert.ok(rejected({frontType:"Legendary Creature - Officer"}));
  assert.ok(rejected({oracle:worf.oracle+"\nShroud"}));
  assert.ok(rejected({colorIdentity:["R"]}));
  assert.ok(rejected({},targ));
  assert.ok(rejected({},{...worf,id:"different-printing"}));
  assert.ok(rejected({},null));
  assert.equal(route([worf,targ,heritage],worf).length,0);
  assert.equal(route([worf,heritage,world],worf).length,0);
  assert.equal(route([worf,targ,world],worf).length,0);
  assert.equal(route([worf,targ,heritage,{...own,copies:0}],worf).length,0);
  assert.equal(route([worf,targ,heritage,{...own,oracle:own.oracle.replace("Untap","Tap")}],worf).length,0);
  assert.equal(route([worf,targ,{...heritage,oracle:heritage.oracle.replace("turn","combat")},world],worf).length,0);
  assert.equal(route([worf,{...targ,oracle:targ.oracle.replace("Klingons and Warriors","Elves")},heritage,world],worf).length,0);
});
