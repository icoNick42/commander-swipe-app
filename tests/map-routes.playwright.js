// node tests/map-routes.playwright.js <app URL> [webkit|chromium]
// Public cards only. Each browser context starts blank and external feeds are intercepted.
"use strict";
const {chromium,webkit,devices}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict");
const decks=require("./fixtures/manafold_precons_c80.json").decks;
const wins=require("./fixtures/map-victory.json").cards;
const wilhelt=require("./fixtures/scryfall_2026-11-23_decks.json").wilhelt[0];
const list=d=>d.cards.map(c=>c.qty+" "+c.card.name).join("\n");
const sidar="Sidar Kondo of Jamuraa",oracle="Thassa's Oracle",consult="Demonic Consultation";
const life=["Exquisite Blood","Sanguine Bond","Gray Merchant of Asphodel"];
const winList=["1 "+wilhelt.name,"1 "+oracle,"1 "+consult,...life.map(s=>"1 "+s),"49 Island","45 Swamp"].join("\n");
const cards=decks.flatMap(d=>d.cards.map(c=>c.card)).concat(
  {...wilhelt,layout:"normal"},
  ...[[oracle,"U",2],[consult,"B",1],...life.map(n=>[n,"B",5])].map(([name,color,cmc])=>({
    ...wins.find(c=>c.name===name),color_identity:[color],cmc,keywords:[]
  }))
).map(c=>({...c,oracle_id:c.oracle_id||c.id,legalities:{commander:"legal"}}));
const picks=cards.filter(c=>!c.type_line.includes("Land")&&c.color_identity.every(x=>"RGW".includes(x))).slice(0,20);
const cardviews=picks.map(c=>({name:c.name,id:c.id,num_decks:30,potential_decks:100,synergy:0.1}));
const url=process.argv[2]||"http://127.0.0.1:8574/",base=new URL(".",url).href,apple=process.argv[3]==="webkit";
async function journey(browser,width,height,colorScheme){
  const mobile=width<900,errors=[],requests=[];
  const ctx=await answeringContext(browser,{...(apple?devices["iPhone 13"]:{}),viewport:{width,height},
    deviceScaleFactor:1,colorScheme,isMobile:mobile,hasTouch:mobile,serviceWorkers:"block",
    reducedMotion:colorScheme==="light"?"reduce":"no-preference"});
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=(ids||[]).map(x=>cards.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean);
      return r.fulfill({json:{data:ids?data:picks,has_more:false}});
    }
    if(u.hostname==="json.edhrec.com")
      return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    errors.push("Unexpected host "+u.hostname+u.pathname);return r.abort();
  });
  const p=await ctx.newPage();
  p.setDefaultTimeout(url.startsWith("https:")?30000:7500);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>requests.push(new URL(r.url()).pathname));
  const tap=s=>mobile?p.tap(s):p.click(s);
  const shot=async tag=>{if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+"/"+width+"-"+colorScheme+"-"+tag+".png"});};
  const total=async n=>assert.equal(Number(await p.innerText("#deckTotal")),n);
  const deck=async()=>{if(mobile)await tap("#tabDeck");await tap("#sideTabDeck");};
  const load=async(text,next)=>{
    if(next){
      await tap("#deckBtn");await tap("#newDeckSheetBtn");await p.waitForSelector("#setup");
      await tap('#setupNav [aria-controls="importHead"]');
    }
    await p.fill("#exportText",text);await tap("#loadBtn");await p.waitForSelector("#app");
    if(await p.isVisible("#planSkipBtn"))await tap("#planSkipBtn");
    await deck();await total(100);
  };
  const fit=async()=>{
    const problems=await p.locator("#synergyMap").evaluate(d=>{
      const bad=[],box=d.getBoundingClientRect();
      if(box.left < -1||box.right>innerWidth+1||box.top < -1||box.bottom>innerHeight+1||
        d.scrollWidth>d.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1)bad.push("viewport");
      for(const node of d.querySelectorAll("button,select,summary")){
        const r=node.getBoundingClientRect();
        if(r.width&&r.height&&(r.width<44||r.height<44||r.left<box.left-1||r.right>box.right+1))
          bad.push([node.id||node.textContent.slice(0,30),r.width,r.height,r.left,r.right]);
      }
      return bad;
    });
    assert.deepEqual(problems,[]);
  };
  const saved=()=>p.evaluate(()=>JSON.stringify([Object.entries(localStorage).sort(),Object.entries(sessionStorage).sort()]));
  const visit=async(fn,count=100)=>{
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const before=await saved();
    await p.evaluate(()=>{
      const frame=document.createElement("iframe");frame.id="storage-probe";frame.hidden=true;
      document.body.append(frame);window.changes=[];
      frame.contentWindow.addEventListener("storage",e=>window.changes.push(e.key));
    });
    await ctx.setOffline(true);
    const start=requests.length;
    await tap("#openMap");await p.waitForSelector("#synergyMap[open]");await fit();
    await fn();await fit();
    if(mobile)await tap("#mapClose");else await p.keyboard.press("Escape");
    await p.waitForFunction(()=>document.activeElement.id==="openMap");
    assert.deepEqual(requests.slice(start),[]);
    assert.deepEqual(await p.evaluate(()=>{document.getElementById("storage-probe").remove();return window.changes;}),[]);
    assert.ok(await saved()===before,"map changed stored data");
    await ctx.setOffline(false);await total(count);assert.deepEqual(errors,[]);
  };
  const edit=async undo=>{
    await tap("#cardsListBtn");
    await p.fill("#deckSearch",sidar);await tap(undo?"#deckEditor .restore":"#deckEditor .cut");
    await total(undo?100:99);
    await p.fill("#deckSearch","");await tap("#cardsGalleryBtn");
  };
  const links=p.locator("#mapLinks .map-node:visible"),steps=p.locator("#pathSteps details");
  const selected=async id=>assert.equal(await p.getAttribute(id,"aria-pressed"),"true");
  const mode=async id=>{await tap(id);await selected(id);await fit();};
  const route=async(id,proof,count=3)=>{
    const ids=await p.locator("#pathPick option").evaluateAll(opts=>opts.map(x=>x.value));
    assert.ok(ids.includes(id),id+" missing: "+ids);
    if(await p.inputValue("#pathPick")!==id){
      await p.locator("#pathPick").scrollIntoViewIfNeeded();
      await p.selectOption("#pathPick",id);
    }
    await fit();
    assert.equal(await steps.count(),count);
    assert.equal(await p.locator("#pathView .path-risk p:visible").count(),1);
    assert.equal(await p.locator("#pathView .path-need:visible").count(),1);
    assert.doesNotMatch(await p.innerText("#pathProof"),/guaranteed win|will win|always win|\{[WUBRGT]\}/i);
    await shot(id);
    for(let i=0;i<count;i++){
      const step=steps.nth(i),summary=step.locator("summary");
      if(mobile)await summary.tap();else await summary.press("Enter");
      const quote=step.locator("blockquote");
      assert.equal(await quote.isVisible(),true);
      assert.equal(await quote.locator("strong").innerText(),await summary.locator("b").innerText());
      assert.ok((await step.locator(".path-loss").innerText()).length>10);
    }
    assert.match((await steps.locator("blockquote").allInnerTexts()).join(" "),proof);
    await fit();
  };
  const pairs=async leader=>{
    await selected("#mapHome");
    assert.ok((await p.innerText("#mapLeader")).includes(leader));
    assert.ok((await p.locator(".map-effect").count())>=2);
    await tap("#mapLeader");await selected("#mapPairs");assert.equal(await p.innerText("#mapCenter"),leader);
    assert.ok(await links.count());
    const names=await links.allTextContents();
    await tap("#mapZoom");await tap("#mapFit");await fit();
    assert.deepEqual(await links.allTextContents(),names);
  };
  const kaust=async()=>{
    await shot("graph");
    await mode("#mapRoutes");await route("evade-turn",/without flying or reach/);
    const first=p.locator("#pathSteps li").first(),options=first.locator("select");
    const alt=await options.locator("option").nth(1).textContent();
    await options.scrollIntoViewIfNeeded();await options.selectOption({index:1});
    await first.locator("summary").scrollIntoViewIfNeeded();
    assert.equal(await first.locator("summary b").innerText(),alt);
    assert.equal(await first.locator("blockquote strong").innerText(),alt);
    await shot("alternative");await route("double-turn",/triggers an additional time/);
    await mode("#mapConflicts");
    const choice=p.locator("#pathPick option").filter({hasText:"Duskana"}).first();
    const value=await choice.getAttribute("value");
    if(await p.inputValue("#pathPick")!==value)await p.selectOption("#pathPick",value);
    const explanation=await p.innerText("#pathProof");
    assert.match(explanation,/Duskana/);assert.match(explanation,/Sidar/);assert.match(explanation,/before blockers/);
    assert.equal(await p.locator("#pathProof blockquote").count(),2);await shot("conflict");await fit();
    await mode("#mapPairs");
    await tap("#mapList");
    const card=p.locator("#mapLinks .map-row").filter({hasText:sidar});
    if(mobile)await card.tap();else await card.press("Enter");
    await tap("#mapEvidence .map-more");await selected("#mapRoutes");
    assert.equal(await p.inputValue("#pathPick"),"evade-turn");
    const row=steps.filter({hasText:sidar});
    await row.locator("summary").click();await row.getByRole("button",{name:"Explore links"}).click();
    await selected("#mapPairs");assert.equal(await p.innerText("#mapCenter"),sidar);
    await tap("#mapZoom");await tap("#mapReset");
    assert.match(await p.innerText("#mapCenter"),/Kaust/);assert.ok(await links.count());
  };
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});await p.evaluate(()=>document.fonts.ready);
    for(const [ix,key,proof] of [[2],[3,"copy-lands",/basic land cards/],[1,"warrior-fork",/sacrifice another creature/],[0,"historic-second",/historic permanent/]]){
      const d=decks[ix];
      await load(list(d),ix!==2);
      await visit(async()=>{
        await pairs(d.cards[0].card.name);
        if(ix===2)await kaust();
        else{
          await mode("#mapRoutes");await route(key,proof);
          assert.doesNotMatch(await p.innerText("#pathProof"),/Sidar|Kaust|Duskana/);
        }
      });
      console.log(width,colorScheme,d.name,"passed");
      if(ix===2)for(const undo of [false,true]){
        await edit(undo);
        await visit(async()=>{
          await mode("#mapRoutes");
          assert.equal(await p.locator('#pathPick option[value="evade-turn"]').count(),+undo);
          assert.equal(await p.locator('#pathPick option[value="double-turn"]').count(),1);
        },undo?100:99);
      }
    }
    await load(winList,true);await visit(async()=>{
      await mode("#mapRoutes");await route("empty-devotion",/exile the top six cards/i,2);
      assert.deepEqual(await steps.locator("summary b").allTextContents(),[oracle,consult]);
      assert.match(await p.innerText(".path-outcome"),/Possible win/);
      assert.match(await p.innerText(".path-risk"),/forced draw/i);
      assert.match(await steps.first().locator("blockquote").innerText(),/devotion to blue/i);
      await shot("victory");
      await route("gain-drain",/devotion to black/i);
      assert.match(await steps.first().locator(".path-loss").innerText(),/leaves the cycle intact/);
      assert.match(await steps.nth(1).locator(".path-loss").innerText(),/breaks this supported route/);
      await mode("#mapPairs");await p.fill("#mapFocus",oracle);
      assert.match(await p.innerText("#mapLookup"),/Route option/);
      await tap('#mapLookup [data-status="route"]');
      await selected("#mapRoutes");assert.equal(await p.inputValue("#pathPick"),"empty-devotion");
      assert.equal(await steps.first().locator("summary b").innerText(),oracle);
    });
    await tap("#deckBtn");await p.locator("#otherDecks button").filter({hasText:"Kaust"}).first().click();
    await p.waitForFunction(()=>document.getElementById("cmdFull").textContent.includes("Kaust"));
    await deck();await visit(async()=>{
      await mode("#mapPairs");assert.match(await p.innerText("#mapCenter"),/Kaust/);
      await mode("#mapRoutes");
      assert.equal(await p.locator('#pathPick option[value="empty-devotion"]').count(),0);
      assert.equal(await p.locator('#pathPick option[value="evade-turn"]').count(),1);
    });
    console.log(width,colorScheme,"victory, cut/restore, switch back, offline and storage passed");
  }catch(e){
    console.error(width,colorScheme,await p.locator("#synergyMap[open]").allInnerTexts(),errors);
    await shot("failure");throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{
    for(const [w,h] of apple?[[320,568],[390,844]]:[[1363,936]])
      for(const theme of ["light","dark"])await journey(browser,w,h,theme);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
