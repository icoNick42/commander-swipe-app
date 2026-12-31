"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),CS=require("../core.js");
const raw=(name,type,cost,oracle="",opts={})=>({id:name,oracle_id:"id-"+name,name,layout:"normal",type_line:type,mana_cost:cost,cmc:type.includes("Land")?0:1,oracle_text:oracle,color_identity:["G","U"],keywords:[],...opts});
const slim=(...args)=>CS.slimCard(raw(...args));
const cmd=slim("Leader","Legendary Creature","{G}{U}");
const land=slim("Forest","Basic Land — Forest","","{T}: Add {G}.");
const island=slim("Island","Basic Land — Island","","{T}: Add {U}.");
const wastes=slim("Wastes","Basic Land","","{T}: Add {C}.");
const spell=slim("Out","Creature","{G}{G}");
const incoming=slim("In","Sorcery","{U}");
const neutral=slim("Neutral","Creature","{G}{G}");
const deck=[cmd,{...land,copies:32},{...island,copies:30},{...spell,copies:37}];
const opts={commanders:["Leader"],colors:["G","U"],total:100};
const run=(out,inc,d=deck)=>CS.whatOutManaTradeoffs(d,out,inc,opts);
test("land to spell subtracts exactly one copy and direct source; fixed symbols gain",()=>{
 const before=JSON.stringify(deck),f=run(land,incoming);
 assert.deepEqual(f.landCards,{before:62,after:61});
 assert.deepEqual(f.sources,[{color:"G",before:32,after:31}]);
 assert.deepEqual(f.pips,[{color:"U",before:0,after:1}]);
 assert.equal(JSON.stringify(deck),before);
});
test("spell to land increases count and explicit colorless; pip losses are per physical card",()=>{
 const f=run(spell,wastes);assert.deepEqual(f.landCards,{before:62,after:63});assert.deepEqual(f.sources,[{color:"C",before:0,after:1}]);assert.deepEqual(f.pips,[{color:"G",before:2,after:0}]);
});
test("land for land changes only direct recognized source rows, not total land",()=>{
 const dual=slim("Dual","Land — Forest Island","","");
 const f=run(island,dual);assert.equal(f.landCards,null);assert.deepEqual(f.sources,[{color:"G",before:32,after:33}]);assert.deepEqual(f.pips,[]);
});
test("equal fixed symbols, no land change: neutral, no new rows",()=>{
 const f=run(spell,neutral);assert.equal(f.landCards,null);assert.equal(f.landStatus,"known");assert.equal(f.sourceStatus,"none");assert.deepEqual(f.pips,[]);
});
test("restricted source counts only recognized commander colors or explicit colorless",()=>{
 const mult=slim("Multi","Land","","{T}: Add one mana of any color.");
 const f=run(island,mult);assert.deepEqual(f.sources,[{color:"G",before:32,after:33}]);
 const filter=slim("Filter","Land","","{1}, {T}: Add {G}{G}.");
 assert.deepEqual(run(island,filter).sources,[{color:"U",before:30,after:29}]);
});
test("missing land text blocks whole-library source changes, but not proved land count",()=>{
 const altered=deck.map(c=>c.name==="Forest"?{...c,rulesTextKnown:false}:c);
 const f=run(island,incoming,altered);assert.deepEqual(f.landCards,{before:62,after:61});assert.equal(f.sourceStatus,"unknown");assert.deepEqual(f.sources,[]);
});
test("variable, hybrid, alternate or missing printed cost are unavailable, not zero",()=>{
 const cases=[slim("X","Sorcery","{X}{G}"),slim("Hybrid","Instant","{G/U}"),slim("Missing","Creature",undefined),slim("Modal","Creature // Land",undefined,"",{layout:"modal_dfc",card_faces:[{name:"Modal",type_line:"Creature",mana_cost:"{G}"},{name:"Land",type_line:"Land",mana_cost:""}]})];
 for(const c of cases){const f=run(spell,c);assert.equal(f.pipStatus,"unknown");assert.deepEqual(f.pips,[]);}
});
test("incomplete deck, ambiguous outgoing or absent type: no invented absolute count",()=>{
 assert.equal(run(land,incoming,deck.slice(0,-1)).landStatus,"unknown");
 assert.equal(run(land,incoming,[...deck,{...land,copies:1}]).landStatus,"unknown");
 const c={...incoming,frontType:"",typeLine:""};assert.equal(run(land,c).landStatus,"unknown");
});
test("actual single-commander API scalar is accepted just like team array",()=>{
 assert.deepEqual(CS.whatOutManaTradeoffs(deck,land,incoming,{...opts,commanders:"Leader"}),run(land,incoming));
});
