// node tests/commander-picker.playwright.js URL [webkit]
// The commander picker leads with legends the deck's colors allow and labels the rest.
const fs=require('fs'),src=fs.readFileSync(__dirname+'/navigation.playwright.js','utf8');
const head=src.slice(0,src.indexOf('async function check('));
const setup=src.slice(src.indexOf('  const mobile=width<900;'),src.indexOf('  const p=await ctx.newPage(),errors=[];'));
eval(head+`
let n=0;
const legend=(name,colors,text)=>{const id=String(++n).repeat(8)+'-1111-4111-8111-111111111111';
  const c={...all[0],id,oracle_id:id,name,type_line:'Legendary Creature — Human',color_identity:colors.split(''),oracle_text:text||'',mana_cost:'{3}',cmc:3,legalities:{commander:'legal'}};all.push(c);return c;};
legend('Aardvark Green','G');legend('Middle Three','WUB');legend('Other Three','WUB');
legend('West Partner','WB','Partner');legend('East Partner','UR','Partner');legend('Small Partner','W','Partner');
async function run(browser,list,want){const colorScheme='dark',width=390,height=844;\n`+setup+`
const p=await ctx.newPage(),errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(12000);
try{await p.goto(url,{waitUntil:'domcontentloaded'});await p.fill('#exportText',list);await p.tap('#loadBtn');await p.waitForSelector('#app');
await p.waitForFunction(()=>document.querySelector('#deckTotal').textContent.trim()==='100');
const got=await p.evaluate(()=>{const read=id=>{const s=document.getElementById(id);return {pick:s.selectedOptions[0]?.textContent||'',names:s.hidden?[]:[...s.children].filter(o=>o.tagName==='OPTION').map(o=>o.textContent),
    others:[...s.querySelectorAll('optgroup')].map(g=>[g.label,...[...g.children].map(o=>o.textContent)]).flat()};};
  return {main:read('commanderSelect'),partner:read('partnerSelect')};});
console.log(JSON.stringify(got));
assert.deepEqual(got.main,{others:[],...want.main});assert.equal(got.partner.names.length?got.partner.pick:'',want.partner||'');
assert.equal(errs.length,0);}finally{await ctx.close();}}
const cases=[
  // The first legend can't lead a blue deck, so it isn't picked and sits under its own label.
  ['1 Aardvark Green\\n1 Middle Three\\n1 Other Three\\n1 Conundrum Sphinx\\n96 Plains',{main:{pick:'Middle Three',names:['Middle Three','Other Three'],others:["Colors Don't Fit This Deck",'Aardvark Green']}}],
  // A listed commander stays, even when the deck needs repairs.
  ['Commander\\n1 Aardvark Green\\nDeck\\n1 Middle Three\\n1 Conundrum Sphinx\\n97 Plains',{main:{pick:'Aardvark Green',names:['Aardvark Green','Middle Three']}}],
  // An unlisted partner joins only when the deck's colors need both.
  ['Commander\\n1 West Partner\\nDeck\\n1 Small Partner\\n98 Plains',{main:{pick:'West Partner',names:['West Partner','Small Partner']},partner:'no second commander'}],
  ['Commander\\n1 West Partner\\nDeck\\n1 East Partner\\n1 Conundrum Sphinx\\n97 Plains',{main:{pick:'West Partner',names:['West Partner','East Partner']},partner:'East Partner'}],
];
(async()=>{const apple=process.argv[3]==='webkit',b=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});
try{for(const [list,want] of cases)await run(b,list,want);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1});`);
