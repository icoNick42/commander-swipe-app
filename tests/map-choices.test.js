// Only the rendering helpers. Do not evaluate the app's card parser or scoring.
"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const source=require("node:fs").readFileSync(require("node:path").join(__dirname,"..","index.html"),"utf8");
const start=source.indexOf("function pathCards(s)"),end=source.indexOf("function drawRoute(group)",start);
assert.ok(start!==-1&&end>start);
const routeForPair=new Function(source.slice(start,end)+"\nreturn routeForPair;")();
const step=(...ids)=>({card:{id:ids[0]},options:ids.map(id=>({card:{id}}))});
const route=(...steps)=>({id:"family",steps});
const edge={from:{id:"a"},to:{id:"b"}};

test("a route cannot combine one slot's alternatives or pieces from different variants",()=>{
  const choices=route(step("a","b"),step("c"));
  const split=[route(step("a"),step("x")),route(step("y"),step("b"))];
  assert.equal(routeForPair([[choices],split],edge),undefined);
});
test("the first complete match binds both option indexes inside the same later variant",()=>{
  const same=route(step("a","b"),step("x"));
  const complete=route(step("x","y","b"),step("z"),step("w","a"));
  const groups=[[same],[same,complete]];
  const result=routeForPair(groups,edge);
  assert.equal(result.path,complete);
  assert.equal(result.variant,1);
  assert.deepEqual(result.picks,[{step:2,option:1},{step:0,option:2}]);
  assert.deepEqual(routeForPair(groups,{from:edge.to,to:edge.from}).picks,result.picks.slice().reverse());
});
