// Public Oracle text, Dec 24, 2026. See Commander Spellbook 305-2816,
// 305-2816-3099 and 1597-2816. CR 107.6, 302.6, 605.3 and 733.
// Wizards Commander Brackets beta update, Dec 14, 2026.
"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), CS=require("../core.js");
const pool=require("../combos/_pool.json");
test("card suggestions obey resolved identity when a feed contains other commanders' cards",()=>{
  const cards=[{id:"white",colorIdentity:["W"]},{id:"land",colorIdentity:[]},
    {id:"both",colorIdentity:["G","U"]},{id:"green",colorIdentity:["G"]}];
  const info=Object.fromEntries(cards.map(c=>[c.id,c]));
  function options(deckColors) {
    return CS.nextCards({cards},null,{deckColors},info,10).map(c=>c.id);
  }
  assert.deepEqual(options(["U","G","R"]),["land","both","green"]);
  assert.deepEqual(options(["W","G"]),["white","land","green"]);
  assert.deepEqual(options([]),["land"]);
});
const own=require("../combos/tyvar-the-bellicose.json");
test("a preview can show a complete own-turn protection effect without dropping its restriction",()=>{
  const source=fs.readFileSync(require.resolve("../index.html"),"utf8");
  const text=source.slice(source.indexOf("function tradeHighlight("),source.indexOf("function renderTrade("));
  const brief=new Function("readableRules",text+"\nreturn tradePreview;")(s=>s);
  const printed=require("./fixtures/manafold_precons_c80.json").decks.flatMap(d=>d.cards)
    .find(r=>r.card.name==="K'Vort-Class Raider").card.oracle_text;
  assert.match(brief({oracle:printed}),/^Only on your turn, .*creatures have hexproof\.$/);
  assert.equal(brief({oracle:printed.replace("During your turn","During an opponent's turn")}),"");
});
const source=fs.readFileSync(require.resolve("../index.html"),"utf8");
const report=new Function("CS",source.slice(source.indexOf("var printedFacts ="),source.indexOf("function playerCardText("))+"\nreturn interactionReport;")(CS);
function card(name,oracle,frontType="Creature",manaCost="{G}"){
  return {name,id:name,frontType,typeLine:frontType,layout:"normal",oracle,manaCost,text:oracle};
}
const tribe=card("Llanowar Tribe","{T}: Add {G}{G}{G}.");
const gear=card("Umbral Mantle",'Equipped creature has "{3}, {Q}: This creature gets +2/+2 until end of turn." ({Q} is the untap symbol.)\nEquip {0}',"Artifact - Equipment");
const ley=card("Leyline of Abundance","If this card is in your opening hand, you may begin the game with it on the battlefield.\nWhenever you tap a creature for mana, add an additional {G}.\n{6}{G}{G}: Put a +1/+1 counter on each creature you control.","Enchantment");
const sage=card("Gyre Sage","Evolve (Whenever a creature you control enters, if that creature has greater power or toughness than this creature, put a +1/+1 counter on this creature.)\n{T}: Add {G} for each +1/+1 counter on this creature.");
const finale=card("Finale of Devastation","Search your library and/or graveyard for a creature card with mana value X or less and put it onto the battlefield. If you search your library this way, shuffle. If X is 10 or more, creatures you control get +X/+X and gain haste until end of turn.","Sorcery","{X}{G}{G}");
const read=cards=>CS.comboEvidence(own,pool,cards,"Tyvar the Bellicose",["B","G"]);
const loop=(...cards)=>CS.untapLoop({cards:cards.map(c=>c.name)},new Map(cards.map(c=>[CS.nameKey(c.name),c])));
test("one pair with a nested extension, correct source tags, no finish, fresh after edits",()=>{
  const offer=read([gear,ley]).byKey[CS.nameKey(tribe.name)];
  const groups=CS.comboFamilies(offer.combos);
  assert.equal(groups.length,1);
  assert.deepEqual(groups[0].rows.map(c=>[c.id,CS.comboBracket(c.bracket).label,c.finish]),[
    ["305-2816","Oddball",false],["305-2816-3099","Exhibition",false]]);
  assert.equal(read([gear]).byKey[CS.nameKey(tribe.name)].combos.length,1);
  const d=read([gear,ley,tribe]);
  assert.equal(d.inDeck.length,2);assert.equal(d.finishes.inDeck.length,0);
  assert.equal(CS.deckBracket([gear,ley,tribe],d.inDeck).combos.length,1);
  const [base,alt]=groups[0].rows;
  assert.equal(CS.comboFamilies([base,{...alt,needs:["Haste Enabler"]}]).length,2);
  assert.equal(CS.comboFamilies([base,{...alt,cards:[gear.name,"Other","Third"]}]).length,2);
  for(const r of [base,alt])assert.equal(r.made,own.made);
});
test("historical ban and missing prerequisites never become deck rulings",()=>{
  const old=pool.combos.find(c=>c.id==="2498-4322");
  const cards=old.cards.map(name=>({name}));
  const view=CS.comboEvidence(null,{v:1,combos:[old]},cards,[],["W","U","B","R","G"]);
  assert.equal(view.historical.length,1);
  assert.equal(view.inDeck.length+view.finishes.inDeck.length,0);
  assert.equal(CS.deckCombos({v:1,combos:[old]},CS.deckNameSet(cards.slice(1)),["W","U","B","R","G"]).oneAway.length,0);
  for(const tag of ["B","?","constructor","",null])assert.equal(CS.comboBracketOf({bracket:tag,cards:["A","B"]}).n,null);
  for(const row of [old,{cards:["Solo"]},{cards:["A","a"]},{cards:["A","B"],needs:["Persist Creature"]},
    {cards:["Gravecrawler","Phyrexian Altar"],note:"You control another Zombie."}])assert.equal(CS.isTwoCardCombo(row),false);
});
test("fixed and conditional mana costs, different endpoints, strict negative controls",()=>{
  const other=card("Elvish Aberration","{T}: Add {G}{G}{G}.\nForestcycling {2} ({2}, Discard this card: Search your library for a Forest card, reveal it, put it into your hand, then shuffle.)");
  for(const creature of [tribe,other]) {
    const pair=loop(gear,creature), triple=loop(gear,creature,ley);
    assert.equal(pair.produced,3);assert.equal(pair.cost,3);assert.equal(pair.net,0);assert.equal(triple.net,1);
    assert.match(pair.setup,/Attach.*haste/);assert.match(pair.limit,/Only the equipped creature/);
    assert.ok(!report([creature,gear,finale]).paths.some(p=>p.id==="untap-overrun"));
    assert.ok(report([creature,gear,ley,finale]).paths.some(p=>p.id==="untap-overrun"));
  }
  assert.equal(loop(sage,gear).net,null);assert.match(loop(sage,gear).limit,/3 counters.*4 or more/);
  const attack=report([sage,gear,finale]).paths.find(p=>p.id==="untap-overrun");
  assert.ok(attack && attack.kind!=="win");
  assert.match(attack.need,/at least four.*precombat/);assert.match(attack.outcome,/blockers/);
  assert.match(attack.steps.at(-1).action,/two green.*10/);
  for(const text of ["{T}: Add {G}{G}.","{T}: Add {G}{G}{G}. Spend this mana only to cast Elf spells.",
    "{T}, Sacrifice this creature: Add {G}{G}{G}.","{T}: Add {G}{G}{G}.\nActivate only once each turn."])
    assert.equal(loop(gear,card("Control",text)),null);
  assert.equal(loop(gear,tribe,card("Other","Whenever you tap a land for mana, add an additional {G}.","Enchantment")),null);
  assert.equal(loop(tribe,card("Other",gear.oracle.replace("{3}","{4}"),gear.frontType)),null);
});
test("Wizards' five groups, dual faces, recent removals and permanent fast mana",()=>{
  const groups=CS.GC_GROUPS,names=Object.values(groups).flat();
  assert.deepEqual(Object.values(groups).map(v=>v.length),[17,15,11,12,4]);
  assert.equal(new Set(names).size,59);
  names.forEach(name=>assert.ok(CS.bracketFlags({name,gameChanger:false}).gc,name));
  assert.ok(CS.bracketFlags({name:"Tergrid, God of Fright // Tergrid's Lantern"}).gc);
  for(const name of ["Biorhythm","Coalition Victory","Consecrated Sphinx","Panoptic Mirror"])
    assert.equal(CS.bracketFlags({name,gameChanger:true}).gc,false,name);
  assert.equal(CS.bracketFlags({name:"Sol Ring"}).fast,false);
  assert.equal(CS.deckBracket(CS.GC_FAST.slice(0,4).map(name=>({name}))).n,5);
  assert.equal(CS.deckBracket(CS.GC_FAST.slice(0,3).map(name=>({name}))).n,4);
});
