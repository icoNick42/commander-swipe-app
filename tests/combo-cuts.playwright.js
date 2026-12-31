// node tests/combo-cuts.playwright.js URL chromium|webkit
// Synthetic 107-card import. Use the real same-origin catalogs and a slow
// response to check the window between choosing a card and loading a list.
"use strict";
const assert=require("node:assert/strict");
const {chromium,webkit}=require("playwright");
const answeringContext=require("./answer-commander.js");
const {speed}=require("./fixtures/scryfall_2026-11-20_decks.json");
const {shroofus}=require("./fixtures/scryfall_2026-11-23_decks.json");
const {decks}=require("./fixtures/scryfall_2026-11-30_c43.json");
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";
const tyvar={name:"Tyvar the Bellicose",id:"01a543f0-72fe-4a30-a4a0-356971c1c68a",type_line:"Legendary Creature "+String.fromCharCode(8212)+" Elf Warrior",
  mana_cost:"{2}{B}{G}",cmc:4,power:"5",color_identity:["B","G"],
  oracle_text:'Whenever one or more Elves you control attack, they gain deathtouch until end of turn.\nEach creature you control has "Whenever a mana ability of this creature resolves, put a number of +1/+1 counters on it equal to the amount of mana this creature produced. This ability triggers only once each turn."'};
const blood="Exquisite Blood",vito="Vito, Thorn of the Dusk Rose",scales="Hardened Scales";
const reservoir="Aetherflux Reservoir";
const find=name=>[tyvar,...speed,...shroofus,...decks.ukkima.cards,...require("./fixtures/scryfall_search_removal.json").data].find(c=>c.name===name);
const names=[tyvar.name,blood,"Llanowar Elves","Forest","Swamp",vito,reservoir,scales];
const cards=names.map(name=>({layout:"normal",...find(name),legalities:{commander:"legal"}}));
assert.ok(cards.every(c=>c.id));
const views=cards.slice(-1).map(c=>({id:c.id,name:c.name,num_decks:50,potential_decks:100,synergy:.1}));
async function check(browser,width,height,variant){
  const mobile=width<900,complete=variant!=="solo";
  const partner=variant==="shared"?reservoir:vito;
  const lines=["1 "+tyvar.name,"1 "+blood,"1 Llanowar Elves",complete?"1 "+partner:"","50 Forest",(complete?53:54)+" Swamp"].filter(Boolean);
  const ctx=await answeringContext(browser,{viewport:{width,height},hasTouch:mobile,isMobile:mobile,
    colorScheme:width===320?"light":"dark",reducedMotion:"reduce",serviceWorkers:"block"});
  const errors=[];
  let release;
  const pending=new Promise(ok=>{release=ok;});
  await ctx.route("**/*",async r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET"){
      if(u.pathname.includes("/combos/")){
        await pending;
        if(variant==="offline"||variant==="stall")return r.abort().catch(()=>{});
        if(variant==="shared"&&!u.pathname.endsWith("_pool.json"))return r.fulfill({status:503,body:"Unavailable"});
      }
      return r.continue();
    }
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:views}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name)).filter(Boolean):cards.slice(-1);
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io")return r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',contentType:"image/svg+xml"});
    errors.push(u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?25000:12000);
  const click=s=>mobile?p.tap(s):p.click(s);
  const deck=async()=>{if(mobile)await click("#tabDeck");};
  const mode=name=>click((mobile?"#tab":"#mode")+name);
  const total=async n=>{
    for(const sel of ["#deckTotal","#stripCount","#planText"])assert.equal(parseInt(await p.textContent(sel)),n,sel);
    assert.equal(await p.locator("#stScore,#stPower,#drawOdds").count(),0);
    for(const [i,key] of ["removal","ramp","draw","wipes"].entries()){
      const count=await p.textContent('#roleRows [data-role="'+key+'"] .rv b');
      assert.equal((await p.textContent("#stripMeters li:nth-child("+(i+1)+") .num")).split("/")[0],count,key);
    }
  };
  const cuts=async()=>p.locator("#cutListView,#stage .meta,#status").allTextContents().then(x=>x.join(" "));
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.fill("#exportText",lines.join("\n"));await click("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await p.waitForSelector("#stage .card");
    await total(107);
    await click("#actions [data-choice=add]");await total(108);
    assert.match(await p.textContent("#status"),/Added: Hardened Scales/);
    assert.equal(await p.locator("#swapLine,#swapSheet,#overCuts,#altCuts,.side .cutideas").count(),0);
    assert.equal(await p.textContent("#tabPicksCount"),"8");
    await mode("Cut");
    assert.match(await p.textContent("#stage"),/Checking combo pieces/);
    assert.equal(await p.isEnabled("#actions [data-choice=skip]"),false);
    if(variant!=="stall")release();
    await p.waitForFunction(()=>!document.querySelector("#stage").textContent.includes("Checking combo pieces"));
    release();
    await p.waitForLoadState("networkidle");
    const after=await cuts();
    if(complete)assert.doesNotMatch(after,/Exquisite Blood|Vito, Thorn|Aetherflux Reservoir/);
    else assert.match(after,/Exquisite Blood/);
    await total(108);
    const list=async()=>{
      await mode("Cut");
      if(!await p.isVisible("#cutListView"))await click("#cutShowList");
      if(await p.isVisible("#cutExpand"))await click("#cutExpand");
      return p.innerText("#cutListView");
    };
    const review=await list();
    if(complete)assert.doesNotMatch(review,/Exquisite Blood|Vito, Thorn|Aetherflux Reservoir/);
    else assert.match(review,/Exquisite Blood/);
    assert.doesNotMatch(review,/make room for|tradeoffs with|preview deck changes|review both cards/i);
    assert.equal(await p.locator("#cutScope").count(),0);
    assert.match(await p.innerText("#cutListView"),/Llanowar Elves/);
    await mode("Add");
    await click("#undoBtn");await total(107);
    await deck();await click("#sideTabDeck");await click("#cardsListBtn");
    await p.fill("#deckSearch",complete?partner:blood);await click("#deckEditor .cut");await total(106);
    if(complete){
      // A deliberate edit breaks the pair. The imported list must not
      // override the new state. Putting the partner back protects it again.
      assert.match(await list(),/Exquisite Blood/);
      await deck();await click("#sideTabDeck");await p.fill("#deckSearch",partner);
    }
    await click("#deckEditor .restore");await total(107);
    if(complete)assert.doesNotMatch(await list(),/Exquisite Blood|Vito, Thorn|Aetherflux Reservoir/);
    else{
      const ramp=async()=>Number(await p.textContent('#roleRows [data-role="ramp"] .rv b'));
      const initial=await ramp();
      await p.fill("#deckSearch","Llanowar Elves");await click("#deckEditor .cut");await total(106);
      assert.equal(await ramp(),initial-1);
      await click("#deckEditor .restore");await total(107);
      assert.equal(await ramp(),initial);
    }
    assert.deepEqual(errors,[]);
    console.log(width,variant,"107 -> 108 -> undo -> manual cut -> restore. Counts and eligibility checked.");
  }catch(e){console.error(width,errors,(await p.innerText("body")).slice(-1000));throw e;}
  finally{release();await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [w,h] of apple?[[320,568],[390,844],[440,956]]:[[390,844],[440,956],[1363,936]])
      for(const variant of apple?["pair","solo","offline"]:["pair","solo","offline","shared","stall"])await check(browser,w,h,variant);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
