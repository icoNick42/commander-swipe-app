"use strict";
const test=require("node:test"), A=require("node:assert/strict"), CS=require("../core.js");
let next=0;
function obj(typeLine,oracle,manaCost="",name="Synthetic "+(++next)){
  return {name,id:name,frontType:typeLine,typeLine,oracle,text:oracle,manaCost};
}
const land=(s,kind="Land")=>obj(kind,s);
const all=[..."WUBRG"];
const profile=c=>CS.manaProfile(c,all);
const supply=c=>CS.colorSources([c],{},all).sources;

test("Paying for an activation, losing life and accepting spending limits are separate from a plain tap",()=>{
  for(const text of [
    "{1}, {T}: Add {U}{R}.",
    "{T}: Add one mana of any color. Spend this mana only to cast a creature spell.",
    "{T}: Add {G}. Activate only if you control an artifact.",
    "{T}: Add {U}. This land deals 1 damage to you.",
    "Whenever this land becomes tapped, it deals 1 damage to you.\n{T}: Add {W}.",
    "{T}, Remove a charge counter from this land: Add one mana of any color.",
    "{T}: Add one mana of any color that a land an opponent controls could produce.",
    "{T}, Pay 1 life: Add {R} or {W}.",
    "{T}: Add {G}. If you control a Mountain, add {R} instead."
  ])A.deepEqual(supply(land(text)),{},text);
  A.deepEqual(supply(land("{T}: Add {B}.\n{T}: Add {R}. Activate only during combat.")),{B:1});
  A.deepEqual(supply(land("This land enters tapped.\n{T}: Add {R} or {U}. Each opponent gains 2 life.")),{R:1,U:1});
  A.deepEqual(supply(land("{T}: Add two mana of any one color.")),{U:1,R:1,W:1,G:1,B:1});
  A.deepEqual(supply(land("Each land is a Mountain in addition to its other land types.")),{R:1});
  A.deepEqual(supply(land("{T}: Add {R}. Put a depletion counter on this land.")),{R:1});
  A.deepEqual(supply(land("{T}: Add {G}. During your next untap step, return this land to its owner's hand.")),{G:1});
  A.ok(profile(land("{T}: Add mana of an unverified origin.")).unknown.length);
});

test("Proactive and batch filling retain locked choices and cover mandatory colors before optional costs",()=>{
  const slots=[obj("Sorcery","","{U}{U}{U}{R}"),{...land("{T}: Add {U} or {R}."),copies:7}];
  const locked=Object.freeze({"Snow-Covered Island":2});
  A.deepEqual(CS.basicsFor(slots,["U","R"],1,locked),{Mountain:1});
  const mix=CS.basicsFor(slots,["U","R"],10,locked);
  A.equal(mix.Mountain+mix.Island,10);A.ok(mix.Mountain>0);
  A.deepEqual(CS.basicsFor([obj("Instant","","{G/U}{U}")],["G","U"],1),{Island:1});
  A.deepEqual(CS.basicsFor([],[],4),{Wastes:4});
  A.deepEqual(CS.basicsFor(slots,["U","R"],0,locked),{});
  for(const a of all)for(const b of all)if(a!==b){
    const deck=[obj("Instant","","{"+a+"}{"+b+"}"),land("{T}: Add one mana of any color.")];
    for(let n=2;n<=7;n++){
      const basics=CS.basicsFor(deck,[a,b],n);
      A.equal(Object.keys(basics).length,2); A.equal(Object.values(basics).reduce((s,x)=>s+x,0),n);
    }
  }
});
test("A mana spell, a filter and a creature have requirements and do not count as lands",()=>{
  const spell=obj("Instant","Add {R}{R}{R}.","{R}");
  const creature=obj("Creature — Elf","{T}: Add {G}.","{G}");
  const filter=land("{U/R}, {T}: Add {U}{U}, {R}{U}, or {R}{R}.");
  A.deepEqual(profile(spell).modes[0].options,["RRR"]);
  A.equal(profile(spell).cast,"{R}");
  A.equal(profile(creature).modes[0].kind,"permanent");
  A.equal(profile(filter).modes[0].kind,"filter");
  A.deepEqual(profile(filter).modes[0].options,["UU","RU","RR"]);
  const r=CS.colorSources([spell,creature,filter],{},all);
  A.deepEqual(r.sources,{}); A.deepEqual(r.conditional,{U:1,R:1}); A.equal(r.lands,1);
  A.equal(CS.colorSources([{typeLine:"Land",name:"No rules supplied"}],{},all).uncertain,1);
});


test("Search type, cost, destination, one last target and exhaustion are independent of direct mana",()=>{
  const fetch=land("{T}, Pay 1 life, Sacrifice this land: Search your library for a Forest or Plains card, put it onto the battlefield, then shuffle.");
  const ramp=obj("Sorcery","Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.","{1}{G}");
  const dual=land("","Land — Forest Island");
  const snow=land("","Basic Snow Land — Forest");
  const desert=land("{T}: Add {C}.","Land — Desert");
  const stack=[dual,desert,snow], inspect=(s,l)=>CS.searchInventory(s,l,all);
  A.deepEqual(inspect(fetch,stack).targets.map(t=>t.index),[0,2]);
  A.match(inspect(fetch,stack).activation,/Pay 1 life/);
  A.equal(inspect(ramp,stack).rule.arrival,"tapped");
  A.equal(inspect(ramp,stack).printedCost,"{1}{G}");
  A.deepEqual(inspect(ramp,stack).targets.map(t=>t.index),[2]);
  A.equal(inspect(ramp,[dual]).status,"absent");
  A.equal(inspect(fetch,[]).status,"absent");
  A.equal(inspect(fetch,[{}]).status,"unknown");
  const rows=CS.buildSearches([fetch,ramp],{Forest:1},all);
  A.deepEqual(rows.map(r=>r.search.targets.map(t=>t.name)),[["Forest"],["Forest"]]);
  A.deepEqual(CS.colorSources([fetch,ramp],{Forest:1},all).sources,{G:1});
  A.equal(inspect(fetch,[{...snow,copies:2}]).targets.length,2);
  A.equal(inspect(obj("Sorcery","Search your library for a land card with a different name, put it into your hand, then shuffle."),stack).status,"unknown");
  A.equal(inspect(obj("Sorcery","Search target opponent's library for a land card and exile it."),stack).status,"none");
});
test("One dual cannot fill two slots. A shared type and an actual second card are needed.",()=>{
  const dual=land("","Land — Island Mountain"), copy={...dual,copies:2};
  const two=obj("Sorcery","Search your library for an Island card and a Mountain card, put them onto the battlefield, then shuffle.");
  const joined=land("{2}, {T}, Sacrifice this land: Search your library for up to two basic land cards that share a land type, put them onto the battlefield tapped, then shuffle.");
  const inventory=(s,lib)=>CS.searchInventory(s,lib,all);
  A.equal(inventory(two,[dual]).maxPhysicalTargets,1);
  A.equal(inventory(two,[copy]).maxPhysicalTargets,2);
  const red=land("","Basic Land — Mountain"),green=land("","Basic Land — Forest");
  A.equal(inventory(joined,[red,green,dual]).maxPhysicalTargets,1);
  A.equal(inventory(joined,[red,green,{...red}]).maxPhysicalTargets,2);
  const cycling=land("Mountaincycling {2}");
  const lookup=inventory(cycling,[green,red,dual]);
  A.equal(lookup.zone,"hand"); A.equal(lookup.targets.length,2);
  A.equal(lookup.activation,"{2}, Discard this card");
});

test("Compound searches cannot silently lose alternatives or treat unrelated tutors as land searches",()=>{
  const mixed=obj("Creature","Swampcycling {2}, islandcycling {2}");
  const other=obj("Sorcery","Search your library for an instant or sorcery card, reveal it, then shuffle and put that card on top.");
  const rows=CS.buildSearches([mixed,other],{Island:1},all);
  A.equal(rows.length,1);A.equal(rows[0].search.status,"unknown");
  const names=obj("Artifact","Search your library for land cards which have the same name as the chosen land, put them onto the battlefield tapped, then shuffle.");
  const group=obj("Artifact","Search your library for a Plains card, a Forest card, and an Island card. Reveal those cards, put them into your hand, then shuffle.");
  for(const s of [names,group]) A.equal(CS.searchInventory(s,[],all).status,"unknown");
  const split=obj("Sorcery","Search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand, then shuffle.");
  A.equal(CS.buildSearches([split],{Forest:1},all)[0].search.zone,"battlefield");
  A.equal(CS.buildSearches([split],{Forest:2},all)[0].search.zone,"split");
});

test("Fill preserves a final basic slot and counts physical spells, without changing the nonbasic ranks",()=>{
  const cmd={...obj("Legendary Creature — Wizard","","{2}{W}{G}"),colorIdentity:["W","G"],cmc:4};
  const repeats={...obj("Creature — Rat","A deck can have any number of cards named this creature.","{1}{G}"),copies:8};
  const forest={...land("","Basic Land — Forest"),name:"Forest",copies:35};
  const deck=[cmd,forest,repeats];
  const colors=cmd.colorIdentity;
  A.deepEqual(CS.colorSources(deck,{},colors).share,{W:0.1,G:0.9});
  for(const text of ["{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a Dragon spell.",
    "{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle."]){
    const slim=land(text);
    const result=CS.fillBuild({deck,commander:cmd.name,colors,pool:[{id:slim.id,slim}],only:"lands",page:{land:36,nonbasic:14},bracket:3});
    A.deepEqual(result.basics,{Plains:1});
    A.equal(result.adds.length,0);
  }
});
