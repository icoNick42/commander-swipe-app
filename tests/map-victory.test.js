// Public Oracle excerpts and dated source URLs in fixtures/map-victory.json.
// CR 104.2-4 (win, loss and mandatory loops), 115.1c-d and 608.2b (targets),
// 117.3 (priority), 603.3 and 603.6 (trigger and entry), 733.2a (shortcuts).
"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), CS=require("../core.js");
const src=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
const report=new Function("CS",src.slice(src.indexOf("var printedFacts ="),src.indexOf("function playerCardText("))+"\nreturn interactionReport;")(CS);
const deck=require("./fixtures/map-victory.json").cards.map(CS.slimCard);
const card=name=>deck.find(c=>c.name===name);
const routes=cards=>report(cards,null).paths.filter(p=>p.kind==="win");
function line(id,...names) {
  const cards=names.map(card);
  assert.ok(cards.every(Boolean));
  const result=routes(cards).filter(p=>p.id===id);
  assert.equal(result.length,1,id);
  const p=result[0];
  assert.deepEqual(p.steps.map(s=>s.card.name),names);
  assert.ok(p.need && p.risk && p.outcome);
  for(const s of p.steps){
    assert.ok(s.role && s.action && s.proof && s.card.oracle.includes(s.proof));
  }
  return p;
}
const no=(...names)=>assert.deepEqual(routes(names.map(card)),[]);
const changes=(name,props)=>({...card(name),...props});
const oracle="Thassa's Oracle", consult="Demonic Consultation", maniac="Laboratory Maniac";
const approach="Approach of the Second Sun", reversal="Narset's Reversal";
const heliod="Heliod, Sun-Crowned", ball="Walking Ballista", tri="Triskelion";
const druid="Devoted Druid", vizier="Vizier of Remedies";
const kiki="Kiki-Jiki, Mirror Breaker", bell="Village Bell-Ringer", tremors="Impact Tremors";
const blood="Exquisite Blood", bond="Sanguine Bond", merchant="Gray Merchant of Asphodel";

// CR 201.4, 121.4 and 121.6a. The entry check and a draw replacement differ.
test("empty library requires the right timing and, for the replacement, a draw",()=>{
  const a=line("empty-devotion",oracle,consult);
  assert.match(a.steps[1].action,/response.*absent/);
  assert.match(a.risk,/Torpor Orb.*forced draw/);
  for(const draw of ["Opt","Brainstorm"]){
    const b=line("empty-draw",maniac,consult,draw);
    assert.match(b.risk,/replacement.*lose/);
  }
  no(maniac,consult);
  no(oracle,"Tainted Pact"); // repeated names can stop the exile
  no(maniac,consult,"Ponder"); // not a verified instant
  assert.deepEqual(routes([card(consult),changes(oracle,{frontType:"Sorcery"})]),[]);
});

// CR 707.10. The original cast counts. A copy put on the stack isn't cast.
test("Approach must return to hand and be cast from it again",()=>{
  const p=line("return-recast",approach,reversal);
  assert.match(p.steps[1].action,/copy was never cast/);
  assert.match(p.outcome,/from hand again/);
  assert.match(p.need,/9 mana.*7 more.*16 total/);
  assert.match(line("return-recast",approach,"Remand").steps[1].action,/must be countered/);
  no(approach,"Reverberate");
  assert.deepEqual(routes([changes(approach,{name:"Different spell"}),card(reversal)]),[]);
});

// CR 120.3f, 122.1a, 702.15 and 704.5f. A 0/0 with one counter will die.
test("lifelink damage has a survival and targeting requirement",()=>{
  const a=line("lifelink-counter",heliod,ball);
  assert.match(a.need,/two counters/);assert.match(a.risk,/Solemnity/);
  assert.match(line("lifelink-counter",heliod,tri).need,/one counter/);
  assert.deepEqual(routes([changes(ball,{toughness:null}),card(heliod)]),[]);
  assert.deepEqual(routes([changes(ball,{oracle:card(ball).oracle.replace("any target","target creature")}),card(heliod)]),[]);
  no(heliod,"Aetherflux Reservoir");
});

// CR 106.4, 107.3a, 118.3, 118.11, 302.6 and 614.6. Replaced costs can
// still be paid. A rule prohibiting the action in the first place is different.
test("repeatable mana needs a legal tap and an actual mana outlet",()=>{
  const p=line("mana-counters",druid,vizier,ball);
  assert.match(p.need,/able to tap.*in hand.*main phase/);
  assert.match(p.steps[1].action,/cost still counts/);
  assert.match(p.steps[2].action,/twice X/);
  no(druid,vizier);no(druid,vizier,tri);
  assert.deepEqual(routes([card(druid),card(ball),changes(vizier,{oracle:card(vizier).oracle.replace("minus one","plus one")})]),[]);
});

test("token entry route needs a copyable untapper and damage, not combat assumptions",()=>{
  for(const u of [bell,"Zealous Conscripts","Pestermite"])for(const d of [tremors,"Witty Roastmaster"]){
    const p=line("copies-damage",kiki,u,d);
    assert.match(p.steps[0].action,/nonlegendary/);
    assert.match(p.risk,/Torpor Orb/);
  }
  no(kiki,bell);no(kiki,"Act of Treason",tremors);
  assert.deepEqual(routes([card(kiki),changes(bell,{frontType:"Legendary Creature"}),card(tremors)]),[]);
  assert.deepEqual(routes([card(kiki),card(bell),changes(tremors,{oracle:card(tremors).oracle.replace("a creature","a nontoken creature")})]),[]);
});

test("life cycles require a separate event and distinguish each opponent from a target",()=>{
  const p=line("gain-drain",blood,bond);
  assert.match(p.need,/outside event/);assert.match(p.steps[1].action,/target opponent/);
  assert.match(p.risk,/mandatory loop.*draw/);
  assert.match(line("gain-drain",merchant,blood,bond).steps[0].action,/positive black devotion/);
  assert.match(line("gain-drain","Bloodthirsty Conqueror","Marauding Blight-Priest").steps[1].action,/every opponent/);
  assert.match(line("gain-drain",blood,"Vito, Thorn of the Dusk Rose").steps[1].action,/legal target/);
  no(blood,"Tainted Remedy"); no(bond,"Blind Obedience");
});

test("all routes survive reordering, reject one changed ability and ignore missing pieces",()=>{
  const before=JSON.stringify(deck);
  const found=routes(deck);
  assert.equal(new Set(found.map(p=>p.id)).size,7);
  const key=p=>p.id+"/"+p.steps.map(s=>s.card.id).join("/");
  assert.equal(new Set(found.map(key)).size,found.length);
  assert.deepEqual(found.map(key).sort(),routes([...deck].reverse()).map(key).sort());
  assert.equal(JSON.stringify(deck),before);
  for(const p of found) {
    const pieces=p.steps.map(s=>s.card);
    for(const c of pieces) {
      // Removing the explicit starter may leave a cycle needing an external
      // event, but cannot retain a claim backed by the previous three cards.
      for(const patch of [{copies:0},{oracle:c.oracle+"\nOnly during combat."},{manaCost:"{99}"},{layout:"transform"}]){
        const candidate=pieces.map(x=>x===c?{...x,...patch}:x);
        assert.ok(!routes(candidate).some(q=>key(q)===key(p)));
      }
    }
  }
});
