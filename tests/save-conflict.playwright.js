// Usage: node tests/save-conflict.playwright.js URL [chromium|webkit]
// A failed save in one tab must never overwrite newer choices from another tab.
"use strict";
const {chromium,webkit}=require("playwright");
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
    const ctx=await browser.newContext({viewport:{width:1200,height:900},reducedMotion:"reduce",serviceWorkers:"block"});
    await ctx.route("https://cards.scryfall.io/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
    await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
    await ctx.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",
      cardviews:picks.map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:.1}))}]}}}}));
    await ctx.route("https://api.scryfall.com/**",r=>{
      const ids=r.request().postDataJSON()?.identifiers;
      return r.fulfill({json:{data:ids?ids.map(x=>cards.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):picks,has_more:false}});
    });
    const errors=[];
    async function open(){
      const p=await ctx.newPage();
      p.setDefaultTimeout(10000);p.on("pageerror",e=>errors.push(e.message));
      // Deck writes fail only while this tab's flag is set, as when storage is full.
      await p.addInitScript(()=>{
        const write=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){
          if(window.failDeck&&this===localStorage&&k.startsWith("cs:deck2:"))throw new DOMException("full","QuotaExceededError");
          return write.call(this,k,v);
        };
      });
      await p.goto(url);
      await p.fill("#exportText",list);await p.click("#loadBtn");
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
    assert.deepEqual(errors,[]);
    console.log(apple?"webkit":"chromium","failed save recovery, two-tab conflict and reload passed");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
