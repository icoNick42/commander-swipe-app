"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),CS=require("../core.js");
const card=(name,frontType,cmc,extra={})=>({name,frontType,typeLine:frontType,cmc,colorIdentity:["W"],...extra});
const zero=card("Zero","Land — Plains",0),free=card("X","Sorcery",0,{manaCost:"{X}"}),
  low=card("Low","Instant",2),high=card("High","Creature",25),unknown=card("Unknown","Artifact",null),
  mixed=card("Mixed","Artifact Creature - Construct",3),back=card("Back","Creature // Land",2),
  unrelatedSubtype=card("Subtype","Creature - Artifact",2);
const f=(s,types=[],manaMin=0,manaMax=null)=>CS.passesFilters(s,{types,manaMin,manaMax,maxPrice:0,price:0,owned:new Set(),style:"flash"});
test("All and selected types are one OR state, canonical and front-face only",()=>{
 assert.deepEqual(CS.normalizeTypes([...CS.TYPES,"land","unknown"]),[]);
 assert.deepEqual(CS.normalizeTypes(["land","creature","land","unknown"]),["creature","land"]);
 assert.equal(f(mixed,["creature","instant"]),true);
 assert.equal(f(low,["creature","instant"]),true);
 assert.equal(f(high,["instant"]),false);
 assert.equal(f(back,["land"]),false);
 assert.equal(f(unrelatedSubtype,["artifact"]),false);
});
test("mana value range includes zero/land/X, high values, unknown only unbounded",()=>{
 assert.equal(f(zero,[],0,0),true);assert.equal(f(free,[],0,0),true);
 assert.equal(f(low,[],0,0),false);assert.equal(f(high,[],6,null),true);
 assert.equal(f(high,[],0,20),false);assert.equal(f(high),true);
 assert.equal(f(unknown),true);assert.equal(f(unknown,[],0,20),false);
 assert.equal(f(mixed,["artifact"],2,3),true);assert.equal(f(mixed,["instant"],2,3),false);
});
test("legacy malformed range cannot create silent contradiction; no price/owned/session-preset filtering",()=>{
 assert.deepEqual(CS.manaValueRange(9,2),{min:0,max:null});
 assert.deepEqual(CS.manaValueRange(-1,"3"),{min:0,max:null});
 assert.equal(f(high),true);
 const s=CS.loadSettings({get:()=>({v:1,hideGameChangers:false,maxPrice:1,types:["artifact","artifact","land"]})});
 assert.deepEqual(s.types,["artifact","land"]);
 assert.equal(s.maxPrice,1); // compatibility, still inert
 assert.equal(CS.passesFilters(mixed,s),true);
});
test("GC and deck color safety remain independent of mana range/type",()=>{
 assert.equal(CS.passesFilters({...low,gameChanger:true},{hideGameChangers:true,types:["instant"],manaMax:3}),false);
 assert.equal(CS.passesFilters({...low,colorIdentity:["B"]},{deckColors:["W"],types:["instant"],manaMax:3}),false);
});
