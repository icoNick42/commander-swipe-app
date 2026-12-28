// Run against a preview with Playwright and CHROME_BIN or WEBKIT_BIN set.
// Card services are fixtures. Each UI case gets a disposable profile.
"use strict";
const {chromium,webkit,devices}=require("playwright");
const assert=require("node:assert/strict");
const base=process.argv[2] || "http://127.0.0.1:8719/";
const CS=require("../core.js");
const engine=process.argv[3]||(process.env.WEBKIT_BIN?"webkit":"chromium");
const key="cs:commanderFavorites";
const example="Marrow-Gnawer", partner="Tymna the Weaver", other="Thrasios, Triton Hero";
const names=[example,partner,other,"Asmoranomardicadaistinaculdacar"];
function card(name,i){
  return {name,id:"c-"+i,oracle_id:"o-"+i,type_line:"Legendary Creature - Wizard",mana_cost:"{2}{B}",cmc:3,
    oracle_text:[partner,other].includes(name)?"Partner":"Draw a card. ".repeat(25),
    color_identity:["B"],legalities:{commander:"legal"},keywords:[],image_uris:{normal:"https://cards.scryfall.io/normal/front/"+i+".jpg"}};
}
// Check the selection and draft boundary, with minimal identity fixtures.
const featured=[
  ["Doctor Doom, King of Latveria","UBR"],
  ["Aesi, Tyrant of Gyre Strait","GU"],
  ["Giada, Font of Hope","W"],
  ['Henzie "Toolbox" Torre',"BRG"]
];
async function starters(browser,w,h){
  for(const [i,[n]] of featured.entries()){
    const {p}=await start(browser,w,h);
    const original=CS.newBuild({commander:n,text:"1 "+n,bracket:2,search:true},900);
    const id="cs:build:build-previous-"+i;
    await p.evaluate(([id,data])=>localStorage.setItem(id,JSON.stringify(data)),[id,original]);
    await p.reload({waitUntil:"domcontentloaded"});
    const storage=()=>p.evaluate(()=>Object.entries(localStorage).sort());
    const before=await storage();
    const choice=p.locator("#starterGrid button").nth(i);
    assert.equal(await choice.locator("strong").textContent(),n);
    const activate=async b=>w<900?b.tap():b.click();
    const box=await choice.boundingBox();assert.ok(box.height>=44&&box.width>=44);
    await activate(choice);
    await p.waitForSelector("#chosenCmd");
    // The choice stays in view with its card, its table options and the button that starts.
    assert.equal(await p.innerText("#chosenName"),await p.evaluate(x=>CS.teamName([x]),n));
    assert.equal(await p.locator("#chosenArt img").count(),1);
    assert.ok(await p.locator("#chosenCmd").evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=-1&&r.bottom<=innerHeight+1}),"chosen commander on screen");
    await activate(p.locator("#chosenChange"));await p.waitForSelector("#chosenCmd",{state:"hidden"});
    assert.equal(await p.inputValue("#cmdSearch"),"");await activate(choice);await p.waitForSelector("#chosenCmd");
    assert.equal(await p.inputValue("#cmdSearch"),n);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await activate(p.locator("#bracketPick button").nth(2));
    assert.match(await p.innerText("#bracketNote"),/3 Game Changers, none from Permanent Fast Mana/);
    assert.deepEqual(await storage(),before);
    // The idea is only something to read. It never opens a form or becomes a plan.
    const note=await p.innerText("#ideaNote");
    assert.ok(note.includes(n)&&/set a plan later in Your Deck/.test(note),note);
    await activate(p.locator("#buildBtn"));await p.waitForSelector("#app");
    assert.equal(await p.textContent("#deckTotal"),"1");
    assert.equal(await p.textContent("#cmdFull"),n);
    assert.equal(await p.locator("#planAsk").count(),0);
    assert.ok(!(await storage()).some(([key])=>/^cs:(?:deckPlan|plan):/.test(key)),"no plan from an idea");
    // Your Deck still opens an optional plan, empty until the player picks. Cancel saves nothing.
    if(w<900)await activate(p.locator("#tabDeck"));
    await activate(p.locator('[data-side="analysis"]'));await activate(p.locator("#planChangeBtn"));
    await p.waitForSelector("#planSheet[open] .goal-editor");
    assert.equal(await p.locator("[data-run][data-state=selected],[data-win][data-state=selected]").count(),0);
    await activate(p.locator('[data-run="lands"]'));
    await activate(p.locator("#planSkipBtn"));await p.waitForSelector("#planSheet",{state:"hidden"});
    assert.ok(!(await storage()).some(([key])=>/^cs:(?:deckPlan|plan):/.test(key)),"Cancel saves no plan");
    const saved=(await storage()).filter(([key])=>key.startsWith("cs:build:"));
    assert.equal(saved.length,2);
    assert.equal(saved.find(([key])=>key===id)[1],JSON.stringify(original));
    const rec=JSON.parse(saved.find(([key])=>key!==id)[1]);
    assert.equal(rec.text,"1 "+n);assert.equal(rec.bracket,3);
    await p.reload({waitUntil:"domcontentloaded"});await p.waitForSelector("#app");
    assert.equal(await p.textContent("#cmdFull"),n);
    assert.equal(await p.textContent("#deckTotal"),"1");
    await p.context().close();
  }
  console.log(engine,w,"four new separate drafts, optional plan, table, reload and previous builds preserved");
}
const all=names.map(card).concat(featured.map(([n,colors],i)=>({...card(n,i+4),color_identity:[...colors],oracle_text:""})));
const errors=[];
async function start(b,w,h,options={}){
  const ctx=await b.newContext({...(engine==="webkit"?devices["iPhone 13"]:{}),isMobile:w<900,hasTouch:w<900,
    viewport:{width:w,height:h},deviceScaleFactor:1,reducedMotion:options.motion?"no-preference":"reduce",serviceWorkers:"block"});
  const p=await ctx.newPage();
  p.setDefaultTimeout(base.startsWith("https")?20000:5000);
  p.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
  const requests=[];
  await p.route("https://cards.scryfall.io/**",r=> options.imageError ? r.abort() : r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 488 680" width="488" height="680"><rect width="488" height="680" rx="23" fill="#5a5271"/><text x="20" y="53" font-size="26" fill="white">Full frame</text><text x="20" y="660" font-size="20" fill="white">Artist credit</text></svg>'}));
  await p.route("https://api.scryfall.com/**",async r=>{
    const u=new URL(r.request().url());
    requests.push(u.pathname+u.search);
    if(u.pathname==="/cards/named"){
      const x=all.find(c=>c.name===u.searchParams.get("exact"));
      if(options.offline)return r.abort();
      return r.fulfill({json:x||all[0]});
    }
    if(u.pathname==="/cards/collection"){
      const ids=r.request().postDataJSON()?.identifiers||[];
      return r.fulfill({json:{data:ids.map(q=>all.find(c=>c.name===q.name||q.id===c.id)).filter(Boolean),not_found:[]}});
    }
    const q=u.searchParams.get("q")||"";
    if(q.includes("-t:background")){
      if(options.offline)return r.abort();
      if(options.wait)await new Promise(a=>setTimeout(a,500));
      if(options.exhaust)return r.fulfill({json:{data:[all[0]],has_more:true,next_page:"https://bad.invalid/" }});
      if(options.broken)return r.fulfill({json:{data:[]}});
      if(options.badImage)return r.fulfill({json:{data:[{...all[0],image_uris:{normal:"https://bad.invalid/card.jpg"}}]}});
      if(options.fallback)return r.fulfill({json:{data:[all[3],all[0]]}});
      const data=all.slice(0,3).concat({...all[3],legalities:{commander:"banned"}});
      return r.fulfill({json:{data,has_more:false}});
    }
    return r.fulfill({json:{data:all.slice(0,3),has_more:false}});
  });
  await p.route("https://bad.invalid/**",r=>{errors.push("Invalid image or page URL requested");return r.abort()});
  await p.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[]}}}}));
  await p.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
  if(options.block)await p.addInitScript(()=>{Object.defineProperty(window,"localStorage",{get(){throw Error("blocked")}})});
  if(options.full)await p.addInitScript(()=>{Storage.prototype.setItem=function(){throw Error("full")}});
  await p.goto(base,{waitUntil:"domcontentloaded",timeout:45000});
  await p.waitForSelector("#discoverOpen");
  return {p,requests};
}
const read=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
const click=async(p,id)=>p.viewportSize().width<900? p.tap("#discover"+id):p.click("#discover"+id);
const name=p=>p.innerText("#discoverName");
const expectCard=async p=>{await p.waitForSelector("#discoverCard");await p.evaluate(()=>document.fonts.ready)};
async function swipe(p,sign){
  const r=await p.locator("#discoverFace").boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
  await p.mouse.move(x-sign*30,y);
  await p.mouse.down();
  await p.mouse.move(x+sign*44,y,{steps:6});
  await p.mouse.up();
}
async function fit(p,label){
  const result=await p.evaluate(()=>{
    const d=document.getElementById("discoverSheet");
    return {x:d.scrollWidth-d.clientWidth,y:d.scrollHeight-d.clientHeight,
      overflow:document.body.scrollWidth-innerWidth,
      image:document.querySelector("#discoverFace img")?.getBoundingClientRect().width,
      target:[...d.querySelectorAll("button")].filter(x=>x.getBoundingClientRect().width && x.getBoundingClientRect().height<43).map(x=>x.id)};
  });
  console.log(engine,p.viewportSize().width,label,result);
  assert.ok(result.x<2&&result.overflow<2&&result.y<2&&result.target.length===0);
  if(process.env.SHOTS)await p.screenshot({path:engine+"-"+p.viewportSize().width+"-"+label+".png"});
}
async function run(b,w,h){
  const {p,requests}=await start(b,w,h);
  const press=id=>click(p,id);
  const saved=await p.evaluate(n=>{
    const rec=CS.newBuild({commander:n,text:"1 "+n,bracket:2,search:true},900);
    localStorage.setItem("cs:build:build-marrow-gnawer-old",JSON.stringify(rec));
    localStorage.setItem("cs:deck:test","saved");
    return {...localStorage};
  },example);
  const text="1 Sol Ring";
  await p.fill("#exportText",text);
  const legacy={v:1,names:[example,partner]};
  await p.evaluate(([k,data])=>localStorage.setItem(k,JSON.stringify(data)),[key,legacy]);
  assert.equal(await p.locator("#discoverSaved,#discoverFavorites,#discoverSave").count(),0);
  assert.equal(requests.length,0);
  await press("Open");
  await expectCard(p);
  await fit(p,"browse");
  const first=await name(p);
  assert.ok(names.slice(0,3).includes(first));
  await swipe(p,-1);
  const second=await name(p);
  assert.notEqual(first,second);
  await press("Back");
  assert.equal(await name(p),first);
  await p.focus("#discoverFace");await p.keyboard.press("ArrowLeft");
  assert.equal(await name(p),second);
  await press("Pass");
  const third=await name(p);assert.ok(![first,second].includes(third));
  await press("Back");assert.equal(await name(p),second);
  assert.deepEqual(await read(p),legacy);
  await p.keyboard.press("Escape");
  await p.waitForSelector("#discoverSheet",{state:"hidden"});
  assert.equal(await p.inputValue("#exportText"),text);
  const after=await p.evaluate(k=>{const x={...localStorage};delete x[k];return x},key);
  assert.deepEqual(after,saved);
  await p.reload({waitUntil:"domcontentloaded"});
  assert.deepEqual(await read(p),legacy);
  // Discover randomizes its three legal fixture cards. Rewind before choosing.
  async function findCard(target){
    if(await p.isVisible("#chosenChange"))await p.click("#chosenChange");
    await press("Open");await expectCard(p);
    for(let i=0;i<2&&!await p.isDisabled("#discoverBack");i++)await press("Back");
    for(let i=0;i<2&&await name(p)!==target;i++)await press("Pass");
    assert.equal(await name(p),target);
  }
  await findCard(partner);
  await press("Choose");
  assert.equal(await p.inputValue("#cmdSearch"),partner);
  assert.equal(await p.isVisible("#pairBox"),true);
  await p.fill("#pairSearch","Thra");await p.getByRole("button",{name:other,exact:true}).click();
  assert.ok((await p.innerText("#buildBtn")).includes("Thrasios"));
  await p.fill("#exportText",text);
  await findCard(example);
  await press("Choose");
  assert.equal(await p.inputValue("#cmdSearch"),example);
  assert.equal(await p.isVisible("#pairBox"),false);
  assert.equal(await p.inputValue("#exportText"),text);
  assert.equal(await p.innerText("#chosenName"),await p.evaluate(x=>CS.teamName([x]),example));
  assert.equal(await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("cs:build:")).length),1);
  await p.locator("#bracketPick button").first().click();
  await p.click("#buildBtn");
  await p.waitForSelector("#app");
  const builds=await p.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith("cs:build:")));
  assert.equal(builds.length,2);
  assert.equal(builds.find(([k])=>k.endsWith("-old"))[1],saved["cs:build:build-marrow-gnawer-old"]);
  const fresh=JSON.parse(builds.find(([k])=>!k.endsWith("-old"))[1]);
  assert.equal(fresh.commander,example);assert.equal(fresh.bracket,1);assert.equal(fresh.partner,"");
  assert.deepEqual(await read(p),legacy);
  console.log(engine,w,"browse, legacy storage, partner selection, bracket and distinct draft passed");
  await p.context().close();
}

// Everything above runs with reduced motion, where each choice lands at once.
// Here the card must answer the drag, spring back, fly off and never lose a tap.
async function motion(b,w,h){
  const {p}=await start(b,w,h,{motion:true});
  const press=id=>click(p,id);
  const state=()=>p.evaluate(()=>{
    const f=document.getElementById("discoverFace"),s=getComputedStyle(f);
    return {name:document.getElementById("discoverName").innerText,hint:document.getElementById("discoverHint").textContent,
      glow:f.dataset.glow||"",armed:document.querySelector("#discoverActions .armed")?.id||"",
      flying:f.classList.contains("flying"),x:s.transform==="none"?0:new DOMMatrix(s.transform).e,
      under:+getComputedStyle(document.getElementById("discoverUnder")).opacity};
  });
  const settled=n=>p.waitForFunction(n=>{
    const f=document.getElementById("discoverFace"),t=getComputedStyle(f).transform;
    return document.getElementById("discoverName").innerText===n&&!f.classList.contains("flying")&&!f.dataset.glow&&
      (t==="none"||Math.abs(new DOMMatrix(t).e)<.5);
  },n);
  await press("Open");await expectCard(p);
  const r=await p.locator("#discoverFace").boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
  const hold=async(dx,dy=0)=>{await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:6});};
  const drop=async()=>{await p.waitForTimeout(150);await p.mouse.up();}; // a pause, so distance alone decides
  const first=await name(p);
  await hold(-r.width*.4);
  let s=await state();
  assert.ok(s.x< -r.width*.35&&s.under>.55&&!s.flying,JSON.stringify(s));
  assert.deepEqual([s.name,s.glow,s.armed,s.hint],[first,"pass","discoverPass","Release to pass"]);
  if(process.env.SHOTS)await p.screenshot({path:engine+"-"+w+"-drag.png"});
  await p.mouse.move(x-15,y,{steps:4});await drop();await settled(first); // a change of mind springs back
  assert.equal((await state()).hint,"Swipe left to pass. Choose with the button.");
  await hold(r.width*.4);s=await state();
  assert.deepEqual([s.glow,s.armed,s.hint],["","","Swipe left to pass. Choose with the button."]); // nothing to go back to
  assert.ok(s.x>0&&s.x<r.width*.15,JSON.stringify(s));
  await drop();await settled(first);
  await hold(-20,r.height*.3);await drop();await settled(first); // mostly vertical is not a pass
  await hold(-r.width*.4);await drop();
  await p.waitForFunction(n=>document.getElementById("discoverName").innerText!==n,first);
  const second=await name(p);await settled(second);
  await hold(r.width*.4);s=await state();
  assert.deepEqual([s.glow,s.armed,s.hint],["back","discoverBack","Release to go back"]);
  await drop();await settled(first);
  // A tap on Choose while a card leaves must not pick the commander just passed.
  const mid=await p.evaluate(()=>{
    document.getElementById("discoverPass").click();
    const flying=document.getElementById("discoverFace").classList.contains("flying");
    document.getElementById("discoverChoose").click();
    return {flying,open:document.getElementById("discoverSheet").open,cmd:document.getElementById("cmdSearch").value};
  });
  assert.deepEqual(mid,{flying:true,open:true,cmd:""});
  await settled(second);
  await press("Back");await settled(first);
  // Quick taps and keys finish the card in flight and are all counted.
  await p.evaluate(()=>{const b=document.getElementById("discoverPass");b.click();b.click();});
  await p.waitForFunction(a=>!a.includes(document.getElementById("discoverName").innerText),[first,second]);
  const third=await name(p);await settled(third);
  await p.focus("#discoverFace");await p.keyboard.press("ArrowRight");await settled(second);
  // Closing mid-flight keeps the pass and reopens on a card at rest.
  await p.evaluate(()=>{document.getElementById("discoverPass").click();document.getElementById("discoverClose").click();});
  await p.waitForSelector("#discoverSheet",{state:"hidden"});
  await press("Open");await expectCard(p);await settled(third);
  await fit(p,"motion");
  console.log(engine,w,"drag cue, spring back, fly-off, rapid passes and close mid-flight passed");
  await p.context().close();
}

async function edgeCases(b){
  for(const options of [{block:true},{full:true},{newer:true},{imageError:true,fallback:true},{badImage:true},{offline:true},{broken:true},{wait:true},{cap:true},{exhaust:true}]){
    const {p}=await start(b,320,568,options),press=id=>click(p,id);
    const old=JSON.stringify({v:2,names:["Existing"]});
    if(options.newer)await p.evaluate(([k,x])=>localStorage.setItem(k,x),[key,old]);
    if(options.cap)await p.evaluate(k=>localStorage.setItem(k,JSON.stringify({v:1,names:Array.from({length:50},(_,i)=>"Test "+i)})),key);
    if(options.offline)await p.evaluate(([k,n])=>localStorage.setItem(k,JSON.stringify({v:1,names:[n]})),[key,example]);
    await press("Open");
    if(options.wait){
      await press("Close");await p.waitForTimeout(650);
      assert.equal(await p.isVisible("#discoverCard"),false);
      await press("Open");await expectCard(p);
    } else if(options.offline||options.broken){
      await p.waitForSelector("#discoverRetry");
      if(options.offline)assert.deepEqual((await read(p)).names,[example]);
      options.offline=options.broken=false;
      await press("Retry");await expectCard(p);
    } else if(options.imageError||options.badImage){
      await p.waitForSelector(".discover-text");
      await fit(p,"fallback");
    } else if(options.exhaust){
      await expectCard(p);await press("Pass");await p.waitForSelector("#discoverRetry");
      await press("Retry");await expectCard(p);
    } else {
      await expectCard(p);
      const first=await name(p);
      await press("Pass");assert.notEqual(await name(p),first);
      await press("Back");assert.equal(await name(p),first);
      await press("Close");await press("Open");await expectCard(p);
      assert.equal(await name(p),first);
      if(options.cap)assert.equal((await read(p)).names.length,50);
      if(options.newer)assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),old);
    }
    console.log(engine,"edge case",Object.keys(options).join(","));
    await p.context().close();
  }
}
(async()=>{
  const b=await (engine==="webkit"?webkit:chromium).launch({executablePath:engine==="webkit"?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const size of (engine==="webkit"?[[320,568],[390,844]]:[[1363,936],[320,568],[390,844]])) await run(b,...size);
    for(const size of (engine==="webkit"?[[320,568],[390,844]]:[[1363,936],[390,844]])) await motion(b,...size);
    await starters(b,engine==="webkit"?390:1363,engine==="webkit"?844:936);
    if(!process.env.QUICK)await edgeCases(b);
    assert.deepEqual(errors,[]);
  } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});