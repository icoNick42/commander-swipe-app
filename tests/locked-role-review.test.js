"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),CS=require("../core.js");
const slim=(name,type,oracle,extra={})=>CS.slimCard({id:name,oracle_id:name,name,layout:"normal",type_line:type,mana_cost:"{2}",cmc:2,oracle_text:oracle,color_identity:["W"],keywords:[],legalities:{commander:"legal"},...extra});
const cmd=slim("Leader","Legendary Creature","Vigilance.");
const basic=slim("Plains","Basic Land - Plains","{T}: Add {W}.");
const old=slim("Old","Sorcery","Draw three cards.");
const incoming=slim("Incoming","Enchantment","Whenever you attack with two or more creatures, draw a card.");
const impulse=slim("Impulse","Creature","Exile the top card of your library. You may play that card this turn.");
const extraRole=slim("Two Jobs","Instant","Draw a card.\nDestroy target creature.");
const live=[cmd,{...basic,copies:98},old];
test("same counted draw, literal source conditions, no deck mutation",()=>{
 const snapshot=JSON.stringify(live),r=CS.lockedRoleReview(live,old,incoming,["Leader"],null,"draw");
 assert.ok(r);assert.equal(r.before,r.after);assert.equal(r.before,1);
 assert.deepEqual(r.beforeText,["Draw three cards."]);assert.deepEqual(r.afterText,["Whenever you attack with two or more creatures, draw a card."]);
 assert.equal(JSON.stringify(live),snapshot);
});
test("impulse not literal draw, additional role loss not concealed",()=>{
 assert.equal(CS.lockedRoleReview(live,old,impulse,["Leader"],null,"draw"),null);
 assert.equal(CS.lockedRoleReview([cmd,{...basic,copies:98},extraRole],extraRole,incoming,["Leader"],null,"draw"),null);
});
test("unknown/incomplete/duplicate/commander/missing card abstain",()=>{
 for(const [d,o,i] of [[live.slice(0,2),old,incoming],[live,old,{...incoming,rulesTextKnown:false}],[live,old,{...incoming,oracleId:old.oracleId}],[live,cmd,incoming],[live,extraRole,incoming],[live,old,{...incoming,identityKnown:false}],[live,old,{...incoming,faces:[{},{}]}]])assert.equal(CS.lockedRoleReview(d,o,i,["Leader"],null,"draw"),null);
});
test("ramp reducer lost from multi-role card cannot pass draw-only projection",()=>{
 const reducer=slim("Economy","Enchantment","Spells you cast cost {1} less to cast.\nDraw a card.");
 const d=[cmd,{...basic,copies:98},reducer];
 assert.equal(CS.lockedRoleReview(d,reducer,incoming,["Leader"],null,"draw"),null);
});
test("do not suggest cutting a repeatable token-deck draw engine",()=>{
 const engine=slim("Engine","Enchantment","Whenever a creature you control with power 3 or greater enters, draw a card.");
 assert.equal(CS.lockedRoleReview([cmd,{...basic,copies:98},engine],engine,incoming,["Leader"],null,"draw"),null);
});
