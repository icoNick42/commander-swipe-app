// Only the temporary deck on the next reload changes. The homepage, sample
// retry, exit, storage guards and app logic are those of the preview under test.
"use strict";
const assert=require("node:assert/strict");
const stock=require("./fixtures/manafold_precons_c80.json").decks.find(d=>d.name==="Deadly Disguise");
const list=stock.cards.map(c=>c.qty+" "+c.card.name).join("\n");
const commander=stock.commanders[0];

module.exports=async function mountKaust(page){
  const url=page.url().split("#")[0];
  await page.route(u=>u.href.split("#")[0]===url,async route=>{
    assert.equal(route.request().resourceType(),"document");
    const response=await route.fetch();
    assert.equal(response.status(),200);
    let html=await response.text();
    const declaration=/var sampleText = "[^\n]*";/g;
    const load=/loadDeck\("[^"\n]+"\);(?=\s*\}\s*\/\/ A draft or open deck)/g;
    assert.equal(html.match(declaration)?.length,1);
    assert.equal(html.match(load)?.length,1);
    html=html.replace(declaration,()=>"var sampleText = "+JSON.stringify(list)+";")
      .replace(load,()=>"loadDeck("+JSON.stringify(commander)+");")
      .replace(/id="sampleTitle">[^<]*</,'id="sampleTitle">Deadly Disguise<');
    await route.fulfill({response,body:html});
  },{times:1});
};
