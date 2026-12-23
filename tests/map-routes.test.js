// Direct checks for applying and removing one card, independent alternatives,
// exact proof, failure conditions and no inferred ranking from graph degree.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), CS = require("../core");
const page = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const [read, delta] = new Function("CS", page.slice(page.indexOf("var printedFacts ="), page.indexOf("function playerCardText(")) +
  "\nreturn [interactionReport, interactionDelta]")(CS);
const stocks = require("./fixtures/manafold_precons_c80.json").decks.map(d=>d.cards.map(x=>CS.slimCard(x.card)));
const examples = ["map-life","map-events","map-victory"].flatMap(name=>require("./fixtures/"+name+".json").cards.map(CS.slimCard));
function get(name) {
  const card=examples.concat(stocks.flat()).find(c=>c.name===name);
  assert.ok(card,name);
  return card;
}
const of = (...names)=>names.map(get);
const paths = xs=>read(xs,xs[0]).paths.map(p=>p.id);
const has = (xs,kind)=>read(xs,xs[0]).evidence.some(e=>e.mechanic===kind);
test("grouped options are real, disjoint and supported by full type or Oracle evidence",()=>{
  for(const deck of stocks) {
    const {paths,edges,evidence}=read(deck,deck[0]);
    assert.ok(paths.length>0);
    for (const p of paths) {
      const used=new Set();
      for(const s of p.steps) for(const o of s.options||[s]) {
        assert.ok(deck.includes(o.card));
        assert.ok(o.proof && (o.card.oracle.includes(o.proof)||o.proof==="Type: "+o.card.frontType));
        assert.ok(!used.has(o.card.id));used.add(o.card.id);
      }
    }
    assert.equal(edges.length,new Set(edges.map(e=>[e.from.id,e.to.id].sort().join("/"))).size);
    assert.equal(evidence.length,edges.reduce((n,e)=>n+1+(e.also||[]).length,0));
    for(const e of evidence) {
      assert.ok(e.mechanic && e.reason && e.condition && !e.score);
      assert.ok(e.from!==e.to && deck.includes(e.from) && deck.includes(e.to));
    }
  }
});
test("a single lost option is distinct from a broken route and reversal is symmetric",()=>{
  const d=stocks[2],start=read(d,d[0]);
  const edit=name=>read(d.filter(s=>s.name!==name),d[0]);
  const lost=delta(start,edit("Sidar Kondo of Jamuraa")).lost;
  assert.deepEqual(lost.filter(k=>k.startsWith("route|")).sort(),["route|evade-double","route|evade-turn"]);
  const fewer=edit("Boltbender"),only=delta(start,fewer);
  assert.ok(only.lost.some(k=>k.startsWith("evade-turn|Attacker|")));
  assert.ok(!only.lost.includes("route|evade-turn"));
  assert.deepEqual(only.lost,delta(fewer,start).gained);
  assert.deepEqual(delta(start,start),{lost:[],gained:[]});
  assert.ok(start.conflicts.some(e=>e.mechanic==="evade-buff"));
  assert.ok(!edit("Duskana, the Rage Mother").conflicts.some(e=>e.mechanic==="evade-buff"));
  const noBasics=stocks[3].filter(c=>!c.frontType.includes("Basic"));
  assert.ok(!paths(noBasics).includes("copy-lands"));
});
test("graveyard cost, recurrence and actual death are separate requirements",()=>{
  const support=of("Reassembling Skeleton","Viscera Seer","Zulaport Cutthroat");
  assert.ok(paths(support).includes("sacrifice-loop"));
  for(const c of support) assert.ok(!paths(support.filter(x=>x!==c)).includes("sacrifice-loop"));
  const stopped=read(support.concat(get("Rest in Peace")),null);
  assert.ok(stopped.paths.find(p=>p.id==="sacrifice-loop").gates.length);
  assert.ok(stopped.conflicts.some(e=>e.mechanic==="graveyard-exile"));
  assert.ok(!paths([{...support[0],oracle:"{B}: Return this card from your graveyard to your hand."},...support.slice(1)]).includes("sacrifice-loop"));
  const life=of("Reassembling Skeleton","Soul Warden","Ajani's Pridemate");
  assert.ok(paths(life).includes("life-return"));
  assert.equal(read(life.concat(get("Solemnity")),null).paths[0].gates.length,1);
});
test("entry and life payoff in opposite directions count as one pair",()=>{
  const cards=of("Soul Warden","Vito, Thorn of the Dusk Rose");
  const report=read(cards,null);
  assert.equal(report.edges.length,1);
  assert.equal(report.evidence.length,2);
  assert.deepEqual(report.evidence.map(e=>e.from.name).sort(),cards.map(c=>c.name).sort());
  assert.deepEqual(report.evidence.map(e=>e.mechanic).sort(),["entry-life","life-payoff"]);
});
test("cast versus entry, timing, explicit type limits and minimum targets",()=>{
  const spell=of("Opt","Archmage Emeritus","Riku of Two Reflections");
  assert.match(read(spell,null).paths.find(p=>p.id==="copy-draw").risk,/still allows the copy and second draw/);
  const riku=stocks.find(d=>d[0].name==="Riku of Two Reflections");
  assert.match(read(riku,riku[0]).paths.find(p=>p.id==="copy-lands").risk,/trigger can still copy/);
  assert.ok(!paths([{...spell[0],frontType:"Land"},...spell.slice(1)]).includes("copy-draw"));
  assert.ok(has(of("Ornithopter","Jhoira, Weatherlight Captain"),"historic-cast"));
  assert.ok(!has(of("Elvish Mystic","Jhoira, Weatherlight Captain"),"historic-cast"));
  assert.ok(has(of("Mesa Enchantress","Rhystic Study"),"enchantment-cast"));
  assert.ok(has(of("Setessan Champion","Rhystic Study"),"enchantment-entry"));
  assert.ok(!has(of("Setessan Champion","Mesa Enchantress"),"enchantment-entry"));
  assert.ok(has(of("Evolving Wilds","Lotus Cobra","Forest"),"landfall"));
  assert.ok(!has(of("Evolving Wilds","Lotus Cobra"),"landfall"));
  assert.ok(has(of("Foundry Inspector","Mind Stone"),"artifact-cost"));
  assert.ok(!has(of("Foundry Inspector","Ornithopter"),"artifact-cost"));
  const engine=of("Opt","Young Pyromancer","Soul Warden","Sanguine Bond");
  assert.ok(paths(engine).includes("token-loss"));
  assert.ok(!paths(engine.slice(0,-1)).includes("token-loss"));
});
test("a particular starter can be lost without losing the life cycle",()=>{
  const cards=of("Exquisite Blood","Sanguine Bond","Gray Merchant of Asphodel","Torpor Orb");
  const before=read(cards,null), after=read(cards.filter((_,i)=>i!==2),null);
  const cycle=before.paths.find(p=>p.id==="gain-drain");
  assert.equal(cycle.steps[0].optional,true);
  assert.match(cycle.gates[0].reason,/starter.*another life event/);
  assert.ok(!delta(before,after).lost.includes("route|gain-drain"));
  assert.equal(after.paths.find(p=>p.id==="gain-drain").gates.length,0);
});
test("restrictions flag affected winning sequences only while active",()=>{
  const deck=of("Thassa's Oracle","Demonic Consultation","Rule of Law","Torpor Orb","Solemnity");
  const w=read(deck,null).paths.find(p=>p.id==="empty-devotion");
  assert.deepEqual(w.gates.map(e=>e.from.name).sort(),["Rule of Law","Torpor Orb"]);
  assert.ok(!paths(deck.slice(1)).includes("empty-devotion"));
});

// CR 111.7, 700.4, 701.21 and 603.10a. A creature token can die even
// though it subsequently ceases to exist. The exact trigger sets the limit.
test("death draws respect self sacrifice, token permission and another",()=>{
  const cards=require("./fixtures/scryfall_2026-11-23_decks.json").wilhelt;
  const from=name=>CS.slimCard({...cards.find(c=>c.name===name),layout:"normal"});
  const liliana=from("Liliana, Dreadhorde General"), feeder=from("Carrion Feeder");
  const elder=get("Sakura-Tribe Elder");
  function draw(source,target){
    return read([source,target],null).evidence.find(e=>e.mechanic==="sacrifice-draw");
  }
  assert.match(draw(elder,liliana).condition,/this creature itself.*token counts too/);
  assert.match(draw(feeder,liliana).condition,/creature you control.*token counts too/);
  const only={...liliana,oracle:"Whenever a nontoken creature you control dies, draw a card."};
  assert.match(draw(feeder,only).condition,/must be a nontoken/);
  assert.doesNotMatch(draw(feeder,only).condition,/token counts too/);
  const other={...liliana,oracle:"Whenever another creature you control dies, draw a card.",frontType:"Creature"};
  assert.match(draw(feeder,other).condition,/token counts.*cannot count its own death/);
  assert.equal(draw(feeder,{...only,oracle:"Whenever a creature an opponent controls dies, draw a card."}),undefined);
});
