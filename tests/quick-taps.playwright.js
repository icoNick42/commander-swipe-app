// Usage: node tests/quick-taps.playwright.js URL [chromium|webkit]
// The next card takes the last one's place, so a double tap must never decide a card the player hasn't seen.
"use strict";
const {chromium,webkit}=require("playwright");
const assert=require("node:assert/strict");
const decks=require("./fixtures/manafold_precons_c80.json").decks;
const deck=decks.find(d=>d.name==="Deadly Disguise");
const lead=/^Kaust/;
const list=["Commander",...deck.cards.filter(c=>lead.test(c.card.name)).map(c=>c.qty+" "+c.card.name),"Deck",
  ...deck.cards.filter(c=>!lead.test(c.card.name)).map(c=>c.qty+" "+c.card.name)].join("\n");
const cards=decks.flatMap(d=>d.cards.map(c=>({...c.card,oracle_id:c.card.id,legalities:{commander:"legal"}})));
const picks=[...new Map(cards.filter(c=>!list.includes(c.name)&&!c.type_line.includes("Land")&&
  c.color_identity.every(x=>"RGW".includes(x))).map(c=>[c.name,c])).values()].slice(0,30);
const url=process.argv[2]||"http://127.0.0.1:8000/", apple=process.argv[3]==="webkit";
async function run(browser,[width,height,motion,gap],journey){
  const mobile=width<900,ctx=await browser.newContext({viewport:{width,height},hasTouch:mobile,isMobile:mobile,reducedMotion:motion,serviceWorkers:"block"});
  await ctx.route("https://cards.scryfall.io/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>'}));
  await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
  await ctx.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",
    cardviews:picks.map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:.1}))}]}}}}));
  await ctx.route("https://api.scryfall.com/**",r=>{
    const ids=r.request().postDataJSON()?.identifiers;
    return r.fulfill({json:{data:ids?ids.map(x=>cards.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):picks,has_more:false}});
  });
  const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(10000);p.on("pageerror",e=>errors.push(e.message));
  const press=s=>mobile?p.tap(s):p.click(s);
  const at=([x,y])=>mobile?p.touchscreen.tap(x,y):p.mouse.click(x,y);
  const mode=name=>press((mobile?"#tab":"#mode")+name);
  const saved=()=>p.evaluate(()=>{const d=JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("cs:deck2:"))));
    const kept=Object.keys(localStorage).filter(k=>k.startsWith("cs:keep:")).map(k=>Object.keys(JSON.parse(localStorage.getItem(k)).kept).length);
    return {adds:Object.values(d.decisions).filter(x=>x==="add").length,skips:Object.values(d.decisions).filter(x=>x==="skip").length,
      cuts:Object.values(d.cuts).reduce((a,b)=>a+b,0),kept:kept[0]||0};});
  // Two real taps on one spot, then a third after the next card has been up for a while.
  async function twice(selector,field,step,wait=gap){
    await p.waitForSelector(selector+":not([aria-disabled])");
    const b=await p.locator(selector).first().boundingBox(),spot=[b.x+b.width/2,b.y+b.height/2],before=(await saved())[field];
    await at(spot);if(wait)await p.waitForTimeout(wait);await at(spot);
    await p.waitForTimeout(100);
    assert.equal((await saved())[field],before+step,selector+" double tap");
    return {spot,before};
  }
  // After a card flies off, the button is ready 0.3 seconds after the next card shows, and never within half a second.
  async function brisk(choice){
    const waits=[];
    for(let i=0;i<3;i++){
      const sel="#actions [data-choice="+choice+"]";
      await p.waitForSelector(sel+":not([aria-disabled])");
      waits.push(await p.evaluate(sel=>new Promise((ok,no)=>{
        const old=document.querySelector("#stage .card"),t=performance.now();let shown=0;
        const watch=new MutationObserver(()=>{
          const card=document.querySelector("#stage .card"),now=performance.now()-t;
          if(!shown&&card&&card!==old)shown=now;
          if(shown&&!document.querySelector(sel).hasAttribute("aria-disabled")){watch.disconnect();ok({ready:now,seen:now-shown});}
        });
        watch.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["aria-disabled"]});
        document.querySelector(sel).click();setTimeout(()=>no(Error("never ready")),5000);
      }),sel));
    }
    for(const w of waits)assert.ok(w.ready>=490&&w.seen>=250,choice+" waits "+JSON.stringify(waits));
    if(motion!=="reduce")assert.ok(Math.min(...waits.map(w=>w.seen))<420,choice+" is ready soon after the card shows "+JSON.stringify(waits));
  }
  try{
    await p.goto(url);await p.fill("#exportText",list);await press("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await press("#planSkipBtn");
    if(journey)return await journey({p,press,at,mode,saved,twice,gap,mobile,errors,label:width+"x"+height+" "+gap+" ms"});
    await mode("Tune");
    const swap=await twice(".tune-swap","adds",1);assert.equal((await saved()).cuts,1);
    await press(".tune-swap");assert.equal((await saved()).adds,2,"Swap works again once the pair has been seen");
    // A repeated Undo waits half a second, however slow the double tap. Then it works again.
    await p.waitForTimeout(550);await twice("#tuneView .undo-pair:visible","adds",-1,350);
    await press(".tune-swap");assert.equal((await saved()).adds,2);
    await twice(".tune-keep","kept",1);
    const reviewed=()=>p.evaluate(()=>document.querySelector(".tune-pair").getAttribute("aria-label"));
    // Skip waits like the rest, however slow the double tap, and then takes the next one.
    const first=await reviewed();await press(".tune-pass");const second=await reviewed();
    await p.waitForTimeout(550);await press(".tune-pass");const third=await reviewed();
    assert.equal(new Set([first,second,third]).size,3,"Skip works again after half a second");
    await p.waitForTimeout(550);const skip=await p.locator(".tune-pass").boundingBox(),spot=[skip.x+skip.width/2,skip.y+skip.height/2];
    await at(spot);const fourth=await reviewed();await p.waitForTimeout(350);await at(spot);assert.equal(await reviewed(),fourth,"a double tap on Skip is one skip");
    await mode("Add");
    await twice("#actions [data-choice=add]","adds",1);
    await press("#actions [data-choice=add]");await p.waitForTimeout(400);assert.equal((await saved()).adds,4);
    await p.waitForTimeout(700);await twice("#actions [data-choice=skip]","skips",1,350);
    await p.waitForTimeout(700);await press("#actions [data-choice=skip]");await p.waitForTimeout(700);
    // Playwright presses a button as soon as it looks ready. Even while a card flies off, such a press must count.
    const adds=(await saved()).adds;
    await press("#actions [data-choice=add]");await press("#actions [data-choice=add]");
    assert.equal((await saved()).adds,adds+2,"a button that looks ready is never ignored");await p.waitForTimeout(700);
    await twice("#undoBtn","adds",-1,350);await p.waitForTimeout(550);
    await twice("#undoBtn","adds",-1,350);await p.waitForTimeout(550);
    await brisk("add");await p.waitForTimeout(700);
    await mode("Cut");
    await p.waitForSelector("#cutListView .cut,#actions [data-choice=skip]");
    if(await p.locator("#cutListView .cut").first().isVisible()){
      await twice("#cutListView .cut","cuts",1);
    }else await twice("#actions [data-choice=skip]","cuts",1);
    await p.waitForTimeout(700);if(await p.isVisible("#cutShowSwipe"))await press("#cutShowSwipe");
    await p.waitForTimeout(700);await brisk("skip");await p.waitForTimeout(700);
    await twice("#undoBtn","cuts",-1,350);
    if(mobile){
      // The imported reset no longer has a partial-reset checkbox. Align a
      // repeated tap with the destructive confirmation instead: it must not
      // silently reset the list; a deliberate later confirmation must work.
      const middle=async s=>{const b=await p.locator(s).boundingBox();return [b.x+b.width/2,b.y+b.height/2];};
      const decksSheet=async()=>{await p.waitForTimeout(550);if(!await p.isVisible("#deckSheet"))await press("#deckBtn");await p.waitForTimeout(550);};
      const beforeReset=await saved();
      await decksSheet();await press("#resetChoices");
      assert.equal(await p.isVisible("#resetOption"),false);
      const box=(await middle("#resetConfirm"))[1];await p.keyboard.press("Escape");
      await decksSheet();const low=(await middle("#resetChoices"))[1];
      await p.locator("#deckSheet").evaluate((e,up)=>{e.style.transform="translateY("+up+"px)";},box-low);
      const spot=await middle("#resetChoices");assert.ok(Math.abs(spot[1]-box)<3,"button and confirm share a place");
      await at(spot);await p.waitForSelector("#resetDialog[open] #resetConfirm");
      if(gap)await p.waitForTimeout(gap);await at(spot);await p.waitForTimeout(100);
      assert.ok(await p.isVisible("#resetDialog"),"a double tap leaves reset awaiting confirmation");
      assert.deepEqual(await saved(),beforeReset,"a double tap on Reset Choices cannot erase decisions");
      await p.waitForTimeout(550);await press("#resetConfirm");
      await p.waitForSelector("#resetDialog",{state:"hidden"});
      assert.deepEqual(await saved(),{adds:0,skips:0,cuts:0,kept:beforeReset.kept},"deliberate imported reset restores the deck");
      await p.locator("#deckSheet").evaluate(e=>{e.style.transform="";});
      // Your Decks opens at the top, wherever it was scrolled to before.
      const sheetTop=()=>p.locator("#deckSheet").evaluate(e=>e.scrollTop);
      await p.waitForTimeout(550);if(!await p.isVisible("#deckSheet"))await press("#deckBtn");
      await p.locator("#deckSheet").evaluate(e=>{e.scrollTop=400;});await p.keyboard.press("Escape");
      await p.waitForTimeout(550);await press("#deckBtn");assert.equal(await sheetTop(),0,"Your Decks opens at the top");
    }
    assert.deepEqual(errors,[]);
    console.log(apple?"webkit":"chromium",width+"x"+height,motion,gap+" ms",JSON.stringify(await saved()));
  }finally{await ctx.close();}
}
if(require.main!==module)module.exports=run;
else (async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{for(const c of [[390,760,"reduce",200],[390,760,"no-preference",300],[320,568,"no-preference",0],[1363,936,"no-preference",150]])await run(browser,c);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
