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
const origin = new URL(url).origin, errors = [];
await ctx.route(/^https?:/, route => {
  const request = route.request();
  if (new URL(request.url()).origin === origin && request.method() === "GET") return route.continue();
  errors.push("Unexpected request: " + request.url());
  return route.abort();
});
await ctx.route("https://cards.scryfall.io/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#394052"/></svg>'}));
await ctx.route("https://api.scryfall.com/**",r=>{const u=new URL(r.request().url());if(u.pathname==="/cards/named")return r.fulfill({json:all.find(c=>c.name===u.searchParams.get("exact"))||all[0]});const ids=r.request().postDataJSON()?.identifiers;const cards=ids?ids.map(x=>all.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):all;return r.fulfill({json:{data:cards,has_more:false}})});
await ctx.route("https://json.edhrec.com/**",r=>r.abort());await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));const act=async s=>{const l=p.locator(s).first();await l.scrollIntoViewIfNeeded();await l.tap()};
await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
const total=async n=>p.waitForFunction(n=>Number(document.querySelector('#deckTotal')?.textContent)===n,n);
const copy=async()=>{await act('#tabDeck');await act('#sideTabDeck');await p.evaluate(()=>window.copied=null);await act('#copyDeckBtn');await p.waitForFunction(()=>!!window.copied);return p.evaluate(()=>window.copied)};
const tabStyle=async k=>{const state=await p.locator('#sideTabs button').evaluateAll(xs=>xs.map(b=>({k:b.dataset.side,selected:b.getAttribute('aria-pressed'),border:getComputedStyle(b).borderColor,w:b.getBoundingClientRect().width,h:b.getBoundingClientRect().height})));assert.equal(state.filter(x=>x.selected==='true').length,1);const selected=state.find(x=>x.k===k);assert.equal(selected.selected,'true');assert(state.every(x=>x.w>=44&&x.h>=44));assert(state.filter(x=>x.k!==k).every(x=>x.border!==selected.border),JSON.stringify(state));};
try{await p.goto(url);await p.fill('#exportText',list);await act('#loadBtn');await p.waitForSelector('#app');if(await p.isVisible('#planSkipBtn'))await act('#planSkipBtn');await total(100);const original=await copy();await tabStyle('deck');await act('[data-side="analysis"]');await tabStyle('analysis');assert.equal(await p.isVisible('#copyDeckBtn'),false);assert.equal(await p.isVisible('#deckTotal'),true);assert.ok(await p.locator('#totalSec').evaluate(e=>e.getBoundingClientRect().height<115));await act('#tabAdd');await p.waitForSelector('#stage .card');await act('#actions [data-choice="add"]');await total(101);const plus=await copy();assert.notEqual(plus,original);await act('#sideTabPicks');await tabStyle('picks');await act('[data-side="analysis"]');await tabStyle('analysis');assert.match(await p.innerText('#analysisActivity'),/1 added/i);
const openReset=async()=>{
  await act('#deckBtn');
  await act('#resetChoices');
};
const noResetStrip=async()=>assert.equal(await p.locator('#notices .choice-undo, #undoChoices').count(),0);
await openReset();
await act('#resetConfirm');
await total(100);
await noResetStrip();
assert.equal(await copy(),original);
await p.reload();
await total(100);
await noResetStrip();
await openReset();
await act('#previousReset');
if(await p.isVisible('#resetConfirm'))await act('#resetConfirm');
await total(101);
assert.equal(await copy(),plus);
await openReset();
await act('#resetConfirm');
await total(100);
await noResetStrip();
await openReset();
assert.equal(await p.isVisible('#previousReset'),true,'new reset has a fresh recovery slot');
await act('#resetCancel');
assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);assert.deepEqual(errors,[]);console.log('PASS',apple?'webkit':'chromium',width,height,'single pane active, compact Analysis, source unavailable, restore after reload and fresh reset');}finally{await ctx.close()}
}
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
