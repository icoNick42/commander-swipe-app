// node --test tests/mana.test.js
"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), CS=require("../core.js");
const page=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
const ui=new Function("CS",page.slice(page.indexOf("function explainPick("),page.indexOf("function fitDetails("))+
  "\nreturn {playerCardText,playContext,swapExplanation,comparisonAllowed}")(CS);
const list=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8");
const printed=require("./fixtures/scryfall_deck.json").data;
const pool=printed.concat(require("./fixtures/scryfall_recs.json").data);
const card=name=>CS.slimCard(pool.find(x=>x.name===name));
const pathLand=card("Path of Ancestry"), signet=card("Arcane Signet"), tower=card("Command Tower");
const rock=(name,cost=3,text="{T}: Add one mana of any color.")=>({
  id:name,name,frontType:"Artifact",typeLine:"Artifact",manaCost:"{"+cost+"}",cmc:cost,oracle:text,text
});
const land=(name,text)=>({id:name,name,frontType:"Land",typeLine:"Land",oracle:text,text,cmc:0,manaCost:""});
const basic=(name,n)=>({...card(name),copies:n});
const plain=(name)=>({id:name,name,frontType:"Creature",typeLine:"Creature",oracle:"Flying",text:"Flying",cmc:3,manaCost:"{2}{W}"});
function setup(live){
  const profile=CS.deckProfile(live,live[0].name);
  const lines=live.map(s=>({name:s.name,qty:s.copies||1}));
  const opts={deckNow:live,slims:live,deckCards:lines};
  const syn=CS.deckSynergy(profile,live);
  const rows=CS.cutCandidates(profile,syn,live,opts);
  const offer=(add,candidates=rows,extra={})=>CS.swapSuggestions(add,candidates,profile,lines,{}, {...opts,...extra});
  return {profile,lines,rows,offer,opts,syn};
}
const sample=CS.deckSlimsFrom(CS.parseExport(list).cards.map(line=>({
  line,card:printed.find(c=>CS.nameKey(c.name)===CS.nameKey(line.name))
})));
function scenario(lands,accelerators=0,cut=null){
  const cards=[card("Zurgo Stormrender"),basic("Plains",lands-12),basic("Mountain",6),basic("Swamp",6)];
  for(let i=0;i<accelerators;i++)cards.push(rock("Accelerator "+i,2));
  if(cut)cards.push(cut);
  for(let i=lands+accelerators+(cut?1:0)+1;i<100;i++)cards.push(plain("Body "+i));
  return cards;
}
function sourceRow(s){
  return {id:s.id,name:s.name,land:false,roles:["ramp"],cut:.5,cmc:s.cmc,reasons:[],fnList:[]};
}
test("Zurgo at 32 lands keeps needed mana and cannot bypass the gate after eight decisions",()=>{
  const {profile,lines,rows,offer,opts}=setup(sample);
  const base=CS.exchangeBase(profile,sample);
  assert.equal(base.lands,32);
  assert.equal(base.target,37);
  const a=rows.find(x=>x.name===signet.name);
  assert.ok(a.locked && a.staple);
  for(const add of [pathLand,tower,card("Reliquary Tower"),card("Bojuka Bog"),card("Fabled Passage")]){
    for(const remaining of [rows,[a],[{...a,locked:false,staple:false,cut:1}]])
      assert.ok(offer(add,remaining).every(x=>!x.id||rows.find(r=>r.id===x.id).land));
  }
  const ctx=ui.playContext(sample,sample[0]);
  assert.equal(ui.comparisonAllowed(pathLand,signet,ctx,profile),false);
  const picked={...opts,deckNow:[...sample,pathLand],ideas:[a]};
  for(const x of [CS.cutsForPicks([pathLand],[a],profile,lines,{},1,picked),
      CS.cutAlternates([pathLand],[a],profile,lines,{},[],8,picked)])
    assert.ok(!x.some(s=>s.name===signet.name));
  assert.equal(CS.exchangeBase(profile,picked.deckNow,null,pathLand).lands,32);
});
test("cost, land drop, commander colors and spending trigger follow Oracle text across names",()=>{
  const gain=ui.playerCardText({...pathLand,name:"Another printing"});
  const loss=ui.playerCardText({...signet,name:"Different printing"});
  for(const re of [/land drop/i,/enters tapped/i,/commander color/i,/scry 1 when you spend that mana to cast a creature sharing a type with your commander/i])
    assert.match(gain,re);
  assert.match(loss,/costs 2 mana.*commander color.*without using a land drop/i);
  assert.doesNotMatch(gain+loss,/stronger|check the full rules|[{}]/i);
  const altered={...pathLand,oracle:pathLand.oracle.replace("shares","does not share")};
  assert.equal(CS.simpleMana(altered),null);
  assert.equal(CS.simpleMana(rock("Restricted",2,signet.oracle+" Spend this mana only to cast creature spells.")),null);
});
test("a deficit needs surplus acceleration, an untapped source and all colors",()=>{
  const outgoing=rock("Slow rock");
  const live=scenario(29,11,outgoing), {offer}=setup(live);
  const row=sourceRow(outgoing);
  const approved=offer(tower,[row]).find(x=>x.id===row.id);
  assert.match(approved.exchange,/29 → 30 lands.*untapped land.*11 other repeatable.*extra mana.*3\+ lands.*first 10/i);
  assert.equal(ui.comparisonAllowed(tower,outgoing,ui.playContext(live,live[0]),null,approved.exchange),true);
  const alt=offer(tower,[row],{deckNow:[...live,tower]}).find(x=>x.id===row.id);
  assert.equal(alt.exchange,approved.exchange);
  const partial=land("Incomplete fixing","{T}: Add {B} or {R}.");
  for(const add of [pathLand,partial,land("Filter","{1}, {T}: Add {B}{R}."),card("Fabled Passage"),
    land("Restricted",tower.oracle+" Spend this mana only to cast creature spells.")])
    assert.ok(!offer(add,[row]).some(x=>x.id===row.id));
  for(const change of [{locked:true},{engine:true},{planJob:"fuel"},{fast:true},{job:"answer"},{roles:["ramp","draw"]}])
    assert.ok(!offer(tower,[{...row,...change}]).some(x=>x.id===row.id));
  assert.ok(!offer(tower,[row],{bigMana:true}).some(x=>x.id===row.id));
  for(const deckNow of [scenario(29,8,outgoing),scenario(37,11,outgoing),live.slice(1),[...live,plain("Extra")],
    [...live,tower,plain("Second pending")],live.map((s,i)=>i===8?{...s,layout:"modal_dfc",typeLine:"Sorcery // Land"}:s),
    live.map((s,i)=>i<10&&i>=4?rock("Reduced "+i,2,"Creature spells you cast cost {1} less to cast."):s)])
    assert.ok(!offer(tower,[row],{deckNow}).some(x=>x.id===row.id));
});
test("same cost and same colors can qualify with actual redundancy, never against a slower equivalent",()=>{
  const live=scenario(28,11,signet), {offer}=setup(live);
  const row=sourceRow(signet);
  assert.ok(offer(tower,[row]).some(x=>x.id===row.id && x.exchange));
  assert.ok(!offer(tower,[row],{deckNow:live.map((s,i)=>i===6?rock("Slower"):s)}).some(x=>x.id===row.id));
  assert.ok(!offer(pathLand,[row]).some(x=>x.id===row.id));
});
test("a basic can fund a cheap rock only with ample lands and enough matching untapped sources",()=>{
  const live=scenario(46), {offer,profile}=setup(live);
  const x=offer(signet,[]).find(s=>s.name==="Plains");
  assert.match(x.exchange,/46 → 45 lands.*33 copies of Plains.*paying 2.*93% → 92%/);
  const b=CS.exchangeBase(profile,[live[0],...live.slice(4)],{Plains:34,Swamp:6,Mountain:6});
  assert.equal(b.lands,46);
  assert.ok(offer(signet,[]).every(x=>x.name==="Plains"));
  for(const add of [plain("Another creature"),rock("Expensive"),rock("Colorless",2,"{T}: Add {C}."),
    rock("Off color",2,"{T}: Add {B}."),rock("Filter",2,"{1}, {T}: Add {W}{B}."),
    rock("Tapped",2,"This artifact enters tapped.\n"+signet.oracle)])
    assert.equal(offer(add,[]).length,0);
  for(const deckNow of [scenario(37),scenario(46,8),scenario(46).map((s,i)=>i===0?{...s,colorIdentity:[]}:s)])
    assert.equal(offer(signet,[],{deckNow}).length,0);
});
test("an early source, fetch, land-type effect or colorless source is not spare fixing",()=>{
  const c=ui.playContext(sample,sample[0]);
  const wastes={...land("Wastes","{T}: Add {C}."),frontType:"Basic Land"};
  for(const out of [tower,card("Mountain"),card("Arid Mesa"),card("Urborg, Tomb of Yawgmoth"),wastes])
    assert.equal(ui.comparisonAllowed(pathLand,out,c),false,out.name);
  assert.equal(ui.comparisonAllowed(tower,wastes,{colors:[]}),false);
  assert.equal(ui.comparisonAllowed(card("Reliquary Tower"),pathLand,c),false);
  const tapped=land("Two colors","This land enters tapped.\n{T}: Add {B} or {R}.");
  assert.equal(ui.comparisonAllowed(pathLand,tapped,c),true);
  assert.equal(ui.comparisonAllowed(land("Restricted",tower.oracle+" Spend this mana only to cast creatures."),tapped,c),false);
});
