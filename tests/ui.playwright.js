// Run with Playwright available and a local preview URL or the published Pages URL.
// The app and its own assets load unchanged. Only upstream card feeds use fixtures.
"use strict";
const { chromium } = require("playwright");
const answeringContext=require("./answer-commander.js");
const assert = require("node:assert/strict");
const { decks } = require("./fixtures/scryfall_2026-11-30_decks.json");
const CS = require("../core.js");
const url = process.argv[2] || "http://localhost:8000/";
const deck = decks.marrow.export.replace("1 Arcane Signet", "1 Arcane Signet (TRC) 485");
const all = Object.values(decks).flatMap(d => d.cards).map(c=>({...c,image_uris:{
  normal:"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="gray"/></svg>')
}}));
const picks = all.filter(c => !deck.includes(c.name) && !c.type_line.includes("Land") &&
  c.color_identity.every(x => x === "B")).slice(0, 36);
const cardviews = picks.map((c,i) => ({name:c.name, id:c.id, inclusion:100-i, num_decks:200, synergy:0.1}));
const errors = [];
async function start(browser, width, height) {
  const ctx = await answeringContext(browser,{viewport:{width,height}, permissions:["clipboard-read","clipboard-write"],
    reducedMotion:"reduce", serviceWorkers:"block", hasTouch:width<900, isMobile:width<900});
  const p = await ctx.newPage();
  p.setDefaultTimeout(url.startsWith("https://") ? 30000 : 6500);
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
const copy = async p => {
  if (p.viewportSize().width < 900) await mode(p,"Deck");
  if (!await p.isVisible("#copyDeckBtn")) await p.click("#sideTabDeck");
  await p.click("#copyDeckBtn");
  await p.waitForFunction(()=>document.querySelector("#copyDeckMsg").textContent.includes("Copied"));
  return (await p.evaluate(()=>navigator.clipboard.readText())).replace(/\r/g,"");
};
const size = text=>CS.deckSize(CS.parseExport(text).cards);

async function check(browser,w,h){
  const p = await start(browser,w,h);
  const mobile = w<900;
  const choose = name => mode(p,name);
  const press = choice => p.click('#actions [data-choice="'+choice+'"]');
  const cardCount = async n=>{
    assert.equal(await total(p),n);
    assert.equal(await p.locator("#stripCount").evaluate(e=>Number(e.firstChild.nodeValue)),n);
    assert.equal(await p.locator("body").evaluate(e=>e.scrollWidth<=innerWidth+1),true,w+" overflow");
  };
  const stale = async()=>{
    assert.match(await p.textContent("#copyDeckMsg"),/Deck changed since copy.*Copy again/);
    assert.equal(await p.locator("#copyDeckBox").inputValue(),"");
  };
  try {
    const base=await copy(p);
    assert.equal(size(base),100);
    assert.ok(base.includes("(TRC) 485"));
    await choose("Add");
    await p.focus(mobile ? "#tabAdd" : "#modeAdd");
    await p.keyboard.press("ArrowRight");
    assert.equal(await p.evaluate(()=>document.activeElement.id),mobile?"tabCut":"modeCut");
    await cardCount(100);
    await choose("Tune");
    await p.waitForSelector(".tune-swap");
    const before = await p.innerText(".tune-pair");
    await p.evaluate(()=>document.activeElement.blur());
    await p.keyboard.press("ArrowRight");
    assert.equal(await p.innerText(".tune-pair"),before);
    assert.equal(await p.locator(".undo-pair").count(),0);
    const bottom = await p.locator(".tune-swap").evaluate(e=>Math.round(e.getBoundingClientRect().bottom));
    const limit = mobile ? (await p.locator("#tabBar").boundingBox()).y : h;
    console.log(w,"Tune button bottom",bottom,"visible area",limit);
    assert.ok(bottom <= limit);
    await p.click(".tune-swap");
    await cardCount(100);
    await stale();
    const after=await copy(p);
    assert.equal(size(after),100);
    assert.notEqual(after,base);
    await choose("Add");
    assert.equal(await p.getAttribute("#undoBtn","aria-label"),"Undo swap");
    await p.click("#undoBtn");
    await stale();
    assert.equal(await copy(p),base);

    await choose("Tune");
    await p.click(".tune-swap");
    await choose("Add");
    await press("maybe");
    await choose("Tune");
    await p.click(".undo-pair");
    assert.equal(await p.textContent("#segMaybe"),"1");
    assert.equal(await copy(p),base);
    await choose("Tune");
    await p.click(".tune-swap");
    const saved=await copy(p);
    await p.reload({waitUntil:"domcontentloaded", timeout:60000});
    await p.waitForSelector("#stage .card");
    assert.equal(await copy(p),saved);
    await choose("Add");
    await p.click("#undoBtn");
    assert.equal(await copy(p),base);
    assert.equal(await p.textContent("#segMaybe"),"1");
    console.log(w,"swap, unrelated Maybe, reload, matching printed export and keyboard focus passed");

    await choose("Add");
    await p.focus("#stage");
    await p.keyboard.press("ArrowRight");
    await cardCount(101);
    await stale();
    assert.equal((await p.textContent("#cutLeft")).trim(),"1");
    assert.equal(await p.locator("#swapLine,#swapSheet,#overCuts,#altCuts,.side .cutideas").count(),0);
    const draft=await copy(p);
    assert.equal(size(draft),101);
    assert.match(await p.innerText("#copyDeckMsg"),/draft/);
    await choose("Cut");
    const first="Cut "+await p.innerText("#stage .cardname");
    if(p.viewportSize().width<900)await p.click("#tabDeck");
    await p.click("#sideTabDeck");
    await p.click("#cutShowList");
    assert.equal(await p.locator("#cutListView .cut").first().getAttribute("aria-label"),first);
    if(await p.isVisible("#cutExpand")){
      await p.click("#cutExpand");
      assert.ok(await p.locator("#cutListView li").count()>6);
    }
    await p.locator("#cutListView .cut").first().click();
    await cardCount(100);
    await stale();
    await p.click("#cutListView .undo-cut");
    await cardCount(101);
    await p.click("#cutShowSwipe");
    await press("skip");
    await cardCount(100);
    assert.equal(await p.innerText("#stage .undo-cut"),"Undo Cut \u00b7 "+first.slice(4));
    if(mobile) await choose("Deck");
    await p.click("#sideTabDeck");
    const name = first.endsWith("Arcane Signet") ? "Dark Ritual" : "Arcane Signet";
    await p.click("#cardsListBtn");
    await p.fill("#deckSearch",name);
    await p.click("#deckEditor .cut");
    await cardCount(99);
    assert.match(await p.textContent("#stage"),/Add 1 to reach 100/);
    assert.equal(size(await copy(p)),99);
    await p.click("#deckEditor .restore");
    await cardCount(100);
    await stale();
    assert.equal(await p.inputValue("#deckSearch"),name);
    await p.click("#cardsGalleryBtn");
    await choose("Cut");
    await p.click("#stage .undo-cut");
    assert.equal(await copy(p),draft);
    await choose("Add");
    await p.click("#undoBtn");
    assert.equal(await copy(p),base);
    console.log(w,"comparison, List, Swipe, final undo, search, 101/100/99/100 and draft exports passed");
    await choose("Tune");
    await p.click(".tune-swap");
    const traded = await copy(p);
    const added = traded.split("\n").find(line=>line && !base.includes(line)).replace(/^1 /,"");
    await p.click("#cardsListBtn");
    await p.fill("#deckSearch",added);
    await p.click("#deckEditor .cut");
    await cardCount(99);
    await p.click("#deckEditor .restore");
    await cardCount(100);
    await choose("Add");
    await p.click("#undoBtn");
    assert.equal(await copy(p),base);
    await choose("Tune");
    await p.click(".tune-swap");
    await p.click("#deckBtn");
    await p.click("#newDeckSheetBtn");
    await p.click("#changeDeckBtn");
    await p.click("#startOverBtn");
    await p.click("#resetConfirm");
    await cardCount(100);
    await p.click("#deckBtn");
    await p.click("#resetChoices");
    await p.click("#previousReset");
    await choose("Add");
    await p.click("#undoBtn");
    assert.equal(await copy(p),base);
    console.log(w,"restored picks and reset recovery passed");

    await choose("Tune");
    await p.click(".tune-swap");
    await p.click("#deckBtn");
    await p.click("#newDeckSheetBtn");
    await p.click("#changeDeckBtn");
    const revised = deck.replace("1 Mirror Box\n","").replace("28 Swamp","29 Swamp");
    await p.fill("#exportText",revised);
    await p.click("#loadBtn");
    await p.waitForSelector("#stage .card");
    await choose("Add");
    await p.click("#undoBtn");
    assert.equal((await copy(p)).trim(),revised.trim());
    console.log(w,"carry-over on edited import passed");
    await p.click("#sideTabPicks");
    await p.click('[data-list="maybe"]');
    await p.click("#deckBtn");
    await p.click("#newDeckSheetBtn");
    await p.fill("#exportText",decks.sidisi.export);
    await p.click("#loadBtn");
    await p.waitForSelector("#app");
    if(await p.isVisible("#planSkipBtn")) await p.click("#planSkipBtn");
    assert.equal(await p.getAttribute("#sideTabDeck","aria-pressed"),"true");
    assert.equal(await p.getAttribute('[data-list="add"]',"aria-pressed"),"true");
    assert.equal(await p.textContent("#segMaybe"),"0");
    assert.equal(await p.inputValue("#deckSearch"),"");
    assert.equal(await p.textContent("#copyDeckMsg"),"");
    await p.click("#deckBtn");
    await p.locator("#otherDecks button").filter({hasText:"Marrow-Gnawer"}).first().click();
    await p.waitForFunction(()=>document.getElementById("cmdFull").textContent.includes("Marrow"));
    await p.waitForFunction(()=>document.getElementById("segMaybe").textContent==="1");
    assert.equal(await p.getAttribute("#sideTabPicks","aria-pressed"),"true");
    assert.equal(await p.getAttribute('[data-list="maybe"]',"aria-pressed"),"true");
    console.log(w,"new deck isolation and saved deck return passed");
  } catch(e){
    console.error((await p.innerText("body")).slice(0,1250)); throw e;
  } finally {await p.context().close();}
}
(async()=>{
  const browser=await chromium.launch({
    executablePath:process.env.CHROME_BIN || undefined,
    proxy:process.env.BROWSER_PROXY ? {server:process.env.BROWSER_PROXY} : undefined
  });
  try {
    for(const [w,h] of [[1363,936],[320,568],[390,844]]) await check(browser,w,h);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
