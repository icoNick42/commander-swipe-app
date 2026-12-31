// node tests/deck-analysis-ux.playwright.js URL [webkit|chromium]
// Your Deck browsing (vertical grid, jump, List with exact quantities, deck-only search) and the Analysis
// presentation (curve facts, folded scope, exact opening odds, sample drawn then sorted, plan chips, folded combos).
// Public Zurgo sample. Card art is a placeholder; external requests are fulfilled locally or blocked.
"use strict";
const {chromium,webkit}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const original=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8").replace(/\r/g,"").trim();
const deck=require("./fixtures/scryfall_deck.json").data;
const recs=require("./fixtures/scryfall_recs.json").data;
const cards=deck.concat(recs);
const url=process.argv[2]||"http://127.0.0.1:8650/",apple=process.argv[3]==="webkit",base=new URL(".",url).href;
const lines=original.split("\n").map(l=>{const m=/^(\d+) (.+?) \(/.exec(l);return {qty:+m[1],name:m[2]};});
async function journey(browser,width,height){
  const mobile=width<900;
  const ctx=await answeringContext(browser,{viewport:{width,height},colorScheme:"dark",hasTouch:mobile,isMobile:mobile,serviceWorkers:"block",reducedMotion:"reduce"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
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
  const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(15000);
  const tap=async s=>{const l=typeof s==="string"?p.locator(s).first():s;await l.scrollIntoViewIfNeeded();await (mobile?l.tap():l.click());};
  const deckTab=async()=>{if(mobile)await tap("#tabDeck");};
  const copy=async()=>{await deckTab();await tap("#sideTabDeck");await p.evaluate(()=>window.copied=null);await tap("#copyDeckBtn");await p.waitForFunction(()=>!!window.copied);return p.evaluate(()=>window.copied.trim().replace(/\r/g,""));};
  const noOverflow=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"page overflows sideways");
  // Tap a tile where a finger would: it must be the top element at its centre, clear of the bars.
  async function inspect(locator,name){
    await locator.evaluate(e=>e.scrollIntoView({block:"center",behavior:"instant"}));
    const ok=await locator.evaluate(e=>{const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return r.width>=44&&r.height>=44&&r.right<=innerWidth+1&&e.contains(document.elementFromPoint(x,y));});
    assert.ok(ok,name+" is not reachable");
    await (mobile?locator.tap():locator.click());
    await p.waitForSelector("#cardView[open]");
    assert.equal(await p.innerText("#cardViewName"),name);
    await tap("#cardViewClose");await p.waitForSelector("#cardView",{state:"hidden"});
  }
  try{
    await p.goto(url);await p.fill("#exportText",original);await tap("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await tap("#planSkipBtn");
    await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");
    await p.waitForFunction(()=>Number(document.querySelector("#deckTotal")?.textContent)===100);
    const before=await copy();
    assert.equal(before,original);

    // ---- Deck: one Tune route (main navigation), a deck-only search, a vertical gallery.
    assert.equal(await p.locator("#deckTuneBtn").count(),0,"no duplicate Tune shortcut in Your Deck");
    assert.equal(await p.locator(mobile?"#tabTune":"#modeTune").isVisible(),true,"main Tune navigation remains");
    assert.equal(await p.getAttribute("#deckSearch","placeholder"),"Search your deck");
    assert.equal(await p.getAttribute("#cardsGalleryBtn","aria-pressed"),"true");
    await p.waitForSelector("#deckGallery .deck-grid > .glow-card");
    const tiles=p.locator("#deckGallery .deck-grid > .glow-card");
    assert.equal(await tiles.count(),lines.length,"one tile per distinct card");
    assert.equal(await p.locator("#deckGallery details, #deckGallery .deck-shelf").count(),0,"no folds or sideways shelves");
    assert.ok(await p.locator("#deckGallery .deck-grid").evaluateAll(gs=>gs.every(g=>g.scrollWidth<=g.clientWidth+1)),"a grid scrolls sideways");
    assert.match(await p.innerText("#deckGallery .gallery-group:first-child h3"),/^Commander\s+1$/);
    const groupCounts=await p.locator("#deckGallery .gallery-group h3 .grpn").allInnerTexts();
    assert.equal(groupCounts.reduce((a,b)=>a+Number(b),0),100,"group counts add up to the deck");
    const width0=await tiles.first().evaluate(e=>e.getBoundingClientRect().width);
    assert.ok(width0>=(mobile?100:90),"tile too small to read: "+width0);
    await noOverflow();
    // First, middle and last card of a 100-card deck, each by plain vertical scrolling.
    const names=await tiles.evaluateAll(ts=>ts.map(t=>t.title.replace(/ · Pinned$/,"")));
    for(const i of [1,Math.floor(names.length/2),names.length-1])await inspect(tiles.nth(i),names[i]);
    // Jump straight to the last type, then the last land is a short scroll away.
    const jumps=await p.locator("#deckJump button").allInnerTexts();
    assert.ok(jumps.some(t=>/^Lands\s*32$/.test(t.trim())),jumps.join("|"));
    await tap('#deckJump [data-jump="Lands"]');
    await p.waitForFunction(()=>{const h=document.querySelector("#deck-grid-lands h3");const r=h.getBoundingClientRect();return r.top>=0&&r.top<innerHeight/2;});
    assert.equal(await p.evaluate(()=>document.activeElement===document.querySelector("#deck-grid-lands h3")),true);
    if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+"/deck-grid-"+width+".png"});

    // ---- List: exact quantities and order within types, a meaningful switch, no unexplained cut offers.
    await tap("#cardsListBtn");
    assert.equal(await p.getAttribute("#cardsListBtn","aria-pressed"),"true");
    assert.equal(await p.getAttribute("#cardsGalleryBtn","aria-pressed"),"false");
    assert.equal(await p.isVisible("#deckGallery"),false);
    assert.match(await p.innerText("#deckListNote"),/Cut removes one copy now; Put Back returns it/);
    const rows=await p.locator("#allCardsList li > span").allInnerTexts();
    const listed=new Map(rows.map(t=>{const m=/^(?:(\d+) )?(.+)$/.exec(t.trim());return [m[2],Number(m[1]||1)];}));
    for(const l of lines)assert.equal(listed.get(l.name),l.qty,l.name);
    assert.equal([...listed.values()].reduce((a,b)=>a+b,0),100);
    for(const sec of await p.locator("#allCardsList .list-group").all()){
      const own=(await sec.locator("li > span").allInnerTexts()).map(t=>t.replace(/^\d+ /,"").toLowerCase());
      assert.deepEqual(own,[...own].sort(),"alphabetical within a type");
    }
    await tap('#deckJump [data-jump="Lands"]');
    await p.waitForFunction(()=>{const r=document.querySelector("#deck-list-lands").getBoundingClientRect();return r.top>=0&&r.top<innerHeight/2;});
    if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+"/deck-list-"+width+".png"});

    // ---- Search covers only this deck and stays in the chosen view.
    await p.fill("#deckSearch","sol");
    const found=await p.locator("#allCardsList li > span").allInnerTexts();
    assert.ok(found.length>0&&found.every(t=>/sol/i.test(t)),found.join("|"));
    assert.ok(found.every(t=>lines.some(l=>t.includes(l.name))),"search found a card outside the deck");
    await p.fill("#deckSearch","Llanowar Elves");
    assert.match(await p.innerText("#deckEditor"),/No matching cards in this deck/);
    assert.equal(await p.locator("#deckJump button").count(),0);
    await tap("#cardsGalleryBtn");
    assert.equal(await p.inputValue("#deckSearch"),"Llanowar Elves");
    assert.equal(await p.isVisible("#deckGallery"),true);
    assert.match(await p.innerText("#deckGallery"),/No matching cards in this deck/);
    assert.equal(await p.locator("#deckJump button").count(),0);
    await p.fill("#deckSearch","sol");
    assert.equal(await p.getAttribute("#cardsGalleryBtn","aria-pressed"),"true");
    const galleryFound=await tiles.evaluateAll(ts=>ts.map(t=>t.title));
    assert.ok(galleryFound.length>0&&galleryFound.every(t=>/sol/i.test(t)));
    assert.equal(galleryFound.length,found.length);
    await tap("#cardsListBtn");
    assert.equal(await p.inputValue("#deckSearch"),"sol");
    assert.deepEqual(await p.locator("#allCardsList li > span").allInnerTexts(),found);
    await p.fill("#deckSearch","");
    assert.equal(await p.getAttribute("#cardsListBtn","aria-pressed"),"true");
    assert.equal(await p.locator("#allCardsList li > span").count(),rows.length);
    await tap("#cardsGalleryBtn");
    assert.equal(await tiles.count(),lines.length);
    assert.equal(await copy(),before,"browsing never edits the deck");

    // ---- Analysis: facts first, accounting folded, exact opening odds.
    await deckTab();await tap('[data-side="analysis"]');
    await p.waitForSelector("#manaVisuals");
    const checklist = p.locator("#stScore");
    const openingAverage = p.locator("#stPower");
    const method = p.locator("#qualityGuide");
    assert.match(await checklist.innerText(),/Checklist points[\s\S]*\d+\/100/);
    assert.match(await openingAverage.innerText(),/First 10: lands \+ role card[\s\S]*\d+%/);
    assert.equal(await method.evaluate(e=>e.open),false);
    assert.match(await p.locator("#deckFitSummary .starting-draws .metric-scope").innerText(),/Average of 3 role chances: 3\+ lands and at least one qualifying card \(mana value 1–3\), before mulligans\. Draws only, not odds of casting or using effects\./);
    const checklistPoints = (await method.locator(".score-part strong").allTextContents()).map(t=>t.split("/").map(Number));
    assert.equal(checklistPoints.reduce((total,[points])=>total+points,0),Number(await checklist.getAttribute("data-value")));
    assert.equal(checklistPoints.reduce((total,[,max])=>total+max,0),100);
    const drawOdds = await p.locator(".power-cards summary b").allTextContents();
    assert.equal(drawOdds.length,3);
    const mean = drawOdds.reduce((sum,t)=>sum+parseFloat(t),0)/3;
    assert.ok(Math.abs(mean-Number(await openingAverage.getAttribute("data-value")))<0.55);
    await tap(".power-cards summary");
    assert.ok(await p.locator(".power-cards[open] p").isVisible());
    await tap(".power-cards summary");
    await tap("#qualityGuide > summary");
    assert.match(await method.innerText(),/colored or colorless mana symbol.*distinct recognized direct land source/);
    assert.match(await method.innerText(),/drawn lands may not produce the required mana.*Timing, targets, additional costs and other conditions/);
    assert.match(await method.ariaSnapshot(),/\d+ of \d+ points/);
    await tap("#qualityGuide > summary");
    const firstGap = p.locator(".score-step button").first();
    await tap(firstGap);
    assert.ok(await p.evaluate(()=>document.activeElement.matches("#roleRows li,#dkh-opening")));
    assert.equal(await p.locator("#roleRows li").count(),6);
    assert.ok(await p.locator("#roleRows .role-find").count()>=4,"Find stays on short and met roles");
    const mana=await p.innerText("#manaVisuals");
    assert.match(mana,/32 lands/);assert.match(mana,/Average mana value 2\.\d\d/);
    assert.match(mana,/nonland cards? tap for mana/);
    assert.doesNotMatch(mana,/Ramp role|costs? 4 or more/);
    assert.doesNotMatch(mana,/library cards|X counts as 0|alternate printed|Command zone \(not counted\)|Printed Symbols/i,"accounting stays folded");
    assert.equal(await p.locator("#manaScope").evaluate(e=>e.open),false);
    await tap("#manaScope > summary");
    const scope=await p.innerText("#manaScope");
    assert.match(scope,/99 library cards[\s\S]*X counts as 0[\s\S]*Direct sources/);
    assert.match(scope,/Ramp role counts \d+ cards?/);
    assert.match(scope,/\d+ nonland cards? in the curve costs? 4 or more/);
    await tap("#manaScope > summary");
    assert.equal(await p.locator("#manaRamp .strip-card").first().evaluate(e=>e.getBoundingClientRect().height>=44),true);
    assert.equal(await p.innerText("#expectedOpeningLands b"),"2.3");
    assert.equal(await p.innerText("#openingTwoToFour b"),"69.3%");
    const opening=await p.innerText(".dk-opening");
    assert.match(opening,/Average lands in your opening seven/);assert.match(opening,/Chance of 2–4 lands in your opening seven/);
    assert.doesNotMatch(opening,/No mulligan|No edits|3 or more lands/i,"no default first-10 or mulligan noise");
    assert.equal(await p.locator("#drawSources").evaluate(e=>e.open),false);

    // ---- Sample hand: seven from the library, lands first, a plain land count; redraw stays local.
    for(let k=0;k<3;k++){
      await tap("#sampleSevenBtn");
      const entries=await p.locator("#manaSampleHand .mana-hand-entry").evaluateAll(es=>es.map(e=>({name:e.dataset.name,land:e.dataset.land==="true"})));
      assert.equal(entries.length,7);
      const n=entries.filter(e=>e.land).length;
      assert.ok(entries.slice(0,n).every(e=>e.land)&&entries.slice(n).every(e=>!e.land),"lands first");
      assert.equal((await p.innerText("#manaSampleHand .sample-count")).trim(),n+(n===1?" land":" lands"));
      const front=n=>n.split(/ \/\/? /)[0]; // exports may write a split card as "A / B"
      const line=n=>lines.find(l=>front(l.name)===front(n));
      assert.ok(entries.every(e=>line(e.name)&&e.name!=="Zurgo Stormrender"),"drawn from the library only: "+entries.map(e=>e.name).join("|"));
      const counts=new Map();entries.forEach(e=>counts.set(e.name,(counts.get(e.name)||0)+1));
      for(const [nm,c] of counts)assert.ok(c<=line(nm).qty,"more copies than the deck has: "+nm);
    }
    assert.equal(await p.innerText("#sampleSevenBtn"),"Draw Again");
    if(process.env.VIEWS)await p.locator(".dk-opening").screenshot({path:process.env.VIEWS+"/opening-"+width+".png"});

    // ---- Game Plan: an estimate reads as an estimate; the sheet keeps neutral choices distinct.
    assert.match(await p.getAttribute("#planRow","class"),/is-possible/);
    assert.match(await p.innerText("#planRow"),/Possible plan[\s\S]*Estimated from card matches, not chosen by you/i);
    const planText=await p.innerText("#planText");
    assert.doesNotMatch(planText,/\n/,"plan text stays one line for readers");
    assert.match(planText,/^Themes \S.* ·\s*Ways to win \S/i,planText);
    assert.ok(await p.locator('#gamePlan li[data-key="wins"] .card-strip').count()<=1);
    assert.equal(await p.locator('#gamePlan li[data-key="engine"]').isVisible(),false,"engine counts stay in the detail");
    const evidence = p.locator("#engineExamples details").filter({hasText:"Zurgo Stormrender"});
    await tap(evidence.locator("summary"));
    assert.match(await evidence.locator(".engine-proof").innerText(),/draw a card if it was attacking\. Otherwise, each opponent loses 1 life/);
    await tap(evidence.getByRole("button",{name:"View card: Zurgo Stormrender"}));
    await p.waitForSelector("#cardView[open]");
    assert.equal(await p.innerText("#cardViewName"),"Zurgo Stormrender");
    await tap("#cardViewClose");
    await tap(evidence.locator("summary"));
    // Possible support: one collapsed disclosure, no count, suggestions or extra CTA before it is opened.
    const support=p.locator("#closeLine .closewhy");
    assert.equal(await support.count(),1);
    assert.equal(await support.evaluate(e=>e.open),false,"support starts collapsed");
    const gameShown=await p.innerText("#gamePlan");
    assert.doesNotMatch(gameShown,/Win support|recognized library cards?|Try:|Find Win-Support|Find combo pieces|Browse possible support/i,gameShown);
    assert.equal(await p.locator("#gamePlan [data-go]:visible").count(),0,"no visible pile shortcut in Game Plan rows");
    await tap("#closeLine .closewhy > summary");
    assert.match(await support.innerText(),/Not a confirmed way to win/);
    const browse=support.locator('[data-go="closers"]');
    if(await browse.count())assert.equal(await browse.innerText(),"Browse possible support cards");
    await tap("#closeLine .closewhy > summary");
    await tap("#planChangeBtn");await p.waitForSelector("#planSheet[open] #planAsk");
    const states=await p.locator("#planAsk .goal-choices button:visible").evaluateAll(bs=>bs.map(b=>({s:b.dataset.state,bg:getComputedStyle(b).backgroundImage+getComputedStyle(b).backgroundColor,h:b.getBoundingClientRect().height})));
    assert.ok(states.every(x=>x.h>=44));
    const sel=states.filter(x=>x.s==="selected"),neu=states.filter(x=>x.s==="neutral");
    assert.ok(neu.length>0);
    if(sel.length)assert.ok(sel.every(x=>neu.every(n=>n.bg!==x.bg)),"selected looks different from neutral");
    await tap("#planSkipBtn");await p.waitForSelector("#planSheet",{state:"hidden"});

    // ---- Combos: an intentional, folded browse.
    if(await p.locator("#comboBrowse").count()){
      assert.equal(await p.locator("#comboBrowse").evaluate(e=>e.open),false);
      await tap("#comboBrowse > summary");
      assert.ok(await p.locator('#comboBrowse a[href*="commanderspellbook.com/combo/"]').count()>0,"Open Spellbook links remain");
      await tap("#comboBrowse > summary");
    }
    await noOverflow();
    if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+"/analysis-"+width+".png",fullPage:true});

    // ---- Add one, see it in List, undo: exact export.
    await tap(mobile?"#tabAdd":"#modeAdd");await p.waitForSelector("#stage .card");
    await tap("#actions [data-choice=add]");
    await p.waitForFunction(()=>Number(document.querySelector("#deckTotal")?.textContent)===101);
    const plus=await copy();assert.notEqual(plus,before);
    await tap("#cardsListBtn");
    const added=plus.split("\n").find(l=>!before.split("\n").includes(l)).replace(/^1 /,"").replace(/ \(.*$/,"");
    assert.match(await p.innerText("#allCardsList"),new RegExp(added.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")));
    await tap("#cardsGalleryBtn");
    await tap(mobile?"#tabAdd":"#modeAdd");await tap("#undoBtn");
    await p.waitForFunction(()=>Number(document.querySelector("#deckTotal")?.textContent)===100);
    assert.equal(await copy(),before,"Undo restores the exact export");
    assert.deepEqual(errors,[]);
    console.log("PASS",apple?"webkit":"chromium",width,height,"deck grid/list/search, analysis facts, sample, plan, combos, add/undo export");
  }catch(e){
    if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+"/fail-"+width+".png"}).catch(()=>{});
    console.error(width,errors);throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{for(const [w,h] of [[390,844],[440,956],[1363,900]])await journey(browser,w,h);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
