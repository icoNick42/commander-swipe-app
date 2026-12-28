// node tests/starter-plan.playwright.js URL [webkit|chromium]
// The search result and the first picks are deterministic. Game logic runs unchanged.
"use strict";
const {chromium,webkit}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const original=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8").trim();
const deck=require("./fixtures/scryfall_deck.json").data;
const picks=require("./fixtures/scryfall_recs.json").data.filter(c=>!deck.some(d=>d.name===c.name)&&
  !c.type_line.includes("Land")&&c.color_identity.every(k=>k==="R")).slice(0,10);
// FDN 204, https://scryfall.com/card/fdn/204/krenko-mob-boss
const boss={name:"Krenko, Mob Boss",id:"824b2d73-2151-4e5e-9f05-8f63e2bdcaa9",type_line:"Legendary Creature - Goblin Warrior",
  mana_cost:"{2}{R}{R}",cmc:4,oracle_text:"{T}: Create X 1/1 red Goblin creature tokens, where X is the number of Goblins you control.",
  color_identity:["R"],legalities:{commander:"legal"},keywords:[]};
// J25 572, https://scryfall.com/card/j25/572/krenko-tin-street-kingpin
const kingpin={...boss,name:"Krenko, Tin Street Kingpin",id:"0c7d8714-a0ef-4ae8-909b-60f3319c646c",
  type_line:"Legendary Creature - Goblin",mana_cost:"{2}{R}",cmc:3,
  oracle_text:"Whenever Krenko attacks, put a +1/+1 counter on it, then create a number of 1/1 red Goblin creature tokens equal to Krenko's power."};
const url=process.argv[2],apple=process.argv[3]==="webkit";
async function run(browser,width,height,mode){
  const mobile=width<900,errors=[];
  const ctx=await browser.newContext({viewport:{width,height},colorScheme:mobile?"dark":"light",
    isMobile:mobile,hasTouch:mobile,reducedMotion:"reduce",serviceWorkers:"block"});
  const commander=mode==="custom"?kingpin:mode==="control"?{...boss,name:"Test Commander",oracle_text:"Whenever Test Commander attacks, defending player creates two 1/1 red Goblin creature tokens."}:boss;
  const cards=[commander,...deck,...picks],cardviews=picks.map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:.05}));
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(url)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0]||
        (x.set&&x.set===c.set&&x.collector_number===c.collector_number))).filter(Boolean):
        u.searchParams.get("q")?.includes("is:commander")?[commander]:picks;
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io")return r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',contentType:"image/svg+xml"});
    errors.push(u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(11000);
  const click=async s=>{
    const loc=p.locator(s);
    if(mobile && await p.locator("#planSheet[open]").count()){
      // Model a real finger scrolling the sheet before tapping an offscreen item.
      // WebKit's immediate synthetic tap after an automatic dialog scroll can
      // miss a moving target; verify a steady visible hit point first.
      await loc.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const hit=await loc.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
      assert.ok(hit,"plan tap hit point covered: "+s);
    }
    return mobile?loc.tap():loc.click();
  };
  const plan=()=>p.evaluate(n=>{
    if(localStorage.getItem("cs:"+CS.planKey(n))!==null)throw Error("Commander-wide write");
    const keys=Object.keys(localStorage).filter(k=>k.startsWith("cs:deckPlan:"));
    if(!keys.length)return null;
    const record=JSON.parse(localStorage.getItem(keys[0]));
    const [id,team]=JSON.parse(record.revision);
    if(keys.length!==1||record.v!==1||team[0]!==CS.nameKey(n)||!localStorage.getItem("cs:"+CS.buildKey(id))||
       keys[0]!=="cs:deckPlan:"+id+":"+CS.hash(record.revision))throw Error("Wrong goal owner");
    return record.answer;
  },commander.name);
  const total=async n=>assert.equal(+(await p.textContent("#deckTotal")),n);
  // The plan is optional. It opens from Your Deck, never in the card's place.
  const openPlan=async()=>{
    if(mobile)await click("#tabDeck");
    await click('[data-side="analysis"]');await click("#planChangeBtn");await p.waitForSelector("#planSheet[open] #planAsk");
  };
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    if(mode==="full" || mode==="partial"){
      const full=mode==="full"; const raw=full?original:original.split(/\r?\n/).slice(0,-1).join("\n");
      await p.fill("#exportText",raw);await click("#loadBtn");
      await p.waitForSelector("#stage .card");const initial=+(await p.textContent("#deckTotal"));assert.ok(full?initial===100:initial<100);
      assert.equal(await p.locator("#planAsk").count(),0);
      await openPlan();
      assert.ok(await p.isVisible("#planAsk [data-run]"));
      assert.ok(await p.isVisible("#planAsk [data-win]"));
      assert.equal(await p.locator(".starter-plan").count(),0);
      const records=()=>p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("cs:deckPlan:")).map(k=>[k,JSON.parse(localStorage.getItem(k))]));
      const fit=async()=>{
        const bad=await p.evaluate(()=>[...document.querySelectorAll("#planAsk,#planAsk button,#planAsk select")].filter(el=>{
          const r=el.getBoundingClientRect();
          return r.width&&(r.left<0||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+1);
        }).map(el=>el.id||el.textContent));
        assert.deepEqual(bad,[]);
      };
      const noNotes=async()=>{
        assert.equal(await p.locator("#planAsk textarea,#ownPlanNotes").count(),0);
        assert.doesNotMatch(await p.innerText("#planAsk"),/missing themes|your win approach|save notes/i);
      };
      await noNotes();await fit();
      assert.equal((await records()).length,0);
      if(process.env.VIEWS)await p.locator("#planSheet").screenshot({path:process.env.VIEWS+"/initial-"+width+"-"+mode+".png"});
      // All recognized themes/wins remain discoverable at the cap; no new keys.
      const options=await p.evaluate(()=>({
        runs:[...document.querySelectorAll("#planAsk [data-run]")].map(e=>e.dataset.run||e.value).filter(Boolean).sort(),
        wins:[...document.querySelectorAll("#planAsk [data-win]")].map(e=>e.dataset.win).filter(Boolean).sort(),
        knownRuns:CS.PLAN_RUNS.slice().sort(), knownWins:CS.PLAN_WINS.slice().sort()
      }));
      assert.deepEqual(options.runs,options.knownRuns);
      assert.deepEqual(options.wins,options.knownWins);
      const selected=p.locator('#planAsk [data-run][data-state="selected"]');
      while(await selected.count())await selected.first().click();
      const selectedWins=p.locator('#planAsk [data-win][data-state="selected"]');
      while(await selectedWins.count())await selectedWins.first().click();
      await click('#planAsk [data-run="artifacts"]');
      await click('#planAsk [data-run="combats"]');
      assert.equal(await p.locator("#planMoreAdd,#planMore").count(),0);
      await click("#planMoreThemes");await p.waitForSelector("#planMoreThemes[aria-expanded=true]");
      assert.equal((await records()).length,0);
      await click('#planAsk [data-run="enchantments"]');
      await p.waitForSelector('#planAsk [data-run="enchantments"][data-state=selected]');
      await click("#planMoreThemes");await p.waitForSelector("#planMoreThemes[aria-expanded=false]");
      assert.ok(await p.isVisible('#planAsk [data-run="enchantments"]'));
      await click('#planAsk [data-win="drain"]');await click('#planAsk [data-win="aggro"]');
      assert.equal(await selected.count(),3);
      assert.equal(await selectedWins.count(),2);
      assert.equal(await p.locator('[data-state="off"]').count(),0);
      assert.match(await p.locator("#planAsk legend").first().innerText(),/3 Selected/i);
      assert.equal(await p.isDisabled('#planAsk [data-run="blink"]'),false);
      assert.match(await p.locator('#planAsk [data-win="drain"]').innerText(),/Drain or Direct Damage/);
      assert.match(await p.locator('#planAsk [data-run="combats"]').innerText(),/Extra Combats/);
      assert.match(await p.locator('#planAsk [data-run="pillowfort"]').innerText(),/Pillow Fort/);
      assert.match(await p.locator('#planAsk [data-run="stax"]').innerText(),/Stax/);
      await fit();
      if(process.env.VIEWS)await p.locator("#planSheet").screenshot({path:process.env.VIEWS+"/selected-"+width+"-"+mode+".png"});
      await click("#planUseBtn");await total(initial);await p.waitForSelector("#planSheet",{state:"hidden"});
      let saved=(await records())[0];assert.ok(saved);
      assert.equal(saved[1].answer.v,2);
      assert.deepEqual(saved[1].answer.runs.slice().sort(),["artifacts","combats","enchantments"]);
      assert.deepEqual(saved[1].answer.wins.slice().sort(),["aggro","drain"]);assert.deepEqual(saved[1].answer.off,[]);
      assert.equal(Object.hasOwn(saved[1],"notes"),false);
      await p.reload({waitUntil:"networkidle"});await p.waitForSelector("#stage .card");await total(initial);
      await openPlan();await noNotes();await fit();assert.equal(await selected.count(),3);assert.equal(await selectedWins.count(),2);
      const snap=await records();
      await click("#planRejectMode");await p.waitForSelector("#planRejectMode[aria-pressed=true]");
      await click('[data-run="aristocrats"]');await p.waitForSelector('[data-run="aristocrats"][data-state=off]');
      await click("#planSkipBtn");assert.deepEqual(await records(),snap);
      await p.locator("#planChangeBtn").click();await p.waitForSelector("#planSheet[open]");
      await click("#planRejectMode");await p.waitForSelector("#planRejectMode[aria-pressed=true]");
      await click('[data-run="aristocrats"]');await p.waitForSelector('[data-run="aristocrats"][data-state=off]');
      await click("#planRejectMode");await p.waitForSelector("#planRejectMode[aria-pressed=false]");
      if(process.env.VIEWS)await p.locator("#planSheet").screenshot({path:process.env.VIEWS+"/excluded-"+width+"-"+mode+".png"});
      await click("#planUseBtn");await p.waitForSelector("#planSheet",{state:"hidden"});
      saved=(await records())[0];assert.deepEqual(saved[1].answer.off,["aristocrats"]);assert.equal(saved[1].answer.runs.length,3);assert.equal(saved[1].answer.wins.length,2);
      // Inject an earlier v1 goal with implicit drops and legacy note data.
      const legacy={themes:"Artifacts and returning creatures",wins:"Attack with tapped tokens"};
      await p.evaluate(({key,legacy})=>{
        const prior=JSON.parse(localStorage.getItem(key));prior.notes=legacy;
        prior.answer=CS.cleanPlanAnswer({v:1,runs:["artifacts","enchantments"],wins:"drain",read:{runs:["go-wide","aristocrats"],wins:"aggro"},updated:1});
        localStorage.setItem(key,JSON.stringify(prior));
      },{key:saved[0],legacy});
      await p.reload({waitUntil:"networkidle"});await p.waitForSelector("#stage .card");await total(initial);
      const v1=await records();assert.equal(v1[0][1].answer.v,1);
      await openPlan();await noNotes();await fit();
      assert.match(await p.innerText(".goal-legacy"),/Older saves.*unchecked choices neutral/i);
      assert.equal(await p.locator('[data-run="artifacts"]').getAttribute("data-state"),"selected");
      assert.equal(await p.locator('[data-run="aristocrats"]').getAttribute("data-state"),"neutral");
      assert.equal(await p.locator('[data-win="aggro"]').getAttribute("data-state"),"neutral");
      assert.equal(await p.locator('[data-state="off"]').count(),0);
      await click("#planSkipBtn");assert.deepEqual(await records(),v1);
      await p.locator("#planChangeBtn").click();await p.waitForSelector("#planSheet[open]");
      await click("#planUseBtn");await p.waitForSelector("#planSheet",{state:"hidden"});
      saved=(await records())[0];assert.equal(saved[1].answer.v,2);assert.deepEqual(saved[1].notes,legacy);
      assert.deepEqual(saved[1].answer.runs.slice().sort(),["artifacts","enchantments"]);
      assert.deepEqual(saved[1].answer.wins,["drain"]);assert.deepEqual(saved[1].answer.off,[]);
      assert.equal(await p.locator("#ownPlanNotes").count(),0);
      if(process.env.VIEWS)await p.locator("#planRow").screenshot({path:process.env.VIEWS+"/goal-"+width+"-"+mode+".png"});
      await p.locator("#planChangeBtn").click();await p.waitForSelector("#planSheet[open]");
      await click("#useDeckRead");await p.waitForSelector("#planSheet",{state:"hidden"});
      saved=(await records())[0];assert.equal(saved[1].answer.skipped,true);assert.deepEqual(saved[1].notes,legacy);
      await total(initial);
    }else{
      await p.fill("#cmdSearch",commander.name);await click("#cmdResults button");await p.waitForTimeout(550);await click("#buildBtn");
      await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");await total(1);
      assert.equal(await p.locator("#planAsk").count(),0);assert.equal(await plan(),null);
      await openPlan();
      const fit=async()=>{
        await p.evaluate(()=>document.fonts.ready);
        const bad=await p.evaluate(()=>[...document.querySelectorAll("#planAsk,#planAsk button,#planAsk select")].filter(el=>{
          const r=el.getBoundingClientRect();
          return r.width&&(r.left<0||r.right>innerWidth+1||r.height<44||el.scrollWidth>el.clientWidth+1);
        }).map(el=>el.id));
        assert.deepEqual(bad,[]);
      };
      assert.equal(await plan(),null);
      assert.ok(await p.isVisible(mode==="control"?"#planAsk.goal-editor":"#planAsk.starter-plan"));
      assert.doesNotMatch(await p.innerText("#planAsk"),/No clear plan|Looks right/i);
      if(process.env.SHOTS)await p.screenshot({path:"starter-"+mode+"-"+width+".png"});
      await fit();
      if(mode==="control"){
        assert.doesNotMatch(await p.innerText("#planUseBtn"),/Go wide/i);
        assert.ok(await p.isDisabled("#planUseBtn"));
        await click("#planSkipBtn");
      }else{
        assert.match(await p.innerText("#planAsk"),mode==="custom"?/Whenever Krenko attacks,.*then create.*Krenko's power/:/Goblin creature tokens.*Goblins you control/);
        assert.match(await p.innerText("#planUseBtn"),/Go wide with tokens/);
        assert.equal(await p.locator("#planAsk [aria-pressed=true]").count(),0);
        // The sheet is modal, so its last button must clear the screen edge rather than the covered tab bar.
        if(mobile)assert.ok(await p.evaluate(()=>{const b=document.querySelector("#planSkipBtn"),r=b.getBoundingClientRect();
          return r.bottom<=innerHeight&&b.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-3));}));
        if(mode==="skip"||mode==="custom"){
          await click("#planOptions");
          await click('[data-run="artifacts"]');await click('[data-run="counters"]');await click('[data-run="combats"]');
          await click('[data-win="aggro"]');await click('[data-win="drain"]');
          assert.equal(await p.locator('[data-run][data-state="selected"]').count(),3);
          assert.equal(await p.locator('[data-win][data-state="selected"]').count(),2);
          await fit();assert.equal(await plan(),null);
          if(process.env.SHOTS)await p.screenshot({path:"options-"+width+".png"});
          if(mode==="skip"){
            await p.reload({waitUntil:"networkidle"});await p.waitForSelector("#stage .card");
            assert.equal(await plan(),null);
            // An abandoned draft is gone, and Cancel records no choice.
            await openPlan();await p.waitForSelector("#planOptions");
            await click("#planSkipBtn");assert.equal(await plan(),null);
          }else{
            await click("#planUseBtn");
            assert.deepEqual((await plan()).runs.slice().sort(),["artifacts","combats","counters"]);assert.deepEqual((await plan()).wins.slice().sort(),["aggro","drain"]);
          }
        }else{
          await click("#planUseBtn");
          assert.deepEqual((await plan()).runs,["go-wide"]);assert.deepEqual((await plan()).wins,[]);
        }
        await p.waitForSelector("#planSheet",{state:"hidden"});
        if(mobile)await click("#tabAdd");
        await p.waitForSelector("#stage .card");
        const stored=await plan();
        await p.reload({waitUntil:"networkidle"});await p.waitForSelector("#stage .card");
        await total(1);assert.deepEqual(await plan(),stored);
        assert.equal(await p.locator("#stage #planAsk").count(),0);
        assert.equal(await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("cs:build:")).length),1);
      }
    }
    assert.deepEqual(errors,[]);
    console.log(width,mode,"passed");
  }catch(e){console.error(errors,(await p.innerText("body")).slice(0,1000));throw e;}
  finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [w,h] of process.env.GAMEPLAN_ONLY?(apple?[[440,956],[320,568]]:[[440,956],[1363,936]]):apple?[[320,568],[390,844]]:[[1363,936]]){
      for(const mode of process.env.GAMEPLAN_ONLY?["full","partial"]:["skip","accept","control","custom","full"])await run(browser,w,h,mode);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
