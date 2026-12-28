// node tests/map-conditions.playwright.js <app URL> [chromium|webkit]
// Resolve a pasted deck with public fixtures. Only app files may load remotely.
"use strict";
const assert=require("node:assert/strict");
const {chromium,webkit,devices}=require("playwright");
const answeringContext=require("./answer-commander.js");
const url=process.argv[2]||"http://127.0.0.1:28760/",base=new URL(".",url).href,apple=process.argv[3]==="webkit";
const basics=["Swamp","Plains","Mountain"];
const pairs=[
  ["Blood Pet","Tocasia's Welcome",/once (?:each|per|a) turn|first .*each turn|one .*per turn/i,/mana value 3 or less/i,/draw a card/i],
  ["Shriekmaw","Yahenni, Undying Partisan",/opponent/i,/nonartifact/i,/nonblack/i,/die|death/i,/\+1\/\+1 counter/i],
  ["Toxic Deluge","Vilis, Broker of Blood",/pay X life/i,/as you cast|additional cost/i,/counter(?:ed|ing)/i,/draw/i]
];
const names=["Zurgo Stormrender",...pairs.flatMap(([a,b])=>[a,b])];
const list=names.map(n=>"1 "+n).concat(basics.map(n=>"31 "+n)).join("\n");
const pool=require("./fixtures/scryfall_deck.json").data.concat(
  require("./fixtures/scryfall_recs.json").data,require("./fixtures/scryfall_search_removal.json").data,
  require("./fixtures/scryfall_2026-11-23_decks.json").krrik
);
const cards=names.concat(basics).map(name=>{
  const c=pool.find(x=>x.name===name);
  assert.ok(c&&c.oracle_text,name);
  return {...c,image_uris:undefined,layout:c.layout||"normal",oracle_id:c.oracle_id||c.id,legalities:{commander:"legal"}};
});
async function journey(browser,width,height){
  const ctx=await answeringContext(browser,{...(apple?devices["iPhone 13"]:{}),viewport:{width,height},
    deviceScaleFactor:1,serviceWorkers:"block",reducedMotion:"reduce",colorScheme:width===320?"light":"dark"});
  const errors=[],resolved=new Set();
  let audit=false;
  ctx.on("request",r=>{if(audit)errors.push("Map request "+r.url());});
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(audit)return r.abort();
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers||[];
      const data=ids.map(x=>cards.find(c=>c.id===x.id||c.name===x.name)).filter(Boolean);
      data.forEach(c=>resolved.add(c.name));
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    errors.push("Unexpected host "+u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?20000:7500);
  const tap=sel=>apple?p.tap(sel):p.click(sel);
  const saved=()=>p.evaluate(()=>JSON.stringify([Object.entries(localStorage).sort(),Object.entries(sessionStorage).sort()]));
  async function inspect([from,to,...rules]){
    await tap("#mapPairs");
    await p.fill("#mapFocus",from);
    const card=p.locator("#mapLookup button").filter({hasText:from});
    if(apple)await card.tap();else await card.press("Enter");
    await tap("#mapList");
    const link=p.locator("#mapLinks .map-row").filter({hasText:to});
    assert.equal(await link.count(),1,from+" missing "+to);
    if(apple)await link.tap();else await link.press("Enter");
    const evidence=p.locator("#mapEvidence"),title=from+" "+String.fromCharCode(8594)+" "+to;
    const target=cards.find(c=>c.name===to).oracle_text.split("\n").find(s=>s.startsWith("Whenever ")).split(" (")[0];
    const disclosures=evidence.locator("details").filter({hasText:target});
    assert.ok(await disclosures.count(),"Missing trigger for "+title);
    const proof=disclosures.first();
    await (apple?proof.locator("summary").tap():proof.locator("summary").click());
    const text=await proof.evaluate(el=>{
      const box=el.classList.contains("map-also")?el:el.parentElement;
      return {title:box.querySelector("h3").innerText,explanation:[...box.querySelectorAll(":scope > p")].map(x=>x.innerText).join(" ")};
    });
    assert.equal(text.title,title);
    if(width===320)console.log(title,text.explanation);
    for(const pattern of rules)assert.match(text.explanation,pattern);
    assert.doesNotMatch(text.explanation,/[{}]|may pay X|optionally pay/i);
    const quotes=proof.locator("blockquote");
    assert.deepEqual(await proof.locator("blockquote strong").allTextContents(),[from,to]);
    const source=cards.find(c=>c.name===from);
    const excerpt=source.oracle_text.split("\n").find(s=>/^(When this creature enters|As an additional cost)/.test(s));
    assert.ok((await quotes.first().innerText()).includes(excerpt||source.type_line),"Missing source for "+title);
    assert.ok((await quotes.last().innerText()).includes(target),"Missing visible trigger for "+title);
    const bad=await p.locator("#synergyMap").evaluate(d=>{
      const invalid=[];
      if(d.scrollWidth>d.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1)invalid.push("overflow");
      for(const el of d.querySelectorAll("select,button,summary,#mapEvidence :is(h3,p,blockquote)")){
        const r=el.getBoundingClientRect();
        if(!r.width||!r.height)continue;
        if(r.left< -1||r.right>innerWidth+1||(el.matches("button,select,summary")?
            r.width<44||r.height<44:parseFloat(getComputedStyle(el).fontSize)<14))
          invalid.push(el.id||el.textContent.slice(0,40));
      }
      return invalid;
    });
    assert.deepEqual(bad,[]);
  }
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.fill("#exportText",list);await tap("#loadBtn");await p.waitForSelector("#app");
    if(await p.isVisible("#planSkipBtn"))await tap("#planSkipBtn");
    if(apple)await tap("#tabDeck");
    await tap("#sideTabDeck");await p.waitForLoadState("networkidle");
    assert.equal(await p.innerText("#deckTotal"),"100");
    assert.deepEqual(resolved,new Set(names.concat(basics)));
    await ctx.setOffline(true);
    const before=await saved();
    await p.evaluate(()=>{
      window.mapWrites=[];
      for(const k of ["setItem","removeItem","clear"]){
        const original=Storage.prototype[k];
        Storage.prototype[k]=function(...args){window.mapWrites.push(k);return original.apply(this,args);};
      }
    });
    audit=true;
    await tap("#openMap");
    for(const pair of pairs){
      await inspect(pair);await tap("#mapProofClose");
      const mode=await p.getAttribute("#mapList","aria-pressed");
      await tap("#mapList");
      assert.notEqual(await p.getAttribute("#mapList","aria-pressed"),mode);
    }
    await tap("#mapClose");await p.waitForFunction(()=>document.activeElement.id==="openMap");
    assert.deepEqual(await p.evaluate(()=>window.mapWrites),[]);
    assert.ok(await saved()===before,"Map changed storage");
    assert.deepEqual(errors,[]);
    console.log(width,"entry cap, opponent death, additional cost, controls, offline and storage passed");
  }catch(e){
    console.error(errors,await p.locator("#synergyMap[open]").allInnerTexts().catch(()=>[]));throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{for(const [w,h] of apple?[[320,568],[390,844]]:[[1363,936]])await journey(browser,w,h);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
