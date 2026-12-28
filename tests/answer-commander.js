// Many journeys paste a list that doesn't name its commander. This context answers "Who's Your Commander?" with the
// first choice, so each journey can test its own subject. commander-picker.playwright.js tests the question itself.
"use strict";
module.exports=async function answeringContext(browser,options){
  const ctx=await browser.newContext(options);
  await ctx.addInitScript(()=>new MutationObserver(()=>{
    const first=document.querySelector("#leaderDialog[open] #leaderChoices button");
    if(first)first.click();
  }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:["open"]}));
  return ctx;
};
