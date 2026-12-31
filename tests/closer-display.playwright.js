// node tests/closer-display.playwright.js URL chromium|webkit
// Render the real player flow with a bounded public-card feed. No app state injection.
"use strict";
const assert = require("node:assert/strict");
const {chromium,webkit} = require("playwright");
const answeringContext=require("./answer-commander.js");
const decks = require("./fixtures/manafold_precons_c80.json").decks;
const stock = decks.find(d=>d.name==="Deadly Disguise").cards.map(x=>x.card);
const add = decks.find(d=>d.name==="Klingon Fury").cards.find(x=>x.card.name==="Combat Celebrant").card;
const partnerCards = require("./fixtures/scryfall_2026-11-30_c43.json").cards;
const pair = ["Tymna the Weaver","Thrasios, Triton Hero"];
const {power} = require("./fixtures/tune-oracle.json");
const url=process.argv[2], base=new URL(".",url).href, apple=process.argv[3]==="webkit";
// Independent hypergeometric complement. Only actual library copies here.
function chance(hits,size) {
  let miss=1;
  for(let i=0;i<hits;i++) miss*=(size-15-i)/(size-i);
  return (100*(1-miss)).toFixed(1)+"%";
}
async function check(browser,width,height,partners=false) {
  const mobile=width<900;
  const ctx=await answeringContext(browser,{viewport:{width,height},hasTouch:mobile,isMobile:mobile,
    serviceWorkers:"block",reducedMotion:"reduce",colorScheme:width===320?"light":"dark"});
  const cards=stock.concat(add,pair.map(name=>partnerCards[name])).map(c=>({...c,power:power[c.name]??c.power,
    legalities:c.legalities||{commander:"legal"},image_uris:{normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg"}}));
  const errors=[];
  await ctx.route("**/*",r=>{
    const req=r.request(), u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com") {
      const cardviews=partners?[]:[{id:add.id,name:add.name,num_decks:50,potential_decks:100,synergy:.1}];
      return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
    }
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com") {
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0])).filter(Boolean):[];
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io")return r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',contentType:"image/svg+xml"});
    errors.push(u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(12000);
  const click=s=>mobile?p.tap(s):p.click(s);
  const mode=name=>click((mobile?"#tab":"#mode")+name);
  async function side(sel){
    if(mobile&&await p.getAttribute("#tabDeck","aria-current")!=="page")await mode("Deck");
    await click(sel);
  }
  async function odds(count,hits,size=99) {
    await side("[data-side=analysis]");
    await p.waitForSelector("#closeLine");
    assert.equal(+(await p.textContent("#deckTotal")),count);
    const row=p.locator("#closeLine"), text=await row.innerText();
    if(count!==100){
      assert.doesNotMatch(text,/%/);
      assert.match(text,/100 resolved cards/);
      return;
    }
    assert.ok(text.includes(chance(hits,size)+" to draw a listed card by turn 8"),text);
    const summary=row.locator(".closewhy summary");
    assert.ok((await summary.innerText()).startsWith(hits+" of "+size+" cards"));
    if(!await row.locator(".closewhy").evaluate(e=>e.open))await summary.click();
    const detail=await row.locator(".closewhy").innerText();
    assert.match(detail,/opening seven and eight draws/i);
    assert.match(detail,/possible finishers and backup cards/i);
    assert.match(detail,/no mulligans, tutors or extra draws/i);
    assert.match(detail,/command zone/i);
    assert.match(detail,/Mirror Entity/);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    return detail;
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    if(partners){
      await p.fill("#exportText",pair.map(n=>"1 "+n).concat("1 Mirror Entity","97 Plains").join("\n"));
      await click("#loadBtn");await p.waitForSelector("#planSkipBtn,#app");
      if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    }else{
      await require("./kaust-sample")(p);
      await click("#sampleBtn");await p.waitForSelector("#tuneView .round-restart");
    }
    await p.waitForSelector("#app");await p.waitForLoadState("networkidle");
    if(partners){
      const info=await odds(100,1,98);
      assert.doesNotMatch(info,/Tymna|Thrasios/);
      console.log(width,"two commanders, one finisher in 98");
    }else{
      const before=await odds(100,10);
      assert.match(before,/Ransom Note/);
      assert.doesNotMatch(before,/Combat Celebrant/);
      await side("#sideTabDeck");await click("#cardsListBtn");await p.fill("#deckSearch","Ransom Note");
      await click("#deckEditor .cut");await odds(99);
      await side("#sideTabDeck");await click("#deckEditor .restore");
      assert.equal(await odds(100,10),before);
      await mode("Add");await click("#actions [data-choice=add]");
      await odds(101);
      await mode("Cut");if(mobile)await mode("Deck");await click("#sideTabDeck");await click("#cutShowList");
      // Avoid tying the test to a specific card ranking. Replace a non-finisher.
      const choices=p.locator("#cutListView .cut");
      await choices.first().waitFor();
      const index=(await choices.evaluateAll(list=>list.map(b=>b.getAttribute("aria-label").slice(4))))
        .findIndex(name=>name&&!before.includes(name));
      assert.ok(index>=0,"no non-finisher available for this swap");
      if(mobile)await choices.nth(index).tap();else await choices.nth(index).click();
      const after=await odds(100,11);
      assert.match(after,/Combat Celebrant/);
      await mode("Add");assert.equal(await p.getAttribute("#undoBtn","aria-label"),"Undo swap");
      await click("#undoBtn");assert.equal(await odds(100,10),before);
      // A hand edit can replace a finisher without changing the count or odds.
      await side("#sideTabDeck");await click("#cardsListBtn");await p.fill("#deckSearch","Ransom Note");
      await click("#deckEditor .cut");await odds(99);
      await mode("Add");await click("#actions [data-choice=add]");
      const edited=await odds(100,10);
      assert.doesNotMatch(edited,/Ransom Note/);
      assert.match(edited,/Combat Celebrant/);
      console.log(width,"99/100/101, restore, swap, undo and same-count edit",chance(10,99),chance(11,99));
    }
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error(width,errors,(await p.innerText("body")).slice(-500));throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [w,h] of apple?[[320,568],[390,844]]:[[1363,936]]){
      await check(browser,w,h);
      if(w!==320)await check(browser,w,h,true);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
