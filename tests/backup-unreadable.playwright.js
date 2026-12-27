"use strict";
const fs=require("node:fs");
const src=fs.readFileSync(__dirname+"/portable.playwright.js","utf8");
const head=src.slice(0,src.indexOf("async function verify(")).replace('const fs=require("node:fs/promises");','const fsp=require("node:fs/promises");').replace('await fs.readFile(await d.path(),"utf8")','await fsp.readFile(await d.path(),"utf8")');
eval(head+`
async function run(browser,bad){
const p=await start(browser,390,844);
try{
 await load(p); await home(p); await openPanel(p);
 const original=await download(p);assert.equal(original.decks.length,1);
 const key="cs:recent:synthetic-unreadable";const data=bad==="malformed"?"{":JSON.stringify({v:999,commander:"Synthetic",text:"1 Synthetic"});
 await p.evaluate(([k,v])=>localStorage.setItem(k,v),[key,data]);
 const before=await snapshot(p);
 if(process.env.BACKUP_BASELINE==="1"){
 await p.click("#backupSave");await status(p,"Could not make a backup");
 }else{
 const partial=await download(p);assert.deepEqual(partial,original);await status(p,"Incomplete backup. 1 unreadable or unsupported");
 }
 const message=await p.textContent("#backupMessage");assert.deepEqual(await snapshot(p),before);
 await attach(p,original,"Cannot safely check your collection");
 assert.deepEqual(await snapshot(p),before);assert.equal(await p.isVisible("#backupApply"),false);
 console.log(engine,bad,process.env.BACKUP_BASELINE==="1"?"baseline":"candidate",message,"restore remains fail-closed; storage unchanged");
}finally{await p.context().close();}}
(async()=>{const b=await (engine==="webkit"?webkit:chromium).launch({executablePath:engine==="webkit"?process.env.WEBKIT_BIN:process.env.CHROME_BIN});try{for(const bad of ["newer","malformed"])await run(b,bad);assert.deepEqual(errors,[]);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1});`);
