// Run with Playwright available and a local preview URL or the published Pages URL.
// The app and its own assets load unchanged. Only upstream card feeds use fixtures.
"use strict";
const { chromium, webkit } = require("playwright");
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
  const ctx = await browser.newContext({viewport:{width,height},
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
    return {words:[e.textContent,label(e),...Array.from(e.querySelectorAll("*"),label)].join("\n"),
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
    const why="#stage .meta .why";
    await p.click(why+" summary");
    await audit(p,why);
    await audit(p,"#stage .card");
    const addAlt=await p.getAttribute("#stage .card img","alt");
    const added=all.find(c=>addAlt.startsWith(c.name+". "));
    assert.ok(added && added.oracle_text,"expected a known card with rules");
    assert.ok(addAlt.includes(added.type_line),"preserve the type in accessible text");
    assert.ok((await p.textContent(why+" .whybody")).length>15);
    await snap("add");
    await p.click(why+" summary");
    await p.click('#actions [data-choice="add"]');
    assert.equal(await total(p),101);
    const cut=await p.innerText("#swapLine .cutname");
    await audit(p,"#swapLine");
    await p.click("#swapLine .swapwhy");
    await p.waitForSelector("#swapSheet[open]");
    await audit(p,"#swapSheet");
    assert.match(await p.textContent("#swapSheet"),/What you lose/);
    assert.ok((await p.textContent("#swapSheetFor")).startsWith("Added "+added.name));
    assert.equal(await p.getAttribute("#swapSheet .cut","aria-label"),cut);
    const impact=p.locator("#swapSheet .pending-impact").first();
    await impact.locator("summary").click();
    await impact.locator(".projected").waitFor();
    assert.match(await impact.innerText(),/Quality.*[\s\S]*Early strength/);
    assert.ok(await impact.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await impact.locator("summary").click();
    await snap("sheet");
    await p.click("#swapSheetClose");
    if(w<900) await mode(p,"Deck");
    await p.click("#sideTabPicks");
    await audit(p,"#overCuts");
    assert.equal(await p.getAttribute("#overCuts .cut","aria-label"),cut);
    if(await p.isVisible("#altHead")) {
      await p.click("#altHead");
      await audit(p,"#altCuts");
    }
    await snap("over");
    await p.click('[data-side="analysis"]');
    await p.waitForSelector("#deckFitSummary");
    assert.match(await p.textContent("#deckFitSummary"),/Quality.*Strength.*Provisional/);
    assert.doesNotMatch(await p.textContent("#deckFitSummary"),/reference range|\bHigh\b/);
    if(await p.isVisible("#deckFitBody .cutideas")) await audit(p,"#deckFitBody .cutideas");
    await p.click("#sideTabDeck");
    await audit(p,"#deckRoles");
    assert.match(await p.textContent("#deckRoles"),/guide/);
    await mode(p,"Cut");
    await p.click("#cutShowList");
    await audit(p,"#cutListView .cutideas");
    assert.equal(await p.getAttribute("#cutListView li .cut","aria-label"),cut);
    const long=p.locator("#cutListView .cut-info details summary").first();
    if(await long.isVisible()) {
      await long.click();
      await audit(p,"#cutListView .cut-info details[open]");
      await long.click();
    }
    await snap("list");
    await p.locator("#cutListView li .thumb").first().click();
    await p.click("#cardView .effect-details summary");
    await audit(p,"#cardView");
    await p.waitForFunction(()=> {
      const e=document.querySelector("#cardView .effect-details[open]");
      return e && e.getBoundingClientRect().bottom<=innerHeight+1;
    });
    await snap("card");
    await p.click("#cardViewClose");
    await p.click("#cutShowSwipe");
    await p.click(why+" summary");
    await audit(p,why);
    await audit(p,"#stage .card");
    assert.match(await p.textContent(why+" .whybody"),/What you lose/);
    assert.ok((await p.getAttribute("#stage .card img","alt")).startsWith(cut.slice(4)));
    await snap("cut");
    await p.click(why+" summary");
    await p.click('#actions [data-choice="skip"]');
    assert.equal(await total(p),100);
    await p.click("#stage .undo-cut");
    assert.equal(await total(p),101);
    await mode(p,"Add");
    await p.click("#undoBtn");
    assert.equal(await total(p),100);
    console.log(browserName,w,"Add, cut sheet, Changes, list, details, Cut and Undo passed");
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
