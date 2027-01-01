"use strict";
// Exact manual comparison receipt follows successful Undo from any visible route.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const CS=require("../core.js");
const deck=require(path.join(__dirname,"fixtures/scryfall_deck.json")).data;
const picks=require(path.join(__dirname,"fixtures/scryfall_recs.json")).data.filter(card=>!deck.some(owned=>owned.name===card.name)&&!card.type_line.includes("Land")&&!card.name.includes("//")&&card.color_identity.every(c=>"WBR".includes(c))).slice(0,20);
const cards=[...deck,...picks];
const list=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8").trim();
const cardIn="Will of the Mardu";
assert.ok(picks.some(c=>c.name===cardIn));
const art='<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#574c62"/></svg>';
const aliasList=list.replace("Sephiroth, Fabled SOLDIER / Sephiroth, One-Winged Angel","Sephiroth, Fabled SOLDIER");
assert.notEqual(aliasList,list);
function quantity(text,name){return CS.parseExport(text).cards.filter(c=>!c.side&&CS.nameKey(c.name)===CS.nameKey(name)).reduce((n,c)=>n+c.qty,0);}
function meaningful(raw){const s=JSON.parse(raw);return {decisions:s.decisions,cuts:s.cuts,history:s.history,ctx:s.ctx};}
async function journey(browser,url,width,height,route,cardOut,deckList=list){
 const stateKey="cs:"+CS.deckKey(CS.deckId("Zurgo Stormrender",CS.parseExport(deckList).cards));
 const fullOut=name=>cards.find(c=>c.name===name||c.name.split(" // ")[0]===name)?.name||name;
 const mobile=width<900,context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,colorScheme:"light",serviceWorkers:"block",reducedMotion:"reduce"});
 await context.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.copied=text;}}}));
 const errors=[];
 await context.route("**/*",r=>{
  const req=r.request(),u=new URL(req.url());if(u.origin===new URL(url).origin&&req.method()==="GET")return r.continue();
  if(u.hostname==="json.edhrec.com")return r.fulfill({status:503,json:{}});
  if(u.hostname==="iconick42.github.io")return r.fulfill({json:{}});
  if(u.hostname==="cards.scryfall.io")return r.fulfill({contentType:"image/svg+xml",body:art});
  if(u.hostname==="api.scryfall.com"){
   if(u.pathname==="/cards/named"){const c=cards.find(x=>x.name===u.searchParams.get("exact"));return c?r.fulfill({json:c}):r.fulfill({status:404,json:{}});}
   const ids=req.postDataJSON()?.identifiers;const data=ids?ids.map(id=>cards.find(c=>id.id===c.id||id.name===c.name||id.name===c.name.split(" // ")[0]||(id.set&&id.set===c.set&&id.collector_number===c.collector_number))).filter(Boolean):picks;
   return r.fulfill({json:{data,has_more:false}});
  } errors.push("Unexpected request "+u.hostname);return r.abort();
 });
 const p=await context.newPage();p.setDefaultTimeout(12000);p.on("pageerror",e=>errors.push(e.message));
 const view=p.locator("#tuneView"), button=n=>view.getByRole("button",{name:n,exact:true});
 const press=async target=>{const l=typeof target==="string"?p.locator(target):target;await l.scrollIntoViewIfNeeded();return mobile?l.tap():l.click();};
 const mode=n=>press((mobile?"#tab":"#mode")+n);
 const copy=async()=>{if(mobile)await mode("Deck");await press("#sideTabDeck");await p.evaluate(()=>window.copied=null);await press("#copyDeckBtn");await p.waitForFunction(()=>!!window.copied);return p.evaluate(()=>window.copied.trim().replace(/\r/g,""));};
 const state=()=>p.evaluate(key=>localStorage.getItem(key),stateKey);
 const count=async n=>assert.equal(await p.locator("#deckTotal").textContent(),String(n));
 const undoRow=(incoming=cardIn,outgoing=cardOut)=>p.getByRole("button",{name:"Undo swap. Restore "+outgoing+" and remove "+incoming,exact:true,includeHidden:true});
 const row=undoRow();
 const pairRecords=()=>p.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith("cs:swapUndo:")).sort());
 const pairs=async()=> (await pairRecords()).flatMap(([,value])=>JSON.parse(value).pairs);
 const incomingId=name=>picks.find(c=>c.name===name).id;
 const staleClick=async handle=>{
  const before=await state(), savedPairs=await pairRecords(), errorsBefore=errors.length;
  assert.equal(await handle.evaluate(e=>{const detached=!e.isConnected;e.click();return detached;}),true);
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
  assert.equal(await state(),before);assert.deepEqual(await pairRecords(),savedPairs);assert.equal(errors.length,errorsBefore);
 };
 const screenshot=async label=>{if(process.env.SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`${width}-${route}-${label}.png`)});};
 async function compare(incoming=cardIn,outgoing=cardOut){
  await mode("Tune");await press(button("Compare a Specific Card"));await p.locator("#whatOutFind").fill(incoming);
  await press(p.locator("#whatOutFindMatches .what-row").filter({hasText:incoming}));
  await p.locator("#whatOutCutSearch").fill(outgoing);await press(p.locator("#whatOutChoices .what-row").filter({hasText:outgoing}));
  await view.locator(".tune-delta").waitFor();assert.deepEqual(await view.locator(".comparison-names h3").allInnerTexts(),[incoming,fullOut(outgoing)]);
 }
 async function apply(incoming=cardIn,outgoing=cardOut){
  await press(view.locator(".tune-swap:not([aria-disabled=true])"));await button("Undo Swap").waitFor();await count(100);
  assert.match(await view.locator("#whatOutBody").innerText(),/Swap made/);
  const s=JSON.parse(await state());assert.equal(s.decisions[incomingId(incoming)],"add");assert.equal(s.cuts[outgoing],1);
  assert.equal(await undoRow(incoming,outgoing).count(),1);assert.ok((await pairs()).some(p=>p.id===incomingId(incoming)&&p.out===outgoing));await screenshot("swap-made");
 }
 async function retained(restored,incoming=cardIn,outgoing=cardOut){
  await count(100);assert.deepEqual(meaningful(await state()),restored);assert.equal(await undoRow(incoming,outgoing).count(),0);
  assert.equal(await button("Undo Swap").count(),0);assert.doesNotMatch(await view.locator("#whatOutBody").innerText(),/Swap made/);
  assert.deepEqual(await view.locator(".comparison-names h3").allInnerTexts(),[incoming,fullOut(outgoing)]);
  await view.locator(".tune-swap:not([aria-disabled=true])").waitFor();
  assert.match(await view.locator("#whatOutFeedback").innerText(),/Restored .* and removed /);
  await screenshot("restored-comparison");
 }
 try{
  await p.goto(url,{waitUntil:"domcontentloaded"});await p.locator("#exportText").fill(deckList);await press("#loadBtn");
  await p.locator("#planSkipBtn:visible, #stage .card:visible").first().waitFor();if(await p.locator("#planSkipBtn").isVisible())await press("#planSkipBtn");
  const before=await copy(),initial=meaningful(await state()),initialPairs=await pairRecords();await count(100);assert.equal(quantity(before,cardIn),0);assert.equal(quantity(before,cardOut),1);
  await compare();await apply();const oldUndo=await button("Undo Swap").elementHandle();assert.ok(oldUndo);
  if(!mobile){const changed=await copy();assert.equal(quantity(changed,cardIn),1);assert.equal(quantity(changed,cardOut),0);assert.equal(await button("Undo Swap").isVisible(),true);}
  if(route==="changes"){
   if(mobile)await mode("Deck");await press("#sideTabPicks");await press(row);
   if(mobile){await count(100);assert.deepEqual(meaningful(await state()),initial);assert.equal(await row.count(),0);await mode("Tune");assert.equal(await view.locator("#whatOutBody").count(),0);assert.doesNotMatch(await view.innerText(),/Swap made/);}
   else {await retained(initial); // The restored comparison can really be applied again, not a stale button.
    assert.deepEqual(await pairRecords(),initialPairs);await staleClick(oldUndo);
    await apply();await staleClick(oldUndo);assert.match(await view.locator("#whatOutBody").innerText(),/Swap made/);assert.equal(await row.count(),1);
    await press(button("Undo Swap"));await retained(initial);assert.equal(await view.locator("#whatOutTitle").evaluate(e=>e===document.activeElement),true);}
  }else if(route==="unrelated"){
   const otherIn="Kor, Cause of Vengeance",otherOut="Stadium Headliner";
   await press(button("Back to Suggestions"));await compare(otherIn,otherOut);await apply(otherIn,otherOut);
   assert.equal((await pairs()).length,2);await press("#sideTabPicks");await press(row);await count(100);
   const remaining=await pairs();assert.equal(remaining.length,1);assert.equal(remaining[0].id,incomingId(otherIn));assert.equal(remaining[0].out,otherOut);
   const s=meaningful(await state());assert.equal(s.decisions[incomingId(cardIn)],undefined);assert.equal(s.cuts[cardOut],undefined);
   assert.equal(s.decisions[incomingId(otherIn)],"add");assert.equal(s.cuts[otherOut],1);
   assert.match(await view.locator("#whatOutBody").innerText(),/Swap made/);assert.match(await view.locator("#whatOutBody").innerText(),/Kor, Cause of Vengeance/);
   await staleClick(oldUndo);assert.equal(await undoRow(otherIn,otherOut).count(),1);
   await press(button("Undo Swap"));await retained(initial,otherIn,otherOut);
  }else{await press(button("Undo Swap"));await retained(initial);await staleClick(oldUndo);assert.equal(await view.locator("#whatOutTitle").evaluate(e=>e===document.activeElement),true);}
  assert.equal(await copy(),before);assert.deepEqual(meaningful(await state()),initial);assert.deepEqual(await pairRecords(),initialPairs);assert.deepEqual(errors,[]);
  console.log("PASS",width,route,cardOut,"receipt current, exact restored deck and state");
 }finally{await context.close();}
}
(async()=>{const engine=process.argv[3]||"chromium",url=process.argv[2];assert.ok(url);const browser=await require("playwright")[engine].launch({executablePath:engine==="chromium"?process.env.CHROME_BIN:process.env.WEBKIT_BIN});try{for(const [w,h,route,out,deckList] of [[1363,900,"changes","Dawn Charm"],[1363,900,"own","Stadium Headliner"],[390,844,"own","Dawn Charm"],[390,844,"changes","Stadium Headliner"],[1363,900,"unrelated","Dawn Charm"],[1363,900,"own","Sephiroth, Fabled SOLDIER",aliasList],[1363,900,"changes","Sephiroth, Fabled SOLDIER",aliasList]])await journey(browser,url,w,h,route,out,deckList);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
