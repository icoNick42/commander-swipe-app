// node tests/combos.playwright.js URL [webkit|chromium]
// Public stock cards plus four Scryfall records. Only card feeds and clipboard
// are stubbed. Both combo files, including the pool, must come from the site.
"use strict";
const {chromium,webkit}=require("playwright");
const answeringContext=require("./answer-commander.js");
const assert=require("node:assert/strict");
const {decks}=require("./fixtures/manafold_precons_c80.json");
const url=process.argv[2],base=new URL(".",url).href,apple=process.argv[3]==="webkit";
const [commander,tribe,mantle,leyline]=[
  {name:"Tyvar the Bellicose",
   id:"01a543f0-72fe-4a30-a4a0-356971c1c68a",
   type_line:"Legendary Creature \u2014 Elf Warrior",
   mana_cost:"{2}{B}{G}",
   cmc:4.0,
   oracle_text:"Whenever one or more Elves you control attack, they gain deathtouch until end of turn.\nEach creature you control has \"Whenever a mana ability of this creature resolves, put a number of +1/+1 counters on it equal to the amount of mana this creature produced. This ability triggers only once each turn.\"",
   game_changer:false,
   color_identity:["B", "G"],
   keywords:[],
   power:"5",
   toughness:"4"},
  {name:"Llanowar Tribe",
   id:"407c1b95-dc0c-4154-a441-fe25537df45c",
   type_line:"Creature \u2014 Elf Druid",
   mana_cost:"{G}{G}{G}",
   cmc:3.0,
   oracle_text:"{T}: Add {G}{G}{G}.",
   game_changer:false,
   color_identity:["G"],
   keywords:[],
   power:"3",
   toughness:"3"},
  {name:"Umbral Mantle",
   id:"10e35711-aec9-4024-a2a6-9efff8c71df2",
   type_line:"Artifact \u2014 Equipment",
   mana_cost:"{3}",
   cmc:3.0,
   oracle_text:"Equipped creature has \"{3}, {Q}: This creature gets +2/+2 until end of turn.\" ({Q} is the untap symbol.)\nEquip {0}",
   game_changer:false,
   color_identity:[],
   keywords:["Equip"]},
  {name:"Leyline of Abundance",
   id:"c68e8342-78d2-4826-a287-64c371b97d19",
   type_line:"Enchantment",
   mana_cost:"{2}{G}{G}",
   cmc:4.0,
   oracle_text:"If this card is in your opening hand, you may begin the game with it on the battlefield.\nWhenever you tap a creature for mana, add an additional {G}.\n{6}{G}{G}: Put a +1/+1 counter on each creature you control.",
   game_changer:false,
   color_identity:["G"],
   keywords:[]}
];
const stock=[...new Map(decks.flatMap(d=>d.cards.map(c=>c.card))
  .filter(c=>c.color_identity.every(x=>"BG".includes(x))).map(c=>[c.name,c])).values()];
// Exclude the second three-mana creature so only one family is under test.
const spells=stock.filter(c=>!/Land|Spacecraft|Starship|Klingon|Warrior|Equipment/.test(c.type_line)
  && c.name!=="Elvish Aberration").map(c=>c.name);
const lands=["Command Tower","Fabled Passage","Evolving Wilds","Terramorphic Expanse",
  "Mosswort Bridge","Rogue's Passage","Path of Ancestry","Vivid Grove","Exotic Orchard"];
const cards=[commander,tribe,mantle,leyline,...stock].map(c=>({...c,layout:"normal",
  legalities:{commander:"legal"},image_uris:{normal:"https://cards.scryfall.io/normal/front/"+c.id+".jpg"}}));
const cardviews=[{name:tribe.name,id:tribe.id,num_decks:30,potential_decks:100,synergy:.1}];
async function journey(browser,width,height,extra){
  const names=[commander.name,mantle.name,...(extra?[leyline.name]:[]),...spells.slice(0,extra?60:61),...lands];
  assert.equal(new Set(names).size,72);
  const list=names.map(n=>"1 "+n).concat("18 Forest","10 Swamp").join("\n");
  const mobile=width<900,errors=[],files=new Set(),scenario=extra?"both":"pair";
  const ctx=await answeringContext(browser,{viewport:{width,height},hasTouch:mobile,isMobile:mobile,
    colorScheme:width===320?"light":"dark",reducedMotion:"reduce",serviceWorkers:"block"});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>window.copied=t}}));
  await ctx.route("**/*",r=>{
    const req=r.request(),u=new URL(req.url());
    if(req.url().startsWith(base)&&req.method()==="GET")return r.continue();
    if(u.hostname==="json.edhrec.com")return r.fulfill({json:{container:{json_dict:{cardlists:[{tag:"top",cardviews}]}}}});
    if(u.hostname==="iconick42.github.io"&&u.pathname.startsWith("/commander-swipe-data/"))return r.fulfill({json:{}});
    if(u.hostname==="api.scryfall.com"){
      const ids=req.postDataJSON()?.identifiers;
      const data=ids?ids.map(x=>cards.find(c=>x.id===c.id||x.name===c.name)).filter(Boolean):[tribe];
      return r.fulfill({json:{data,has_more:false}});
    }
    if(u.hostname==="cards.scryfall.io")return r.fulfill({contentType:"image/svg+xml",
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>'});
    errors.push(u.hostname);return r.abort();
  });
  const p=await ctx.newPage();
  p.setDefaultTimeout(url.startsWith("https:")?30000:10000);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("response",r=>{
    if(r.ok()&&r.url().startsWith(base+"combos/"))files.add(new URL(r.url()).pathname.split("/").pop());
  });
  const press=async el=>{
    const target=typeof el==="string"?p.locator(el):el;
    await (mobile?target.tap():target.click());
  };
  const total=n=>p.waitForFunction(n=>Number(document.querySelector("#deckTotal").textContent)===n,n);
  async function copy(expected){
    await press("#sideTabDeck");await p.evaluate(()=>window.copied=null);
    await press("#copyDeckBtn");await p.waitForFunction(()=>window.copied);
    assert.equal(await p.evaluate(()=>window.copied.trim().replace(/\r/g,"")),expected);
  }
  const pair="https://commanderspellbook.com/combo/305-2816/";
  const triple="https://commanderspellbook.com/combo/305-2816-3099/";
  const expected=extra?[pair,triple]:[pair];
  const unsupported=/estimated bracket|infinite untap of creatures you control|win line/i;
  async function checkFamily(panel){
    assert.doesNotMatch(await panel.textContent(),unsupported);
    const family=panel.locator("li.combo-family");
    assert.equal(await family.count(),1,"Show the two- and three-piece variants together");
    const deckMode=await panel.evaluate(e=>e.classList.contains("dk-combos"));
    const variants=family.locator("details");
    assert.equal(await variants.count(),expected.length);
    assert.match(await family.innerText(),/Umbral Mantle/);
    assert.equal(await family.locator(".recipe-card img").count(),extra?3:2);
    assert.match(await family.innerText(),/Bracket 4\+/);
    // A full-page picture briefly makes a desktop page narrow, which redraws the card and closes the list.
    if(process.env.VIEWS)await p.screenshot({path:process.env.VIEWS+"/"+width+"-"+scenario+"-"+(await panel.getAttribute("id") || "deck")+"-recipe.png",fullPage:mobile});
    assert.match(await family.innerText(),/\+2\/\+2/);
    assert.match(await family.innerText(),/no (?:net |extra )?mana|0 net mana|mana (?:left|gained):? 0/i);
    assert.equal(await family.locator("details[open]").count(),0);
    const seen=[];
    for(let i=0;i<expected.length;i++){
      const row=variants.nth(i),summary=row.locator("summary");
      await p.waitForTimeout(550); // a player's pace: opening one fold moves the next
      await press(summary);
      const link=(deckMode?family.locator(".combo-variant").nth(i):row).locator('a[href*="commanderspellbook.com/combo/"]');
      await link.waitFor();
      const href=await link.getAttribute("href"),text=await row.innerText();
      seen.push(href);
      assert.match(text,/equip|attach/i);
      assert.match(text,/summoning sickness|can tap|ready to tap|haste|able to tap/i);
      if(href===triple){
        assert.match(text,/Leyline of Abundance/);
        assert.match(text,/(?:\+1|1 extra|one extra|1 net|one net) green/i);
      }
      assert.ok(await row.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
      await press(summary);assert.equal(await link.isVisible(),deckMode);
    }
    assert.deepEqual(seen.sort(),[...expected].sort());
  }
  try{
    const res=await p.goto(url,{waitUntil:"domcontentloaded"});
    assert.ok(res.ok());
    await p.fill("#exportText",list);await press("#loadBtn");
    await p.waitForSelector("#planSkipBtn,#stage .card");
    if(await p.isVisible("#planSkipBtn"))await press("#planSkipBtn");
    await p.waitForSelector("#stage .card");await p.waitForLoadState("networkidle");await total(100);
    assert.ok(files.has("_pool.json")&&files.has("tyvar-the-bellicose.json"));
    assert.match(await p.innerText("#stage"),/Llanowar Tribe/);
    const badge=p.locator('button[aria-controls="comboList"]'),panel=p.locator("#comboList");
    await badge.waitFor();
    assert.equal(await badge.getAttribute("aria-expanded"),"false");
    assert.doesNotMatch(await badge.innerText(),/bracket/i);
    // Late card details redraw the card, which closes this list. Wait until the same button has stayed for a while.
    await p.waitForFunction(()=>{
      const b=document.querySelector('button[aria-controls="comboList"]');
      if(!b||b!==window.lastBadge){window.lastBadge=b;window.badgeAt=performance.now();return false;}
      return performance.now()-window.badgeAt>1000;
    });
    assert.ok(await badge.evaluate(b=>{
      b.scrollIntoView({block:"center",behavior:"instant"});
      const r=b.getBoundingClientRect();
      return r.height>=44&&r.width>=44&&[-20,0,20].every(y=>b.contains(
        document.elementFromPoint(r.left+r.width/2,r.top+r.height/2+y)));
    }),"44px usable combo control");
    await press(badge);await panel.waitFor();
    assert.equal(await badge.getAttribute("aria-expanded"),"true");
    await checkFamily(panel);
    const roles=await panel.locator(".recipe-card").evaluateAll(els=>els.map(e=>[e.querySelector("span").textContent,e.querySelector("small")?.textContent]));
    assert.equal(roles.length,extra?3:2);
    for (const [n,status] of roles) assert.equal(status,n===tribe.name?"Idea":"In deck");
    await press(badge);assert.equal(await panel.isVisible(),false);
    assert.equal(await badge.getAttribute("aria-expanded"),"false");
    await press("#actions [data-choice=add]");await total(101);
    if(mobile)await press("#tabDeck");
    await press("[data-side=analysis]");
    const analysis=p.locator(".dk-combos");
    await analysis.waitFor();
    // Combos are an intentional browse in Analysis: closed by default, purpose and counts visible.
    const browse=analysis.locator("#comboBrowse");
    assert.equal(await browse.evaluate(e=>e.open),false,"combo recipes start folded");
    assert.equal(await analysis.locator("li.combo-family").isVisible(),false);
    assert.match(await analysis.locator("#comboLine").innerText(),/in your deck/);
    await press(browse.locator("summary"));
    assert.match(await analysis.innerText(),/Llanowar Tribe/);
    await checkFamily(analysis);
    await copy(list+"\n1 Llanowar Tribe");
    await press(mobile?"#tabAdd":"#modeAdd");await press("#undoBtn");await total(100);
    if(mobile)await press("#tabDeck");
    await press("[data-side=analysis]");
    await analysis.waitFor();
    assert.equal(await analysis.locator('a[href*="/combo/305-2816"]').count(),0,"Undo must clear both variants");
    await copy(list);
    assert.deepEqual(errors,[]);
    console.log(width,scenario,"combo setup, add, analysis, export and undo passed");
  }catch(e){
    console.error(width,scenario,errors,(await p.innerText("body")).slice(-700));throw e;
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
  try{
    for(const [w,h] of process.env.GAMEPLAN_ONLY?[[440,956]]:apple?[[320,568],[390,844]]:[[1363,936]])
      for(const extra of [false,true])await journey(browser,w,h,extra);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
