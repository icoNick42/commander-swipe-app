"use strict";
const fs=require("node:fs"),src=fs.readFileSync(__dirname+"/navigation.playwright.js","utf8");
const head=src.slice(0,src.indexOf("async function check("));
const setup=src.slice(src.indexOf("  const mobile=width<900;"),src.indexOf("  const p=await ctx.newPage(),errors=[];")).replace('reducedMotion:"reduce"','reducedMotion:motion');
eval(head+`async function run(browser,kind,motion,method){const width=390,height=844,colorScheme="dark";\n`+setup+`
const p=await ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(12000);
async function center(sel){return p.locator(sel).evaluate(el=>{const r=el.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),clear:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),disabled:el.disabled};});}
async function press(sel){const pt=await center(sel);assert.ok(pt.clear,sel+" obscured");if(method==="touch")await p.touchscreen.tap(pt.x,pt.y);else await p.mouse.click(pt.x,pt.y);}
try {
await p.goto(url,{waitUntil:"domcontentloaded"});await p.fill("#exportText",list(stock)+(kind==="cut"?"\\n1 "+picks[0].name:""));await p.tap("#loadBtn");await p.waitForSelector("#app");if(await p.isVisible("#planSkipBtn"))await p.tap("#planSkipBtn");await p.waitForFunction(n=>document.querySelector("#deckTotal").textContent.trim()===n,kind==="cut"?"101":"100");if(kind==="cut")await p.tap("#tabCut");await p.waitForSelector("#stage .card");await p.waitForTimeout(350);
const original=kind==="cut"?101:100;assert.equal((await center("#undoBtn")).disabled,true);
await p.evaluate(()=>{window.undoEvents=[];for(const k of ["pointerdown","pointerup","click"])document.addEventListener(k,e=>{const b=e.target.closest?.("#undoBtn");if(b)window.undoEvents.push({k,disabled:b.disabled,label:b.getAttribute("aria-label"),time:performance.now()})},true);});
const choice=kind==="cut"?'#actions [data-choice=skip]':'#actions [data-choice=add]';await p.waitForSelector(choice+":not([aria-disabled])");await press(choice);await p.waitForTimeout(30);const at=await center("#undoBtn");await press("#undoBtn");await p.waitForTimeout(650);
const after=await p.evaluate(()=>({total:Number(document.querySelector("#deckTotal").textContent),status:document.querySelector("#status").textContent,events:window.undoEvents,disabled:document.querySelector("#undoBtn").disabled}));console.log(JSON.stringify({engine:apple?"webkit":"chromium",kind,motion,method,at:at.disabled,after,errors}));
assert.deepEqual(errors,[]);assert.ok(after.events.some(e=>e.k==="pointerdown"),"missing pointerdown");
const before=process.env.UNDO_BASELINE==="1"&&motion!=="reduce";
if(before){assert.equal(after.events.find(e=>e.k==="pointerdown").disabled,true);assert.equal(after.events.some(e=>e.k==="click"),false);assert.equal(after.total,original+(kind==="cut"?-1:1));}
else{assert.equal(after.events.find(e=>e.k==="pointerdown").disabled,false);assert.equal(after.events.filter(e=>e.k==="click").length,1);assert.equal(after.total,original);assert.equal(after.disabled,true);}
}finally{await ctx.close();}
}
(async()=>{const b=await (apple?webkit:chromium).launch({executablePath:apple?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{for(const kind of ["add","cut"])for(const method of ["mouse","touch"])await run(b,kind,"no-preference",method);await run(b,"add","reduce","mouse");}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});`);
