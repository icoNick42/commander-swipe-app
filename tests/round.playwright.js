// node tests/round.playwright.js <local or Pages URL> [webkit]
// Exercise real deck, goal and swap controls against a finite public-card feed.
"use strict";
const {chromium, webkit, devices}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict");
const CS=require("../core.js");
const decks=require("./fixtures/manafold_precons_c80.json").decks;
const sample=decks.find(d=>d.name==="Deadly Disguise").cards;
const stock=new Set(sample.map(c=>c.card.name));
// Keep the sample's spells and all 37 land slots, using only basics to exercise
// CS.swapSuggestions' separate basic-land pool through the normal import path.
const basicList=sample.filter(x=>!x.card.type_line.includes("Land")).map(x=>x.qty+" "+x.card.name)
  .concat(["13 Plains","12 Mountain","12 Forest"]).join("\n");
const cards=decks.flatMap(d=>d.cards.map(x=>({...x.card,prices:{usd:"1.25"},
  image_uris:{normal:"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>')}})));
const offDeck=[...new Map(cards.filter(c=>!stock.has(c.name)&&!CS.isBasicLand(c.name)&&
  c.color_identity.every(x=>"RGW".includes(x))).map(c=>[c.name,c])).values()];
// The finite stock feed runs out before page two when unsafe land swaps
// are withheld. Widen only the sharing fixture with additional legal spells.
const sharedNames=new Set([...stock,...offDeck.map(x=>x.name)]);
const extended=offDeck.slice();
for(const c of require("./fixtures/scryfall_recs.json").data.concat(require("./fixtures/scryfall_deck.json").data)){
  if(sharedNames.has(c.name)||c.type_line.includes("Land")||c.name.includes("//")||
     !c.color_identity.every(k=>"RGW".includes(k))||c.legalities?.commander==="banned")continue;
  sharedNames.add(c.name);
  const card={...c,image_uris:cards[0].image_uris,prices:{usd:"1.25"}};
  cards.push(card);extended.push(card);
}
const draw=["Howling Mine","Thrill of Possibility"].map(n=>offDeck.find(x=>x.name===n));
const finite=draw.concat(offDeck.filter(c=>!c.type_line.includes("Land")&&!CS.buildRoles(CS.slimCard(c)).draw&&!/library|draw|play.*card|exile.*card/i.test(c.oracle_text)).slice(0,54));
const url=process.argv[2]||"http://127.0.0.1:8623/", apple=process.argv[3]==="webkit";
const errors=[];
async function run(browser,w,h,scenario="round") {
  const fallback=scenario==="fallback";
  const picks=scenario==="png"?extended:scenario==="basics"?offDeck.filter(c=>c.type_line.includes("Land")):finite;
  const phone=w<900;
  const ctx=await answeringContext(browser,{...(apple?devices["iPhone 13"]:{}),viewport:{width:w,height:h},
    colorScheme:w===320?"light":"dark",deviceScaleFactor:1,hasTouch:phone,isMobile:phone,reducedMotion:"reduce",serviceWorkers:"block"});
  let failSearch=fallback;
  const feed=picks.map((c,i)=>({id:c.id,name:c.name,num_decks:i%3?3:30,potential_decks:100,synergy:.1}));
  await ctx.route("https://json.edhrec.com/**",r=>fallback?r.abort():r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:feed}]}}}}));
  await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
  await ctx.route("https://api.scryfall.com/**",r=>{
    const ids=r.request().postDataJSON()?.identifiers;
    if(!ids&&failSearch)return r.abort();
    const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0])).filter(Boolean):picks;
    return r.fulfill({json:{data,has_more:false}});
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?25000:8000);
  const click=s=>phone?p.tap(s):p.click(s);
  const body=()=>p.innerText("#tuneView");
  const names=()=>p.locator(".tune-pair .glow-card").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
  const total=async()=>assert.equal(Number(await p.textContent("#deckTotal")),100);
  const fit=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"layout overflow");
  const filters=async()=>{await click("#tuneView .round-restart");await p.waitForSelector("#filterSheet[open]");};
  const chooseGoal=async key=>{
    await p.waitForTimeout(550); // a player's pace: the sheet has just opened
    await click('#filterSheet[open] [data-goal="'+key+'"]');
    assert.equal(await p.inputValue("#roundGoal"),key);
  };
  const apply=async()=>{await click("#filterDone");await p.waitForSelector("#filterSheet[open]",{state:"hidden"});};
  const spacing=async()=>assert.ok(await p.locator(".round-empty .round-controls button:visible").evaluateAll(bs=>{
    const rs=bs.map(b=>b.getBoundingClientRect());
    return rs.length>=3&&rs.every((r,i)=>r.height>=44&&r.right<=innerWidth+1&&r.left>=-1&&
      rs.slice(i+1).every(s=>s.top>=r.bottom+6||r.top>=s.bottom+6||s.left>=r.right+6||r.left>=s.right+6));
  }),"recovery buttons overlap or are too small");
  try {
    await p.goto(url);
    if(scenario==="basics") {
      await p.fill("#exportText",basicList);await click("#loadBtn");
      await p.waitForSelector("#planSkipBtn,#stage .card");
      if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
      await p.waitForSelector("#stage .card");
      await click(phone?"#tabTune":"#modeTune");
      await p.waitForSelector(".tune-swap");
      const kept=new Set();
      while(await p.locator(".tune-swap").count()) {
        const [out]=await names();
        assert.ok(CS.isBasicLand(out),out);
        assert.ok(!kept.has(out),"Keep offered again: "+out);
        kept.add(out);
        await click(".tune-keep");await total();
      }
      assert.ok(kept.size>=2,"expected more than one basic land match");
      await p.waitForSelector(".round-empty");
      await click(".round-finish");
      assert.match(await body(),new RegExp(kept.size+" kept"));
      console.log(w,"kept basic lands excluded from generated swaps",[...kept]);
      return;
    }
    await require("./kaust-sample")(p);
    await click("#sampleBtn");
    await p.waitForSelector(fallback?".round-retry":".tune-swap");
    assert.equal(await p.locator("#filterSheet[open],.round-start,#roundGoal:visible").count(),0);
    await fit();
    if(scenario==="png") {
      const added=new Set();
      for(let i=0;i<16;i++) {
        await p.waitForSelector(".tune-swap");
        const [out,inc]=await names();assert.ok(!added.has(out)&&!added.has(inc));
        added.add(inc);
        await click(".tune-swap");await total();
      }
      await click(".round-finish");
      assert.match(await body(),/16 active swaps/);
      await click(".round-share summary");
      assert.equal(await p.locator("select[aria-label='Image page'] option").count(),2);
      assert.equal((await p.inputValue("textarea[aria-label='Share preview']")).split("Out: ").length,17);
      await fit();
      for(const [offset,n] of [[0,15],[15,1]]) {
        await p.selectOption("select[aria-label='Image page']",String(offset));
        const d=p.waitForEvent("download");
        await click(".round-image");
        const file=await d, data=require("node:fs").readFileSync(await file.path());
        assert.equal(file.suggestedFilename(),"commander-swaps-"+(offset/15+1)+".png");
        assert.equal(data.readUInt32BE(16),1080);
        assert.equal(data.readUInt32BE(20),358+n*166);
      }
      await click("#tuneView .undo-pair");await total();
      assert.match(await body(),/15 active swaps/);
      assert.equal(await p.locator("select[aria-label='Image page'] option").count(),0);
      console.log(w,"16 full swaps, paged PNG, paired undo passed");
      return;
    }
    if(fallback) {
      assert.equal(await p.locator(".tune-swap").count(),0);
      failSearch=false;
      await click(".round-retry");
      await p.waitForSelector(".tune-swap");
      assert.equal(await p.locator(".round-retry").count(),0);
      await total();await fit();
      console.log(w,"only failed fallback is retried, successful Scryfall cards become available");
      return;
    }
    await filters();await chooseGoal("draw");await click("#fShowPrice");
    await p.fill("#roundBudget","10");await apply();
    const seen=new Set(),added=new Set();
    for(let i=0;i<2;i++){
      await p.waitForSelector(".tune-swap");
      const [out,inc]=await names();
      assert.ok(draw.some(c=>c.name===inc),inc);
      assert.ok(!seen.has(inc)&&!added.has(out));
      seen.add(inc);added.add(inc);
      await click(".tune-swap");await total();
    }
    await p.waitForSelector(".round-empty");
    assert.match(await body(),/Draw/i);
    assert.equal(await p.locator(".round-retry").count(),0);
    await fit();await spacing();
    await filters();
    assert.equal(await p.inputValue("#roundGoal"),"draw");
    await click("#fShowPrice");
    assert.equal(+await p.inputValue("#roundBudget"),10);
    await p.fill("#roundBudget","2.49");await click("#filterDone");
    await p.waitForSelector("#filterSheet[open] #fError:not(:empty)");
    await p.fill("#roundBudget","10");await click("#fShowDiscover");
    await chooseGoal("");await apply();
    for(let i=2;i<8;i++) {
      await p.waitForSelector(".tune-swap");
      const [out,inc]=await names();assert.ok(!added.has(out)&&!seen.has(inc));
      seen.add(inc);
      await click(i===2?".tune-keep":".tune-pass");
    }
    await p.waitForSelector(".tune-swap");await fit();
    assert.ok(await p.isVisible(".round-finish"));
    assert.match(await body(),/\$7\.50 left/);
    assert.equal(await p.locator("#roundRecap,.round-track").count(),0);
    const next=await names();
    await click(".round-finish");
    assert.match(await body(),/8 reviewed/);
    assert.match(await body(),/2 active swaps/);assert.match(await body(),/\$2\.50 of \$10\.00/);
    await click(".round-resume");assert.deepEqual(await names(),next);
    await filters();await chooseGoal("draw");await apply();
    await spacing();await click("#tuneView .undo-pair");await total();
    assert.equal((await names())[1],draw.find(x=>x.name!==[...added][0]).name);
    await click(".tune-pass");
    await click(".round-finish");assert.match(await body(),/1 active swap/);
    assert.match(await body(),/\$1\.25 of \$10\.00/);
    await p.getByRole("button",{name:/^New Round$/i}).click();
    await p.waitForSelector(".tune-swap");
    await filters();assert.equal(await p.inputValue("#roundGoal"),"");
    await chooseGoal("draw");await apply();
    await p.waitForSelector(".round-empty");await spacing();
    await click(".round-revisit");
    assert.equal((await names())[1],[...added][1]);
    await click(".tune-swap");await total();
    await click(".round-browse");
    assert.ok(!added.has((await names())[0])&&!seen.has((await names())[1]));
    await filters();await click("#fShowPrice");await p.fill("#fPrice","1.24");await apply();
    await p.waitForSelector(".round-empty");
    assert.match(await body(),/filter/i);await fit();await spacing();
    await filters();await click("#fShowPrice");await p.fill("#fPrice","");await apply();
    await p.waitForSelector(".tune-swap");
    assert.ok(!added.has((await names())[0])&&!seen.has((await names())[1]));
    await total();
    console.log(w,"Draw exhausted, goals, 8 reviews, active swaps, budget, recap, resume, undo, new round, passes, filters, spacing passed");
  } catch(e) {
    console.error(w,(await p.innerText("body")).slice(0,900),errors);
    throw e;
  } finally {await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{
    const sizes=apple?[[320,568],[390,844]]:[[1363,936],[320,568],[390,844]];
    for(const scenario of ["basics","png","fallback"])await run(browser,...sizes[0],scenario);
    for(const size of sizes)await run(browser,...size);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
