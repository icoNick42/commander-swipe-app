// node tests/mana-reduction.playwright.js URL [webkit|chromium]
// Opening a deck whose library has a written cost reduction renders Analysis without errors and names the card.
// Public Zurgo sample; one library creature gets synthetic, test-only reduction wording (chosen by type, not name).
// Also: a core without the per-card direct list leaves that fact out instead of claiming zero sources.
"use strict";
const {chromium,webkit}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const original=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8").replace(/\r/g,"").trim();
const deck=JSON.parse(JSON.stringify(require("./fixtures/scryfall_deck.json").data));
const recs=require("./fixtures/scryfall_recs.json").data;
const reducerText=/\bcosts?\s+(?:\{[^}]+\}\s*)+less to cast\b/i;
const target=deck.find(c=>!c.card_faces&&c.oracle_text&&/\bCreature\b/.test(c.type_line)&&!/\b(Land|Legendary)\b/.test(c.type_line)&&!reducerText.test(c.oracle_text));
target.oracle_text+="\nThis spell costs {1} less to cast if you control a creature with power 4 or greater.";
const cards=deck.concat(recs);
const url=process.argv[2]||"http://127.0.0.1:8650/",apple=process.argv[3]==="webkit",base=new URL(".",url).href;
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  const ctx=await answeringContext(browser,{viewport:{width:1363,height:900},colorScheme:"dark",serviceWorkers:"block",reducedMotion:"reduce"});
  const errors=[];
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="cards.scryfall.io")return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#394052"/></svg>'});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0])).filter(Boolean):recs.slice(0,40);
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="json.edhrec.com")return r.abort();
    if(u.hostname==="iconick42.github.io")return r.fulfill({json:{}});
    errors.push("Unexpected request to "+u.hostname);return r.abort();
  });
  let p,tap;
  async function open(oldCore){
    p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(15000);
    tap=async s=>{const l=p.locator(s).first();await l.scrollIntoViewIfNeeded();await l.click();};
    // Simulate a cached core.js from before the per-card direct list existed.
    if(oldCore)await p.addInitScript(()=>Object.defineProperty(window,"CS",{configurable:true,set(v){
      const f=v.deckManaVisuals;v.deckManaVisuals=function(){const r=f.apply(this,arguments);delete r.directNonland;return r;};
      Object.defineProperty(window,"CS",{value:v,writable:true,configurable:true});}}));
    await p.goto(url);await p.fill("#exportText",original);await tap("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await tap("#planSkipBtn");
    await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");
    await p.waitForFunction(()=>Number(document.querySelector("#deckTotal")?.textContent)===100);
    await tap('[data-side="analysis"]');
    await p.waitForSelector("#manaVisuals");
  }
  try{
    await open(false);
    const fact=p.locator('#manaRamp .ramp-fact[data-kind="conditional"]');
    assert.equal(await fact.count(),1,"written reduction fact shown");
    assert.equal(await fact.locator("b").first().innerText(),"1");
    assert.match(await fact.innerText(),/card with a written cost reduction[\s\S]*Conditional: they lower some costs/);
    const chip=fact.locator(".strip-card");
    assert.equal(await chip.count(),1);
    assert.equal(await chip.getAttribute("aria-label"),"Show "+target.name);
    assert.equal(await chip.locator("img").count(),1,"the printed card's picture, not a name-only stand-in");
    await chip.click();await p.waitForSelector("#cardView[open]");
    assert.equal(await p.innerText("#cardViewName"),target.name);
    await p.keyboard.press("Escape");await p.waitForSelector("#cardView",{state:"hidden"});
    assert.match(await p.innerText("#manaRamp"),/nonland cards? tap for mana/);

    // A core.js without directNonland: no false "0 nonland cards tap for mana", reductions still named.
    await p.close();await open(true);
    assert.equal(await p.evaluate(()=>"directNonland" in CS.deckManaVisuals([],{})),false,"old core simulated");
    assert.equal(await p.locator('#manaRamp .ramp-fact[data-kind="direct"]').count(),0);
    assert.doesNotMatch(await p.innerText("#manaRamp"),/tap for mana|No printed \{T\}/);
    assert.equal(await p.locator('#manaRamp .ramp-fact[data-kind="conditional"] .strip-card').getAttribute("aria-label"),"Show "+target.name);
    assert.deepEqual(errors,[]);
    console.log("PASS",apple?"webkit":"chromium","deck with a written cost reduction opens; Analysis names it; old core omits direct fact");
  }catch(e){console.error(errors);throw e;}
  finally{await ctx.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
