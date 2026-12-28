// Run with node tests/player.playwright.js <preview-or-Pages-URL> [webkit].
// All app code comes from the provided URL. Card feeds use public stock fixtures.
"use strict";
const {chromium, webkit, devices} = require("playwright");
const answeringContext=require("./answer-commander.js");
const assert = require("node:assert/strict");
const CS = require("../core.js");
const precons = require("./fixtures/manafold_precons_c80.json").decks;
const stock = precons.find(d=>d.name==="Deadly Disguise").cards.map(c=>c.qty+" "+c.card.name).join("\n");
const all = precons.flatMap(d=>d.cards.map(c=>({...c.card,
  prices:{usd:"1.25"},image_uris:{normal:"data:image/svg+xml,"+encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#394052"/></svg>')}
})));
const picks = [...new Map(all.filter(c=>!stock.includes(c.name)&&!c.type_line.includes("Land")&&
  c.color_identity.every(x=>"RGW".includes(x))).map(c=>[c.name,c])).values()].slice(0,60);
picks[2].prices={usd:null};
const views = picks.map((c,i)=>({name:c.name,id:c.id,num_decks:i%3?3:30,potential_decks:100,synergy:.1}));
const url = process.argv[2] || "http://localhost:8000/";
const apple = process.argv[3] === "webkit";
const errors = [];
const storage = p=>p.evaluate(()=>JSON.stringify([Object.entries(localStorage).sort(),Object.entries(sessionStorage).sort()]));
async function check(browser,w,h){
  const phone = w<900;
  const ctx=await answeringContext(browser,{...(apple?devices["iPhone 13"]:{}),viewport:{width:w,height:h},deviceScaleFactor:1,
    reducedMotion:"reduce",hasTouch:phone,isMobile:phone,serviceWorkers:"block"});
  await ctx.addInitScript(()=>{
    Object.defineProperty(navigator,"clipboard",{value:{
      writeText:async text=>{window.copied=text;},readText:async()=>{throw Error("Denied");}
    },configurable:true});
  });
  // Observe the actual browser requests, including those fulfilled by the fixtures.
  const requests=[];
  ctx.on("request",r=>{ if(/^https?:/.test(r.url()))requests.push(r); });
  const parsed=CS.parseExport(stock).cards;
  const deckId=CS.deckId("Kaust, Eyes of the Glade",parsed);
  const lookupNames=CS.deckIdentifiers(parsed).map(x=>x.name).sort();
  function resolved(start){
    const batches=requests.slice(start).filter(r=>r.method()==="POST").map(r=>r.postDataJSON().identifiers);
    assert.deepEqual(batches.flat().filter(x=>x.name).map(x=>x.name).sort(),lookupNames);
    return batches.length;
  }
  function audit(r){
    const u=new URL(r.url()), app=new URL(".",url);
    const raw=decodeURIComponent(u.href.replace(/\+/g," "))+" "+(r.postData()||"");
    assert.ok(!raw.includes(deckId)&&!/cs:|Unsent draft|Different job|ABC\) 42|\\n/.test(raw));
    if(r.method()==="POST"){
      assert.equal(u.href,"https://api.scryfall.com/cards/collection");
      const body=r.postDataJSON();
      assert.deepEqual(Object.keys(body),["identifiers"]);
      assert.ok(body.identifiers.length>0&&body.identifiers.length<=75);
      for(const x of body.identifiers){
        assert.equal(Object.keys(x).length,1);
        assert.ok(lookupNames.includes(x.name)||/^[0-9a-f-]{36}$/i.test(x.id));
      }
      return;
    }
    assert.equal(r.method(),"GET");
    if(u.href.startsWith(app.href))
      assert.match(u.href.slice(app.href.length),/^(?:(?:index\.html|core\.js|manifest\.webmanifest|(?:icons|fonts|data|combos)\/[\w.-]+)(?:\?v=\d+)?)?$/);
    else assert.match(u.href,/^https:\/\/(?:cards\.scryfall\.io\/normal\/front\/[a-f\d]\/[a-f\d]\/[a-f\d-]{36}\.jpg\?\d+|api\.scryfall\.com\/cards\/(?:search\?q=|named\?exact=)[^&]+|json\.edhrec\.com\/pages\/commanders\/[\w-]+\.json|iconick42\.github\.io\/commander-swipe-data\/t\/[\w-]+\.json)$/);
  }
  await ctx.route("https://cards.scryfall.io/normal/front/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
  let fail=false;
  const radar=[];
  await ctx.route("https://api.scryfall.com/**",r=>{
    if(fail)return r.abort();
    const query=new URL(r.request().url()).searchParams.get("q")||"";
    if(query.includes("-is:reprint")){
      radar.push(query);
      const today=new Date().toISOString().slice(0,10);
      const data=picks.slice(0,6).map((c,i)=>({...c,set:"abc",released_at:i===1?"2001-01-01":today,reprint:i===2,
        legalities:{commander:i===3?"banned":"legal"},games:i===4?["arena"]:["paper"],color_identity:i===5?["U"]:[]}));
      return r.fulfill({json:{data,has_more:false}});
    }
    const ids=r.request().postDataJSON()?.identifiers;
    const data=ids?ids.map(x=>all.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):picks;
    return r.fulfill({json:{data,has_more:false}});
  });
  await ctx.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:views}]}}}}));
  await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?25000:9000);
  const click=sel=>phone?p.tap(sel):p.click(sel);
  const mode=name=>click((phone?"#tab":"#mode")+name);
  const fit=async()=>assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth+1),w+" overflow");
  const total=async n=>assert.equal(Number(await p.textContent("#deckTotal")),n);
  async function feedback(tune) {
    const area=tune?"#tuneView .swap-more-info":phone?"#cardViewActions .why":"#stage .meta .why";
    const card=tune?await p.locator("#tuneView .tune-pair .glow-card").last().getAttribute("aria-label"):
      await p.textContent("#stage .meta .cardname");
    const title="Not right for my deck", where=tune?"Tune Deck":"Add Cards";
    const button=area+" .feedback-trigger", dialog="#feedbackSheet";
    const first=title+"\n\n"+where;
    const before=await storage(p);
    const disclosure=tune?"#swapImpact > summary":area+" > summary";
    const note="Different job & role? #2\n+a note <safe>.";
    await p.evaluate(()=>{
      window.drafts=[];
      window.open=(...args)=>window.drafts.push(args);
      window.copied=undefined;
    });
    if(!tune&&phone){await click("#stage .card");await p.waitForSelector("#cardView[open]");}
    await click(disclosure);
    await p.locator(button).scrollIntoViewIfNeeded();await p.waitForTimeout(550);
    await click(button);
    await p.waitForSelector(dialog+"[open]");
    assert.equal(await p.inputValue("#feedbackPreview"),first);
    assert.equal(await p.isChecked("#feedbackInclude"),false);
    assert.ok(await p.locator(dialog).evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth+1));
    await p.selectOption("#feedbackReason","Different game plan");
    await p.fill("#feedbackNote",note);
    await p.keyboard.press("ArrowRight");
    assert.equal(await p.inputValue("#feedbackPreview"),first+"\nReason: Different game plan\n"+note);
    await click("#feedbackInclude");
    const expected=first+"\nCard: "+card+"\nReason: Different game plan\n"+note;
    assert.equal(await p.inputValue("#feedbackPreview"),expected);
    assert.ok(await p.locator("#feedbackPreview").evaluate(t=>t.scrollHeight<=t.clientHeight+1));
    assert.equal(await p.evaluate(()=>window.copied),undefined);
    assert.deepEqual(await p.evaluate(()=>window.drafts),[]);
    if(tune)await p.evaluate(()=>navigator.clipboard.writeText=async()=>{throw Error("Denied");});
    await click(dialog+" .feedback-actions .primary");
    if(tune){
      await p.waitForFunction(()=>document.querySelector("#feedbackSheet [role=status]").textContent.includes("text menu"));
      assert.equal(await p.locator("#feedbackPreview").evaluate(t=>t.selectionEnd-t.selectionStart),expected.length);
    }else assert.equal(await p.evaluate(()=>window.copied),expected);
    assert.deepEqual(await p.evaluate(()=>window.drafts),[]);
    await click(dialog+" .feedback-actions button:last-child");
    const drafts=await p.evaluate(()=>window.drafts);
    assert.equal(drafts.length,1);
    const dest=new URL(drafts[0][0]);
    assert.equal(dest.origin+dest.pathname,"https://github.com/icoNick42/commander-swipe-app/issues/new");
    assert.deepEqual([...dest.searchParams],[["title",title],["body",expected.slice(title.length+2)]]);
    assert.deepEqual(drafts[0].slice(1),["_blank","noopener,noreferrer"]);
    await p.keyboard.press("Escape");
    await p.waitForSelector(dialog,{state:"detached"});
    assert.equal(await p.evaluate(()=>document.activeElement.classList.contains("feedback-trigger")),true);
    await p.waitForTimeout(550); // a player's pace: the button is where the last tap was
    await click(button);
    assert.equal(await p.inputValue("#feedbackPreview"),first);
    await click(dialog+" .sheethead button");
    await p.waitForSelector(dialog,{state:"detached"});
    assert.equal(await storage(p),before);
    await total(100);
    await click(disclosure);
    if(!tune&&phone){await click("#cardViewClose");await p.waitForSelector("#cardView",{state:"hidden"});}
    if(tune)await p.evaluate(()=>navigator.clipboard.writeText=async text=>{window.copied=text;});
  }
  async function browsing() {
    const name=()=>p.textContent("#stage .cardname");
    const first=await name();
    assert.equal(radar.length,0);
    await click("#filtersBtn");await click("#fGems");
    await click("#fShowOwned");
    await fit();
    await p.fill("#fOwned","https://example.com/list");
    await click("#filterDone");
    assert.match(await p.textContent("#fError"),/names/);
    await p.fill("#fOwned",picks.slice(0,4).map((x,i)=>i?"1 "+x.name+" (ABC) 42":x.name).join("\n"));
    await click("#fShowPrice");await p.fill("#fPrice","-1");
    await click("#filterDone");
    assert.match(await p.textContent("#fError"),/price/);
    await p.fill("#fPrice","1.25");
    await click("#fShowTypes");await click('[data-focus="army"]');
    await click("#filterDone");await p.waitForSelector("#stage .browse-stats");
    assert.equal(await name(),picks[1].name);
    assert.match(await p.textContent("#stage .browse-stats"),/3 of 100 EDHREC decks.*1\.25/);
    assert.match(await p.textContent("#lookingAt"),/Hidden Gems.*Owned/);
    assert.ok(!(await storage(p)).includes("(ABC) 42"));
    await fit();await mode("Tune");await click("#tuneView .round-restart");
    await click("#fShowPrice");
    assert.equal(await p.inputValue("#fPrice"),"1.25");
    await p.fill("#fPrice","1.24");await click("#filterDone");
    await mode("Add");await p.waitForSelector("#stage .empty");
    await click("#filtersBtn");await click("#filterReset");await click("#filterDone");
    await p.waitForSelector("#stage .card");assert.equal(await name(),first);
    async function pile(key){
      if(phone)await click("#pileBtn");
      await click((phone?"#pileSheet":"#glowLists")+" [data-pile='"+key+"']");
    }
    await pile("radar");
    await p.waitForSelector("#stage .browse-stats");
    assert.equal(radar.length,1);
    assert.match(radar[0],/id<=[rgw]{3} legal:commander game:paper -is:reprint date>=/);
    assert.equal(await name(),picks[0].name);
    assert.match(await p.textContent("#stage .browse-stats"),/ABC \d{4}-\d{2}-\d{2}/);
    await click("#actions [data-choice='maybe']");
    await p.waitForSelector("#stage .empty");
    await click("#undoBtn");await p.waitForSelector("#stage .card");await total(100);
    assert.equal(await name(),picks[0].name);
    await pile("fit");await p.waitForSelector("#stage .card");
    assert.equal(await name(),first);
    console.log(w,"budget, collection, playstyle, inclusion, list order and set radar passed");
  }
  try {
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.fill("#exportText","1 Unsent draft");
    await click("#pasteBtn");
    await p.waitForFunction(()=>document.querySelector("#setupMsg").textContent.length>5);
    assert.equal(await p.inputValue("#exportText"),"1 Unsent draft");
    await click("#clearBtn");
    const saved=await storage(p);
    fail=true;
    await require("./kaust-sample")(p);
    await click("#sampleBtn");
    await p.waitForSelector("#sampleRetry");
    fail=false;
    const sampleAt=requests.length;
    await click("#sampleRetry");
    await p.waitForSelector(".tune-swap");
    assert.equal(await p.locator("#filterSheet[open],.round-start,#roundGoal:visible").count(),0);
    await total(100);await fit();
    assert.equal(await storage(p),saved);
    await click(".round-restart");await click("#fShowPrice");
    await p.fill("#roundBudget","-3");await click("#filterDone");
    await p.waitForSelector("#filterSheet[open] #fError:not(:empty)");
    await p.fill("#roundBudget","1.25");await click("#filterDone");
    await p.waitForSelector(".tune-swap");
    await fit();
    await click(".tune-swap");await total(100);
    await p.waitForSelector("#tuneView .undo-pair");
    assert.match(await p.textContent("#tuneView"),/quoted cards in budget/);
    assert.equal(await p.locator(".tune-swap").count(),0);
    await click(".round-finish");
    assert.match(await p.textContent("#roundRecap"),/\$1\.25 of \$1\.25/);
    await click(".undo-pair");await total(100);
    assert.equal(await p.locator(".round-copy").count(),0);
    await p.getByRole("button",{name:/^New Round$/i}).click();
    await p.waitForSelector(".tune-swap");
    const names=await p.locator(".tune-pair .glow-card").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
    await click(".tune-swap");
    for(const sel of [".tune-pass",".tune-keep",".tune-pass",".tune-pass"]) await click(sel);
    await p.waitForSelector(".tune-swap");await click(".round-finish");
    await p.waitForSelector("#roundRecap");await fit();
    assert.match(await p.textContent("#roundRecap"),/5 reviewed/);
    assert.equal(await p.evaluate(()=>window.copied),undefined);
    const samplePosts=resolved(sampleAt), shareAt=requests.length;
    await click(".round-share summary");await click(".round-copy");
    assert.equal(await p.evaluate(()=>window.copied),"My Commander swaps\n\nOut: "+names[0]+"\nIn: "+names[1]+"\n\nhttps://iconick42.github.io/commander-swipe-app/");
    const dl=p.waitForEvent("download");
    await click(".round-image");
    const file=await dl;
    assert.equal(file.suggestedFilename(),"commander-swaps.png");
    assert.equal(require("node:fs").readFileSync(await file.path()).subarray(1,4).toString(),"PNG");
    assert.equal(requests.length-shareAt,0,"Sharing must not make network requests");
    await mode("Add");await click("#undoBtn");await total(100);
    await mode("Tune");assert.equal(await p.locator(".round-copy").count(),0);
    await click("#sampleExit");await p.waitForSelector("#setup:visible");
    assert.equal(await storage(p),saved);
    const importAt=requests.length;
    await p.fill("#exportText",stock);await click("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await p.waitForSelector("#stage .card");
    const importPosts=resolved(importAt);
    await browsing();
    await ctx.route("https://github.com/**",r=>{errors.push("Unexpected GitHub request");return r.abort();});
    await feedback(false);
    await mode("Tune");
    await p.waitForSelector(".tune-swap");
    await feedback(true);
    await click(".tune-swap");await click(".round-finish");await total(100);
    await p.reload({waitUntil:"domcontentloaded"});await p.waitForSelector("#app");
    await mode("Tune");await click(".undo-pair");await total(100);
    if(phone)await mode("Deck");
    await click("#copyDeckBtn");
    await p.waitForFunction(()=>!!window.copied);
    assert.equal((await p.evaluate(()=>window.copied)).trim(),stock.trim());
    requests.forEach(audit);
    console.log(w,"audited requests",requests.length,{samplePosts,importPosts,cardNames:lookupNames.length,shareRequests:0});
    console.log(w,"trial, retry, budget, five picks, sharing, voluntary feedback, undo, persistence and deck export passed");
  }catch(e){
    console.error(w,p.url(),(await p.innerText("body")).slice(0,890));
    throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{
    for (const [w,h] of apple?[[320,568],[390,844]]:[[1363,936],[320,568],[390,844]])await check(browser,w,h);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
