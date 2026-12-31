// node tests/deck-search.playwright.js URL [webkit|chromium]
// Deck-only search stays in the explicit view; the active type jump reflects matching current cards.
// Public Zurgo sample. Card art is a placeholder; external requests are fulfilled locally or blocked.
"use strict";
const {chromium,webkit}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const original=fs.readFileSync(path.join(__dirname,"fixtures/zurgo_export.txt"),"utf8").replace(/\r/g,"").trim();
const deck=require("./fixtures/scryfall_deck.json").data;
const recs=require("./fixtures/scryfall_recs.json").data;
const cards=deck.concat(recs);
const url=process.argv[2]||"http://127.0.0.1:8650/",apple=process.argv[3]==="webkit",base=new URL(".",url).href;
const lines=original.split("\n").map(l=>{const m=/^(\d+) (.+?) \(/.exec(l);return {qty:+m[1],name:m[2]};});
async function journey(browser,width,height){
  const mobile=width<900;
  const ctx=await answeringContext(browser,{viewport:{width,height},colorScheme:"dark",hasTouch:mobile,isMobile:mobile,serviceWorkers:"block",reducedMotion:"reduce"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
  const errors=[];
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="cards.scryfall.io")return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#394052"/></svg>'});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0])).filter(Boolean):recs.slice(0,40);
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="json.edhrec.com")return r.abort();
    if(u.hostname==="iconick42.github.io")return r.fulfill({json:{}});
    errors.push("Unexpected request to "+u.hostname);return r.abort();
  });
  const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(15000);
  const tap=async s=>{const l=typeof s==="string"?p.locator(s).first():s;await l.scrollIntoViewIfNeeded();await (mobile?l.tap():l.click());};
  const deckTab=async()=>{if(mobile)await tap("#tabDeck");};
  const copy=async()=>{await deckTab();await tap("#sideTabDeck");await p.evaluate(()=>window.copied=null);await tap("#copyDeckBtn");await p.waitForFunction(()=>!!window.copied);return p.evaluate(()=>window.copied.trim().replace(/\r/g,""));};
  const noOverflow=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"page overflows sideways");
  // Tap a tile where a finger would: it must be the top element at its centre, clear of the bars.
  async function inspect(locator,name){
    await locator.evaluate(e=>e.scrollIntoView({block:"center",behavior:"instant"}));
    const ok=await locator.evaluate(e=>{const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return r.width>=44&&r.height>=44&&r.right<=innerWidth+1&&e.contains(document.elementFromPoint(x,y));});
    assert.ok(ok,name+" is not reachable");
    await (mobile?locator.tap():locator.click());
    await p.waitForSelector("#cardView[open]");
    assert.equal(await p.innerText("#cardViewName"),name);
    await tap("#cardViewClose");await p.waitForSelector("#cardView",{state:"hidden"});
  }
  try{
    await p.goto(url);await p.fill("#exportText",original);await tap("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await tap("#planSkipBtn");
    await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");
    await p.waitForFunction(()=>Number(document.querySelector("#deckTotal")?.textContent)===100);
    const before=await copy();
    assert.equal(before,original);

    const search=p.locator("#deckSearch");
    const stored=()=>p.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith("cs:"))));
    const saved=await stored();
    const view=()=>p.evaluate(()=>document.querySelector("#cardsGalleryBtn").getAttribute("aria-pressed")==="true"?"gallery":"list");
    const groupInfo=mode=>p.locator(mode==="gallery"?"#deckGallery .gallery-group":"#allCardsList .list-group").evaluateAll(gs=>gs.map(g=>({name:g.dataset.group,count:Number(g.querySelector("h3 .grpn").textContent)})));
    const jumpInfo=()=>p.locator("#deckJump button").evaluateAll(bs=>bs.map(b=>({name:b.dataset.jump,count:Number(b.querySelector(".grpn").textContent),disabled:b.disabled})));
    const checkJumps=async mode=>{
      const groups=(await groupInfo(mode)).filter(g=>!/^Commanders?$/.test(g.name));
      assert.deepEqual(await jumpInfo(),groups.map(g=>({...g,disabled:false})));
      assert.equal(await p.locator("#deckJump").isVisible(),groups.length>1);
      if(groups.length>1){
        const btn=p.locator("#deckJump button").last();
        const group=await btn.getAttribute("data-jump");
        await btn.focus();await p.keyboard.press("Enter");
        assert.equal(await p.evaluate(()=>document.activeElement.id||document.activeElement.parentElement.id),`deck-${mode==="gallery"?"grid":"list"}-${group.toLowerCase()}`);
      }
    };
    const full=await groupInfo("gallery");assert.equal(full.reduce((n,g)=>n+g.count,0),100);
    await checkJumps("gallery");
    const query="a"; // many different names and types, not a card-specific special case
    const expected=lines.filter(l=>l.name.toLowerCase().includes(query));
    await search.fill(query);assert.equal(await view(),"gallery");assert.equal(await search.inputValue(),query);
    assert.equal(await search.evaluate(e=>document.activeElement===e),true);
    assert.equal(await p.locator("#deckRoles").isVisible(),false);
    const filtered=await groupInfo("gallery");assert.equal(filtered.reduce((n,g)=>n+g.count,0),expected.reduce((n,l)=>n+l.qty,0));
    assert.ok(filtered.length>2&&filtered.reduce((n,g)=>n+g.count,0)<100);
    await checkJumps("gallery");
    if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+`/search-${width}-gallery.png`});
    await tap("#cardsListBtn");assert.equal(await view(),"list");assert.equal(await search.inputValue(),query);
    assert.deepEqual(await groupInfo("list"),filtered);await checkJumps("list");
    if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+`/search-${width}-list.png`});
    const listed=await p.locator("#allCardsList li > span").allInnerTexts();
    assert.equal(listed.length,expected.length);
    await search.fill("zz-no-card-match-zz");assert.equal(await view(),"list");
    assert.match(await p.innerText("#deckEditor"),/No matching cards in this deck/);await checkJumps("list");
    await tap("#cardsGalleryBtn");assert.equal(await search.inputValue(),"zz-no-card-match-zz");
    assert.match(await p.innerText("#deckGallery"),/No matching cards in this deck/);await checkJumps("gallery");
    await search.fill("");assert.equal(await view(),"gallery");assert.deepEqual(await groupInfo("gallery"),full);assert.equal(await p.locator("#deckRoles").isVisible(),true);
    await search.fill(query);await tap("#cardsListBtn");await search.fill("");assert.equal(await view(),"list");
    assert.deepEqual(await groupInfo("list"),full);await checkJumps("list");
    assert.equal(await copy(),before);assert.deepEqual(await stored(),saved);await noOverflow();
    // Deliberate hand edit from explicitly selected List; querying a removed row still allows restoration.
    const single=lines.find(l=>l.qty===1&&l.name!==lines[0].name&&deck.some(c=>c.name===l.name));
    assert.ok(single);await search.fill(single.name);await tap(p.getByRole("button",{name:"Cut "+single.name,exact:true}));
    await p.waitForFunction(()=>document.querySelector("#deckTotal").textContent==="99");
    assert.equal(await search.inputValue(),single.name);assert.equal(await view(),"list");
    assert.equal(await search.evaluate(e=>document.activeElement===e),true);await checkJumps("list");
    await tap(p.getByRole("button",{name:"Put back "+single.name,exact:true}));
    await p.waitForFunction(()=>document.querySelector("#deckTotal").textContent==="100");
    assert.equal(await copy(),before);assert.equal(await search.inputValue(),single.name);
    await tap("#cardsGalleryBtn");assert.equal(await search.inputValue(),single.name);
    assert.equal(await p.locator("#deckGallery .deck-grid > .glow-card").count(),1);
    // Import the same commander with a different deck composition; the established deck switch reset still applies.
    const revised=original.replace(new RegExp("^1 "+single.name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+" .*$","m"),"1 Plains");
    assert.notEqual(revised,original);
    await tap("#deckBtn");await tap("#newDeckSheetBtn");await tap("#changeDeckBtn");
    await p.fill("#exportText",revised);await tap("#loadBtn");await p.waitForSelector("#stage .card");
    if(await p.isVisible("#planSkipBtn"))await tap("#planSkipBtn");
    await p.waitForFunction(()=>document.querySelector("#deckTotal").textContent==="100");
    await deckTab();await tap("#sideTabDeck");assert.equal(await search.inputValue(),"");assert.equal(await view(),"gallery");
    assert.equal(await p.locator("#deckGallery .deck-grid > .glow-card").count()>1,true);
    assert.deepEqual(errors,[]);await noOverflow();
    console.log("PASS",width,"gallery/list match, counts/jumps, clear/toggle, state/export, cut/restore, deck change");
  }catch(e){if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+`/search-${width}-failure.png`}).catch(()=>{});throw e;}
  finally{await ctx.close();}
}
(async()=>{const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{for(const [w,h] of [[390,844],[1363,900]])await journey(browser,w,h);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
