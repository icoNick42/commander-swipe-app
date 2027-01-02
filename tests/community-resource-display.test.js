"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),test=require("node:test"),crypto=require("node:crypto");
const root=path.join(__dirname,".."),C=require("../core"),data=require("../data/community-resource-display.json"),fixtures=require("./fixtures/community-resource-proof.json");
const app=fs.readFileSync(path.join(root,"index.html"),"utf8"),first=app.indexOf("function resourceSourceProjection("),last=app.indexOf("// Display types only. DOM restoration",first);
assert.ok(first>=0&&last>first);
const {projection,matches,create}=new Function(app.slice(first,last)+"\nreturn {projection:resourceSourceProjection,matches:resourceSlimMatchesProjection,create:createResourceLabelRegistry};")();
const sha=s=>crypto.createHash("sha256").update(s).digest("hex");
test("sidecar contains only the 35 reviewed display terms, 1924 canonical identities, and 1964 bounded source witnesses",()=>{
 assert.equal(data.schema,"cc-community-display-v2");
 assert.deepEqual(data.labels,["Impulse Draw","Impulse Selection","Looting","Rummaging","Cantrip","Clue Engine","Group Draw","Mana Rock","Mana Dork","Ritual","Extra Land Drop","Fog","Stifle Effect","Soft Counter","Edict","Blink / Flicker","Self-Mill","Free Sacrifice Outlet","Blood Artist Effect","Regrowth Effect","Reanimation","Graveyard Hate","Landfall","Anthem","Typal Lord","Token Doubler","Token Increaser","Overrun Effect","Wheel","Slowtrip","Extra Turn","Extra Combat","Silence Effect","Tutor","Cost Reducer"]);
 const entries=Object.entries(data.cards);assert.equal(entries.length,1924);let count=0,overlap=0;
 for(const [oid,[hash,labels]] of entries){
  assert.match(oid,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);assert.match(hash,/^[0-9a-f]{64}$/);assert.ok(labels.length===1||labels.length===2);if(labels.length===2)overlap++;
  assert.equal(new Set(labels.map(x=>x[0])).size,labels.length);count+=labels.length;
  for(const [k,indices,qualifier] of labels){assert.ok(Number.isInteger(k)&&data.labels[k]);assert.ok(indices.length>0&&indices.length<=3);assert.equal(new Set(indices).size,indices.length);assert.ok(indices.every(x=>Number.isInteger(x)&&x>=0));assert.equal(typeof qualifier,"string");}
 }
 assert.equal(count,1964);assert.equal(overlap,40);
 assert.equal(data.cards["85113e73-26f7-4938-b7a7-607e704af0ca"],undefined,"incorrect delayed cantrip witness withheld");
});
test("actual selected public Oracle fixtures bind only their valid source/label/line evidence",async()=>{
 const r=create(()=>data,sha,()=>{});let yes=0,no=0;
 for(const x of fixtures.cards){
  r.observe(x.raw);const slim=C.slimCard(x.raw),n=await r.lookup(slim);
  if(x.expected){assert.ok(n,x.raw.name);assert.ok(n.current());assert.deepEqual(n.notes,x.expected);
   const p=projection(x.raw);assert.ok(matches(slim,p));const rec=data.cards[x.raw.oracle_id];assert.equal(sha(JSON.stringify(p)),rec[0]);assert.deepEqual(n.notes,rec[1].map(([k,ii,q])=>({label:data.labels[k],qualifier:q,lines:ii.map(i=>x.raw.oracle_text.split("\n")[i])})));yes++;
  }else{assert.equal(n,null,x.raw.name);no++;}
 }
 assert.ok(yes===77&&no===6);
});
test("raw missing/malformed/changed, case-alias and slim disagreement abstain",async()=>{
 const x=fixtures.cards.find(x=>x.expected?.some(n=>n.label==="Impulse Draw")).raw,s=C.slimCard(x);
 for(const changed of [{oracle_text:x.oracle_text+"."},{layout:"transform"},{mana_cost:"{99}"},{cmc:99},{keywords:["bogus"]},{color_identity:["Z"]},{oracle_id:x.oracle_id.toUpperCase()},{card_faces:[{}]},{legalities:{commander:"banned"}}]){
  let invalidated=[];const r=create(()=>data,sha,id=>invalidated.push(id));r.observe(x);const n=await r.lookup(s);assert.ok(n);r.observe({...x,...changed});assert.ok(invalidated.includes(x.oracle_id));assert.equal(await r.lookup(s),null);assert.ok(!n.current());
 }
 const r=create(()=>data,sha,()=>{});assert.equal(await r.lookup(s),null);r.observe(x);assert.equal(await r.lookup({...s,oracle:s.oracle+"x"}),null);
 const hostile={...x};let getters=0;Object.defineProperty(hostile,"card_faces",{get(){getters++;throw Error("forbidden");}});assert.equal(projection(hostile),null);assert.equal(getters,0);
});
test("late digest cannot decorate stale source; unavailable or invalid data falls back",async()=>{
 const x=fixtures.cards.find(x=>x.expected?.some(n=>n.label==="Impulse Draw")).raw,s=C.slimCard(x);let release;
 const r=create(()=>data,()=>new Promise(v=>release=v),()=>{});r.observe(x);const pending=r.lookup(s);
 await new Promise(resolve=>setImmediate(resolve));r.observe({...x,oracle_text:x.oracle_text+"!"});release(sha(JSON.stringify(projection(x))));assert.equal(await pending,null);
 for(const bad of [null,{}, {...data,labels:["fake"]},{...data,cards:{[x.oracle_id]:[data.cards[x.oracle_id][0],[[0,[99999],"Effect"]]]}}]){
  const z=create(()=>bad,sha,()=>{});z.observe(x);assert.equal(await z.lookup(s),null);
 }
});
test("sidecar exact bytes pinned before parsing and a structurally valid mutation is rejected",async()=>{
 const first=app.indexOf("async function loadVerifiedResourceSidecar("),end=app.indexOf("function resourceDigestBytes",first);
 const load=new Function(app.slice(first,end)+"\nreturn loadVerifiedResourceSidecar;")();
 const raw=fs.readFileSync(path.join(root,"data/community-resource-display.json")),expected="85681abc981ce0f6a4355c442a4e779f001d5b1de5f07d51d58b13d0d7a7ab0b";
 assert.ok(await load(()=>raw,sha,b=>b.toString("utf8"),expected));
 const altered=JSON.parse(raw);const firstKey=Object.keys(altered.cards)[0];altered.cards[firstKey][1][0][0]=(altered.cards[firstKey][1][0][0]+1)%altered.labels.length;
 assert.equal(await load(()=>Buffer.from(JSON.stringify(altered)),sha,()=>{throw Error("must not decode");},expected),null);
});
test("late hash cannot decorate a changed printing ID",async()=>{
 const x=fixtures.cards.find(x=>x.expected?.some(n=>n.label==="Impulse Draw")).raw,s=C.slimCard(x);let release;
 const r=create(()=>data,()=>new Promise(v=>release=v),()=>{});r.observe(x);const p=r.lookup(s);
 await new Promise(resolve=>setImmediate(resolve));s.id="00000000-0000-4000-8000-888888888888";release(sha(JSON.stringify(projection(x))));assert.equal(await p,null);
 const fresh=C.slimCard(x),z=create(()=>data,sha,()=>{});z.observe(x);const n=await z.lookup(fresh);assert.ok(n.current());fresh.id=s.id;assert.ok(!n.current());
});

test("community labels do not become another existing printed-rule effect note",()=>{
 const first=app.indexOf("function communityResourceEvidence("),end=app.indexOf("var queue = Promise.resolve()",first);
 const block=app.slice(first,end);assert.match(block,/class:"community-effect-note","aria-label":"Printed community functions"/);
 assert.doesNotMatch(block,/class:"effect-note"/);
 assert.match(app,/\.effect-note, \.community-effect-note \{ white-space: pre-line; overflow-wrap: anywhere; margin: 5px 0; \}/);
});

test("grouped notes reject duplicate labels, wrong family qualifier, malformed second witness",async()=>{
 const x=fixtures.cards.find(x=>x.expected?.length===2).raw,s=C.slimCard(x),entry=data.cards[x.oracle_id];
 for(const second of [entry[1][0],[entry[1][1][0],[99999],entry[1][1][2]],[entry[1][1][0],entry[1][1][1],"You only"]]){
  const bad={...data,cards:{[x.oracle_id]:[entry[0],[entry[1][0],second]]}}; const r=create(()=>bad,sha,()=>{});r.observe(x);assert.equal(await r.lookup(s),null);
 }
});

test("all scoped display qualifiers stay exact and detail does not duplicate long scope",()=>{
 const a=app.indexOf("function resourceChipText(note)"),b=app.indexOf("function resourceCompatibleKeys(label)",a);
 const format=new Function(app.slice(a,b)+"\nreturn resourceChipText;")();
 const scoped=new Set(["Regrowth Effect","Reanimation","Free Sacrifice Outlet","Graveyard Hate","Blood Artist Effect","Token Doubler","Token Increaser","Typal Lord","Anthem","Overrun Effect","Landfall","Wheel","Slowtrip","Extra Turn","Extra Combat","Silence Effect","Tutor","Cost Reducer"]);
 let total=0;
 for(const [hash,notes] of Object.values(data.cards))for(const [id,indices,qualifier] of notes){
  const label=data.labels[id];if(!scoped.has(label))continue;total++;
  assert.equal(format({label,qualifier}),label+" · "+qualifier);
 }
 assert.equal(total,826);
 const first=app.indexOf("function communityResourceEvidence("),end=app.indexOf("var queue = Promise.resolve()",first);
 assert.match(app.slice(first,end),/text:note.label\+" — "\+note.qualifier/);
});

test("short keyboard picker reserves selection layout and points to full comparison functions",()=>{
 const a=app.indexOf("#tuneView .what-picker-compact-note {display:none;}"),b=app.indexOf("/* Analysis/Cards",a);
 assert.ok(a>=0&&b>a);const css=app.slice(a,b);
 assert.match(css,/@media\(max-height:420px\)/);
 assert.match(css,/#tuneView \.what-pick-out \.what-gallery-card \.tune-role-tags,\s*#tuneView \.what-pick-out \.what-picker-context #whatFunctionsIn \{display:none!important;\}/);
 assert.match(css,/#tuneView \.what-pick-out \.what-picker-compact-note \{display:block/);
 assert.match(app,/class:"what-picker-compact-note",text:"Compare cards, then inspect either card for details\."/);
 assert.match(app,/class:"community-effect-note","aria-label":"Printed community functions"/);
});
