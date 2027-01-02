"use strict";
const fs = require("node:fs");
const assert = require("node:assert/strict");
const test = require("node:test");
const CS = require("../core");
const html = fs.readFileSync(require.resolve("../index.html"),"utf8");
const part = html.slice(html.indexOf("        function comparisonMana("),html.indexOf("        function tuneEmpty("));
const el=(tag, attrs, children)=>({tag,attrs,children});
const text=x=>typeof x==="string"?x:x?.attrs?.text??(x?.children||[]).map(text).join("");
const {delta,detail}=new Function("el","CS","functionWord",part+
  "\nreturn {delta:tuneDelta,detail:typeof printedFunctionDetail==='function'?printedFunctionDetail:null};")(el,CS,f=>f.word);
const card=(name,oracle_text,type_line="Artifact")=>CS.slimCard({
  id:name, name, oracle_text, cmc:2, type_line, mana_cost:"{2}", layout:"normal"
});
const rock=card("Test Stone","{T}: Add one mana of any color in your commander's color identity.");
const discount=card("Test Reducer","Black spells you cast cost {1} less to cast.");
const plan=[{label:"lifegain"}];
const f=c=>CS.cardFunctions(c,null,plan);
const rows=(a,b)=>delta(f(a),f(b),a,b).children[0].children.map(text);
test("same role and mana value distinguish a source from a restricted discount in both directions",()=>{
  assert.deepEqual(f(rock),f(discount));
  const source="Taps for one mana of any color in your commander's color identity.";
  const reduced="Black spells you cast cost {1} less to cast.";
  assert.deepEqual(rows(discount,rock),["Add · "+reduced,"Remove · "+source]);
  assert.deepEqual(rows(rock,discount),["Add · "+source,"Remove · "+reduced]);
  assert.deepEqual(rows(discount,discount),["Same identified roles. Check each card’s rules for how it fills them."]);
});
test("generic mana and alternative outputs keep the exact quantity and payment",()=>{
  for(const [line,description] of [
    ["{T}: Add {C}{C}.","Taps for {C}{C}."],
    ["{1}, {T}: Add {U}{B}.","Pay {1} and tap for {U}{B}."],
    ["{T}: Add {W} or {G}.","Taps for {W} or {G}."],
    ["Noncreature spells you cast cost {1} less to cast.","Noncreature spells you cast cost {1} less to cast."]]){
    assert.equal(detail(card("X",line),"ramp").text,description);
  }
});
test("no single-function inference from qualified or conflicting data",()=>{
  for(const s of ["{T}: Add {G}. Spend this mana only to cast creature spells.",
    "{T}: Add {U}.\nThis artifact doesn't untap during your untap step.",
    "{T}, Sacrifice this artifact: Add {B}. Spend this mana only to cast creature spells.","{T}: Add {C}.\nBlack spells you cast cost {1} less to cast.",
    "The first spell you cast each turn costs {1} less to cast.","Whenever an opponent casts a spell, add {G}.",
    "Creature spells your opponents cast cost {2} less to cast.","{T}: Add {G} for each Elf you control."]){
    assert.equal(detail(card("Test",s),"ramp"),null,s);
  }
  for(const patch of [{layout:"modal_dfc"},{faces:[{}]},{text:"New text"},{rulesTextKnown:false},
    {name:"Other"},{frontType:"Creature"},{oracle:undefined},{printedManaSource:null}]){
    assert.equal(detail({...discount,...patch},"ramp"),null);
  }
});
test("life gain sources and payoffs keep their role keys and get distinct explanations",()=>{
  const a=card("Listener","Whenever you gain life, put a +1/+1 counter on this creature.","Creature");
  const b=card("Healer","Whenever another creature you control enters, you gain 1 life.","Creature");
  const before=structuredClone([a,b,f(a),f(b)]);
  assert.equal(detail(a,"theme:lifegain").label,"Life Gain Payoff");
  assert.equal(detail(b,"theme:lifegain").label,"Life Gain Source");
  assert.deepEqual(rows(a,b),["Add · Triggers when you gain life.","Remove · Can gain you life."]);
  assert.deepEqual([a,b,f(a),f(b)],before);
  for(const rule of ["Whenever an opponent gains life, you draw a card.","Target opponent gains 4 life.",
    "If you would gain life, you gain twice that much life instead.","You gain control of target creature."]){
    assert.equal(detail(card("Unknown",rule),"theme:lifegain"),null);
  }
});
test("a retained discount must be present on a different card in the current 100",()=>{
  const sample=require("./fixtures/yshtola-sample.json");
  const list=CS.deckSlimsFrom(CS.matchCollection(CS.parseExport(sample.decklist).cards,sample.data));
  const out=list.find(x=>x.name==="Ardbert, Warrior of Darkness");
  const other=list.find(x=>x.name==="Lyse Hext");
  const reducer=card("Test Spirit","Flying\nNoncreature spells you cast cost {1} less to cast.","Creature");
  const inspect=(deck,i=reducer,o=out)=>delta(f(i),f(o),i,o,deck).children[0].children.map(text);
  const result=inspect(list);
  assert.deepEqual(result,["Add · Noncreature spells you cast cost {1} less to cast.",
    "Remove · Casting a white or black spell can put a +1/+1 counter on each legendary creature you control.",
    "Lyse Hext also has this discount."]);
  const withoutNote=(...args)=>assert.ok(!inspect(...args).join("").includes("also has this discount"));
  withoutNote(list.slice(1));
  withoutNote(list,discount);
  withoutNote(list,reducer,other);
  withoutNote(list,reducer,{...out,id:"stale"});
  withoutNote(list.map(x=>x===other?{...x,rulesTextKnown:false}:x));
  withoutNote(list.map(x=>x===other?{...x,copies:2}:x));
  withoutNote(list.map((x,i)=>i?x:reducer));
});
test("a tapped entry, damage rider and a one-use source never read as free, immediate mana",()=>{
  const tapped=card("Rock","This artifact enters tapped.\n{T}: Add {B}.");
  const painful=card("Rock","{T}: Add {C}.\n{T}: Add {B} or {G}. This artifact deals 1 damage to you.");
  const burst=card("Burst","{T}, Sacrifice this artifact: Add one mana of any color.");
  const choice=card("Key","As this artifact enters, choose artifact, creature, enchantment, instant, or sorcery.\nSpells you cast of the chosen type cost {1} less to cast.");
  assert.deepEqual(rows(tapped,painful),["Add · Enters tapped. Taps for {B}.","Remove · Taps for {C}, or for {B} or {G}. It deals 1 damage to you when tapped for colored mana."]);
  assert.equal(detail(card("Other","{T}, Sacrifice this artifact: Add {B}."),"ramp").text,"Tap and sacrifice for {B}.");
  assert.equal(detail(burst,"ramp").label,"Sacrifice for Mana");
  assert.match(rows(burst,rock)[0],/Tap and sacrifice/);
  assert.match(rows(choice,rock)[0],/chosen type/);
  assert.match(detail(card("Test","Creature spells you cast cost {2} less to cast.\nCreatures you control get -1/-1."),"ramp").text,/-1\/-1/);
  assert.equal(detail(card("Restricted","This artifact enters tapped.\n{T}: Add {B}. Spend this mana only to cast artifact spells."),"ramp"),null);
});
test("one supported mana effect cannot establish that its role disappears",()=>{
  const conditional=card("Conditional","Spells you cast that share a card type with the exiled card cost {2} less to cast.");
  const render=(a,b)=>delta(a,b,conditional,discount).children[0].children.map(text);
  assert.deepEqual(render([],f(discount)),["Remove · Black spells you cast cost {1} less to cast."]);
  assert.deepEqual(render(f(discount),f(discount)),["Remove · Black spells you cast cost {1} less to cast."]);
});
