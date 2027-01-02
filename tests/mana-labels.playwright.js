// Exercise both sides of the delayed community label request with real local data.
"use strict";
const assert = require("node:assert/strict");
const sample = require("./fixtures/yshtola-sample.json");
const [url, engine = "chromium"] = process.argv.slice(2);
// The compact fixture omits Scryfall's object type. Its absence disables label matching.
const cards = sample.data.map(c => ({...c, object: "card"}));
const incoming = cards.find(c => c.name === "Talisman of Dominance");
const list = sample.decklist.replace("1 " + incoming.name, "1 Island");
const [commander, ...library] = list.trim().split(/\r?\n/);
const views = [{id: incoming.id, name: incoming.name, num_decks: 30, potential_decks: 100, synergy: 0.1}];

async function run(browser) {
  const mobile = engine === "webkit";
  const context = await browser.newContext({
    viewport: mobile ? {width:390,height:844} : {width:1366,height:768},
    isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce", serviceWorkers: "block"
  });
  let resume;
  const held = new Promise(resolve => { resume = resolve; });
  let downloads = 0;
  const errors = [];
  await context.route("**/*", async route => {
    const req = route.request(), u = new URL(req.url());
    if (u.origin === new URL(url).origin) {
      if (u.pathname.endsWith("/data/community-resource-display.json")) {
        downloads++;
        await held;
      }
      return route.continue();
    }
    if (u.hostname === "api.scryfall.com") {
      if (u.pathname === "/cards/named") {
        const card = cards.find(c => c.name === u.searchParams.get("exact"));
        return card ? route.fulfill({json:card}) : route.fulfill({status:404,json:{}});
      }
      const ids = req.postDataJSON()?.identifiers;
      const data = ids ? ids.map(x => cards.find(c => x.id === c.id || x.name === c.name ||
        x.name === c.name.split(" // ")[0])).filter(Boolean) : [incoming];
      return route.fulfill({json:{data,has_more:false}});
    }
    if (u.hostname === "json.edhrec.com") return route.fulfill({json:{
      container:{json_dict:{cardlists:[{tag:"top",cardviews:views}]}}
    }});
    if (u.hostname === "iconick42.github.io") return route.fulfill({json:{}});
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(20000);
  const get = selector => page.locator(selector);
  const tap = selector => mobile ? get(selector).tap() : get(selector).click();
  const count = n => page.waitForFunction(n =>
    document.querySelector("#deckTotal")?.textContent.trim() === String(n), n);
  async function warning(scope) {
    const chip = scope.locator('[data-community-term="Mana Rock"]');
    await chip.waitFor();
    assert.equal(await chip.innerText(), "Mana Rock · Damage for Color");
    assert.match(await chip.getAttribute("aria-label"), /deals 1 damage to you/);
  }
  try {
    await page.goto(url);
    await get("#exportText").fill(["Commander",commander,"Deck",...library].join("\n"));
    await tap("#loadBtn");
    await count(100);
    await get("#planSkipBtn:visible, #stage .card:visible").first().waitFor();
    if (await get("#planSkipBtn").isVisible()) await tap("#planSkipBtn");
    const stage = get("#stage");
    await stage.getByRole("button",{name:"Inspect " + incoming.name,exact:true}).waitFor();
    assert.match(await stage.innerText(), /Mana · Damage for Color/);
    assert.equal(await stage.locator("[data-community-term]").count(), 0);
    resume();
    await warning(stage);
    await tap('#actions [data-choice="add"]');
    await count(101);
    await tap(mobile ? "#tabCut" : "#modeCut");
    await tap("#cutShowList");
    if (await get("#cutExpand").isVisible()) await tap("#cutExpand");
    const cut = get("#cutListView .cutideas li").filter({hasText:"Talisman of Hierarchy"}).first();
    await warning(cut);
    await count(101);
    assert.equal(downloads, 1);
    assert.deepEqual(errors, []);
    console.log(engine, "delayed Add and cached Cut warnings retained");
  } finally {
    resume();
    await context.close();
  }
}
(async () => {
  const browser = await require("playwright")[engine].launch();
  try { await run(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
