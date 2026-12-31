// Run with Playwright available and a local preview URL or the published Pages URL.
// Usage: node tests/portable.playwright.js URL [chromium|webkit]. Uses fresh profiles and synthetic storage.
"use strict";
const { chromium, webkit } = require("playwright");
const answeringContext=require("./answer-commander.js");
const assert = require("node:assert/strict");
const { decks } = require("./fixtures/scryfall_2026-11-30_decks.json");
const CS = require("../core.js");
const engine=process.argv[3]||"chromium";
const url = process.argv[2] || "http://localhost:8000/";
const deck = decks.marrow.export.replace("1 Arcane Signet", "1 Arcane Signet (TRC) 485");
const all = Object.values(decks).flatMap(d => d.cards).map(c=>({...c,image_uris:{
  normal:"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="gray"/></svg>')
}}));
const picks = all.filter(c => !deck.includes(c.name) && !c.type_line.includes("Land") &&
  c.color_identity.every(x => x === "B")).slice(0, 36);
const cardviews = picks.map((c,i) => ({name:c.name, id:c.id, inclusion:100-i, num_decks:200, synergy:0.1}));
const errors = [];
async function start(browser, width, height, initial={}) {
  const ctx = await answeringContext(browser,{viewport:{width,height}, acceptDownloads:true,
    reducedMotion:"reduce", serviceWorkers:"block", hasTouch:width<900, isMobile:width<900});
  const p = await ctx.newPage();
  await p.addInitScript(data=>{for(const [k,v] of Object.entries(data))localStorage.setItem(k,v)},initial);
  p.setDefaultTimeout(url.startsWith("https://") ? 30000 : 6500);
  p.on("pageerror", e => {errors.push(e.message);console.error(e.stack);});
  await p.route("https://api.scryfall.com/**", route => {
    const ids = route.request().postDataJSON()?.identifiers;
    const data = ids ? ids.map(x=>all.find(c=> c.id===x.id || c.name===x.name ||
      (x.set && c.set===x.set.toLowerCase() && c.collector_number===x.collector_number))).filter(Boolean)
      : picks;
    return route.fulfill({json:{data, has_more:false}});
  });
  await p.route("https://json.edhrec.com/**", route => route.fulfill({json:{
    container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}}));
  await p.route("https://iconick42.github.io/commander-swipe-data/**", route => route.fulfill({json:{}}));
  await p.goto(url, {waitUntil:"domcontentloaded", timeout:60000});
  return p;
}
async function load(p){
  await p.fill("#exportText",deck);
  await p.click("#loadBtn");
  await afterOpen(p);
}
async function afterOpen(p){
  await p.waitForSelector("#app");
  await p.waitForSelector("#planSkipBtn, #stage .card");
  if (await p.isVisible("#planSkipBtn")) await p.click("#planSkipBtn");
  await p.waitForSelector("#stage .card");
  return p;
}
const mode = async (p,name) => p.click((p.viewportSize().width < 900 ? "#tab" : "#mode")+name);
const total = async p=>Number(await p.textContent("#deckTotal"));

const fs=require("node:fs/promises");
const snapshot=p=>p.evaluate(()=>Object.fromEntries(Object.entries(localStorage)));
const home=async p=>{await p.click("#deckBtn");await p.click("#newDeckSheetBtn");await p.waitForSelector("#setup");};
const openPanel=async p=>{await p.waitForTimeout(550);if(!await p.isVisible("#backupSave"))await p.click("#deckBackup summary");};
const status=async (p,needle)=>p.waitForFunction(n=>document.querySelector("#backupMessage").textContent.includes(n),needle);
const attach=async(p,file,needle="selected")=>{
 const chooser=p.waitForEvent("filechooser");
 await p.click("#backupChoose");
 const f=await chooser;
 await f.setFiles({name:"backup.json",mimeType:"application/json",buffer:Buffer.from(typeof file==="string"?file:JSON.stringify(file))});
 await status(p,needle);
};
const download=async p=>{
 const result=p.waitForEvent("download");
 await p.click("#backupSave");
 const d=await result;
 assert.match(d.suggestedFilename(),/^command-craft-\d{4}-\d{2}-\d{2}\.json$/);
 return JSON.parse(await fs.readFile(await d.path(),"utf8"));
};
async function verify(browser,w,h){
 const solo="Marrow-Gnawer";
 const base=CS.deckId(solo,CS.parseExport(deck).cards);
 const buildTime=1767225600000;
 const bid=CS.newBuildId(solo,buildTime);
 const draft=CS.newBuild({commander:solo,search:true,text:"1 "+solo,bracket:3},buildTime);
 draft.basics.Swamp=8;
 const seed={
   "unrelated:key":"private-stored-secret", "cs:settings":JSON.stringify({v:1,types:[],hideGameChangers:false}),
   "cs:commanderFavorites":JSON.stringify({v:1,names:["Secret User Choice"]}),
   "cs:keep:example":"private-stored-secret",
   ["cs:"+CS.buildKey(bid)]:JSON.stringify(draft)
 };
 const a=await start(browser,w,h,seed);
 const imports=[];
 a.on("request",r=>{if(r.method()==="POST")imports.push(r);});
 await load(a);
 const identifiers=CS.deckIdentifiers(CS.parseExport(deck).cards);
 assert.ok(identifiers.some(x=>x.set==="trc"&&x.collector_number==="485"));
 CS.chunk(identifiers,75).forEach((batch,i)=>{
   assert.equal(imports[i].url(),"https://api.scryfall.com/cards/collection");
   assert.deepEqual(imports[i].postDataJSON(),{identifiers:batch});
 });
 await a.click('#actions [data-choice="maybe"]');
 await mode(a,"Tune");
 await a.waitForSelector("#tuneView .tune-compare-open");
 assert.equal(await a.locator("#tuneView .tune-swap").count(),0);
 await a.click("#tuneView .tune-compare-open");
 assert.deepEqual(await a.locator("#tuneView .comparison-names h3").allTextContents(),["Cryptbreaker","Tainted Strike"]);
 await a.click("#tuneView .tune-swap");
 assert.equal(await total(a),100);
 await home(a);
 await openPanel(a);
 const original=await snapshot(a);
 const file=await download(a);
 assert.equal(file.decks.length,2);
 assert.ok(!/private-stored-secret|secret user choice|settings|commanderfavorites|cs:/i.test(JSON.stringify(file)));
 assert.deepEqual(await snapshot(a),original);
 const record=file.decks.find(e=>e.kind==="deck");
 assert.equal(record.id,base);
 assert.equal(record.record.text,deck);
 assert.equal(record.pairs.length,1);
 assert.equal(record.pairs[0].out,"Tainted Strike");
 assert.equal(record.pairs[0].name,"Cryptbreaker");
 assert.equal(record.state.history.length,2);
 await attach(a,file);
 assert.equal(await a.locator("#backupRows :checked").count(),0);
 assert.equal(await a.locator("#backupApply").isDisabled(),true);
 assert.deepEqual(await snapshot(a),original);
 await a.context().close();
 console.log(engine,w,"download, privacy, exact and active conflicts passed");

 const local={"elsewhere:key":"leave me", "cs:commanderFavorites":"not JSON"};
 const p=await start(browser,w,h,local);
 await openPanel(p);
 await p.evaluate(()=>sessionStorage.setItem("cs:last",JSON.stringify({v:1,text:"private"})));
 const via=await p.evaluate(()=>sessionStorage.getItem("cs:last"));
 const restoreLog=[];
 const observe=r=>{if(/^https?:/.test(r.url()))restoreLog.push([r.method(),r.url()]);};
 p.context().on("request",observe);
 const baseline=await snapshot(p);
 await attach(p,file);
 assert.equal(await p.locator("#backupRows :checked").count(),2);
 assert.equal(await p.evaluate(()=>document.body.scrollWidth<=innerWidth+1),true);
 await p.click("#backupCancel");
 assert.deepEqual(await snapshot(p),baseline);
 await attach(p,file);
 await p.click("#backupApply");
 await status(p,"Restored 2");
 const restored=await snapshot(p);
 assert.equal(await p.evaluate(()=>sessionStorage.getItem("cs:last")),via);
 for (const key of Object.keys(local))assert.equal(restored[key],baseline[key]);
 for (const key of ["cs:recent:"+base,"cs:deck2:"+base,"cs:swapUndo:"+base,"cs:build:"+bid]){
   assert.deepEqual(JSON.parse(restored[key]),JSON.parse(original[key]),key);
 }
 assert.equal(await p.locator(".recentopen").count(),1);
 assert.equal(await p.locator(".draft-open").count(),1);
 // Only the restored commander's cover may be looked up before a player opens a list.
 p.context().off("request",observe);
 for(const r of restoreLog)assert.deepEqual(r,["GET","https://api.scryfall.com/cards/named?exact="+encodeURIComponent(solo)]);
 console.log(engine,w,"audited restore", {coverLookups:restoreLog.length,uploads:0,importIdentifiers:identifiers.length});
 await p.click(".recentopen");
 await afterOpen(p);
 assert.equal(await total(p),100);
 await mode(p,"Add");
 assert.equal(await p.getAttribute("#undoBtn","aria-label"),"Undo swap");
 await p.click("#undoBtn");
 assert.equal(await total(p),100);
 assert.equal(await p.textContent("#segMaybe"),"1");
 await home(p);
 await p.click(".draft-open");
 if(await p.isVisible("#planSkipBtn"))await p.click("#planSkipBtn");
 await p.waitForSelector("#app");
 await p.waitForFunction(()=>Number(document.getElementById("deckTotal").textContent)===9);
 assert.equal(await total(p),9);
 await p.context().close();
 console.log(engine,w,"preview cancel, fresh-profile restore, printed imports, swap undo, draft basics passed");

 const b=await start(browser,w,h,local);
 await openPanel(b);
 const initial=await snapshot(b);
 const fake = "01234567-89ab-cdef-1234-0123456789ab";
 const duplicated = {...record,
   state:{...record.state,decisions:{...record.state.decisions,[fake]:"add"},history:[...record.state.history,fake]},
   pairs:[...record.pairs,{...record.pairs[0],name:"Another",id:fake}]
 };
 const bad=[undefined,null,{}, "garbage",
  {...file,decks:[duplicated]},
  {...file,decks:[{...record,pairs:[{...record.pairs[0],name:solo}]}]},
  {...file,v:4}, // v3 holds multi-focus answers. Higher versions remain unsupported.
  {...file,decks:[record,record]},
  {...file,decks:[{...record,id:"../../bad"}]},
  {...file,decks:[{...record,record:{...record.record,commander:"<img src=x onerror=alert(1)>"}}]},
  {...file,decks:[{...record,state:{...record.state,cuts:{Missing:2}}}]},
  {...file,decks:[{...record,pairs:[{...record.pairs[0],count:999}]}]},
  {...file,decks:[{...record,state:{...record.state,history:["other"]}}]},
  {...file,decks:[{...record,record:{...record.record,text:record.record.text+"\n1 Constructor"}}]},
  {...file,decks:[{...record,state:{...record.state,decisions:{constructor:"add"}}}]},
  '{"format":"commander-swipe-decks","v":1,"decks":[{"__proto__":{"pwned":true}}]}'
 ];
 for(const x of bad.slice(1)){
   await attach(b,x,"damaged");
   assert.equal(await b.isVisible("#backupApply"),false);
   assert.deepEqual(await snapshot(b),initial);
 }
 await attach(b,"x".repeat(8*1024*1024+1),"8 MB");
 await attach(b,file);
 await b.evaluate(([key])=>localStorage.setItem(key,"broken"),["cs:deck2:"+base]);
 const changed=await snapshot(b);
 await b.click("#backupApply");
 await status(b,"Nothing was added");
 assert.deepEqual(await snapshot(b),changed);
 await b.context().close();
 console.log(engine,w,"malformed, prototype, unknown version, oversize, cross-tab conflict passed");

 const c=await start(browser,w,h,local);
 await openPanel(c);
 await attach(c,file);
 await c.evaluate(()=>{
   const put=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){if(k.startsWith("cs:recent:"))throw new Error("quota");return put.call(this,k,v)};
 });
 await c.click("#backupApply");
 await status(c,"Nothing was added");
 assert.deepEqual(await snapshot(c),initial);
 await c.evaluate(()=>{File.prototype.text=async()=>{throw new DOMException("I/O","NotReadableError")};});
 await attach(c,file,"Could not read the file");
 assert.deepEqual(await snapshot(c),initial);
 await c.evaluate(()=>{delete File.prototype.text;Storage.prototype.key=function(){throw new Error("blocked")};});
 await attach(c,file,"Cannot safely");
 assert.deepEqual(await snapshot(c),initial);
 await c.context().close();
 console.log(engine,w,"quota rollback and unavailable storage passed");
 const full={};
 for(let i=1;i<=10;i++){
   const commander="Sidisi "+i;
   const text="1 "+commander+"\n99 Swamp";
   const id=CS.deckId(commander,CS.parseExport(text).cards);
   full["cs:"+CS.recentKey(id)]=JSON.stringify(CS.newRecent({commander,text,size:100},buildTime+i));
 }
 for(let i=1;i<=8;i++){
   const started=buildTime+i;
   full["cs:"+CS.buildKey(CS.newBuildId(solo,started))]=JSON.stringify(CS.newBuild({commander:solo,search:true,text:"1 "+solo,bracket:3},started));
 }
 const d=await start(browser,w,h,full);
 const fullBefore=await snapshot(d);
 await openPanel(d);
 if (engine==="webkit") {
   // WPE's Playwright offline emulation denies file reads even for local blobs.
   // Block all HTTP(S) requests to isolate the app's lack of network dependencies.
   await d.route(/^https?:/,r=>r.abort("internetdisconnected"));
 } else await d.context().setOffline(true);
 await attach(d,file);
 assert.equal(await d.locator("#backupRows :disabled").count(),1);
 assert.match(await d.innerText("#backupRows"),/full/);
 assert.equal(await d.locator("#backupRows :checked").count(),1);
 await d.click("#backupApply");
 await status(d,"Restored 1");
 const fullAfter=await snapshot(d);
 for(const [k,v] of Object.entries(fullBefore)) assert.equal(fullAfter[k],v);
 assert.equal(await d.locator(".recentopen").count(),10);
 assert.equal(await d.locator(".draft-open").count(),8);
 await d.waitForTimeout(550); // a player's pace: the list has just been redrawn
 await d.click("#allDrafts");
 assert.equal(await d.locator(".draft-open").count(),9);
 assert.equal(await d.evaluate(()=>document.body.scrollWidth<=innerWidth+1),true);
 await d.context().close();
 console.log(engine,w,"offline restore, full collection protection and draft expansion passed");

 const e=await start(browser,w,h);
 await openPanel(e);
 await attach(e,file);
 await e.locator("#backupRows label").filter({hasText:"Deck"}).click();
 assert.equal(await e.locator("#backupRows :checked").count(),1);
 await e.click("#backupApply");
 await status(e,"Restored 1");
 assert.equal(await e.locator(".recentopen").count(),0);
 assert.equal(await e.locator(".draft-open").count(),1);
 await e.context().close();

 const changedList=deck.replace("1 Mirror Box","1 Sol Ring");
 const lid=CS.deckId(solo,CS.parseExport(changedList).cards);
 assert.notEqual(lid,base);
 const lrec=CS.newRecent({commander:solo,text:changedList,size:100},buildTime);
 const f=await start(browser,w,h,{["cs:"+CS.recentKey(lid)]:JSON.stringify(lrec)});
 await openPanel(f);
 await attach(f,file);
 assert.match(await f.innerText("#backupRows"),/Similar local list/);
 assert.equal(await f.locator("#backupRows :disabled").count(),1);
 const incoming=structuredClone(file.decks.find(x=>x.kind==="draft"));
 const seen=new Set([CS.nameKey(solo)]);
 for(const c of decks.marrow.cards){
   const n=CS.nameKey(c.name);
   if(seen.has(n))continue;
   seen.add(n);incoming.record.names.push(n);
   incoming.state=CS.decide(incoming.state,c.id,"add",buildTime);
   if(incoming.record.names.length===34)break;
 }
 const src={keys:()=>[CS.buildKey(incoming.id)],get:k=>k===CS.buildKey(incoming.id)?incoming.record:incoming.state};
 assert.ok(CS.findBuildSource(src,solo,CS.deckKeys(CS.parseExport(changedList).cards)));
 const prior=await snapshot(f);
 await attach(f,{...file,decks:[incoming]});
 assert.match(await f.innerText("#backupRows"), /Similar local list/);
 assert.equal(await f.locator("#backupRows :disabled").count(),1);
 assert.equal(await f.isDisabled("#backupApply"),true);
 assert.deepEqual(await snapshot(f),prior);
 await f.context().close();
 console.log(engine,w,"deselection and near-copy protection passed");
}
(async()=>{
  const browser=await (engine==="webkit"?webkit:chromium).launch({
    executablePath:(engine==="webkit"?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined,
    proxy:process.env.BROWSER_PROXY?{server:process.env.BROWSER_PROXY}:undefined
  });
 try{
   for(const [w,h] of engine==="webkit"?[[320,568],[390,844]]:[[1363,936],[320,568]])await verify(browser,w,h);
   assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
