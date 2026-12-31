"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),CS=require("../core.js");
const raw=(name,layout,type,cost,cmc,extra={})=>({id:name,name,layout,type_line:type,mana_cost:cost,cmc,oracle_text:"",keywords:[],...extra});
const face=(name,type,cost)=>({name,type_line:type,mana_cost:cost,oracle_text:""});
const facts=c=>CS.cardManaFacts(CS.slimCard(c));
test("X is printed outside-stack value, not payment; repeated symbols don't add card copies",()=>{
 const f=facts(raw("X","normal","Sorcery","{X}{X}{G}",1));
 assert.equal(f.printedManaValue,1);assert.equal(f.variable,true);
 assert.equal(f.modes[0].cost,"{X}{X}{G}");assert.equal(f.modes[0].variable,true);
});
test("split aggregate MV preserved, separate literal half costs",()=>{
 const f=facts(raw("Two // Halves","split","Instant // Sorcery","{U} // {2}{R}",4,{card_faces:[face("Two","Instant","{U}"),face("Halves","Sorcery","{2}{R}")]}));
 assert.equal(f.printedManaValue,4);assert.deepEqual(f.modes.map(x=>x.cost),["{U}","{2}{R}"]);assert(f.alternateLayout);
});
test("Adventure and modal DFC show actual separate type and cost from source, no duplicate curve",()=>{
 const adv=raw("Body // Story","adventure","Creature — Elf","{3}{G}",4,{card_faces:[face("Body","Creature — Elf","{3}{G}"),face("Story","Instant — Adventure","{X}{U}")]});
 const modal=raw("Spell // Land","modal_dfc","Sorcery // Land",undefined,2,{card_faces:[face("Spell","Sorcery","{1}{G}"),face("Land","Land","")]});
 const f=facts(adv),m=facts(modal);
 assert.equal(f.modes[1].variable,true);assert.equal(m.modes[1].kind,"land");assert.equal(m.modes[1].costStatus,"no_cost");
 const leader=CS.slimCard(raw("Leader","normal","Legendary Creature","{G}",1));
 const v=CS.deckManaVisuals([leader,CS.slimCard(adv),CS.slimCard(modal)],{commanders:["Leader"],colors:["G","U"]});
 assert.equal(v.curve.reduce((s,n)=>s+n,0),2);assert.equal(v.manaContext.variable,1);assert.equal(v.manaContext.alternateLayout,2);
});
test("transform back printed no-cost distinct from front MV and normal cast form",()=>{
 const f=facts(raw("Front // Back","transform","Creature // Enchantment",undefined,3,{keywords:["Disturb"],card_faces:[face("Front","Creature","{2}{W}"),face("Back","Enchantment","")]}));
 assert.equal(f.printedManaValue,3);assert.equal(f.modes[1].kind,"transformed");assert.equal(f.modes[1].costStatus,"no_cost");assert.deepEqual(f.mechanics,["disturb"]);
});
test("missing metadata never becomes zero or no cost; old cache can't reconstruct lost face",()=>{
 const f=CS.cardManaFacts({name:"Old",layout:"modal_dfc",frontType:"Sorcery",manaCost:"{X}{G}",cmc:1});
 assert.equal(f.modes.length,1);assert(f.limited);assert(f.variable);
 const missing=facts(raw("Missing","normal","Creature",undefined,null));
 assert.equal(missing.printedManaValue,null);assert.equal(missing.modes[0].costStatus,"unknown");
 assert.equal(CS.cardManaFacts({name:"Old",layout:"normal",frontType:"Creature",manaCost:"",cmc:0}).modes[0].costStatus,"unknown");
 const no=facts(raw("Empty","normal","Creature","",0));assert.equal(no.modes[0].costStatus,"no_cost");
});
test("listed casting-cost keywords do not parse paid costs or mutate printed value",()=>{
 const f=facts(raw("Prototype","normal","Artifact Creature","{7}",7,{keywords:["Prototype","Flying","Kicker"]}));
 assert.equal(f.printedManaValue,7);assert.equal(f.modes.length,1);assert.deepEqual(f.mechanics,["kicker","prototype"]);
});
test("unsupported layouts report literal metadata uncertainty, no alternate cast claim",()=>{
 const f=facts(raw("Inset","prepare","Creature","{2}",2,{card_faces:[face("Inset","Creature","{2}"),face("Other","Instant","{U}")]}));
 assert.equal(f.modes.length,1);assert.equal(f.modes[0].kind,"unknown");assert(f.limited);assert(!f.alternateLayout);
});
