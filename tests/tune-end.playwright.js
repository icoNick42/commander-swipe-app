// Usage: node tests/tune-end.playwright.js URL [chromium|webkit]
// When swaps run out, a player still tapping Skip must not undo a swap or leave Tune Deck.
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
  c.color_identity.every(x=>"RGW".includes(x))).map(c=>[c.name,c])).values()].slice(0,8);
const url=process.argv[2]||"http://127.0.0.1:8000/", apple=process.argv[3]==="webkit";
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:(apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined});
  try{
    const sizes=[[320,568],[390,667],[390,760],[390,844],[1363,936]];let slow=0;
    for(const [width,height] of sizes){
      const mobile=width<900,ctx=await browser.newContext({viewport:{width,height},hasTouch:mobile,isMobile:mobile,reducedMotion:"reduce",serviceWorkers:"block"});
      await ctx.route("https://cards.scryfall.io/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>'}));
      await ctx.route("https://iconick42.github.io/commander-swipe-data/**",r=>r.fulfill({json:{}}));
      await ctx.route("https://json.edhrec.com/**",r=>r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",
        cardviews:picks.map(c=>({id:c.id,name:c.name,num_decks:30,potential_decks:100,synergy:.1}))}]}}}}));
      await ctx.route("https://api.scryfall.com/**",r=>{
        const ids=r.request().postDataJSON()?.identifiers;
        return r.fulfill({json:{data:ids?ids.map(x=>cards.find(c=>c.id===x.id||c.name===x.name||c.name.split(" // ")[0]===x.name)).filter(Boolean):picks,has_more:false}});
      });
      const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(10000);p.on("pageerror",e=>errors.push(e.message));
      await p.addInitScript(()=>{window.taps=[];addEventListener("click",()=>window.taps.push(performance.now()),true);});
      const press=s=>mobile?p.tap(s):p.click(s);
      await p.goto(url);await p.fill("#exportText",list);await press("#loadBtn");
      await p.waitForSelector("#planSkipBtn,#stage .card");
      if(await p.isVisible("#planSkipBtn"))await press("#planSkipBtn");
      await press(mobile?"#tabTune":"#modeTune");await press(".tune-swap");
      const saved=()=>p.evaluate(()=>{const k=Object.keys(localStorage).find(x=>x.startsWith("cs:deck2:"));return JSON.parse(localStorage.getItem(k)).cuts;});
      const swap=await saved();assert.equal(Object.keys(swap).length,1);
      let spot=null,skips=0;
      while(await p.waitForSelector(".tune-pass,.round-empty")&&await p.locator(".tune-pass").count()){
        const r=await p.locator(".tune-pass").boundingBox();spot=[r.x+r.width/2,r.y+r.height/2];spot.box=r;
        await press(".tune-pass");assert.ok(++skips<60);
      }
      // The next tap lands at once, before the player can read the new screen.
      if(mobile)await p.touchscreen.tap(...spot);else await p.mouse.click(...spot);
      // On a busy computer that tap can come half a second late. Then it is a real choice, so this size is tried again.
      if(await p.evaluate(()=>window.taps.at(-1)-window.taps.at(-2))>450&&slow++<10){sizes.push([width,height]);await ctx.close();continue;}
      await p.waitForSelector(".round-empty");
      assert.deepEqual(await saved(),swap,"an extra tap must not undo the swap");
      assert.ok(await p.isVisible(".round-empty"),"an extra tap must not leave Tune Deck");
      const undo=await p.locator(".round-empty .undo-pair").boundingBox();
      assert.ok(undo.y+undo.height+40<spot.box.y,"Undo sits well above where Skip was: "+JSON.stringify([undo,spot.box]));
      assert.equal(await p.locator("button:visible").filter({hasText:/^\s*Filters/}).count(),1,"one Filters button");
      // The screen works normally a moment later.
      await press(".round-empty .undo-pair");await p.waitForSelector(".tune-swap,.round-empty");
      assert.equal(Object.keys(await saved()).length,0,"Undo still works");
      assert.deepEqual(errors,[]);
      console.log(apple?"webkit":"chromium",width+"x"+height,"skipped",skips);
      await ctx.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
