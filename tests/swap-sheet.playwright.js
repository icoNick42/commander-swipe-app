// node tests/swap-sheet.playwright.js URL webkit|chromium
// Only the upstream feeds are controlled. Exercise the actual sample and deck UI.
"use strict";
const {chromium,webkit}=require("playwright");
const assert=require("node:assert/strict");
const {cards:pool,power}=require("./fixtures/tune-oracle.json");
const stock=require("./fixtures/manafold_precons_c80.json").decks.find(d=>d.name==="Deadly Disguise").cards;
const original=stock.map(x=>x.qty+" "+x.card.name).join("\n");
const yarus=pool["Yarus, Roar of the Old Gods"], other=pool["Radagast of Rhosgobel"];
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";
async function check(browser,w,h,two){
  const mobile=w<900;
  const ctx=await browser.newContext({viewport:{width:w,height:h},hasTouch:mobile,isMobile:mobile,
    colorScheme:w===320?"light":"dark",reducedMotion:"reduce",serviceWorkers:"block"});
  const cards=stock.map(x=>x.card).concat(yarus,other).map(c=>({...c,power:power[c.name]??c.power,
    legalities:c.legalities||{commander:"legal"},prices:{usd:"1.25"},image_uris:{normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg"}}));
  const picks=[yarus,other].map(o=>cards.find(c=>c.id===o.id));
  const cardviews=picks.map((c,i)=>({id:c.id,name:c.name,num_decks:50-i*47,potential_decks:100,synergy:.1}));
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
  const errors=[];
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0])).filter(Boolean):picks;
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io")return r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',contentType:"image/svg+xml"});
    errors.push(u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?22000:8000);
  const click=s=>mobile?p.tap(s):p.click(s);
  const mode=name=>click((mobile?"#tab":"#mode")+name);
  const total=async n=>assert.equal(+(await p.textContent("#deckTotal")),n);
  const add="#actions [data-choice=add]",why="#swapLine .swapwhy",sheet="#swapSheet";
  const cuts="#swapSheet .cut";

  async function whole(){
    if(mobile)await mode("Deck");
    await click("#sideTabDeck");
    await p.evaluate(()=>window.copied=null);
    await click("#copyDeckBtn");await p.waitForFunction(()=>!!window.copied);
    const result=await p.evaluate(()=>window.copied.trim());
    if(mobile)await mode("Add");
    return result;
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await click("#sampleBtn");
    await p.waitForSelector("#roundGoal");
    await mode("Add");await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");
    await total(100);
    assert.equal(await whole(),original);
    await click(add);await p.waitForSelector(why);await total(101);
    assert.match(await p.innerText("#swapLine"),/Added Yarus/);
    const bolt="Boltbender", yedora="Yedora, Grave Gardener",neheb="Neheb, the Eternal";
    const changed=(out,inc)=>original.split("\n").filter(line=>!out.includes(line.slice(2)))
      .concat(inc.map(card=>"1 "+card.name)).join("\n");
    async function resolve(name,alternate,count){
      await click(why);await p.waitForSelector(sheet+"[open]");
      const button=n=>cuts+'[aria-label="Cut '+n+'"]';
      // Hold the original elements. A late input must not mutate this deck,
      // even if a different unpaired pick still legitimately needs one cut.
      const first=await p.locator(button(name)).elementHandle();
      const second=await p.locator(button(alternate)).elementHandle();
      const line=await p.locator("#swapLine .cutname").elementHandle();
      await click(button(name));await total(count);
      assert.equal(await p.isVisible(sheet),false,"resolved swap sheet stayed open");
      for(const handle of [first,second,line]){
        await handle.evaluate(el=>el.click());
        await total(count);
        await handle.dispose();
      }
      if(count===100)assert.equal(await p.isVisible(why),false);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    }
    if(two){
      await click(add);await total(102);
      assert.match(await p.innerText("#swapLine"),/Added Radagast/);
      await resolve(neheb,"Sakura-Tribe Elder",101);
      assert.match(await p.innerText("#swapLine"),/Added Yarus/);
    }
    await resolve(bolt,yedora,100);
    const checkCopy = async sel => {
      const box=await p.locator(sel).boundingBox();
      assert.ok(box && box.width>=44 && box.height>=44,sel+" touch target");
    };
    if(mobile)await checkCopy("#doneCopyBtn");
    assert.equal(await whole(),two?changed([bolt,neheb],[yarus,other]):changed([bolt],[yarus]));
    const undo=async()=>{
      assert.equal(await p.getAttribute("#undoBtn","aria-label"),"Undo swap");
      await click("#undoBtn");await total(100);
    };
    if(two){
      await undo();
      assert.equal(await whole(),changed([bolt],[yarus]));
    }
    if (!two) {
      // Changes should offer a real undo before offering to remove only one side.
      if (mobile) await mode("Deck");
      await click("#sideTabPicks");
      await checkCopy("#copyBtn");
      const row="#addedList .swap-review";
      assert.match(await p.innerText(row),/Boltbender/);
      assert.match(await p.innerText(row+" .undo-row"),/Undo swap/);
      assert.equal(await p.isVisible(row+" .remove-only"),false);
      await click(row+" summary");
      assert.match(await p.innerText(row+" .remove-only"),/Yarus.*99 cards/);
      const snapshot=()=>p.locator("#stScore,#stPower,#drawOdds").allTextContents();
      const scores=await snapshot();
      assert.equal(scores.length,3);
      await click(row+" .remove-only");
      await total(99);
      assert.equal(await p.isVisible("#undoChange"),false);
      assert.equal(await p.locator(row).count(),0);
      assert.match(await p.textContent("#status"),/Yarus.*99 cards/);
      assert.doesNotMatch(await p.textContent("#deckPopSr"),/at 100/);
      await click('[data-side="analysis"]');
      assert.match(await p.innerText(".dk-glance"),/Add 1 card/);
      assert.equal(await p.locator("#drawOdds").count(),0);
      const currentDraw=()=>p.textContent('#roleRows [data-role="draw"] .rv b');
      assert.equal(await currentDraw(), await p.textContent("#stripMeters li:nth-child(3) .num").then(x=>x.split("/")[0]));
      await click("#sideTabDeck");
      await p.fill("#deckSearch","Yarus");
      await click("#deckEditor .restore");
      await total(100);
      assert.match(await p.textContent("#status"),/Restored Yarus.*100 cards/);
      assert.doesNotMatch(await p.textContent("#deckPopSr"),/1 to 100/);
      assert.deepEqual(await snapshot(),scores);
      await p.fill("#deckSearch","");
      await click("#sideTabPicks");
      await click(row+" .undo-row");
      await total(100);
      if (mobile) await mode("Add");
    } else await undo();
    assert.equal(await whole(),original);
    if(!two){
      // An intentional edit in Your Deck still allows fewer than 100 cards.
      if(mobile)await mode("Deck");
      await click("#sideTabDeck");
      await p.evaluate(()=>navigator.clipboard.writeText=async()=>{throw new Error("denied");});
      await click("#copyDeckBtn");await p.waitForSelector("#copyDeckBox");
      assert.match(await p.innerText("#copyDeckMsg"),/Touch and hold.*Select All.*Copy/);
      assert.equal((await p.inputValue("#copyDeckBox")).trim(),original);
      assert.equal(await p.locator("#copyDeckBox").evaluate(el=>el.selectionEnd-el.selectionStart===el.value.length),true);
      await p.evaluate(()=>navigator.clipboard.writeText=async text=>window.copied=text);
      await p.fill("#deckSearch","Yedora");await click("#deckEditor .cut");await total(99);
      assert.equal(await p.isVisible("#copyDeckBox"),false);
      assert.match(await p.innerText("#copyDeckMsg"),/Deck changed/);
      await click("#deckEditor .restore");await total(100);
      if(mobile)await mode("Add");
      assert.equal(await whole(),original);
    }
    console.log(w,two?"two independent pending additions":"one addition, manual cut and restore","late actions blocked, exact undo");
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error(w,errors,(await p.innerText("body")).slice(-580));throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [w,h] of apple?[[320,568],[390,844]]:[[1363,936]])for(const two of [false,true])await check(browser,w,h,two);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
