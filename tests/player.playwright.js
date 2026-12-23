// Run with node tests/player.playwright.js <preview-or-Pages-URL> [webkit].
// All app code comes from the provided URL. Card feeds use public stock fixtures.
"use strict";
const {chromium, webkit, devices} = require("playwright");
const assert = require("node:assert/strict");
const CS = require("../core.js");
const precons = require("./fixtures/manafold_precons_c80.json").decks;
const stock = precons.find(d=>d.name==="Deadly Disguise").cards.map(c=>c.qty+" "+c.card.name).join("\n");
const all = precons.flatMap(d=>d.cards.map(c=>({...c.card,
  prices:{usd:"1.25"},image_uris:{normal:"data:image/svg+xml,"+encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#394052"/></svg>')}
})));
const picks = [...new Map(all.filter(c=>!stock.includes(c.name)&&!c.type_line.includes("Land")&&
  c.color_identity.every(x=>"RGW".includes(x))).map(c=>[c.name,c])).values()].slice(0,60);
const views = picks.map((c,i)=>({name:c.name,id:c.id,num_decks:i%3?3:30,potential_decks:100,synergy:.1}));
const url = process.argv[2] || "http://localhost:8000/";
const apple = process.argv[3] === "webkit";
const errors = [];
const storage = p=>p.evaluate(()=>JSON.stringify([Object.entries(localStorage).sort(),Object.entries(sessionStorage).sort()]));
async function check(browser,w,h){
  const phone = w<900;
  const ctx=await browser.newContext({...(apple?devices["iPhone 13"]:{}),viewport:{width:w,height:h},deviceScaleFactor:1,
    reducedMotion:"reduce",hasTouch:phone,isMobile:phone,serviceWorkers:"block"});
  await ctx.addInitScript(()=>{
    Object.defineProperty(navigator,"clipboard",{value:{
      writeText:async text=>{window.copied=text;},readText:async()=>{throw Error("Denied");}
    },configurable:true});
  });
  let fail=false;
  await ctx.route("https://api.scryfall.com/**",r=>{
    if(fail)return r.abort();
    const ids=r.request().postDataJSON()?.identifiers;
    const data=ids?ids.map(x=>all.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):picks;
    return r.fulfill({json:{data,has_more:false}});
  });
  await ctx.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:views}]}}}}));
  await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?25000:9000);
  const click=sel=>phone?p.tap(sel):p.click(sel);
  const mode=name=>click((phone?"#tab":"#mode")+name);
  const fit=async()=>assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth+1),w+" overflow");
  const total=async n=>assert.equal(Number(await p.textContent("#deckTotal")),n);
  try {
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.fill("#exportText","1 Unsent draft");
    await click("#pasteBtn");
    await p.waitForFunction(()=>document.querySelector("#setupMsg").textContent.length>5);
    assert.equal(await p.inputValue("#exportText"),"1 Unsent draft");
    await click("#clearBtn");
    const saved=await storage(p);
    fail=true;
    await click("#sampleBtn");
    await p.waitForSelector("#sampleRetry");
    fail=false;
    await click("#sampleRetry");
    await p.waitForSelector("#roundGoal");
    await total(100);await fit();
    assert.equal(await storage(p),saved);
    await p.fill("#roundBudget","-3");await click(".round-start");await p.waitForSelector(".round-panel [role=alert]:not(:empty)");
    await p.fill("#roundBudget","1.25");await click(".round-start");
    await p.waitForSelector(".tune-swap");
    await fit();
    await click(".tune-swap");await total(100);
    await p.waitForSelector("#tuneView .undo-pair");
    assert.match(await p.textContent("#tuneView"),/quoted cards in budget/);
    assert.equal(await p.locator(".tune-swap").count(),0);
    await click(".round-finish");
    assert.match(await p.textContent("#roundRecap"),/\$1\.25 of \$1\.25/);
    await click(".undo-pair");await total(100);
    assert.equal(await p.locator(".round-copy").count(),0);
    await p.getByRole("button",{name:"New round"}).click();
    await click(".round-start");
    await p.waitForSelector(".tune-swap");
    const names=await p.locator(".tune-pair .glow-card").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
    await click(".tune-swap");
    for(const sel of [".tune-pass",".tune-keep",".tune-pass",".tune-pass"]) await click(sel);
    await p.waitForSelector("#roundRecap");await fit();
    assert.match(await p.textContent("#roundRecap"),/5 reviewed/);
    assert.equal(await p.evaluate(()=>window.copied),undefined);
    await click(".round-share summary");await click(".round-copy");
    assert.equal(await p.evaluate(()=>window.copied),"My Commander swaps\n\nOut: "+names[0]+"\nIn: "+names[1]+"\n\nhttps://iconick42.github.io/commander-swipe-app/");
    const dl=p.waitForEvent("download");
    await click(".round-image");
    const file=await dl;
    assert.equal(file.suggestedFilename(),"commander-swaps.png");
    assert.equal(require("node:fs").readFileSync(await file.path()).subarray(1,4).toString(),"PNG");
    await mode("Add");await click("#undoBtn");await total(100);
    await mode("Tune");assert.equal(await p.locator(".round-copy").count(),0);
    await click("#sampleExit");await p.waitForSelector("#setup:visible");
    assert.equal(await storage(p),saved);
    await p.fill("#exportText",stock);await click("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await p.waitForSelector("#stage .card");
    await mode("Tune");await click(".round-launch");await click(".round-start");
    await click(".tune-swap");await click(".round-finish");await total(100);
    await p.reload({waitUntil:"domcontentloaded"});await p.waitForSelector("#app");
    await mode("Tune");await click(".undo-pair");await total(100);
    if(phone)await mode("Deck");
    await click("#copyDeckBtn");
    await p.waitForFunction(()=>!!window.copied);
    assert.equal((await p.evaluate(()=>window.copied)).trim(),stock.trim());
    console.log(w,"trial, retry, budget, five picks, sharing, undo, persistence and deck export passed");
  }catch(e){
    console.error(w,p.url(),(await p.innerText("body")).slice(0,890));
    throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{
    for (const [w,h] of apple?[[320,568],[390,844]]:[[1363,936],[320,568],[390,844]])await check(browser,w,h);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
