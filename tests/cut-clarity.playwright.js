// 101-card import with no pending addition. Use the same stock fixture as navigation.playwright.js.
"use strict";
const {chromium,webkit,devices}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict");
const decks=require("./fixtures/manafold_precons_c80.json").decks;
const stock=decks.find(d=>d.name==="Deadly Disguise");
const other=decks.find(d=>d.name==="Mirror Mastery");
const list=d=>d.cards.map(c=>c.qty+" "+c.card.name).join("\n");
const all=decks.flatMap(d=>d.cards.map(c=>({...c.card,oracle_id:c.card.id,legalities:{commander:"legal"},prices:{usd:"1.25"},
  image_uris:{normal:"https://cards.scryfall.io/normal/front/"+c.card.id+".jpg"}})));
const picks=[...new Map(all.filter(c=>!list(stock).includes(c.name)&&!c.type_line.includes("Land")&&
  c.color_identity.every(x=>"RGW".includes(x))).map(c=>[c.name,c])).values()].slice(0,60);
const cardviews=picks.map((c,i)=>({name:c.name,id:c.id,num_decks:i%3?3:30,potential_decks:100,synergy:.1}));
const url=process.argv[2]||"http://127.0.0.1:8622/";
const apple=process.argv[3]==="webkit";
async function check(browser,width,height,broken=false){
  const mobile=width<900;
  const ctx=await answeringContext(browser,{...(apple?devices["iPhone 13"]:{}),viewport:{width,height},deviceScaleFactor:1,
    colorScheme:"dark",reducedMotion:"reduce",hasTouch:mobile,isMobile:mobile,serviceWorkers:"block"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
  const esc=x=>String(x).replace(/&/g,"&amp;").replace(/</g,"&lt;");
  await ctx.route("https://cards.scryfall.io/**",r=>{
    if(broken)return r.abort();
    const card=all.find(c=>r.request().url().includes(c.id));
    return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" rx="28" fill="#394052"/><rect x="24" y="24" width="440" height="60" rx="8" fill="#d3c4a9"/><text font-size="21" fill="#15191d" x="38" y="62">'+esc(card?.name||"Card art fixture")+'</text><rect x="36" y="100" width="416" height="300" rx="10" fill="#536175"/><rect x="36" y="430" width="416" height="210" rx="10" fill="#d3c4a9"/><text font-size="18" fill="#15191d" x="48" y="468">Synthetic art for layout testing</text></svg>'});
  });
  await ctx.route("https://api.scryfall.com/**",r=>{
    const u=new URL(r.request().url());
    if(u.pathname==="/cards/named")return r.fulfill({json:all.find(c=>c.name===u.searchParams.get("exact"))||all[0]});
    const ids=r.request().postDataJSON()?.identifiers;
    const data=ids?ids.map(x=>all.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):
      u.searchParams.get("q")?.includes("-t:background")?all.filter(c=>c.name===stock.cards[0].card.name||c.name===other.cards[0].card.name):picks;
    return r.fulfill({json:{data,has_more:false}});
  });
  await ctx.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}}));
  await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
  const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(12000);
  const evidence=process.env.CUT_UX_EVIDENCE_DIR;
  async function capture(label){
    await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(250);
    if(evidence)await p.screenshot({path:require("node:path").join(evidence,width+"-"+height+(broken?"-missing-art":"")+"-"+label+".png")});
  }
  async function count(n){await p.waitForFunction(x=>Number(document.querySelector("#deckTotal")?.textContent)===x,n);}
  async function tap(sel){
    const l=p.locator(sel).first();await l.scrollIntoViewIfNeeded();
    const hit=await l.evaluate(el=>{const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return {x,y,w:r.width,h:r.height,clear:el.contains(document.elementFromPoint(x,y))};});
    assert.ok(hit.clear&&hit.w>=44&&hit.h>=44,sel+" is not an unobscured 44px control: "+JSON.stringify(hit));
    await p.touchscreen.tap(hit.x,hit.y);
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.fill("#exportText",list(stock)+"\n1 "+picks[0].name);
    await p.tap("#loadBtn");await p.waitForSelector("#app");
    if(await p.isVisible("#planSkipBtn"))await p.tap("#planSkipBtn");
    await count(101);await p.tap("#tabCut");await p.waitForSelector("#stage .card");
    await p.evaluate(()=>document.documentElement.style.setProperty("--tab-bottom","34px"));
    const title=await p.locator("#stage .cardname").textContent();
    assert.ok(title.length>0);
    const chrome=await p.evaluate(()=>({
      name:document.querySelector("#stage .cardname").getBoundingClientRect().width,
      heading:document.querySelector("#cutHeading").getBoundingClientRect().width,
      keys:document.querySelector("#keysLine").getBoundingClientRect().width,
      actions:[...document.querySelectorAll("#actions [data-choice]")].map(e=>e.innerText.trim()),
      overflow:document.documentElement.scrollWidth-innerWidth,
      visibleStageText:document.querySelector("#stage").innerText,
    }));
    assert.ok(chrome.name<=1&&chrome.heading<=1&&chrome.keys<=1&&chrome.overflow===0,JSON.stringify(chrome));
    assert.deepEqual(chrome.actions,["Cut","Not Sure","Keep"]);
    assert.equal(await p.locator("#newDeckQuick").innerText(),"New Deck");
    assert.equal(await p.locator("#resetQuick").getAttribute("aria-label"),"Reset Choices");
    assert.doesNotMatch(chrome.visibleStageText,/What would you lose\?|Possible cut|Cut idea/);
    if(broken){await p.waitForSelector("#stage .textface");assert.match(await p.locator("#stage .textface").innerText(),new RegExp(title.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&")));}
    assert.equal(await p.locator("#stage .cut-compact-rules").count(),0);
    if(width<360&&!broken) assert.ok((await p.locator("#stage .card").boundingBox()).width>=185,"Reclaim freed space for the card");
    await p.waitForFunction(()=>Math.abs(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tab-height"))-document.getElementById("tabBar").offsetHeight)<1);
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const layout=await p.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      const card=rect("#stage .card"),bar=rect("#tabBar"),actions=rect("#actions");
      return {artWidth:card.width,artHeight:card.height,gap:bar.top-actions.bottom,
        heading:["#deckBtn","#newDeckQuick","#resetQuick"].map(s=>({width:rect(s).width,height:rect(s).height})),
        choices:[...document.querySelectorAll("#actions button")].map(e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}))};
    });
    assert.ok(Math.abs(layout.artWidth/layout.artHeight-488/680)<.02,JSON.stringify(layout));
    assert.ok(layout.gap>=4&&layout.gap<=38,"Decision row should be safely near the bottom: "+JSON.stringify(layout));
    assert.ok(layout.heading.every(b=>b.width>=44&&b.height>=64)&&layout.choices.every(b=>b.width>=44&&b.height>=56),JSON.stringify(layout));
    if(!broken)assert.ok(layout.artWidth>=(width>=390?350:195),"Use the available space: "+JSON.stringify(layout));
    await capture("cut");
    if(width===320&&!broken){
      // Layout-only stress: a deliberately long label, not a change to the
      // fixture's commander or to the deck's saved state.
      const long="Vhal, Candlekeep Researcher + Passionate Archaeologist";
      const actual=await p.locator("#cmdName").textContent();
      await p.evaluate(txt=>{document.documentElement.style.fontSize="125%";document.getElementById("cmdName").textContent=txt;document.getElementById("cmdFull").textContent=txt;},long);
      await p.waitForTimeout(300);
      const enlarged=await p.evaluate(()=>{
        const label=document.getElementById("cmdName");
        return {label:label.textContent,headerHeight:document.querySelector("#app .deckbar").offsetHeight,stacked:document.querySelector("#app .deckbar").classList.contains("deckbar-stacked"),labelWidth:label.clientWidth,overflow:document.documentElement.scrollWidth-innerWidth,
          fits:label.clientWidth>0&&label.clientHeight>0&&label.scrollWidth<=label.clientWidth+1&&label.scrollHeight<=label.clientHeight+1,
          header:["#deckBtn","#newDeckQuick","#resetQuick"].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return {w:r.width,h:r.height,fits:document.querySelector(s).scrollWidth<=document.querySelector(s).clientWidth+1}}), actions:[...document.querySelectorAll("#actions button")].map(e=>e.scrollWidth<=e.clientWidth+1)};
      });
      assert.equal(enlarged.label,long);assert.ok(enlarged.overflow===0&&enlarged.fits&&enlarged.stacked&&enlarged.headerHeight<200&&enlarged.labelWidth>=220&&enlarged.header.every(r=>r.w>=44&&r.h>=64&&r.fits)&&enlarged.actions.every(Boolean),JSON.stringify(enlarged));
      await capture("125-percent-long-header-stress");
      const decision=p.locator("#actions [data-choice=skip]");await decision.scrollIntoViewIfNeeded();
      const reachable=await decision.evaluate(e=>{const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return r.width>=44&&r.height>=44&&e.contains(document.elementFromPoint(x,y))});
      assert.ok(reachable,"Large-text Cut remains reachable");
      await p.evaluate(txt=>{document.documentElement.style.fontSize="";document.getElementById("cmdName").textContent=txt;document.getElementById("cmdFull").textContent=txt;window.scrollTo({top:0,behavior:"instant"});},actual);
      await p.waitForTimeout(300);await count(101);
    }
    if(broken){
      assert.equal(await p.locator("#stage .card[role=button]").count(),0,"Readable text face needs no magnification control");
    }else{
      await tap("#stage .card");
      await p.waitForSelector("#cardView[open].inspect-only");
      assert.ok((await p.locator("#cardViewActions").innerText()).length>10);
      assert.equal(await p.locator("#cardViewActions button").count(),0,"Inspection must not change the deck");
      await count(101);await capture("inspect");await tap("#cardViewClose");await p.waitForSelector("#cardView",{state:"hidden"});
      await p.locator("#stage .card").press("Enter");await p.waitForSelector("#cardView[open].inspect-only");
      await tap("#cardViewClose");await p.waitForSelector("#cardView",{state:"hidden"});await count(101);
      // A real pointer drag must still cut, never open the inspection dialog.
      const card=await p.locator("#stage .card").boundingBox();
      await p.mouse.move(card.x+card.width/2,card.y+card.height/2);
      await p.mouse.down();
      await p.mouse.move(4,card.y+card.height/2,{steps:8});
      await p.mouse.up();
      await count(100);assert.equal(await p.isVisible("#cardView[open]"),false);
      await tap("#stage .undo-cut");await count(101);
    }
    assert.equal(await p.isVisible("#cutChoices"),false);
    assert.equal(await p.isVisible("#cutShowList"),false);
    assert.equal(await p.isVisible("#deckStrip"),false);
    assert.match(await p.locator("#cutHeading").textContent(),/101 cards of 100.*1 to cut/);
    assert.equal(await p.locator("#tabPicksCount").textContent(),"1");
    await tap("#tabDeck");await tap("#sideTabDeck");await capture("deck-list-entry");
    await tap("#cutShowList");await p.waitForSelector("#cutListView .cutideas");
    assert.equal(await p.locator("#cutShowSwipe").innerText(),"Back to Card");
    assert.doesNotMatch(await p.locator("#cutListView").innerText(),/What you lose|Top \d+ of \d+ candidates/);
    await capture("list");
    // A cut from the list finishes once, with one accessible reversal.
    const listCut = p.locator("#cutListView .cutideas button.cut").first();
    const removed = (await listCut.getAttribute("aria-label")).replace(/^Cut /, "");
    await listCut.tap();await count(100);await p.waitForSelector("#stage .cutend");
    assert.equal(await p.getByRole("heading",{name:"Cuts Complete",exact:true}).count(),1);
    assert.equal(await p.getByRole("button",{name:/^Undo Cut/}).count(),1);
    assert.equal(await p.locator(".cutend").count(),1);
    assert.ok((await p.locator("#stage .undo-cut").innerText()).includes(removed));
    await capture("list-finished");
    await tap("#stage .undo-cut");await count(101);await p.waitForSelector("#cutListView .cutideas");
    assert.equal(await listCut.getAttribute("aria-label"),"Cut "+removed);
    await tap("#cutShowSwipe");await p.waitForSelector("#stage .card");
    await tap("#actions [data-choice=skip]");await count(100);
    await p.waitForSelector("#stage .cutend");
    const end=await p.locator("#stage .cutend").innerText();
    assert.match(end,/Cuts Complete/);assert.match(end,/Review Changes/);assert.match(end,/Undo Cut/);
    assert.doesNotMatch(end,/Your deck is at 100|Deck total|right on 100|Back to Adding Cards|Tune Deck|Edit list/);
    assert.equal(await p.locator("#stage .cutend .primary").count(),1); assert.equal(await p.locator("#stage .cut-total [aria-hidden=true]").textContent(),"100/100"); assert.equal(await p.isVisible("#deckStrip"),false);
    await capture("completion");
    await tap("#stage .undo-cut");await count(101);await p.waitForSelector("#stage .card");
    await tap("#actions [data-choice=skip]");await count(100);
    await tap("#stage .cutend .primary");await p.waitForSelector("#sideTabPicks[aria-pressed=true]");
    await p.waitForSelector("#cutsList button.rowbtn"); assert.equal(await p.locator('#listSeg [data-list="cuts"]').getAttribute("aria-pressed"),"true");
    await capture("changes");
    await p.reload({waitUntil:"domcontentloaded"});await p.waitForSelector("#app");await count(100);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,height,broken,steps:"101→100→101→100, Review Changes, reload preserved",chrome,completion:end}));
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const args of [[390,844],[320,568],[390,844,true]])await check(browser,...args);
    console.log("Cut clarity, completion, text fallback and persistence passed");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});