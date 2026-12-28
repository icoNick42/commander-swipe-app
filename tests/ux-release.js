// Release evidence belongs OUTSIDE the public working tree. See docs/ux-release.md.
"use strict";
const fs=require("node:fs"), path=require("node:path"), http=require("node:http");
const {spawn,execFileSync}=require("node:child_process");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const root=path.resolve(__dirname,"..");
process.chdir(root);
const [mode,folder,...requested]=process.argv.slice(2);
const groups={
  core:["navigation","touch","hakbal"],
  decks:["card-first-start","commander-picker","deck-start","deck-reset","deck-removal","discovery"],
  tune:["tune-controls","tune-end","quick-taps","list-taps","swap-sheet"],
  analysis:["assessment"],
  combos:["combos","combo-cuts"],
  map:["map"]
};
const git=(...args)=>execFileSync("git",args,{encoding:"utf8"}).trim();
function head(){
  assert.equal(git("status","--porcelain"),"","Use a clean isolated checkout");
  return git("rev-parse","HEAD");
}
const revision=head();
const hash=file=>createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const contentTypes={html:"text/html",css:"text/css",js:"application/javascript",json:"application/json",
  png:"image/png",webmanifest:"application/manifest+json",svg:"image/svg+xml",woff2:"font/woff2"};
async function preview(port=0) {
  const assets=new Set(git("ls-files","-z").split("\0").filter(x=>
    /^(index\.html|core\.js|sw\.js|manifest\.webmanifest|(?:combos|fonts|icons|data)\/.+)$/.test(x)));
  const server=http.createServer((req,res)=>{
    const raw=req.url.split("?")[0];
    let file;
    try{file=raw==="/"?"index.html":decodeURIComponent(raw.slice(1));}catch{}
    if (!assets.has(file)) {res.writeHead(404).end();return;}
    res.writeHead(200,{"Content-Type":contentTypes[path.extname(file).slice(1)]||"application/octet-stream",
      "Cache-Control":"no-store"});
    fs.createReadStream(file).on("error",()=>res.destroy()).pipe(res);
  });
  await new Promise((ok,no)=>server.once("error",no).listen(port,"127.0.0.1",ok));
  const url="http://127.0.0.1:"+server.address().port+"/";
  console.log(revision,url);
  return {server,url};
}
function scopes(values) {
  assert.ok(Array.isArray(values)&&values.every(x=>Object.hasOwn(groups,x)),"Choose decks, tune, analysis, combos and/or map");
  return [...new Set(["core",...values])];
}
function jobs(which){
  return scopes(which).flatMap(s=>groups[s]).flatMap(suite=>["webkit","chromium"].map(engine=>({suite,engine,key:suite+"-"+engine})));
}
async function run(job,url,dir) {
  const {suite,engine,key}=job;
  console.log("Checking",key);
  const log=path.join(dir,key+".log");
  const fd=fs.openSync(log,"w");
  try{
    const child=spawn(process.execPath,["tests/"+suite+".playwright.js",url,engine],{
      stdio:["ignore",fd,fd],env:{...process.env,VIEWS:dir,UX_VIEWS:dir}});
    await new Promise((ok,no)=>child.once("error",no).once("exit",code=>
      code===0?ok():no(Error("Blocked by "+key+". Check "+log))));
  }finally{fs.closeSync(fd);}
  assert.ok(fs.statSync(log).size,key+" produced no evidence");
  return hash(log);
}
function validReview(report,review) {
  assert.equal(report.revision,head(),"Candidate changed. Run checks on the new revision.");
  assert.equal(review.revision,revision,"Independent review covers a different revision");
  assert.equal(review.independent,true,"Fresh review required");
  assert.equal(review.uncoached,true,"Give tasks only");
  assert.equal(review.openCritical,0,"Critical blockers remain or are untriaged");
  assert.equal(review.openHigh,0,"High blockers remain or are untriaged");
  for(const name of ["reviewer","browser","screensInspected","recovery","remainingLimits"])
    assert.ok(typeof review[name]==="string"&&review[name].trim(),name+" needs evidence");
  for(const stage of scopes(report.scope)){
    const row=review.journeys[stage];
    for(const key of ["task","prediction","observed","evidence"])
      assert.ok(typeof row?.[key]==="string"&&row[key].trim(),stage+" needs "+key);
    if(stage==="map"){
      for(const metric of ["expected","omitted","incorrect"])
        assert.ok(Number.isInteger(row[metric])&&row[metric]>=0,"Record reviewed relationships and errors separately");
      assert.ok(row.expected>=2&&row.omitted<=row.expected&&row.incorrect===0,"Correct any false displayed claims");
      for(const key of ["preflight","control","support","coverage"])
        assert.ok(typeof row[key]==="string"&&row[key].trim(),"Map needs "+key);
    }
    assert.equal(row.passed,true,"Recheck "+stage);
  }
}
async function main(){
  if(mode==="serve"){await preview(Number(folder||8650));return;}
  assert.ok(["candidate","verify"].includes(mode)&&folder,"See docs/ux-release.md");
  const dir=path.resolve(folder);
  assert.ok(!dir.startsWith(root+path.sep)&&dir!==root,"Keep evidence outside the public checkout");
  const file=path.join(dir,"candidate.json"),signoff=path.join(dir,"review.json");
  if(mode==="verify"){
    const report=JSON.parse(fs.readFileSync(file)),review=JSON.parse(fs.readFileSync(signoff));
    assert.deepEqual(report.scope,scopes(requested.length?requested:Object.keys(groups)),"Check every changed journey");
    for(const {key} of jobs(report.scope))
      assert.equal(report.logs[key],hash(path.join(dir,key+".log")),key+" log changed");
    for(const width of [320,390,1363])for(const theme of ["light","dark"]){
      const name=width+"-"+theme+"-home.png";
      assert.equal(report.screens[name],hash(path.join(dir,name)),name+" missing or changed");
    }
    for(const [name,digest] of Object.entries(report.screens))
      assert.equal(hash(path.join(dir,name)),digest,"Changed screenshot "+name);
    validReview(report,review);
    console.log("UX review verified for",revision,". Check upstream, authorization and live deployment separately.");
    return;
  }
  const scope=scopes(requested.length?requested:Object.keys(groups));
  fs.mkdirSync(dir);
  const {server,url}=await preview();
  const logs={},screens={};
  try{
    const queue=jobs(scope);
    const work=async()=>{while(queue.length){
      const job=queue.shift();
      try{logs[job.key]=await run(job,url,dir);}catch(e){queue.length=0;throw e;}
    }};
    const results=await Promise.allSettled([work(),work()]);
    for(const r of results)if(r.status==="rejected")throw r.reason;
    assert.equal(head(),revision,"Checkout changed during tests");
  }finally{server.close();}
  for(const name of fs.readdirSync(dir).filter(x=>x.endsWith(".png")))screens[name]=hash(path.join(dir,name));
  fs.writeFileSync(file,JSON.stringify({revision,scope,logs,screens},null,2));
  const journeys=Object.fromEntries(scope.map(key=>[key,{task:"",prediction:"",observed:"",evidence:"",passed:false}]));
  if(journeys.map)Object.assign(journeys.map,{preflight:"",control:"",support:"",coverage:"",expected:null,omitted:null,incorrect:null});
  fs.writeFileSync(signoff,JSON.stringify({revision,reviewer:"",independent:false,uncoached:false,browser:"",
    screensInspected:"",recovery:"",remainingLimits:"",openCritical:null,openHigh:null,journeys},null,2));
  console.log("Browser checks passed. Publication is on hold for independent review.",signoff);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
