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
async function check(browser,width,height,bottom,offline=false){
  const mobile=width<900;
  const ctx=await answeringContext(browser,{...(apple?devices["iPhone 13"]:{}),viewport:{width,height},deviceScaleFactor:1,
    colorScheme:"dark",reducedMotion:"reduce",hasTouch:mobile,isMobile:mobile,serviceWorkers:"block"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
  await ctx.route("https://cards.scryfall.io/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#394052"/></svg>'}));
  await ctx.route("https://api.scryfall.com/**",r=>{
    const u=new URL(r.request().url());
    if(u.pathname==="/cards/named")return r.fulfill({json:all.find(c=>c.name===u.searchParams.get("exact"))||all[0]});
    const ids=r.request().postDataJSON()?.identifiers;
    const data=ids?ids.map(x=>all.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):
      u.searchParams.get("q")?.includes("-t:background")?all.filter(c=>c.name===stock.cards[0].card.name||c.name===other.cards[0].card.name):picks;
    return r.fulfill({json:{data,has_more:false}});
  });
  await ctx.route("https://json.edhrec.com/**",r=>offline?r.fulfill({status:503,json:{}}):r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}}));
  await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
  const p=await ctx.newPage(),errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(12000);
  const why="#stage details.why > summary",meter="#stripMeters li:last-child button";
  async function measure(end=false){
    return p.evaluate(async end=>{
      await document.fonts.ready;
      window.scrollTo({top:end?document.documentElement.scrollHeight:0,behavior:"instant"});
      for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
      const el=s=>document.querySelector(s),rect=s=>el(s).getBoundingClientRect();
      const bar=rect("#tabBar"),card=el("#stage .card"),style=getComputedStyle(el("#app"));
      return {bar:bar.height,gap:bar.top-rect("#actions").bottom,actions:rect("#actions").bottom,
        card:card.getBoundingClientRect().width,min:parseFloat(getComputedStyle(card).getPropertyValue("--card-min")),
        open:el("#stage details.why").open,notice:parseFloat(style.getPropertyValue("--notice-room"))||0,
        height:parseFloat(style.getPropertyValue("--tab-height")),overflow:document.documentElement.scrollWidth-innerWidth};
    },end);
  }
  async function tap(selector){
    const pt=await p.locator(selector).evaluate(el=>{
      const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return {x,y,clear:r.bottom<=document.querySelector("#tabBar").getBoundingClientRect().top+1&&
        [r.top+2,y,r.bottom-2].every(v=>el.contains(document.elementFromPoint(x,v)))};
    });
    assert.ok(pt.clear,selector+" obscured");await p.touchscreen.tap(pt.x,pt.y);
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.fill("#exportText",list(stock)+"\n1 "+picks[0].name);
    await p.tap("#loadBtn");await p.waitForSelector("#app");
    if(await p.isVisible("#planSkipBtn"))await p.tap("#planSkipBtn");
    await p.waitForFunction(()=>document.querySelector("#deckTotal")?.textContent.trim()==="101");
    await p.tap("#tabCut");await p.waitForSelector("#stage .card");assert.equal(await p.isVisible("#cutScope"),false);
    // A card with no deck-specific reason or extra rules need not repeat its
    // printed text. Advance to a card that actually has a useful disclosure.
    for(let i=0;i<16&&!await p.isVisible(why);i++){
      const name=await p.locator("#stage .cardname").textContent();
      await p.locator("#actions [data-choice=maybe]").press("Enter");
      await p.waitForFunction(old=>document.querySelector("#stage .cardname")?.textContent!==old,name);
    }
    await p.waitForSelector(why);
    if(offline)await p.waitForSelector("#notices .rec-notice");
    // Set the simulated safe-area input and let the real bar observer measure the result.
    await p.evaluate(b=>document.documentElement.style.setProperty("--tab-bottom",b+"px"),bottom);
    const closed=await measure();
    if(width===390)await tap(why);
    else await p.locator(why).press("Enter");
    await p.waitForSelector("body.whyroom");
    const open=await measure(),end=await measure(true);
    const shift=closed.gap-open.gap;
    console.log(JSON.stringify({width,height,bottom,offline,closed,open,end,shift}));
    assert.ok(!closed.open&&open.open);
    for(const m of [closed,open,end]){
      assert.equal(m.bar,53+Math.max(15,bottom+5));assert.equal(m.bar,m.height);
      assert.equal(m.notice,offline?48:0);assert.ok(m.overflow<=0&&m.card>=m.min-.02);
    }
    assert.equal(await p.isVisible("#deckStrip"),false);
    await p.tap("#tabAdd");await p.waitForSelector("#tabAdd[aria-current=page]");
    await p.locator(meter).scrollIntoViewIfNeeded();await tap(meter);
    assert.equal((await p.textContent("#deckTotal")).trim(),"101");assert.deepEqual(errors,[]);
    return end.gap>=-1&&(width!==390||(closed.gap>=0&&open.gap>=0&&open.card>open.min+1&&
      Math.abs(shift)<=3&&Math.abs(open.actions-closed.actions)<=3));
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    const failures=[];
    for(const args of [[390,844,0],[390,844,34],[390,844,21],[390,844,34,true],[320,568,0],[320,568,34],[844,390,21]]){
      if(!await check(browser,...args))failures.push(args);
    }
    assert.deepEqual(failures,[],"Cut panel geometry failures "+JSON.stringify(failures));
    console.log("Cut reasons and meter navigation passed");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
