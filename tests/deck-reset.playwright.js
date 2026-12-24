// node tests/deck-reset.playwright.js URL [chromium|webkit]
// Fresh profiles. Only synthetic edits to public card lists. No external card or clipboard requests.
"use strict";
const {chromium,webkit}=require("playwright");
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
async function check(browser,width,height,build){
  const mobile=width<900,errors=[];
  const ctx=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,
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
    if(build){
      await p.fill("#cmdSearch",commander.name);await click("#cmdResults button");await click("#buildBtn");await ready();
      assert.equal(await total(),1);await press("add");
    }else{
      await load(original);
      assert.equal(await total(),100);await mode("Tune");await click(".tune-keep");await click(".tune-swap");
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
      await p.waitForSelector(sel);
      const box=await p.locator(sel).boundingBox();
      assert.ok(box.width>=44&&box.height>=44&&box.x>=-1&&box.x+box.width<=width+1,sel+JSON.stringify(box));
    };
    const edited=async yes=>{
      for(const id of ["segMaybe","segSkip"])assert.equal(await p.textContent("#"+id),yes?"1":"0",id);
    };
    const openReset=async(menu=false)=>{
      if(menu){await click("#deckBtn");await button("#resetChoices");await click("#resetChoices");}
      else{
        await button("#resetQuick");await button("#newDeckQuick");
        assert.match(await p.getAttribute("#resetQuick","aria-label"),/Reset choices/i);
        await click("#resetQuick");
      }
      await p.waitForSelector("#resetDialog[open]");
      assert.ok(await p.locator("#resetDialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await button("#resetConfirm");await button("#resetCancel");
      assert.equal(await p.isChecked("#resetList"),!build);
    };
    const confirm=async()=>{
      await click("#resetConfirm");await button("#notices #undoChoices");
      assert.ok(!await p.isVisible("#resetDialog"));
    };
    const protectedData=async()=>[await entries("keep:"),await entries("pins:"),await entries("plan:")];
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
      await click("#deckBtn");await click("#changeDeckBtn");await load(revised);
      assert.equal(Object.keys(await entries("deck2:")).length,2);
      assert.equal(Object.keys(await entries("swapUndo:")).length,2);
      await mode("Deck");await click("#sideTabDeck");
      await p.fill("#deckSearch","Swamp");
      await p.locator("#deckEditor li .thumb").first().click();
      await click("#cardViewActions .pin-action");
      if(await p.isVisible("#cardViewClose"))await click("#cardViewClose");
      assert.ok(Object.keys(await entries("pins:")).length);
      assert.ok(Object.keys(await entries("keep:")).length);
    }
    const saved=await copy(),n=await total(),kept=await protectedData();
    assert.ok(saved.includes("Swamp"));
    if(build){
      assert.ok(n>2);assert.ok(Object.keys(await entries("plan:")).length);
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
      assert.equal(await p.isVisible("#undoChoices"),false);
    }
    const from=build?"Deck":width===320?"Tune":width===390?"Cut":"Add";
    await mode(from);await openReset(true);await confirm();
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
      assert.equal(await copy(),oldList);assert.equal(await p.isVisible("#undoChoices"),false);
      await switchVersion(false);
      assert.equal(await copy(),revised);await button("#undoChoices");
    }
    // A fresh tab gets no sessionStorage from the one just closed.
    await p.close();p=await ctx.newPage();observe();await p.goto(url,{waitUntil:"domcontentloaded"});
    if(build){
      await click(".draft-open");await p.waitForSelector("#app");
    }else await load(revised);
    await count(n);await button("#undoChoices");
    assert.equal(await copy(),resetText);await edited(false);
    await click("#undoChoices");await edited(true);await count(n);
    assert.equal(await copy(),saved);
    assert.equal(await p.isVisible("#undoChoices"),false);
    await p.reload({waitUntil:"networkidle"});await p.waitForSelector("#app");
    assert.equal(await copy(),saved);await count(n);await edited(true);
    assert.deepEqual(await protectedData(),kept);
    if(build){
      await mode("Add");await openReset();await click("#resetList");
      assert.ok(await p.isChecked("#resetList"));await confirm();
      await count(1);await edited(false);
      assert.equal(await copy(),"1 "+commander.name);
      await p.reload({waitUntil:"networkidle"});await button("#undoChoices");
      await click("#undoChoices");await count(n);
      assert.equal(await copy(),saved);await edited(true);
    }else{
      // A player can keep the swap and only clear the review decisions.
      await mode("Cut");await openReset();await click("#resetOption");
      assert.equal(await p.isChecked("#resetList"),false);await confirm();
      await edited(false);await count(100);assert.equal(await copy(),saved);
      await click("#undoChoices");await edited(true);
      await mode("Tune");await click("#tuneView .undo-pair");
      assert.equal(await copy(),revised);await count(100);

      if(!mobile){
        // Undo after a new addition also needs explicit confirmation.
        await mode("Add");await openReset();await confirm();
        await mode("Add");await press("add");await count(101);
        await click("#undoChoices");await p.waitForSelector("#resetDialog[open]");
        assert.match(await p.innerText("#resetSummary"),/101.*100/);
        await click("#resetCancel");await count(101);
        await click("#undoChoices");await click("#resetConfirm");await count(100);
        assert.equal(await copy(),revised);await edited(true);

        // This separate tab shares the deck, but has its own navigation and confirmation.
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
        assert.equal(await p.isVisible("#undoChoices"),false);
        // A scope toggle may never bypass a lock on an unknown recovery version.
        const key=Object.keys(latest).find(k=>!(k in oldRecords)).replace("cs:deck2:","cs:choiceReset:");
        const future=JSON.stringify({v:2,source:"unknown"});
        await p.evaluate(([k,v])=>localStorage.setItem(k,v),[key,future]);
        await click("#resetQuick");await p.waitForSelector("#resetError");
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
    for(const [w,h] of apple?[[320,568],[390,844]]:[[1363,936]]){
      await check(browser,w,h,false);await check(browser,w,h,true);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
