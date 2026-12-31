// Read-only mana facts: fixed vs alternate colored symbols, direct sources, front library and local seven.
"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),CS=require("../core.js");
const card=(name,cost,cmc,frontType,opts={})=>({id:name,name,manaCost:cost,cmc,frontType,typeLine:frontType,oracle:"",text:"",copies:1,...opts});
const commander=card("Leader","{1}{G}{R}",3,"Legendary Creature");
const plain=[
 card("Fixed","{W}{W}{C}{X}",3,"Creature"),
 card("Hybrid","{G/U}{2/W}{B/P}{R/G/P}",5,"Sorcery"),
 card("Split","{U} // {R}{R}",3,"Instant // Instant",{layout:"split",faces:[{manaCost:"{U}"},{manaCost:"{R}{R}"}]}),
 card("Adventure","{1}{G} // {W}",2,"Creature",{layout:"adventure"}),
 card("Modal","{X}{B}",1,"Sorcery",{layout:"modal_dfc",typeLine:"Sorcery // Land"}),
 card("Signet","{2}",2,"Artifact",{oracle:"{T}: Add one mana of any color in your commander's color identity."}),
 card("Mana creature","{G}",1,"Creature",{oracle:"{T}: Add {G}."}),
 card("Conditional rock","{2}",2,"Artifact",{oracle:"{T}: Add {U}. Activate only during your turn."}),
 card("Treasure maker","{1}{R}",2,"Sorcery",{oracle:'Create a Treasure token. (It\'s an artifact with "{T}, Sacrifice this artifact: Add one mana of any color.")'}),
 card("Meteorite maker","{3}{R}{G}",5,"Creature",{oracle:'Create a colorless Meteorite artifact token with "{T}: Add one mana of any color."'}),
 card("Zero","",0,"Sorcery"),
 card("Dual","",0,"Land — Forest Island"),
 card("Filter","",0,"Land",{oracle:"{1}, {T}: Add {R}{R}."}),
 card("Wastes","",0,"Basic Land"),
 card("Forest","",0,"Basic Land",{copies:3})
];
test("library curve and demand exclude command zone; direct lands and other tap cards are counts, not availability",()=>{
 const v=CS.deckManaVisuals([commander,...plain],{commanders:[commander.name],colors:["G","R","U","B","W"]});
 assert(v.ok);assert.equal(v.complete,false);assert.equal(v.library,17);assert.equal(v.lands,6);assert.equal(v.modal,1);assert.equal(v.spells,11);assert.equal(v.curve.reduce((s,n)=>s+n,0),11);assert.equal(v.curve[0],1);assert.equal(v.curve[3],2);assert.equal(v.curve[5],2);assert.equal(v.otherLands,1);
 const rows=Object.fromEntries(v.rows.map(r=>[r.color,r]));
 assert.deepEqual(rows.W,{color:"W",printed:2,choice:1,sources:0,otherSources:1});
 assert.deepEqual(rows.U,{color:"U",printed:1,choice:1,sources:1,otherSources:1});
 assert.deepEqual(rows.B,{color:"B",printed:1,choice:1,sources:0,otherSources:1});
 assert.deepEqual(rows.R,{color:"R",printed:4,choice:1,sources:0,otherSources:1});
 assert.deepEqual(rows.G,{color:"G",printed:3,choice:2,sources:4,otherSources:2});
 assert.deepEqual(rows.C,{color:"C",printed:1,choice:0,sources:1,otherSources:0});
 assert.equal(v.leaders[0].name,commander.name);
 assert.deepEqual(CS.sampleLibrarySeven(v,()=>0),[]);
});
test("resolved 100-card list including pair has exact copies and samples seven without replacement",()=>{
 const pair=card("Partner","{R}",1,"Legendary Creature"), land=card("Forest","",0,"Basic Land",{copies:91});
 const unique=Array.from({length:7},(_,i)=>card("Spell "+i,"{G}",1,"Creature"));
 const v=CS.deckManaVisuals([commander,pair,land,...unique],{commanders:[commander.name,pair.name],colors:["R","G"],total:100});
 assert(v.ok&&v.complete);assert.equal(v.library,98);assert.equal(v.lands,91);assert.equal(v.spells,7);assert.equal(v.average,1);
 let draw=CS.sampleLibrarySeven(v,()=>0);assert.equal(draw.length,7);assert(draw.every(x=>x.card.name==="Forest"&&x.land));
 const solo=CS.deckManaVisuals([commander,...Array.from({length:99},(_,i)=>card("Other "+i,"{1}",1,"Creature"))],{commanders:[commander.name],colors:["G","R"],total:100});
 draw=CS.sampleLibrarySeven(solo,()=>0);assert.equal(new Set(draw.map(x=>x.card.name)).size,7);assert(draw.every(x=>x.card.name!==commander.name&&!x.land));
 assert.equal(CS.deckManaVisuals([commander],{commanders:[commander.name,commander.name]}).ok,false);
 assert.equal(CS.deckManaVisuals([commander,...unique],{commanders:[commander.name],colors:["G"],basics:{Forest:92},total:100}).library,99);
 assert.deepEqual(CS.sampleLibrarySeven({...solo,complete:false}),[]);
});test("written cost reducers are evidence, never lower the printed curve or count as mana sources",()=>{
 const cmd={...commander,oracle:"Creature spells you cast cost {1} less to cast for each creature you control with a +1/+1 counter on it."};
 const reducer=card("Discount Body","{5}{G}",6,"Creature",{oracle:"This spell costs {1} less to cast for each creature you control."});
 const activated=card("Ability only","{2}",2,"Enchantment",{oracle:"Activated abilities you activate cost {2} less to activate."});
 const v=CS.deckManaVisuals([cmd,reducer,activated],{commanders:[cmd.name],colors:["G","R"]});
 assert.deepEqual(v.commanderReductions,[cmd.name]);assert.deepEqual(v.reductions,[{name:reducer.name,copies:1}]);assert.equal(v.curve[6],1);assert.equal(v.average,4);assert(v.rows.every(r=>r.sources===0&&r.otherSources===0));
});
test("colorless deck distinguishes unrestricted any-color mana production from commander-identity restrictions",()=>{
 const leader=card("Colorless leader","{8}",8,"Legendary Creature");
 const any=card("Any color rock","{3}",3,"Artifact",{oracle:"{T}: Add one mana of any color."});
 const only=card("Identity rock","{2}",2,"Artifact",{oracle:"{T}: Add one mana of any color in your commander's color identity."});
 const conditional=card("Conditional any color","{2}",2,"Artifact",{oracle:"{T}: Add one mana of any color. Activate only during your turn."});
 const token=card("Token source","{4}",4,"Creature",{oracle:'Create a colorless artifact token with "{T}: Add one mana of any color."'});
 const waste=card("Wastes","",0,"Basic Land",{copies:2});
 const v=CS.deckManaVisuals([leader,any,only,conditional,token,waste],{commanders:[leader.name],colors:[]});
 for(const c of ['W','U','B','R','G'])assert.equal(v.rows.find(r=>r.color===c).otherSources,1,c);
 assert.equal(v.rows.find(r=>r.color==='C').sources,2);assert.equal(v.rows.find(r=>r.color==='C').otherSources,0);
 assert.deepEqual(CS.directLandColors(any,[]),{},'opening parser remains unchanged');
});
