const fs=require('fs'),src=fs.readFileSync(__dirname+'/navigation.playwright.js','utf8');
const head=src.slice(0,src.indexOf('async function check('));
const setup=src.slice(src.indexOf('  const mobile=width<900;'),src.indexOf('  const p=await ctx.newPage(),errors=[];'));
eval(head+`
const make=(name,id,type_line,color_identity,oracle_text,mana_cost,cmc)=>({...all[0],name,id,oracle_id:id,type_line,color_identity,oracle_text,mana_cost,cmc,legalities:{commander:'legal'}});
all.push(make('Kozilek, the Great Distortion','44444444-4444-4444-8444-444444444444','Legendary Creature — Eldrazi',[],'','{8}{C}{C}',10),
make('Wastes','55555555-5555-4555-8555-555555555555','Basic Land',[],'{T}: Add {C}.','',0),
make('Tymna the Weaver','66666666-6666-4666-8666-666666666666','Legendary Creature — Human Cleric',['W','B'],'Partner','{1}{W}{B}',3),
make('Nazg'+String.fromCodePoint(251)+'l','77777777-7777-4777-8777-777777777777','Creature — Wraith Knight',['B'],'A deck can have up to nine cards named Nazg'+String.fromCodePoint(251)+'l.','{2}{B}',3));
async function run(browser,kind){const colorScheme='dark',width=390,height=844;const modified=all.filter(x=>x.name==='True Identity').map(x=>({x,prior:x.legalities}));if(kind==='banned'||kind==='unknown')modified.forEach(({x})=>{if(kind==='banned')x.legalities={commander:'banned'};else delete x.legalities;});\n`+setup+`
const p=await ctx.newPage(),errs=[];p.on('pageerror',e=>errs.push(e.message));p.setDefaultTimeout(12000);
try {
let text,name='Nazg'+String.fromCodePoint(251)+'l';
if(kind==='colorless')text='Commander\\n1 Kozilek, the Great Distortion\\nDeck\\n1 Command Tower\\n98 Wastes';
else if(kind==='nine'||kind==='ten')text='Commander\\n1 Tymna the Weaver\\nDeck\\n'+(kind==='nine'?9:10)+' '+name+'\\n'+(kind==='nine'?90:89)+' Plains';
else if(kind==='side')text=list(stock)+'\\nSideboard\\n1 Conundrum Sphinx';
else if(kind==='companion')text=list(stock)+'\\nCompanion\\n1 Conundrum Sphinx';
else if(kind==='banned'||kind==='unknown')text=list(stock);else throw Error(kind);
await p.goto(url,{waitUntil:'domcontentloaded'});await p.fill('#exportText',text);await p.tap('#loadBtn');await p.waitForSelector('#app');if(await p.isVisible('#planSkipBtn'))await p.tap('#planSkipBtn');await p.waitForFunction(()=>document.querySelector('#deckTotal').textContent.trim()==='100');await p.tap('#tabDeck');await p.tap('#sideTabDeck');
const note=await p.textContent('#ruleNote');await p.tap('#copyDeckBtn');await p.waitForFunction(()=>!!window.copied);const copied=await p.evaluate(()=>window.copied);
if(kind==='ten') assert.match(note,/10 copies of Nazg/);else if(kind==='banned')assert.match(note,/Scryfall lists True Identity as banned in Commander/);else if(kind==='unknown')assert.match(note,/could not be checked/);else assert.equal(note,'');
if(kind==='colorless')assert.match(copied,/1 Command Tower/);
if(kind==='side'||kind==='companion')assert.match(copied,/Conundrum Sphinx/);
if(kind==='nine'||kind==='ten')assert.ok(copied.includes((kind==='nine'?9:10)+' '+name));
assert.deepEqual(errs,[]);console.log(kind,'100 cards, note:',note||'(none)','export PASS');
}finally{modified.forEach(({x,prior})=>x.legalities=prior);await ctx.close();}
}
(async()=>{for(const engine of [webkit,chromium]){const b=await engine.launch({executablePath:engine===chromium?process.env.CHROME_BIN:undefined});try{for(const kind of ['colorless','nine','ten','side','companion','banned','unknown'])await run(b,kind)}finally{await b.close()}}})().catch(e=>{console.error(e);process.exitCode=1});`);
