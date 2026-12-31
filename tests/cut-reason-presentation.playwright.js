"use strict";
// node tests/cut-reason-presentation.playwright.js URL [webkit|chromium]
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
 await p.waitForSelector("#stage .card");await click('#actions [data-choice=add]:not([aria-disabled])');await p.waitForFunction(()=>document.querySelector("#deckTotal")?.textContent.trim()==="101");
 await click(width<500?"#tabCut":"#modeCut");await p.waitForSelector("#stage .cardname");const name=await p.locator("#stage .cardname").textContent(),reason=await p.locator("#stage .cut-context").innerText();assert.ok(reason.trim());assert.doesNotMatch(reason,/weaker card|ties in to little/i);
 await click("#cutShowList");await p.waitForSelector("#cutListView .cut-info");
 const entries=await p.locator("#cutListView .cut-info").evaluateAll(xs=>xs.map(x=>({name:x.querySelector("strong")?.textContent,reason:x.querySelector(".why")?.textContent||null})));
 const first=entries.find(x=>x.name===name);assert.ok(first,"same weighted suggestion available in list");assert.equal(first.reason,reason,"List and Swipe use same evidence sentence");assert.ok(entries.every(x=>x.reason?.trim()));
 assert.equal(await p.locator("#deckTotal").textContent(),"101");assert.deepEqual(errors,[]);console.log(width,"PASS unchanged deck total and same reason on actual Swipe and List",name,reason);
 }catch(e){console.error("visible",await p.locator("body").innerText());throw e}finally{await ctx.close()}
}
(async()=>{const b=await(apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{for(const width of [390,1363])await run(b,true,width)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
