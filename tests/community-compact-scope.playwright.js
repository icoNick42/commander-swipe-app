"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const source=path.resolve(__dirname,".."),fixture=path.join(__dirname,"fixtures","community-compact-scope.json"),url=process.argv[2],engine=process.argv[3]||"chromium";
const CS=require(path.join(source,"core.js")),PW=require("playwright");
const d=require(fixture),fresh=d.cards,byName=n=>fresh.find(c=>c.name===n),inc=byName(d.incoming),text=d.export,cards=fresh,art='<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#574c62"/></svg>';
assert.equal(Object.values(d.expected).flat().length,111);assert.equal(new Set(Object.values(d.expected).flat().map(x=>x.label)).size,35);assert.equal(Object.values(d.expected).filter(x=>x.length===2).length,40);
const viewRecord={id:inc.id,name:inc.name,num_decks:30,potential_decks:100,synergy:.1};
const results=[];
async function run(browser,name){const width=320, enabled=true; let release, held=false;
 const mobile=width<900,ctx=await browser.newContext({viewport:{width,height:mobile?844:936},isMobile:mobile,hasTouch:mobile,reducedMotion:"reduce",serviceWorkers:"block"});
 await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.copied=text;}}}));
 const errors=[];let labelFetches=0;
 await ctx.route("**/*",r=>{
  const req=r.request(),u=new URL(req.url());
  if(u.origin===new URL(url).origin&&req.method()==="GET"){
   if(u.pathname.endsWith("/data/community-resource-display.json")){labelFetches++;held=true;return new Promise(resolve=>{release=async()=>{try{await r.continue();}finally{resolve();}}});}
   return r.continue();
  }
  if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:[viewRecord]}]}}}});
  if(u.hostname==="iconick42.github.io")return r.fulfill({json:{}});
  if(u.hostname==="cards.scryfall.io")return r.fulfill({contentType:"image/svg+xml",body:art});
  if(u.hostname==="api.scryfall.com"){
   if(u.pathname==="/cards/named"){const c=cards.find(x=>CS.nameKey(x.name)===CS.nameKey(u.searchParams.get("exact")));return c?r.fulfill({json:c}):r.fulfill({status:404,json:{}});}
   const ids=req.postDataJSON()?.identifiers;
   const data=ids?ids.map(x=>cards.find(c=>c.id===x.id||CS.nameKey(c.name)===CS.nameKey(x.name)||x.set&&c.set===x.set&&c.collector_number===x.collector_number)).filter(Boolean):[inc];
   return r.fulfill({json:{data,has_more:false}});
  }
  errors.push("Unexpected request "+u.hostname);return r.abort();
 });

 const p=await ctx.newPage();p.setDefaultTimeout(20000);p.on("pageerror",e=>errors.push(e.message));
 const center=l=>l.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
 const target=async(l,phase)=>{const r=await l.evaluate(el=>{const r=el.getBoundingClientRect(),v=visualViewport;const points=[[r.left+5,r.top+5],[r.right-5,r.bottom-5],[r.left+r.width/2,r.top+r.height/2]];return {top:r.top,bottom:r.bottom,height:r.height,width:r.width,inside:r.top>=v.offsetTop&&r.bottom<=v.offsetTop+v.height&&r.left>=v.offsetLeft&&r.right<=v.offsetLeft+v.width,hits:points.map(([x,y])=>{const n=document.elementFromPoint(x,y);return {hit:el.contains(n),target:n?.closest("button")?.id||n?.tagName};})};});console.log(JSON.stringify({name,engine,phase,...r}));assert(r.inside&&r.hits.every(x=>x.hit)&&r.height>=44&&r.width>=44,JSON.stringify({name,phase,...r}));return r;};
 const tap=async(l)=>{await center(l);const b=await l.boundingBox();await p.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);};
 const button=(scope,n)=>scope.getByRole("button",{name:n,exact:true});
 const total=()=>p.waitForFunction(()=>document.querySelector("#deckTotal")?.textContent.trim()==="100");
 const state=()=>p.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith("cs:")&&!/^cs:ui(?::|$)/.test(k))));
 const shot=async tag=>{if(process.env.SCREENSHOT_DIR){fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,engine+"-"+name.replaceAll(" ","-")+"-"+tag+".png")});}};

 try{
  await p.goto(url);await p.waitForFunction(()=>window.CS?.hasCardAxes());await p.fill("#exportText",text);await tap(p.locator("#loadBtn"));await total();
  if(await p.locator("#planSkipBtn").isVisible())await tap(p.locator("#planSkipBtn"));
  await tap(p.locator("#tabTune"));
  const tune=p.locator("#tuneView");
  await tap(button(tune,"Compare a Specific Card"));await p.locator("#whatOutFind").fill(inc.name);await tap(p.locator("#whatOutFindMatches .what-row").filter({hasText:inc.name}));
  const search=p.locator("#whatOutCutSearch");await search.fill(name);
  const choice=p.locator("#whatOutChoices .what-gallery-card:enabled").filter({hasText:name}).first();await choice.waitFor();const beforeDeck=await state();
  await p.setViewportSize({width:320,height:335});await search.focus();await center(search);await target(search,"search-before");await center(choice);const before=await target(choice,"before");assert(await p.getByText("Compare cards, then inspect either card for details.",{exact:true}).isVisible());assert(held&&release,"expected delayed sidecar request");
  assert.equal(await choice.locator("[data-community-term]").count(),0);
  await shot("before");await release();release=null;
  await choice.locator("[data-community-term]").first().waitFor({state:"attached"});assert.equal(await choice.locator("[data-community-term]").first().isVisible(),false);assert(await p.locator(".what-picker-compact-note").isVisible());await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await shot("after");const after=await target(choice,"after-no-recenter");assert(Math.abs(after.top-before.top)<1&&Math.abs(after.height-before.height)<1,"late scope may not change selection geometry");
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=visualViewport.width+1),true);
  const names=await choice.locator("[data-community-term]").allInnerTexts();assert(names.length>0);
  const expected=d.expected[name];const required={"Suffocation":"Slowtrip","Earthbender Ascension":"Landfall","Ranger-Captain of Eos":"Tutor"}[name];assert(required);assert.equal(await choice.locator('[data-community-term="'+required+'"]').count(),1,"known gallery label missing "+name);for(const n of expected){const displayed=choice.locator('[data-community-term="'+n.label+'"]');if(await displayed.count())assert((await displayed.innerText()).includes(n.qualifier),name+" lost mandatory scope");}
  const b=await choice.boundingBox();await p.touchscreen.tap(b.x+b.width/2,b.y+b.height/2);await button(tune,"Make Swap").waitFor();await total();
  assert.deepEqual(await p.locator(".comparison-names h3").allInnerTexts(),[inc.name,name]);await p.setViewportSize({width:320,height:844});
  const inspect=button(tune,"Inspect "+name);await inspect.waitFor();
  const labels=p.locator("#whatFunctionsOut [data-community-term]");
  await labels.first().waitFor({state:"visible"});await p.locator('#whatFunctionsOut [data-community-term="'+required+'"]').waitFor({state:"visible"});for(const n of expected){const c=p.locator('#whatFunctionsOut [data-community-term="'+n.label+'"]');if(await c.count())assert((await c.innerText()).includes(n.qualifier),"comparison lost scope "+name);}
  await shot("comparison");await tap(inspect);const evidence=p.getByLabel("Printed community functions",{exact:true});await evidence.waitFor();for(const n of expected){assert((await evidence.innerText()).includes(n.qualifier),name+" missing qualifier detail");for(const line of n.lines)assert((await evidence.innerText()).includes(line),name+" missing source detail");}await shot("inspection");
  await tap(p.locator("#cardViewClose"));await total();assert.deepEqual(await state(),beforeDeck,"selection and inspection must not change deck storage");assert.deepEqual(errors,[]);return true;
 }catch(e){await shot("failure");console.error(e.message);return false;}finally{if(release)await release();await ctx.close();}
}
(async()=>{const b=await PW[engine].launch(process.env.CC_BROWSER_BIN?{executablePath:process.env.CC_BROWSER_BIN}:{});let results=[];try{for(const name of ["Suffocation","Earthbender Ascension","Ranger-Captain of Eos"])results.push({name,pass:await run(b,name)});}finally{await b.close();}console.log(JSON.stringify(results));if(results.some(x=>!x.pass))process.exitCode=1;})().catch(e=>{console.error(e);process.exitCode=1});
