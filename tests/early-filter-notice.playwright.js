"use strict";
// node tests/tune-entry.playwright.js URL [webkit|chromium]
const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict"), path = require("node:path"), fs = require("node:fs");
const fixtures = path.join(__dirname,"fixtures");
const original = fs.readFileSync(path.join(fixtures,"zurgo_export.txt"),"utf8").trim();
const deck = require("./fixtures/scryfall_deck.json").data;
const picks = require("./fixtures/scryfall_recs.json").data.filter(c => !deck.some(d=>d.name===c.name) && !c.type_line.includes("Land") && !c.name.includes("//") && c.color_identity.every(k=>"WBR".includes(k))).slice(0,32);
const cards=deck.concat(picks),views=picks.map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:.1}));
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";
async function run(browser,available,width) {
 const ctx=await browser.newContext({viewport:{width,height:width<500?844:1000},hasTouch:width<500,isMobile:width<500,serviceWorkers:"block",reducedMotion:"reduce"});
 const p=await ctx.newPage(),errors=[]; p.on("pageerror",e=>errors.push(e.message)); p.setDefaultTimeout(25000);
 const click=async s=>{let l=typeof s==="string"?p.locator(s).first():s;await l.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await (width<500?l.tap():l.click())};
 await ctx.route("**/*",r=>{
   const req=r.request(),u=new URL(req.url());if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
   if(u.hostname==="json.edhrec.com")return available?r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:views}]}}}}):r.fulfill({status:503,json:{}});
   if(u.hostname==="iconick42.github.io")return r.fulfill({json:{}});
   if(u.hostname==="api.scryfall.com"){const ids=req.postDataJSON()?.identifiers;if(u.pathname==="/cards/named")return r.fulfill({json:cards.find(c=>c.name===u.searchParams.get("exact"))||cards[0]});
     const data=ids?ids.map(x=>(available?cards:deck).find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0]||(x.set===c.set&&x.collector_number===c.collector_number))).filter(Boolean):available?picks:[];
     return r.fulfill({json:{data,has_more:false}})}
   if(u.hostname==="cards.scryfall.io")return r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#44465e"/></svg>',contentType:"image/svg+xml"});
   return r.abort();
 });

 try{
 await p.goto(url);await p.fill("#exportText",original);await click("#loadBtn");await p.waitForFunction(()=>document.querySelector("#deckTotal")?.textContent.trim()==="100");if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
 if(width<500)await click("#tabDeck");await click("[data-side=analysis]");await p.waitForSelector("#earlyFinds");
 await click('#earlyFinds button[data-role="ramp"]');await p.waitForSelector("body.tab-add");
 assert.match(await p.locator("#lookingAt").innerText(),/Ramp.*Mana Value 1[\u2013-]3/);
 assert.match(await p.locator("#status").innerText(),/Showing Ramp with Mana Value 1[\u2013-]3/);
 await click("#filtersBtn");await p.waitForSelector("#filterSheet[open]");await click("#filterReset");await click("#filterSheetClose");
 assert.match(await p.locator("#status").innerText(),/Showing Ramp with Mana Value 1[\u2013-]3/,"cancel leaves original analysis notice");
 await click("#filtersBtn");await p.waitForSelector("#filterSheet[open]");assert.equal(await p.textContent("#fManaMinValue"),"1");assert.equal(await p.textContent("#fManaMaxValue"),"3");
 await click("#filterReset");await click("#filterDone");
 assert.match(await p.locator("#lookingAt").innerText(),/Ramp/);
 assert.doesNotMatch(await p.locator("#lookingAt").innerText(),/Mana Value 1[\u2013-]3/);
 assert.doesNotMatch(await p.locator("#status").innerText(),/Showing Ramp with Mana Value 1[\u2013-]3/,"applied reset must retire the obsolete early discovery notice");
 await click("#filtersBtn");await p.waitForSelector("#filterSheet[open]");assert.equal(await p.textContent("#fManaMinValue"),"0");assert.equal(await p.textContent("#fManaMaxValue"),"No maximum");await click("#filterSheetClose");
 if(width<500)await click("#tabDeck");await click("[data-side=analysis]");await p.waitForSelector("#earlyFinds");
 await click('#earlyFinds button[data-role="ramp"]');await p.waitForSelector("body.tab-add");assert.match(await p.locator("#status").innerText(),/Showing Ramp with Mana Value 1[\u2013-]3/);
 const clear=p.getByRole("button",{name:"Clear filters",exact:true});await clear.waitFor({state:"visible"});await click(clear);assert.doesNotMatch(await p.locator("#status").innerText(),/Showing Ramp with Mana Value 1[\u2013-]3/,"direct Clear filters retires early notice");assert.match(await p.locator("#lookingAt").innerText(),/Ramp/);
 assert.deepEqual(errors,[]);console.log(width,"PASS early analysis notice cancellation, reset, current role/filter, and reentry");
 }catch(e){console.error("visible",await p.locator("body").innerText());throw e}finally{await ctx.close()}
}
(async()=>{const b=await(apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{for(const width of [390,1363])await run(b,true,width)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
