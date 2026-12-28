// node --test tests/assessment.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../core.js");
const set = require("./fixtures/manafold_precons_c80.json").decks;
const stock = set.find(d => d.name === "Deadly Disguise").cards
  .map(({card,qty}) => ({...CS.slimCard(card), copies:qty}));
const options = {
  commanders:[stock[0].name], colors:stock[0].colorIdentity, basics:{}, incomplete:false,
  plan:{v:1, runs:[], wins:null, skipped:true}, source:{own:null, pool:{v:1, combos:[]}}
};
const read = (deck, opts={}) => CS.assessDeck(deck, {...options,...opts});
const values = a => [a.quality, a.power.ten, a.bracket.n, a.draw.lands];
const swap = (deck, out, add) => deck.map(c => c.name === out ? add : c);
CS.setCardTags(require("../data/card_tags.json"));
CS.setCardAxes(require("../data/axes.json"));

test("analysis requires a complete 100, with the commander in the list", () => {
  const exact = read(stock);
  assert.equal(exact.ok,true);
  assert.equal(exact.draw.library,99);
  assert.equal(exact.draw.lands,37);
  for (const bad of [read(stock.map(c => c.name === "Forest" ? {...c,copies:c.copies-1} : c)), read(stock,{basics:{Forest:1}}),
    read(stock,{incomplete:true}), read(stock,{commanders:["Missing leader"]})]) {
    assert.equal(bad.ok,false);
    assert.equal(CS.swapImpact(exact,bad),null);
    assert.equal(CS.swapImpact(bad,exact),null);
  }
});

test("assessment accounts for filled basics and both partners exactly once", () => {
  const names = ["Thrasios, Triton Hero","Tymna the Weaver"];
  const cards = require("./fixtures/scryfall_2026-11-30_c43.json").cards;
  const pair = names.map(name => CS.slimCard(cards[name]));
  const result = read(pair,{commanders:names,colors:["W","U","B","G"],
    basics:{Forest:24,Island:24,Plains:25,Swamp:25}});
  assert.equal(result.ok,true);
  assert.equal(result.draw.library,98);
  assert.equal(result.draw.lands,98);
  assert.equal(result.draw.turnThree,1);
  assert.ok(result.quality < 100);
});

test("bounded components explain the total across plans and are independent of popularity and list order", () => {
  for (const plan of [options.plan,{v:1,runs:["go-wide"],wins:"aggro",skipped:false}]) {
    const a = read(stock,{plan});
    assert.ok(a.ok && Number.isInteger(a.quality) && a.quality >= 0 && a.quality <= 100);
    assert.ok(Number.isFinite(a.power.ten) && a.power.ten >= 0 && a.power.ten <= 10);
    assert.ok(a.parts.length > 1);
    assert.deepEqual(a.themes.map(t => t.key),plan.skipped ? [] : ["go-wide"]);
    for (const p of a.parts) {
      assert.ok(p.key && p.label && p.points >= 0 && p.points <= p.max);
    }
    assert.equal(a.parts.reduce((sum,p) => sum+p.max,0),100);
    assert.equal(Math.round(a.parts.reduce((sum,p) => sum+p.points,0)),a.quality);
    for (const rank of [1,999999]) {
      const b = read(stock.map(c => ({...c,edhrecRank:rank})).reverse(),{plan});
      assert.deepEqual(values(b),values(a));
      assert.deepEqual(b.parts.map(p => [p.key,p.points]).sort(),a.parts.map(p => [p.key,p.points]).sort());
    }
  }
});

test("the same full-list evaluator gives the projection, fresh read and inverse change", () => {
  const add = CS.slimCard(require("./fixtures/tune-oracle.json").cards["Yarus, Roar of the Old Gods"]);
  const out = stock.find(c => c.name === "Lifecrafter's Bestiary");
  const changed = swap(stock,out.name,add);
  const a = read(stock), b = read(changed);
  const after = read(JSON.parse(JSON.stringify(changed)));
  const undo = read(swap(changed,add.name,out));
  assert.deepEqual(values(b),values(after));
  assert.deepEqual(values(undo),values(a));
  for (const [from,to] of [[a,b],[b,undo],[a,undo]]) {
    const delta = CS.swapImpact(from,to);
    assert.equal(delta.quality,to.quality-from.quality);
    assert.equal(delta.power,Math.round(10*(to.power.ten-from.power.ten))/10);
  }
});

test("two-card evidence changes bracket independently of power and leaves on undo", () => {
  const pool = require("../combos/_pool.json");
  const pair = pool.combos.find(c => c.id === "690-3966");
  assert.deepEqual(pair.cards.slice().sort(),["Exquisite Blood","Sanguine Bond"]);
  const cards = require("./fixtures/scryfall_search_all_p2.json").data;
  const card = name => CS.slimCard(cards.find(c => c.name === name));
  const commander = card("Sheoldred, the Apocalypse"), before = card("Braids, Arisen Nightmare");
  const base = [commander,card("Sanguine Bond"),before];
  const next = swap(base,before.name,card("Exquisite Blood"));
  for (const key of ["pool","own"]) {
    const opts = {commanders:[commander.name], colors:["B"], basics:{Swamp:97},
      source:{...options.source,[key]:{v:1,combos:[pair]}}};
    const a = read(base,opts), b = read(next,opts), back = read(base,opts);
    assert.deepEqual(a.combos,[]);
    assert.deepEqual(b.combos,[pair.id]);
    const unknown=read(next,{...opts,source:options.source});
    assert.ok(b.bracket.n > a.bracket.n && b.bracket.n > unknown.bracket.n);
    assert.deepEqual(b.power,unknown.power);
    assert.equal(CS.swapImpact(a,b).bracket,b.bracket.n-a.bracket.n);
    assert.deepEqual(values(back),values(a));
    assert.deepEqual(back.combos,[]);
  }
});

test("putting a land in hand cannot replace a repeatable mana source for the ramp target", () => {
  const trail = stock.find(c => c.name === "Trail of Mystery");
  const signet = stock.find(c => c.name === "Arcane Signet");
  const rest = stock.filter(c => c !== trail && c !== signet);
  const count = card => read(rest.concat(card),{basics:{Forest:1}}).parts.find(p => p.key === "ramp").have;
  assert.match(trail.oracle,/into your hand/i);
  assert.equal(count(signet),count(trail)+1);
});

const worf = set.find(d => d.name === "Klingon Fury").cards.map(({card,qty}) => ({...CS.slimCard(card),copies:qty}));
const team = {commanders:[worf[0].name],colors:worf[0].colorIdentity};
const disenchant = CS.slimCard(require("./fixtures/scryfall_search_removal.json").data.find(c=>c.name==="Disenchant"));

test("a Bracket 2 list can improve without moving bracket and outscore a disjoint Bracket 4 list",()=>{
  const start=read(worf,team);
  const out=worf.find(c=>c.name==="Disrupt Decorum");
  const next=read(swap(worf,out.name,disenchant),team);
  assert.equal(start.bracket.n,2);
  assert.equal(next.bracket.n,2);
  assert.ok(next.power.ten>start.power.ten && next.quality>start.quality);
  assert.ok(CS.supportsStrength(start,next,disenchant,out,2));
  assert.ok(!CS.supportsStrength(start,start,disenchant,out,2));
  assert.ok(!CS.supportsStrength(start,{...next,comboReady:false},disenchant,out,2));
  assert.ok(!CS.supportsStrength(start,{...next,bracket:{n:3}},disenchant,out,2));
  assert.ok(!CS.supportsStrength({...start,bracket:{n:4}},{...next,bracket:{n:4}},disenchant,out,2));
  for(const name of ["The Promise of Kahless","Curzon Dax, Bound by Blood"]){
    const cut=worf.find(c=>c.name===name);
    const b=read(swap(worf,name,disenchant),team);
    assert.ok(b.power.ten>start.power.ten && b.quality>start.quality);
    assert.equal(CS.supportsStrength(start,b,disenchant,cut,2),false,"Klingon payoff");
  }
  // Change only metadata. A bracket threshold must never award or remove points.
  const boosted=worf.map((c,i)=>({...c,gameChanger:i>=1 && i<=4}));
  const same=read(boosted,team);
  assert.equal(same.bracket.n,4);
  assert.deepEqual(same.power,start.power);
  const disjoint=read(boosted.slice(0,5),{...team,basics:{Plains:95}});
  assert.equal(disjoint.bracket.n,4);
  assert.ok(disjoint.power.ten<start.power.ten);
  const denial={...out,name:"Armageddon",manaCost:"{3}{W}",oracle:"Destroy all lands.",text:"Destroy all lands."};
  const changed=read(swap(worf,out.name,denial),team);
  assert.ok(changed.bracket.n>start.bracket.n);
  assert.deepEqual(changed.power,start.power);
});

function fixture(i,oracle,frontType="Sorcery",manaCost="{2}",cmc=2) {
  return {name:"Fixture "+i,id:"example-"+i,oracle,text:oracle,frontType,typeLine:frontType,manaCost,cmc,copies:1,colorIdentity:[]};
}

test("100 quality is attainable, and a high early-access deck has no four-point ceiling",()=>{
  // Deliberately artificial role densities exercise both boundaries without
  // making a claim about the power or legality of a real Commander list.
  const effects=[
    [20,"{T}: Add one mana of any color.","Artifact"],
    [20,"Draw two cards."],[12,"Destroy target creature."],
    [3,"Destroy all creatures."],[6,"Permanents you control gain hexproof and indestructible until end of turn.","Instant"]
  ];
  const list=[worf[0]];
  for(const [n,effect,type] of effects) for(let i=0;i<n;i++) list.push(fixture(list.length,effect,type));
  const a=read(list,{...team,basics:{Plains:38}});
  assert.equal(a.quality,100);
  assert.equal(a.bracket.n,2);
  assert.ok(a.power.ten>6 && a.power.ten<10);
  assert.ok(a.parts.every(p=>p.points===p.max));
  assert.ok(a.power.rows.every(p=>p.chance>0 && p.chance<=a.draw.turnThree));
  const flags=list.map((c,i)=>({...c,gameChanger:i>0 && i<=7}));
  const b=read(flags,{...team,basics:{Plains:38}});
  assert.equal(b.bracket.n,5);
  assert.equal(b.power.ten,a.power.ten);
  assert.equal(b.quality,a.quality);
});

test("fixed checklist protection gain does not expand the selected-plan consistency gate",()=>{
  // Deliberately artificial but complete list with a known printed direct effect.
  const body=fixture("plain-out","","Creature","{3}",3);
  const protect=fixture("shield","Permanents you control gain hexproof and indestructible until end of turn.","Instant");
  const list=[worf[0],body].concat(Array.from({length:60},(_,i)=>fixture("blank-"+i,"","Creature","{3}",3)));
  const changed=swap(list,body.name,protect);
  const opts={...team,basics:{Plains:38}};
  for (const plan of [options.plan,{v:1,runs:["go-wide"],wins:"aggro"},{v:2,runs:["go-wide","aristocrats","combats"],wins:["aggro","drain"],off:[]}]) {
    const a=read(list,{...opts,plan}),b=read(changed,{...opts,plan});
    assert.ok(a.ok&&b.ok);
    assert.equal(b.quality-a.quality,4);
    assert.ok(b.power.ten>a.power.ten);
    // This is an eligibility check, not a claim that the replacement wins games.
    assert.equal(CS.strengthCandidate(a,protect,body),plan.runs.length===0);
    assert.equal(CS.supportsStrength(a,b,protect,body,2),plan.runs.length===0);
  }
});

test("joint chance agrees with exact one-hit and two-hit sampling without replacement",()=>{
  // With 97 lands the land condition is automatic, including two spell draws.
  const one=fixture("one","Draw two cards."), two=fixture("two","Draw two cards.");
  const drawRow=(deck,basics)=>read([worf[0]].concat(deck),{...team,basics}).power.rows.find(r=>r.key==="draw");
  assert.ok(Math.abs(drawRow([one],{Plains:98}).chance-10/99)<1e-10);
  assert.ok(Math.abs(drawRow([one,two],{Plains:97}).chance-(1-89*88/(99*98)))<1e-10);
  const stub=fixture("blank","","Creature");
  assert.equal(drawRow([one,{...stub,copies:96}],{Plains:2}).chance,0);
  // Exactly three land cards plus one draw spell must all be among ten.
  assert.ok(Math.abs(drawRow([one,{...stub,copies:95}],{Plains:3}).chance-
    (10*9*8*7)/(99*98*97*96))<1e-10);
  const cost={...one,manaCost:"{W}{W}"};
  assert.equal(drawRow([cost],{Plains:1,Mountain:97}).count,0);
  assert.equal(drawRow([cost],{Plains:2,Mountain:96}).count,1);
  assert.equal(drawRow([{...one,manaCost:"{X}{W}"}],{Plains:98}).count,0);
});

test("the same 100 cards score the same whichever themes or wins are picked, and themes are counted apart",()=>{
  let decks=0;
  for(const d of set){
    const deck=d.cards.map(({card,qty})=>({...CS.slimCard(card),copies:qty}));
    const o={commanders:[deck[0].name],colors:deck[0].colorIdentity};
    const none=read(deck,o);
    if(!none.ok) continue;
    decks++;
    assert.ok(none.parts.some(p=>p.key==="protection" && p.max===20),d.name);
    assert.deepEqual(none.themes,[]);
    const plans=CS.PLAN_RUNS.map(k=>({v:1,runs:[k],wins:null}))
      .concat(CS.PLAN_WINS.map(k=>({v:1,runs:[],wins:k})),
        {v:1,runs:CS.PLAN_RUNS.slice(0,2),wins:"drain"},
        {v:2,runs:CS.PLAN_RUNS.slice(0,3),wins:["aggro","drain"],off:["stax"]},
        {v:2,runs:CS.PLAN_RUNS,wins:CS.PLAN_WINS,off:[]});
    for(const plan of plans){
      const a=read(deck,{...o,plan}),label=d.name+" "+JSON.stringify(plan);
      assert.equal(a.quality,none.quality,label);
      assert.deepEqual(a.parts,none.parts,label);
      assert.deepEqual(a.power,none.power,label);
      assert.equal(a.bracket.n,none.bracket.n,label);
      assert.deepEqual(a.themes.map(t=>t.key).sort(),plan.runs.slice().sort(),label);
      a.themes.forEach(t=>assert.ok(Number.isInteger(t.have) && t.have>=t.names.length && t.label && !("points" in t),label));
    }
  }
  assert.ok(decks>=1);
  console.log("decks scored under every theme: "+decks+" of "+set.length);
});

test("a swap reports theme counts apart from the score, and only when both sides picked the same themes",()=>{
  const plan={v:2,runs:["go-wide","lands"],wins:[],off:[]};
  const before=read(stock,{plan}),wide=before.themes.find(t=>t.key==="go-wide");
  const out=stock.find(c=>c.name===wide.names[0]);
  const after=read(stock.map(c=>c===out ? {...CS.slimCard({id:"blank",name:"Blank Body",type_line:"Creature",oracle_text:"",cmc:3,color_identity:[]}),copies:1} : c),{plan});
  const diff=CS.swapImpact(before,after),row=diff.themes.find(t=>t.key==="go-wide");
  assert.equal(row.from,wide.have);
  assert.equal(row.to,wide.have-1);
  assert.ok(!diff.changes.some(c=>/^plan-/.test(c.key)));
  assert.equal(CS.swapImpact(before,read(stock)),null);
});

test("tutors, rituals, metadata and selected goals cannot buy an early strength increase",()=>{
  const plain=fixture("body","","Creature");
  for(const spell of [
    fixture("tutor","Search your library for a card, put that card into your hand, then shuffle."),
    fixture("ritual","Add {B}{B}{B}.","Instant","{B}",1),
    {...plain,gameChanger:true,edhrecRank:1}
  ]){
    assert.equal(CS.strengthRole(spell),"");
    assert.equal(read([worf[0],spell],{...team,basics:{Swamp:98}}).power.ten,0);
  }
  const plan={v:1,runs:["go-wide","kindred"],wins:"aggro",skipped:false};
  const selected=read(worf,{...team,plan});
  assert.equal(selected.parts.reduce((s,x)=>s+x.max,0),100);
  assert.deepEqual(read(worf,team).power,selected.power);
  assert.equal(CS.strengthRole({...disenchant,oracle:disenchant.oracle+" Discard your hand."}),"");
});

test("the public Zurgo export resolves to 100 and a land swap loses ramp despite better land access",()=>{
  const cards=require("./fixtures/scryfall_deck.json").data;
  const text=require("node:fs").readFileSync(require("node:path").join(__dirname,"fixtures/zurgo_export.txt"),"utf8");
  const deck=CS.deckSlimsFrom(CS.parseExport(text).cards.map(line=>({
    line,card:cards.find(c=>CS.nameKey(c.name)===CS.nameKey(line.name))
  })));
  const opts={commanders:["Zurgo Stormrender"],colors:["R","W","B"],source:{pool:require("../combos/_pool.json")}};
  const a=read(deck,opts);
  const path=CS.slimCard(require("./fixtures/scryfall_recs.json").data.find(c=>c.name==="Path of Ancestry"));
  const signet=deck.find(c=>c.name==="Arcane Signet");
  const b=read(swap(deck,signet.name,path),opts);
  assert.equal(a.draw.lands,32);
  assert.equal(a.draw.library,99);
  assert.equal((100*a.draw.opening).toFixed(1),"69.3");
  assert.equal((100*a.draw.turnThree).toFixed(1),"68.9");
  assert.equal(a.counts.ramp,10);
  assert.equal(b.counts.ramp,9);
  assert.ok(b.draw.turnThree>a.draw.turnThree && b.quality<a.quality);
  assert.equal(CS.supportsStrength(a,b,path,signet,2),false);
  assert.deepEqual(values(read(swap(b.cards,path.name,signet),opts)),values(a));
});

test("direct low-cost effects never erase printed restrictions or invent a role",()=>{
  const effects=[
    ["Exile target creature. Its controller gains life equal to its power.","removal"],
    ["Destroy target permanent. Its controller creates a 3/3 green Beast creature token.","removal"],
    ["Permanents you control gain hexproof and indestructible until end of turn.","protection"],
    ["Counter target noncreature spell.","protection"],
    ["You draw two cards and lose 2 life.","draw"]
  ];
  for(const [line,role] of effects) {
    assert.equal(CS.strengthRole(fixture(role,line,"Instant")),role);
    for(const text of [line+" Skip your next turn.","As an additional cost to cast this spell, discard your hand.\n"+line]){
      assert.equal(CS.strengthRole(fixture(role,text,"Instant")),"");
    }
  }
});

test("the Themes panel names only cards whose own words make the theme happen", () => {
  const card = text => ({text});
  const yes = (l,text) => assert.equal(CS.themeShown(card(text),"gives",l),true,text);
  const no = (l,text) => assert.equal(CS.themeShown(card(text),"gives",l),false,text);
  yes("untap","Untap all permanents you control during each other player's untap step.");
  yes("untap","{T}: Untap another target artifact.");
  yes("untap","Untap target artifact, creature, or land.");
  yes("untap","Untap up to two target artifacts and/or creatures.");
  yes("untap","Untap all creatures you control. Untap target land.");
  no("untap","Untap all other creatures you control and after this phase, there is an additional combat phase.");
  no("untap","Untap all creatures that attacked this turn. After this main phase, there is an additional combat phase.");
  no("untap","Untap target creature you control. (Its lands stay tapped.)");
  yes("blink","Exile target creature you control, then return it to the battlefield under its owner's control.");
  yes("blink","Exile any number of target nonland permanents you control. Return those cards to the battlefield at the beginning of the next end step.");
  yes("blink","Return target creature you control to its owner's hand.");
  no("blink","You may have this creature enter as a copy of a creature card in a graveyard.");
  no("blink","Return target creature card from your graveyard to the battlefield.");
  // A reward side and every other theme stay as they were.
  assert.equal(CS.themeShown(card("When this creature enters, draw a card."),"wants","blink"),true);
  assert.equal(CS.themeShown(card("Create a 1/1 white Soldier creature token."),"gives","bodies"),true);
  for (const {cards,commanders} of set) {
    const slims = cards.map(({card,qty}) => ({...CS.slimCard(card),copies:qty}));
    const syn = CS.deckSynergy(CS.deckProfile(slims,commanders[0]),slims);
    for (const t of syn.themes) {
      assert.ok(t.gives>0 && t.wants>0 && t.giveNames.length && t.wantNames.length);
      const same = syn.plan.find(p => p.label===t.label), words = CS.SYN_LABELS[t.label];
      assert.deepEqual([t.giveWords,t.wantWords].sort(),[words.g,words.w].sort());
      if (t.label==="big") {
        // The card that puts others into play makes it happen. The big cards are what it's for.
        assert.deepEqual([t.gives,t.wants,t.giveWords],[same.wants,same.gives,words.w]);
        continue;
      }
      assert.ok(t.gives<=same.gives && t.wants===same.wants);
      if (t.label!=="untap" && t.label!=="blink") assert.equal(t.gives,same.gives);
    }
  }
});
