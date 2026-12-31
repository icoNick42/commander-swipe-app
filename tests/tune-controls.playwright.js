// node tests/tune-controls.playwright.js URL [webkit|chromium]
// The app selects every cut. Only external services use recorded fixture feeds.
"use strict";
const {webkit,chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const original=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8").trim();
const deck=require("./fixtures/scryfall_deck.json").data;
const picks=require("./fixtures/scryfall_recs.json").data.filter(c=>!deck.some(d=>d.name===c.name)&&
  !c.type_line.includes("Land")&&!c.name.includes("//")&&c.color_identity.every(k=>"WBR".includes(k))).slice(0,32);
const cards=deck.concat(picks);
const cardviews=picks.map((c,i)=>({id:c.id,name:c.name,num_decks:i<8?30:i===9?12:6,
  potential_decks:100,synergy:i<8?.1:i===9?.05:.01}));
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";

async function run(browser,width,height,scheme){
  const mobile=width<900,errors=[];
  const ctx=await browser.newContext({viewport:{width,height},colorScheme:scheme,
    isMobile:mobile,hasTouch:mobile,reducedMotion:"reduce",serviceWorkers:"block"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>window.copied=text}}));
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0]||
        (x.set===c.set&&x.collector_number===c.collector_number))).filter(Boolean):picks;
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io")return r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',contentType:"image/svg+xml"});
    errors.push(u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?25000:11000);
  const click=s=>mobile?p.tap(s):p.click(s);
  const mode=k=>click((mobile?"#tab":"#mode")+k);
  const full=async()=>assert.equal(+(await p.textContent("#deckTotal")),100);
  async function exported(){
    if(mobile)await mode("Deck");
    await click("#sideTabDeck");await p.evaluate(()=>window.copied=null);
    await click("#copyDeckBtn");await p.waitForFunction(()=>!!window.copied);
    return p.evaluate(()=>window.copied.trim());
  }
  const kept=()=>p.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.startsWith("cs:keep:"))
    .flatMap(([,value])=>Object.values(JSON.parse(value).kept).map(c=>c.name)));
  async function fit(){
    await full();
    const bad=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      "#tuneView,.tune-pair h3,.tune-actions,.tune-actions button,#swapImpact,#roundRecap,#status")].filter(el=>{
        const rect=el.getBoundingClientRect();
        return rect.width&&(rect.left < -1||rect.right>innerWidth+1||el.scrollWidth>el.clientWidth+1||
          (el.matches(".tune-actions button")&&(rect.height<44||rect.width<44)));
      }).map(el=>[el.id||el.className,el.scrollWidth,el.clientWidth,el.clientHeight]));
    assert.deepEqual(bad,[],"Tune control size or overflow");
  }
  async function pair(){
    await p.waitForSelector(".tune-swap");await fit();
    const [inc,out]=await p.locator(".tune-pair .glow-card").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
    assert.ok(out&&inc&&out!==inc);
    const labels=await p.locator(".tune-actions button").evaluateAll(xs=>xs.map(el=>[el.innerText,el.getAttribute("aria-label")]));
    assert.equal(labels.length,3);
    for(const [i,title,names] of [[0,"Keep Card",[out]],[1,"Skip",[inc]],[2,"Swap",[out,inc]]]){
      const [shown,label]=labels[i];
      assert.ok(shown.includes(title)&&label.toLowerCase().startsWith(title.toLowerCase()),title+" visible and accessible");
      for(const name of names)assert.ok(label.includes(name),label+" missing "+name);
    }
    assert.match(labels[0][0],/Avoid Cuts/);
    assert.match(labels[1][0],/For Now/);
    assert.match(labels[2][0],/Replace Now/);
    assert.deepEqual(await p.locator(".tune-pair h3").allInnerTexts(),["In","Out"]);
    assert.equal(await p.isVisible(".trade-card"),false);
    const costs=await p.locator(".trade-card .tune-cost").allTextContents();
    assert.equal(costs.length,2);
    for(const text of costs)assert.match(text,/^Printed Mana Cost: [^{}]+$/);
    assert.equal(await p.innerText("#swapImpact > summary"),"Compare Changes");
    return {out,inc};
  }
  async function act(sel,key,...names){
    await p.waitForSelector(sel+":not([aria-disabled])");
    if(mobile)await click(sel);
    else {await p.focus("#tuneView");await p.keyboard.press(key);}
    await full();
    const msg=await p.innerText("#status");
    assert.match(msg,/last action/i);
    assert.equal(await p.getAttribute("#status","aria-live"),"polite");
    for(const name of names)assert.ok(msg.includes(name),msg+" missing "+name);
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.fill("#exportText",original);await click("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");
    await mode("Tune");const skipped=await pair();
    await click("#swapImpact > summary");await fit();
    assert.match(await p.innerText("#swapImpact"),/checklist|target/i);
    assert.match(await p.innerText("#swapImpact"),/first ten|draws|first 10/i);
    await click("#swapImpact > summary");
    await act(".tune-pass","ArrowUp",skipped.inc);
    assert.deepEqual(await kept(),[]);
    const protectedPair=await pair();
    assert.notEqual(protectedPair.inc,skipped.inc);
    assert.equal(protectedPair.inc,"Kor, Cause of Vengeance");
    const gain=await p.locator(".trade-lines dd").last().innerText();
    assert.match(gain,/attack/i);assert.match(gain,/sacrifice another creature/i);assert.match(gain,/draw/i);
    await act(".tune-keep","ArrowLeft",protectedPair.out);
    assert.deepEqual(await kept(),[protectedPair.out]);
    const swap=await pair();
    assert.notEqual(swap.out,protectedPair.out);
    assert.notEqual(swap.inc,skipped.inc);
    assert.equal(swap.inc,protectedPair.inc,"protecting the outgoing card does not skip the incoming card when an alternate outgoing is available");
    assert.equal(await exported(),original,"skipping and keeping must not change the list");
    await mode("Tune");assert.deepEqual(await pair(),swap);
    await act(".tune-swap","ArrowRight",swap.out,swap.inc);
    const next=await pair();
    assert.ok(![skipped.inc,protectedPair.inc,swap.inc].includes(next.inc));
    assert.notEqual(next.out,protectedPair.out);
    assert.equal(await p.innerText("#tuneView .undo-pair"),"Undo swap. Restore "+swap.out+" and remove "+swap.inc);
    await click("#tuneView .round-finish");await fit();
    const recap=await p.textContent("#roundRecap");
    assert.match(recap,/3 reviewed/);assert.match(recap,/1 active swap/);
    for(const name of [skipped.inc,protectedPair.out,swap.out,swap.inc])assert.ok(recap.includes(name),name);
    await click("#roundRecap .round-resume");assert.deepEqual(await pair(),next);
    const applied=await exported();
    assert.ok(!applied.includes(swap.out)&&applied.includes(swap.inc));
    await p.reload({waitUntil:"networkidle"});await p.waitForSelector("#stage .card");
    await full();assert.deepEqual(await kept(),[protectedPair.out]);
    assert.equal(await exported(),applied);
    await click("#sideTabPicks");await click('[data-list="skip"]');
    assert.match(await p.innerText("#skipSec"),/Add Cards.*Tune skips.*Recap/s);
    await mode("Tune");const resumed=await pair();
    assert.doesNotMatch(await p.innerText("#tuneView"),/\b0 reviewed/);
    assert.notEqual(resumed.out,protectedPair.out);
    assert.equal(resumed.inc,skipped.inc,"a skipped card can return on a new visit");
    await act("#tuneView .undo-pair","z",swap.out,swap.inc);
    assert.equal(await p.locator("#tuneView .undo-pair").count(),0);
    assert.equal(await exported(),original);
    assert.deepEqual(await kept(),[protectedPair.out]);
    await mode("Tune");assert.deepEqual(await pair(),skipped,"skipping the add did not protect its proposed cut");
    // The same incoming card is available on this visit. Its previous
    // outgoing partner is protected, reproducing the player's iPhone pair.
    await act(".tune-pass","ArrowUp",skipped.inc);
    const later=await pair();
    assert.deepEqual(later,{out:"Mentor of the Meek",inc:protectedPair.inc});
    assert.notEqual(later.out,protectedPair.out);
    assert.equal(await p.locator(".trade-lines dd").last().innerText(),gain);
    const rules=p.locator("#swapImpact > summary");
    await rules.focus();await p.keyboard.press("Enter");
    await p.waitForSelector("#swapImpact[open] .swap-more-info .trade-card");
    const [mentor,kor]=await p.locator(".tune-cost").allInnerTexts();
    const ruleCards=await p.locator(".trade-card").allInnerTexts();
    assert.match(ruleCards[0],/Mentor of the Meek.*Whenever another creature/s);
    assert.match(ruleCards[1],/Kor, Cause of Vengeance.*Whenever you attack/s);
    await p.keyboard.press("Enter");
    assert.equal(await p.isVisible(".trade-card"),false);
    assert.match(mentor,/2 generic.*white/i);assert.match(kor,/1 generic.*red.*white.*black/i);
    assert.match(await p.locator(".trade-lines dd").first().innerText(),/power 2 or less.*pay 1 mana.*draw/i);
    const {powerBefore,powerAfter}=await p.locator("#swapImpact").evaluate(el=>({...el.dataset}));
    assert.ok(+powerAfter < +powerBefore);
    assert.equal(await p.innerText(".tune-loss"),"Early draw estimate falls from "+powerBefore+"% to "+powerAfter+"%.");
    await click("#tuneView .round-finish");
    const review=p.getByRole("button",{name:/^Review Deck$/i});
    if(mobile){
      await review.tap();
      assert.equal(await p.getAttribute("#tabDeck","aria-current"),"page");
    }else{
      await review.click();
      assert.equal(await p.evaluate(()=>document.activeElement.id),"sideTabDeck");
      assert.equal(await p.getAttribute("#modeTune","aria-checked"),"true");
      assert.ok(await p.isVisible("#roundRecap"));
    }
    assert.equal(await p.getAttribute("#sideTabDeck","aria-pressed"),"true");
    await click("#cardsListBtn");await p.waitForSelector("#deckEditor li");
    assert.ok((await p.innerText("#deckEditor")).includes(later.out));
    await full();
    assert.deepEqual(errors,[]);
    console.log(width,scheme,mobile?"touch":"keyboard","Skip, Keep Card, Swap, preview, recap, re-entry, exact undo and Review Deck passed");
  }catch(e){
    console.error(width,errors,(await p.innerText("#tuneView")).slice(0,720));throw e;
  }finally{await ctx.close();}
}

(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const args of apple?[[320,568,"light"],[390,844,"dark"]]:[[1363,936,"dark"],[1363,936,"light"]]){
      await run(browser,...args);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
