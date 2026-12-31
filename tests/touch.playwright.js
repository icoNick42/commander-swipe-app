// node tests/touch.playwright.js URL webkit|chromium
// Exercise sample Add > pending cut > Cut. Only external feeds are stubbed.
"use strict";
const {webkit,chromium}=require("playwright");
const assert=require("node:assert/strict");
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";
const stock=require("./fixtures/manafold_precons_c80.json").decks.find(d=>d.name==="Deadly Disguise").cards;
const oracle=require("./fixtures/tune-oracle.json");
const names=["Yarus, Roar of the Old Gods","Pyrotechnic Performer","Radagast of Rhosgobel"];
const cards=stock.map(x=>x.card).concat(names.map(n=>oracle.cards[n])).map(c=>({
  ...c,power:oracle.power[c.name]??c.power,legalities:c.legalities||{commander:"legal"},
  prices:{usd:"1.25"},image_uris:{normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg"}
}));
const picks=cards.slice(-names.length);
const cardviews=picks.map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:.1}));
async function feed(r){
  const req=r.request(),host=new URL(req.url()).hostname;
  if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
  if(host==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
  if(host==="iconick42.github.io")return r.fulfill({json:{}});
  if(host==="api.scryfall.com"){
    const ids=req.postDataJSON()?.identifiers;
    const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0])).filter(Boolean):picks;
    return r.fulfill({json:{data,has_more:false}});
  }
  if(host==="cards.scryfall.io")return r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',contentType:"image/svg+xml"});
  return r.abort();
}
async function check(browser,width,height){
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true,serviceWorkers:"block",
    colorScheme:width===320?"light":"dark",reducedMotion:"reduce"});
  await ctx.route("**/*",feed);
  const p=await ctx.newPage(),errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  const why="#stage details.why > summary",roles="#stripMeters button";
  const best="#quickLists [data-feature=best]";
  // A locator tap can silently scroll the target out from behind the tab bar.
  // Use the document's real scroll limit, then tap the measured coordinates.
  async function hit(selector,tall=false){
    await p.waitForSelector(selector);
    await p.evaluate(async()=>{
      await document.fonts.ready;
      window.scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    const boxes=await p.locator(selector).evaluateAll((nodes,tall)=>nodes.map(node=>{
      const {left,top,right,bottom,width,height}=node.getBoundingClientRect();
      const x=Math.round((left+right)/2),y=Math.round((top+bottom)/2);
      const clear=(tall?[y,bottom-2]:[top+2,y,bottom-2]).every(py=>node.contains(document.elementFromPoint(x,py)));
      return {name:node.getAttribute("aria-label")||node.innerText,x,y,width,height,clear};
    }),tall);
    for(const b of boxes){
      assert.ok(b.width>=44&&b.height>=44&&b.clear,width+" "+selector+" "+JSON.stringify(b));
    }
    return boxes;
  }
  // Exercise real touch points, including the lower outer corners. Desktop
  // WebKit reports zero insets. Emulate the CSS inputs, not the tab geometry.
  async function tabs(w,h,{left=0,right=0,bottom=0,large=false}={}){
    await p.setViewportSize({width:w,height:h});
    await p.evaluate(async({left,right,bottom,large})=>{
      const style=document.documentElement.style;
      for(const [edge,value] of Object.entries({left,right,bottom})){
        if(value)style.setProperty("--tab-"+edge,value+"px");
        else style.removeProperty("--tab-"+edge);
      }
      style.fontSize=large?"125%":"";
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    },{left,right,bottom,large});
    const bar=await p.locator("#tabBar").evaluate(nav=>{
      const {height,top,bottom}=nav.getBoundingClientRect();
      return {height,top,bottom,viewport:visualViewport.height,width:document.documentElement.scrollWidth,
        space:parseFloat(getComputedStyle(nav.parentElement).paddingBottom),
        tabs:Array.from(nav.querySelectorAll("button"),(b,i)=>{
          const r=b.getBoundingClientRect(),label=b.querySelector("span");
          const x=Math.round(i===0?r.left+6:i===3?r.right-6:r.left+r.width/2),y=Math.round(r.bottom-6);
          const inside=[label,b.querySelector("svg")].every(item=>{
            const q=item.getBoundingClientRect();
            return q.left>=r.left&&q.right<=r.right&&q.top>=r.top&&q.bottom<=r.bottom&&
              b.contains(document.elementFromPoint(q.left+q.width/2,q.top+q.height/2));
          });
          return {id:b.id,text:label.textContent,x,y,w:r.width,h:r.height,l:r.left,r:r.right,b:r.bottom,
            clear:inside&&b.contains(document.elementFromPoint(x,y))};
        })};
    });
    const info=JSON.stringify({w,h,left,right,bottom,bar});
    assert.ok(bar.width<=w&&Math.abs(bar.bottom-bar.viewport)<=1&&bar.space>=bar.height+12,info);
    assert.deepEqual(bar.tabs.map(t=>t.text),["Add Cards","Cut Cards","Tune Deck","Your Deck"]);
    for(const t of bar.tabs){
      assert.ok(t.w>=44&&t.h>=44&&t.clear&&t.l>=left+8&&w-t.r>=right+8&&
        h-t.b>=Math.max(14,bottom+4),info);
    }
    for(const t of bar.tabs.slice().reverse()){
      await p.touchscreen.tap(t.x,t.y);
      await p.waitForSelector("#"+t.id+"[aria-current=page]",{timeout:3000});
      if(w>h&&/Add|Cut/.test(t.id)){
        // A phone on its side shows the whole card and its choices together, so nobody has to scroll over the card.
        await p.waitForSelector("#stage .card");await p.waitForTimeout(100);
        const side=await p.evaluate(()=>{
          window.scrollTo(0,0);
          const box=s=>{const {left,top,right,bottom,width}=document.querySelector(s).getBoundingClientRect();return {left,top,right,bottom,width};};
          return {card:box("#stage .card"),choices:box("#actions"),head:box("#app .deckbar").bottom,foot:box("#tabBar").top};
        });
        assert.ok(side.card.width>=110&&side.card.right<=side.choices.left&&side.card.top>=side.head&&side.card.bottom<=side.foot&&
          side.choices.top>=side.head&&side.choices.bottom<=side.foot,t.id+" sideways "+JSON.stringify(side));
        if(t.id==="tabAdd"){
          // The card sits off to one side, so the tap that opens its details must not also count as a tap outside them.
          await p.touchscreen.tap((side.card.left+side.card.right)/2,(side.card.top+side.card.bottom)/2);await p.waitForTimeout(400);
          assert.ok(await p.isVisible("#cardView"),"card details open sideways");
          await p.touchscreen.tap(4,h/2);await p.waitForSelector("#cardView",{state:"hidden"});
        }
      }
      if(t.id==="tabDeck"){
        // The last group's first card. Every card is in its vertical grid, with no fold to open.
        assert.equal(await p.locator("#deckGallery details").count(),0);
        const [target]=await hit("#deckGallery .gallery-group:last-child .deck-grid > .glow-card:first-child",h<500); // a sideways phone is shorter than a card and its bars
        assert.ok(target.y+target.height/2<bar.top,info);
        // After a long scroll, the card/analysis tabs must not disappear under the deck header.
        const commands=await p.locator("#sideTabs button:visible,#openMap:visible").evaluateAll(items=>items.map(node=>{
          const {x,y,width,height}=node.getBoundingClientRect();
          return {name:node.innerText,x,y,width,height,clear:node.contains(document.elementFromPoint(x+width/2,y+height/2))};
        }));
        assert.ok(commands.length===4&&commands.every(b=>b.width>=44&&b.height>=44&&b.clear),JSON.stringify(commands));
        if(process.env.UX_VIEWS)await p.screenshot({path:process.env.UX_VIEWS+"/"+process.argv[3]+"-"+w+"x"+h+"-"+bottom+(large?"-large":"")+"-foot.png"});
        await p.touchscreen.tap(target.x,target.y);
        await p.waitForSelector("#cardView[open]",{timeout:3000});
        await p.tap("#cardViewClose");await p.waitForSelector("#cardView",{state:"hidden"});
      }
    }
    assert.equal(+(await p.textContent("#deckTotal")),101);
    console.log(w,h,"corner taps, deck footer and resized navigation passed",left,right,bottom,large);
  }
  async function inspect(stage,n){
    await p.waitForLoadState("networkidle");
    assert.equal(+(await p.textContent("#deckTotal")),n);
    if(stage==="cut"){
      const [reason]=await hit(why);
      await p.touchscreen.tap(reason.x,reason.y);
      await p.waitForSelector("#stage details.why[open]");
      await p.tap(why);
      // Wait for the disclosure's toggle handler to restore the card height.
      await p.waitForSelector("body:not(.whyroom) #stage details.why:not([open])");
    }else{
      // Add Cards has no fold under the card. A tap on the card opens it large with its details.
      assert.equal(await p.locator("#stage details.why").count(),0);
      const [card]=await hit("#stage .card");
      await p.touchscreen.tap(card.x,card.y);
      await p.waitForSelector("#cardView[open] #cardViewActions .why");
      await p.tap("#cardViewClose");await p.waitForSelector("#cardView",{state:"hidden"});
    }
    if(stage==="pending"){
      assert.equal(await p.locator("#swapLine,#swapSheet,#overCuts,#altCuts,.side .cutideas").count(),0);
      assert.equal(await p.textContent("#tabPicksCount"),"1");
      assert.equal((await hit("#tabCut")).length,1);
    }
    if(stage==="cut"){
      assert.equal(await p.isVisible("#deckStrip"),false);
      await p.tap("#tabAdd");await p.waitForSelector("#tabAdd[aria-current=page]");
    }
    const buttons=await hit(roles);
    assert.equal(buttons.length,4);
    const ramp=buttons.find(b=>/Ramp/.test(b.name));
    await p.touchscreen.tap(ramp.x,ramp.y);
    await p.waitForSelector("#tabAdd[aria-current=page]");
    assert.equal(await p.getAttribute('#glowLists [data-pile="role:ramp"]',"aria-pressed"),"true");
    assert.equal(+(await p.textContent("#deckTotal")),n);
    console.log(width,stage,"explanation and role taps passed");
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await require("./kaust-sample")(p);
    await p.tap("#sampleBtn");await p.waitForSelector("#tuneView .tune-swap");
    await p.tap("#tabAdd");await p.waitForSelector("#stage .card");
    await inspect("add",100);
    await p.tap(best);await p.waitForSelector("#stage .card");
    await p.tap("#actions [data-choice=add]");await p.waitForSelector("#tabPicksCount");
    await inspect("pending",101);
    // Enter Cut with a different active pile so a stale Ramp selection cannot pass.
    await p.tap(best);await p.waitForSelector(best+"[aria-pressed=true]");
    await p.tap("#tabCut");await p.waitForSelector("#cutScope");
    await inspect("cut",101);
    await tabs(width,height);
    if(width===390){
      await tabs(390,664,{bottom:34});
      await tabs(844,390,{left:59,right:59,bottom:21});
      await tabs(390,844,{bottom:34});
    }else await tabs(width,height,{large:true});
    assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{for(const [w,h] of [[320,568],[390,844]])await check(browser,w,h);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
