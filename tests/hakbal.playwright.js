// node tests/hakbal.playwright.js URL chromium|webkit
// Exercise the unmodified page. Only card services and the clipboard are fixtures.
"use strict";
const {chromium,webkit}=require("playwright");
const {createHash}=require("node:crypto");
const assert=require("node:assert/strict");
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";
const hash=t=>createHash("sha256").update(t).digest("hex");
// Wizards, The Lost Caverns of Ixalan Commander Decklists, Explorers of the Deep.
// Main deck in source order, LF, no trailing newline. Normalize Commit /// Memory to //.
const digest="b634f76a408768ba9f1bb0cfaa7a6ca7582f59a025746369b6c321c8ccfc1211";
const leader="Hakbal of the Surging Soul";
const cards=require("./fixtures/scryfall_c11_strategies.json").data;
const pick=cards.find(c=>c.name==="Elvish Mystic");
const views=[{id:pick.id,name:pick.name,num_decks:50,potential_decks:100,synergy:.1}];
// Test the export and lookup contract, not card evaluation. Only identities are
// needed for cards missing from the fixture. Include a second commander option.
function record(x){
  const name=x.name==="Commit"?"Commit // Memory":x.name;
  const known=cards.find(c=>c.name===name||c.id===x.id);
  if(!known&&!name)return null;
  const other=name==="Xolatoyac, the Smiling Flood";
  const card=known||{id:hash(name).slice(0,32),name,type_line:other?"Legendary Creature":""};
  return {...card,legalities:{commander:"legal"},prices:{usd:"1"}};
}
async function check(browser,width,height){
  const phone=width<900,errors=[],names=[];
  const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,
    serviceWorkers:"block",reducedMotion:"reduce",colorScheme:width===320?"light":"dark"});
  ctx.setDefaultTimeout(12000);
  ctx.on("weberror",e=>errors.push(e.error().message));
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:views}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      if(ids)for(const x of ids)if(x.name)names.push(x.name);
      const data=(ids||[{id:pick.id}]).map(record).filter(Boolean).reverse();
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io"&&u.pathname.startsWith("/small/front/"))return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
    errors.push("Unexpected request "+u.hostname+u.pathname);return r.abort();
  });
  const p=await ctx.newPage();
  const click=(sel,page=p)=>phone?page.tap(sel):page.click(sel);
  const storage=page=>page.evaluate(()=>[Object.entries(localStorage).sort(),Object.entries(sessionStorage).sort()]);
  const ready=async page=>{
    await page.waitForSelector("#roundGoal");
    assert.equal(await page.innerText("#sampleDeckName"),leader);
    assert.equal(await page.textContent("#deckTotal"),"100");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  };
  async function copy(){
    if(phone)await click("#tabDeck");
    await click("#sideTabDeck");
    await p.evaluate(()=>window.copied=null);
    await click("#copyDeckBtn");await p.waitForFunction(()=>!!window.copied);
    const text=await p.evaluate(()=>window.copied.trimEnd());
    if(phone)await click("#tabAdd");
    return text;
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.evaluate(()=>localStorage.setItem("cs:commanderFavorites",JSON.stringify({v:1,names:["Marrow-Gnawer"]})));
    const saved=await storage(p);
    await click("#sampleBtn");await ready(p);
    const stock=await copy();
    assert.equal(hash(stock),digest,"Export differs from the published stock list");
    const rows=stock.split("\n");
    assert.equal(rows[0],"1 "+leader);
    assert.equal(rows.length,82);
    assert.equal(rows.reduce((n,x)=>n+parseInt(x,10),0),100);
    assert.deepEqual(rows.filter(x=>!x.startsWith("1 ")),["7 Forest","13 Island"]);
    const expected=rows.map(line=>line.slice(line.indexOf(" ")+1).split(" // ")[0]).sort();
    assert.deepEqual(names.slice(0,82).sort(),expected);
    if(!phone)await click("#modeAdd");
    await p.waitForSelector("#stage .card");
    await click("#actions [data-choice=add]");
    assert.equal(await p.textContent("#deckTotal"),"101");
    assert.equal(await copy(),stock+"\n1 "+pick.name);
    assert.deepEqual(await storage(p),saved);
    await click("#undoBtn");
    assert.equal(await p.textContent("#deckTotal"),"100");
    assert.equal(await copy(),stock);
    assert.deepEqual(await storage(p),saved);
    await click("#sampleExit");await p.waitForSelector("#sampleBtn");
    assert.deepEqual(await storage(p),saved);
    const draft="1 Unsent deck\n25 Swamp";
    await p.fill("#exportText",draft);
    const next=ctx.waitForEvent("page");
    await click("#sampleBtn");
    const sample=await next;await ready(sample);
    assert.equal(await sample.evaluate(()=>window.opener===null),true);
    assert.equal(await p.inputValue("#exportText"),draft);
    await click("#sampleExit",sample);await sample.waitForSelector("#sampleBtn");await sample.close();
    assert.equal(await p.inputValue("#exportText"),draft);
    assert.deepEqual(await storage(p),saved);
    assert.ok(!names.includes("Unsent deck"));
    assert.deepEqual(errors,[]);
    console.log(width,"Hakbal, exact list, 100/101/100, unchanged storage and unsent deck preserved");
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [w,h] of (apple?[[320,568],[390,844]]:[[1363,936]]))await check(browser,w,h);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
