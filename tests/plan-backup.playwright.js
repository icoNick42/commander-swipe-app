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
  const origin = new URL(url).origin;
  await ctx.route(/^https?:/, route => {
    const request = route.request();
    if (new URL(request.url()).origin === origin && request.method() === "GET") return route.continue();
    errors.push("Unexpected request: " + request.url());
    return route.abort();
  });
  await ctx.route("https://cards.scryfall.io/**", route => route.fulfill({
    contentType:"image/svg+xml", body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>'
  }));
  const p = await ctx.newPage();
  await p.addInitScript(data=>{for(const [k,v] of Object.entries(data))localStorage.setItem(k,v)},initial);
  p.setDefaultTimeout(18000);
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
 const p=await start(browser,w,h);await load(p);
 if(w<900)await p.click("#tabDeck");await p.click('[data-side="analysis"]');
 assert.equal(await p.locator('#openMap,[aria-controls="synergyMap"]').count(),0);
 assert.equal(await p.getByRole("button",{name:/synergy map/i}).count(),0);
 assert.equal(await p.locator("#synergyMap").isVisible(),false);
 assert.deepEqual(await p.locator("#sideTabs button").allTextContents(),["Cards","Changes","Analysis"]);
 assert.match(await p.locator(".dk-roles .dknote").first().innerText(),/Includes commander.*Goals are guides, not minimum requirements/);
 assert.match(await p.locator("#stScore").innerText(),/Checklist points[\s\S]*\d+\/100/);
 assert.match(await p.locator("#stPower").innerText(),/First 10: lands \+ role card[\s\S]*\d+%/);
 assert.match(await p.locator("#deckFitSummary .metric-scope").last().innerText(),/3\+ lands and at least one qualifying card .*before mulligans\. Draws only, not odds of casting or using effects\./);
 const landCount=parseInt(await p.locator(".dk-opening .dkside").innerText());assert.equal(Number(await p.locator("#expectedOpeningLands b").innerText()),Number((7*landCount/99).toFixed(1)));
 assert.equal(await p.locator("#deckFitSummary .power-cards").count(),3);
 await p.click("#planChangeBtn");await p.waitForSelector("#planSheet[open] .goal-editor");
 for(const key of ["go-wide","combats","artifacts"]){const loc=p.locator('[data-run="'+key+'"]');if(await loc.getAttribute("data-state")!=="selected")await loc.click()}
 for(const key of ["aggro","drain"]){const loc=p.locator('[data-win="'+key+'"]');if(await loc.getAttribute("data-state")!=="selected")await loc.click()}
 await p.click("#planRejectMode");await p.locator('[data-run="stax"]').click();await p.click("#planRejectMode");
 await p.click("#planUseBtn");await p.waitForSelector("#planSheet",{state:"hidden"});
 const [key]=Object.keys(await snapshot(p)).filter(k=>k.startsWith("cs:deckPlan:"));assert(key);
 const hidden={themes:"Former user note",wins:"Old win note"};
 const old=await p.evaluate(({key,hidden})=>{const r=JSON.parse(localStorage.getItem(key));r.notes=hidden;localStorage.setItem(key,JSON.stringify(r));return r},{key,hidden});
 assert.equal(old.answer.v,2);assert(old.answer.runs.length>=3&&old.answer.wins.length>=2&&old.answer.off.includes("stax"));
 await home(p);await openPanel(p);const v3=await download(p);
 assert.equal(v3.v,3);const entry=v3.decks.find(e=>e.plan);assert(entry);assert.deepEqual(entry.plan,old);assert.doesNotMatch(await p.textContent("#backupMessage"),/Incomplete/);
 const fail=p.waitForEvent("download");await p.click("#backupSaveV1");const legacyFile=JSON.parse(await fs.readFile(await (await fail).path(),"utf8"));assert.equal(legacyFile.v,1);assert(legacyFile.decks.every(e=>!e.plan));
 // A valid old-format v2 backup with a v1 answer remains readable; malformed
 // older-format files carrying the newer schema must not be accepted.
 const oldBackup=JSON.parse(JSON.stringify(v3));oldBackup.v=2;
 for(const e of oldBackup.decks)if(e.plan){e.plan.answer=CS.cleanPlanAnswer({v:1,runs:["go-wide"],wins:"aggro",updated:1});delete e.plan.notes;}
 const b=await start(browser,w,h);await openPanel(b);
 const before=await snapshot(b);await attach(b,{...v3,v:2},"damaged or unsupported");assert.deepEqual(await snapshot(b),before);
 await attach(b,v3);await b.click("#backupApply");await status(b,"Restored");assert.deepEqual(JSON.parse((await snapshot(b))[key]),old);
 const c=await start(browser,w,h);await openPanel(c);await attach(c,oldBackup);await c.click("#backupApply");await status(c,"Restored");
 assert.deepEqual(JSON.parse((await snapshot(c))[key]),oldBackup.decks.find(e=>e.plan).plan);
 assert.deepEqual(errors,[]);
 console.log(engine,w,"PASS v3 exact multi-plan and hidden notes; old v2 restore, mislabeled v2 rejected, v1 export without goals");
 for(const x of [p,b,c])await x.context().close();
}
(async()=>{const browser=await(engine==="webkit"?webkit:chromium).launch({executablePath:engine==="webkit"?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{for(const [w,h] of [[440,956],[1363,936]])await verify(browser,w,h)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
