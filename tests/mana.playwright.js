// node tests/mana.playwright.js URL [webkit|chromium]
// EXPECT_OLD_MANA=1 reproduces the earlier unsafe pair on the baseline only.
// Fixture feeds set the order for a repeatable review. The app chooses all cuts.
"use strict";
const {webkit,chromium}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const deckText=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8").trim();
const deck=require("./fixtures/scryfall_deck.json").data;
const recs=require("./fixtures/scryfall_recs.json").data;
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";
const baseline=process.env.EXPECT_OLD_MANA==="1";
const landNames=["Turbulent Crater","Bojuka Bog","Windbrisk Heights","Castle Embereth","Castle Ardenvale",
  "Reliquary Tower","Arena of Glory","Rogue's Passage","Exotic Orchard","Path of Ancestry",
  "Evolving Wilds","Fabled Passage","Shattered Sanctum"];
const lands=landNames.map(n=>recs.find(c=>c.name===n));
const spells=recs.filter(c=>!deck.some(d=>d.name===c.name)&&!c.type_line.includes("Land")&&
  !c.name.includes("//")&&c.color_identity.every(color=>"WBR".includes(color))).slice(0,32);
// Separate synthetic list with 46 basics, cheap creatures and no ramp.
const lean=[...new Map(deck.concat(recs).filter(c=>c.layout==="normal"&&c.cmc>0&&c.cmc<=4&&
  c.color_identity.every(x=>"WBR".includes(x))&&c.type_line.includes("Creature")&&
  !/\bmana\b|treasure|land\b|\badd\b|costs?.*less/i.test(c.oracle_text)).map(c=>[c.name,c])).values()].slice(0,54);
const heavyText=lean.map(c=>"1 "+c.name).concat("23 Plains","12 Swamp","11 Mountain").join("\n");
const heavyCards=lean.concat(deck.filter(c=>["Mountain","Swamp","Plains"].includes(c.name)));
const rocks=[recs.find(c=>c.name==="Arcane Signet")];
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>';
async function journey(browser,width,height,picks){
  const mobile=width<900;
  const ctx=await answeringContext(browser,{viewport:{width,height},colorScheme:width===320?"light":"dark",
    hasTouch:mobile,isMobile:mobile,serviceWorkers:"block",reducedMotion:"reduce"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
  const reverse=picks===rocks,original=reverse?heavyText:deckText;
  const cards=(reverse?heavyCards:deck).concat(picks);
  const cardviews=picks.map((c,i)=>({id:c.id,name:c.name,num_decks:i<8?30:i===9?12:6,
    potential_decks:100,synergy:i<8?.1:i===9?.05:.01}));
  const errors=[],resolved=new Set();
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0]||
        (x.set===c.set&&x.collector_number===c.collector_number))).filter(Boolean):picks;
      data.forEach(c=>resolved.add(c.name));
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io")return r.fulfill({body:svg,contentType:"image/svg+xml"});
    errors.push("Unexpected request to "+u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?20000:9000);
  const click=sel=>mobile?p.tap(sel):p.click(sel);
  const tune=()=>click(mobile?"#tabTune":"#modeTune");
  const total=async()=>assert.equal(Number(await p.textContent("#deckTotal")),100);
  const body=()=>p.innerText("#tuneView");
  async function exported(){
    if(mobile)await click("#tabDeck");
    await click("#sideTabDeck");
    await p.evaluate(()=>window.copied=null);
    await click("#copyDeckBtn");
    await p.waitForFunction(()=>!!window.copied);
    return p.evaluate(()=>window.copied.trim());
  }
  const seen=new Set();
  async function next(){
    await p.waitForSelector(".tune-swap,.round-empty:has(.round-restart):not(:has(.round-retry)):is(:has-text(\"No More Swap Suggestions\"),:has-text(\"No Swap Ideas Match This Filter\"))");
    await total();
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"width overflow");
    const [inc,out]=await p.locator(".tune-pair .glow-card").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
    if(inc){
      assert.ok(!seen.has(inc)&&picks.some(c=>c.name===inc),inc);
      assert.ok((reverse?heavyCards:deck).some(c=>c.name===out),out);
      seen.add(inc);
    }
    return [out,inc];
  }
  try{
    const res=await p.goto(url,{waitUntil:"domcontentloaded"});
    assert.equal(res.status(),200);
    await p.fill("#exportText",original);await click("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");
    assert.deepEqual(resolved,new Set(cards.map(c=>c.name)));
    await total();await tune();
    if(picks===lands){
      // All these lands are tapped, conditional, colorless or require another
      // step to produce colored mana. None replaces a spell in this list.
      let reproduced=false;
      for(let i=0;i<=picks.length;i++){
        const [out,inc]=await next();
        if(!inc)break;
        if(baseline&&i===8){
          assert.deepEqual([out,inc],["Arcane Signet","Path of Ancestry"]);
          assert.match(await body(),/8 reviewed/);
          assert.match(await body(),/Gain\nLand\. Check the full rules\.\nLose\ntap: Add one mana of any color in your commander's color identity\./);
          reproduced=true;break;
        }
        if(!baseline){
          assert.ok(deck.find(c=>c.name===out).type_line.split(" // ")[0].includes("Land"),out+" -> "+inc);
          if(inc==="Path of Ancestry"){
            const gain=await p.locator(".trade-lines dd").last().innerText();
            assert.match(gain,/tapped/i);assert.match(gain,/scry/i);
          }
        }
        await click(i<2?".tune-pass":".tune-keep");
      }
      if(baseline)assert.ok(reproduced);
      else{
        await p.waitForSelector(".round-empty");
        if(!seen.size)assert.match(await body(),/No matches left\. Protected cards and recent swaps stay in your deck\./);
        const more=p.getByRole("button",{name:"Browse Cards to Add",exact:true});
        if(mobile)await more.tap();else await more.click();
        await p.waitForSelector("#stage .card");
        await total();
      }
      console.log(width,baseline?"unsafe pair reproduced at 8 reviewed":"no spell lost to land feed",seen.size);
    }else{
      if(!reverse){
        for(let i=0;i<8;i++){
          const [,inc]=await next();assert.ok(inc);
          await click(".tune-pass");
        }
      }
      const [out,inc]=await next();assert.ok(inc);
      if(reverse){
        assert.deepEqual([out,inc],["Plains","Arcane Signet"]);
        assert.match(await body(),/46.*45 lands/);
        assert.match(await body(),/2 mana.*commander color.*without using a land drop/i);
        assert.match(await body(),/basic land.*white/i);
        await click("#swapImpact > summary");
        const notes=await p.innerText(".swap-more-info");
        assert.match(notes,/22 copies of Plains/);
        assert.match(notes,/cannot help cast itself/);
        assert.match(notes,/93%.*92%/);
        await click("#swapImpact > summary");
      }else if(baseline)assert.match(await body(),/8 reviewed/);
      else{
        await click(".round-finish");
        assert.match(await p.innerText("#roundRecap"),/8 reviewed this round/);
        await click("#roundRecap .round-resume");
        assert.deepEqual(await p.locator(".tune-pair .glow-card").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label"))),[inc,out]);
      }
      await click(".tune-swap");await total();
      await click(".round-finish");assert.match(await body(),/1 active swap/);
      assert.ok((await body()).includes(out)&&(await body()).includes(inc));
      if(reverse){
        const changed=await exported();
        assert.equal(changed,original.replace("23 Plains","22 Plains")+"\n1 Arcane Signet");
        await p.reload({waitUntil:"domcontentloaded"});await p.waitForSelector("#app");
        await tune();await total();
      }
      await click("#tuneView .undo-pair");await total();
      assert.equal(await exported(),original);
      console.log(width,reverse?"basic to rock":"ordinary","swap, recap, undo and exact export passed",out,"->",inc);
    }
    assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [w,h] of apple?[[320,568],[390,844]]:[[1363,936]]){
      await journey(browser,w,h,lands);await journey(browser,w,h,spells);
      if(!baseline)await journey(browser,w,h,rocks);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
