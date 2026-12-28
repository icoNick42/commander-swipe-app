// Isolated quick Add after a completed Tune swap; checks the Undo label stays truthful.
"use strict";
const fs=require("node:fs");
const src=fs.readFileSync(__dirname+"/tune-controls.playwright.js","utf8");
const head=src.slice(0,src.indexOf("async function run("));
const setup=src.slice(src.indexOf("  const mobile=width<900,errors=[];"),src.indexOf("  const kept=()=>")).replace('reducedMotion:"reduce"','reducedMotion:"no-preference"').replace('if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();','if(req.url()===url && process.env.UNDO_BASE_HTML)return r.fulfill({contentType:"text/html",body:fs.readFileSync(process.env.UNDO_BASE_HTML)});if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();');
eval(head+`async function run(browser,width,height,scheme){\n`+setup+`
async function press(sel){const point=await p.locator(sel).evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,clear:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};});assert.ok(point.clear,sel);await p.mouse.click(point.x,point.y);}
try{
await p.goto(url,{waitUntil:"domcontentloaded"});await p.fill("#exportText",original);await click("#loadBtn");await p.waitForSelector("#planSkipBtn,#stage .card");if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");await p.waitForSelector("#stage .card");await mode("Tune");await p.waitForSelector(".tune-swap");await click(".tune-swap");await p.waitForSelector("#tuneView .undo-pair");await full();
const swapped=await exported();assert.notEqual(swapped,original);await mode("Add");await p.waitForSelector("#stage .card");assert.equal(await p.getAttribute("#undoBtn","aria-label"),"Undo swap");
await p.waitForTimeout(550);await press('#actions [data-choice="add"]');await p.waitForTimeout(25);const label=await p.getAttribute("#undoBtn","aria-label");const title=await p.getAttribute("#undoBtn","title");await press("#undoBtn");await p.waitForTimeout(650);
assert.equal(+(await p.textContent("#deckTotal")),100);assert.equal(await exported(),swapped,"only Add undone, original swap preserved");
if(process.env.UNDO_BASE_HTML)assert.equal(label,"Undo swap");else{assert.equal(label,"Undo");assert.equal(title,"Undo");}
assert.deepEqual(errors,[]);console.log(apple?"webkit":"chromium","baseline",!!process.env.UNDO_BASE_HTML,"immediate label",label,"exact preserved swap PASS");
}finally{await ctx.close();}
}
(async()=>{const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{await run(browser,390,844,"dark")}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});`);
