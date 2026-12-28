// Usage: node tests/save-conflict.playwright.js URL [chromium|webkit]
// A failed save in one tab must never overwrite newer choices from another tab.
"use strict";
const {chromium,webkit}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict");
const decks=require("./fixtures/manafold_precons_c80.json").decks;
const deck=decks.find(d=>d.name==="Deadly Disguise");
const list=deck.cards.map(c=>c.qty+" "+c.card.name).join("\n");
const cards=decks.flatMap(d=>d.cards.map(c=>({...c.card,oracle_id:c.card.id,legalities:{commander:"legal"}})));
const picks=[...new Map(cards.filter(c=>!list.includes(c.name)&&!c.type_line.includes("Land")&&
  c.color_identity.every(x=>"RGW".includes(x))).map(c=>[c.name,c])).values()].slice(0,40);
const url=process.argv[2]||"http://127.0.0.1:8000/", apple=process.argv[3]==="webkit";
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{
    const ctx=await answeringContext(browser,{viewport:{width:1200,height:900},reducedMotion:"reduce",serviceWorkers:"block"});
    await ctx.route("https://cards.scryfall.io/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
    await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
    await ctx.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",
      cardviews:picks.map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:.1}))}]}}}}));
    await ctx.route("https://api.scryfall.com/**",r=>{
      const ids=r.request().postDataJSON()?.identifiers;
      return r.fulfill({json:{data:ids?ids.map(x=>cards.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):picks,has_more:false}});
    });
    const errors=[];
    async function open(text=list){
      const p=await ctx.newPage();
      p.setDefaultTimeout(10000);p.on("pageerror",e=>errors.push(e.message));
      // Deck writes fail only while this tab's flag is set, as when storage is full.
      await p.addInitScript(()=>{
        const write=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){
          if(this===localStorage&&(window.failDeck&&k.startsWith("cs:deck2:")||window.failBuild&&k.startsWith("cs:build:")))throw new DOMException("full","QuotaExceededError");
          return write.call(this,k,v);
        };
      });
      await p.goto(url);
      await p.fill("#exportText",text);await p.click("#loadBtn");
      await p.waitForSelector("#planSkipBtn,#stage .card");
      if(await p.isVisible("#planSkipBtn"))await p.click("#planSkipBtn");
      await p.waitForSelector("#stage .card");
      return p;
    }
    const key=p=>p.evaluate(()=>Object.keys(localStorage).find(k=>k.startsWith("cs:deck2:")));
    const saved=async(p,k)=>JSON.parse(await p.evaluate(x=>localStorage.getItem(x),k));
    const history=async(p,k)=>(await saved(p,k)).history;
    const total=p=>p.textContent("#deckTotal").then(Number);
    async function add(p){const n=await total(p);await p.click("#actions [data-choice=add]");await p.waitForFunction(x=>+document.getElementById("deckTotal").textContent===x,n+1);}
    const first=await open();
    await add(first);
    const k=await key(first);assert.ok(k,"the deck saves");
    assert.equal((await history(first,k)).length,1);
    // Saving recovers on its own when nothing else changed.
    await first.evaluate(()=>{window.failDeck=true;});
    await add(first);
    assert.equal((await history(first,k)).length,1);
    assert.match(await first.innerText("#notices"),/Saving isn.t working/);
    await first.evaluate(()=>{window.failDeck=false;});
    await add(first);
    assert.equal((await history(first,k)).length,3,"unsaved choices are kept and saved once storage works");
    assert.doesNotMatch(await first.innerText("#notices"),/Saving isn.t working/);
    // Another tab saves while this one cannot.
    const second=await open();
    assert.equal((await history(second,k)).length,3);
    await first.evaluate(()=>{window.failDeck=true;});
    await add(first);
    await second.click("#actions [data-choice=skip]");await second.waitForTimeout(400);await add(second);
    const theirs=await saved(second,k);
    assert.equal(theirs.history.length,5);
    await first.evaluate(()=>{window.failDeck=false;});
    await add(first);
    assert.deepEqual(await saved(first,k),theirs,"the other tab's choices must not be overwritten");
    assert.match(await first.innerText("#notices"),/changed in another tab/);
    assert.equal(await total(first),105,"this tab still shows its own choices");
    // Reloading opens the saved version and saves normally again.
    await first.reload();await first.waitForSelector("#stage .card");
    assert.equal(await total(first),104);
    assert.doesNotMatch(await first.innerText("#notices"),/another tab/);
    await add(first);
    assert.equal((await history(first,k)).length,6);
    // A draft also saves its picks' names and basic lands. A blocked tab must leave both alone.
    await first.close();await second.close();
    const draft=deck.cards.slice(0,60).map(c=>c.qty+" "+c.card.name).join("\n");
    for(const flag of ["failDeck","failBuild"]){
      const blank=await ctx.newPage();
      await blank.goto(url);await blank.evaluate(()=>localStorage.clear());await blank.close();
      const one=await open(draft);
      await add(one);
      const id=await key(one),build=id.replace("cs:deck2:","cs:build:");
      const both=async p=>[await saved(p,id),await saved(p,build)];
      assert.equal((await saved(one,build)).names.length,1,"the draft record saves");
      const two=await open(draft);
      await one.evaluate(f=>{window[f]=true;},flag);
      await add(one);
      const mine=await total(one);
      await two.click("#actions [data-choice=skip]");await two.waitForTimeout(400);await add(two);
      if(!await two.isVisible("#basicAmount"))await two.click("#basicDetails > summary");
      await two.fill("#basicAmount","4");await two.click("#addBasics");
      await two.waitForFunction(k=>Object.keys(JSON.parse(localStorage.getItem(k)).basics||{}).length,build);
      const theirs=await both(two);
      await one.evaluate(f=>{window[f]=false;},flag);
      await add(one);
      assert.deepEqual(await both(one),theirs,flag+": the other tab's draft must not be overwritten");
      assert.match(await one.innerText("#notices"),/changed in another tab/);
      assert.equal(await total(one),mine+1,"this tab still shows its own draft");
      await one.click("#newDeckQuick");
      assert.match(await one.innerText("#newDeckStatus"),/changed in another tab.*Copy Whole Deck.*reload/);
      await one.close();await two.close();
    }
    assert.deepEqual(errors,[]);
    console.log(apple?"webkit":"chromium","failed save recovery, two-tab deck and draft conflicts and reload passed");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
