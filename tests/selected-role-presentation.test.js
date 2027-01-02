"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const page=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const context=vm.createContext({});vm.runInContext(page.slice(page.indexOf('        function compactFunctionOrder('),page.indexOf('        function functionTags(')),context);
test('compact selected role preserves the shared facts and only changes an obscured selection',()=>{
 const values=Object.freeze(['fuel','removal','ramp','draw','recursion'].map(key=>Object.freeze({key,word:key})));
 const keys=xs=>Array.from(xs,x=>x.key);
 for(const key of [null,'','fuel','removal','not-a-function'])assert.equal(context.compactFunctionOrder(values,key),values);
 for(const key of ['ramp','draw','recursion']){const order=context.compactFunctionOrder(values,key);assert.deepEqual(keys(order),[key,...keys(values).filter(k=>k!==key)]);assert.equal(order[0],values.find(x=>x.key===key));}
 assert.deepEqual(keys(values),['fuel','removal','ramp','draw','recursion']);assert.equal(context.compactFunctionOrder([], 'draw').length,0);
 assert.match(page,/functionTags\(compactFunctionOrder\(deckCardFunctions\(info\), pile\.group === "role"/);
 assert.equal((page.match(/functionTags\(compactFunctionOrder\(deckCardFunctions\(info\), cutRole\),undefined,info\)/g)||[]).length,2);
 assert.match(page,/functionTags\(compactFunctionOrder\(x\.functions, tune\.role\),undefined,x\.card\)/);
});