"use strict";
// Actual Analysis path: two different protection measures must not be presented as the same count.
// Existing public Deadly Disguise stock fixture; no training or holdout data is used.
const {chromium,webkit}=require("playwright");
const answeringContext=require("./answer-commander.js"),assert=require("node:assert/strict");
const CS=require("../core.js");
const stock=require("./fixtures/manafold_precons_c80.json").decks.find(d=>d.name==="Deadly Disguise").cards;
const list=stock.map(r=>r.qty+" "+r.card.name).join("\n");
const yarus=require("./fixtures/tune-oracle.json").cards["Yarus, Roar of the Old Gods"];const cards=stock.map(r=>r.card).concat([yarus]).map(c=>({...c,legalities:c.legalities||{commander:"legal"},image_uris:{normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg"}})),commander=stock[0].card.name;
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";
CS.setCardTags(require("../data/card_tags.json"));CS.setCardAxes(require("../data/axes.json"));
const slims=stock.map(r=>({...CS.slimCard(r.card),copies:r.qty}));
const expected=CS.assessDeck(slims,{commanders:[commander],total:100});
assert.equal(expected.ok,true);const protection=expected.parts.find(p=>p.key==="protection");
assert.equal(protection.target,5);assert.ok(protection.have<5);const profile=CS.deckProfile(slims,[commander],null);const plan=CS.interactionCounts(slims,profile.route,c=>CS.nameKey(c.name)===CS.nameKey(commander));const roleCount=CS.liveRoles(profile).protection||0;
async function journey(browser,width,height){
 const mobile=width<900,ctx=await answeringContext(browser,{viewport:{width,height},colorScheme:"dark",hasTouch:mobile,isMobile:mobile,serviceWorkers:"block",reducedMotion:"reduce"});
 const errors=[];await ctx.route("**/*",r=>{const req=r.request(),u=new URL(req.url());
  if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
  if(u.hostname==="cards.scryfall.io")return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>'});
  if(u.hostname==="api.scryfall.com"){const ids=req.postDataJSON()?.identifiers;return r.fulfill({json:{data:ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name||x.name===c.name.split(" // ")[0])).filter(Boolean):[yarus],has_more:false}});}
  if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews:[{id:yarus.id,name:yarus.name,num_decks:20,potential_decks:100,synergy:.1}]}]}}}});if(u.hostname==="iconick42.github.io")return r.fulfill({json:{}});errors.push(u.hostname);return r.abort();
 });
 const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(20000);
 const tap=async s=>{const l=p.locator(s).first();await l.scrollIntoViewIfNeeded();await(mobile?l.tap():l.click())};
 try{
  await p.goto(url);await p.fill("#exportText",list);await tap("#loadBtn");await p.waitForSelector("#planSkipBtn,#app");if(await p.isVisible("#planSkipBtn"))await tap("#planSkipBtn");await p.waitForSelector("#app");await p.waitForLoadState("networkidle");
  await p.waitForFunction(()=>Number(document.querySelector("#deckTotal")?.textContent)===100);
  if(mobile)await tap("#tabDeck");await tap('[data-side="analysis"]');await p.waitForSelector("#stScore");
  assert.equal(Number(await p.getAttribute("#stScore","data-value")),expected.quality,"quality count unchanged");
  const exact=p.locator('#qualityGuide [data-checklist-part="protection"]');
  assert.equal(await p.locator("#qualityGuide").evaluate(e=>e.open),false);
  const gap=p.locator(".score-step").filter({hasText:"Checklist protection"});assert.equal(await gap.count(),1);
  assert.match(await gap.innerText(),new RegExp(protection.have+" of "+protection.target+" cards"));
  assert.match(await gap.innerText(),/Fixed checklist target; excludes your commander/);
  await tap('button[aria-label="Cards counted in checklist protection"]');
  assert.equal(await p.locator("#qualityGuide").evaluate(e=>e.open),true);
  assert.equal(await exact.isVisible(),true);
  assert.match(await exact.innerText(),/Checklist protection/);
  assert.equal(await p.evaluate(()=>document.activeElement?.dataset.checklistPart),"protection");
  if(protection.names.length){assert.equal(await exact.evaluate(e=>e.parentElement.open),true);assert.equal(await exact.evaluate(e=>e.getAttribute("tabindex")),null,"interactive summary stays in native keyboard tab order");const names=await exact.evaluate(e=>e.parentElement.querySelector("p").textContent);assert.deepEqual(names.split(/\s*\u00b7\s*/u),protection.names,"exact checklist membership"); }
  const role=p.locator('#roleRows [data-role="protection"]');assert.equal(await role.count(),1);
  assert.match(await role.innerText(),/Protection/);assert.equal(Number(await role.locator(".rv b").textContent()),roleCount,"Role guide count matches the separate shared count");
  const planStat=p.locator("#interactionLine .ix-stats > span").filter({hasText:"plan protection"});assert.equal(await planStat.count(),1);assert.equal(Number(await planStat.locator("b").textContent()),plan.protection);assert.equal((await planStat.textContent()).replace(/\s+/g," ").trim(),plan.protection+" plan protection");
  assert.equal(Number(await p.getAttribute("#stScore","data-value")),expected.quality);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(errors.length,0,errors.join("; "));
  if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+"/protection-"+width+".png"});
  console.log(width,"PASS exact checklist target, counted-card navigation, plan contrast, unchanged points");
 }catch(e){if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+"/fail-"+width+".png"}).catch(()=>{});console.error("Page errors:",errors,"body:",(await p.locator("body").innerText().catch(()=>"-")).slice(0,1200));throw e;}finally{await ctx.close()}
}
(async()=>{const browser=await(apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{for(const [w,h] of [[320,780],[390,844],[1363,900]])await journey(browser,w,h)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});