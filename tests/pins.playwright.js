// Run with Playwright available and a local preview URL or the published Pages URL.
// The app and its own assets load unchanged. Only upstream card feeds use fixtures.
"use strict";
const { chromium, webkit } = require("playwright");
const answeringContext=require("./answer-commander.js");
const assert = require("node:assert/strict");
const { decks } = require("./fixtures/scryfall_2026-11-30_decks.json");
const url = process.argv[2] || "http://127.0.0.1:8725/";
const deck = decks.marrow.export.replace("1 Arcane Signet", "1 Arcane Signet (TRC) 485");
const all = Object.values(decks).flatMap(d => d.cards).map(c=>({...c,image_uris:{
  normal:"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="gray"/></svg>')
}}));
const picks = all.filter(c => !deck.includes(c.name) && !c.type_line.includes("Land") &&
  c.color_identity.every(x => x === "B")).slice(0, 36);
const cardviews = picks.map((c,i) => ({name:c.name, id:c.id, inclusion:100-i, num_decks:200, synergy:0.1}));
const errors = [];
async function start(browser, width, height, existing, setup) {
  const ctx = existing || await answeringContext(browser,{viewport:{width,height},
    reducedMotion:"reduce", serviceWorkers:"block", hasTouch:width<900, isMobile:width<900});
  const p = await ctx.newPage();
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
  if (setup) await p.addInitScript(setup);
  await p.goto(url, {waitUntil:"domcontentloaded", timeout:60000});
  if (!await p.isVisible("#exportText")) await p.waitForSelector("#exportText");
  await p.fill("#exportText",deck);
  await p.click("#loadBtn");
  await p.waitForSelector("#app");
  await p.waitForSelector("#planSkipBtn, #stage .card");
  if (await p.isVisible("#planSkipBtn")) await p.click("#planSkipBtn");
  await p.waitForSelector("#stage .card");
  return p;
}
const mode = async (p,name) => p.click((p.viewportSize().width < 900 ? "#tab" : "#mode")+name);
const total = async p=>Number(await p.textContent("#deckTotal"));

const browserName = process.env.WEBKIT_BIN ? "webkit" : "chromium";
const picture = async (p,name)=> {
  if(process.env.SHOTS) await p.screenshot({path:browserName+p.viewportSize().width+name+".png"});
};
const pin = "#cardViewActions .pin-action";
const pair = ".tune-pair .tune-out .glow-card";
const card = "#deckEditor li:not(.is-cut)";
const item = "#cutListView li";
const pinList = async p=>p.evaluate(()=>Object.fromEntries(Object.entries(localStorage)
  .filter(([k])=>k.startsWith("cs:pins:")).map(([k,v])=>[k,JSON.parse(v)])));
const allElse = async p=>p.evaluate(()=>Object.fromEntries(Object.entries(localStorage)
  .filter(([k])=>!k.startsWith("cs:pins:"))));
const count = async (p,n)=>{
  assert.equal(await total(p),n);
  assert.equal(await p.locator("#stripCount").evaluate(e=>Number(e.firstChild.nodeValue)),n);
  assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth+1));
};
const find = async (p,name)=>{
  if(p.viewportSize().width<900) await mode(p,"Deck");
  await p.click("#sideTabDeck");
  await p.click("#cardsListBtn");
  await p.fill("#deckSearch",name);
  await p.locator(card+" .thumb").first().waitFor();
};
const pinned = async (p,name)=>{
  await find(p,name);
  await p.waitForFunction(sel=>document.querySelector(sel)?.textContent.includes("Pinned"),card);
};
async function check(browser,w,h){
  const p = await start(browser,w,h);
  try {
    await mode(p,"Tune");
    const first=p.locator(pair).first();
    const outgoing=await first.getAttribute("aria-label");
    await first.click();
    await p.waitForSelector(pin);
    await picture(p,"pin");
    assert.equal(await p.innerText(pin),"Pin card");
    assert.ok(await p.evaluate(()=> {
      const dlg=document.querySelector("#cardView");
      return dlg.scrollWidth<=dlg.clientWidth+1 && dlg.getBoundingClientRect().bottom<=innerHeight;
    }));
    const before=await allElse(p);
    await p.click(pin);
    await p.waitForFunction(([s,n])=>document.querySelector(s)?.getAttribute("aria-label")!==n,[pair,outgoing]);
    await count(p,100);
    assert.deepEqual(await allElse(p),before);
    const keys = await pinList(p);
    assert.equal(Object.keys(keys).length,1);
    const id=Object.keys(keys)[0];
    assert.deepEqual(keys[id],{v:1,names:[outgoing]});
    assert.notEqual(await first.getAttribute("aria-label"),outgoing);
    await pinned(p,outgoing);
    await picture(p,"row");
    await p.locator(card+" .thumb").first().click();
    assert.equal(await p.innerText(pin),"Unpin");
    assert.ok(!await p.getByRole("button",{name:"Compare",exact:true}).isVisible());
    await p.click("#cardViewClose");
    await p.click(card+" .cut");
    await count(p,99);
    await p.click("#deckEditor .restore");
    await count(p,100);
    await pinned(p,outgoing);
    await p.click(card+" .thumb");
    await p.click(pin);
    await p.waitForFunction(sel=>!document.querySelector(sel)?.textContent.includes("Pinned"),card);
    assert.equal((await pinList(p))[id],undefined);
    await mode(p,"Add");
    await p.click('#actions [data-choice="add"]');
    await count(p,101);
    assert.equal(await p.locator("#swapLine,#swapSheet,#overCuts,#altCuts,.side .cutideas").count(),0);
    await mode(p,"Cut");
    const cut="Cut "+await p.innerText("#stage .cardname");
    if(p.viewportSize().width<900)await p.click("#tabDeck");
    await p.click("#sideTabDeck");
    await p.click("#cutShowList");
    assert.equal(await p.locator(item+" .cut").first().getAttribute("aria-label"),cut);
    await p.locator(item+" .thumb").first().click();
    await p.click(pin);
    await p.waitForFunction(([s,n])=>document.querySelector(s)?.getAttribute("aria-label")!==n,[item+" .cut",cut]);
    await count(p,101);
    if(await p.isVisible("#cutExpand")) await p.click("#cutExpand");
    assert.ok(!(await p.locator(item+" .thumb").evaluateAll(es=>es.map(e=>e.title))).includes(cut.slice(4)));
    const next=await p.locator(item+" .cut").first().getAttribute("aria-label");
    await p.click("#cutShowSwipe");
    assert.ok((await p.getAttribute("#stage .card img","alt")).startsWith(next.slice(4)));
    await mode(p,"Add");
    assert.equal(await p.locator("#swapLine,#swapSheet,#overCuts,#altCuts,.side .cutideas").count(),0);
    await mode(p,"Cut");
    assert.equal("Cut "+await p.innerText("#stage .cardname"),next);
    await p.click('#actions [data-choice="skip"]');
    await count(p,100);
    await p.click("#stage .undo-cut");
    await count(p,101);
    await mode(p,"Add");
    await p.click("#undoBtn");
    await count(p,100);
    await pinned(p,cut.slice(4));
    await p.reload({waitUntil:"domcontentloaded"});
    await p.waitForSelector("#stage .card");
    await pinned(p,cut.slice(4));
    await count(p,100);
    await p.click("#cardsGalleryBtn");
    for(const group of await p.locator("#deckGallery details summary").all()) {
      await p.waitForTimeout(550); // a player's pace: the gallery, then the fold above, has just opened
      await group.click();
    }
    await p.waitForSelector("#deckGallery .is-pinned");
    await p.locator("#deckGallery .is-pinned").first().scrollIntoViewIfNeeded();
    await picture(p,"gallery");
    await p.click("#deckBtn");
    await p.click("#newDeckSheetBtn");
    const revised = deck.replace("1 Mirror Box\n","").replace("28 Swamp","29 Swamp");
    await p.fill("#exportText",revised);
    await p.click("#loadBtn");
    await p.waitForSelector("#app");
    if(await p.isVisible("#planSkipBtn")) await p.click("#planSkipBtn");
    await p.waitForSelector("#stage .card");
    if(cut.slice(4)!=="Mirror Box"){
      await find(p,cut.slice(4));
      assert.ok(!(await p.innerText(card)).includes("Pinned"));
    }
    assert.deepEqual((await pinList(p))[id],{v:1,names:[cut.slice(4)]});
    console.log(browserName,w,h,"Tune, manual edit, Cut list + swipe, uninterrupted Add, 99 / 100 / 101, undo, reload, new deck passed");
  } catch(e){
    await picture(p,"error");
    throw e;
  } finally {await p.context().close();}
}

async function edgeCases(browser) {
  const p=await start(browser,390,844);
  let id;
  try {
    const q=await start(browser,390,844,p.context());
    const name="Arcane Signet";
    await find(q,name);
    await find(p,name);
    await p.click(card+" .thumb");
    await p.click(pin);
    await pinned(q,name);
    const saved=await pinList(q);
    id=Object.keys(saved)[0];
    assert.deepEqual(saved[id],{v:1,names:[name]});
    await find(q,"Swamp");
    await q.click(card+" .thumb");
    await q.click(pin);
    await pinned(p,"Swamp");
    assert.deepEqual((await pinList(p))[id].names,[name,"Swamp"]);
    await p.click(card+" .cut");
    await count(p,99);
    await pinned(p,"Swamp");
    await p.click("#deckEditor .restore");
    await count(p,100);
    await mode(p,"Tune");
    await p.waitForSelector("#tuneView .tune-swap");
    await p.tap("#tuneView .round-restart");
    await p.tap('#filterSheet[open] [data-goal=""]');
    assert.equal(await p.inputValue("#roundGoal"),"");
    await p.tap("#filterDone");
    await p.waitForSelector("#filterSheet",{state:"hidden"});
    const first=p.locator(pair).first();
    const side=await first.getAttribute("aria-label");
    await q.evaluate(([id,side])=>{
      const data=JSON.parse(localStorage[id]);
      data.names.push(side);
      localStorage[id]=JSON.stringify(data);
    },[id,side]);
    await p.waitForFunction(([s,n])=>document.querySelector(s)?.getAttribute("aria-label")!==n,[pair,side]);
    await count(p,100);
    // Simulate another write before a storage event can reach an on-screen Swap.
    const other=await first.getAttribute("aria-label");
    const before=await allElse(p);
    await p.waitForSelector(".tune-swap:not([aria-disabled])");
    await p.evaluate(([id,n])=>{
      const rec=JSON.parse(localStorage[id]); rec.names.push(n);
      localStorage[id]=JSON.stringify(rec);
      document.querySelector(".tune-swap").click();
    },[id,other]);
    await p.waitForFunction(([s,n])=>document.querySelector(s)?.getAttribute("aria-label")!==n,[pair,other]);
    await count(p,100);
    assert.deepEqual(await allElse(p),before);
    console.log(browserName,"cross-tab pins, duplicate basics, filters and stale Swap passed");
  } finally { await p.context().close(); }
  for(const state of ["future","invalid","full","blocked"]) {
    const setup=state==="blocked"?()=>{
      Object.defineProperty(window,"localStorage",{get(){throw new DOMException("Blocked","SecurityError");}});
    }:state==="full"?()=>{
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k.startsWith("cs:pins:")) throw new DOMException("No room","QuotaExceededError");
        return set.call(this,k,v);
      };
    }:null;
    const r=await start(browser,390,844,null,setup);
    try {
      const raw=state==="future"?JSON.stringify({v:2,names:["Dark Ritual"]}):state==="invalid"?"{bad":null;
      if(raw) await r.evaluate(([k,v])=>localStorage.setItem(k,v),[id,raw]);
      await mode(r,"Tune");
      const first=r.locator(pair).first();
      const name=await first.getAttribute("aria-label");
      await first.click();
      await r.click(pin);
      await r.waitForFunction(([s,n])=>document.querySelector(s)?.getAttribute("aria-label")!==n,[pair,name]);
      assert.match(await r.textContent("#notices"),/Pins can't be saved/);
      await pinned(r,name);
      await count(r,100);
      if(state!=="blocked") assert.equal(await r.evaluate(k=>localStorage.getItem(k),id),raw);
      console.log(browserName,state,"pins fall back to memory, original untouched");
    } finally { await r.context().close(); }
  }
}

(async()=>{
  const browser=process.env.WEBKIT_BIN ?
    await webkit.launch({executablePath:process.env.WEBKIT_BIN}) :
    await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
  try {
    const sizes=[[320,568],[390,844]];
    if(browserName==="chromium") sizes.push([1366,936]);
    if(!process.env.EDGES) for(const [w,h] of sizes) await check(browser,w,h);
    if (!process.env.SIZES) await edgeCases(browser);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
