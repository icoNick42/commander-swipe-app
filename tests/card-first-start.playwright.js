// node tests/card-first-start.playwright.js URL [webkit|chromium]
// A new draft opens on a real card. No plan is asked for, set or implied.
// Decks start through the page. Only card services and the clipboard are fixtures.
"use strict";
const {chromium,webkit}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const CS=require("../core.js");
const url=process.argv[2]||"http://127.0.0.1:8650/",base=new URL(".",url).href,apple=process.argv[3]==="webkit";
const data=f=>require("./fixtures/"+f).data;
const five=data("scryfall_five_decks.json"),c11=data("scryfall_c11_strategies.json"),
  zimone=data("scryfall_deck_zimone.json"),zurgo=data("scryfall_deck.json"),recs=data("scryfall_recs.json");
const list=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8").trim();
// FDN 204, https://scryfall.com/card/fdn/204/krenko-mob-boss
const krenko={name:"Krenko, Mob Boss",id:"824b2d73-2151-4e5e-9f05-8f63e2bdcaa9",layout:"normal",type_line:"Legendary Creature - Goblin Warrior",
  mana_cost:"{2}{R}{R}",cmc:4,oracle_text:"{T}: Create X 1/1 red Goblin creature tokens, where X is the number of Goblins you control.",
  color_identity:["R"],keywords:[]};
const HENZIE='Henzie "Toolbox" Torre',KRENKO=krenko.name,AESI="Aesi, Tyrant of Gyre Strait",GIADA="Giada, Font of Hope";
const dress=c=>({...c,oracle_id:c.oracle_id||c.id,artist:"Test Artist",legalities:{commander:"legal"},prices:{usd:"1.25"},image_uris:{
  normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg",art_crop:"https://cards.scryfall.io/art_crop/front/"+c.id+".jpg"}});
const leaders=[five.find(c=>c.name===HENZIE),krenko,zimone.find(c=>c.name===AESI),c11.find(c=>c.name===GIADA)].map(dress);
assert.ok(leaders.every(c=>c.name),"fixture commanders");
const pool=[...new Map(five.concat(recs,c11,zimone).filter(c=>c.oracle_text&&!c.card_faces&&!c.name.includes("//")&&
  !c.type_line.includes("Land")&&!leaders.some(l=>l.name===c.name)).map(c=>[c.name,dress(c)])).values()];
const all=leaders.concat(pool,zurgo.map(c=>c.card_faces?{...c,legalities:{commander:"legal"}}:dress(c)));
const inColors=(c,l)=>c.color_identity.every(k=>l.color_identity.includes(k));
// Equal play rates, so the app's own card reading and any chosen plan decide the order.
const feed=l=>pool.filter(c=>inColors(c,l))
  .map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:.05}));
const svg=name=>'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" rx="24" fill="#394052"/><text x="28" y="60" font-size="24" fill="#fff">'+
  name.replace(/&/g,"&amp;").replace(/</g,"&lt;")+'</text></svg>';

async function open(browser,width,height,broken=false,holdTags=false){
  const phone=width<900,errors=[];
  const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,reducedMotion:"reduce",
    serviceWorkers:"block",colorScheme:width===320?"light":"dark"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>{window.copied=t;}}}));
  let tagsAsked=false,releaseTags;const tagsGate=new Promise(resolve=>releaseTags=resolve);
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(holdTags&&req.url().startsWith(base)&&u.pathname.endsWith("/data/card_tags.json")){tagsAsked=true;return tagsGate.then(()=>r.continue());}
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com"){
      const slug=u.pathname.split("/").pop().replace(".json","");
      const leader=all.find(c=>/^Legendary/.test(c.type_line)&&CS.commanderSlug(c.name)===slug)||leaders[0];
      return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"topcards",cardviews:feed(leader)}]}}}});
    }
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      if(u.pathname==="/cards/named")return r.fulfill({json:all.find(c=>c.name===u.searchParams.get("exact"))||leaders[0]});
      const ids=req.postDataJSON()?.identifiers,q=(u.searchParams.get("q")||"").toLowerCase();
      const cards=ids?ids.map(x=>all.find(c=>x.id===c.id||x.name===c.name||(x.name&&x.name===c.name.split(" // ")[0])||
        (x.set&&x.set===c.set&&x.collector_number===c.collector_number))).filter(Boolean):
        q.includes("is:commander")?leaders.filter(c=>q.includes(c.name.split(/[ ,]/)[0].toLowerCase())):pool;
      return r.fulfill({json:{data:cards,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io"){
      if(broken&&u.pathname.startsWith("/normal/"))return r.abort();
      return r.fulfill({contentType:"image/svg+xml",body:svg((all.find(c=>u.pathname.includes(c.id))||{name:"Card"}).name)});
    }
    errors.push("Unexpected request "+u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(url.startsWith("https:")?30000:12000);
  const click=s=>phone?p.tap(s):p.click(s);
  const name=()=>p.textContent("#stage .cardname");
  const total=()=>p.evaluate(()=>+document.querySelector("#deckTotal").textContent);
  const stored=re=>p.evaluate(s=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>new RegExp(s).test(k)).sort()),re);
  const plans=()=>stored("^cs:(deckPlan|plan):");
  // Late card data can re-rank a deck. Wait for the same top card twice.
  async function settle(leader,n){
    await p.waitForFunction(([name,n])=>!document.getElementById("app").hidden&&document.getElementById("cmdFull").textContent===name&&
      +document.getElementById("deckTotal").textContent===n,[leader,n]);
    await p.waitForSelector("#stage .card");
    for(let last="",i=0;i<20;i++){
      await p.waitForTimeout(350);
      const now=await p.locator("#stage .cardname").allTextContents().then(x=>x[0]||"");
      if(now&&now===last)return;
      last=now;
    }
    throw Error("The first card kept changing");
  }
  async function build(leader,tile=false){
    if(await p.isVisible("#app")){
      // The header holds only Decks on a phone with just a commander. New Deck is inside it.
      if(await p.isVisible("#newDeckQuick"))await click("#newDeckQuick");
      else{await click("#deckBtn");await click("#newDeckFromSheet");}
      await click("#quickBuild");await p.waitForSelector("#cmdSearch:focus");
    }
    if(tile){
      const button=p.locator("#starterGrid button").filter({hasText:leader});
      if(phone)await button.tap();else await button.click();
      // The chosen commander takes the ideas' place, so it stays on screen with the table choice.
      await p.waitForSelector("#chosenCmd");
      assert.equal(await p.isVisible("#starterGrid"),false);assert.ok(await p.isVisible("#buildBtn"));
      const note=await p.innerText("#ideaNote");
      assert.ok(note.includes(leader));assert.match(note,/can set a plan later in Your Deck/);
      assert.doesNotMatch(note,/change the plan/i,"no plan exists yet");
    }else{await p.fill("#cmdSearch",leader);await click("#cmdResults button");}
    await click("#buildBtn");await settle(leader,1);
  }
  /** A player's pace: the app ignores a repeat within a quarter second as a double tap. */
  let tapped=0;
  const pace=async()=>{const left=tapped+300-Date.now();if(left>0)await p.waitForTimeout(left);};
  async function edgeTap(selector){
    const r=await p.locator(selector).evaluate(el=>{const q=el.getBoundingClientRect(),x=q.left+q.width/2,y=q.bottom-2;return {x,y,clear:el.contains(document.elementFromPoint(x,y)),w:q.width,h:q.height};});
    assert.ok(r.clear&&r.w>=44&&r.h>=44,selector+" lower edge "+JSON.stringify(r));
    await p.touchscreen.tap(r.x,r.y);
  }
  async function press(choice){
    const before=await name(),sel="#actions [data-choice="+choice+"]";
    await pace();
    await p.waitForSelector(sel+":not([aria-disabled])");
    if(phone&&await p.locator("#app.draft-add-flow").count())await edgeTap(sel);else await click(sel);
    tapped=Date.now();
    await p.waitForFunction(b=>{const x=document.querySelector("#stage .cardname");return x&&x.textContent!==b;},before);
  }
  async function undo(want){
    await pace();
    await p.waitForSelector("#undoBtn:not([aria-disabled])"); // a repeated Undo waits half a second
    if(phone&&await p.locator("#app.draft-add-flow").count())await edgeTap("#undoBtn");else await click("#undoBtn");
    tapped=Date.now();
    await p.waitForFunction(w=>{const x=document.querySelector("#stage .cardname");return x&&x.textContent===w;},want);
  }
  /** The next `n` cards in order. Undo returns the deck as it was. */
  async function order(n){
    const seen=[await name()];
    while(seen.length<n){await press("skip");seen.push(await name());}
    for(let i=n-2;i>=0;i--)await undo(seen[i]);
    return seen;
  }
  async function tab(name){
    if(name==="Deck"&&!phone)return;
    await click((phone?"#tab":"#mode")+name);
  }
  async function sheet(){
    await tab("Deck");await click('[data-side="analysis"]');await click("#planChangeBtn");await p.waitForSelector("#planSheet[open] #planAsk");
  }
  async function exported(){
    await tab("Deck");await click("#sideTabDeck");await p.evaluate(()=>{window.copied=null;});
    await click("#copyDeckBtn");await p.waitForFunction(()=>window.copied);
    const text=await p.evaluate(()=>window.copied.replace(/\r/g,"").trim());
    await tab("Add");return text;
  }
  return {ctx,p,phone,errors,click,name,total,stored,plans,settle,build,press,undo,order,tab,sheet,exported,width,height,releaseTags,tagsAsked:()=>tagsAsked};
}

const measure=p=>p.evaluate(()=>{
  const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height};};
  const targets=["#deckBtn","#pileBtn","#filtersBtn","#sortSelect","#stage details.why > summary","#actions button","#tabBar button"]
    .flatMap(s=>Array.from(document.querySelectorAll(s),el=>[s,el])).filter(([,el])=>el.getClientRects().length).map(([s,el])=>{
      const r=el.getBoundingClientRect(),x=r.left+r.width/2;
      return {s,w:r.width,h:r.height,clear:[r.top+3,r.top+r.height/2,r.bottom-3].every(y=>el.contains(document.elementFromPoint(x,y)))};
    });
  return {card:box("#stage .card"),actions:box("#actions"),bar:box("#tabBar"),header:box("#app .deckbar"),targets,
    count:box("#stripCount"),badge:!!document.querySelector("#stage .badge"),overflow:document.documentElement.scrollWidth-innerWidth,vh:innerHeight,vw:innerWidth};
});
/** Before any scrolling: the whole card, then the choices, then the tab bar. */
async function fits(t){
  await t.p.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0);
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done))));});
  const m=await measure(t.p),info=JSON.stringify(m);
  assert.ok(m.overflow<=1&&m.card.left>=-1&&m.card.right<=m.vw+1,"overflow "+info);
  assert.ok(Math.abs(m.card.width/m.card.height-488/680)<.02,"card shape "+info);
  assert.ok(m.card.top>=m.header.bottom-1&&m.card.bottom<=m.actions.top+1&&m.card.bottom<=m.vh,"whole card "+info);
  if(!t.phone){assert.ok(m.actions.bottom<=m.vh,info);return m;}
  assert.ok(m.actions.bottom<=m.bar.top-4,"choices clear the tab bar "+info);
  assert.ok(m.count.width>0&&m.count.top>=m.header.top&&m.count.bottom<=m.header.bottom&&m.count.right<=m.vw,"one visible count in header "+info);
  for(const x of m.targets)assert.ok(x.w>=44&&x.h>=44&&x.clear,"touch target "+JSON.stringify(x)+info);
  return m;
}
async function draftCardFlow(t,leader,first,n=1){
  const {p}=t,l=leaders.find(c=>c.name===leader),shown=pool.find(c=>c.name===first);
  assert.equal(await p.locator("#planAsk").count(),0,"no plan form");
  assert.equal(await p.locator("dialog[open]").count(),0);
  assert.doesNotMatch(await p.innerText("#app .swipecol"),/how do you want to play|use this plan|not sure yet|how to win|for your build/i);
  assert.equal(await t.total(),n);
  assert.ok(shown&&inColors(shown,l),"a real card in this commander's colors: "+first);
  if(!t.phone)return;
  for(const s of ["#stripMeters","#basicJump","#artCredit","#newDeckQuick","#resetQuick","#quickLists [data-feature=best]",
    "#quickLists [data-feature=closers]","#quickLists [data-feature=combos]"])assert.equal(await p.isVisible(s),false,s+" at 1/100");
  for(const s of ["#deckBtn","#pileBtn","#filtersBtn","#stripCount"])assert.equal(await p.isVisible(s),true,s+" at 1/100");
  assert.equal(await p.locator("#stripCount").evaluate(e=>+e.firstChild.nodeValue),n);
  assert.equal(await p.locator("#stripCount").evaluate(e=>e.parentNode.id),"deckBtn");
  assert.equal(await p.locator("#stage details.why").count(),0,"generic details replaced by card inspect");
  assert.ok(await p.locator("#keysLine").evaluate(e=>e.offsetHeight<=1),"redundant swipe instruction is screen-reader-only");
  assert.equal((await p.innerText("#cmdName")).trim(),leader);
  assert.deepEqual(await p.locator("#tabBar button > span:not([aria-hidden]):not(.vh)").allInnerTexts(),["Add Cards","Cut Cards","Tune Deck","Your Deck"]);
}

async function check(browser,width,height){
  const t=await open(browser,width,height),{p,phone}=t,neutral={};
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    for(const [leader,tile] of [[HENZIE,true],[KRENKO],[AESI],[GIADA]]){
      await t.build(leader,tile);
      const first=await t.name();
      await draftCardFlow(t,leader,first);
      assert.deepEqual(await t.plans(),{},"entry writes no plan");
      assert.equal(await p.isVisible("#activePlanBtn"),false,"no active indicator for unchosen plans");
      assert.ok((await p.getAttribute("#stage .card img","alt")).startsWith(first+". "));
      await p.waitForFunction(()=>{const i=document.querySelector("#stage .card img");return i&&i.complete&&i.naturalWidth>0;});
      const m=await fits(t);
      // The earlier Add layout gave Henzie a 133 px card at 320.
      // A combo button under the card takes its own 44 px row.
      if(width===320&&!m.badge)assert.ok(m.card.width>=160,JSON.stringify(m));
      if(width===390)assert.ok(m.card.width>=(height>800?300:200),JSON.stringify(m));
      if(phone){
        const art=p.locator("#stage .card");await art.tap();await p.waitForSelector("#cardView[open]");
        assert.equal(await p.getAttribute("#cardViewImg","alt"),await p.getAttribute("#stage .card img","alt"));
        await p.locator("#cardView .viewbar button").first().tap();await p.waitForSelector("#cardView",{state:"hidden"});
        assert.equal(await t.total(),1);assert.equal(await t.name(),first);
        // Keyboard inspection stays read-only, while swipe/buttons continue to choose cards.
        await art.focus();await p.keyboard.press("Enter");await p.waitForSelector("#cardView[open]");
        await p.keyboard.press("Escape");await p.waitForSelector("#cardView",{state:"hidden"});
      }
      if(process.env.UX_VIEWS)await p.screenshot({path:path.join(process.env.UX_VIEWS,width+"-first-"+CS.commanderSlug(leader)+".png")});
      if(!phone){await p.locator("#stage .card[role=button]").focus();await p.keyboard.press("ArrowLeft");await p.waitForFunction(n=>document.querySelector("#stage .cardname")?.textContent!==n,first);await p.locator("#stage .card[role=button]").focus();await p.keyboard.press("z");await p.waitForFunction(n=>document.querySelector("#stage .cardname")?.textContent===n,first);}

      // A skip keeps the draft at one card; a real reason may change the art height, but decision controls may not move into the tab bar.
      await t.press("skip");
      assert.equal(await t.total(),1);
      if(phone){
        assert.equal(await p.textContent("#status"),"Skipped: "+first);
        assert.doesNotMatch(await p.innerText("#lookingAt"),/^Skipped:/);
        assert.equal(await p.isVisible("#stripMeters"),false);
        assert.ok(Math.abs((await fits(t)).actions.bottom-m.actions.bottom)<=2,"the decision row stays put");
      }
      await t.undo(first);
      // Card-first stays intact as a draft grows, including reload and changing a decision.
      await t.press("add");
      assert.equal(await t.total(),2);
      const second=await t.name();
      await draftCardFlow(t,leader,second,2);await fits(t);
      await t.press("add");assert.equal(await t.total(),3);
      const third=await t.name();await draftCardFlow(t,leader,third,3);await fits(t);
      await t.press("skip");assert.equal(await t.total(),3);await draftCardFlow(t,leader,await t.name(),3);await fits(t);
      await t.undo(third);await t.undo(second);assert.equal(await t.total(),2);
      await t.undo(first);await draftCardFlow(t,leader,first);
      await t.press("maybe");assert.equal(await p.textContent("#segMaybe"),"1");await t.undo(first);
      neutral[leader]=await t.order(4);
      assert.equal(await t.exported(),"1 "+leader);
      assert.deepEqual(await t.plans(),{},"choices and export write no plan");
      console.log(width,leader,JSON.stringify(neutral[leader]),"card",Math.round(m.card.width)+"x"+Math.round(m.card.height),
        "actions end",Math.round(m.actions.bottom),"tab bar",Math.round(m.bar.top));
    }
    assert.equal(Object.keys(await t.stored("^cs:build:")).length,4);

    if(phone){
      // Another list keeps a labeled way back.
      const first=await t.name();
      await t.click("#pileBtn");await t.click('#pileSheet [data-pile="role:ramp"]');
      await p.waitForSelector("#quickLists [data-feature=best]",{state:"visible"});
      assert.equal(await p.isVisible("#stripMeters"),false);
      await t.click("#quickLists [data-feature=best]");await t.settle(GIADA,1);
      assert.equal(await t.name(),first);
      assert.equal(await p.isVisible("#quickLists [data-feature=best]"),false);
      // Every tab has the same slim deck bar. New Deck and Reset Choices are one tap inside it.
      const bars=[];
      for(const name of ["Cut","Tune","Deck","Add"]){
        await t.tab(name);bars.push(await p.locator("#app .deckbar").evaluate(e=>e.offsetHeight));
        assert.equal(await p.isVisible("#newDeckQuick")||await p.isVisible("#resetQuick"),false,name);
        await t.click("#deckBtn");await p.waitForSelector("#deckSheet[open]");
        assert.ok(await p.isVisible("#newDeckFromSheet")&&await p.isVisible("#resetChoices"),name);
        await p.keyboard.press("Escape");await p.waitForSelector("#deckSheet",{state:"hidden"});
      }
      assert.ok(bars.every(h=>h===bars[0]&&h<=60),"one bar height on every tab: "+bars);
      await t.tab("Add");await fits(t);
      await enlarged(t);
    }
    await plan(t,neutral);
    await imported(t);
    assert.deepEqual(t.errors,[]);
    console.log(width,"immediate card, neutral entry, undo, explicit plan, separate decks and import passed");
  }catch(e){console.error(width,t.errors,(await p.innerText("body")).slice(0,900));throw e;}
  finally{await t.ctx.close();}
}

async function enlarged(t){
  const {p,width,height}=t;
  const reach=async()=>{
    for(const s of ["#deckBtn","#pileBtn","#filtersBtn","#actions .skip","#actions .maybe","#actions .add","#undoBtn"]){
      const r=await p.locator(s).evaluate(async el=>{
        el.scrollIntoView({block:"center",behavior:"instant"});
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        const b=el.getBoundingClientRect();
        return {w:b.width,h:b.height,clear:[b.top+3,b.top+b.height/2,b.bottom-3].every(y=>el.contains(document.elementFromPoint(b.left+b.width/2,y)))};
      });
      assert.ok(r.w>=44&&r.h>=44&&r.clear,s+" reachable "+JSON.stringify(r));
    }
    const m=await measure(p);
    assert.ok(m.overflow<=1&&Math.abs(m.card.width/m.card.height-488/680)<.02,JSON.stringify(m));
  };
  const style=(k,v)=>p.evaluate(async([k,v])=>{
    document.documentElement.style.setProperty(k,v);
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  },[k,v]);
  await style("--tab-bottom","34px");await fits(t);
  await style("font-size","125%");await reach();
  await style("font-size","200%");await reach();
  await style("font-size","125%");
  // A layout-only label. The deck and its saves keep their own name.
  const real=await p.textContent("#cmdName"),long="Vhal, Candlekeep Researcher + Passionate Archaeologist";
  await p.evaluate(text=>{document.getElementById("cmdName").textContent=text;},long);await p.waitForTimeout(250);
  assert.ok(await p.locator("#cmdName").evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),"whole long name");
  await reach();
  await p.evaluate(text=>{document.getElementById("cmdName").textContent=text;},real);
  await style("font-size","");
  await p.setViewportSize({width:height,height:width});await p.waitForTimeout(250);await reach();
  await p.setViewportSize({width,height});await style("--tab-bottom","");await p.waitForTimeout(250);await fits(t);
}

/** Resume a saved draft from Decks. */
async function resume(t,leader,n=1){
  await t.click("#deckBtn");
  const row=t.p.locator("#otherDecks button").filter({hasText:leader});
  if(t.phone)await row.first().tap();else await row.first().click();
  await t.settle(leader,n);
}
async function plan(t,neutral){
  const {p}=t;
  await resume(t,HENZIE);
  assert.deepEqual(await t.order(4),neutral[HENZIE],"same neutral cards after switching decks");
  const plain=await t.order(10);
  // An earlier version stored Skip as a record. It still reads as no plan and stays as saved.
  const id=Object.keys(await t.stored("^cs:build:build-henzie")).map(k=>k.replace("cs:build:",""))[0];
  const revision=JSON.stringify([id,[CS.nameKey(HENZIE),""],[[CS.nameKey(HENZIE),1]]]);
  const key="cs:deckPlan:"+id+":"+CS.hash(revision);
  const skipped=JSON.stringify({v:1,revision,answer:{v:1,runs:[],wins:null,skipped:true,updated:1}});
  await p.evaluate(([k,v])=>localStorage.setItem(k,v),[key,skipped]);
  await p.reload({waitUntil:"domcontentloaded"});await t.settle(HENZIE,1);
  assert.deepEqual(await t.order(10),plain,"an old skip and no plan give the same cards");
  assert.deepEqual(await t.plans(),{[key]:skipped});
  // Looking at the plan and leaving saves nothing.
  await t.sheet();await t.click('[data-run="lands"]');await t.click("#planSkipBtn");
  await p.waitForSelector("#planSheet",{state:"hidden"});
  await t.sheet();await p.keyboard.press("Escape");await p.waitForSelector("#planSheet",{state:"hidden"});
  assert.deepEqual(await t.plans(),{[key]:skipped});
  // An explicit choice belongs to this deck and guides its cards.
  await t.sheet();
  await t.click('[data-run="graveyard"]');await t.click('[data-win="drain"]');await t.click("#planUseBtn");
  await p.waitForSelector("#planSheet",{state:"hidden"});
  assert.equal(await p.innerText("#planChangeBtn"),"Change Plan");
  assert.match(await p.innerText("#planText"),/graveyard.*drain or direct damage/i);
  const saved=await t.plans(),record=JSON.parse(saved[key]);
  assert.deepEqual(Object.keys(saved),[key]);
  assert.deepEqual([record.answer.runs,record.answer.wins,record.answer.skipped,record.revision],[["graveyard"],["drain"],false,revision]);
  await t.tab("Add");await t.settle(HENZIE,1);
  assert.equal(await p.locator("#planAsk").count(),0);
  await draftCardFlow(t,HENZIE,await t.name(),1);await fits(t);
  if(t.phone){
    assert.ok(await p.isVisible("#activePlanBtn"));assert.match(await p.getAttribute("#activePlanBtn","aria-label"),/active plan.*graveyard/i);
    await t.click("#activePlanBtn");await p.waitForSelector("#planSheet[open]");await t.click("#planSkipBtn");await p.waitForSelector("#planSheet",{state:"hidden"});assert.deepEqual(await t.plans(),saved);
  }
  const planned=await t.order(10);
  assert.notDeepEqual(planned,plain,"the chosen plan still guides the order");
  await p.reload({waitUntil:"domcontentloaded"});await t.settle(HENZIE,1);
  assert.deepEqual(await t.order(10),planned);assert.deepEqual(await t.plans(),saved);
  // Another deck, and another draft of the same commander, stay neutral.
  await resume(t,KRENKO);
  assert.deepEqual(await t.order(4),neutral[KRENKO]);assert.deepEqual(await t.plans(),saved);
  await t.build(HENZIE);
  assert.deepEqual(await t.order(4),neutral[HENZIE],"a new draft does not inherit a plan");
  assert.deepEqual(await t.plans(),saved);
  console.log(t.width,"Henzie graveyard and drain",JSON.stringify(planned.slice(0,4)));
}
/** An imported list keeps its cards, choices and every other deck's records. */
async function imported(t){
  const {p}=t,before=await t.stored("^cs:(deckPlan|plan|deck2|pins|keep|swapUndo):");
  if(await p.isVisible("#newDeckQuick"))await t.click("#newDeckQuick");
  else{await t.click("#deckBtn");await t.click("#newDeckFromSheet");}
  await t.click("#quickImport");await p.fill("#exportText",list);await t.click("#loadBtn");
  await t.settle("Zurgo Stormrender",100);
  assert.equal(await p.locator("#planAsk").count(),0);
  if(t.phone){
    // A full deck gets the same phone layout as a draft, plus its role meters and lists.
    for(const s of ["#stripMeters","#deckBtn","#stripCount","#quickLists [data-feature=best]"])assert.ok(await p.isVisible(s),s+" at 100");
    for(const s of ["#newDeckQuick","#resetQuick","#artCredit","#deckPop"])assert.equal(await p.isVisible(s),false,s+" at 100");
    const box=await p.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();
      return {card:r("#stage .card"),actions:r("#actions").bottom,meters:r("#stripMeters").bottom,bar:r("#tabBar").top,page:document.documentElement.scrollHeight-innerHeight,h:innerHeight,w:innerWidth};});
    assert.ok(box.meters<=box.bar&&box.actions<=box.bar&&box.page<=1,"choices and meters clear the tabs: "+JSON.stringify(box));
    if(box.w<=430&&box.h>=660)assert.ok(box.card.height>=box.h*.5,"the card leads the screen: "+JSON.stringify(box));
  }
  await t.press("maybe");await t.press("add");assert.equal(await t.total(),101);
  const text=await t.exported(),now=await t.stored("^cs:(deckPlan|plan|deck2|pins|keep|swapUndo):");
  assert.ok(text.startsWith(list+"\n1 "));
  for(const [k,v] of Object.entries(before))assert.equal(now[k],v,k);
  await p.reload({waitUntil:"domcontentloaded"});await t.settle("Zurgo Stormrender",101);
  assert.equal(await t.exported(),text);assert.equal(await p.textContent("#segMaybe"),"1");
  assert.deepEqual(await t.stored("^cs:(deckPlan|plan|deck2|pins|keep|swapUndo):"),now);
  if(t.phone){
    // A short push up, as if to scroll, decides nothing. A slanted drag means its side. A full swipe up is Maybe.
    assert.match(await p.locator("#keysLine .touch.w-add").textContent(),/right to add, left to skip, up for Maybe/);
    const swipe=async(dx,dy)=>{const b=await p.locator("#stage .card").boundingBox(),x=b.x+b.width/2,y=b.y+b.height*.7;
      await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:6});await p.mouse.up();await p.waitForTimeout(700);};
    const first=await t.name();await swipe(0,-65);assert.equal(await t.name(),first,"a short push up");assert.equal(await p.isVisible("#cardView"),false);
    // Card details fit the phone, however long the line that explains the card.
    await p.locator("#stage .card").tap();await p.waitForSelector("#cardView[open]");
    const rules=p.locator("#cardView .effect-details");
    assert.equal(await rules.evaluate(el=>el.open),false,"rules stay folded when art is available");
    await rules.locator(":scope > summary").tap();
    const wide=await rules.evaluate(el=>{
      const dialog=el.closest("dialog"), body=el.querySelector("div");
      return [dialog.scrollWidth-dialog.clientWidth,body.scrollWidth-body.clientWidth];
    });
    assert.ok(wide.every(x=>x<=1),"card details fit the phone "+wide);
    await p.keyboard.press("Escape");await p.waitForTimeout(600);
    await swipe(100,-120);assert.equal(await t.total(),102,"a slanted drag adds");
    await swipe(10,-170);assert.equal(await p.textContent("#segMaybe"),"2");assert.equal(await t.total(),102);
  }
}
async function noArt(browser,width,height){
  const t=await open(browser,width,height,true),{p}=t;
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});await t.build(HENZIE);
    await p.waitForSelector("#stage .card .textface");
    const first=await t.name();
    assert.equal(await p.innerText("#stage .textface .name"),first);
    assert.ok((await p.textContent("#stage .textface .oracle")).length>10,"readable rules without art");
    assert.equal(await p.locator("#stage .card img").count(),0);
    await draftCardFlow(t,HENZIE,first);await fits(t);
    await t.press("add");assert.equal(await t.total(),2);await t.undo(first);
    assert.deepEqual(t.errors,[]);console.log(width,"text fallback passed");
  }finally{await t.ctx.close();}
}
/** A resumed multi-card draft has the same controls and count. The visible offer may advance on reload;
 * verify the actual deck/Undo, not a new guarantee about the preexisting recommendation cursor. */
async function draftResume(browser,width,height){
  const t=await open(browser,width,height),{p}=t;
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});await t.build(HENZIE,true);
    await t.press("add");assert.equal(await t.total(),2);await draftCardFlow(t,HENZIE,await t.name(),2);await fits(t);
    const two=await t.exported();assert.equal(two.split("\n").length,2);
    await t.press("add");assert.equal(await t.total(),3);await draftCardFlow(t,HENZIE,await t.name(),3);await fits(t);
    const three=await t.exported();assert.equal(three.split("\n").length,3);
    await p.reload({waitUntil:"domcontentloaded"});await t.settle(HENZIE,3);await draftCardFlow(t,HENZIE,await t.name(),3);await fits(t);
    assert.equal(await t.exported(),three);
    await t.click("#undoBtn");await p.waitForFunction(()=>+document.querySelector("#deckTotal").textContent===2);
    await draftCardFlow(t,HENZIE,await t.name(),2);await fits(t);assert.equal(await t.exported(),two);
    await p.reload({waitUntil:"domcontentloaded"});await t.settle(HENZIE,2);await draftCardFlow(t,HENZIE,await t.name(),2);await fits(t);
    await p.setViewportSize({width:1024,height:768});await p.waitForTimeout(300);
    assert.equal(await p.locator("#stripCount").evaluate(e=>e.parentNode.id),"deckStrip");
    await p.setViewportSize({width,height});await p.waitForTimeout(300);
    await draftCardFlow(t,HENZIE,await t.name(),2);await fits(t);
    assert.equal(await t.exported(),two);await t.click("#undoBtn");await p.waitForFunction(()=>+document.querySelector("#deckTotal").textContent===1);
    await draftCardFlow(t,HENZIE,await t.name(),1);await fits(t);assert.equal(await t.exported(),"1 "+HENZIE);
    assert.deepEqual(await t.plans(),{});assert.deepEqual(t.errors,[]);console.log(width,height,"draft 1→2→3, reload, Undo, exported contents and no plan passed");
  }finally{await t.ctx.close();}
}
/** Late real local tags must never replace a card currently held by a pointer. */
async function lateGesture(browser,mode){
  const t=await open(browser,390,844,false,true),{p}=t;
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});await t.build(HENZIE,true);assert.ok(t.tagsAsked());
    const start=await t.name(),pos=await p.locator("#stage .card").boundingBox(),x=pos.x+pos.width/2,y=pos.y+pos.height/2;
    await p.evaluate(()=>window.heldCard=document.querySelector("#stage .card"));await p.mouse.move(x,y);await p.mouse.down();
    const response=p.waitForResponse(r=>r.url().includes("/data/card_tags.json"));t.releaseTags();await response;await p.waitForTimeout(500);
    assert.ok(await p.evaluate(()=>window.heldCard===document.querySelector("#stage .card")&&window.heldCard.isConnected&&window.heldCard.classList.contains("dragging")),"late data replaced held card");
    let chosen=start;
    if(mode==="commit"){
      await p.mouse.move(x+Math.min(155,pos.width*.65),y,{steps:7});await p.mouse.up();await p.waitForFunction(()=>+document.querySelector("#deckTotal").textContent===2);
    }else{
      if(mode==="cancel"){
        await p.mouse.move(x+15,y,{steps:4});await p.waitForTimeout(250);await p.mouse.up();assert.equal(await t.total(),1);
        await p.waitForFunction(()=>!window.heldCard.isConnected&&!document.querySelector("#stage .card.dragging"));
      }else if(mode==="navigate"){
        await p.locator("#tabDeck").focus();await p.keyboard.press("Enter");await p.waitForSelector("#tabDeck[aria-current=page]");await p.mouse.up();assert.equal(await t.total(),1);await t.tab("Add");await t.settle(HENZIE,1);
      }else{
        await p.mouse.up();await p.waitForSelector("#cardView[open]");assert.equal(await p.innerText("#cardViewName"),start);await p.keyboard.press("Escape");await p.waitForSelector("#cardView",{state:"hidden"});assert.equal(await t.total(),1);
      }
      chosen=await t.name();await t.press("add");assert.equal(await t.total(),2);
    }
    const list=await t.exported();assert.ok(list.includes("1 "+chosen)&&list.split("\n").length===2,list);
    assert.deepEqual(await t.plans(),{});assert.deepEqual(t.errors,[]);console.log("390 late data",mode,"exact held card/one Add passed");
  }finally{t.releaseTags();await t.ctx.close();}
}

(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{
    for(const [w,h] of apple?[[320,568],[390,844],[390,664]]:[[1363,936],[320,568],[390,844],[390,664]])await check(browser,w,h);
    await noArt(browser,320,568);
    for(const [w,h] of [[320,568],[320,667],[390,844]])await draftResume(browser,w,h);
    for(const mode of ["commit","cancel","navigate","tap"])await lateGesture(browser,mode);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
