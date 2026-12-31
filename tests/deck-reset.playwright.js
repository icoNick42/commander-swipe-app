// node tests/deck-reset.playwright.js URL [chromium|webkit]
// Fresh profiles. Only synthetic edits to public card lists. No external card or clipboard requests.
"use strict";
const {chromium,webkit}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict");
const {decks}=require("./fixtures/scryfall_2026-11-30_decks.json");
const url=process.argv[2],apple=process.argv[3]==="webkit";
const original=decks.marrow.export.replace("1 Arcane Signet","1 Arcane Signet (TRC) 485").trim();
const revised=original.replace("1 Mirror Box\n","").replace("28 Swamp","29 Swamp");
const all=Object.values(decks).flatMap(d=>d.cards).map(c=>({...c,image_uris:{
  normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg"
}}));
const commander=all.find(c=>c.name==="Marrow-Gnawer");
const picks=all.filter(c=>!original.includes(c.name)&&!c.type_line.includes("Land")&&
  c.color_identity.every(x=>x==="B")).slice(0,36);
const cardviews=picks.map((c,i)=>({name:c.name,id:c.id,inclusion:100-i,num_decks:200,synergy:.1}));
async function check(browser,width,height,build,isolation=false){
  const mobile=width<900,errors=[];
  const ctx=await answeringContext(browser,{viewport:{width,height},isMobile:mobile,hasTouch:mobile,
    colorScheme:width===320?"light":"dark",serviceWorkers:"block",reducedMotion:"reduce"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async s=>{window.copied=s;}}}));
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(url)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      if(u.pathname==="/cards/named")return r.fulfill({json:all.find(c=>c.name===u.searchParams.get("exact"))||commander});
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>all.find(c=>c.id===x.id||c.name===x.name||c.name===x.name?.split(" // ")[0]||
        (x.set&&c.set===x.set.toLowerCase()&&c.collector_number===x.collector_number))).filter(Boolean):
        u.searchParams.get("q")?.includes("is:commander")?[commander]:picks;
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io")return r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',contentType:"image/svg+xml"});
    errors.push(u.hostname);return r.abort();
  });
  let p=await ctx.newPage();
  const observe=()=>{p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(url.startsWith("https:")?30000:11000);};
  observe();
  const click=s=>mobile?p.tap(s):p.click(s);
  const mode=async name=>{if(name!=="Deck"||mobile)await click((mobile?"#tab":"#mode")+name);else await click("#sideTabDeck");};
  const total=()=>p.evaluate(()=>+document.querySelector("#deckTotal").textContent);
  const press=choice=>click("#actions [data-choice="+choice+"]");
  // On a phone New Deck and Reset Choices are inside the deck menu.
  const deckAction=async(quick,menu)=>{if(await p.isVisible(quick))await click(quick);else{await click("#deckBtn");await click(menu);}};
  const load=async text=>{await p.fill("#exportText",text);await click("#loadBtn");await ready();};
  const ready=async()=>{
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");
  };
  async function copy(){
    await mode("Deck");await click("#sideTabDeck");
    await p.evaluate(()=>window.copied=null);await click("#copyDeckBtn");await p.waitForFunction(()=>window.copied);
    return (await p.evaluate(()=>window.copied)).replace(/\r/g,"").trim();
  }
  const entries=async prefix=>p.evaluate(x=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith("cs:"+x))),prefix);
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    if(isolation){
      // A second, almost identical deck must never seed an untouched first list.
      await load(original);
      const fresh=async text=>{
        await deckAction("#newDeckQuick","#newDeckFromSheet");await click("#quickImport");
        await p.fill("#exportText",text);await click("#loadBtn");
        await p.waitForSelector("#app");await p.waitForLoadState("networkidle");
        if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
      };
      await fresh(revised);
      await mode("Add");await press("add");
      await p.waitForFunction(()=>document.querySelector("#deckTotal").textContent==="101");
      const plus=await copy();
      const other=async(expected)=>{
        await click("#deckBtn");await click("#otherDecks button");
        await p.waitForSelector("#app");await p.waitForLoadState("networkidle");
        assert.equal(await copy(),expected);
      };
      await other(original);
      await mode("Add");await press("skip");
      await other(plus);
      assert.equal(Object.keys(await entries("recent:")).length,2);
      // A fresh browser tab must respect an edited quantity or printing.
      await p.close();p=await ctx.newPage();observe();
      await p.goto(url,{waitUntil:"domcontentloaded"});
      const before=await entries("recent:");
      await p.fill("#exportText",original.replace("28 Swamp","27 Swamp"));await click("#loadBtn");
      await p.waitForSelector("#setupError:not(:empty)");
      assert.match(await p.innerText("#setupError"),/Nothing was replaced/);
      assert.deepEqual(await entries("recent:"),before);
      // A stale tab must reopen the latest original rather than rewrite the old quantity.
      if(!mobile){
        const stale=p;
        await load(original);
        p=await ctx.newPage();observe();await p.goto(url,{waitUntil:"domcontentloaded"});
        await load(original);await click("#deckBtn");await click("#newDeckSheetBtn");await click("#changeDeckBtn");
        const changed=original.replace("28 Swamp","27 Swamp");
        await load(changed);assert.equal(await total(),99);
        await p.close();p=stale;
        await p.reload({waitUntil:"domcontentloaded"});await ready();
        assert.equal(await copy(),changed);assert.equal(await total(),99);
        assert.ok(Object.values(await entries("recent:")).some(x=>JSON.parse(x).text===changed));
        await click("#deckBtn");await click("#newDeckSheetBtn");await click("#changeDeckBtn");
        const trimmed=original.replace("28 Swamp","17 Swamp");
        await p.fill("#exportText",trimmed);await click("#loadBtn");await p.waitForSelector("#setupError:not(:empty)");
        assert.match(await p.innerText("#setupError"),/90 cards/);assert.equal(await total(),99);
        assert.equal(Object.keys(await entries("build:")).length,0,"duplicate across the draft threshold");
        await p.fill("#exportText",original);await click("#loadBtn");await p.waitForSelector("#app");assert.equal(await total(),100);
        await deckAction("#newDeckQuick","#newDeckFromSheet");await click("#quickImport");
      }
      const draft="1 Marrow-Gnawer\n20 Swamp\n1 Arcane Signet";
      const updated=draft.replace("20 Swamp","28 Swamp");
      await load(draft);assert.equal(await total(),22);
      await click("#deckBtn");await click("#newDeckSheetBtn");await click("#changeDeckBtn");await load(updated);
      assert.equal(await total(),30);
      await click("#deckBtn");await click("#newDeckSheetBtn");
      assert.equal(await p.locator(".discard-draft:visible").count(),0);
      await click("#backBtn");await click("#deckBtn");
      await p.locator("#otherDecks button").first().click();await p.waitForSelector("#app");
      await p.waitForLoadState("networkidle");await click("#deckBtn");
      await p.locator("#otherDecks button").filter({hasText:"Resume draft"}).click();
      await p.waitForSelector("#app");await p.waitForLoadState("networkidle");
      assert.equal(await copy(),updated);assert.equal(await total(),30);
      assert.equal(Object.keys(await entries("recent:")).length,2);
      assert.equal(Object.keys(await entries("build:")).length,1);
      if(!mobile){
        const near=revised.replace(/^1 Arcane Signet.*\n/m,"").replace("29 Swamp","30 Swamp");
        const another=original.replace(/^1 Arcane Signet.*\n/m,"").replace("28 Swamp","29 Swamp");
        await fresh(near);await p.waitForLoadState("networkidle");
        await click("#deckBtn");await click("#newDeckSheetBtn");await click("#changeDeckBtn");
        await p.fill("#exportText",another);await click("#loadBtn");await p.waitForSelector("#app");
        const stored=Object.values(await entries("recent:")).map(x=>JSON.parse(x).text);
        assert.ok(stored.includes(near)&&stored.includes(another),"quantity edit pruned an independent version");
      }
      assert.deepEqual(errors,[]);
      console.log(width,"pristine resume, fresh-tab collision, edited draft base and active discard guard passed");
      return;
    }
    if(build){
      await p.fill("#cmdSearch",commander.name);await click("#cmdResults button");await click("#buildBtn");await ready();
      assert.equal(await total(),1);
      // Entry sets no plan. Choose one so the reset has a real goal to protect.
      assert.equal(Object.keys(await entries("deckPlan:")).length,0);
      await mode("Deck");await click('[data-side="analysis"]');await click("#planChangeBtn");
      await p.waitForSelector("#planSheet[open] #planAsk");
      if(await p.isVisible("#planOptions"))await click("#planOptions");
      await click('#planAsk [data-win="drain"]');
      await click("#planUseBtn");await p.waitForSelector("#planSheet",{state:"hidden"});
      await mode("Add");await press("add");
    }else{
      await load(original);
      assert.equal(await total(),100);await mode("Tune");
      const compare=()=>click(".tune-compare-open:not([aria-disabled])");
      await compare();
      await p.waitForSelector("#tuneView .tune-swap");
      assert.equal(await p.isVisible("#tuneView .round-finish"),false);
      await click("#tuneView .comparison-more summary");
      await click(".tune-keep");await p.waitForSelector("#tuneView .round-finish");
      await compare();
      await click(".tune-swap");
      assert.equal(await total(),100);await mode("Add");
    }
    await press("maybe");await press("skip");
    const count=async n=>{
      await p.waitForFunction(n=>+document.querySelector("#deckTotal").textContent===n,n);
      assert.equal(await total(),n);
      assert.equal(await p.locator("#stripCount").evaluate(el=>Number(el.firstChild.nodeValue)),n);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    };
    const button=async sel=>{
      // Measure the entire target, including its horizontal viewport bounds.
      await p.waitForFunction(s=>{
        const node=document.querySelector(s);
        if(!node)return false;
        const box=node.getBoundingClientRect();
        return box.width>=44&&box.height>=44&&box.x>=-1&&box.x+box.width<=innerWidth+1;
      },sel);
    };
    const edited=async yes=>{
      for(const id of ["segMaybe","segSkip"])assert.equal(await p.textContent("#"+id),yes?"1":"0",id);
    };
    const openReset=async(menu=false,canReset=true)=>{
      if(menu||!await p.isVisible("#resetQuick")){await click("#deckBtn");await button("#resetChoices");await click("#resetChoices");}
      else{
        await button("#resetQuick");await button("#newDeckQuick");
        assert.match(await p.getAttribute("#resetQuick","aria-label"),/Reset choices/i);
        await click("#resetQuick");
      }
      await p.waitForSelector("#resetDialog[open]");
      assert.ok(await p.locator("#resetDialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await button("#resetConfirm");await button("#resetCancel");
      assert.equal(await p.isChecked("#resetList"),!build);
      if(!build)assert.equal(await p.isVisible("#resetOption"),false);
      if(canReset)await p.waitForFunction(()=>!document.querySelector("#resetConfirm").disabled);
    };
    const noStrip=async()=>assert.equal(await p.locator("#notices .choice-undo, #undoChoices, #dismissResetNotice").count(),0);
    const shot=async name=>{
      if(process.env.UX_VIEWS&&!build)await p.screenshot({path:process.env.UX_VIEWS+"/"+(apple?"webkit":"chromium")+"-"+width+"-"+name+".png"});
    };
    const recovery=async(available,restore=false)=>{
      await openReset(true,false);
      const undo=p.getByRole("button",{name:"Undo last reset",exact:true});
      if(available){
        await button("#previousReset");
        assert.match(await undo.getAttribute("aria-describedby"),/resetDeadline/);
        assert.match(await p.innerText("#resetDeadline"),/^Undo available until /);
      }else{
        assert.equal(await undo.count(),0);
        assert.equal(await p.isVisible("#resetDeadline"),false);
      }
      if(restore){
        if(mobile)await undo.tap();
        else{
          await undo.focus();
          await undo.press("Enter");
        }
      }
      else await click("#resetCancel");
    };
    const confirm=async()=>{
      await click("#resetConfirm");
      assert.ok(!await p.isVisible("#resetDialog"));
      await noStrip();
    };
    const protectedData=async()=>[await entries("keep:"),await entries("pins:"),await entries("plan:"),await entries("deckPlan:")];
    // A real draft includes a hand pick and automatically distributed basics.
    // On import, create a second version which inherits the first's edits.
    await mode("Deck");await click("#sideTabDeck");
    let oldList,oldRecords;
    if(build){
      await p.getByRole("button",{name:"Fill Lands",exact:true}).click();
      await p.waitForFunction(()=>Number(document.querySelector("#deckTotal").textContent)>2);
    }else{
      oldList=await copy();assert.notEqual(oldList,original);
      oldRecords={...await entries("deck2:"),...await entries("swapUndo:")};
      assert.equal(Object.keys(oldRecords).length,2);
      await click("#deckBtn");await click("#newDeckSheetBtn");await click("#changeDeckBtn");await load(revised);
      assert.equal(Object.keys(await entries("deck2:")).length,2);
      assert.equal(Object.keys(await entries("swapUndo:")).length,2);
      await mode("Deck");await click("#sideTabDeck");await click("#cardsListBtn");
      await p.fill("#deckSearch","Swamp");
      await p.locator("#deckEditor li .thumb").first().click();
      await click("#cardViewActions .pin-action");
      if(await p.isVisible("#cardViewClose"))await click("#cardViewClose");
      await p.waitForFunction(()=>Object.keys(localStorage).some(k=>k.startsWith("cs:pins:")));
      assert.ok(Object.keys(await entries("pins:")).length);
      assert.ok(Object.keys(await entries("keep:")).length);
    }
    const saved=await copy(),n=await total(),kept=await protectedData();
    assert.ok(saved.includes("Swamp"));
    if(build){
      assert.ok(n>2);assert.ok(Object.keys(await entries("deckPlan:")).length);
      assert.equal(Object.keys(await entries("plan:")).length,0,"No commander-wide goal writes");
    }else{
      assert.equal(n,100);assert.ok(saved.includes("(TRC) 485"));
      assert.notEqual(saved,revised);assert.notEqual(saved,oldList);
    }
    await edited(true);
    const intact=async()=>{
      assert.deepEqual(await protectedData(),kept);
      const now=await entries("");
      for(const [k,v] of Object.entries(oldRecords||{}))assert.equal(now[k],v,"earlier version "+k);
    };
    for(const name of ["Add","Cut","Tune","Deck"]){
      await mode(name);await openReset();
      await click("#resetCancel");await p.waitForSelector("#resetDialog",{state:"hidden"});
      if(await p.isVisible("#deckSheet"))await click("#deckSheetClose");
      await count(n);await edited(true);await intact();
      await noStrip();
    }
    const from=build?"Deck":width===390?"Cut":width===440?"Tune":"Add";
    await mode(from);await openReset(true);
    assert.match(await p.innerText("#resetScope"),/Undo for 30 min/);
    await shot("reset-warning");
    await click("#resetConfirm");
    await shot("first-reset");
    await noStrip();
    for(const name of ["Add","Cut","Tune"]){
      await mode(name);
      await noStrip();
      await shot("after-reset-"+name.toLowerCase());
    }
    await count(n);await edited(false);await intact();
    const resetText=build?saved:revised;
    assert.equal(await copy(),resetText,"default reset scope");
    if(!build){
      // The original version is still a separate deck. Its edits must not
      // disappear or be silently re-applied to the newly reset version.
      const switchVersion=async yes=>{
        await click("#deckBtn");await click("#otherDecks button");
        await p.waitForFunction(yes=>document.querySelector("#segMaybe").textContent===(yes?"1":"0"),yes);
        await count(100);await edited(yes);
      };
      await switchVersion(true);
      assert.equal(await copy(),oldList);await recovery(false);
      await switchVersion(false);
      assert.equal(await copy(),revised);await recovery(true);
    }
    // A fresh tab gets no sessionStorage from the one just closed.
    await p.close();p=await ctx.newPage();observe();await p.goto(url,{waitUntil:"domcontentloaded"});
    if(build){
      await click(".draft-open");await p.waitForSelector("#app");
    }else await load(revised);
    await count(n);await noStrip();
    assert.equal(await copy(),resetText);await edited(false);
    await openReset(true,false);await shot("recovery-after-reopen");await click("#resetCancel");
    await recovery(true,true);await edited(true);await count(n);
    assert.equal(await copy(),saved);
    await recovery(false);
    await p.reload({waitUntil:"networkidle"});await p.waitForSelector("#app");
    assert.equal(await copy(),saved);await count(n);await edited(true);
    assert.deepEqual(await protectedData(),kept);
    if(build){
      await mode("Add");await openReset();await click("#resetList");
      assert.ok(await p.isChecked("#resetList"));await confirm();
      await count(1);await edited(false);
      assert.equal(await copy(),"1 "+commander.name);
      await p.reload({waitUntil:"networkidle"});await noStrip();
      await recovery(true,true);await count(n);
      assert.equal(await copy(),saved);await edited(true);
    }else{
      // Imported Reset Choices always restores the original list, with no
      // optional partial-reset control. A hidden checkbox cannot bypass it.
      await mode("Cut");await openReset();
      assert.equal(await p.isVisible("#resetOption"),false);
      await p.evaluate(()=>{document.querySelector("#resetList").checked=false;});
      await p.dispatchEvent("#resetList","change");
      await confirm();
      await edited(false);await count(100);assert.equal(await copy(),revised);
      await recovery(true,true);await edited(true);assert.equal(await copy(),saved);
      await mode("Tune");await click("#tuneView .undo-pair");
      assert.equal(await copy(),revised);await count(100);
      // No actual list edits: reset still clears choices, and the deck stays unchanged.
      await mode("Add");await openReset();
      assert.match(await p.innerText("#resetSummary"),/Deck unchanged/);
      await confirm();await edited(false);await count(100);assert.equal(await copy(),revised);
      await recovery(true,true);await edited(true);assert.equal(await copy(),revised);

      // Exercise the existing single-swipe Undo while a reset snapshot exists.
      await mode("Add");await openReset();await confirm();
      const snapshot=await entries("choiceReset:");
      await mode("Add");await press("add");await count(101);
      await click("#undoBtn");await count(100);
      assert.equal(await copy(),revised);
      assert.deepEqual(await entries("choiceReset:"),snapshot);
      await recovery(true,true);await edited(true);

      if(!mobile){
        // Undo after a new addition also needs explicit confirmation.
        await mode("Add");await openReset();await confirm();
        await mode("Add");await press("add");await count(101);
        await recovery(true,true);await p.waitForSelector("#resetDialog[open]");
        assert.match(await p.innerText("#resetSummary"),/101.*100/);
        await shot("restore-after-new-edit");
        await click("#resetCancel");await count(101);
        await recovery(true,true);await click("#resetConfirm");await count(100);
        assert.equal(await copy(),revised);await edited(true);

        // Advance a real reset's timer while the recovery control is visible.
        await p.clock.install();
        await mode("Add");await openReset();await confirm();
        await openReset(true,false);await button("#previousReset");
        await p.clock.fastForward(30*60*1000+200);
        await p.waitForSelector("#previousReset",{state:"hidden"});
        assert.equal(await p.innerText("#resetDeadline"),"The undo window has expired.");
        assert.deepEqual(await entries("choiceReset:"),{});
        await shot("expired");
        await click("#resetCancel");await recovery(false);
        assert.equal(await copy(),revised);await edited(false);

        // Start restoration after a new edit, then expire before confirming.
        await mode("Add");await press("add");await count(101);
        await openReset();await confirm();
        await mode("Add");await press("maybe");
        await recovery(true,true);await p.getByRole("heading",{name:"Undo Reset?"}).waitFor();
        await p.clock.fastForward(30*60*1000+200);
        await click("#resetConfirm");
        assert.match(await p.innerText("#resetError"),/undo expired/);
        assert.ok(await p.isDisabled("#resetConfirm"));
        await click("#resetCancel");await recovery(false);
        assert.equal(await copy(),revised);await count(100);

        // This separate tab shares the deck, but has its own navigation and confirmation.
        await mode("Add");await press("skip");
        await mode("Add");await openReset();
        const first=p;
        p=await ctx.newPage();observe();await p.goto(url,{waitUntil:"domcontentloaded"});
        await load(revised);await press("add");await count(101);
        const latest=await entries("deck2:");
        await p.close();p=first;await p.bringToFront();
        if(await p.isEnabled("#resetConfirm"))await click("#resetConfirm");
        await p.waitForSelector("#resetError");
        assert.ok(await p.isDisabled("#resetConfirm"));
        assert.deepEqual(await entries("deck2:"),latest);
        await p.reload({waitUntil:"networkidle"});await count(101);

        // Reset requires a durable recovery copy before any choice is cleared.
        await openReset();
        await p.evaluate(()=>{
          const originalSet=Storage.prototype.setItem;
          Storage.prototype.setItem=function(k,v){
            if(this===localStorage&&k.startsWith("cs:choiceReset:"))throw new DOMException("Quota","QuotaExceededError");
            return originalSet.call(this,k,v);
          };
        });
        await click("#resetConfirm");await p.waitForSelector("#resetError");
        assert.ok(await p.isDisabled("#resetConfirm"));
        assert.deepEqual(await entries("deck2:"),latest);
        await p.reload({waitUntil:"networkidle"});await count(101);
        await recovery(false);
        // A scope toggle may never bypass a lock on an unknown recovery version.
        const key=Object.keys(latest).find(k=>!(k in oldRecords)).replace("cs:deck2:","cs:choiceReset:");
        const future=JSON.stringify({v:2,source:"unknown"});
        await p.evaluate(([k,v])=>localStorage.setItem(k,v),[key,future]);
        await deckAction("#resetQuick","#resetChoices");await p.waitForSelector("#resetError");
        assert.ok(await p.isDisabled("#resetConfirm"));
        assert.ok(await p.isDisabled("#resetList"));
        await p.dispatchEvent("#resetList","change");
        assert.ok(await p.isDisabled("#resetConfirm"));
        assert.equal((await entries("choiceReset:"))[key],future);
        assert.deepEqual(await entries("deck2:"),latest);
        console.log(width,"post-reset edits, stale confirmation, unknown version and storage quota passed");
      }
    }
    assert.deepEqual(errors,[]);
    console.log(width,build?"draft default and explicit restart":"imported versions, protections and paired undo","cancel from every mode, reset, reopen and export passed");
  }catch(e){console.error(width,build?"build":"import",errors,(await p.innerText("body")).slice(0,860));throw e;}
  finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [w,h] of apple?[[320,568],[390,844],[440,956]]:[[390,844],[440,956],[1363,936]]){
      if(w!==390)await check(browser,w,h,false,true);
      await check(browser,w,h,false);await check(browser,w,h,true);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
