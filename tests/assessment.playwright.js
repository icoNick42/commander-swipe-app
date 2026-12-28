// node tests/assessment.playwright.js URL [webkit|chromium]
// Use actual import, editor and Tune controls with a finite public-card feed.
"use strict";
const {chromium,webkit}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict");
const decks=require("./fixtures/manafold_precons_c80.json").decks;
const oracle=require("./fixtures/tune-oracle.json");
const stock=decks.find(d=>d.name==="Deadly Disguise").cards;
const original=stock.map(x=>x.qty+" "+x.card.name).join("\n");
const names=new Set(stock.map(x=>x.card.name));
const yarus=oracle.cards["Yarus, Roar of the Old Gods"];
const pool=decks.flatMap(d=>d.cards.map(x=>x.card)).concat(
  require("./fixtures/scryfall_recs.json").data,require("./fixtures/scryfall_deck.json").data);
const extended=[...new Map(pool.filter(c=>!names.has(c.name)&&!c.name.includes("//")&&
  !c.type_line.includes("Basic Land")&&c.color_identity.every(x=>"RGW".includes(x))&&
  c.legalities?.commander!=="banned").map(c=>[c.name,c])).values()];
// A second, synthetic Kaust list leaves room for ramp. The rules and the
// evaluation decide whether the one available rock helps enough to offer.
const mixed=[...new Map(stock.map(x=>x.card).concat(pool).filter(c=>c.layout==="normal"&&c.cmc>0&&c.cmc<=5&&
  !c.name.includes("//")&&c.color_identity.every(k=>"RGW".includes(k))&&!c.game_changer&&
  !/\bmana\b|treasure|land\b|\badd\b|costs?.*less/i.test(c.oracle_text)).map(c=>[c.name,c])).values()].slice(0,63);
const mixedList=mixed.map(c=>"1 "+c.name).concat("13 Plains","12 Mountain","12 Forest").join("\n");
const mixedCards=mixed.concat(stock.map(x=>x.card).filter(c=>c.type_line.includes("Basic Land")));
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>';
async function journey(browser,width,height,scenario){
  const mobile=width<900,light=width===320;
  const ctx=await answeringContext(browser,{viewport:{width,height},hasTouch:mobile,isMobile:mobile,
    serviceWorkers:"block",colorScheme:light?"light":"dark",reducedMotion:"reduce"});
  const extra=scenario==="ramp", mana=scenario==="mana", over=scenario==="over";
  // Deliberately fail both opening-hand targets to check the shared action.
  const fewLands=mana?stock.map(x=>x.card).concat(extended).filter(c=>!c.type_line.includes("Land")).slice(0,97):[];
  const sparseList=fewLands.map(c=>"1 "+c.name).concat("1 Plains","1 Mountain","1 Forest").join("\n");
  const picks=over?extended.slice(0,8):extra?[pool.find(c=>c.name==="Arcane Signet")]:scenario==="long"?extended:[yarus];
  const cards=(extra?mixedCards:stock.map(x=>x.card)).concat(fewLands,picks).map(c=>({...c,power:oracle.power[c.name]??c.power,
    legalities:c.legalities||{commander:"legal"},prices:{usd:"1.25"},image_uris:{normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg"}}));
  const cardviews=picks.map((c,i)=>({id:c.id,name:c.name,num_decks:i%3?3:30,potential_decks:100,synergy:.1}));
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
    if(u.hostname==="cards.scryfall.io")return r.fulfill({body:svg,contentType:"image/svg+xml"});
    errors.push(u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?22000:15000);
  const click=s=>mobile?p.tap(s):p.click(s);
  const mode=name=>click((mobile?"#tab":"#mode")+name);
  const total=async n=>assert.equal(+(await p.textContent("#deckTotal")),n);
  async function fit(){
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&
      [...document.querySelectorAll("#swapImpact,#deckFitSummary,.score-guide,#qualityGuide")].every(el=>{
        const r=el.getBoundingClientRect();
        return !r.width||(r.left>=-1&&r.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1);
      })),"assessment overflow");
  }
  async function side(sel){
    if(mobile&&await p.getAttribute("#tabDeck","aria-current")!=="page")await mode("Deck");
    await click(sel);
  }
  async function loaded(){
    await p.waitForSelector("#planSkipBtn,#app");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await p.waitForSelector("#app");
    await p.waitForLoadState("networkidle");
    await total(over?108:100);
  }
  async function screenshot(name){
    if(process.env.ANALYSIS_SCREEN_DIR)await p.screenshot({path:process.env.ANALYSIS_SCREEN_DIR+"/"+name+"-"+width+".png"});
  }
  async function score(n=100,valid=true){
    await side("[data-side=analysis]");
    await p.waitForSelector("#planRow");await total(n);await fit();
    assert.doesNotMatch(await p.innerText("#deckFitBody"),/\bstrength\b/i);
    if(!valid){
      assert.equal(await p.locator("#qualityGuide,#increaseStrength,#stScore,#stPower,#drawOdds,#bracketRow,#engineExamples").count(),0);
      assert.equal(await p.innerText("#planText"),n+" of 100 cards");
      assert.equal(await p.locator("#roleRows li").count(),6);
      if(n!==100)assert.ok((await p.innerText(".dk-glance")).includes((n>100?"Cut ":"Add ")+Math.abs(100-n)+" card"));
      return;
    }
    assert.equal(await p.locator("#stPower").isVisible(),true);
    const tiles=await p.locator("#stScore,#stPower").evaluateAll(els=>els.map(x=>[
      x.getAttribute("data-value"),x.querySelector("b").firstChild.textContent.trim()
    ]));
    assert.equal(tiles.length,2);
    for(const [value,text] of tiles){
      assert.ok(value&&Number.isFinite(+value),"missing assessment");
      assert.equal(+value,+text,"tile disagrees with visible number");
    }
    {
      const points=await p.locator("#qualityGuide .score-part strong").allTextContents();
      assert.ok(points.length);
      const rows=points.map(x=>x.split("/").map(Number));
      assert.equal(rows.reduce((sum,[n])=>sum+n,0),+tiles[0][0],"quality breakdown");
      assert.equal(rows.reduce((sum,[,cap])=>sum+cap,0),100);
      assert.match(await p.innerText("#stPower"),/%[\s\S]*First 10 draw average[\s\S]*Mean of 3 role odds/i);
      assert.equal(await p.locator("#qualityGuide").evaluate(el=>el.open),false);
      assert.match(await p.innerText(".dk-opening"),/opening seven and three draws, before mulligans/);
      assert.equal(await p.locator("#interactionLine small").isVisible(),false);
      assert.equal(await p.locator("#drawSources").evaluate(el=>el.open),false);
      assert.equal(await p.locator("#planRow").evaluate(el=>el.nextElementSibling.className),"score-guide");
      assert.match(await p.innerText(".dk-glance"),/Wizards brackets.*no power floor or ceiling/i);
      const steps=await p.locator(".score-step").allTextContents();
      assert.ok(steps.length<=2&&steps.length>=(+tiles[0][0]<100?1:0),"prioritized quality steps");
      assert.ok(steps.filter(s=>s.includes("Check mana")).length<=1,"duplicate mana action");
      assert.ok(steps.filter(s=>s.includes("Check plan")).length<=1,"duplicate plan action");
      assert.equal(await p.textContent("#qualityGuide > summary"),"How this is calculated");
      assert.match(await p.innerText(".score-guide"),/First 10 cards, before mulligans.*3\+ lands.*qualifying role card.*draw estimates, not cast odds or deck power/i);
      const odds=await p.locator("#qualityGuide .power-cards > summary").allTextContents();
      assert.equal(odds.length,3);
      const mean=odds.map(x=>Number(x.match(/(\d+\.\d)%$/)[1])).reduce((a,b)=>a+b,0)/odds.length;
      // Each percentage and the headline are rounded separately.
      assert.ok(Math.abs(mean-Number(tiles[1][0]))<0.5501,"percentage is the average of the three joint probabilities");
      return tiles.map(([value])=>+value);
    }
  }
  async function preview(expected){
    await p.waitForSelector(".tune-swap");await total(100);await fit();
    const info=p.locator("#swapImpact");
    assert.ok(await info.isVisible());
    const data=await info.evaluate(el=>({...el.dataset}));
    for(const k of ["qualityBefore","qualityAfter","powerBefore","powerAfter"]){
      const value=data[k];
      assert.ok(value&&Number.isFinite(+value)&&+value>=0&&+value<=100,k+"="+value);
    }
    assert.equal(await p.innerText("#swapImpact > summary"),"Compare Changes");
    assert.equal(await info.locator(".impact-values").isVisible(),false);
    await click("#swapImpact > summary");await fit();
    assert.ok(await info.locator(".impact-values").isVisible());
    const shown=await info.locator(".impact-values strong").allInnerTexts();
    assert.equal(shown.length,2);
    for(const [index,key] of ["quality","power"].entries()){
      const values=shown[index].match(/\d+(?:\.\d+)?/g).map(Number);
      assert.equal(values[0],+data[key+"Before"]);
      assert.equal(values.at(-1),+data[key+"After"]);
    }
    assert.match(await info.locator(".impact-values").innerText(),/Checklist.*Early Draw Estimate.*%/is);
    assert.doesNotMatch(await info.locator(".impact-values").innerText(),/strength/i);
    await click("#swapImpact > summary");
    assert.deepEqual([+data.qualityBefore,+data.powerBefore],expected);
    return [+data.qualityAfter,+data.powerAfter];
  }
  async function incomplete(n){
    await score(n,false);await mode("Tune");
    assert.equal(await p.locator("#swapImpact,.tune-swap").count(),0);
    await fit();
  }
  async function goal(start){
    if(extra)await click("#increaseStrength");
    else{
      await click("#tuneView .round-restart");
      const choice='#filterSheet[open] [data-goal="strength"]';
      assert.equal(await p.locator(choice).count(),1);
      await click(choice);
      assert.equal(await p.inputValue("#roundGoal"),"strength");
      assert.match(await p.innerText(choice),/More Consistent Starts/);
      await click("#filterDone");
    }
    await p.waitForSelector(".tune-swap,.round-empty .round-restart");await fit();
    await click("#tuneView .round-restart");
    assert.equal(await p.inputValue("#roundGoal"),"strength");
    await click("#goalHelp summary");
    assert.match(await p.innerText("#goalHelp"),/first 10 cards before mulligans/i);
    assert.match(await p.innerText("#goalHelp"),/no power floor or ceiling/i);
    await click("#filterSheetClose");
    assert.equal(await p.isVisible(".tune-swap"),extra,"expected a controlled upgrade only in the ramp case");
    if(await p.isVisible(".tune-swap")){
      await click("#tuneView .round-restart");await click("#fShowPrice");
      await p.fill("#roundBudget","0.01");
      await click("#filterDone");
      await p.waitForSelector(".round-empty .round-restart");
      assert.equal(await p.isVisible(".tune-swap"),false);
      await click("#tuneView .round-restart");await click("#fShowPrice");
      assert.equal(+await p.inputValue("#roundBudget"),0.01);
      await p.fill("#roundBudget","");
      await click("#filterDone");
      const after=await preview(start);
      assert.doesNotMatch(await p.innerText(".trade-lines"),/check the full rules/i);
      const cut=await p.locator(".tune-pair .glow-card").first().getAttribute("aria-label");
      assert.notEqual(cut,"Sidar Kondo of Jamuraa");
      assert.ok(after[1]>start[1]&&after[0]>start[0],"early access goal offered no improvement");
      console.log(width,scenario,"early access",start,"to",after,cut);
      await click(".tune-swap");assert.deepEqual(await score(),after);
      await mode("Tune");await click("#tuneView .undo-pair");
    }else{
      assert.equal(await p.locator("#swapImpact,.round-retry").count(),0);
      assert.match(await p.innerText("#tuneView"),/No Match for More Consistent Starts/);
      await click("#tuneView .round-restart");await click('#filterSheet[open] [data-goal=""]');
      assert.equal(await p.inputValue("#roundGoal"),"");
      await click("#filterDone");
      await p.waitForSelector(".tune-swap,.round-empty .round-restart");
      if(!extra||await p.isVisible(".tune-swap"))await preview(start);
      console.log(width,scenario,"early access abstention and goal recovery");
    }
    assert.deepEqual(await score(),start);
  }
  try{
    const res=await p.goto(url,{waitUntil:"domcontentloaded"});
    assert.equal(res.status(),200);
    await p.fill("#exportText",over?original+picks.map(c=>"\n1 "+c.name).join(""):mana?sparseList:extra?mixedList:original+(scenario==="unresolved"?"\n1 Missing Example Card":""));
    await click("#loadBtn");await loaded();
    if(over){
      await score(108,false);await screenshot("over");
      assert.doesNotMatch(await p.innerText("#deckFitBody"),/\d+% to draw a finisher|wins with/i);
      console.log(width,"108 cards, no stale score or finish claims");
    }else if(mana){
      await score();
      assert.equal(await p.locator(".score-step").count(),2);
      const check=p.getByRole("button",{name:/Check mana/});
      assert.equal(await check.count(),1);
      if(mobile)await check.tap();else await check.click();
      await p.waitForSelector("#drawSources[open]");
      assert.ok(await p.locator("#drawSources > summary").evaluate(el=>el===document.activeElement));
      await total(100);await fit();
    }else if(scenario==="unresolved"){
      await incomplete(100);
      assert.match(await p.innerText("#tuneView"),/resolve|missing/i);
    }else if(extra){
      await goal(await score());
    }else if(scenario==="long"){
      let current=await score(),prior,edits=0;
      for(;edits<14;edits++){
        // The restart control is also available while the feed loads. This
        // fixture has 14 real pairs, so let preview wait for each Swap button.
        await mode("Tune");
        prior=current;
        current=await preview(prior);await click(".tune-swap");
        assert.deepEqual(await score(),current,"edit "+(edits+1));
      }
      assert.equal(edits,14);
      await p.reload({waitUntil:"domcontentloaded"});await loaded();
      assert.deepEqual(await score(),current);
      await mode("Tune");await click("#tuneView .undo-pair");
      assert.deepEqual(await score(),prior);
      console.log(width,edits,"previewed edits, reload and last undo");
    }else{
      const start=await score();
      await screenshot("analysis");
      await p.locator("#stPower").evaluate(el=>el.scrollIntoView({block:"center"}));
      await screenshot("access");
      const sample=p.locator("#engineExamples button").first();
      const expected=(await sample.getAttribute("aria-label")).slice(5);
      assert.ok(await sample.evaluate(el=>el.clientWidth>=44&&el.clientHeight>=44));
      if(mobile)await sample.tap();else await sample.click();
      assert.equal(await p.innerText("#cardViewName"),expected);
      await click("#cardViewClose");
      await total(100);
      const step=p.locator(".score-step");
      assert.equal(await step.count(),1);
      assert.match(await step.textContent(),/Protection.*1 of 5 for full points/);
      assert.match(await p.innerText(".dk-roles"),/Includes commander.*Goals are guides/i);
      assert.equal(await step.getByRole("button",{name:"Tune for protection"}).count(),1);
      await step.locator("button").evaluate(btn=>btn.scrollIntoView({block:"center"}));
      assert.ok(await step.locator("button").evaluate(btn=>{
        const r=btn.getBoundingClientRect();
        return r.height>=44&&btn.contains(document.elementFromPoint(r.x+r.width/2,r.bottom-2));
      }),"first quality action within reach above navigation");
      await click("#qualityGuide > summary");await fit();
      assert.match(await p.innerText("#qualityGuide .score-head:first-of-type"),/Points/);
      const role=p.locator(".part-cards").filter({hasText:"Protection"});
      assert.match(await role.locator("summary").textContent(),/1 of 5 cards \u00b7 4 short/);
      assert.equal(await role.locator("strong").textContent(),"4/20");
      assert.match(await role.locator("summary").ariaSnapshot(),/4 of 20 points/);
      assert.match(await p.innerText("#qualityGuide"),/met goal of 10/);
      for(const detail of [role,p.locator(".power-cards").first()]){
        const summary=detail.locator("summary");await summary.scrollIntoViewIfNeeded();await p.waitForTimeout(550);
        if(mobile)await summary.tap();else await summary.click();
        assert.ok(await detail.locator("p").isVisible()&&(await detail.locator("p").innerText()).length>0,"supporting card names");
        await fit();
      }
      assert.ok(await p.locator(".score-guide button,.score-guide summary").evaluateAll(els=>
        els.every(el=>el.getBoundingClientRect().height>=44)),"small analysis control");
      await click("#qualityGuide > summary");
      await side("#sideTabDeck");await p.fill("#deckSearch","Ransom Note");
      await click("#deckEditor .cut");await incomplete(99);
      await side("#sideTabDeck");await click("#deckEditor .restore");
      assert.deepEqual(await score(),start);
      await mode("Add");await click("#actions [data-choice=add]");await incomplete(101);
      await mode("Add");await click("#undoBtn");assert.deepEqual(await score(),start);
      await mode("Tune");
      const after=await preview(start);
      await p.locator("#swapImpact > summary").evaluate(el=>el.scrollIntoView({block:"center"}));
      await screenshot("preview");await p.waitForTimeout(550);
      await click("#swapImpact > summary");
      assert.match(await p.innerText("#swapImpact"),/first 10 cards before mulligans/i);
      await click("#swapImpact > summary");
      assert.equal(await p.locator(".tune-pair .glow-card").last().getAttribute("aria-label"),yarus.name);
      await click(".tune-swap");assert.deepEqual(await score(),after);
      await p.emulateMedia({colorScheme:light?"dark":"light"});
      await p.reload({waitUntil:"domcontentloaded"});await loaded();
      assert.deepEqual(await score(),after);
      await mode("Tune");await click("#tuneView .undo-pair");
      assert.deepEqual(await score(),start);
      await mode("Tune");await preview(start);
      await goal(start);
      await click(".score-step button");await p.waitForSelector("#tuneView .round-restart");
      await click("#tuneView .round-restart");
      assert.equal(await p.inputValue("#roundGoal"),"protection");
      await click("#filterSheetClose");
      assert.deepEqual(await score(),start,"reviewing a goal leaves deck intact");
      console.log(width,"99/101, preview",start,"to",after,"reload, undo and early access goal passed");
    }
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error(width,scenario,errors,(await p.innerText("body")).slice(-680));throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [w,h] of apple?[[320,568],[390,844]]:[[1363,936]]){
      await journey(browser,w,h,"ordinary");
      await journey(browser,w,h,"over");
      if(w!==320)await journey(browser,w,h,"ramp");
      if(w!==390)await journey(browser,w,h,"mana");
      if(!apple)await journey(browser,w,h,"unresolved");
      if(w!==390)await journey(browser,w,h,"long");
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
