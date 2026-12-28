// node tests/deck-start.playwright.js URL [webkit|chromium]
// Only test profiles. Intercept card services and the clipboard, not the app.
"use strict";
const assert=require("node:assert/strict");
const {webkit,chromium}=require("playwright");
const answeringContext=require("./answer-commander.js");
const CS=require("../core.js");
const decks=require("./fixtures/manafold_precons_c80.json").decks;
const cardsOf=d=>d.cards.map(x=>x.qty+" "+x.card.name).join("\n");
const kaust=cardsOf(decks.find(d=>d.name==="Deadly Disguise"));
const riku=cardsOf(decks.find(d=>d.name==="Mirror Mastery"));
const boss={name:"Krenko, Mob Boss",id:"824b2d73-2151-4e5e-9f05-8f63e2bdcaa9",type_line:"Legendary Creature - Goblin Warrior",
  mana_cost:"{2}{R}{R}",cmc:4,oracle_text:"{T}: Create X 1/1 red Goblin creature tokens, where X is the number of Goblins you control.",
  color_identity:["R"],legalities:{commander:"legal"},keywords:[]};
const picks=require("./fixtures/scryfall_recs.json").data.filter(c=>!kaust.includes(c.name)&&!c.type_line.includes("Land")&&
  c.color_identity.every(k=>k==="R")).slice(0,12);
const cards=[boss,...picks,...decks.flatMap(d=>d.cards.map(x=>x.card))].map(c=>({...c,oracle_id:c.id,
  artist:"Test artist",image_uris:{normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg",
    art_crop:"https://cards.scryfall.io/art_crop/front/"+c.id+".jpg"},legalities:{commander:"legal"},prices:{usd:"1.25"}}));
const cardviews=picks.map(c=>({name:c.name,id:c.id,num_decks:30,potential_decks:100,synergy:.1}));
const url=process.argv[2]||"http://127.0.0.1:8622/",apple=process.argv[3]==="webkit";
async function check(browser,width,height,fill=false){
  const mobile=width<900;
  const chief=cards.find(c=>c.name==="Kaust, Eyes of the Glade");
  const foreign=cards.find(c=>c.type_line.includes("Creature")&&c.color_identity.some(k=>!chief.color_identity.includes(k)));
  const feed=fill?cardviews.concat({name:foreign.name,id:foreign.id,num_decks:100,potential_decks:100,synergy:.5}):cardviews;
  const ctx=await answeringContext(browser,{viewport:{width,height},colorScheme:width===320?"light":"dark",
    hasTouch:mobile,isMobile:mobile,reducedMotion:"reduce",serviceWorkers:"block"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(url)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:feed}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      if(u.pathname==="/cards/named")return r.fulfill({json:cards.find(c=>c.name===u.searchParams.get("exact"))||boss});
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0])).filter(Boolean)
        :u.searchParams.get("q")?.includes("is:commander")?[boss]:picks;
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io")return r.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',contentType:"image/svg+xml"});
    return r.abort();
  });
  const p=await ctx.newPage(),errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?30000:10000);
  const click=s=>mobile?p.tap(s):p.click(s);
  const mode=async name=>click(!mobile&&name==="Deck"?"#sideTabDeck":(mobile?"#tab":"#mode")+name);
  const total=async n=>assert.equal(+(await p.textContent("#deckTotal")),n);
  const last=()=>p.evaluate(()=>JSON.parse(sessionStorage.getItem("cs:last")));
  async function ready(name,n){
    await p.waitForFunction(t=>!document.getElementById("app").hidden&&document.getElementById("cmdFull").textContent.includes(t),name);
    await p.waitForLoadState("networkidle");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await total(n);
  }
  async function open(text,name){
    await p.fill("#exportText",text);await click("#loadBtn");await ready(name,100);
  }
  async function build(){
    await p.fill("#cmdSearch",boss.name);await click("#cmdResults button");await click("#buildBtn");
    await ready("Krenko",1);
  }
  async function add(n){
    await mode("Add");await p.waitForSelector("#stage .card");
    await p.waitForSelector("#actions [data-choice=add]:not([aria-disabled=true])"); // retried clicks scroll the page
    await click("#actions [data-choice=add]");
    await p.waitForFunction(n=>+document.getElementById("deckTotal").textContent===n,n);
  }
  async function whole(){
    if(mobile)await mode("Deck");
    await click("#sideTabDeck");await p.evaluate(()=>window.copied=null);
    await click("#copyDeckBtn");await p.waitForFunction(()=>!!window.copied);
    return p.evaluate(()=>window.copied.trim());
  }
  async function resume(name,n){
    await click("#deckBtn");
    const button=p.locator("#otherDecks button").filter({hasText:name});
    assert.equal(await button.count(),1);
    if(mobile)await button.tap();else await button.click();
    await ready(name,n);
  }
  const saved=()=>p.evaluate(()=>Object.entries(localStorage).filter(([k])=>/^cs:(?:deck2|build|keep|pins|plan|swapUndo):/.test(k)).sort());
  const deckIdentity=()=>p.evaluate(()=>[document.querySelector("#tabBar [aria-current=page]")?.id,
    document.querySelector("#sideTabs [aria-pressed=true]")?.id,document.querySelector("#stage .card")?.innerText,
    Array.from(document.querySelectorAll("#tuneView .tune-pair .glow-card"),c=>c.getAttribute("aria-label"))]);
  async function target(s){
    const dimensions=await p.locator(s).evaluate(el=>{
      const {left,width,top,height}=el.getBoundingClientRect();
      return {width,height,inside:left>=-1&&left+width<=innerWidth+1&&top>=-1&&top+height<=innerHeight+1,
        tapped:el.contains(document.elementFromPoint(left+width/2,top+height/2)),overflow:document.documentElement.scrollWidth-innerWidth};
    });
    assert.ok(dimensions.inside&&dimensions.tapped&&dimensions.height>=44&&dimensions.width>=44&&dimensions.overflow<=1,
      s+" "+JSON.stringify(dimensions));
  }
  async function header(){
    const full=decks.find(d=>d.name==="Deadly Disguise").commanders[0];
    const label=p.locator(mobile?"#cmdName":"#cmdFull");
    await mode("Add");await p.waitForSelector("#stage .card");
    assert.equal(await label.innerText(),full);
    assert.ok((await p.getAttribute("#deckBtn","aria-label")).includes(full));
    assert.doesNotMatch(await p.innerText("#lookingAt"),/\d+ left\b|best for/i);
    // The art and its credit always appear together. On a phone both belong to Your Deck.
    if(mobile){assert.equal(await p.isVisible("#artCredit"),false);await mode("Deck");}
    await p.waitForSelector("#artCredit");
    assert.ok(await p.locator("#artCredit").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(mobile){await mode("Add");await p.waitForSelector("#stage .card");}
    const contrast=await p.locator(mobile?"#deckBtn":"#resetQuick").evaluate(el=>{
      const s=getComputedStyle(el);
      const lum=rgb=>rgb.match(/\d+/g).slice(0,3).reduce((l,c,i)=>{
        const x=+c/255;
        return l+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
      },0);
      const ground=getComputedStyle(el.id==="deckBtn"?el.parentNode:el).backgroundColor,alpha=+(ground.match(/[\d.]+/g)[3]||1);
      return alpha>=.9?(lum(s.color)+.05)/(lum(ground)+.05):0;
    });
    assert.ok(contrast>=7,"Use a readable opaque header control");
    for(const id of ["#deckBtn",...(mobile?[]:["#newDeckQuick","#resetQuick"]),"#filtersBtn","#sortSelect"])await target(id);
    await click("#filtersBtn");await p.waitForSelector("#filterSheet[open]");await click("#filterSheetClose");
    if(mobile){
      await p.evaluate(()=>{
        const s=document.documentElement.style;
        s.setProperty("--tab-top","44px");s.fontSize="125%";
      });
      await mode("Deck");await p.waitForSelector("#sideTabs");
      await p.evaluate(async()=>{
        window.scrollTo({top:600,behavior:"instant"});
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      });
      for(const id of ["#deckBtn","#sideTabDeck","#sideTabPicks","#openMap"])await target(id);
      assert.ok(await label.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().top>=44));
      assert.ok(await p.evaluate(()=>document.querySelector(".deck-side-head").getBoundingClientRect().top>=
        document.querySelector(".deckbar").getBoundingClientRect().bottom-1),"stacked headers overlap");
      await click("#deckBtn");await target("#resetChoices");await click("#resetChoices");await p.waitForSelector("#resetDialog[open]");await click("#resetCancel");
      await p.evaluate(()=>{
        const s=document.documentElement.style;
        s.removeProperty("--tab-top");s.fontSize="";
      });
      await mode("Add");await total(100);
    }
    console.log(width,"full header, readable reset, list controls and restored deck",contrast.toFixed(1));
  }
  async function choose(route){
    if(await p.isVisible("#newDeckQuick")){await target("#newDeckQuick");await click("#newDeckQuick");}
    else{await target("#deckBtn");await click("#deckBtn");await target("#newDeckFromSheet");await click("#newDeckFromSheet");}
    await p.waitForSelector("#newDeckDialog[open]");
    if(!route&&process.env.UX_VIEWS)await p.screenshot({path:process.env.UX_VIEWS+"/"+width+"-new.png"});
    await target("#quickImport");await target("#quickBuild");
    if(!route){
      await p.keyboard.press("Escape");await p.waitForSelector("#newDeckDialog",{state:"hidden"});
      return;
    }
    await click("#quick"+route);
    const field=route==="Import"?"#exportText":"#cmdSearch";
    await p.waitForSelector(field+":focus");
    await target(field);await target("#backBtn");
    assert.equal(await p.inputValue(field),"");
    if(route==="Build")assert.ok(await p.isDisabled("#buildBtn"),"stale commander selected");
    assert.ok(!(await p.isVisible("#startOverBtn")));
  }
  async function keyboardImport(){
    const previous=await last(),state=await saved(),foot=mobile?34:0;
    // Simulate keyboard contraction and a nonzero bottom inset. Focus, blur and
    // button events come from the page. Never auto-scroll a hidden target into view.
    async function resize(open){
      if(mobile)await p.setViewportSize({width,height:open?(width===320?308:495):height});
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    }
    async function hit(s,tap=false){
      const rect=await p.locator(s).evaluate(el=>{
        const {left,top,width,height,bottom}=el.getBoundingClientRect();
        const x=left+width/2,y=top+height/2;
        const clear=[top+2,y,bottom-2].every(v=>el.contains(document.elementFromPoint(x,v)));
        return {x,y,top,bottom,left,width,height,clear,vh:visualViewport.height,overflow:document.documentElement.scrollWidth-innerWidth};
      });
      assert.ok(rect.clear&&rect.width>=44&&rect.height>=44&&rect.left>=0&&rect.left+rect.width<=width+1&&
        rect.top>=0&&rect.bottom<=rect.vh-foot+1&&rect.overflow<=1,s+" "+JSON.stringify(rect));
      if(tap)await (mobile?p.touchscreen.tap(rect.x,rect.y):p.mouse.click(rect.x,rect.y));
    }
    await p.evaluate(foot=>{
      document.documentElement.style.fontSize="125%";
      if(foot)document.documentElement.style.setProperty("--tab-bottom",foot+"px");
    },foot);
    await choose(); // Escape closes the chooser without changing the active draft.
    for(const accept of [false,true]){
      await choose("Import");
      await hit("#exportText",true);
      await resize(true);
      await p.waitForSelector("#exportText:focus");
      await hit("#exportText");await hit("#backBtn");await hit("#loadBtn");
      await p.keyboard.insertText("1 Sol Ring");
      if(accept)await p.evaluate(text=>navigator.clipboard.readText=async()=>text,riku);
      await hit("#pasteBtn",true);
      if(!accept){
        await p.waitForSelector("#setupMsg:not(:empty)");
        await p.keyboard.press("Escape");
        assert.equal(await p.inputValue("#exportText"),"1 Sol Ring");
        await hit("#backBtn",true);await resize(false);await p.waitForSelector("#app");
        await total(2);assert.deepEqual(await last(),previous);assert.deepEqual(await saved(),state);
      }else{
        await p.waitForSelector("#loadBtn:focus"); // Paste moved focus off the field.
        await resize(false);assert.equal(await p.inputValue("#exportText"),riku);
        await hit("#exportText",true);await p.waitForSelector("#exportText:focus");
        await resize(true);await hit("#exportText");await hit("#loadBtn",true);
        await resize(false);await ready("Riku",100);
      }
    }
    await p.evaluate(()=>{
      document.documentElement.style.removeProperty("font-size");
      document.documentElement.style.removeProperty("--tab-bottom");
    });
    console.log(width,"125% text, clipboard denial, Back and pasted import",mobile?"with simulated keyboard and 34 px inset":"on desktop");
  }
  async function cancelEach(name,n){
    const previous=await last();
    assert.ok(previous.commander.includes(name));
    for(const [tab,route] of [["Add","Build"],["Cut","Import"],["Tune","Build"],["Deck","Import"]]){
      await mode(tab);await p.waitForLoadState("networkidle");
      if(!mobile)await p.evaluate(()=>window.scrollTo(0,0)); // on a busy computer the test's own click can scroll the page
      const screen=await deckIdentity(),state=await saved();
      await choose();
      assert.deepEqual(await deckIdentity(),screen,tab+" dialog cancel");
      await choose(route);await click("#backBtn");await p.waitForSelector("#app");
      await total(n);assert.deepEqual(await last(),previous);
      assert.deepEqual(await deckIdentity(),screen,tab+" setup cancel");
      assert.deepEqual(await saved(),state,tab+" mutated saves");
      await click("#deckBtn");await click("#newDeckSheetBtn");
      const label="Return to "+previous.commander;
      const back=p.getByRole("button",{name:label,exact:true});
      await back.waitFor();await target("#backBtn");
      assert.ok((await back.innerText()).includes(label));
      assert.ok(await back.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(mobile)await back.tap();else await back.click();
      await p.waitForSelector("#app");await total(n);
      assert.deepEqual(await deckIdentity(),screen,tab+" collection return");
      assert.deepEqual(await saved(),state,tab+" collection changed choices");
    }
    await click("#deckBtn");await p.waitForSelector("#currentDeckLabel");
    if(process.env.UX_VIEWS)await p.screenshot({path:process.env.UX_VIEWS+"/"+width+"-decks-"+name+".png"});
    assert.match(await p.innerText("#currentDeckLabel"),/current|active|open now/i);
    assert.match(await p.innerText("#curDeckName"),new RegExp(name));
    await p.waitForSelector("#curDeckMana");
    const commander=cards.find(c=>c.name===previous.commander);
    assert.ok((await p.innerText("#curDeckMana")).includes("Mana value "+commander.cmc));
    assert.equal(await p.locator("#otherDecks button").filter({hasText:name}).count(),0);
    await click("#newDeckSheetBtn");await click("#backBtn");
    assert.deepEqual(await last(),previous,"collection cancel lost reload pointer");
    await p.reload({waitUntil:"domcontentloaded"});await ready(name,n);
    console.log(width,name,"canceled from four views and collection, active deck restored on reload");
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    if(fill){
      // A draft plus a separately chosen card. The displayed count includes the commander.
      const options=cards.filter(c=>!c.type_line.includes("Land")&&!c.type_line.includes("Legendary")&&
        c.color_identity.every(k=>chief.color_identity.includes(k))&&!picks.some(x=>x.name===c.name));
      const base=[chief,...[...new Map(options.map(x=>[x.name,x])).values()].slice(0,55)].map(c=>"1 "+c.name).join("\n");
      await p.fill("#exportText",base);await click("#loadBtn");await ready(chief.name,56);
      // Verify the proposal from the actual imported cards, before making any picks.
      assert.equal(await whole(),base);
      const spells=base.split("\n").map(line=>CS.slimCard(cards.find(c=>c.name===line.slice(2))));
      const goal=CS.buildLandTarget(spells,CS.deckProfile(spells,chief.name));
      const mix=CS.basicsFor(spells,chief.color_identity,goal);
      assert.deepEqual(Object.keys(mix).sort(),["Forest","Mountain","Plains"]);
      const expected=Object.entries(mix).map(([name,n])=>n+" "+name).sort();
      await p.waitForSelector("#basicOffer");
      if(!await p.isVisible("#basicAmount"))await click("#basicDetails > summary");
      assert.equal(Number(await p.inputValue("#basicAmount")),goal);
      const preview=await p.innerText("#basicOffer");
      for(const entry of expected)assert.ok(preview.includes(entry),entry+" absent from "+preview);
      await click("#addBasics");await total(56+goal);
      async function checkChanges(n, batch) {
        await click("#sideTabPicks");
        await click('[data-list="add"]');
        for (const sel of ["#segAdd","#addedCount"]) assert.equal(+(await p.textContent(sel)),n);
        assert.equal(await p.isVisible("#addedEmpty"),n===0);
        assert.equal(await p.isVisible("#addedBasics"),!!batch.length);
        for(const line of batch)assert.ok((await p.innerText("#addedBasics")).includes(line));
        if(n&&batch.length)assert.equal(await p.isVisible("#copyBtn"),n>batch.reduce((s,l)=>s+parseInt(l),0));
        await click("#sideTabDeck");
      }
      const withBasics=await whole();
      await checkChanges(goal,expected);
      assert.match(await p.innerText("#deckGallery"),new RegExp("Lands \\("+goal+"\\)"));
      assert.ok(withBasics.startsWith(base+"\n"));
      assert.deepEqual(withBasics.slice(base.length+1).split("\n").sort(),expected);
      await click("#undoBasics");await total(56);
      await checkChanges(0,[]);
      assert.doesNotMatch(await p.innerText("#deckGallery"),/Added basics/);
      assert.equal(await whole(),base);
      console.log(width,"draft basics",mix,"exact export and undo");
      await add(57);
      const prior=await whole();assert.ok(prior.startsWith(base+"\n1 "));
      const start=p.getByRole("button",{name:"Fill to 100",exact:true});
      await start.waitFor();
      await target("#deckNext");
      await click("#deckNext");
      await p.waitForSelector("#stage .review-hint");
      await total(100);
      const complete=await whole();
      assert.equal(await p.isVisible("#addBasics"),false,"basic suggestion at 100");
      assert.ok(complete.startsWith(prior+"\n"));
      const added=complete.slice(prior.length+1).split("\n");
      const quantity=lines=>lines.reduce((sum,line)=>sum+parseInt(line,10),0);
      assert.equal(quantity(added),43);
      assert.ok(!added.includes("1 "+foreign.name),"out-of-color card in fill");
      const basic=added.filter(x=>/^\d+ (Forest|Plains|Mountain|Island|Swamp)$/.test(x));
      assert.ok(quantity(basic)>0&&quantity(basic)<43,"expected spells and basics");
      await checkChanges(44,basic);
      for(const line of basic)assert.ok(chief.color_identity.includes(({Forest:"G",Plains:"W",Mountain:"R",Island:"U",Swamp:"B"})[line.split(" ")[1]]));
      assert.equal(await start.isVisible(),false);
      const undo=p.getByRole("button",{name:"Undo Fill",exact:true});
      await undo.waitFor();await target("#undoFill");await undo.click();
      await total(57);assert.equal(await whole(),prior);
      await checkChanges(1,[]);
      await p.reload({waitUntil:"domcontentloaded"});await ready(chief.name,57);
      assert.equal(await whole(),prior);assert.deepEqual(errors,[]);
      console.log(width,"56 + manual pick + 43 filled including",quantity(basic),"basics, undo and reload passed");
      await click("#sideTabPicks");await click('[data-list="add"]');await click("#copyBtn");
      await p.waitForFunction(()=>document.querySelector("#copyMsg").textContent.includes("Copied 1 new card"));
      const one=prior.split("\n").at(-1);
      assert.equal(await p.evaluate(()=>window.copied.trim()),one);
      await click("#addedList .rowbtn");await total(56);
      assert.equal(await p.locator("#copyMsg button").count(),0,"retry must never change from picks to the entire draft");
      assert.equal(await p.evaluate(()=>window.copied.trim()),one);
      assert.equal(await whole(),base);
      console.log(width,"removing the final copied pick retires its retry");
      // A new draft can have all the same basic names as the suggested batch.
      // The exported copies must be absorbed exactly once by Update List.
      await choose("Import");
      const seed="1 "+chief.name+"\n1 Forest\n1 Plains\n1 Mountain";
      await p.fill("#exportText",seed);await click("#loadBtn");await ready(chief.name,4);
      if(mobile){if(await p.isVisible("#basicJump"))await click("#basicJump");else{await mode("Deck");await click("#sideTabDeck");}}
      await click("#basicDetails summary");await p.fill("#basicAmount","8");
      await click("#addBasics");await total(12);
      const copied=await whole();assert.equal(quantity(copied.split("\n")),12);
      await click("#deckBtn");await click("#newDeckSheetBtn");await click("#changeDeckBtn");
      await p.fill("#exportText",copied);await click("#loadBtn");await ready(chief.name,12);
      assert.equal(await whole(),copied);assert.deepEqual(errors,[]);
      console.log(width,"updated draft retains the exact 12 cards including repeated basics");
      return;
    }
    await open(kaust,"Kaust");await header();await add(101);
    const first=await whole();
    assert.equal(await p.isVisible("#addBasics"),false,"basic suggestion at 101");
    assert.ok(first.startsWith(kaust+"\n1 "));
    await cancelEach("Kaust",101);
    assert.equal(await whole(),first);
    await choose("Build");await build();await add(2);
    const draft=await whole();
    assert.ok(draft.startsWith("1 "+boss.name+"\n1 "));
    await cancelEach("Krenko",2);
    assert.equal(await whole(),draft);
    await keyboardImport();assert.equal(await whole(),riku);
    await resume("Krenko",2);assert.equal(await whole(),draft);
    await resume("Kaust",101);assert.equal(await whole(),first);
    await resume("Riku",100);assert.equal(await whole(),riku);
    // Quantity and printing changes can share a list identity. A new import must never replace that list.
    const before=await saved();
    await choose("Import");await p.fill("#exportText",kaust.replace(/^(\d+) /m,"2 "));
    await click("#loadBtn");await p.waitForSelector("#setupError:not(:empty)");
    assert.match(await p.innerText("#setupError"),/Nothing was replaced/);
    await click("#backBtn");assert.equal(await whole(),riku);
    assert.deepEqual(await saved(),before);
    await resume("Kaust",101);assert.equal(await whole(),first);
    assert.equal((await saved()).filter(([k])=>k.startsWith("cs:build:")).length,1);
    console.log(width,"import to build to import, exact restored exports and unchanged saved counts");
    assert.deepEqual(errors,[]);
  }catch(e){console.error(width,errors,(await p.innerText("body")).slice(0,950));throw e;}
  finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{for(const [w,h] of (apple?[[320,568],[390,844]]:[[1363,936]])){
    await check(browser,w,h);await check(browser,w,h,true);
  }}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
