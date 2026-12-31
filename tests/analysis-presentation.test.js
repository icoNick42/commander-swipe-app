// node --test tests/analysis-presentation.test.js
// Presentation-only helpers for Analysis: the sample hand is drawn first and only then sorted for display,
// opening odds are exact hypergeometric values, and the "taps for mana" list reuses the narrow direct reader.
"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const CS=require("../core.js");
const card=(name,cost,cmc,frontType,opts={})=>({id:name,name,manaCost:cost,cmc,frontType,typeLine:frontType,oracle:"",text:"",copies:1,...opts});

// Public Zurgo sample (tests/fixtures/zurgo_export.txt), resolved from the same fixture the other suites use.
const list=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8");
const printed=require("./fixtures/scryfall_deck.json").data;
const zurgo=CS.deckSlimsFrom(CS.parseExport(list).cards.map(line=>({line,card:printed.find(c=>CS.nameKey(c.name)===CS.nameKey(line.name))})));
const leader=zurgo.find(c=>c.name==="Zurgo Stormrender");
const visual=CS.deckManaVisuals(zurgo,{commanders:[leader.name],colors:leader.colorIdentity,total:100});

// Small deterministic generator (mulberry32) so every run checks the same draws.
function seeded(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
function choose(n,k){let r=1n;for(let i=1n;i<=BigInt(k);i++)r=r*(BigInt(n)-i+1n)/i;return r;}
function exact(size,hits,draws,min,max){let ways=0n;for(let h=min;h<=max;h++)ways+=choose(hits,h)*choose(size-hits,draws-h);return Number(ways*10n**15n/choose(size,draws))/1e15;}

test("the Zurgo sample resolves to a complete 99-card library with 32 lands",()=>{
  assert.ok(visual.ok&&visual.complete);
  assert.equal(visual.library,99);
  assert.equal(visual.lands,32);
});

test("a sample is drawn from the unsorted library first; the display only reorders those seven",()=>{
  for(let seed=1;seed<=200;seed++){
    const drawn=CS.sampleLibrarySeven(visual,seeded(seed));
    // Same rng, done by hand: partial Fisher-Yates over the library in its own order (never sorted).
    const pool=[];visual.libraryCards.forEach(e=>{for(let i=0;i<e.copies;i++)pool.push(e.card.name);});
    const rng=seeded(seed);
    for(let i=0;i<7;i++){const j=i+Math.floor(Math.max(0,Math.min(0.9999999999999999,rng()))*(pool.length-i));[pool[i],pool[j]]=[pool[j],pool[i]];}
    assert.deepEqual(drawn.map(x=>x.card.name),pool.slice(0,7),"seed "+seed);
    const before=drawn.slice();
    const shown=CS.sampleHandDisplay(drawn);
    assert.deepEqual(drawn,before,"display never edits the drawn hand");
    assert.equal(shown.length,7);
    assert.deepEqual([...shown].sort((a,b)=>before.indexOf(a)-before.indexOf(b)),before,"same seven physical cards");
    const lands=shown.filter(x=>x.land).length;
    assert.ok(shown.slice(0,lands).every(x=>x.land)&&shown.slice(lands).every(x=>!x.land),"lands first");
    const groups=shown.slice(lands).map(x=>CS.CARD_GROUPS.indexOf(CS.cardGroup(x.card.frontType||x.card.typeLine)));
    assert.deepEqual(groups,[...groups].sort((a,b)=>a-b),"other types grouped in the deck's usual order");
  }
});

test("the drawn land count is unbiased: the seeded average matches 7 x 32 / 99",()=>{
  const rng=seeded(42);let lands=0;const n=20000;
  for(let i=0;i<n;i++)lands+=CS.sampleLibrarySeven(visual,rng).filter(x=>x.land).length;
  assert.ok(Math.abs(lands/n-7*32/99)<0.03,"average "+(lands/n));
});

test("every physical position in the library can be drawn, including the last card",()=>{
  const ends=CS.sampleLibrarySeven(visual,()=>0.9999999999999999).map(x=>x.card.name);
  const last=visual.libraryCards[visual.libraryCards.length-1].card.name;
  assert.ok(ends.includes(last));
  const first=CS.sampleLibrarySeven(visual,()=>0).map(x=>x.card.name);
  assert.equal(first[0],visual.libraryCards[0].card.name);
});

test("opening odds are the exact hypergeometric 2-4 lands in seven, and the average is 7 x lands / library",()=>{
  const draw=CS.openingEstimate(zurgo,{commanders:[leader.name],total:100});
  assert.ok(draw.ok);assert.equal(draw.library,99);assert.equal(draw.lands,32);
  assert.ok(Math.abs(draw.opening-exact(99,32,7,2,4))<1e-12,draw.opening);
  assert.equal((100*draw.opening).toFixed(1),"69.3");
  assert.equal((7*draw.lands/draw.library).toFixed(1),"2.3");
  // A second known shape: 37 lands of 99.
  const more=zurgo.map(c=>c.name==="Mountain"?{...c,copies:(c.copies||1)+5}:c).filter(c=>!["Ruinous Ultimatum","Indulge // Excess","Dawn Charm","Deadly Dispute","Grand Crescendo"].includes(c.name));
  const d2=CS.openingEstimate(more,{commanders:[leader.name],total:100});
  assert.ok(d2.ok);assert.equal(d2.lands,37);
  assert.ok(Math.abs(d2.opening-exact(99,37,7,2,4))<1e-12);
});

test("nonland cards that tap for mana are the direct printed sources only, listed once with copies",()=>{
  const commander=card("Leader","{1}{G}{R}",3,"Legendary Creature");
  const v=CS.deckManaVisuals([commander,
    card("Signet","{2}",2,"Artifact",{oracle:"{T}: Add one mana of any color in your commander's color identity."}),
    card("Mana creature","{G}",1,"Creature",{oracle:"{T}: Add {G}.",copies:2}),
    card("Conditional rock","{2}",2,"Artifact",{oracle:"{T}: Add {R}. Activate only during your turn."}),
    card("Restricted rock","{2}",2,"Artifact",{oracle:"{T}: Add {G}. Spend this mana only to cast creature spells."}),
    card("Treasure maker","{1}{R}",2,"Sorcery",{oracle:'Create a Treasure token. (It\'s an artifact with "{T}, Sacrifice this artifact: Add one mana of any color.")'}),
    card("Discount Body","{5}{G}",6,"Creature",{oracle:"This spell costs {1} less to cast for each creature you control."}),
    card("Forest","",0,"Basic Land",{copies:3})
  ],{commanders:[commander.name],colors:["G","R"]});
  assert.deepEqual(v.directNonland.map(e=>[e.card.name,e.copies]),[["Signet",1],["Mana creature",2]]);
  assert.deepEqual(v.reductions,[{name:"Discount Body",copies:1}]);
  assert.equal(v.curve.slice(4).reduce((a,b)=>a+b,0),1,"one nonland at mana value 4+");
  // The Zurgo list: every listed card is a nonland with a printed {T}: Add line.
  assert.ok(visual.directNonland.length>0);
  for(const e of visual.directNonland){
    assert.ok(!/\bland\b/i.test(String(e.card.frontType||e.card.typeLine).split("//")[0]),e.card.name);
    assert.match(e.card.oracle||e.card.text,/\{T\}: Add /,e.card.name);
  }
});
