// node tests/map.playwright.js <preview or Pages URL> [webkit|chromium]
// Only the app's own files load over the network. All card services use public stock fixtures.
"use strict";
const assert=require("node:assert/strict");
const {chromium,webkit,devices}=require("playwright");
const stock=require("./fixtures/manafold_precons_c80.json").decks.find(d=>d.name==="Deadly Disguise");
const {cards,power}=require("./fixtures/tune-oracle.json");
const picks=[cards["Yarus, Roar of the Old Gods"],cards["Pyrotechnic Performer"]].map(c=>({...c,layout:"normal",prices:{usd:"1.25"}}));
const all=stock.cards.map(({card})=>({...card,power:power[card.name]})).concat(picks);
const sidar="Sidar Kondo of Jamuraa", leader=stock.cards[0].card.name;
const cardviews=picks.map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:0.1}));
const url=process.argv[2]||"http://127.0.0.1:8572/", base=new URL(".",url).href, apple=process.argv[3]==="webkit";
async function check(browser,width,height,colorScheme){
  const mobile=width<900, errors=[], external=[];
  const ctx=await browser.newContext({...(apple?devices["iPhone 13"]:{}),viewport:{width,height},
    deviceScaleFactor:1,colorScheme,hasTouch:mobile,isMobile:mobile,reducedMotion:colorScheme==="light"?"reduce":"no-preference",serviceWorkers:"block"});
  const fixture=colorScheme==="light"?all:all.map(c=>({...c,image_uris:{
    normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg",
    art_crop:"https://cards.scryfall.io/art_crop/front/"+c.id+".jpg"
  }}));
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    external.push(u.hostname+u.pathname);
    if(u.hostname==="cards.scryfall.io")return r.fulfill({contentType:"image/svg+xml",
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#334353"/></svg>'});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>fixture.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):picks;
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="json.edhrec.com")
      return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    errors.push("Unexpected request "+u.hostname+u.pathname);
    return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(url.startsWith("https:")?30000:8000);
  const click=s=>mobile?p.tap(s):p.click(s);
  const total=async n=>assert.equal(Number(await p.textContent("#deckTotal")),n);
  const deck=async()=>{if(mobile)await click("#tabDeck");await click("#sideTabDeck");};
  const saved=()=>p.evaluate(()=>JSON.stringify([Object.entries(localStorage).sort(),Object.entries(sessionStorage).sort()]));
  const ready=async()=>{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.evaluate(()=>document.fonts.ready);
    await click("#sampleBtn");await p.waitForSelector("#roundGoal");await deck();await total(100);
    await p.waitForLoadState("networkidle");
  };
  const edit=async(undo)=>{
    await p.fill("#deckSearch",sidar);
    await click(undo?"#deckEditor .restore":"#deckEditor .cut");
    await total(undo?100:99);
    await p.fill("#deckSearch","");await click("#cardsGalleryBtn");
  };
  const basicDeck=async()=>{
    await click("#sampleExit");await p.waitForSelector("#sampleBtn");await p.waitForLoadState("domcontentloaded");
    await p.fill("#exportText","1 "+leader+"\n99 Forest");await click("#loadBtn");
    await p.waitForSelector("#app");if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
    await deck();await total(100);
  };
  const fit=async()=>{
    const issues=await p.locator("#synergyMap").evaluate(d=>{
      const box=d.getBoundingClientRect(), bad=[];
      if(box.left < -1||box.right>innerWidth+1||box.top < -1||box.bottom>innerHeight+1||
          d.scrollWidth>d.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1)bad.push("viewport");
      for(const e of d.querySelectorAll("button,select,summary")){
        const r=e.getBoundingClientRect();
        if(r.width&&r.height&&(r.width<44||r.height<44||r.left<box.left-1||r.right>box.right+1))
          bad.push([e.id||e.textContent.slice(0,30),r.width,r.height,r.left,r.right]);
      }
      return bad;
    });
    assert.deepEqual(issues,[]);
  };
  const inspectRules=async()=>{
    const disclosure=p.locator("#mapEvidence details:not([open]) summary");
    if(await disclosure.count())await disclosure.first().click();
    const quotes=p.locator("#mapEvidence blockquote");
    await quotes.first().waitFor({state:"visible"});
    assert.equal(await quotes.count(),2);
    return (await quotes.allTextContents()).join(" ");
  };
  const names=()=>p.locator("#mapFocus option").allTextContents();
  const open=async(keyboard=false)=>{
    if(keyboard){await p.focus("#openMap");await p.keyboard.press("Enter");}
    else await click("#openMap");
    await p.waitForSelector("#synergyMap[open]");
    await fit();
  };
  const close=async(keyboard=false)=>{
    if(keyboard)await p.keyboard.press("Escape");
    else await click("#mapClose");
    await p.waitForSelector("#synergyMap[open]",{state:"hidden"});
    await p.waitForFunction(()=>document.activeElement.id==="openMap");
  };
  try{
    await ready();
    const state=await saved(), start=external.length;
    const shot=async step=>{if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+"/"+width+"-"+colorScheme+"-"+step+".png"});};
    await shot("entry");
    const launch=await p.locator("#openMap").boundingBox();
    assert.ok(launch.width>=44&&launch.height>=44);
    await p.evaluate(()=>{
      const button=document.getElementById("openMap");
      window.mapTimes=[];
      // The same-origin frame receives storage changes, even changes later undone.
      const observer=document.createElement("iframe");
      observer.hidden=true;document.body.append(observer);
      window.mapWrites=[];
      observer.contentWindow.addEventListener("storage",e=>window.mapWrites.push(e.key));
      button.addEventListener("click",()=>{
        const start=performance.now(), times={};
        window.mapTimes.push(times);
        button.addEventListener("click",()=>{times.handler=Math.round(performance.now()-start);},{once:true});
        requestAnimationFrame(()=>{times.frame=Math.round(performance.now()-start);});
      },{capture:true});
    });
    await ctx.setOffline(true);
    await open(!mobile);
    await p.waitForFunction(()=>window.mapTimes[0].frame!=null);
    await shot("map");
    assert.match(await p.innerText("#mapCenter"),/Kaust/);
    const originalNames=await names();
    assert.ok(originalNames.includes(sidar));
    const links=p.locator("#mapLinks button:visible");
    assert.equal(await links.count(),4);
    // Hit the visible wire itself, avoiding portions underneath the two card labels.
    const wire=p.locator("#mapLinks svg .map-hit").nth(1);
    await p.locator("#mapLinks").scrollIntoViewIfNeeded();
    const point=await wire.evaluate(line=>{
      for(let i=5;i<95;i+=5){
        const {x,y}=line.getPointAtLength(line.getTotalLength()*i/100).matrixTransform(line.getScreenCTM());
        if(document.elementFromPoint(x,y)===line)return {x,y};
      }
    });
    assert.ok(point,"A connector must have an exposed tap area");
    if(mobile)await p.touchscreen.tap(point.x,point.y);else await p.mouse.click(point.x,point.y);
    await p.waitForSelector('#mapLinks [data-slot="1"][aria-pressed="true"]');
    assert.ok((await p.innerText("#mapRefocus")).includes(await links.nth(1).getAttribute("title")));
    const firstPage=await links.allTextContents();
    await click("#mapNext");await fit();
    assert.notDeepEqual(await links.allTextContents(),firstPage);
    await click("#mapPrev");assert.deepEqual(await links.allTextContents(),firstPage);
    assert.equal(await p.isDisabled("#mapPrev"),true);
    if(mobile)await links.first().tap();
    else{await links.first().focus();await p.keyboard.press("Enter");}
    await inspectRules();await shot("rules");
    await fit();
    await click("#mapReset");
    await p.selectOption("#mapGroup","payoff");
    assert.ok((await links.allInnerTexts()).every(t=>t.includes("Payoff")));
    await p.selectOption("#mapGroup","setup");
    assert.equal(await p.inputValue("#mapGroup"),"setup");
    // The first frame must also have enough contrast when the selection changes.
    const contrast=await p.evaluate(()=>new Promise(resolve=>{
      const b=document.getElementById("mapList");
      const lum=value=>{
        const c=value.match(/[0-9]+/g).slice(0,3).map(n=>n/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4);
        return c[0]*.2126+c[1]*.7152+c[2]*.0722;
      };
      b.addEventListener("click",()=>{
        const s=getComputedStyle(b),a=lum(s.color),z=lum(s.backgroundColor);
        resolve((Math.max(a,z)+.05)/(Math.min(a,z)+.05));
      },{once:true});
      b.click();
    }));
    assert.ok(contrast>=4.5,"First frame contrast "+contrast);
    await click("#mapList");await click("#mapList");await fit();
    assert.equal(await p.getAttribute("#mapList","aria-pressed"),"true");
    await shot("list");
    const aria=await p.locator("#mapLinks").ariaSnapshot();
    assert.match(aria,/group "Select a connection"[\s\S]*Kaust[\s\S]*button "Setup from Sidar Kondo of Jamuraa" \[pressed\]/);
    assert.deepEqual([...aria.matchAll(/button "([^"]+)"/g)].map(m=>m[1]),
      (await links.locator(".map-name").allTextContents()).map(name=>"Setup from "+name));
    const link=links.filter({hasText:"Sidar"}).first();
    if(mobile)await link.tap();else await link.click();
    const evidence=await inspectRules();
    assert.match(evidence,/without flying or reach/);
    assert.match(evidence,/face-down attacking creature you control face up/);
    assert.match(await p.innerText("#mapEvidence p + p"),/blockers/);
    await click("#mapRefocus");assert.match(await p.innerText("#mapCenter"),/Sidar/);await shot("sidar");
    await click("#mapBack");assert.match(await p.innerText("#mapCenter"),/Kaust/);
    assert.equal(await p.inputValue("#mapGroup"),"setup");
    assert.equal(await link.getAttribute("aria-pressed"),"true");
    await click("#mapReset");assert.match(await p.innerText("#mapCenter"),/Kaust/);
    assert.equal(await p.getAttribute("#mapList","aria-pressed"),"false");
    assert.equal(await p.inputValue("#mapGroup"),"");
    await p.selectOption("#mapFocus",{label:sidar});await fit();
    assert.match(await p.innerText("#mapCenter"),/Sidar/);
    await close(!mobile);
    await ctx.setOffline(false);
    await total(100);assert.equal(await saved(),state);
    assert.deepEqual(external.slice(start),[]);
    assert.deepEqual(await p.evaluate(()=>window.mapWrites),[]);
    await edit(false);await shot("cut");await open();assert.ok(!(await names()).includes(sidar));await close();
    await edit(true);await open();assert.ok((await names()).includes(sidar));await close();
    await total(100);assert.equal(await saved(),state);
    const times=await p.evaluate(()=>window.mapTimes);
    if(mobile)await click("#tabTune");
    if(await p.isVisible(".round-launch"))await click(".round-launch");
    await click(".round-start");await p.waitForSelector(".tune-swap");
    const [removed,added]=await p.locator(".tune-pair button").evaluateAll(bs=>bs.map(b=>b.getAttribute("aria-label")));
    assert.ok(picks.some(c=>c.name===added));
    await click(".tune-swap");await deck();await total(100);await open();
    assert.ok((await names()).includes(added));
    assert.ok(!(await names()).includes(removed));
    await p.selectOption("#mapFocus",{label:added});
    const lead=links.filter({hasText:leader}).first();
    await lead.click();
    assert.match(await p.innerText("#mapEvidence"),/cannot satisfy both|separate from combat/);
    await close();
    if(mobile)await click("#tabTune");
    await click("#tuneView .undo-pair");await total(100);await deck();await open();
    assert.ok(!(await names()).includes(added));
    assert.deepEqual(await names(),originalNames);
    await close();
    assert.equal(times.length,3);
    assert.ok(times.every(t=>t.frame>=t.handler));
    if(colorScheme==="light"){
      await basicDeck();await open();
      assert.equal(await links.count(),0);
      assert.match(await p.innerText("#mapCoverage"),/No supported connections/);
      assert.doesNotMatch(await p.innerText("#synergyMap"),/Sidar/);
      await close();await total(100);
    }
    console.log(width,colorScheme,"map ms",times,"rules, navigation, privacy and cut/restore passed");
    assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{
    for(const [w,h] of apple?[[320,568],[390,844]]:[[1363,936]])
      for(const scheme of ["light","dark"])await check(browser,w,h,scheme);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
