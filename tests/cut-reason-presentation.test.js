"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),vm=require("vm");
const page=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8");
const raw=page.slice(page.indexOf("        function cutContext(d, info)"),page.indexOf("        function cutLines(d, info)"));
const c={CS:{SYN_ROLES:[{key:"draw",label:"Card Draw"},{key:"ramp",label:"Ramp"}],roleTarget:()=>10,synText:i=>i.text},S:{profile:{liveRoles:{draw:16,ramp:11}}},cutRole:null};
vm.createContext(c);vm.runInContext(page.slice(page.indexOf("        function displayRoleLabel("),page.indexOf("        function functionWord("))+raw,c);
test("cut explanation distinguishes generic estimator from grounded reason and deep return-to-100 option",()=>{
 const generic={kind:"idea",x:{reasons:["Ties in to little here"],roles:[]}};
 assert.equal(c.cutContext(generic,{}),"No specific cut reason available.");
 assert.equal(c.cutContext({deep:true,x:generic.x},{}),"Last-resort option to reach 100.");
 assert.equal(c.cutContext({x:{reasons:["Weak for its job · weaker card","Not on this commander's EDHREC page"]}},{}),"No specific cut reason available.");
 assert.equal(c.cutContext({x:{reasons:["Surplus answers · 22 vs ~11"]}},{}),"Interaction coverage: 22 counted; guide of 11.");
 assert.equal(c.cutContext({deep:true,x:{reasons:["Always enters tapped"],land:true}},{text:"~ enters tapped."}),"Last-resort option to reach 100. This land enters tapped.");
 assert.equal(c.cutContext({x:{cmc:7,reasons:["Costs 7 · off-plan"]}},{}),"High printed mana value (7); actual casting costs may differ.");
 c.cutRole="ramp";assert.match(c.cutContext({x:{surplusRole:"draw"}},{}),/^Also contributes to draw \/ access: 16/); c.cutRole=null;
 assert.match(c.cutContext({x:{surplusRole:"draw"}},{}),/^Draw \/ Access count: 16/);
 assert.match(page,/var note = cutContext\(d, info\);/);assert.match(page,/var context = cutContext\(d, info\);/);
});
