"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const CS = require("../core.js");
const page = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const functions = page.slice(page.indexOf("var reversePrints ="), page.indexOf("function cutContext("));
const {rememberReverse, reversePath, printedRules} = new Function("readableRules", "readableCost",
  functions + "\nreturn {rememberReverse, reversePath, printedRules};")(s=>s,s=>s);
const art = (id, side) => "https://cards.scryfall.io/normal/" + side + "/" + id[0] + "/" + id[1] + "/" + id + ".jpg";
function card(id="p1") {
  const pair = [
      {
          "name": "Ajani, Nacatl Pariah",
          "type_line": "Legendary Creature — Cat Warrior",
          "mana_cost": "{1}{W}",
          "oracle_text": "When Ajani enters, create a 2/1 white Cat Warrior creature token.\nWhenever one or more other Cats you control die, you may exile Ajani, then return him to the battlefield transformed under his owner's control."
      },
      {
          "name": "Ajani, Nacatl Avenger",
          "type_line": "Legendary Planeswalker — Ajani",
          "mana_cost": "",
          "loyalty": "3",
          "oracle_text": "+2: Put a +1/+1 counter on each Cat you control.\n0: Create a 2/1 white Cat Warrior creature token. When you do, if you control a red permanent other than Ajani, he deals damage equal to the number of creatures you control to any target.\n−4: Each opponent chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest."
      }
  ];
  pair.forEach((f,i)=>{ f.image_uris={normal:art(id, i?"back":"front")}; });
  return {id,layout:"transform",name:pair.map(f=>f.name).join(" // "),card_faces:pair,
    type_line:pair.map(f=>f.type_line).join(" // "),oracle_id:"2588f348-d7a3-46c8-9ace-dca53ed5ef99"};
}
test("a verified reverse ability is conditional, partial and tied to its printing",()=>{
  for(const id of ["p1","p2"]) {
    const data=card(id),c=CS.slimCard(data),saved=JSON.stringify(c);
    rememberReverse(data);
    const r=reversePath(c);
    assert.equal(r.faces[1].image,art(id,"back"));
    for(const s of ["another Cat you control dies","may exile","owner’s control","3 loyalty","4+ loyalty","−4","each opponent","nonland artifact","planeswalker","sacrifice","Lands stay"])
      assert.ok(r.summary.includes(s),s);
    for(const f of data.card_faces)assert.ok(printedRules(c).includes(f.oracle_text));
    assert.equal(JSON.stringify(c),saved);
  }
});
test("refuse stale, unlinked, incomplete or changed facts even for a matching name",()=>{
  const c=CS.slimCard(card());
  for(const alter of [
    x=>{x.oracle_id="art";},x=>{x.layout="art_series";},x=>{x.layout="modal_dfc";},x=>{x.layout="split";},x=>x.card_faces.reverse(),
    x=>x.card_faces.pop(),x=>{delete x.card_faces;},x=>{x.card_faces[1].loyalty="4";},
    x=>{x.card_faces[0].mana_cost="{W}";},x=>{x.card_faces[1].name="Another face";},
    x=>{x.card_faces[0].oracle_text=x.card_faces[0].oracle_text.replace("you control","an opponent controls");},
    x=>{x.card_faces[0].oracle_text=x.card_faces[0].oracle_text.replace("you may","you must");},
    x=>{x.card_faces[1].oracle_text=x.card_faces[1].oracle_text.replace("−4","−3");},
    x=>{x.card_faces[1].oracle_text=x.card_faces[1].oracle_text.replace("opponent","player");},
    x=>{x.card_faces[1].oracle_text=x.card_faces[1].oracle_text.split(", then sacrifices")[0];}
  ]) {
    const data=card();
    rememberReverse(data); assert.ok(reversePath(c).faces);
    alter(data); rememberReverse(data);
    for(const info of [c,CS.slimCard(data)]) {
      const r=reversePath(info);
      assert.ok(!r||(!r.faces&&r.summary.includes("unverified")));
    }
  }
  rememberReverse(card());
  assert.ok(!reversePath({...c,text:c.oracle}).faces);
  assert.ok(!reversePath({...c,id:"unseen"}).faces);
  assert.equal(reversePath({...c,oracleId:"unrelated"}),null);
});
test("failed or mismatched reverse image leaves both verified rules available",()=>{
  for(const url of [undefined,art("other","back"),art("p1","front")]){
    const x=card(),c=CS.slimCard(x);
    x.card_faces[1].image_uris.normal=url;rememberReverse(x);
    assert.equal(reversePath(c).faces[1].image,"");
    assert.ok(printedRules(c).includes("−4: Each opponent"));
  }
});

// Layout and source contract for the display layer, independent of role tags.
const {printedParts,partsLabel,faceNote,rememberReverse:remember,printedRules:rules} =
  new Function("readableRules","readableCost","CS",functions + "\nreturn {printedParts,partsLabel,faceNote,rememberReverse,printedRules};")(s=>s,s=>s,CS);
function faces(layout,id="ab12") {
  const data=card(id);
  data.oracle_id="other";
  data.layout=layout;
  data.name="Dawn // Dusk";
  const [a,b]=data.card_faces;
  Object.assign(a,{name:"Dawn",mana_cost:"{1}{U}",type_line:"Battle — Siege",defense:"5",oracle_text:"Original text."});
  Object.assign(b,{name:"Dusk",type_line:"Creature",oracle_text:"Second text.",power:"3",toughness:"2"});
  delete b.loyalty;data.type_line=a.type_line+" // "+b.type_line;
  return data;
}
test("physical sides use the supplied exact printing, with independent cost, type, defense and stats",()=>{
  for(const layout of ["transform","modal_dfc","double_faced_token","reversible_card"]) {
    const x=faces(layout),y=faces(layout,"cd23"),s=CS.slimCard(x),t=CS.slimCard(y);
    remember(x);remember(y);
    assert.ok(printedParts(s).both);
    assert.equal(printedParts(s).faces[0].image,art(x.id,"front"));
    assert.equal(printedParts(t).faces[1].image,art(y.id,"back"));
    for(const key of ["Dawn","Dusk","{1}{U}","Battle","Defense 5","Creature","3/2","Original text.","Second text."])assert.ok(rules(s).includes(key));
    const prev=printedParts(s);remember(x);assert.equal(printedParts(s),prev);
    for(const change of [{oracleId:"other-id"},{id:"missing"},{frontType:"old"},{manaCost:"{2}"},{name:"Dawn"},{text:s.oracle},{layout:"split"}])
      assert.equal(printedParts({...s,...change}),null);
    y.card_faces[1].oracle_text="Changed.";remember(y);
    assert.equal(printedParts(t),null);assert.ok(printedParts(s));
  }
});
test("same-image parts label both sets of rules without manufacturing reverse pictures",()=>{
  for(const layout of ["adventure","split","aftermath","flip","prepare"]) {
    const x=faces(layout),s=CS.slimCard(x);remember(x);
    assert.ok(partsLabel(s));assert.equal(printedParts(s).both,false);
    assert.ok(printedParts(s).faces.every(f=>!f.image));
    assert.ok(rules(s).includes("Second text."));
  }
  for(const layout of ["meld","normal","art_series","unknown"]) {
    const x=faces(layout),s=CS.slimCard(x);remember(x);
    assert.equal(printedParts(s),null);assert.equal(!!faceNote(s),layout==="meld");
  }
});
test("reject stale or reordered records, bad side URLs and unrelated hosts without fabricating art",()=>{
  for(const change of [x=>x.card_faces.reverse(),x=>x.card_faces.pop(),x=>delete x.card_faces[0].type_line,x=>delete x.oracle_id]) {
    const x=faces("transform"),s=CS.slimCard(x);remember(x);change(x);remember(x);
    assert.equal(printedParts(s),null);assert.ok(faceNote(s).includes("unavailable"));
  }
  for(const url of [art("cd12","back"),art("ab12","front"),art("ab12","back").replace("/a/b/","/x/y/"),
      art("ab12","back").replace(".io/",".io.example/"),"data:text/plain,fake",undefined]){
    const x=faces("transform"),s=CS.slimCard(x);
    x.card_faces[1].image_uris.normal=url;remember(x);
    assert.equal(printedParts(s).faces[1].image,"");assert.ok(rules(s).includes("Second text."));
  }
});
test("distinguish omitted rules, empty text, missing front and independent back artwork",()=>{
  const x=faces("modal_dfc");delete x.card_faces[0].image_uris;
  x.card_faces[0].oracle_text="";delete x.card_faces[1].oracle_text;
  const s=CS.slimCard(x);remember(x);
  assert.ok(rules(s).includes("No rules text."));assert.ok(rules(s).includes("Rules unavailable."));
  assert.ok(!printedParts(s).faces[0].image);assert.ok(printedParts(s).faces[1].image);
});
