const {chromium,webkit,devices}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs");
const answeringContext=require("./answer-commander.js");
const decks=require("./fixtures/manafold_precons_c80.json").decks;
const stock=decks.find(d=>d.name==="Federation Fleet");
const all=decks.flatMap(d=>d.cards.map(c=>({...c.card,oracle_id:c.card.id,legalities:{commander:"legal"},prices:{usd:"1.25"},image_uris:{normal:"https://cards.scryfall.io/normal/front/"+c.card.id+".jpg"}})));
const list=stock.cards.map(c=>c.qty+" "+c.card.name).join("\n");
const url=process.argv[2]||"http://127.0.0.1:8657/",apple=process.argv[3]==="webkit";
(async()=>{const b=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{
for(const [width,height] of [[440,956],[390,844]]){
const ctx=await answeringContext(b,{viewport:{width,height},deviceScaleFactor:2,colorScheme:"dark",reducedMotion:"reduce",hasTouch:true,isMobile:true,serviceWorkers:"block"});
await ctx.route("https://cards.scryfall.io/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#394052"/></svg>'}));
await ctx.route("https://api.scryfall.com/**",r=>{const u=new URL(r.request().url());if(u.pathname==="/cards/named")return r.fulfill({json:all.find(c=>c.name===u.searchParams.get("exact"))||all[0]});const ids=r.request().postDataJSON()?.identifiers;const cards=ids?ids.map(x=>all.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):all;return r.fulfill({json:{data:cards,has_more:false}})});
await ctx.route("https://json.edhrec.com/**",r=>r.abort());await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));const act=async s=>{const l=p.locator(s).first();await l.scrollIntoViewIfNeeded();await l.tap()};
async function meter(label){await p.evaluate(()=>window.scrollTo(0,0));await p.waitForTimeout(300);const state=await p.evaluate(()=>{const nav=document.querySelector('#tabBar').getBoundingClientRect(),strip=document.querySelector('#stripMeters'),r=strip.getBoundingClientRect();return {scale:visualViewport.scale,overflow:document.documentElement.scrollWidth-innerWidth,bottom:r.bottom,nav:nav.top,roles:[...strip.querySelectorAll('button')].map(e=>{const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return {text:e.innerText,w:r.width,h:r.height,hit:e.contains(document.elementFromPoint(x,y))}})}});assert.equal(state.overflow,0,label);assert.equal(state.scale,1,label);assert.ok(state.bottom<state.nav,label+' '+JSON.stringify(state));assert.equal(state.roles.length,4,label);assert.ok(state.roles.every(x=>x.w>=44&&x.h>=44&&x.hit),label+' '+JSON.stringify(state));return state.roles.map(x=>x.text)}
async function fullAddGuide() {
  assert.equal(await p.locator("#stripMeters").isVisible(), false);
  await act("#pileBtn");
  await p.waitForSelector("#pileSheet[open] .discovery-meter-grid");
  const expected = await p.locator("#stripMeters li").evaluateAll(rows =>
    rows.map(row => [row.querySelector(".lbl").textContent, row.querySelector(".num").textContent]));
  const actual = await p.locator("#pileSheet .discovery-meter-grid > button").evaluateAll(rows =>
    rows.map(row => [row.querySelector("span").textContent, row.querySelector("b").textContent]));
  assert.deepEqual(actual.map(([, count]) => count), expected.map(([, count]) => count));
  assert.equal(actual.length, 4);
  await act("#discovery-role");
  const removal = '#discovery-choices [data-pile="role:removal"]';
  if (await p.locator(removal).getAttribute("aria-pressed") === "true") await act("#pileSheetClose");
  else await act(removal);
  await p.waitForSelector("#pileSheet", {state:"hidden"});
  assert.match(await p.locator("#lookingAt").innerText(), /^Removal/);
}
try{await p.goto(url);await p.fill('#exportText',list);await act('#loadBtn');await p.waitForSelector('#app');if(await p.isVisible('#planSkipBtn'))await act('#planSkipBtn');await p.waitForFunction(()=>Number(document.querySelector('#deckTotal')?.textContent)===100);await act('#tabAdd');await p.waitForSelector('#stage .card');await fullAddGuide();await act('#quickLists [data-feature=best]');
await act('#actions [data-choice="add"]');await p.waitForFunction(()=>document.querySelector('#stripCount')?.textContent.includes('101'));const over=await meter('Add at 101');await act('#tabCut');await p.waitForSelector('#stage .card');assert.deepEqual(await meter('Cut at 101'),over);await act('#actions [data-choice="skip"]');await p.waitForFunction(()=>document.querySelector('#stripCount')?.textContent.includes('100'));await meter('Cut completed');await act('#tabAdd');await p.waitForSelector('#stage .card');await fullAddGuide();await act('#tabTune');await p.waitForSelector('#tuneView:not([hidden])');
assert.equal(await p.isVisible('#deckStrip'),false,'Tune at 100');
assert.match(await p.locator('#lookingAt').textContent(), /^Removal/);
await act('#tabDeck');await act('[data-side="analysis"]');
assert.ok(await p.isVisible('#roleRows [data-role="ramp"]'),'Deck Analysis roles at 100');
await act('#sideTabDeck');await act('#cardsListBtn');await act('#allCardsList button.cut');
await p.waitForFunction(()=>Number(document.querySelector('#deckTotal')?.textContent)===99);
await act('#tabTune');await meter('Tune at 99');
await act('#stripMeters button:has-text("Ramp")');await p.waitForSelector('#roleMembers[open]');assert.ok(await p.isVisible('#tuneView:not([hidden])'));
await act('#roleMembersFind');await p.waitForFunction(()=>document.body.classList.contains('tab-add'));assert.match(await p.locator('#lookingAt').innerText(), /^Ramp/);
assert.deepEqual(errors,[]);console.log('PASS',apple?'webkit':'chromium',width,height,'full-deck Add guide and Tune strip, live meters in Cut and below-full Tune, Deck Analysis roles');}finally{await ctx.close()}
}
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
