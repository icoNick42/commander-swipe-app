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
  async function hit(selector){
    await p.waitForSelector(selector);
    await p.evaluate(async()=>{
      await document.fonts.ready;
      window.scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    const boxes=await p.locator(selector).evaluateAll(nodes=>nodes.map(node=>{
      const {left,top,right,bottom,width,height}=node.getBoundingClientRect();
      const x=Math.round((left+right)/2),y=Math.round((top+bottom)/2);
      const clear=[top+2,y,bottom-2].every(py=>node.contains(document.elementFromPoint(x,py)));
      return {name:node.getAttribute("aria-label")||node.innerText,x,y,width,height,clear};
    }));
    for(const b of boxes){
      assert.ok(b.width>=44&&b.height>=44&&b.clear,width+" "+selector+" "+JSON.stringify(b));
    }
    return boxes;
  }
  async function inspect(stage,n){
    await p.waitForLoadState("networkidle");
    assert.equal(+(await p.textContent("#deckTotal")),n);
    const [reason]=await hit(why);
    await p.touchscreen.tap(reason.x,reason.y);
    await p.waitForSelector("#stage details.why[open]");
    await p.tap(why);
    // Wait for the disclosure's toggle handler to restore the card height.
    await p.waitForSelector("body:not(.whyroom) #stage details.why:not([open])");
    if(stage==="pending")assert.equal((await hit("#swapLine button")).length,3);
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
    await p.tap("#sampleBtn");await p.waitForSelector("#roundGoal");
    await p.tap("#tabAdd");await p.waitForSelector("#stage .card");
    await inspect("add",100);
    await p.tap(best);await p.waitForSelector("#stage .card");
    await p.tap("#actions [data-choice=add]");await p.waitForSelector("#swapLine .cutname");
    await inspect("pending",101);
    // Enter Cut with a different active pile so a stale Ramp selection cannot pass.
    await p.tap(best);await p.waitForSelector(best+"[aria-pressed=true]");
    await p.tap("#tabCut");await p.waitForSelector("#cutScope");
    await inspect("cut",101);
    assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{for(const [w,h] of [[320,568],[390,844]])await check(browser,w,h);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
