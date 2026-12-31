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
async function start(browser, width, height, textOnly=false) {
  const ctx = await answeringContext(browser,{viewport:{width,height},
    colorScheme:width===390?"light":"dark", reducedMotion:"reduce", serviceWorkers:"block", hasTouch:width<900, isMobile:width<900});
  const p = await ctx.newPage();
  p.setDefaultTimeout(url.startsWith("https://") ? 30000 : 6500);
  p.on("pageerror", e => {errors.push(e.message);console.error(e.stack);});
  await p.route("https://api.scryfall.com/**", route => {
    const ids = route.request().postDataJSON()?.identifiers;
    let data = ids ? ids.map(x=>all.find(c=> c.id===x.id || c.name===x.name ||
      (x.set && c.set===x.set.toLowerCase() && c.collector_number===x.collector_number))).filter(Boolean)
      : picks;
    if(textOnly) data = data.map(c=>({...c,image_uris:undefined}));
    return route.fulfill({json:{data, has_more:false}});
  });
  await p.route("https://json.edhrec.com/**", route => route.fulfill({json:{
    container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}}));
  await p.route("https://iconick42.github.io/commander-swipe-data/**", route => route.fulfill({json:{}}));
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

// Check the visible and assistive versions of an explanation, including hover text.
const raw = /\{[A-Z0-9/]+\}|same (?:plan )?job|fewer links|few links|stronger|weak fit|weak for its job|ties in to little|strength \d+|\/100\b|cards use it|Ties into your deck|no clear job|~\d+ typical|works with .*:|tie-in \d+/i;
async function audit(p, selector) {
  const area = p.locator(selector).first();
  await area.waitFor();
  const result = await area.evaluate(e => {
    const label = n => ["title","aria-label","alt"].map(k=>n.getAttribute(k)).filter(Boolean).join(" ");
    const prose = e.cloneNode(true);
    prose.querySelectorAll("[data-function-key]").forEach(tag=>tag.remove());
    return {words:[prose.textContent,label(e),...Array.from(e.querySelectorAll("*"),label)].join("\n"),
      overflow:e.scrollWidth - e.clientWidth,view:document.body.scrollWidth-innerWidth};
  });
  assert.doesNotMatch(result.words,raw,selector+" leaks shorthand or scores. "+result.words.slice(0,180));
  assert.ok(result.overflow<=1 && result.view<=1,selector+" has horizontal overflow");
}
async function check(browser,w,h) {
  const p = await start(browser,w,h);
  const snap=async name=>{
    if(process.env.SHOTS) await p.screenshot({path:browserName+w+name+".png"});
  };
  try {
    await mode(p,"Add");
    const why="#stage .meta > .why";
    // Everyone can open the same exact rules reference from the card.
    if(w<900) assert.equal(await p.locator(why).count(),0);
    await p.click("#stage .card");
    await p.waitForSelector("#cardView[open]");
    const cardRules="#cardView .effect-details";
    assert.equal(await p.locator(cardRules).evaluate(el=>el.open),false);
    await p.click(cardRules+" > summary");
    await audit(p,cardRules);
    await audit(p,"#stage .card");
    const addAlt=await p.getAttribute("#stage .card img","alt");
    const added=all.find(c=>addAlt.startsWith(c.name+". "));
    assert.ok(added && added.oracle_text,"expected a known card with rules");
    assert.ok(addAlt.includes(added.type_line),"preserve the type in accessible text");
    assert.ok((await p.textContent(cardRules+" .effect-note")).length>15);
    await snap("add");
    await p.click("#cardViewClose");
    await p.waitForSelector("#cardView",{state:"hidden"});
    await p.click('#actions [data-choice="add"]');
    assert.equal(await total(p),101);
    assert.equal(await p.locator("#swapLine,#swapSheet,#overCuts,#altCuts,.side .cutideas").count(),0);
    if(w<900) await mode(p,"Deck");
    await p.click("#sideTabPicks");
    assert.ok((await p.innerText("#addedList")).includes(added.name));
    await snap("over");
    await p.click('[data-side="analysis"]');
    await p.waitForSelector("#planText");
    assert.match(await p.innerText("#planText"),/101 of 100/);
    assert.equal(await p.locator("#stScore,#stPower,#drawOdds").count(),0);
    assert.equal(await p.locator("#deckFitBody .cutideas").count(),0);
    await p.click("#sideTabDeck");
    await audit(p,"#deckRoles");
    assert.match(await p.textContent("#deckRoles"),/guide/);
    await mode(p,"Cut");
    const cut="Cut "+await p.innerText("#stage .cardname");
    assert.ok((await p.getAttribute("#cutScope","aria-label")).includes(added.name));
    if(p.viewportSize().width<900)await p.click("#tabDeck");
    await p.click("#sideTabDeck");
    await p.click("#cutShowList");
    await audit(p,"#cutListView .cutideas");
    assert.equal(await p.getAttribute("#cutListView li .cut","aria-label"),cut);
    const impact=p.locator("#cutListView .pending-impact").first();
    await impact.locator("summary").click();
    await impact.locator(".projected").waitFor();
    assert.match(await impact.innerText(),/Early draw odds[\s\S]*first-10 draw estimate/);
    assert.ok(await impact.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await impact.locator("summary").click();
    const long=p.locator("#cutListView .cut-info details.fns summary").first();
    if(await long.isVisible()) {
      await long.click();
      await audit(p,"#cutListView .cut-info details[open]");
      await long.click();
    }
    await snap("list");
    await p.locator("#cutListView li .thumb").first().click();
    await p.click("#cardView .effect-details > summary");
    await audit(p,"#cardView");
    await p.waitForFunction(()=> {
      const e=document.querySelector("#cardView .effect-details[open]");
      return e && e.getBoundingClientRect().bottom<=innerHeight+1;
    });
    await snap("card");
    await p.click("#cardViewClose");
    await p.click("#cutShowSwipe");
    await p.click(why+" > summary");
    await audit(p,why);
    await audit(p,"#stage .card");
    assert.ok((await p.textContent(why+" .whybody")).length>20); assert.doesNotMatch(await p.textContent(why+" .whybody"),/What you lose/);
    assert.ok((await p.getAttribute("#stage .card img","alt")).startsWith(cut.slice(4)));
    await snap("cut");
    await p.click(why+" > summary");
    await p.click('#actions [data-choice="skip"]');
    assert.equal(await total(p),100);
    await p.click("#stage .undo-cut");
    assert.equal(await total(p),101);
    await mode(p,"Add");
    await p.click("#undoBtn");
    assert.equal(await total(p),100);
    console.log(browserName,w,"Add, Changes, paired cut list, preview, Cut and Undo passed");
  } finally { await p.context().close(); }
}

async function noArt(browser) {
  const p=await start(browser,320,568,true);
  try {
    await mode(p,"Add");
    await audit(p,"#stage .textface");
    assert.ok((await p.textContent("#stage .textface .oracle")).length>0);
    await p.click('#actions [data-choice="add"]');
    assert.equal(await total(p),101);
    await mode(p,"Cut");
    await audit(p,"#stage .textface");
    assert.ok((await p.textContent("#stage .textface .oracle")).length>0);
    console.log(browserName,"no-art text fallbacks passed");
  } finally { await p.context().close(); }
}
(async()=>{
  const browser=process.env.WEBKIT_BIN ?
    await webkit.launch({executablePath:process.env.WEBKIT_BIN}) :
    await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:["--no-sandbox","--disable-dev-shm-usage"]});
  try {
    const sizes=[[320,568],[390,844]];
    if(browserName==="chromium") sizes.push([1366,936]);
    for(const [w,h] of sizes) await check(browser,w,h);
    await noArt(browser);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
