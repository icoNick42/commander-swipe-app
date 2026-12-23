"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const page=require("node:fs").readFileSync(__dirname+"/../index.html","utf8");
const code=page.slice(page.indexOf("var printedFacts ="),page.indexOf("function playerCardText("));
const [run,report]=new Function("CS",code+"\nreturn [persistOnce,interactionReport];")(require("../core"));
const fixtures = require("./fixtures/map-life.json").cards;
const [v,s,z,t,r] = ["Viscera Seer","Solemnity","Zulaport Cutthroat","Torpor Orb","Rest in Peace"].map(name=>{
 const a=fixtures.find(a=>a.name===name);
 return {id:a.id,name,layout:a.layout,frontType:a.type_line,oracle:a.oracle_text,manaCost:a.mana_cost,cmc:a.cmc};
});
// https://api.scryfall.com/cards/a844d537-df73-422d-a154-f1c6b92d0469
const f={id:"a844d537-df73-422d-a154-f1c6b92d0469",name:"Kitchen Finks",frontType:"Creature "+String.fromCharCode(8212)+" Ouphe",
  layout:"normal",power:3,toughness:2,cmc:3,manaCost:"{1}{G/W}{G/W}",
  oracle:"When this creature enters, you gain 2 life.\nPersist (When this creature dies, if it had no -1/-1 counters on it, return it to the battlefield under its owner's control with a -1/-1 counter on it.)"};
const routes=(...cards)=>report(cards).paths.filter(p=>p.id.startsWith("persist-"));
const cycle=(args={})=>run({life:2,lock:true,minus:0,...args});
const log=c=>c.events.map(e=>e.event+(e.amount??"")).join(" ");
test("exact public abilities support play and only conditionally a win",()=>{
  assert.deepEqual(routes(v,s,f).map(p=>[p.kind,p.steps.length]),[["play",3]]);
  assert.deepEqual(routes(v,s,f,z).map(p=>[p.kind,p.steps.length]),[["win",4],["play",3]]);
  assert.equal(cycle().repeat,true);
  assert.equal(cycle({minus:null}).repeat,false);
  assert.equal(log(cycle()),"sacrifice death persist enter0 gain2 scry1");
  assert.equal(log(cycle({drain:true})),"sacrifice death persist enter0 gain2 eachOpponentLoses1 gain1 scry1");
  for(const p of routes(v,s,f,z,t,r)){
    assert.equal(p.gates.length,2);
    assert.equal(p.gates[0].from,t);
    assert.match(p.gates[0].reason,/Only the entry/);
    assert.equal(p.gates[1].from,r);
    assert.match(p.gates[1].reason,/Scry once/);
    for(const step of p.steps) assert.equal(step.proof,step.card.oracle);
  }
});
test("entry suppression leaves death, drain, return and scry intact",()=>{
  const x=cycle({noEntry:true,drain:true});
  assert.equal(x.repeat,true);
  assert.equal(log(x),"sacrifice death persist enter0 eachOpponentLoses1 gain1 scry1");
  assert.equal(log(cycle({noEntry:true})),"sacrifice death persist enter0 scry1");
});
test("graveyard substitution keeps the paid activation only",()=>{
  assert.equal(log(cycle({exile:true,drain:true})),"sacrifice exile scry1");
  assert.equal(cycle({exile:true}).repeat,false);
  assert.equal(log(cycle({drain:true,noDeath:true})),"sacrifice death scry1");
  assert.equal(log(cycle({drain:true,noReturn:true})),"sacrifice death persist eachOpponentLoses1 gain1 scry1");
  assert.equal(log(cycle({drain:true,noLife:true})),"sacrifice death persist enter0 eachOpponentLoses1 scry1");
  assert.equal(log(cycle({noActivate:true})),"");
});
test("without prevention only the first unmarked death returns",()=>{
  const a=cycle({lock:false});
  assert.equal(log(a),"sacrifice death persist enter1 gain2 scry1");
  assert.equal(a.repeat,false);
  for (const lock of [false,true]) {
    const b=cycle({lock,minus:a.minus,drain:true});
    assert.equal(log(b),"sacrifice death eachOpponentLoses1 gain1 scry1");
    assert.equal(b.repeat,false);
  }
});
test("missing or modified pieces abstain",()=>{
  for(const cards of [[v,s,z],[v,f,z],[f,s,z],[v,s,{...f,copies:0}],
      [v,s,{...f,oracle:f.oracle.replace("Persist","Undying")}],
      [v,s,{...f,oracle:f.oracle.replace("you gain","if you cast it, you gain")}],
      [f,s,{...v,oracle:"{T}, "+v.oracle}]]) assert.deepEqual(routes(...cards),[]);
  assert.equal(routes(f,s,v,{...z,oracle:z.oracle.replace("each opponent","target opponent")}).length,1);
  assert.equal(routes({...f,name:"Synthetic",oracle:"Persist\nWhen this creature enters, you gain 3 life."},s,v).length,1);
});
