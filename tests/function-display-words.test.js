"use strict";
const test=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const CS=require("../core.js"), source=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
const start=source.indexOf("function presentRoleText("), end=source.indexOf("function compactFunctionOrder(",start);
const {functionWord,displayRoleLabel,presentRoleText,displayThemeWord}=new Function("CS",source.slice(start,end)+"\nreturn {functionWord,displayRoleLabel,presentRoleText,displayThemeWord};")(CS);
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
test("Theme labels qualify only known broad claims without changing the side definition",()=>{
 const cases=[
  ["counters","+1/+1 counters","counters"],["counters","Adds +1/+1 counters","Counter sources or support"],["counters","Uses +1/+1 counters","Counter uses or payoffs"],
  ["fodder","Makes sacrifice fodder","Sacrifice-related cards"],["fodder","Sacrifice outlet","Sacrifice-related effects"],
  ["drawing","drawing cards","card draw / access"],["drawing","Draws cards","Card draw / access"],["drawing","Pays off drawing cards","Pays off drawing cards"],
  ["animate","A big artifact or enchantment your commander animates","Animation-related permanents"],["cast","A big creature your commander helps you cast","Casting-related creatures"],
  ["bodies","Makes creature tokens","Makes creature tokens"],["attacks","Helps or rewards attacking","Helps or rewards attacking"]
 ];for(const [key,word,expected] of cases)assert.equal(displayThemeWord(key,word),expected);
 assert.ok(source.indexOf("var both = x.giveWords === x.wantWords")<source.indexOf("var give = displayThemeWord(x.label, x.giveWords)"));
 assert.match(source,/x\.giveNames\s*\|\|\s*\[\]/);assert.match(source,/side\("reward", want, x\.wantNames,/);
});
test("round snapshot keeps raw Draw goal across actual restore block and snapshot",()=>{
 const getter=source.slice(source.indexOf("function tuneGoalLabel("), source.indexOf("function isTutorOrRecursionGoal("));
 const snap=source.slice(source.indexOf("function reviewSnapshot("), source.indexOf("function hasReview("));
 const start=source.indexOf("          if (restored) {",source.indexOf("S.gapView=S.dealMemo=null;"));
 const end=source.indexOf("          noteChange();",start);assert.ok(start>=0&&end>start);
 const runner=new Function("restored", "id", "var quick=null,tune={},S={deckId:id,cutLater:[]}; var tuneGoals=()=>[{key:'',label:'Any Role'},{key:'draw',label:'Draw'}];"+getter+snap+source.slice(start,end)+"\nreturn reviewSnapshot();");
 const prior={later:["Later"],seen:{foo:"maybe"},round:{role:"draw",goal:"Draw",cap:null,items:[{name:"Fixture",id:"x",out:"Y"}]}};
 assert.deepEqual(runner(prior,"deck"),prior);
 assert.equal(displayRoleLabel(prior.round.role,prior.round.goal),"Draw / Access");
});
