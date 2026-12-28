// Usage: node tests/list-taps.playwright.js URL [chromium|webkit]
// In every list the next row slides into the place of the one just used. A double tap must change one card, not two.
"use strict";
const {chromium,webkit}=require("playwright");
const assert=require("node:assert/strict");
const run=require("./quick-taps.playwright.js");
const apple=process.argv[3]==="webkit";
async function journey({p,press,at,mode,saved,gap,mobile,errors,label}){
  const maybe=()=>p.evaluate(()=>Object.values(JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("cs:deck2:")))).decisions).filter(x=>x==="maybe").length);
  const state=async()=>({...await saved(),maybe:await maybe()});
  const side=async tab=>{if(mobile)await mode("Deck");await press(tab);};
  const list=name=>press('#listSeg [data-list="'+name+'"]');
  let tested=0;
  async function row(selector,change){
    const button=p.locator(selector+":visible").first();
    await button.waitFor();await button.evaluate(b=>b.scrollIntoView({block:"center"}));await p.waitForTimeout(550);
    const b=await button.boundingBox(),spot=[b.x+b.width/2,b.y+b.height/2],before=await state(),name=await button.getAttribute("aria-label");
    await at(spot);if(gap)await p.waitForTimeout(gap);
    const under=await p.evaluate(([x,y])=>{const c=document.elementFromPoint(x,y)?.closest("button");return c&&{name:c.getAttribute("aria-label"),wait:c.dataset.wait,opacity:+getComputedStyle(c).opacity};},spot);
    await at(spot);await p.waitForTimeout(60);
    const want={...before};for(const k in change)want[k]+=change[k];
    assert.deepEqual(await state(),want,selector+" "+name);
    if(gap>=100&&under&&under.name!==name){assert.equal(under.wait,"long",selector+" next row waits");assert.ok(under.opacity<.9,"a waiting button is dimmed");}
    await p.waitForTimeout(500);
    assert.equal(await p.locator("[data-wait]:visible").count(),0,"nothing stays locked");
    tested++;
  }
  // Fill each list: four Maybe, four Skipped, four Added. The first press of each pair is followed by a quick repeat.
  await mode("Add");
  for(const [choice,key] of [["maybe","maybe"],["skip","skips"],["add","adds"]])for(let i=1;i<=4;i++){
    const sel="#actions [data-choice="+choice+"]";
    await p.waitForSelector(sel+":not([aria-disabled])");await p.waitForTimeout(700);
    const b=await p.locator(sel).boundingBox(),spot=[b.x+b.width/2,b.y+b.height/2];
    await at(spot);await p.waitForTimeout(Math.min(gap,150));await at(spot);await p.waitForTimeout(60);
    assert.equal((await state())[key],i,choice+" double tap");
  }
  const undo=await p.locator("#undoBtn").boundingBox();await p.waitForTimeout(700);
  await at([undo.x+undo.width/2,undo.y+undo.height/2]);await p.waitForTimeout(gap===200?350:gap);await at([undo.x+undo.width/2,undo.y+undo.height/2]);
  await p.waitForTimeout(700);assert.equal((await state()).adds,3,"a double tap on Undo is one undo");
  await side("#sideTabPicks");
  await list("add");await row("#addedList .rowbtn",{adds:-1});
  await list("skip");await row("#skipSec .toadd",{skips:-1,adds:1});await row("#skipSec .rowbtn",{skips:-1});
  await list("maybe");await row("#maybeSec .toadd",{maybe:-1,adds:1});await row("#maybeSec .rowbtn",{maybe:-1});
  await side("#sideTabDeck");await press("#cardsListBtn");
  for(let i=0;i<4;i++)await row("#deckEditor button.cut",{cuts:1});
  await row("#allCutsList .restore",{cuts:-1});
  await side("#sideTabPicks");await list("cuts");await row("#cutsSec .rowbtn",{cuts:-1});
  assert.deepEqual(errors,[]);
  console.log(apple?"webkit":"chromium",label,tested+" rows, one change each");
}
/** The wait can end while buttons are being marked. None of them may stay locked. */
async function released({p,press,at,mode,mobile,errors,label}){
  if(mobile)await mode("Deck");
  await press("#sideTabDeck");await press("#cardsListBtn");await p.waitForTimeout(700);
  await p.evaluate(()=>{ // the clock jumps past the wait right after a button is marked
    let ahead=0;const now=performance.now.bind(performance),set=Element.prototype.setAttribute;
    performance.now=()=>now()+ahead;window.marked=0;
    Element.prototype.setAttribute=function(name,value){set.call(this,name,value);if(name==="aria-disabled"&&value==="true"){window.marked++;ahead+=600;}};
  });
  const b=await p.locator("#deckEditor button.cut:visible").first().boundingBox();
  await at([b.x+b.width/2,b.y+b.height/2]);await p.waitForTimeout(400);
  assert.ok(await p.evaluate(()=>window.marked)>0,"the next row was marked");
  assert.equal(await p.locator("[data-wait],button[aria-disabled=true]:visible").count(),0,"every button is released");
  assert.deepEqual(errors,[]);
  console.log(apple?"webkit":"chromium",label,"every button released");
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{await Promise.all([[390,760,"reduce",200],[320,568,"no-preference",0],[1363,936,"no-preference",120]].map(c=>run(browser,c,journey)));
    await run(browser,[390,760,"reduce",0],released);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
