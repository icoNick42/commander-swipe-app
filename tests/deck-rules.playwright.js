const fs=require('fs');
const src=fs.readFileSync(__dirname+'/navigation.playwright.js','utf8');
const head=src.slice(0,src.indexOf('async function check('));
const setup=src.slice(src.indexOf('  const mobile=width<900;'),src.indexOf('  const p=await ctx.newPage(),errors=[];'));
eval(head+'\nasync function run(browser,width,height,problem){const colorScheme="dark";\n'+setup+`
const p=await ctx.newPage();p.setDefaultTimeout(12000);const errs=[];p.on('pageerror',e=>errs.push(e.message));
try{
 await p.goto(url,{waitUntil:'domcontentloaded'});
 const lines=list(stock).split('\\n'); if(problem){lines[3]=lines[2];lines[4]='1 Conundrum Sphinx';}
 await p.fill('#exportText',lines.join('\\n'));await p.tap('#loadBtn');await p.waitForSelector('#app');if(await p.isVisible('#planSkipBtn'))await p.tap('#planSkipBtn');
 await p.waitForFunction(()=>document.querySelector('#deckTotal')?.textContent.trim()==='100');
 await p.tap('#tabDeck');await p.tap('#sideTabDeck');
 const note=await p.textContent('#ruleNote');await p.tap('#copyDeckBtn');await p.waitForFunction(()=>!!window.copied);
 const copied=await p.evaluate(()=>window.copied);const msg=await p.textContent('#copyDeckMsg');
 console.log(JSON.stringify({problem,width,deckTotal:await p.textContent('#deckTotal'),note,copyMsg:msg,actualDuplicate:copied.match(/(?:^|\\n)([^\\n]*True Identity[^\\n]*)/g),offColor:copied.includes('Conundrum Sphinx'),errors:errs}));
 if(problem){assert.match(note,/2 copies of True Identity/);assert.match(note,/Conundrum Sphinx is outside/);assert.match(msg,/Check the deck rules note/); await p.tap('#cardsListBtn');await p.fill('#deckSearch','Conundrum Sphinx');await p.tap('button[aria-label="Cut Conundrum Sphinx"]');await p.waitForFunction(()=>document.querySelector('#deckTotal').textContent.trim()==='99');assert.doesNotMatch(await p.textContent('#ruleNote'),/Conundrum Sphinx/);assert.match(await p.textContent('#ruleNote'),/2 copies of True Identity/);await p.tap('button[aria-label="Put back Conundrum Sphinx"]');await p.waitForFunction(()=>document.querySelector('#deckTotal').textContent.trim()==='100');assert.match(await p.textContent('#ruleNote'),/Conundrum Sphinx/);await p.tap('button[aria-label="Cut Conundrum Sphinx"]');await p.fill('#deckSearch','True Identity');await p.tap('button[aria-label="Cut One True Identity"]');await p.waitForFunction(()=>document.querySelector('#deckTotal').textContent.trim()==='98');assert.equal(await p.textContent('#ruleNote'),'');await p.evaluate(()=>window.copied=null);await p.tap('#copyDeckBtn');await p.waitForFunction(()=>!!window.copied);const final=await p.evaluate(()=>window.copied);assert.equal((final.match(/(?:^|\\n)([^\\n]*True Identity[^\\n]*)/g)||[]).length,1);assert.ok(!final.includes('Conundrum Sphinx'));assert.match(await p.textContent('#copyDeckMsg'),/Copied draft/);console.log('cut/restore/clear/copy PASS',width);}
 else{assert.equal(note,'');assert.doesNotMatch(msg,/Check the deck rules note/);}
 assert.equal(errs.length,0);
}finally{await ctx.close();}
}
(async()=>{for(const engine of [webkit,chromium]){const b=await engine.launch({executablePath:engine===chromium?process.env.CHROME_BIN:undefined});try{await run(b,390,844,false);await run(b,390,844,true);await run(b,320,568,true);}finally{await b.close();}}})().catch(e=>{console.error(e);process.exitCode=1});
`);