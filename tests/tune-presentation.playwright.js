// node tests/tune-presentation.playwright.js URL [webkit|chromium]
// The app selects every cut. Only external services use recorded fixture feeds.
"use strict";
const {webkit,chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const CS=require("../core.js");
const original=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8").trim();
const secondList=original.replace(/^1 Dawn Charm [^\n]*\n/m,"").replace(/^2 Plains /m,"3 Plains ");
const commander="Zurgo Stormrender",keepKey="cs:keep:zurgo-stormrender";
const newerKeep=JSON.stringify({v:2,kept:{},updated:0});
const deck=require("./fixtures/scryfall_deck.json").data;
const picks=require("./fixtures/scryfall_recs.json").data.filter(c=>!deck.some(d=>d.name===c.name)&&
  !c.type_line.includes("Land")&&!c.name.includes("//")&&c.color_identity.every(k=>"WBR".includes(k))).slice(0,32);
const cards=deck.concat(picks);
const cardviews=picks.map((c,i)=>({id:c.id,name:c.name,num_decks:i<8?30:i===9?12:6,
  potential_decks:100,synergy:i<8?.1:i===9?.05:.01}));
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";

async function run(browser,width,height,scheme,visitOnly=false){
  const mobile=width<900,errors=[];
  const ctx=await browser.newContext({viewport:{width,height},colorScheme:scheme,
    isMobile:mobile,hasTouch:mobile,reducedMotion:"reduce",serviceWorkers:"block"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>window.copied=text}}));
  if(visitOnly)await ctx.addInitScript(({key,value})=>localStorage.setItem(key,value),{key:keepKey,value:newerKeep});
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
  async function load(list){
    await p.fill("#exportText",list);await click("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");
  }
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
    if(mobile)assert.equal(await p.locator("#deckStrip").isVisible(),false,"full Tune strip is hidden on mobile");
    const bad=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll(
      "#tuneView,.tune-pair h3,.tune-actions,.tune-actions button,#roundRecap,#status,.tune-name,.tune-role-tags,.tune-needs")].filter(el=>{
        const rect=el.getBoundingClientRect();
        return rect.width&&(rect.left < -1||rect.right>innerWidth+1||el.scrollWidth>el.clientWidth+1||
          (el.matches(".tune-actions button")&&(rect.height<44||rect.width<44)));
      }).map(el=>[el.id||el.className,el.scrollWidth,el.clientWidth,el.clientHeight]));
    assert.deepEqual(bad,[],"Tune control size or overflow");
  }
  const labelsOf=()=>p.locator(".tune-actions button").evaluateAll(xs=>xs.map(el=>[el.innerText,el.getAttribute("aria-label")]));
  function named(labels,expected){
    assert.equal(labels.length,expected.length);
    expected.forEach(([title,names],i)=>{
      const [shown,label]=labels[i];
      assert.ok(shown.includes(title)&&label.toLowerCase().startsWith(title.toLowerCase()),title+" visible and accessible");
      for(const name of names)assert.ok(label.includes(name),label+" missing "+name);
    });
  }
  // Stage 1: only the incoming card, large. No Out card, no deck decision.
  async function discover(){
    await p.waitForSelector(".tune-compare-open");await fit();
    const cards=await p.locator(".tune-pair .glow-card").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
    assert.equal(cards.length,1,"discovery shows only the In card");
    const inc=cards[0];assert.ok(inc);
    assert.deepEqual(await p.locator(".tune-pair h3").allInnerTexts(),["Suggested Card"]);
    assert.equal(await p.locator(".tune-pair .tune-out,.tune-swap,.tune-keep,.tune-back,.tune-alt-out,.tune-delta,.tune-context").count(),0);
    named(await labelsOf(),[["Skip Suggestion",[inc]],["Compare",[inc]]]);
    const width=await p.locator(".tune-pair.tune-discover .glow-card").evaluate(x=>x.getBoundingClientRect().width);
    assert.ok(width>=Math.min(300,innerWidthOf(p)*.65),"discovery card is large: "+width);
    return inc;
  }
  const innerWidthOf=p=>p.viewportSize().width;
  // Stage 2: both full cards, a short comparison and two primary choices.
  async function compared(expectInc){
    await p.waitForSelector(".tune-pair.tune-compare .tune-swap,.tune-compare-actions .tune-swap");await fit();
    const [inc,out]=await p.locator(".tune-pair .glow-card").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
    assert.ok(out&&inc&&out!==inc);
    if(expectInc)assert.equal(inc,expectInc,"Compare keeps the discovered In card");
    named(await labelsOf(),[["Back to Suggestion",[inc]],["Make Swap",[out,inc]]]);
    assert.deepEqual(await p.locator(".comparison-names small").allInnerTexts(),["Add","Remove"]);
    assert.deepEqual(await p.locator(".comparison-names .tune-name").allInnerTexts(),[inc,out]);
    assert.equal(await p.locator(".tune-alt-out").isVisible(),true);
    assert.equal(await p.locator(".comparison-more .tune-role-tags:visible").count(),0);
    assert.equal(await p.locator(".comparison-functions section").count(),2);
    assert.equal(await p.locator(".tune-delta").isVisible(),true);
    assert.ok(await p.locator(".tune-delta > span").count()<=2);
    const caveat=p.locator(".comparison-caveat");
    assert.equal(await caveat.isVisible(),true);
    assert.equal(await caveat.innerText(),"This swap isn’t a proven upgrade.");
    assert.equal(await p.locator('.comparison-functions [id="undefined"]').count(),0);
    assert.equal(await p.locator("#swapImpact,.trade-lines,.tune-loss").count(),0);
    const [a,b]=await p.locator(".tune-pair.tune-compare .glow-card").evaluateAll(xs=>xs.map(x=>x.getBoundingClientRect().width));
    assert.ok(Math.abs(a-b)<=2,"Compare cards are the same size");
    return {out,inc};
  }
  async function openCompare(inc){await click(".tune-compare-open:not([aria-disabled])");return compared(inc);}
  async function act(sel,action,...names){
    await p.waitForSelector(sel+":not([aria-disabled])");
    await click(sel);
    await full();
    const msg=await p.innerText("#status");
    assert.ok(msg.startsWith(action),msg+" missing "+action);
    for(const name of names)assert.ok(msg.includes(name),msg+" missing "+name);
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await load(original);
    const shot=async name=>{if(process.env.SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,(apple?"webkit":"chromium")+"-"+width+"-"+name+".png")});};
    const normalize=x=>x.replace(/\r\n/g,"\n").trim();
    await mode("Tune");const initial=await discover();
    await shot("discover");
    // Skip Suggestion is available in discovery and records the usual skip.
    await act(".tune-pass","Skipped ",initial);
    assert.deepEqual(await kept(),[]);
    const second=await discover();
    assert.notEqual(second,initial);
    // Keys in discovery never commit or protect an unseen Out card.
    await p.waitForSelector(".tune-compare-open:not([aria-disabled])");
    await p.focus("#tuneView");await p.keyboard.press("ArrowLeft");
    assert.equal(await discover(),second);assert.deepEqual(await kept(),[]);
    await p.keyboard.press("ArrowRight");
    // Exercise the real rapid second key before layout, labels and visibility
    // round trips can consume the entire 500 ms guard on a busy runner.
    await p.keyboard.press("ArrowRight");
    const viaKey=await compared(second);
    await full();assert.equal(await p.locator(".tune-compare-actions .tune-swap").count(),1);
    // Back to Suggestion returns to the same incoming card and records nothing.
    await click(".tune-back:not([aria-disabled])");
    assert.equal(await discover(),second);assert.deepEqual(await kept(),[]);
    const protect=await openCompare(second);
    assert.deepEqual(protect,viaKey);
    await shot("compare");
    assert.equal(await p.locator(".tune-pass").isVisible(),true);
    assert.equal(await p.locator(".comparison-functions section").first().locator(".tune-pass").count(),1);
    assert.equal(await p.locator(".comparison-functions section").last().locator(".tune-keep,.tune-alt-out").count(),2);
    await act(".tune-keep","Protected ",protect.out);
    const scope=visitOnly?"for this visit":"for all Zurgo decks";
    assert.equal(await p.innerText("#status"),
      `Protected ${protect.out} from cut suggestions ${scope}. Tune can still suggest adding ${protect.inc}.`);
    const savedKeep=await p.evaluate(key=>localStorage.getItem(key),keepKey);
    assert.deepEqual(await kept(),visitOnly?[]:[protect.out]);
    if(visitOnly)assert.equal(savedKeep,newerKeep,"the newer commander preference is preserved byte for byte");
    else assert.equal(JSON.parse(savedKeep).kept[CS.nameKey(protect.out)].name,protect.out);
    // A different Out card is a new pair: back to discovery before any swap.
    const next=await discover();
    assert.equal(next,protect.inc,"protection leaves the same addition eligible when another cut is available");
    const swap=await openCompare(next);
    assert.notEqual(swap.out,protect.out);
    assert.equal(normalize(await exported()),normalize(original),"skipping, protecting and comparing must not change list");
    if(visitOnly){
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify({engine:apple?"webkit":"chromium",width,height,scope,protect,next,swap}));
      return;
    }
    // Leaving Tune ends Compare; the same offer returns at discovery.
    await mode("Tune");assert.equal(await discover(),next);
    assert.deepEqual(await openCompare(next),swap);
    await act(".tune-swap","Added ",swap.out,swap.inc);
    const applied=await exported();
    assert.ok(!applied.includes(swap.out)&&applied.includes(swap.inc));
    await mode("Tune");
    await click("#tuneView .undo-pair");await full();
    assert.equal(normalize(await exported()),normalize(original),"undo restores exact list");

    // A fresh import of a different deck with Zurgo still excludes the protected card.
    const recentKey=list=>"cs:"+CS.recentKey(CS.deckId(commander,CS.parseExport(list).cards));
    const otherDeck=recentKey(secondList);
    assert.notEqual(otherDeck,recentKey(original));
    await p.reload({waitUntil:"domcontentloaded"});
    await click("#deckBtn");await click("#newDeckSheetBtn");
    await load(secondList);
    assert.equal(await p.evaluate(key=>JSON.parse(localStorage.getItem(key))?.commander,otherDeck),commander);
    assert.equal(normalize(await exported()),normalize(secondList));
    await mode("Tune");await openCompare(await discover());
    await click(".tune-alt-out");
    await p.locator("#whatOutCutSearch").fill(protect.out);
    const protectedChoice=p.locator("#whatOutChoices button").filter({has:p.getByText(protect.out,{exact:true})});
    assert.equal(await protectedChoice.isDisabled(),true);
    assert.equal(await protectedChoice.locator("small").innerText(),"Protected from cuts. You can’t choose this card for the swap.");
    assert.equal(await p.evaluate(key=>localStorage.getItem(key),keepKey),savedKeep);
    await full();
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({engine:apple?"webkit":"chromium",width,height,scope,initial,second,protect,next,swap,otherDeck,exactExport:"pass",errors}));
  }finally{await ctx.close()}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [width,height] of [[440,956],[390,844]])await run(browser,width,height,"dark");
    await run(browser,1363,936,"dark",true);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
