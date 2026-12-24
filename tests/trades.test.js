// Run with node --test tests/trades.test.js. Public rules and a stock player journey.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const CS = require("../core.js");
const oracle = require("./fixtures/tune-oracle.json");
const page = require("node:fs").readFileSync(require("node:path").join(__dirname, "../index.html"), "utf8");
const source = page.slice(page.indexOf("function explainPick("), page.indexOf("function fitDetails("));
const {readableCost, readableRules, playerCardText, abilityFacts, cardContextNotes, swapExplanation,
  playContext, comparisonAllowed, matchesTuneGoal, preservePlan} = new Function("CS", source +
  "\nreturn {readableCost, readableRules, playerCardText, abilityFacts, cardContextNotes, swapExplanation," +
  "playContext, comparisonAllowed, matchesTuneGoal, preservePlan}")(CS);
CS.setCardTags(require("../data/card_tags.json"));
const stock = require("./fixtures/manafold_precons_c80.json").decks.find(x => x.name === "Deadly Disguise").cards
  .map(({card,qty}) => ({...CS.slimCard({...card,power:oracle.power[card.name]}),copies:qty}));
const get = name => CS.slimCard(oracle.cards[name]);
const kaust = get("Kaust, Eyes of the Glade"), sidar = get("Sidar Kondo of Jamuraa");
const bestiary = get("Lifecrafter's Bestiary"), yarus = get("Yarus, Roar of the Old Gods");
const radagast = get("Radagast of Rhosgobel"), performer = get("Pyrotechnic Performer");
const whisperer = get("Beast Whisperer"), uprising = get("Garruk's Uprising");
const peaks = get("Sacred Peaks"), room = get("War Room"), bolt = get("Boltbender");
const gate = get("Unyielding Gatekeeper"), decimate = get("Decimate"), essence = get("Essence of Antiquity");
const swap = (live,out,add) => live.map(s => s.name === out.name ? add : s);
const context = playContext(stock,kaust);
const after = swap(stock,bestiary,yarus);
function trade(out,add,live=stock) {
  const result = swapExplanation({out,add,why:"same job: card draw. Stronger. Fewer links."},
    {reasons:["Most played"]}, null, live, kaust);
  const message = [result.lead, ...result.notes].join(" ");
  assert.doesNotMatch(message,/same job|stronger|most played|fewer links|[{}]/i);
  return message;
}

test("printed creatures, face-down modes and live counts use actual cards and copies",()=>{
  assert.equal(stock.reduce((n,s)=>n+s.copies,0),100);
  assert.deepEqual([context.creatures,context.large,context.largeDown,context.faceDown,context.unknown],[38,15,9,24,0]);
  assert.equal(playContext(after,kaust).creatures,39);
  assert.equal(playContext([{...whisperer,copies:3}],kaust,whisperer).creatures,2);
  assert.match(cardContextNotes(uprising,context).join(" "),/38 creature cards, 15 with printed power 4\+ \(9 can be cast face down\)/);
});

test("Bestiary's optional payment and upkeep vs haste, each player hit and death return",()=>{
  const m = trade(bestiary,yarus);
  for (const p of [/Scry 1/,/pay green/,/haste/,/one draw per player/i,/still be face down/,/face down under its owner's control/]) assert.match(m,p);
  assert.equal(comparisonAllowed(yarus,bestiary,context),true);
});

test("after choosing Yarus, protect the attack route against a discount and a damage payoff",()=>{
  const c=playContext(after,kaust);
  assert.equal(matchesTuneGoal(sidar,"ramp"),false);
  assert.equal(matchesTuneGoal(radagast,"ramp"),true);
  for (const add of [radagast,performer]) {
    assert.equal(comparisonAllowed(add,sidar,c),false);
    assert.match(trade(sidar,add,after),/flying or reach/);
    assert.match(trade(sidar,add,after),/After blocks/);
  }
  assert.match(trade(sidar,radagast,after),/first creature spell each turn.*produces no mana/);
  assert.match(trade(sidar,performer,after),/each opponent/);
  assert.equal(preservePlan({...sidar,name:"Different printing"},context),true);
  assert.equal(preservePlan(sidar,playContext(stock,whisperer)),false);
  assert.equal(preservePlan(sidar,playContext([kaust,sidar],kaust)),false);
  for (const n of ["Tetsuko Umezawa, Fugitive","Subira, Tulzidi Caravanner","Whispersilk Cloak","Swiftfoot Boots"])
    assert.equal(preservePlan(get(n),context),false,n);
});

test("fresh Draw and post-swap Draw do not treat casting as entry or power changes",()=>{
  for (const live of [stock,after]) {
    assert.equal(comparisonAllowed(uprising,whisperer,playContext(live,kaust)),false);
    const text = trade(whisperer,uprising,live);
    for (const p of [/every creature spell/,/trample/i,/Turning a creature face up is not an entry/,/already control/,/do not predict draws/]) assert.match(text,p);
  }
  const big={...performer,power:7,oracle:"Trample"};
  assert.equal(comparisonAllowed(uprising,whisperer,playContext([big,whisperer],big)),true);
  assert.equal(abilityFacts(get("Elemental Bond")).large,false);
  assert.equal(abilityFacts(get("Guardian Project")).cast,false);
  assert.equal(abilityFacts(get("Toski, Bearer of Secrets")).hit,false);
  assert.match(playerCardText(get("Welcoming Vampire")),/once each turn/);
});

test("utility-land draw is outside Draw and cannot silently trade away required colors",()=>{
  assert.equal(CS.buildRoles(room).draw,true);
  assert.equal(matchesTuneGoal(room,"draw"),false);
  assert.equal(matchesTuneGoal(whisperer,"draw"),true);
  assert.equal(comparisonAllowed(room,peaks,context),false);
  assert.equal(comparisonAllowed(get("Secluded Courtyard"),peaks,context),false);
  assert.equal(comparisonAllowed(get("Temple of Triumph"),peaks,context),true);
  const m=trade(peaks,room);
  for (const p of [/Mountain Plains/,/Enters tapped/,/red or white/,/colorless/,/3 life/]) assert.match(m,p);
  assert.match(cardContextNotes(room,playContext([], {...kaust,colorIdentity:["R","W"]})).join(" "),/2 life/);
});

test("redirection vs blink, then protection vs multi-target removal",()=>{
  const next=swap(stock,bolt,gate), c=playContext(next,kaust);
  assert.equal(comparisonAllowed(gate,bolt,context),true);
  const m = trade(bolt,gate);
  for (const p of [/returns tapped/,/controller gets a 2\/2/,/redirect several spells/]) assert.match(m,p);
  const t = trade(decimate,essence,next);
  for (const p of [/all four targets/i,/untap/,/hexproof/,/board wipe/]) assert.match(t,p);
  const profile = n=>({roleTargets:{removal:9},liveRoles:{removal:n}});
  assert.equal(comparisonAllowed(essence,decimate,c,profile(10)),true);
  assert.equal(comparisonAllowed(essence,decimate,c,profile(9)),false);
  assert.equal(abilityFacts(get("Assassin's Trophy")).four,false);
  assert.equal(abilityFacts(get("Sakura-Tribe Elder")).flash,false);
  assert.equal(abilityFacts(get("Herald's Horn")).flash,false);
});

test("conditional and unsupported Oracle text never borrows a similar card's claim",()=>{
  for(const [card,property] of [[sidar,"small"],[yarus,"hit"],[whisperer,"cast"],[uprising,"large"],[radagast,"flash"]]) {
    const narrower={...card,oracle:card.oracle.split("\n").map(line=>line+" This ability triggers only once each turn.").join("\n")};
    assert.equal(abilityFacts(narrower)[property],false);
  }
  for(const text of ["As an additional cost to cast this spell, discard a card.\nDraw two cards.",
    "Choose one or more.\n- Draw a card.\n- Exile target creature.",""]) {
    const other={...whisperer,oracle:text};
    assert.equal(playerCardText(other),"");
    assert.equal(swapExplanation({out:other,add:room,why:"stronger"},null,null,[],kaust).lead,"Review both cards before deciding.");
  }
  assert.equal(playerCardText(get("Shadow Kin")),"");
});

test("the same words are used in explanations, accessible costs and rules",()=>{
  assert.equal(readableCost("{3}"),"3 mana");
  assert.equal(readableCost("{2}{R}{G}"),"2 generic + red + green");
  assert.equal(readableCost("{3}{W/U}{W/U}"),"3 generic + (white or blue) + (white or blue)");
  assert.equal(readableCost("{U/P}"),"blue or 2 life");
  assert.equal(readableCost("{1}{R} // {3}{U}"),"1 generic + red // 3 generic + blue");
  assert.equal(readableRules("{T}: Add {G} or {W}."),"tap: Add green or white.");
});

test("long rules retain required costs and attack timing",()=>{
  const turn=stock.find(c=>c.name==="Showstopping Surprise");
  const pump=stock.find(c=>c.name==="Duskana, the Rage Mother");
  const shield=get("The Needs of the Many");
  assert.match(playerCardText(turn),/each other creature/);
  assert.match(playerCardText(shield),/Sacrifice a creature to cast/);
  assert.match(trade(turn,shield),/outside combat.*also hits your other creatures/);
  assert.match(playerCardText(pump),/base 2\/2/);
  assert.match(cardContextNotes(pump,context).join(" "),/before blocks/);
  assert.equal(preservePlan(pump,context),true);
  assert.equal(preservePlan(pump,playContext([pump,kaust],kaust)),false);
  assert.equal(preservePlan({...pump,oracle:pump.oracle.split("\n")[0]},context),false);
  assert.match(playerCardText(get("Hit It!")),/tapped/);
  assert.match(playerCardText(get("Planet Killer")),/Must attack/);
  assert.match(playerCardText(get("Kozilek, the Broken Reality")),/On cast.*two players.*manifest/);
  assert.match(cardContextNotes(get("Panoptic Projektor"),context).join(" "),/combat damage trigger is separate/);
  assert.equal(preservePlan(stock.find(c=>c.name==="Trail of Mystery"),context),true);
  assert.equal(comparisonAllowed(uprising,get("Toski, Bearer of Secrets"),context),false);
});
// Display fixtures only. No effect on recommendation eligibility.
const {tradePreview}=new Function("CS",source+"\nreturn {tradePreview};")(CS);
function highlight(oracle,extra={}) {
  const card={oracle,frontType:"Instant",...extra};
  return tradePreview(card,playerCardText(card));
}
test("Tune compares full modes and casting conditions without repeating Oracle paragraphs",()=>{
  const modal="Choose one —\n• Destroy target artifact.\n• Target attacking creature gets +2/+2 until end of turn.";
  assert.equal(highlight(modal),"Destroy an artifact or give an attacker +2/+2 this turn.");
  assert.match(highlight(modal.replace("attacking","blocking").replace("2/+2","3/+1")),/blocker \+3\/\+1/);
  assert.equal(highlight(modal.replace("attacking","tapped")),"");
  assert.equal(highlight(modal+"\n• Draw a card."),"");
  assert.match(highlight("Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle."),/controller can fetch a tapped basic/);
  assert.match(highlight("Exile target creature. Its controller gains life equal to its power."),/life equal to its power/);
  const free="If you control a commander, you may cast this spell without paying its mana cost.\nCreatures you control gain indestructible until end of turn.";
  assert.match(highlight(free),/indestructible this turn.*if you control a commander/);
  assert.equal(highlight(free.replace("a commander","an artifact")),"");
  assert.equal(highlight(free+"\nSacrifice those creatures."),"");
  assert.match(highlight("Each player chooses a creature or planeswalker they control, then sacrifices the rest. Players can't cast creature or planeswalker spells until the end of your next turn."),/sacrifices.*through your next turn/);
  assert.equal(highlight("Each player chooses a creature or planeswalker they control, then sacrifices the rest."),"");
  const will="Choose one. If you control a commander as you cast this spell, you may choose both instead.\n• Creatures you control gain flying, vigilance, and double strike until end of turn.\n• Creatures you control gain lifelink, indestructible, and protection from each color until end of turn.";
  assert.match(highlight(will),/flying and double strike or indestructible.*both if you control a commander as you cast it/);
  assert.equal(highlight(will.replace("as you cast","when you copy")),"");
});
test("Tune distinguishes base stats from boosts and withholds unsupported effects",()=>{
  const repeat="Changeling (This card is every creature type.)\n{X}: Until end of turn, creatures you control have base power and toughness X/X and gain all creature types.";
  assert.match(highlight(repeat),/Pay X.*base power and toughness.*repeat/);
  for(const other of [repeat.replace("{X}","{X}, {T}"),repeat.replace("base power and toughness X/X","+X/+X"),
      repeat+"\nActivate only once each turn.","Sacrifice a creature: Draw two cards.","Destroy target artifact unless its controller pays {2}.",""]) {
    assert.equal(highlight(other),"");
  }
  assert.equal(highlight("Destroy target artifact.",{faces:[{},{}]}),"");
  assert.equal(highlight("Counter target noncreature spell."),"Counter a noncreature spell.");
  assert.equal(highlight("Destroy target artifact or enchantment."),"Destroy an artifact or enchantment.");
});
