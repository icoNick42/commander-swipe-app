"use strict";
const test=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const CS=require("../core.js"), source=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
const start=source.indexOf("function presentRoleText("), end=source.indexOf("function compactFunctionOrder(",start);
const {functionWord,displayRoleLabel,presentRoleText}=new Function("CS",source.slice(start,end)+"\nreturn {functionWord,displayRoleLabel,presentRoleText};")(CS);
const rows=[
 ["draw","card draw","Card Draw / Access"],
 ["theme:counters","uses +1/+1 counters","Counter Synergy"],
 ["theme:counters","adds +1/+1 counters","Counter Synergy"],
 ["theme:counters","adds and uses +1/+1 counters","Counter Synergy"],
 ["fuel","works with your commander: big noncreature spells","Possible Plan Synergy"],
 ["fuel","works with your commander: tokens","Possible Plan Synergy"],
 ["fuel","works with your commander","Possible Plan Synergy"],
 ["theme:fodder","makes sacrifice fodder","Sacrifice Synergy"],
 ["theme:fodder","sacrifice outlet","Sacrifice Synergy"],
 ["theme:fodder","sacrifice outlet that makes its own fodder","Sacrifice Synergy"],
 ["theme:drawing","draws cards","Draw / Access Synergy"],
 ["theme:drawing","draws cards and pays it off","Draw / Access Synergy"],
 ["theme:drawing","pays off drawing cards","Pays Off Drawing Cards"],
 ["theme:bodies","makes creature tokens","Makes Creature Tokens"],
 ["theme:attacks","helps or rewards attacking","Helps or Rewards Attacking"],
 ["removal","removal","Removal"], ["win","finisher","Win Support"], ["ramp","ramp","Ramp"],
 ["new:unknown","unrelated custom words","Unrelated Custom Words"]
];
test("known broad function wording is qualified, unrelated literal words preserved",()=>{
 for(const [key,word,expected] of rows){const fn=Object.freeze({key,word});assert.equal(functionWord(fn),expected,key+" "+word);assert.deepEqual(fn,{key,word});}
});
test("all existing role labels and raw search words remain unchanged except display of draw/access",()=>{
 for(const role of CS.ROLES.concat(CS.SYN_ROLES)){const before=role.label; assert.equal(displayRoleLabel(role.key,before),role.key==="draw"?"Draw / Access":before);assert.equal(role.label,before)}
 assert.equal(displayRoleLabel("role:draw","Card Draw"),"Draw / Access");
 assert.equal(presentRoleText("uses +1/+1 counters"),"uses +1/+1 counters");
 assert.equal(presentRoleText("works with your commander"),"works with your commander");
});
