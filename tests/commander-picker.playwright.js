// node tests/commander-picker.playwright.js URL [webkit]
// The commander picker leads with legends the deck's colors allow and labels the rest.
const fs=require('fs'),src=fs.readFileSync(__dirname+'/navigation.playwright.js','utf8');
const head=src.slice(0,src.indexOf('async function check('));
const setup=src.slice(src.indexOf('  const mobile=width<900;'),src.indexOf('  const p=await ctx.newPage(),errors=[];')).replace('answeringContext(browser,','browser.newContext(');
eval(head+`
let n=0;
const legend=(name,colors,text)=>{const id=String(++n).repeat(8)+'-1111-4111-8111-111111111111';
  const c={...all[0],id,oracle_id:id,name,type_line:'Legendary Creature — Human',color_identity:colors.split(''),oracle_text:text||'',mana_cost:'{3}',cmc:3,legalities:{commander:'legal'}};all.push(c);return c;};
legend('Aardvark Green','G');legend('Middle Three','WUB');legend('Other Three','WUB');
legend('West Partner','WB','Partner');legend('East Partner','UR','Partner');legend('Small Partner','W','Partner');
async function run(browser,list,want){const colorScheme='dark',width=390,height=844;\n`+setup+`
const p=await ctx.newPage(),errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(12000);
try{await p.goto(url,{waitUntil:'domcontentloaded'});await p.fill('#exportText',list);await p.tap('#loadBtn');
if(want.ask){
  await p.waitForSelector('#leaderDialog[open]');
  const asked=await p.evaluate(()=>[...document.querySelectorAll('#leaderChoices button,#leaderChoices h3')].map(x=>x.textContent));
  assert.deepEqual(asked,want.ask);
  assert.ok((await p.innerText('#leaderNote')).startsWith(want.note||'Your list doesn’t say.'),await p.innerText('#leaderNote'));
  const decks=()=>p.evaluate(()=>Object.keys(localStorage).filter(k=>/^cs:(deck2|recent|build):/.test(k)).length);
  // Cancel keeps the pasted list and saves nothing.
  await p.tap('#leaderCancel');await p.waitForSelector('#loadBtn:enabled');
  assert.equal(await p.inputValue('#exportText'),list);assert.equal(await p.isVisible('#app'),false);assert.equal(await decks(),0);
  await p.tap('#loadBtn');await p.waitForSelector('#leaderDialog[open]');
  await p.locator('#leaderChoices button',{hasText:want.main.pick}).tap();
}
await p.waitForSelector('#app');assert.equal(await p.isVisible('#leaderDialog'),false);
await p.waitForFunction(()=>document.querySelector('#deckTotal').textContent.trim()==='100');
const got=await p.evaluate(()=>{const read=id=>{const s=document.getElementById(id);return {pick:s.selectedOptions[0]?.textContent||'',names:s.hidden?[]:[...s.children].filter(o=>o.tagName==='OPTION').map(o=>o.textContent),
    others:[...s.querySelectorAll('optgroup')].map(g=>[g.label,...[...g.children].map(o=>o.textContent)]).flat()};};
  return {main:read('commanderSelect'),partner:read('partnerSelect')};});
console.log(JSON.stringify(got));
assert.deepEqual(got.main,{others:[],...want.main});assert.equal(got.partner.names.length?got.partner.pick:'',want.partner||'');
// A copied list opens on the same commander.
if(await p.isVisible('#planSkipBtn'))await p.tap('#planSkipBtn');
await p.tap('#tabDeck');await p.tap('#sideTabDeck');await p.tap('#copyDeckBtn');await p.waitForFunction(()=>!!window.copied);
const copy=(await p.evaluate(()=>window.copied)).split('\\n').filter(x=>!/^(Commander|Deck)$/.test(x));
assert.equal(copy[0],'1 '+want.main.pick);if(want.partner&&want.partner!=='no second commander')assert.equal(copy[1],'1 '+want.partner);
if(want.update){
  // Update List keeps the current commander without asking, even when another legend is listed first.
  await p.tap('#deckBtn');await p.locator('button:visible',{hasText:'Update List'}).first().tap();
  await p.fill('#exportText',want.update);await p.tap('#loadBtn');await p.waitForSelector('#app:not([hidden])');
  await p.waitForFunction(()=>/\\b100\\b/.test(document.querySelector('#deckTotal').textContent));
  assert.equal(await p.isVisible('#leaderDialog'),false);
  assert.equal(await p.evaluate(()=>document.getElementById('commanderSelect').selectedOptions[0].textContent),want.main.pick);
}
assert.equal(errs.length,0);}finally{await ctx.close();}}
const cases=[
  // The first legend can't lead a blue deck, so it isn't picked and sits under its own label.
  ['1 Aardvark Green\\n1 Middle Three\\n1 Other Three\\n1 Conundrum Sphinx\\n96 Plains',{update:'1 Aardvark Green\\n1 Middle Three\\n1 Other Three\\n1 Conundrum Sphinx\\n1 Swamp\\n95 Plains',ask:['Middle Three','Other Three','Colors Don’t Fit This Deck','Aardvark Green'],main:{pick:'Other Three',names:['Middle Three','Other Three'],others:["Colors Don't Fit This Deck",'Aardvark Green']}}],
  // Choosing a legend the colors don't fit is allowed. It then leads the menu.
  ['1 Aardvark Green\\n1 Middle Three\\n1 Conundrum Sphinx\\n97 Plains',{ask:['Middle Three','Colors Don’t Fit This Deck','Aardvark Green'],main:{pick:'Aardvark Green',names:['Aardvark Green','Middle Three']}}],
  // One possible commander, or one ahead of an alphabetical list, opens without a question.
  ['1 Conundrum Sphinx\\n1 Middle Three\\n98 Plains',{main:{pick:'Middle Three',names:['Middle Three']}}],
  // A commander the list names but we can't use is always asked about, even with one other legend.
  ['Commander\\n1 Riku of Two Refelctions\\nDeck\\n1 Middle Three\\n1 Conundrum Sphinx\\n98 Plains',{ask:['Middle Three'],note:'We couldn’t find Riku of Two Refelctions.',main:{pick:'Middle Three',names:['Middle Three']}}],
  ['Commander\\n1 Riku of Two Refelctions\\n\\n1 Middle Three\\n1 Conundrum Sphinx\\n98 Plains',{ask:['Middle Three'],note:'We couldn’t find Riku of Two Refelctions.',main:{pick:'Middle Three',names:['Middle Three']}}],
  ['Commander\\n1 Conundrum Sphinx\\nDeck\\n1 Middle Three\\n98 Plains',{ask:['Middle Three'],note:'Conundrum Sphinx can’t be a commander.',main:{pick:'Middle Three',names:['Middle Three']}}],
  // A listed commander stays, even when the deck needs repairs.
  ['Commander\\n1 Aardvark Green\\nDeck\\n1 Middle Three\\n1 Conundrum Sphinx\\n97 Plains',{main:{pick:'Aardvark Green',names:['Aardvark Green','Middle Three']}}],
  // An unlisted partner joins only when the deck's colors need both.
  ['Commander\\n1 West Partner\\nDeck\\n1 Small Partner\\n98 Plains',{main:{pick:'West Partner',names:['West Partner','Small Partner']},partner:'no second commander'}],
  ['Commander\\n1 West Partner\\nDeck\\n1 East Partner\\n1 Conundrum Sphinx\\n97 Plains',{main:{pick:'West Partner',names:['West Partner','East Partner']},partner:'East Partner'}],
];
(async()=>{const apple=process.argv[3]==='webkit',b=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
try{for(const [list,want] of cases)await run(b,list,want);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1});`);
