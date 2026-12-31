// node tests/map.playwright.js <preview or Pages URL> [webkit|chromium]
// Only the app's own files load over the network. All card services use public stock fixtures.
"use strict";
const assert=require("node:assert/strict");
const {chromium,webkit,devices}=require("playwright");
const answeringContext=require("./answer-commander.js");
const stock=require("./fixtures/manafold_precons_c80.json").decks.find(d=>d.name==="Deadly Disguise");
const {cards,power}=require("./fixtures/tune-oracle.json");
const picks=[cards["Yarus, Roar of the Old Gods"],cards["Pyrotechnic Performer"]].map(c=>({...c,layout:"normal",prices:{usd:"1.25"}}));
// Public Oracle text from /cards/{id}, normal faces only (CR 305, 603, 707).
const tamer="Nissa, Leyline Tamer", tyrant="Jin-Gitaxias, Progress Tyrant", dash=String.fromCharCode(8212);
const pairCards=[
  {id:"e969d1f3-9595-498b-81cb-6cf4df2cad5d",name:tamer,mana_cost:"{3}{W}{U}{B}{R}",cmc:7,
    type_line:"Legendary Creature "+dash+" Elf Wizard",color_identity:["W","U","B","R"],
    oracle_text:"Deathtouch, vigilance\nLandfall "+dash+" Whenever a land you control enters, draw a card. Then if this is the first time this ability has resolved this turn, reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield and the rest on the bottom of your library in a random order."},
  {id:"c57b4876-5387-4f73-b8e2-8e7bdca8b0bc",name:tyrant,mana_cost:"{5}{U}{U}",cmc:7,
    type_line:"Legendary Creature "+dash+" Phyrexian Praetor",color_identity:["U"],
    oracle_text:"Whenever you cast an artifact, instant, or sorcery spell, copy that spell. You may choose new targets for the copy. This ability triggers only once each turn. (A copy of a permanent spell becomes a token.)\nWhenever an opponent casts an artifact, instant, or sorcery spell, counter that spell. This ability triggers only once each turn."}
].map(c=>({...c,layout:"normal",keywords:[],power:"5",toughness:"5"}));
const all=stock.cards.map(({card})=>({...card,power:power[card.name],
  toughness:card.name==="Krosan Cloudscraper"?"13":cards[card.name]?.toughness})).concat(picks,pairCards);
const sidar="Sidar Kondo of Jamuraa", leader=stock.cards[0].card.name;
const cardviews=picks.map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:0.1}));
const url=process.argv[2]||"http://127.0.0.1:8572/", base=new URL(".",url).href, apple=process.argv[3]==="webkit";
async function check(browser,width,height,colorScheme){
  const mobile=width<900, errors=[], external=[];
  const ctx=await answeringContext(browser,{...(apple?devices["iPhone 13"]:{}),viewport:{width,height},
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
    await require("./kaust-sample")(p);
    await click("#sampleBtn");await p.waitForSelector("#tuneView .tune-swap");await deck();await total(100);
    await p.waitForLoadState("networkidle");
  };
  const edit=async(undo)=>{
    await click("#cardsListBtn");
    await p.fill("#deckSearch",sidar);
    await click(undo?"#deckEditor .restore":"#deckEditor .cut");
    await total(undo?100:99);
    await p.fill("#deckSearch","");await click("#cardsGalleryBtn");
  };
  const basicDeck=async()=>{
    await click("#sampleExit");await p.waitForSelector("#sampleBtn");await p.waitForLoadState("domcontentloaded");
    await p.fill("#exportText","1 "+leader+"\n99 Forest\n1 Unresolved Test Card");await click("#loadBtn");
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
  const search=async name=>{
    await p.fill("#mapFocus",name);
    const card=p.locator("#mapLookup button").filter({hasText:name});
    assert.equal(await card.count(),1);
    if(mobile)await card.tap();else await card.press("Enter");
  };
  const has=async name=>{
    await p.fill("#mapFocus",name);
    const found=await p.locator("#mapLookup button").filter({hasText:name}).count();
    await p.fill("#mapFocus","");
    return found>0;
  };
  const open=async(keyboard=false)=>{
    if(keyboard){await p.focus("#openMap");await p.keyboard.press("Enter");}
    else await click("#openMap");
    await p.waitForSelector("#synergyMap[open]");
    await fit();
    assert.equal(await p.getAttribute("#mapHome","aria-pressed"),"true");
    if(await p.innerText("#mapPairs")==="Map")await click("#mapPairs");
  };
  const close=async(keyboard=false)=>{
    if(keyboard)await p.keyboard.press("Escape");
    else await click("#mapClose");
    await p.waitForSelector("#synergyMap[open]",{state:"hidden"});
    await p.waitForFunction(()=>document.activeElement.id==="openMap");
  };
  try{
    await ready();
    await click('[data-side="analysis"]');
    const deckScroll=()=>p.evaluate(()=>[window.scrollY,document.querySelector("#app .side").scrollTop]);
    await p.evaluate(narrow=>{
      if(narrow)window.scrollTo(0,72);else document.querySelector("#app .side").scrollTop=72;
      document.getElementById("openMap").focus({preventScroll:true});
    },mobile);
    const before=await deckScroll();
    await p.keyboard.press("Enter");await p.waitForSelector("#synergyMap[open]");
    await p.focus("#mapClose");await p.keyboard.press("PageDown");
    assert.deepEqual(await deckScroll(),before,"PageDown leaked to the deck");
    assert.ok(await p.locator("#mapSummary").evaluate(s=>s.scrollHeight<=s.clientHeight||s.scrollTop>0));
    await close(true);assert.deepEqual(await deckScroll(),before,"lost Analysis position");
    assert.equal(await p.getAttribute('[data-side="analysis"]',"aria-pressed"),"true");
    await click("#sideTabDeck");await p.waitForLoadState("networkidle");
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
    assert.ok(await has(sidar));
    await search("Krosan Cloudscraper");await click("#mapCenter");
    assert.match(await p.innerText("#mapEvidence .map-facts"),/13\/13[\s\S]*Mana cost.*7 generic \+ green \+ green \+ green/);
    assert.equal(await p.locator("#mapEvidence img").count(),0);
    assert.equal(await p.isVisible(".map-printing"),colorScheme==="dark");
    await shot("printed");await click("#mapProofClose");await click("#mapBack");
    // The same pair can have a different effect in each direction.
    const raptor="Deathmist Raptor", arrow=" "+String.fromCharCode(8594)+" ";
    assert.match(await p.innerText("#mapCount"),/25 cards\s*26 effects/);
    await click("#mapList");await fit();await shot("directions");
    const allEffects=p.locator("#mapLinks .map-row");
    assert.equal(await allEffects.count(),26);
    for(const [from,to,kind] of [[leader,raptor,"Graveyard"],[raptor,leader,"Face-down attack"]]){
      const label=from+arrow+to, row=allEffects.filter({hasText:label});
      assert.equal(await row.count(),1);
      assert.ok((await row.innerText()).includes(kind));
      if(mobile)await row.tap();else await row.press("Enter");
      assert.equal(await p.innerText("#mapEvent"),kind);
      assert.equal(await p.locator("#mapEvidence h3").first().innerText(),label);
      await click("#mapProofClose");
    }
    await click("#mapList");
    await search("Panoptic Projektor");
    await p.selectOption("#mapGroup","type-Cost reduction");
    await click("#mapZoom");
    const nodes=p.locator("#mapLinks .map-node"), den=nodes.filter({hasText:"Den Protector"});
    const canvas=await p.locator("#mapStage").boundingBox(), box=await den.boundingBox();
    const mx=canvas.x+canvas.width/2, my=canvas.y+canvas.height/2;
    let dy=box.y+box.height/2-my;
    while(dy>1){
      const step=Math.min(canvas.height*.7,dy);
      await p.mouse.move(mx,my+step/2);await p.mouse.down();
      await p.mouse.move(mx,my-step/2,{steps:8});await p.mouse.up();
      dy-=step;
    }
    const center=await p.locator("#mapCenter").boundingBox();
    assert.ok(center.y+center.height<canvas.y,"focus card has left the viewport");
    assert.equal(await p.innerText("#mapAnchor"),"Panoptic Projektor");
    assert.ok(await p.isVisible("#mapAnchor"));
    await shot("branches");
    const previous=await nodes.filter({hasText:"Akroma"}).boundingBox(), target=await den.boundingBox();
    const index=await den.getAttribute("data-slot");
    const branch=await p.locator('#mapLinks .map-hit[data-slot="'+index+'"]').evaluate(path=>{
      const origin=path.getPointAtLength(0).matrixTransform(path.getScreenCTM());
      const badge=path.previousElementSibling.querySelector("circle").getBoundingClientRect();
      const x=badge.left+badge.width/2, y=badge.top+badge.height/2;
      return {left:origin.x,top:origin.y,x,y,taps:document.elementFromPoint(x,y)===path};
    });
    assert.ok(Math.abs(branch.left-mx)<2,"branch starts at focus spine");
    assert.ok(branch.top-previous.y-previous.height>21 && target.y-branch.top>21,"no wire joins adjacent cards");
    assert.ok(branch.taps,"branch arrow opens its own proof");
    if(mobile)await p.touchscreen.tap(branch.x,branch.y);else await p.mouse.click(branch.x,branch.y);
    assert.equal(await p.locator("#mapEvidence h3").first().innerText(),"Panoptic Projektor"+arrow+"Den Protector");
    await shot("branch-proof");await click("#mapProofClose");
    await click("#mapReset");
    await p.fill("#mapFocus","Arcane Signet");
    const support=p.locator('#mapLookup [data-status="unlinked"]');
    assert.match(await support.innerText(),/No supported link/);
    await support.click();await shot("support");
    assert.match(await p.innerText("#mapEvidence"),/any color/i);
    await click("#mapProofClose");await click("#mapBack");
    assert.equal(await p.inputValue("#mapFocus"),"");assert.match(await p.innerText("#mapCenter"),/Kaust/);
    await click("#mapHome");await shot("overview");
    assert.match(await p.innerText("#mapLeader"),/25 cards linked to your commander/);
    assert.match(await p.innerText("#mapOverview"),/Boltbender[\s\S]*options[\s\S]*Sidar Kondo/);
    await click(".map-route-list summary");
    const routeRows=p.locator(".map-route-list .map-row");
    assert.equal(await routeRows.count(),3);
    assert.match(await p.innerText(".map-route-list"),/No finishing sequence/);
    const routeTitle=await routeRows.nth(1).locator("b").innerText();
    if(mobile)await routeRows.nth(1).tap();else await routeRows.nth(1).press("Enter");
    assert.equal(await p.innerText("#pathPick option:checked"),routeTitle);
    await click("#mapBack");await click(".map-route-list summary");
    const effects=p.locator(".map-effect");
    assert.ok(await effects.count()>4);
    await click("#mapCoverage");assert.ok((await p.innerText("#mapUnlinked")).length>24);
    const groupTotal=await effects.filter({hasText:"Face-down attack"}).innerText();
    const casts=effects.filter({hasText:"Creature cast"});
    if(mobile)await casts.tap();else await casts.click();
    const n=Number((await p.innerText("#mapEffect")).match(/(\d+) links/)[1]);
    assert.ok(n>30);
    assert.equal(await p.locator("#mapMatches button").count(),n);
    await p.fill("#mapFilter","Whisperer");
    assert.ok((await p.locator("#mapMatches button").count())<n);
    await click("#mapMatches button");
    assert.match(await p.innerText("#mapEvidence"),/Whisperer/);
    await click("#mapProofClose");await click("#mapBack");
    await click(".map-hero");
    assert.match(await p.innerText("#pathProof"),/Opposing creatures without flying or reach cannot block/);
    await click("#mapBack");await click("#mapLeader");
    const links=p.locator("#mapLinks .map-node");
    const count=await links.count();
    assert.ok(await p.locator("#mapStage").evaluate(stage=>{
      const frame=stage.getBoundingClientRect();
      return [...stage.querySelectorAll(".map-node")].every(node=>{
        const r=node.getBoundingClientRect();
        return r.top>=frame.top && r.bottom<=frame.bottom && r.height>=44 && r.width>=44 && node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      });
    }),"all starting nodes fit and respond at center");
    assert.ok(count>=3);
    // A repaint can detach the old SVG between resolving a locator and measuring it.
    // Select and hit-test the current connector in a single browser task.
    const point=await p.evaluate(()=>{
      const line=document.querySelector("#mapLinks svg .map-hit");
      const {x,y}=line.getPointAtLength(line.getTotalLength()/2).matrixTransform(line.getScreenCTM());
      return document.elementFromPoint(x,y)===line ? {x,y} : null;
    });
    assert.ok(point,"Connector has an exposed tap area");
    if(mobile)await p.touchscreen.tap(point.x,point.y);else await p.mouse.click(point.x,point.y);
    assert.match(await p.innerText("#mapRefocus"),/Sidar/);
    await inspectRules();await shot("rules");
    await click("#mapProofClose");
    const sidarNode=links.filter({hasText:"Sidar"});
    if(mobile)await sidarNode.tap();else await sidarNode.press("Enter");
    assert.match(await p.innerText("#mapCenter"),/Sidar/);
    await click("#mapBack");await click("#mapZoom");
    const transform=()=>p.locator("#mapLinks").evaluate(l=>l.style.transform);
    const zoomed=await transform();
    assert.match(zoomed,/1\.25/);
    const area=await p.locator("#mapStage").boundingBox();
    await p.mouse.move(area.x+area.width/2,area.y+area.height/2);
    await p.mouse.down();await p.mouse.move(area.x+40,area.y+40,{steps:8});await p.mouse.up();
    assert.notEqual(await transform(),zoomed,"drag moves the viewport");
    await click("#mapFit");assert.match(await transform(),/scale\(1\)/);
    await fit();
    const cluster=p.locator('#mapLinks [aria-label^="Expand"]').filter({hasText:"Face-down attack"});
    const size=Number((await cluster.innerText()).match(/(\d+) cards/)[1]);
    if(mobile)await cluster.tap();else await cluster.press("Enter");
    assert.equal(await links.count(),size);
    assert.ok(groupTotal.includes(size+" links"),"same supporting pairs in the deck cluster and neighborhood");
    assert.equal(await links.filter({hasText:"Deathmist Raptor"}).count(),1,"additional effect belongs in the group");
    assert.ok(size>6,"all group members remain reachable");
    await click("#mapBack");assert.equal(await links.count(),count);
    await p.selectOption("#mapGroup","payoff");
    assert.ok(await links.count());
    assert.equal(await p.locator(".map-node:not([data-kind=payoff])").count(),0);
    await p.selectOption("#mapGroup","setup");
    assert.equal(await p.inputValue("#mapGroup"),"setup");
    await p.fill("#mapFocus","Trail of Mystery");
    assert.match(await p.innerText("#mapLookup"),/Hidden by filter/);
    await p.fill("#mapFocus","");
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
    assert.equal(await p.innerText("#mapList"),"List");await click("#mapPairs");
    assert.equal(await p.getAttribute("#mapList","aria-pressed"),"false");await click("#mapList");
    const aria=await p.locator("#mapLinks").ariaSnapshot();
    assert.match(aria,/Card connections[\s\S]*Kaust[\s\S]*Sidar Kondo of Jamuraa/);
    const link=p.locator("#mapLinks .map-row").filter({hasText:"Sidar"}).first();
    if(mobile)await link.tap();else await link.click();
    const evidence=await inspectRules();
    assert.match(evidence,/without flying or reach/);
    assert.match(evidence,/face-down attacking creature you control face up/);
    assert.match(await p.innerText("#mapEvidence p + p"),/blockers/);
    await click("#mapRefocus");assert.match(await p.innerText("#mapCenter"),/Sidar/);await shot("sidar");
    await click("#mapBack");assert.match(await p.innerText("#mapCenter"),/Kaust/);
    assert.equal(await p.inputValue("#mapGroup"),"setup");
    assert.ok(await link.isVisible());
    await click("#mapReset");assert.match(await p.innerText("#mapCenter"),/Kaust/);
    assert.equal(await p.getAttribute("#mapList","aria-pressed"),"false");
    assert.equal(await p.inputValue("#mapGroup"),"");
    await search(sidar);await fit();
    assert.match(await p.innerText("#mapCenter"),/Sidar/);
    await close(!mobile);
    await ctx.setOffline(false);
    await total(100);assert.equal(await saved(),state);
    assert.deepEqual(external.slice(start),[]);
    assert.deepEqual(await p.evaluate(()=>window.mapWrites),[]);
    {
    await click("#openMap");await click("#mapWhole");
    const network=p.locator(".network-card");
    const n=await network.count();assert.ok(n>25);
    assert.equal(new Set(await network.evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")))).size,n);
    assert.ok(await network.evaluateAll(xs=>xs.every(x=>x.clientHeight>=44&&x.clientWidth>=44)));
    assert.match(await p.innerText("#mapAnchor"),/Whole deck/);
    await shot("network");await click("#mapZoom");await click("#mapFit");
    await click(".network-card.leader");assert.match(await p.innerText("#mapCenter"),/Kaust/);
    await click("#mapBack");assert.equal(await network.count(),n);
    await click("#mapList");assert.ok(await p.locator("#mapLinks .map-row").count()>=n);
    await click("#mapLinks .map-row");await inspectRules();await click("#mapProofClose");
    await click("#mapBack");await close();await total(100);assert.equal(await saved(),state);
    }
    await edit(false);await shot("cut");await open();assert.ok(!await has(sidar));await close();
    await edit(true);await open();assert.ok(await has(sidar));
    if(colorScheme==="dark"){
      await click("#mapCenter");await click(".map-printing summary");
      await p.waitForSelector(".map-print");
      assert.equal(await p.getAttribute(".map-print","alt"),leader);
      await fit();await click("#mapProofClose");
    }
    await close();
    await total(100);assert.equal(await saved(),state);
    const times=await p.evaluate(()=>window.mapTimes);
    if(mobile)await click("#tabTune");
    await p.waitForSelector("#tuneView .tune-swap");
    const [added,removed]=await p.locator(".tune-pair .glow-card").evaluateAll(bs=>bs.map(b=>b.getAttribute("aria-label")));
    assert.ok(picks.some(c=>c.name===added));
    await click(".tune-swap");await deck();await total(100);await open();
    assert.ok(await has(added));
    assert.ok(!await has(removed));
    await search(added);await click("#mapList");
    const lead=p.locator("#mapLinks .map-row").filter({hasText:leader}).first();
    await lead.click();
    assert.match(await p.innerText("#mapEvidence"),/cannot satisfy both|separate from combat/);
    await click("#mapProofClose");
    await close();
    if(mobile)await click("#tabTune");
    await click("#tuneView .undo-pair");await total(100);await deck();await open();
    assert.ok(!await has(added));assert.ok(await has(removed));assert.ok(await has(sidar));
    await close();
    assert.equal(times.length,4,"initial view, whole deck, manual cut and restore");
    assert.ok(times.every(t=>t.frame>=t.handler));
    if(colorScheme==="light"){
      await basicDeck();await open();
      assert.equal(await links.count(),0);
      assert.match(await p.innerText("#mapCoverage"),/No supported connections/);
      assert.doesNotMatch(await p.innerText("#synergyMap"),/Sidar/);
      await click("#mapPairs");await p.fill("#mapFocus","Forest");assert.match(await p.innerText("#mapLookup"),/No supported link/);
      await p.fill("#mapFocus","Unresolved Test Card");assert.match(await p.innerText("#mapLookup"),/Not assessed/);
      await close();await total(100);
      // An unlinked commander must never send the player to an arbitrary
      // spell or pass its leader highlight to a different card.
      for(const lands of [false,true]){
        await click("#deckBtn");await click("#newDeckSheetBtn");await p.waitForSelector("#setup");
        const list=[tamer,"Sol Ring",tyrant,"Arcane Signet"].map(name=>"1 "+name);
        if(lands)list.push("96 Plains");
        await p.fill("#exportText",list.join("\n"));await click("#loadBtn");await p.waitForSelector("#app");
        if(await p.isVisible("#planSkipBtn"))await click("#planSkipBtn");
        await deck();await total(lands?100:4);
        await click("#openMap");await fit();await click("#mapLeader");
        if(!lands){
          assert.equal(await p.innerText("#mapEvidence h3"),tamer);
          assert.match(await p.innerText("#mapEvidence"),/Whenever a land you control enters/);
          await click("#mapProofClose");
          assert.match(await p.innerText("#mapOverview"),/at most once each turn/);
          await click("#mapPairs");
          assert.equal(await p.locator(".network-card.leader").count(),0);
          assert.equal(await p.innerText("#mapAnchor"),"Whole deck");
          await search(tyrant);await click("#mapList");
          await p.locator("#mapLinks .map-row").filter({hasText:"Sol Ring"}).click();
          assert.match(await p.innerText("#mapEvidence"),/Once each turn/);
          await click("#mapRefocus");assert.equal(await p.innerText("#mapCenter"),"Sol Ring");
          await click("#mapBack");assert.equal(await p.innerText("#mapCenter"),tyrant);
          await click("#mapReset");assert.equal(await p.innerText("#mapAnchor"),"Whole deck");
        }else{
          assert.equal(await p.innerText("#mapCenter"),tamer);await click("#mapList");
          assert.equal(await p.locator("#mapLinks .map-row").count(),1);
          await click("#mapLinks .map-row");
          assert.equal(await p.innerText("#mapEvent"),"Landfall");
          assert.match(await p.innerText("#mapEvidence"),/first time this ability has resolved this turn/);
          await click("#mapProofClose");
        }
        await close();await total(lands?100:4);
      }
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
