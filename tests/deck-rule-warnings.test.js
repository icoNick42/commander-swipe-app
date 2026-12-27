"use strict";
const test=require("node:test"),a=require("node:assert/strict"),C=require("../core");
const card=(name,type,text,color,legality,id)=>C.slimCard({name,type_line:type,oracle_text:text,color_identity:color,legalities:{commander:legality},oracle_id:id||name,id:id||name});
const team=card("Commander","Legendary Creature","",["G","W"],"legal");
test("warnings use actual grouped copies, verified identity and legality",()=>{
 const b=card("Test","Creature","",["W"],"legal"), d=card("Test","Creature","",["W"],"legal"),u=card("Blue","Creature","",["U"],"banned");
 a.deepEqual(C.deckRuleCheck([b,d,u],team,{},false),{known:[{kind:"colors",name:"Blue",count:1},{kind:"banned",name:"Blue",count:1},{kind:"copies",name:"Test",count:2}],unverified:false});
 const alt=card("Blue","Creature","",["U"],"not_legal"); const pair={base:team,partner:card("Partner","Legendary Creature","",["U"],"legal"),colorIdentity:["G","W","U"]}; a.deepEqual(C.deckRuleCheck([alt],pair,{},false).known.map(x=>x.kind),["not_legal"]);
 const unknown=C.slimCard({name:"Unknown",id:"id",type_line:"Creature"});a.deepEqual(C.deckRuleCheck([unknown],team,{},false),{known:[],unverified:true});
 a.equal(C.deckRuleCheck([b],{colorIdentity:[]},null,false).unverified,true);
 a.equal(C.deckRuleCheck([],team,{},true).unverified,true);
});
test("printed copy exemptions only apply to the named card",()=>{
 const basic=card("Snow-Covered Forest","Basic Snow Land — Forest","",["G"],"legal"); basic.copies=20;
 const any=card("Test Rats","Creature","A deck can have any number of cards named Test Rats.",["G"],"legal");any.copies=20;
 const up=card("Test Dwarves","Creature","A deck can have up to seven cards named Test Dwarves.",["W"],"legal");up.copies=7;
 a.deepEqual(C.deckRuleCheck([basic,any,up],team,{},false),{known:[],unverified:false});
 up.copies=8;a.equal(C.deckRuleCheck([up],team,{},false).known[0].kind,"copies");
 const unrelated=card("Basic Faker","Creature","A deck can have any number of cards named Test Rats.",["W"],"legal");unrelated.copies=2;
 a.equal(C.deckRuleCheck([unrelated],team,{},false).known[0].kind,"copies");
 a.deepEqual(C.deckRuleCheck([],team,{Wastes:3,Forest:2},false),{known:[],unverified:false});
 a.equal(C.deckRuleCheck([],team,{Mountain:3},false).known[0].count,3);
});

test("a legal but unproductive Command Tower and named card-specific limit are not false positives",()=>{
 const orig=require("./fixtures/manafold_precons_c80.json").decks.flatMap(d=>d.cards.map(x=>x.card)).find(x=>x.name==="Command Tower");
 const tower=C.slimCard({...orig,oracle_id:orig.id,legalities:{commander:"legal"}});
 const colorless=card("Colorless commander","Legendary Creature","",[],"legal");
 a.deepEqual(C.deckRuleCheck([tower],colorless,{Wastes:98},false),{known:[],unverified:false});
 const black=card("Black commander","Legendary Creature","",["B"],"legal");
 const name="Nazg"+String.fromCodePoint(251)+"l",nz=card(name,"Creature — Wraith Knight","A deck can have up to nine cards named "+name+".",["B"],"legal");
 nz.copies=9;a.deepEqual(C.deckRuleCheck([nz],black,{},false),{known:[],unverified:false});
 nz.copies=10;a.deepEqual(C.deckRuleCheck([nz],black,{},false).known,[{kind:"copies",name,count:10}]);
});
