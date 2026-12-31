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
async function run(browser,available) {
 const ctx=await browser.newContext({viewport:{width:440,height:956},hasTouch:true,isMobile:true,serviceWorkers:"block",reducedMotion:"reduce"});
 const p=await ctx.newPage(),errors=[]; p.on("pageerror",e=>errors.push(e.message)); p.setDefaultTimeout(25000);
 const click=async s=>{let l=typeof s==="string"?p.locator(s).first():s;await l.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await l.tap()};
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
 const normal=async()=>{
   await p.waitForSelector(available?".tune-swap":".round-empty .what-open");
   assert.equal(await p.locator("#whatOutFind").isVisible(),false);
   assert.equal(await p.locator("#tuneView .what-open").count(),1);
   assert.equal(await p.locator("#tuneView .what-open.primary").count(),0);
   if(available){assert(await p.locator(".tune-pair").isVisible());assert(await p.evaluate(()=>document.querySelector(".tune-actions").getBoundingClientRect().top < document.querySelector("#tuneView .what-open").getBoundingClientRect().top));}
   else {assert.match(await p.locator(".round-empty").innerText(),/No Cards Loaded for Swaps/);assert(await p.getByRole("button",{name:"Browse Cards to Add",exact:true}).isVisible());}
 };
 try {
   await p.goto(url);await p.fill("#exportText",original);await click("#loadBtn");
   await p.waitForFunction(()=>document.querySelector("#deckTotal")?.textContent.trim()==="100");
   if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
   await p.waitForLoadState("networkidle").catch(()=>{});
   // Your Deck has no duplicate Tune shortcut; the main navigation is the one Tune route.
   await click("#tabDeck");await click("#sideTabDeck");assert.equal(await p.locator("#deckTuneBtn").count(),0);
   await click("#tabTune");await normal();
   if(process.env.SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,(apple?"webkit":"chromium")+"-"+available+"-first.png")});
   await click("#tuneView .what-open");await p.waitForSelector("#whatOutFind");assert(await p.getByRole("button",{name:"Back to Suggestions",exact:true}).isVisible());
   await click(p.getByRole("button",{name:"Back to Suggestions",exact:true}));await normal();
   await click("#tuneView .what-open");await p.waitForSelector("#whatOutFind");
   await click("#tabTune");await normal();
   await click("#tabAdd");await click("#tabTune");await normal();
   if(!available){await click("#tuneView .round-restart");await click('#filterSheet[open] [data-goal="ramp"]');await click("#filterDone");await p.waitForSelector(".round-empty .primary");assert.match(await p.locator(".round-empty h2").innerText(),/No Cards Loaded for Swaps/);await click(p.getByRole("button",{name:"Find Ramp Cards",exact:true}));assert(await p.locator("body.tab-add").count());assert.match(await p.locator("#lookingAt").innerText(),/Ramp/i); }
   if(available){
     // Analysis early-card discovery is an Add search by role and Mana Value 1-3, never a hidden Tune goal.
     const at=n=>p.waitForFunction(x=>document.querySelector("#deckTotal")?.textContent.trim()===x,String(n));
     await click("#tabDeck");await click("[data-side=analysis]");await p.waitForSelector("#earlyFinds");
     assert.equal(await p.locator("#increaseStrength").count(),0);
     await click('#earlyFinds button[data-role="ramp"]');await p.waitForSelector("body.tab-add #stage .card");
     assert.match(await p.locator("#lookingAt").innerText(),/Ramp.*Mana Value 1–3/);
     await p.waitForSelector("#actions [data-choice=add]:not([aria-disabled])");await click("#actions [data-choice=add]");await at(101);
     await click("#tabTune");
     const over=await p.locator("#tuneView").innerText();
     assert.match(over,/Cut 1 card to get back to 100/);assert.match(over,/At 100 cards, Tune shows swap ideas for any role\./);
     await click(p.getByRole("button",{name:"Cut Cards",exact:true}));await p.waitForSelector("body.tab-cut");
     if(!(await p.isVisible("#stage .card"))&&await p.isVisible("#cutShowSwipe"))await click("#cutShowSwipe");
     await p.waitForSelector("#actions [data-choice=skip]:not([aria-disabled])");await click("#actions [data-choice=skip]");await at(100);
     // Back in Tune: ordinary swap ideas, the player's own filters, and Undo apart from the choices.
     await click("#tabTune");await p.waitForSelector(".tune-swap");
     assert.equal(await p.locator("#tuneView .tune-actions .undo-pair").count(),0);
     assert.match(await p.locator("#tuneView .tune-recover .undo-pair").innerText(),/^Undo swap\. Restore .+ and remove .+$/);
     await click("#tuneView .round-restart");await p.waitForSelector("#filterSheet[open]");
     assert.equal(await p.inputValue("#roundGoal"),"");assert.equal(await p.locator('#filterSheet [data-goal="strength"]').count(),0);
     assert.equal(await p.textContent("#fManaMaxValue"),"No maximum");
     await click("#filterSheetClose");
     await click("#tuneView .tune-recover .undo-pair");await at(100);
   }
   assert.equal(await p.textContent("#deckTotal"),"100");assert.deepEqual(errors,[]);
   console.log(apple?"webkit":"chromium",available?"feed available":"feed unavailable","PASS Deck Tune first click, optional compare, suggestions/back, tab reset and navigation");
 }catch(e){console.error("visible state",await p.locator("body").innerText());if(process.env.SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,(apple?"webkit":"chromium")+"-"+available+"-FAIL.png")});throw e;}finally {await ctx.close()}
}
(async()=>{const b=await(apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{for(const available of process.env.NO_FEED_ONLY?[false]:[true,false])await run(b,available)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
