"use strict";
const assert=require("node:assert/strict"),test=require("node:test"),CS=require("../core.js"),R=require("../reviewed-mode-context.js");
const raw={id:"test",oracle_id:"not-reviewed",name:"Ordinary",layout:"normal",type_line:"Creature",mana_cost:"{X}{G}",cmc:1,oracle_text:"",keywords:[],color_identity:["G"]};
test("unreviewed card retains printed facts and no mode evidence",()=>{
 const s=CS.slimCard(raw);assert.equal(CS.reviewedModeContext(s),null);assert(CS.cardManaFacts(s).variable);
 assert.equal(CS.reviewedModeContext(JSON.parse(JSON.stringify(s))),null);
 assert(!JSON.stringify(s).includes("binding_key"));
});
test("ID/name only, altered schema and slim cannot bind",()=>{
 assert.equal(R.bind({oracle_id:"not-reviewed",name:"Ordinary"}),null);
 assert.equal(R.bind(raw,"old"),null);assert.equal(R.bind(CS.slimCard(raw)),null);
 assert.equal(CS.reviewedModeContext(null),null);
});
test("canonical SHA uses actual UTF8 and rejects unsafe numbers",()=>{
 assert.equal(R.sha256("abc"),"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
 assert.throws(()=>R.key({...raw,cmc:1.5}));
 assert.throws(()=>R.key({...raw,name:"\ud800"}));
});
test("literal quote dedup preserves containing exact source and noncontained qualifiers",()=>{
 const q=["{4}{R}{R}, {T}: Exile this card, then return it transformed. Activate only as a sorcery.","{4}{R}{R}, {T}","Activate only as a sorcery.","if another condition","if Another condition","if another condition"];
 const before=JSON.stringify(q);
 assert.deepEqual(CS.reviewedConditionDisplayQuotes(q),[q[0],q[3],q[4]]);
 assert.equal(JSON.stringify(q),before);
 assert.deepEqual(CS.reviewedConditionDisplayQuotes(["A","A ","B"]),["A ","B"]);
});
test("unbound raw observation cannot create a proof",()=>{
 assert.deepEqual(CS.observeReviewedSource(raw),[]);
 assert.equal(CS.reviewedModeContext(CS.slimCard(raw)),null);
});
