// Stock Kaust fixture and real card rules. Limit the recommendation feed, never the swap engine.
"use strict";
const {chromium,webkit,devices}=require("playwright");
const assert=require("node:assert/strict");
const oracle=require("./fixtures/tune-oracle.json");
const stock=require("./fixtures/manafold_precons_c80.json").decks.find(d=>d.name==="Deadly Disguise").cards;
const names=["Yarus, Roar of the Old Gods","Radagast of Rhosgobel","Pyrotechnic Performer","Garruk's Uprising","War Room","Unyielding Gatekeeper","Essence of Antiquity"];
const stockCards=stock.map(({card})=>({...card,power:oracle.power[card.name]}));
const all=stockCards.concat(names.map(n=>oracle.cards[n])).map(c=>({...c,prices:{usd:"1.25"}}));
const url=process.argv[2]||"http://localhost:8524/", apple=process.argv[3]==="webkit";
const errors=[];
async function run(browser,w,h,options,goal=""){
  const mobile=w<900;
  const ctx=await browser.newContext({...(apple?devices["iPhone 13"]:{}),viewport:{width:w,height:h},
    colorScheme:w===320?"light":"dark",deviceScaleFactor:1,hasTouch:mobile,isMobile:mobile,reducedMotion:"reduce",serviceWorkers:"block"});
  const picks=options.map(i=>all.find(x=>x.name===names[i]));
  const feed=picks.map((c,i)=>({id:c.id,name:c.name,num_decks:30-i,potential_decks:100,synergy:.1}));
  await ctx.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:feed}]}}}}));
  await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
  await ctx.route("https://api.scryfall.com/**",r=>{
    const ids=r.request().postDataJSON()?.identifiers;
    const data=ids?ids.map(x=>all.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0])).filter(Boolean):picks;
    return r.fulfill({json:{data,has_more:false}});
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(15000);
  const click=s=>mobile?p.tap(s):p.click(s);
  try {
    await p.goto(url);
    const reviewed=new Set();
    await require("./kaust-sample")(p);
    await click("#sampleBtn");
    await p.waitForSelector("#tuneView .tune-swap");
    assert.equal(await p.isVisible("#filterSheet"),false);
    assert.deepEqual(await p.locator("#tuneView .tune-actions button").evaluateAll(buttons=>buttons.map(b=>b.firstChild.textContent)),
      ["Keep Card","Skip","Swap"]);
    assert.equal(await p.isVisible("#tuneView .round-finish"),false);
    if(goal){
      await click("#tuneView .round-restart");
      await click('#filterSheet[open] [data-goal="'+goal+'"]');
      assert.equal(await p.inputValue("#roundGoal"),goal);
      await click("#filterDone");
      await p.waitForSelector("#filterSheet",{state:"hidden"});
    }
    for(let i=0;i<=options.length;i++){
      await p.waitForSelector(".tune-swap,.round-empty:has(.round-restart):not(:has(.round-retry)):is(:has-text(\"No More Swap Suggestions\"),:has-text(\"No Swap Ideas Match This Filter\"))");
      const [inc,out]=await p.locator(".tune-pair .glow-card").evaluateAll(bs=>bs.map(b=>b.getAttribute("aria-label")));
      if(!inc){
        const body=await p.innerText("#tuneView");
        assert.doesNotMatch(body,/No more comparisons|[0-9]+ of 5/);
        assert.ok(reviewed.size>0,body);
        if(goal)assert.equal(await p.locator(".round-browse").count(),1);
        break;
      }
      const text=await p.innerText("#tuneView");
      assert.equal(await p.innerText("#swapImpact > summary"),"Compare Changes");
      const fit=await p.evaluate(()=>{
        const swap=document.querySelector(".tune-swap").getBoundingClientRect();
        return [Math.round(swap.bottom),document.querySelector("#tabBar").getBoundingClientRect().top||innerHeight,document.documentElement.scrollWidth<=innerWidth+1];
      });
      assert.ok(fit[2],"horizontal overflow");
      assert.ok(fit[0]<=fit[1],out+" vs "+inc+" hides Swap "+fit);
      if(mobile&&i===0){
        // Content below the first screen may pass under the fixed tabs while scrolling,
        // but at the document's scroll limit Compare Changes and the rest of Tune must clear them.
        const end=await p.evaluate(async()=>{
          window.scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"});
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          const bar=document.querySelector("#tabBar").getBoundingClientRect().top;
          const node=document.querySelector("#swapImpact > summary"),r=node.getBoundingClientRect();
          const x=r.left+r.width/2;
          const result={bar,view:document.querySelector("#tuneView").getBoundingClientRect().bottom,
            top:r.top,bottom:r.bottom,height:r.height,
            clear:[r.top+2,(r.top+r.bottom)/2,r.bottom-2].every(y=>node.contains(document.elementFromPoint(x,y)))};
          window.scrollTo({top:0,behavior:"instant"});
          return result;
        });
        assert.ok(end.height>=44&&end.clear&&end.bottom<=end.bar&&end.view<=end.bar,w+"x"+h+" Tune end under tabs "+JSON.stringify(end));
      }
      assert.doesNotMatch(text,/same job|stronger|fewer links|\{[^}]+\}|[0-9]+ of 5/i);
      assert.ok(!reviewed.has(inc));
      reviewed.add(inc);
      assert.notEqual(out,"Sidar Kondo of Jamuraa");
      assert.notEqual(out,"Trail of Mystery");
      if(inc===names[0]){
        assert.match(text,/haste.*face-down/);
        await click("#swapImpact > summary");
        await p.waitForSelector("#swapImpact[open] .swap-more-info");
        assert.equal(await p.locator(".tune-cost").last().innerText(),"Printed Mana Cost: 2 generic + red + green");
        assert.match(await p.innerText(".swap-more-info"),/still be face down/);
        await click("#swapImpact > summary");
      }
      if(inc===names[1])assert.match(text,/first creature.*flash.*2 generic less/);
      if(inc===names[2])assert.match(text,/face up.*power to each opponent/);
      if(inc===names[3]){
        assert.notEqual(out,"Beast Whisperer");
        assert.match(text,/trample/);
        await click("#swapImpact > summary");
        assert.match(await p.innerText(".swap-more-info"),/Turning a creature face up is not an entry/);
        await click("#swapImpact > summary");
      }
      if(inc===names[4]){
        assert.notEqual(goal,"draw");
        assert.notEqual(out,"Sacred Peaks");
      }
      if(inc===names[5]&&out==="Boltbender")assert.match(text,/Turn face up to change targets.*\nIn\n.*\nTurn face up to exile another nonland/);
      if(inc===names[6])assert.match(text,/untap.*hexproof/);
      if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+w+"-"+options[0]+"-"+i+".png"});
      if(inc===names[0]||inc===names[5])await click(".tune-swap");
      else await click(".tune-pass");
      assert.equal(Number(await p.textContent("#deckTotal")),100);
    }
    if(options[0]===0)assert.ok(reviewed.has(names[0]));
    if(options[0]===5)assert.ok(reviewed.has(names[5]));
    console.log(w,goal||"all","verified",Array.from(reviewed).join(" / "));
  } finally {await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try {
    for(const [w,h] of (apple?[[320,568],[390,844]]:[[1363,936],[320,568]])){
      await run(browser,w,h,[0,1,2,3,4]);
      await run(browser,w,h,[3,4],"draw");
      await run(browser,w,h,[5,6]);
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
