// Usage: node tests/navigation.playwright.js URL [chromium|webkit]. Fresh profiles and fixture card feeds.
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
async function check(browser,width,height,colorScheme,restore){
  const mobile=width<900;
  const ctx=await answeringContext(browser,{...(apple?devices["iPhone 13"]:{}),viewport:{width,height},deviceScaleFactor:1,
    colorScheme,reducedMotion:"reduce",hasTouch:mobile,isMobile:mobile,serviceWorkers:"block"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
  // Install before app scripts: the app's window-capture tap guard may stop a
  // genuine click before it reaches our later document-capture listener.
  await ctx.addInitScript(()=>{
    let active=false,events=[];
    const node=v=>v instanceof Element?{tag:v.tagName,id:v.id||null,
      wait:v.getAttribute("data-wait"),ariaDisabled:v.getAttribute("aria-disabled")}:null;
    window.addEventListener("click",e=>{
      if(!active)return;
      const ctl=e.target instanceof Element?e.target.closest("button,a,summary,[role=button],label"):null;
      if(events.length===60)events.shift();
      events.push({t:Math.round(performance.now()),type:e.type,detail:e.detail,trusted:e.isTrusted,
        pointerType:e.pointerType||null,x:e.clientX,y:e.clientY,target:node(e.target),
        control:node(ctl),hit:node(document.elementFromPoint(e.clientX,e.clientY)),
        defaultPrevented:e.defaultPrevented});
    },{capture:true,passive:true});
    window.__navUpdatePreApp={start:()=>{events=[];active=true;},read:()=>events.slice(),
      stop:()=>{active=false;events=[];}};
  });
  await ctx.route("https://cards.scryfall.io/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#394052"/></svg>'}));
  await ctx.route("https://api.scryfall.com/**",r=>{
    const u=new URL(r.request().url());
    if(u.pathname==="/cards/named")return r.fulfill({json:all.find(c=>c.name===u.searchParams.get("exact"))||all[0]});
    const ids=r.request().postDataJSON()?.identifiers;
    const data=ids?ids.map(x=>all.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):
      u.searchParams.get("q")?.includes("-t:background")?all.filter(c=>c.name===stock.cards[0].card.name||c.name===other.cards[0].card.name):picks;
    return r.fulfill({json:{data,has_more:false}});
  });
  await ctx.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}}));
  await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
  const p=await ctx.newPage(),errors=[];
  p.on("pageerror",e=>{errors.push(e.message);console.log(e.message)});
  p.setDefaultTimeout(url.startsWith("https:")?25000:8000);
  const click=sel=>mobile?p.tap(sel):p.click(sel);
  async function view(label){
    if(!process.env.UX_VIEWS)return;
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"overflow on "+label);
    await p.screenshot({path:process.env.UX_VIEWS+"/"+width+"-"+colorScheme+"-"+label+".png"});
  }
  async function mode(name){
    const selector=(mobile?"#tab":"#mode")+name;
    await click(selector);
    const attr=mobile?"aria-current":"aria-checked";
    assert.equal(await p.getAttribute(selector,attr),mobile?"page":"true");
    assert.equal(await p.locator((mobile?"#tabBar":".modeswitch")+" ["+attr+"='"+(mobile?"page":"true")+"']").count(),1);
    assert.doesNotMatch(await p.textContent("#status"),/Back to adding cards|Cut mode/);
    await fit();
  }
  const total=async n=>assert.equal(Number(await p.textContent("#deckTotal")),n);
  async function open(d){
    await p.fill("#exportText",list(d));
    await click("#loadBtn");
    await p.waitForSelector("#app");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await total(100);
  }
  async function fit(selector){
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"horizontal overflow");
    if(selector)assert.ok(await p.locator(selector).evaluateAll(nodes=>nodes.length&&nodes.every(el=>{
      const r=el.getBoundingClientRect();
      return r.height>=43&&r.width>=43&&r.left>=-1&&r.right<=innerWidth+1;
    })),selector+" targets");
  }
  // The jump links appear once something is saved. A first visit is short enough without them.
  const jump=async id=>{
    if(await p.isVisible("#setupNav"))return click('#setupNav [aria-controls="'+id+'"]');
    await p.locator("#"+id).evaluate(e=>e.scrollIntoView({block:"start"}));
  };
  const visible=async sel=>assert.ok(await p.locator(sel).evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.top>=-1&&r.bottom<=innerHeight+1&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(el.tagName)===el;
  }),sel+" in view");
  const snapshot=()=>p.evaluate(()=>JSON.stringify(Object.entries(localStorage).sort()));
  const entry=async()=>{await click("#deckBtn");await click("#newDeckSheetBtn");await p.waitForSelector("#setup");};
  const exportDeck=async()=>{
    await p.evaluate(()=>window.copied=null);
    await click("#copyDeckBtn");
    await p.waitForFunction(()=>!!window.copied);
    return p.evaluate(()=>window.copied.trim());
  };
  const openDeck=async()=>{if(mobile)await mode("Deck");await click("#sideTabDeck");};
  const selected=async id=>assert.equal(await p.getAttribute(id,"aria-pressed"),"true");
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.evaluate(()=>document.fonts.ready);
    await fit();assert.equal(await p.isVisible("#setupNav"),false,"nothing saved to jump to");
    if(restore){
      await click("#deckBackup > summary");
      const chooser=p.waitForEvent("filechooser");
      await click("#backupChoose");
      await (await chooser).setFiles({name:"backup.json",mimeType:"application/json",buffer:restore});
      await p.waitForSelector("#backupRows input:checked");
      assert.equal(await p.locator("#backupRows input:checked").count(),2);
      await click("#backupApply");
      await p.waitForFunction(()=>document.getElementById("backupMessage").textContent.includes("Restored 2"));
      await click("#savedJump");
      await visible("#recentHead");
      await p.locator(".recentopen").filter({hasText:"Kaust"}).first().click();
      await p.waitForSelector("#app");await openDeck();
      assert.equal(await exportDeck(),list(stock));
      await total(100);assert.deepEqual(errors,[]);
      return;
    }
    await visible("#importHead");await visible("#loadBtn");await view("home");
    // Import leads, then the sample, then commanders. Backups wait closed at the end.
    assert.equal(await p.innerText("#importHead"),"Import your deck");
    const tops=await p.evaluate(()=>["importHead","loadBtn","sampleBtn","discoverOpen","deckBackup"].map(id=>document.getElementById(id).getBoundingClientRect().top));
    assert.deepEqual(tops,[...tops].sort((a,b)=>a-b));
    assert.doesNotMatch(await p.innerText("#setupNav"),/backup/i);
    assert.equal(await p.isVisible("#backupSave"),false);
    await fit("#deckBackup > summary");
    const brand="Command Craft";
    assert.equal(await p.title(),brand);
    assert.equal(await p.getAttribute('meta[name="apple-mobile-web-app-title"]',"content"),brand);
    const manifest=await p.evaluate(async()=> (await fetch(document.querySelector('link[rel="manifest"]').href)).json());
    assert.deepEqual([manifest.name,manifest.short_name,manifest.start_url,manifest.scope],[brand,brand,"./","./"]);
    await jump("buildStartHead");await visible("#buildStartHead");
    await click("#discoverOpen");await p.waitForSelector("#discoverCard");
    const initialCommander=await p.innerText("#discoverName");
    await click("#discoverPass");assert.notEqual(await p.innerText("#discoverName"),initialCommander);
    await click("#discoverBack");assert.equal(await p.innerText("#discoverName"),initialCommander);
    await click("#discoverClose");
    await jump("importHead");await visible("#importHead");
    const saved=await snapshot();
    await require("./kaust-sample")(p);
    await click("#sampleBtn");await p.waitForSelector("#tuneView .tune-compare-open");
    assert.equal(await p.locator("#filterSheet[open],.round-start,#roundGoal:visible").count(),0);
    assert.equal(await p.innerText("#sampleDeckName"),stock.cards[0].card.name);
    assert.doesNotMatch(await p.innerText("#tuneView"),/Browse swaps/);
    assert.equal(await p.locator("#tuneView .tune-swap").count(),0);
    await view("tune");
    if(!mobile){
      assert.match(await p.innerText("#listSwitch"),/switch to Add/);
      assert.equal(await p.locator('#glowLists [aria-pressed=true]').count(),0);
    }
    await mode("Cut");await mode("Tune");
    await click("#tuneView .tune-compare-open");
    const [incoming,outgoing]=["Ensign Harry Kim, Operations","Jeska's Will"];
    assert.deepEqual(await p.locator("#tuneView .comparison-names h3").allTextContents(),[incoming,outgoing]);
    await click("#tuneView .tune-swap");await total(100);
    await click(".round-finish");await p.waitForSelector("#roundRecap");
    assert.deepEqual(await p.locator("#roundRecap .round-results li > *").allTextContents(),["Removed "+outgoing,"Added "+incoming]);
    await openDeck();
    const sampleList=list(stock);
    const swapped=sampleList.split("\n").filter(line=>line!=="1 "+outgoing).concat("1 "+incoming).join("\n");
    assert.equal(await exportDeck(),swapped);
    if(mobile)await mode("Tune");
    await click("#roundRecap .undo-pair");await total(100);
    await openDeck();assert.equal(await exportDeck(),sampleList);
    await click("#sampleExit");await p.waitForSelector("#setup");
    assert.equal(await snapshot(),saved);
    await open(stock);await p.waitForSelector("#stage .card");await view("add");
    assert.doesNotMatch(await p.innerText("#app"),/would you add this card/i);
    // Nothing commits on Cancel, including a drafted mana value.
    assert.equal(await p.isVisible("#filtersBadge"),false);
    const type='#fTypes [data-type=creature]';
    await click("#filtersBtn");await click("#filterTypeSummary");await click(type);
    await click("#fGameChangers");
    assert.equal(await p.locator("#fShowPrice,#fShowOwned,#fStyle").count(),0);
    await p.fill("#fManaMax","2");
    await click("#filterSheetClose");
    await click("#filtersBtn");await click("#filterTypeSummary");
    assert.equal(await p.getAttribute(type,"aria-pressed"),"false");
    await click(type);
    assert.equal(await p.isChecked("#fGameChangers"),true);
    await click("#fGameChangers");await click("#filterDone");
    await click("#filtersBtn");await click("#filterTypeSummary");await selected(type);
    assert.equal(await p.isChecked("#fGameChangers"),false);
    await click("#filterReset");await click("#fGems");await click("#filterDone");
    await p.waitForSelector("#stage .browse-stats");
    await p.waitForSelector("#lookingAt");
    assert.match(await p.innerText("#lookingAt"),/Hidden Gems/);
    await click("#filtersBtn");await click("#filterReset");await click("#filterDone");
    await p.waitForSelector("#stage .card");await fit(mobile?"#tabBar button":".modeswitch button");
    await click("#actions [data-choice=add]");await total(101);
    assert.match(await p.textContent(mobile?"#status":"#lookingAt"),/^Added: .+/);
    if(mobile)assert.doesNotMatch(await p.innerText("#lookingAt"),/^Added: .+/);
    await mode("Cut");await view("cut");await mode("Add");await click("#undoBtn");await total(100);
    await mode("Cut");await openDeck();await fit("#sideTabs button");await view("cards");
    assert.match(await p.innerText("#deckGallery .gallery-group:first-child h3"),/^Commanders?\s+\d/);
    await p.waitForSelector("#deckRoles .deck-role");
    assert.equal(await p.locator("#deckRoles .deck-role").count(),4);
    const ramp="#deckRoles [data-role-count=ramp]";
    await click(ramp);await p.waitForSelector("#roleMembers[open]");await view("role-members");
    assert.match(await p.innerText("#roleMembersTitle"),/ramp/i);
    await p.keyboard.press("Escape");await p.waitForSelector("#roleMembers",{state:"hidden"});
    assert.equal(await p.locator(ramp).evaluate(el=>el===document.activeElement),true);
    const target="#stripMeters li:nth-child(2) .num";
    const priorGoal=await p.textContent(target);
    await click("#gaugeGoals summary");await p.fill('#gaugeGoals input[name="ramp"]',"31");
    await click("#gaugeGoals button[type=submit]");
    assert.match(await p.textContent(target),/\/31$/);await total(100);
    assert.match(await p.textContent('#roleRows [data-role="ramp"] .rv'),/31/);
    await click("#gaugeGoals summary");await click("#gaugeGoals button[type=button]");
    assert.equal(await p.textContent(target),priorGoal);
    await click("#cardsListBtn");
    await p.fill("#deckSearch","Dusk");
    await p.waitForSelector("#deckRoles",{state:"hidden"});
    await click('#deckEditor .thumb[aria-label*="Dusk // Dawn"]');await click("#cardView .effect-details summary");
    const both=await p.innerText("#cardView .effect-details");
    assert.match(both,/Dusk.*2 generic.*white.*white.*power 3 or greater.*Dawn.*3 generic.*Aftermath.*only from your graveyard.*power 2 or less/s);
    assert.doesNotMatch(both,/mana value 9|[{}]/i);
    await click("#cardViewClose");
    await p.fill("#deckSearch","Lifecrafter's Bestiary");
    await click("#deckEditor .cut");await total(99);await click("#deckEditor .restore");await total(100);
    assert.equal(await exportDeck(),list(stock));
    await click("#sideTabPicks");await click("[data-list=maybe]");
    await mode("Tune");if(mobile)await mode("Deck");
    await selected("#sideTabPicks");await selected("[data-list=maybe]");
    await click("[data-side=analysis]");await view("analysis");
    assert.equal(await p.locator("#openMap").count(),0);
    await p.waitForSelector("#roleRows [data-role=ramp]");
    await selected("[data-side=analysis]");
    await click("#planChangeBtn");await p.waitForSelector("#planAsk");
    assert.match(await p.innerText("#planAsk"),/face-down play/);
    await fit("#planAsk .chips button:visible, #planAsk .row button:visible");
    await click("#planSkipBtn");
    // Bounded diagnostics for the existing remote Update List timeout. No input
    // values, storage, serialized DOM, screenshots or network trace are recorded.
    // Trace listeners are passive and are disposed after this one transition.
    const traceErrors=[];
    await p.evaluate(()=>{
      const ids=["deckBtn","newDeckSheetBtn","changeDeckBtn"];
      const events=[], mutations=[], steps=[];
      let redraw=null,redrawTimer=null;
      window.__navUpdatePreApp?.start();
      const safeNode=node=>node instanceof Element?{tag:node.tagName,id:node.id||null,
        classes:typeof node.className==="string"?node.className.slice(0,120):null,
        wait:node.getAttribute("data-wait"),ariaDisabled:node.getAttribute("aria-disabled")}:null;
      const box=el=>{
        if(!el)return null;
        const r=el.getBoundingClientRect();
        return {x:r.x,y:r.y,width:r.width,height:r.height,display:getComputedStyle(el).display,
          visibility:getComputedStyle(el).visibility,disabled:!!el.disabled,
          connected:el.isConnected,wait:el.getAttribute("data-wait"),ariaDisabled:el.getAttribute("aria-disabled"),
          hit:safeNode(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
      };
      const state=()=>{
        const setup=document.getElementById("setup"),sample=document.getElementById("sampleBtn"),label=document.querySelector("#importHead label"),change=document.getElementById("changeDeckBtn");
        return {setupClass:setup?.className,setupHidden:setup?.hidden,
          changeWait:change?.getAttribute("data-wait"),changeAriaDisabled:change?.getAttribute("aria-disabled"),
          sampleParentDisplay:sample?.parentElement?getComputedStyle(sample.parentElement).display:null,
          updateLabel:label?.textContent?.trim().slice(0,80)};
      };
      const push=(list,value)=>{if(list.length===60)list.shift();list.push(value);};
      const now=()=>Math.round(performance.now());
      const event=e=>{
        push(events,{t:now(),type:e.type,pointerType:e.pointerType||null,button:e.button??null,
          detail:e.detail??null,trusted:e.isTrusted,x:e.clientX,y:e.clientY,target:safeNode(e.target),
          path:e.composedPath().slice(0,12).map(safeNode),
          hit:safeNode(document.elementFromPoint(e.clientX,e.clientY)),state:state()});
        if(e.type==="click"&&e.isTrusted&&e.target instanceof Element&&
            e.target.closest("#newDeckSheetBtn")){
          // The app queues markWaits(0) in window capture before this listener.
          // This later timer runs after dispatch/redraw and the earlier timer,
          // giving a conservative start time for its 500ms Look interval.
          const x=e.clientX,y=e.clientY,detail=e.detail;
          clearTimeout(redrawTimer);
          redrawTimer=setTimeout(()=>{redraw={x,y,detail,t:performance.now()};},0);
        }
      };
      const kinds=["pointerdown","pointerup","click"];
      kinds.forEach(kind=>document.addEventListener(kind,event,{capture:true,passive:true}));
      let prior=JSON.stringify(state());
      const observer=new MutationObserver(()=>{
        const current=state(),serialized=JSON.stringify(current);
        if(serialized!==prior){push(mutations,{t:now(),...current});prior=serialized;}
      });
      const setup=document.getElementById("setup");
      if(setup)observer.observe(setup,{attributes:true,attributeFilter:["class","hidden","style","data-wait","aria-disabled"],childList:true,characterData:true,subtree:true});
      window.__navUpdateTrace={capture:label=>push(steps,{t:now(),label,state:state(),
        buttons:Object.fromEntries(ids.map(id=>[id,box(document.getElementById(id))]))}),
        readyForChange:()=>{
          const b=document.getElementById("changeDeckBtn"),s=document.getElementById("setup");
          if(!redraw||!b?.isConnected||!s||s.hidden||s.classList.contains("updating")||
              b.hidden||b.disabled||b.hasAttribute("data-wait")||b.getAttribute("aria-disabled")==="true")return false;
          const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
          if(!r.width||!r.height||document.elementFromPoint(x,y)?.closest("#changeDeckBtn")!==b)return false;
          // Match the existing source rule: a newly shown control within 30 CSS
          // pixels on both axes stays guarded for 500ms after redraw. This is
          // readiness for one ordinary input, never a click retry or bypass.
          // A pointer click may round its center by a CSS pixel; conservatively
          // include that boundary. A detail-zero click is exempt in the app.
          const overlaps=Math.abs(x-redraw.x)<=31&&Math.abs(y-redraw.y)<=31;
          return !redraw.detail||!overlaps||performance.now()-redraw.t>=500;
        },
        read:()=>({preAppWindowClicks:window.__navUpdatePreApp?.read()||[],events,mutations,steps,redraw,final:state()}),
        stop:()=>{observer.disconnect();clearTimeout(redrawTimer);window.__navUpdatePreApp?.stop();
          kinds.forEach(kind=>document.removeEventListener(kind,event,true));delete window.__navUpdateTrace;}};
      window.__navUpdateTrace.capture("installed");
    }).catch(error=>traceErrors.push(error.message.slice(0,200)));
    const captureUpdate=label=>p.evaluate(label=>window.__navUpdateTrace?.capture(label),label).catch(error=>traceErrors.push(error.message.slice(0,200)));
    // Wait for the specific Update List state, not controls also visible in New Deck.
    // Keep the no-sample expectation; a persistent wrong state still fails this journey.
    try {
      for(const selector of ["#deckBtn","#newDeckSheetBtn","#changeDeckBtn"]){
        await captureUpdate("before "+selector);
        if(selector==="#changeDeckBtn"){
          await p.waitForFunction(()=>window.__navUpdateTrace?.readyForChange()===true);
          await captureUpdate("ready "+selector);
        }
        await click(selector);
        await captureUpdate("after "+selector);
      }
      await p.waitForSelector("#setup.updating:not([hidden])");
      await p.waitForSelector("#sampleBtn",{state:"hidden"});
      await visible("#backBtn");await visible("#loadBtn");assert.equal(await p.isVisible("#sampleBtn"),false);
      assert.match(await p.innerText("#importHead label"),/Update your list/);
    } catch (error) {
      console.error("NAV_UPDATE_FAILURE",JSON.stringify(await p.evaluate(()=>{const s=document.querySelector("#setup"),b=document.querySelector("#sampleBtn");return {setupClass:s.className,setupHidden:s.hidden,sampleParentDisplay:getComputedStyle(b.parentElement).display,updateLabel:document.querySelector("#importHead label").textContent}})));
      if(error.name==="TimeoutError"){
        const trace=await p.evaluate(()=>window.__navUpdateTrace?.read()).catch(error=>({traceReadError:error.message.slice(0,200)}));
        console.error("NAV_UPDATE_EVENT_TRACE",JSON.stringify({engine:apple?"webkit":"chromium",width,height,colorScheme,
          journey:restore?"restore":"fresh",trace,traceErrors,pageErrors:errors.map(message=>message.slice(0,250))}));
      }
      throw error;
    } finally {
      await p.evaluate(()=>window.__navUpdateTrace?.stop()).catch(()=>{});
    }
    await click("#backBtn");await selected("[data-side=analysis]");
    await entry();await visible("#backBtn");await fit("#setupNav button:visible");
    assert.equal(await p.isVisible("#startOverBtn"),false);
    await jump("importHead");await open(other);await selected("#sideTabDeck");
    // Same mixed feed as Kaust. Riku must never see its white cards.
    await p.waitForSelector("#stage .card");
    await p.waitForLoadState("networkidle");
    const visibleIdea=await p.textContent("#stage");
    assert.ok(picks.some(c=>!c.color_identity.includes("W")&&visibleIdea.includes(c.name)));
    assert.ok(!picks.some(c=>c.color_identity.includes("W")&&visibleIdea.includes(c.name)));
    assert.equal(await p.inputValue("#deckSearch"),"");
    await click("#deckBtn");await p.locator("#otherDecks button").filter({hasText:"Kaust"}).first().click();
    await p.waitForFunction(()=>document.getElementById("cmdFull").textContent.includes("Kaust"));
    await selected("[data-side=analysis]");
    await entry();assert.equal(await p.innerText("#importHead"),"Import your deck");
    const order=await p.evaluate(()=>["loadBtn","recentBox"].map(id=>document.getElementById(id).getBoundingClientRect().top));
    assert.ok(order[0]<order[1],"import comes before saved decks");
    await p.waitForTimeout(550); // a player's pace: the screen, then the fold, has just opened
    await click("#deckBackup > summary");await visible("#backBtn");
    await p.waitForTimeout(550);
    const result=p.waitForEvent("download");
    await click("#backupSave");
    const backup=await require("node:fs/promises").readFile(await (await result).path());
    await click("#backBtn");await openDeck();assert.equal(await exportDeck(),list(stock));
    assert.deepEqual(errors,[]);
    return backup;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{
    for(const [w,h] of (apple?[[320,568],[390,844]]:[[1363,936]])){
      for(const scheme of ["light","dark"]){
        const backup=await check(browser,w,h,scheme);
        await check(browser,w,h,scheme,backup);
        console.log(w,scheme,"sample, navigation, edit/undo, deck switching, export and fresh restore passed");
      }
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
