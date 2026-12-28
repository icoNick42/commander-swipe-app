// node tests/map-choices.playwright.js <app URL> [chromium|webkit]
// Public Oracle fixtures. The map itself must work offline.
"use strict";
const assert=require("node:assert/strict");
const {chromium,webkit,devices}=require("playwright");
const answeringContext=require("./answer-commander.js");
const url=process.argv[2]||"http://127.0.0.1:8578/",base=new URL(".",url).href,apple=process.argv[3]==="webkit";
const twins=["Soul Warden","Soul's Attendant"], payoff="Ajani's Pridemate";
const names=["Zurgo Stormrender",...twins,payoff,"Reassembling Skeleton","Torpor Orb","Solemnity",
  "Rest in Peace","Walking Ballista","Triskelion","Heliod, Sun-Crowned","Young Pyromancer","Swords to Plowshares"];
const list=names.map(n=>"1 "+n).concat("29 Plains","29 Swamp","29 Mountain").join("\n");
const pool=require("./fixtures/scryfall_deck.json").data.concat(
  ...["map-life","map-victory","map-events"].map(x=>require("./fixtures/"+x+".json").cards)
).map(c=>({...c,image_uris:undefined,oracle_id:c.oracle_id||c.id,legalities:{commander:"legal"},
  color_identity:c.color_identity||[...new Set(c.mana_cost?.match(/[UBRGW]/g)||[])]}));
async function journey(browser,width,height){
  const ctx=await answeringContext(browser,{...(apple?devices["iPhone 13"]:{}),viewport:{width,height},
    deviceScaleFactor:1,serviceWorkers:"block",reducedMotion:"reduce",colorScheme:width===320?"light":"dark"});
  const errors=[],requests=[];
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers||[];
      return r.fulfill({json:{data:ids.map(x=>pool.find(c=>c.id===x.id||c.name===x.name)).filter(Boolean),has_more:false}});
    }
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    errors.push("Unexpected host "+u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.on("pageerror",e=>errors.push(e.message));p.on("request",r=>requests.push(r.url()));
  p.setDefaultTimeout(7500);
  const tap=sel=>apple?p.tap(sel):p.click(sel);
  const focus=async(name,other)=>{
    await tap("#mapPairs");
    await p.fill("#mapFocus",name);
    const card=p.locator("#mapLookup button").filter({hasText:name});
    if(apple)await card.tap();else await card.press("Enter");
    await tap("#mapList");
    const link=p.locator("#mapLinks .map-row").filter({hasText:name+" "+String.fromCharCode(8594)+" "+other});
    if(apple)await link.tap();else await link.press("Enter");
  };
  const warning=name=>p.locator(".route-warning").filter({hasText:name});
  const cited=async name=>warning(name).locator("blockquote strong").allTextContents();
  const fit=async()=>{
    assert.ok(await p.locator("#synergyMap").evaluate(d=>
      d.scrollWidth<=d.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1&&
      [...d.querySelectorAll("select,button,summary")].every(el=>{
        const r=el.getBoundingClientRect();
        return !r.width||(r.width>=44&&r.height>=44&&r.left>=-1&&r.right<=innerWidth+1);
      })),"dialog overflow or undersized control");
  };
  const saved=()=>p.evaluate(()=>JSON.stringify([Object.entries(localStorage).sort(),Object.entries(sessionStorage).sort()]));
  try{
    await p.goto(url,{waitUntil:"domcontentloaded"});
    await p.fill("#exportText",list);await tap("#loadBtn");await p.waitForSelector("#app");
    if(await p.isVisible("#planSkipBtn"))await tap("#planSkipBtn");
    if(apple)await tap("#tabDeck");await tap("#sideTabDeck");
    assert.equal(await p.innerText("#deckTotal"),"100");
    await p.waitForLoadState("networkidle");await ctx.setOffline(true);
    const before=await saved(),start=requests.length;
    await tap("#openMap");await focus(twins[0],twins[1]);
    // They interact in play, but both are alternatives in the same life-gain slot.
    if(await p.isVisible("#mapEvidence .map-more"))errors.push("route offered for mutually exclusive alternatives");
    await tap("#mapProofClose");await tap("#mapRoutes");
    for(const id of ["life-return","spell-token"]){
      // Step-specific Torpor Orb gate in the first route, ordinary conflict in the second.
      await p.selectOption("#pathPick",id);
      const choice=p.locator("#pathSteps select").filter({has:p.locator("option",{hasText:twins[0]})});
      const other=await choice.locator("option").nth(1).textContent();
      await warning("Torpor Orb").locator("summary").click();
      await choice.selectOption({label:other});
      const quoted=await cited("Torpor Orb");
      if(quoted.length!==2||quoted[1]!==other)errors.push(id+" selected "+other+" but cited "+quoted.join(" / "));
      if(!await warning("Torpor Orb").locator("blockquote").last().isVisible())errors.push("disclosure closed on change");
      const proof=pool.find(c=>c.name===other).oracle_text;
      if(!(await warning("Torpor Orb").textContent()).includes(proof))errors.push(id+" stale Oracle text");
      await fit();
    }
    await p.selectOption("#pathPick","lifelink-counter");
    await p.selectOption(".variant-pick select",{label:"Heliod, Sun-Crowned + Triskelion"});
    assert.deepEqual(await cited("Solemnity"),["Solemnity","Triskelion"]);
    for(const name of twins){
      await tap("#mapPairs");await focus(name,payoff);await tap("#mapEvidence .map-more");
      assert.equal(await p.inputValue("#pathPick"),"life-return");
      assert.deepEqual(await p.locator("#pathSteps summary b").allTextContents(),["Reassembling Skeleton",name,payoff]);
      assert.deepEqual(await cited("Torpor Orb"),["Torpor Orb",name]);
    }
    await fit();await tap("#mapClose");
    assert.ok(await saved()===before,"map wrote storage");
    assert.deepEqual(requests.slice(start),[]);assert.deepEqual(errors,[]);
    console.log(width,"alternative warnings, variant, same-step rejection and pair selection passed");
  }catch(e){
    console.error(errors,await p.locator("#synergyMap[open]").allInnerTexts());throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{for(const [w,h] of apple?[[320,568],[390,844]]:[[1363,936]])await journey(browser,w,h);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
