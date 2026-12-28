// node tests/tune-presentation.playwright.js URL [webkit|chromium]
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
      "#tuneView,.tune-pair h3,.tune-actions,.tune-actions button,#roundRecap,#status,.tune-name,.tune-role-tags,.tune-needs")].filter(el=>{
        const rect=el.getBoundingClientRect();
        return rect.width&&(rect.left < -1||rect.right>innerWidth+1||el.scrollWidth>el.clientWidth+1||
          (el.matches(".tune-actions button")&&(rect.height<44||rect.width<44)));
      }).map(el=>[el.id||el.className,el.scrollWidth,el.clientWidth,el.clientHeight]));
    assert.deepEqual(bad,[],"Tune control size or overflow");
  }
  async function pair(){
    await p.waitForSelector(".tune-swap");await fit();
    const [out,inc]=await p.locator(".tune-pair .glow-card").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
    assert.ok(out&&inc&&out!==inc);
    const labels=await p.locator(".tune-actions button").evaluateAll(xs=>xs.map(el=>[el.innerText,el.getAttribute("aria-label")]));
    assert.equal(labels.length,3);
    for(const [i,title,names] of [[0,"Protect Out Card",[out]],[1,"Skip Suggestion",[inc]],[2,"Make Swap",[out,inc]]]){
      const [shown,label]=labels[i];
      assert.ok(shown.includes(title)&&label.toLowerCase().startsWith(title.toLowerCase()),title+" visible and accessible");
      for(const name of names)assert.ok(label.includes(name),label+" missing "+name);
    }
    assert.deepEqual(await p.locator(".tune-pair h3").allInnerTexts(),["Out","In"]);
    assert.equal(await p.locator(".tune-name").count(),2);
    assert.equal(await p.locator(".tune-mana .mana-glyphs").count(),2);
    assert.equal(await p.locator(".tune-role-tags").count(),2);
    assert.equal(await p.locator("#swapImpact,.trade-lines,.tune-loss").count(),0);
    assert.match(await p.locator(".tune-context").innerText(),/Net upgrade not verified/);
    return {out,inc};
  }
  async function act(sel,...names){
    await p.waitForSelector(sel+":not([aria-disabled])");
    await click(sel);
    await full();
    const msg=await p.innerText("#status");
    assert.match(msg,/last action/i);
    for(const name of names)assert.ok(msg.includes(name),msg+" missing "+name);
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.fill("#exportText",original);await click("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");
    await mode("Tune");const initial=await pair();
    if(process.env.SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,(apple?"webkit":"chromium")+"-"+width+"-fixture.png")});
    await act(".tune-pass",initial.inc);
    assert.deepEqual(await kept(),[]);
    const protect=await pair();
    assert.notEqual(protect.inc,initial.inc);
    await act(".tune-keep",protect.out);
    assert.deepEqual(await kept(),[protect.out]);
    const swap=await pair();
    assert.notEqual(swap.out,protect.out);
    const normalize=x=>x.replace(/\r\n/g,"\n").trim();
    assert.equal(normalize(await exported()),normalize(original),"skipping and protecting must not change list");
    await mode("Tune");assert.deepEqual(await pair(),swap);
    await act(".tune-swap",swap.out,swap.inc);
    const applied=await exported();
    assert.ok(!applied.includes(swap.out)&&applied.includes(swap.inc));
    await mode("Tune");
    await click("#tuneView .undo-pair");await full();
    assert.equal(normalize(await exported()),normalize(original),"undo restores exact list");
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({engine:apple?"webkit":"chromium",width,height,initial,protect,swap,exactExport:"pass",errors}));
  }finally{await ctx.close()}
}
(async()=>{const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{for(const [width,height] of [[440,956],[390,844]])await run(browser,width,height,"dark")}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
