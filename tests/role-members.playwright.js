// node tests/role-members.playwright.js URL chromium|webkit
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {chromium, webkit} = require("playwright");

const mountain = require("./fixtures/scryfall_deck.json").data.find(card => card.name === "Mountain");
function fixture(number, name, type_line, oracle_text, withArt = true) {
  const id = "00000000-0000-4000-8000-" + String(number).padStart(12, "0");
  return {
    id, oracle_id: id, set: "tst", collector_number: String(number), layout: "normal",
    name, type_line, oracle_text, cmc: 2, mana_cost: "{2}", color_identity: [],
    legalities: {commander: "legal"}, prices: {usd: "0.25"},
    ...(withArt ? {image_uris: {normal: "https://cards.scryfall.io/normal/" + id + ".jpg"}} : {})
  };
}
const commander = {...fixture(1, "Fixture Quartermaster, Keeper of the Long Supply Route",
  "Legendary Creature — Human", "Draw two cards."), mana_cost: "{1}{R}", color_identity: ["R"]};
const repeat = fixture(2, "Fixture Repeatable Supply", "Artifact",
  "{T}: Add {C}.\nA deck can have any number of cards named Fixture Repeatable Supply.", false);
const land = fixture(3, "Fixture Survey Station", "Land", "{T}: Add {C}.\n{2}, {T}: Draw a card.");
const wipe = fixture(4, "Fixture Conditional Sweep", "Sorcery", "Destroy all tapped creatures. Destroy target artifact.");
const removal = fixture(5, "Fixture Direct Answer", "Instant", "Destroy target artifact.");
const incoming = fixture(6, "Fixture Additional Draw", "Sorcery", "Draw two cards.");
const outgoing = fixture(7, "Fixture Original Draw", "Sorcery", "Draw a card.");
const unverifiedWipe = {
  ...fixture(12, "Ajani, Nacatl Pariah // Ajani, Nacatl Avenger", "Legendary Creature — Cat Warrior",
    "Each opponent chooses an artifact, a creature, an enchantment, and a planeswalker from among the nonland permanents they control, then sacrifices the rest."),
  oracle_id: "2588f348-d7a3-46c8-9ace-dca53ed5ef99",
  layout: "transform", color_identity: ["R", "W"]
};
const boros = {...commander, color_identity: ["R", "W"]};
const rocks = [8, 9, 10, 11].map(n => fixture(n, "Fixture Supply Rock " + n, "Artifact", "{T}: Add {C}."));
const discoveries = require("./fixtures/scryfall_recs.json").data;
const answers = require("./fixtures/scryfall_search_removal.json").data;
const feed = {
  removal: {tag: "removal", label: "Removal", card: answers.find(c => c.name === "Abrade")},
  ramp: {tag: "ramp", label: "Ramp", card: discoveries.find(c => c.name === "Arcane Signet")},
  draw: {tag: "draw", label: "Draw / Access", card: discoveries.find(c => c.name === "Idol of Oblivion")},
  wipes: {tag: "board-wipe", label: "Board Wipes", card: answers.find(c => c.name === "Blasphemous Act")}
};
const extraRemoval = ["Chaos Warp", "Lightning Bolt", "Untimely Malfunction", "Meteor Golem", "Grapeshot"]
  .map(name => answers.find(c => c.name === name));
const cards = [mountain, commander, repeat, land, wipe, removal, incoming, outgoing, unverifiedWipe, ...rocks,
  ...Object.values(feed).map(item => item.card), ...extraRemoval];
const fullDeck = [
  "Commander", "1 " + commander.name, "", "Deck", "89 Mountain", "2 " + repeat.name,
  ...[land, wipe, removal, outgoing, ...rocks].map(card => "1 " + card.name)
].join("\n");
const overfullDeck = fullDeck.replace("89 Mountain", "90 Mountain") + "\n" + extraRemoval.map(card => "1 " + card.name).join("\n");
const knownRamp = [[repeat.name, 2], ...rocks.map(card => [card.name, 1])];
const knownDraw = [[commander.name, 1, true], [outgoing.name, 1]];
const swappedDraw = [[commander.name, 1, true], [incoming.name, 1]];
const baseline = {ramp: knownRamp, draw: knownDraw, wipes: [[wipe.name, 1]], removal: [[removal.name, 1]]};
const art = '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"><rect width="488" height="680" fill="#515168"/></svg>';

async function run(browser, url, width, height, engine, caseName) {
  const mobile = width < 900;
  const ctx = await browser.newContext({
    viewport: {width, height}, hasTouch: mobile, isMobile: mobile, reducedMotion: "reduce",
    colorScheme: width === 390 || !mobile ? "light" : "dark", serviceWorkers: "block"
  });
  await ctx.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    value: {writeText: async text => { window.copied = text; }}
  }));
  // Bounded trace for the three synthetic art controls only. Never print it
  // unless the positive readiness or decode assertion fails.
  const artControlIds = [commander.id, rocks[0].id, rocks[1].id];
  const artEvents = new Map();
  function recordArt(raw, event) {
    const u = new URL(raw);
    const id = /^\/(?:normal|small|large)\/([0-9a-f-]{36})\.jpg$/.exec(u.pathname)?.[1];
    if (u.hostname !== "cards.scryfall.io" || !artControlIds.includes(id)) return;
    const events = artEvents.get(id) || [];
    if (events.length >= 40) events.shift();
    events.push({t: Date.now(), path: u.pathname, ...event});
    artEvents.set(id, events);
  }
  const searches = new Set();
  const catalog = ["wipe-tag", "cut-role-wipe-tag"].includes(caseName) ? cards.map(card => card === commander ? boros : card) : cards;
  const byName = (card, name) => card.name === name || card.name.split(" // ")[0] === name;
  let releaseRemoval;
  const removalResponse = !mobile && caseName === "complete" ? new Promise(resolve => { releaseRemoval = resolve; }) : null;
  await ctx.route("**/*", async route => {
    const req = route.request();
    const target = new URL(req.url());
    if (target.origin === url.origin) return route.continue();
    if (target.hostname === "cards.scryfall.io") {
      if (target.pathname.includes(rocks[0].id)) {
        recordArt(req.url(), {event: "intentional-abort"});
        return route.abort();
      }
      recordArt(req.url(), {event: "fixture-fulfill", mime: "image/svg+xml", bytes: Buffer.byteLength(art)});
      return route.fulfill({contentType: "image/svg+xml", body: art});
    }
    if (target.hostname === "iconick42.github.io") return route.fulfill({json: {}});
    if (target.hostname === "json.edhrec.com") {
      const cardviews = [{id: incoming.id, name: incoming.name, num_decks: 30, potential_decks: 100, synergy: 0.1}];
      return route.fulfill({json: {container: {json_dict: {cardlists: [{tag: "top", cardviews}]}}}});
    }
    if (target.hostname !== "api.scryfall.com") return route.abort();
    if (target.pathname === "/cards/named") {
      const card = catalog.find(c => byName(c, target.searchParams.get("exact")));
      return card ? route.fulfill({json: card}) : route.fulfill({status: 404, json: {}});
    }
    const ids = req.postDataJSON()?.identifiers;
    const tag = target.searchParams.get("q")?.match(/\botag:([\w-]+)/)?.[1];
    const role = Object.values(feed).find(item => item.tag === tag);
    if (role) {
      searches.add(tag);
      if (caseName === "source-off" && tag === "removal") return route.abort();
      if (tag === "removal" && removalResponse) await removalResponse;
      return route.fulfill({json: {data: [role.card], has_more: false}});
    }
    const data = ids ? ids.map(x => catalog.find(c => x.id === c.id || byName(c, x.name) ||
      (x.set === c.set && x.collector_number === c.collector_number))).filter(Boolean) : [incoming];
    return route.fulfill({json: {data, has_more: false}});
  });

  const p = await ctx.newPage();
  p.on("request", request => recordArt(request.url(), {event: "request", resourceType: request.resourceType()}));
  p.on("response", response => recordArt(response.url(), {event: "response", status: response.status(), mime: response.headers()["content-type"] || null}));
  p.on("requestfinished", request => recordArt(request.url(), {event: "finished"}));
  p.on("requestfailed", request => {
    const failure = request.failure()?.errorText || "unknown";
    recordArt(request.url(), {event: "failed", reason: /^[A-Za-z0-9_:-]+$/.test(failure) ? failure : "other"});
  });
  const errors = [];
  p.on("pageerror", error => errors.push(error.message));
  p.setDefaultTimeout(9000);
  const tap = selector => {
    const node = typeof selector === "string" ? p.locator(selector) : selector;
    return mobile ? node.tap() : node.click();
  };
  const mode = name => tap((mobile ? "#tab" : "#mode") + name);
  const guide = "#deckRoles";
  const strip = "#stripMeters";
  const discovery = "#pileSheet";
  const rail = "#glowLists";
  const dialog = p.locator("#roleMembers");
  const close = p.locator("#roleMembersClose");
  const count = (surface, role) => p.locator(surface + ' [data-role-count="' + role + '"]');
  const total = n => p.waitForFunction(n => document.querySelector("#deckTotal")?.textContent.trim() === String(n), n);
  const storage = () => p.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("cs:")).sort());
  const backToIdeas = p.locator((mobile ? '#quickLists [data-feature="best"]' : "#clearBrowseList"));
  async function checkFocus(node, timeout) {
    // Resolve the control and its focus together. Rendering can replace a focused node.
    await node.and(p.locator(":focus")).waitFor({timeout});
  }
  async function screenshot(label) {
    if (process.env.SCREENSHOT_DIR) {
      await p.screenshot({path: path.join(process.env.SCREENSHOT_DIR, [engine, width, label].join("-") + ".png")});
    }
  }
  async function layout(surface) {
    const metrics = await p.locator(surface).evaluate(el => {
      const r = el.getBoundingClientRect();
      const targets = Array.from(el.querySelectorAll(".role-count, #roleMembersClose, #roleMembersFind, #roleMemberList button"))
        .map(item => [item.getBoundingClientRect().width, item.getBoundingClientRect().height]);
      const namesFit = Array.from(el.querySelectorAll(".role-member-name")).every(name =>
        name.scrollWidth <= name.clientWidth + 1);
      return {left: r.left, right: r.right, width: innerWidth, page: document.documentElement.scrollWidth,
        client: el.clientWidth, scroll: el.scrollWidth, targets, namesFit};
    });
    assert.ok(metrics.left >= -1 && metrics.right <= width + 1 && metrics.page <= metrics.width &&
      metrics.scroll <= metrics.client + 1 && metrics.targets.every(([w,h]) => w >= 44 && h >= 44) && metrics.namesFit,
    surface + " size/overflow " + JSON.stringify(metrics));
  }
  async function list(surface, role, expected, options = {}) {
    const trigger = count(surface, role);
    const displayed = Number((await trigger.locator(".num, b").innerText()).split("/")[0]);
    assert.equal(displayed, expected.reduce((n, [,copies]) => n + copies, 0), surface + " " + role);
    if (options.keyboard) {
      await trigger.focus();
      await p.keyboard.press("Enter");
    } else await tap(trigger);
    await dialog.waitFor();
    await checkFocus(close);
    const rows = await dialog.locator("#roleMemberList li").evaluateAll(items => items.map(row => {
      const meta = row.querySelector("small").textContent;
      return [row.querySelector(".role-member-name").textContent, Number(/×(\d+)/.exec(meta)[1]), meta.includes("Commander")];
    }));
    const byName = rows => rows.sort((a, b) => a[0].localeCompare(b[0]));
    assert.deepEqual(byName(rows), byName(expected.map(([name, copies, cmd]) => [name, copies, !!cmd])));
    await layout("#roleMembers");
    if (options.art) {
      const tile = name => dialog.locator("#roleMemberList li").filter({hasText: name});
      const image = tile(options.art).locator("img");
      const expected = cards.find(card => card.name === options.art)?.id;
      assert.ok(expected === commander.id || expected === rocks[1].id, "Only positive art controls use image readiness");
      const expectedPath = "/small/" + expected + ".jpg";
      let handle, before = null, phase = "readiness";
      async function snapshot() {
        if (!handle) return {handleUnavailable: true};
        return handle.evaluate((img, controlIds) => {
          const source = raw => {
            if (!raw) return null;
            const u = new URL(raw, document.baseURI);
            const id = /^\/(?:normal|small|large)\/([0-9a-f-]{36})\.jpg$/.exec(u.pathname)?.[1];
            return u.hostname === "cards.scryfall.io" && controlIds.includes(id) ? u.pathname : "unexpected-source";
          };
          const rect = node => {
            if (!node) return null;
            const r = node.getBoundingClientRect();
            return {x: r.x, y: r.y, width: r.width, height: r.height};
          };
          const modal = img.closest("dialog"), bounds = rect(img), dialogBounds = rect(modal);
          return {t: Date.now(), src: source(img.getAttribute("src")), currentSrc: source(img.currentSrc),
            connected: img.isConnected, complete: img.complete, loading: img.loading, decoding: img.decoding,
            naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, bounds, dialogBounds,
            viewport: {width: innerWidth, height: innerHeight},
            dialog: modal ? {open: modal.open, scrollTop: modal.scrollTop, clientHeight: modal.clientHeight, scrollHeight: modal.scrollHeight} : null};
        }, artControlIds).catch(() => ({captureFailed: true}));
      }
      try {
        await image.and(p.locator('img[src*="/small/"]')).waitFor();
        await image.scrollIntoViewIfNeeded(); // Keep native lazy loading; do not request or force the image.
        handle = await image.elementHandle();
        assert.ok(handle, "Positive thumbnail exists");
        before = await snapshot();
        await p.waitForFunction(({img, expectedPath}) => {
          const correct = raw => {
            if (!raw) return false;
            const u = new URL(raw, document.baseURI);
            return u.protocol === "https:" && u.hostname === "cards.scryfall.io" && u.pathname === expectedPath;
          };
          return img.isConnected && correct(img.getAttribute("src")) && correct(img.currentSrc) &&
            img.complete && img.naturalWidth > 0 && img.naturalHeight > 0;
        }, {img: handle, expectedPath}, {timeout: 9000});
        phase = "decode";
        before = await snapshot();
        assert.equal(await handle.evaluate(async (img, expectedPath) => {
          await img.decode(); // Retain the actual decode check, once, on the ready positive thumbnail.
          const correct = raw => {
            if (!raw) return false;
            const u = new URL(raw, document.baseURI);
            return u.protocol === "https:" && u.hostname === "cards.scryfall.io" && u.pathname === expectedPath;
          };
          return img.isConnected && correct(img.getAttribute("src")) && correct(img.currentSrc) &&
            img.complete && img.naturalWidth > 0 && img.naturalHeight > 0;
        }, expectedPath), true);
      } catch (error) {
        console.error(phase === "readiness" ? "ROLE_MEMBER_IMAGE_READINESS_FAILURE" : "ROLE_MEMBER_IMAGE_DECODE_FAILURE", JSON.stringify({
          engine, width, height, caseName, role, expectedArtId: expected, image: {before, after: await snapshot()},
          expectedRequests: artEvents.get(expected) || [], intentionalAbortRequests: artEvents.get(rocks[0].id) || []}));
        throw error;
      } finally {
        if (handle) await handle.dispose();
      }
      if (role === "ramp") {
        await tile(rocks[0].name).getByText("No image", {exact: true}).waitFor();
        await tile(repeat.name).getByText("No image", {exact: true}).waitFor();
      }
    }
    if (options.inspect) {
      const card = dialog.getByRole("button", {name: "Inspect " + options.inspect.name + ", 2 copies", exact: true});
      if (options.keyboard) await card.press("Space");
      else await tap(card);
      await p.locator("#cardView[open]").waitFor();
      assert.equal(await p.locator("#cardViewName").innerText(), options.inspect.name);
      assert.equal(await p.locator("#cardView .effect-details").evaluate(el => el.open), true);
      assert.match(await p.locator("#cardView .effect-note").innerText(), /Add/);
      await tap("#cardViewClose");
      await checkFocus(card);
    }
    if (role === "wipes" && expected.length) assert.match(await dialog.innerText(), /include conditional effects/);
    if (!expected.length) assert.match(await dialog.innerText(), /No cards are counted for this role/);
    if (options.incomplete) assert.match(await dialog.innerText(), /Some cards in your list are unavailable/);
    if (options.screen) await screenshot(options.screen);
    if (surface === strip && await p.locator("body:is(.tab-cut,.tab-tune)").count()) {
      assert.equal(await p.locator("#roleMembersFind").count(), 0);
    }
    if (options.find) {
      await tap("#roleMembersFind");
      assert.equal(await p.locator(discovery).isVisible(), false);
      assert.match(await p.locator("#lookingAt").innerText(), /^Ramp/);
    } else {
      if (options.keyboard) await p.keyboard.press("Escape");
      else await tap(close);
      await dialog.waitFor({state: "hidden"});
      await checkFocus(trigger);
    }
  }
  async function openGuide() {
    if (mobile) await mode("Deck");
    await tap("#sideTabDeck");
    // Role guide is unfiltered; Gallery/List intentionally preserves a Deck search.
    const search = p.locator("#deckSearch");
    if (await search.inputValue()) await search.fill("");
    if (await p.locator("#deckEditor").isVisible()) await tap("#cardsGalleryBtn");
    await p.locator(guide).waitFor();
  }

  async function openAnalysis() {
    if (mobile) await mode("Deck");
    await tap('[data-side="analysis"]');
    await p.locator("#roleRows").waitFor();
  }

  async function cutRoleReview() {
    const capture = process.env.CUT_ROLE_BASELINE;
    const expected = {
      removal: [removal, ...extraRemoval].map(card => card.name),
      ramp: knownRamp.map(([name]) => name),
      draw: knownDraw.map(([name]) => name),
      wipes: [wipe.name]
    };
    const queue = async () => {
      const expand = p.locator("#cutExpand").filter({hasText: /^Show all/});
      if (await expand.isVisible()) await tap(expand);
      return p.locator("#cutListView .cut-info").evaluateAll(rows => rows.map(row => [
        row.querySelector("strong").textContent,
        row.querySelector(".why")?.textContent || ""
      ]));
    };
    const current = () => p.locator("#stage .cardname").textContent();
    const review = () => tap("#sideTabPicks");
    const openList = () => tap("#cutShowList");
    const select = async (role, keyboard = false) => {
      const meter = count(strip, role);
      if (keyboard) {
        await meter.focus();
        await p.keyboard.press("Enter");
      } else await tap(meter);
    };
    await mode("Add");
    await p.locator("#stage .card").waitFor();
    await tap('#actions [data-choice="maybe"]');
    await total(106);
    await mode("Cut");
    await p.locator("#stage .card").waitFor();
    const beforeNavigation = await storage();
    if (capture && !mobile) {
      assert.equal(await count(strip, "removal").isVisible(), false);
      await openGuide();
      await tap(count(guide, "removal"));
    } else await select("removal", !mobile);
    if (capture) {
      await dialog.waitFor();
      await screenshot("baseline-cut-contributors");
      await tap(close);
      await openGuide();
      await p.locator("#cutShowList:visible").waitFor();
      await p.locator("#changeCards .Maybe:visible").waitFor();
      await p.locator("#cutShowList").scrollIntoViewIfNeeded();
      await screenshot("baseline-deck-competing-reviews");
    } else {
      await p.locator("#cutRoleClear").and(p.locator(":focus")).waitFor();
      assert.equal(await dialog.isVisible(), false);
      assert.equal(await count(strip, "removal").getAttribute("aria-pressed"), "true");
      if (!mobile) assert.equal(await p.locator("#stripCount").isVisible(), false);
      await p.keyboard.press("Enter");
      await p.locator("#stage:focus").waitFor();
    }
    await openList();
    const unfiltered = await queue();
    assert.ok(unfiltered.length > 6 && unfiltered.some(([name]) => !expected.removal.includes(name)));
    assert.ok(unfiltered.filter(([name]) => expected.removal.includes(name)).length > 1);
    const baselineFile = process.env.CUT_ROLE_QUEUE_DIR && path.join(process.env.CUT_ROLE_QUEUE_DIR, engine + "-" + width + ".json");
    if (capture) {
      fs.writeFileSync(baselineFile, JSON.stringify(unfiltered, null, 2) + "\n", {flag: "wx"});
      console.log("REPRODUCED", engine, width, "Cut contributor dialog and competing Deck reviews", JSON.stringify(unfiltered));
      return;
    }
    if (baselineFile) assert.deepEqual(unfiltered, JSON.parse(fs.readFileSync(baselineFile, "utf8")));
    await tap("#cutShowSwipe");
    assert.equal(await current(), unfiltered[0][0]);
    for (const role of Object.keys(expected)) {
      await select(role);
      const scoped = unfiltered.filter(([name]) => expected[role].includes(name));
      if (scoped.length) assert.equal(await current(), scoped[0][0]);
      else {
        assert.match(await p.locator("#stage").innerText(), /No eligible cuts/);
        assert.equal(await p.locator('#actions [data-choice="skip"]').isEnabled(), false);
      }
      await openList();
      assert.deepEqual(await queue(), scoped, role + " is a stable subsequence with the same reasons");
      await tap("#cutShowSwipe");
    }
    await select("removal");
    await screenshot("cut-role-card");
    await openList();
    await screenshot("cut-role-list");
    await tap("#cutRoleClear");
    assert.deepEqual(await queue(), unfiltered);
    await tap("#cutShowSwipe");
    await openGuide();
    assert.equal(await p.locator("#cutShowList").isVisible(), !mobile);
    assert.equal(await p.locator("#changeCards").isVisible(), false);
    assert.equal(await p.locator("#suggestedCuts").isVisible(), false);
    await review();
    await p.locator("#suggestedCuts .glow-card").waitFor();
    assert.match(await p.locator("#suggestedCuts").innerText(), /6 cards to cut/);
    assert.equal(await p.locator("#segCuts").textContent(), "0");
    assert.equal(await p.locator("#segMaybe").textContent(), "1");
    await screenshot("deck-changes-suggested");
    await tap("#suggestedCuts .glow-card");
    assert.equal(await current(), unfiltered[0][0]);
    assert.deepEqual(await storage(), beforeNavigation);
    await select("removal");
    const cut = await current();
    await tap('#actions [data-choice="skip"]');
    await total(105);
    await openList();
    assert.deepEqual(await queue(), unfiltered.filter(([name]) => name !== cut && expected.removal.includes(name)));
    await tap("#cutShowSwipe");
    if (mobile) await mode("Deck");
    await review();
    await tap('#listSeg [data-list="cuts"]');
    await p.locator("#cutsList").getByText(cut, {exact: true}).waitFor();
    assert.match(await p.locator("#suggestedCuts").innerText(), /5 cards to cut/);
    assert.equal(await p.locator("#segCuts").textContent(), "1");
    await screenshot("deck-changes-applied");
    if (!mobile) await mode("Add");
    await mode("Cut");
    await tap("#undoBtn");
    await total(106);
    assert.equal(await p.locator("#cutRoleClear").isVisible(), false);
    await openList();
    assert.deepEqual(await queue(), unfiltered);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await layout(strip);
    if (width !== 390 && mobile) return;

    // The meter in List opens the card without skipping it.
    await select("removal");
    assert.equal(await p.locator("#cutListView").isVisible(), false);
    const deferred = await current();
    await tap('#actions [data-choice="maybe"]');
    assert.notEqual(await current(), deferred);
    assert.equal(await count(strip, "removal").locator(".num").textContent(), "6/8");
    await select("ramp");
    await openList();
    assert.deepEqual(await queue(), unfiltered.filter(([name]) => expected.ramp.includes(name)));
    assert.equal(await p.locator("#cutListView .cut-later").count(), 0);
    await select("removal");
    await openList();
    assert.deepEqual(await queue(), unfiltered.filter(([name]) => expected.removal.includes(name) && name !== deferred));
    await tap(p.locator("#cutListView .cut-later summary"));
    await p.locator("#cutListView").getByRole("button", {name: "Review " + deferred, exact: true}).waitFor();
    await tap("#cutShowSwipe");
    const kept = await current();
    await tap('#actions [data-choice="add"]');
    assert.notEqual(await current(), kept);
    await openList();
    assert.ok(!(await queue()).some(([name]) => name === kept));
    await tap("#cutShowSwipe");
    await tap("#undoBtn");
    assert.equal(await current(), kept);
    await tap("#undoBtn");
    assert.equal(await current(), deferred);

    await select("wipes");
    assert.equal(await current(), wipe.name);
    await openGuide();
    await tap(p.locator("#deckRoles .role-slots").getByRole("button", {name: wipe.name, exact: true}));
    await tap("#cardViewActions .pin-action");
    await p.locator("#cardView").waitFor({state: "hidden"});
    await mode("Cut");
    await select("wipes");
    assert.match(await p.locator("#stage").innerText(), /No eligible cuts for this role/);
    assert.equal(await count(strip, "wipes").locator(".num").textContent(), "1/3");
    assert.equal(await p.locator('#actions [data-choice="skip"]').isEnabled(), false);
    await openList();
    assert.deepEqual(await queue(), []);
    await tap("#cutRoleClear");
    assert.deepEqual(await queue(), unfiltered.filter(([name]) => name !== wipe.name));

    if (mobile) await mode("Deck");
    await review();
    await tap('#listSeg [data-list="maybe"]');
    await tap("#maybeList .toadd");
    await total(107);
    await tap('#listSeg [data-list="add"]');
    assert.equal(await p.locator("#segAdd").textContent(), "1");
    assert.equal(await p.locator("#segMaybe").textContent(), "0");
    assert.equal(await p.locator("#segCuts").textContent(), "0");
    assert.match(await p.locator("#suggestedCuts").innerText(), /7 cards to cut/);
    await tap("#addedList .rowbtn");
    await total(106);

    await mode("Cut");
    await select("draw");
    await tap("#deckBtn");
    await tap("#newDeckSheetBtn");
    await p.locator("#exportText").fill("Commander\n1 " + commander.name + "\nDeck\n98 Mountain");
    await tap("#loadBtn");
    await p.locator("#planSkipBtn:visible, #stage .card:visible").first().waitFor();
    if (await p.locator("#planSkipBtn").isVisible()) await tap("#planSkipBtn");
    await total(99);
    await mode("Cut");
    assert.equal(await p.locator("#cutRoleClear").isVisible(), false);
    await select("wipes");
    assert.equal(await count(strip, "wipes").locator(".num").textContent(), "0/3");
    assert.match(await p.locator("#stage").innerText(), /Add 1 to reach 100 cards/);
    assert.equal(await p.locator('#actions [data-choice="skip"]').isEnabled(), false);
    await tap("#deckBtn");
    await tap(p.locator("#otherDecks button").filter({hasText: commander.name}).first());
    await total(106);
    await mode("Cut");
    assert.equal(await p.locator("#cutRoleClear").isVisible(), false);
    await openList();
    assert.deepEqual(await queue(), unfiltered.filter(([name]) => name !== wipe.name));
  }

  async function cutRoleEdges() {
    await mode("Cut");
    await p.locator("#stage .card").waitFor();
    const role = caseName === "cut-role-mismatch" ? "removal" : "wipes";
    const meter = count(strip, role);
    await tap(meter);
    assert.equal(await meter.getAttribute("aria-pressed"), "true");
    if (caseName === "cut-role-wipe-tag") {
      assert.equal(await p.locator("#cutRoleLabel").textContent(), "Wipe tags");
      assert.equal(await p.locator("#stage .cardname").textContent(), unverifiedWipe.name);
      await tap("#cutShowList");
      assert.deepEqual(await p.locator("#cutListView .cut-info strong").allTextContents(), [unverifiedWipe.name]);
    } else {
      assert.match(await p.locator("#stage").innerText(), caseName === "cut-role-mismatch" ?
        /Cards behind this count are unavailable/ : /No eligible cuts for this role/);
      assert.equal(await p.locator('#actions [data-choice="skip"]').isEnabled(), false);
      await tap("#cutShowList");
      assert.equal(await p.locator("#cutListView li").count(), 0);
    }
    await screenshot(caseName);
    await tap("#cutRoleClear");
    assert.ok(await p.locator("#cutListView .cut-info").count());
    await total(caseName === "cut-role-empty" ? 105 : 106);
  }

  async function tuneGoals() {
    await mode("Tune");
    const sheet = p.locator("#filterSheet");
    const filters = p.locator("#tuneView .round-restart");
    const roleGroup = sheet.getByRole("group", {name: "Swap Goal", exact: true});
    const draw = roleGroup.getByRole("button", {name: "Draw / Access", exact: true});
    const removal = roleGroup.getByRole("button", {name: "Removal", exact: true});
    const any = roleGroup.getByRole("button", {name: "Any Role", exact: true});
    const saved = await storage();
    assert.equal(await p.getByRole("group", {name: "Swap Goal", exact: true}).count(), 0);
    await tap(filters);
    if (mobile) await tap(draw);
    else await draw.press("Enter");
    assert.equal(await draw.getAttribute("aria-pressed"), "true");
    await tap("#filterDone");
    await checkFocus(p.locator("#tuneView"));
    assert.match(await p.locator("#tuneView").innerText(), /\bDraw\b/, "Tune names the active goal in the result");
    await tap(filters);
    assert.equal(await draw.getAttribute("aria-pressed"), "true");
    await tap(removal);
    assert.equal(await removal.getAttribute("aria-pressed"), "true");
    await tap("#filterDone");
    assert.equal(await p.locator("#tuneView .tune-in").getByText(incoming.name, {exact: true}).count(), 0);
    if (caseName === "source-off") {
      assert.match(await p.locator("#tuneView [role=status]").innerText(), /match|load|swap checks/i);
      assert.equal(await p.locator("#tuneView .tune-swap").count(), 0);
    }
    await tap(filters);
    await tap(any);
    assert.equal(await any.getAttribute("aria-pressed"), "true");
    await tap("#filterDone");
    assert.equal(await p.locator("#roleMembers[open], #pileSheet[open], #filterSheet[open]").count(), 0);
    assert.equal(await p.locator("body.tab-tune").count(), 1);
    assert.deepEqual(await storage(), saved);
    await total(100);
  }

  async function copyDeck() {
    if (mobile) await mode("Deck");
    await tap("#sideTabDeck");
    await p.evaluate(() => { window.copied = null; });
    await tap("#copyDeckBtn");
    await p.waitForFunction(() => window.copied);
    return p.evaluate(() => window.copied.trim());
  }

  async function browseRole(surface, key, {keyboard, unavailable, sheetClear, verifyRerender} = {}) {
    const role = feed[key];
    const selected = p.locator(rail + ' [data-pile="role:' + key + '"]');
    const trigger = surface === rail ? selected : count(surface, key);
    if (surface === discovery) await tap("#pileBtn");
    await trigger.waitFor();
    if (surface !== rail) {
      assert.ok((await trigger.getAttribute("aria-label")).startsWith("Browse " + role.label + " in Add Cards"));
      if (key === "wipes" && caseName === "wipe-tag") {
        assert.match(await trigger.innerText(), /Wipe tags/);
        assert.match(await trigger.getAttribute("aria-label"), /Wipe tags/);
      }
    }
    assert.equal(await trigger.getAttribute("aria-haspopup"), null);
    assert.equal(await trigger.getAttribute("aria-pressed"), surface === rail ? "false" : null);
    if (keyboard) {
      await trigger.press(keyboard);
    } else await tap(trigger);
    assert.equal(await p.locator("#pileSheet[open], #roleMembers[open]").count(), 0);
    assert.equal(await p.locator("body").evaluate(el => el.classList.contains("tab-add")), true);
    const caption = await p.locator("#lookingAt").innerText();
    assert.ok(caption.startsWith(role.label), "Expected " + role.label + " in the feed caption, got " + caption);
    assert.equal(await selected.getAttribute("aria-pressed"), "true");
    const focusTarget = mobile ? p.locator("#pileBtn") : selected.and(p.locator('[aria-pressed="true"]'));
    if (mobile) {
      assert.ok((await focusTarget.getAttribute("aria-label")).includes("Current list: " + role.label));
    }
    if (mobile || keyboard) await checkFocus(focusTarget);
    const beforeLoad = verifyRerender ? await focusTarget.elementHandle() : null;
    if (beforeLoad) releaseRemoval();
    if (unavailable) {
      const state = p.locator("#stage [role=status]");
      await state.waitFor();
      assert.match(await state.innerText(), /Couldn't load this pile from Scryfall/);
      assert.equal(await p.locator("#stage .card").count(), 0);
      assert.equal(await p.locator('#actions [data-choice="add"]').isDisabled(), true);
    } else {
      await p.locator("#stage").getByRole("button", {name: "Inspect " + role.card.name, exact: true}).waitFor();
    }
    // Loading the feed renders the list controls again.
    if (mobile || keyboard) await checkFocus(focusTarget);
    if (beforeLoad) {
      assert.equal(await beforeLoad.evaluate(node => node.isConnected), false, "the loaded feed replaced the focused list control");
      await focusTarget.evaluate(node => node.blur());
      await assert.rejects(checkFocus(focusTarget, 300), /Timeout/, "the focus assertion detects real focus loss");
      await focusTarget.focus();
      await checkFocus(focusTarget);
    }
    assert.ok(searches.has(role.tag), "used the existing search for " + key);
    assert.equal(await p.locator("#roleMembers[open]").count(), 0);
    if (surface === strip) assert.equal(await trigger.getAttribute("aria-current"), "true");
    if (key === "removal") await screenshot(caseName + "-" + (surface === discovery ? "browse" : "strip"));
    if (sheetClear) {
      await tap("#pileBtn");
      assert.equal(await count(discovery, key).getAttribute("aria-current"), "true");
      assert.equal(await count(discovery, key).getAttribute("aria-pressed"), null);
      await tap(count(discovery, key));
      await p.locator("#pileSheet").waitFor({state: "hidden"});
      assert.equal(await selected.getAttribute("aria-pressed"), "true", "the meter opens the selected feed again");
      await tap("#pileBtn");
      assert.ok((await p.locator(".discovery-selection").innerText()).includes("Selected · " + role.label));
      await tap(p.locator("#pileSheet").getByRole("button", {name: "Clear Selection", exact: true}));
      await checkFocus(p.locator("#pileBtn"));
    } else await tap(backToIdeas);
    assert.equal(await selected.getAttribute("aria-pressed"), "false");
    assert.equal(await p.locator("#clearBrowseList").isVisible(), false);
  }

  try {
    await p.goto(url.href);
    if (["mismatch", "cut-role-mismatch"].includes(caseName)) {
      // Simulate an older counter that provides totals without member identities.
      await p.evaluate(() => {
        const original = CS.liveRoles;
        CS.liveRoles = (profile, cuts, extra, drop) => original(profile, cuts, extra, drop);
      });
    }
    const imported = caseName === "incomplete"
      ? "Commander\n1 " + commander.name + "\nDeck\n2 Mountain\n1 Fixture Unknown Card"
      : caseName === "wipe-tag" ? fullDeck.replace(wipe.name, unverifiedWipe.name).replace("89 Mountain", "88 Mountain")
      : caseName === "cut-role-wipe-tag" ? overfullDeck.replace(wipe.name, unverifiedWipe.name.split(" // ")[0])
      : caseName === "cut-role-empty" ? overfullDeck.replace(wipe.name, "Fixture Unknown Card")
      : caseName === "overfull" || caseName.startsWith("cut-role-") ? overfullDeck
      : caseName === "underfull" ? fullDeck.replace("89 Mountain", "88 Mountain") : fullDeck;
    await p.locator("#exportText").fill(imported);
    await tap("#loadBtn");
    await p.locator("#planSkipBtn:visible, #stage .card:visible").first().waitFor();
    if (await p.locator("#planSkipBtn").isVisible()) await tap("#planSkipBtn");
    await p.waitForLoadState("networkidle");
    const size = {incomplete: 3, underfull: 99, "wipe-tag": 99, overfull: 106, "cut-role-empty": 105}[caseName] ||
      (caseName.startsWith("cut-role-") ? 106 : 100);
    await total(size).catch(async error => {
      console.error(caseName, "expected deck size", size,
        "actual", await p.locator("#deckTotal").textContent(),
        "import issues", await p.locator("#importIssues").textContent());
      throw error;
    });
    if (caseName === "cut-role-review") {
      await cutRoleReview();
    } else if (caseName.startsWith("cut-role-")) {
      await cutRoleEdges();
    } else if (caseName === "incomplete") {
      await openAnalysis();
      await list("#roleRows", "removal", [], {incomplete: true, screen: "empty"});
      await list("#roleRows", "draw", [[commander.name, 1, true]], {incomplete: true, art: commander.name, screen: "incomplete"});
    } else if (caseName === "mismatch") {
      await openAnalysis();
      await tap(count("#roleRows", "draw"));
      assert.match(await dialog.innerText(), /cards behind this count are unavailable/);
      assert.equal(await dialog.locator("#roleMemberList li").count(), 0);
      await layout("#roleMembers");
      await screenshot("unavailable");
      await tap(close);
    } else if (caseName === "source-off") {
      await browseRole(discovery, "removal", {unavailable: true});
      await p.locator("#stage").getByRole("button", {name: "Inspect " + incoming.name, exact: true}).waitFor();
      await total(100);
      await tuneGoals();
    } else if (caseName === "wipe-tag") {
      await browseRole(strip, "wipes");
      await browseRole(discovery, "wipes");
    } else if (size !== 100) {
      const exported = await copyDeck();
      await mode("Add");
      if (caseName === "underfull") {
        await mode("Cut");
        await tap(count(strip, "ramp"));
        assert.match(await p.locator("#stage").innerText(), /Add 1 to reach 100 cards/);
        assert.equal(await p.locator('#actions [data-choice="skip"]').isEnabled(), false);
        await mode("Tune");
        assert.equal(await p.locator("#tuneView .round-restart").isVisible(), false);
        assert.match(await p.locator("#tuneView [role=status]").innerText(), /reach 100 before comparing swaps/);
        await list(strip, "ramp", knownRamp);
        assert.equal(await p.locator("#tuneView").isVisible(), true);
        await mode("Add");
      }
      if (caseName === "overfull") {
        await mode("Cut");
        await p.locator("#stage .card").waitFor();
        await tap(count(strip, "removal"));
        await checkFocus(p.locator("#cutRoleClear"));
        assert.equal(await dialog.isVisible(), false);
        assert.equal(await p.locator("body.tab-cut").count(), 1);
        await tap("#cutShowList");
        assert.ok(await p.locator("#cutListView .cutideas .thumb").count());
        await tap("#cutRoleClear");
        assert.equal(await p.locator("#cutListView").isVisible(), true);
        await tap("#cutShowSwipe");
        await total(size);
        await mode("Add");
      }
      await p.locator("#sortSelect").selectOption("cmc");
      await tap("#filtersBtn");
      await p.locator("#fManaMax").fill("10");
      await tap("#filterDone");
      const saved = await storage();
      if (mobile) {
        await layout(strip);
        if (caseName === "overfull") assert.match(await count(strip, "removal").getAttribute("aria-label"), /6 cards in your deck/);
      }
      for (const key of Object.keys(feed)) {
        await browseRole(mobile ? strip : rail, key, {keyboard: key === "draw" ? "Enter" : undefined});
        if (mobile) await browseRole(discovery, key, {sheetClear: key === "ramp"});
        assert.equal(await p.locator("#sortSelect").inputValue(), "cmc");
        assert.match(await p.locator("#filtersBtn").getAttribute("title"), /10/);
      }
      await total(size);
      assert.equal(await p.locator("#cmdFull").innerText(), commander.name);
      assert.deepEqual(await storage(), saved, "Browsing writes no saved deck or settings changes");
      assert.equal(await copyDeck(), exported);
      await mode("Add");
      await tap(mobile ? count(strip, "removal") : p.locator(rail + ' [data-pile="role:removal"]'));
      await p.locator("#stage").getByRole("button", {name: "Inspect Abrade", exact: true}).waitFor();
      await tap('#actions [data-choice="add"]');
      await total(size + 1);
      assert.match(await copyDeck(), /^1 Abrade$/m);
      await mode("Add");
      await tap("#undoBtn");
      await total(size);
      assert.equal(await copyDeck(), exported, "Undo restores the exact export after adding from a role feed");
    } else {
      await tuneGoals();
      await mode("Add");
      const saved = await storage();
      if (mobile) {
        assert.equal(await p.locator(strip).isVisible(), false, "100-card mobile Add strip stays hidden");
        await tap("#pileBtn");
        await layout(".discovery-meter-grid");
      }
      const ideasButtons = p.locator(mobile ? ".discovery-ideas button" : '#glowLists button[data-pile="fit"]');
      const ideaKeys = () => ideasButtons.evaluateAll(items => items.map(button => button.dataset.pile));
      const ideas = await ideaKeys();
      assert.ok(ideas.length);
      if (mobile) await tap("#pileSheetClose");
      for (const key of Object.keys(feed)) {
        await browseRole(mobile ? discovery : rail, key,
          {keyboard: key === "removal" ? "Space" : undefined, verifyRerender: !mobile && key === "removal"});
      }
      if (mobile) await tap("#pileBtn");
      assert.deepEqual(await ideaKeys(), ideas);
      if (mobile) await tap("#pileSheetClose");
      await openGuide();
      await layout(guide);
      await screenshot("guide-counts");
      for (const [role, members] of Object.entries(baseline)) {
        await list(guide, role, members, role === "ramp"
          ? {inspect: repeat, keyboard: !mobile, screen: "guide-ramp", art: rocks[1].name}
          : role === "draw" ? {art: commander.name, screen: "guide-draw"} : {});
      }
      await openAnalysis();
      await list("#roleRows", "draw", knownDraw, {keyboard: !mobile});
      assert.deepEqual(await storage(), saved, "Opening role membership and inspecting do not write to the deck");

      if (width === 390 || !mobile) {
        await mode("Add");
        if (mobile) await tap('#quickLists [data-feature="best"]');
        await p.locator("#stage").getByRole("button", {name: "Inspect " + incoming.name, exact: true}).waitFor();
        await tap('#actions [data-choice="add"]');
        await total(101);
        await openGuide();
        await list(guide, "draw", knownDraw.concat([[incoming.name, 1]]));
        await tap("#cardsListBtn");
        await p.locator("#deckSearch").fill(repeat.name);
        const repeatedRow = p.locator("#allCardsList li").filter({hasText: repeat.name}).first();
        await tap(repeatedRow.locator("button.cut"));
        await total(100);
        await mode("Cut");
        await tap(count(strip, "ramp"));
        assert.match(await p.locator("#stage").innerText(), /No Cuts Needed|Cuts Complete/);
        assert.equal(await p.locator('#actions [data-choice="skip"]').isEnabled(), false);
        await openGuide();
        await list(guide, "ramp", [[repeat.name, 1], ...knownRamp.slice(1)]);
        if (!(await p.locator("#deckEditor").isVisible())) await tap("#cardsListBtn");
        await p.locator("#deckSearch").fill(repeat.name);
        await tap(p.locator("#allCutsList li").filter({hasText: repeat.name}).locator("button.restore"));
        await total(101);
        await mode("Add");
        await openGuide();
        await list(guide, "ramp", knownRamp);
        await mode("Add");
        await tap("#undoBtn");
        await total(100);
        await openGuide();
        await list(guide, "draw", knownDraw);
      }
      const beforeSwap = await copyDeck();
      await mode("Tune");
      await tap(p.getByRole("button", {name: "Compare a Specific Card", exact: true}));
      await p.locator("#whatOutFind").fill(incoming.name);
      const incomingRow = p.locator("#whatOutFindMatches .what-row").filter({hasText: incoming.name});
      await incomingRow.locator("img").waitFor();
      await tap(incomingRow);
      await p.locator("#whatOutCutSearch").fill(outgoing.name);
      await tap(p.locator("#whatOutChoices .what-row").filter({hasText: outgoing.name}));
      await tap(p.locator("#tuneView").getByRole("button", {name: /^Make Swap/}));
      await p.locator("#tuneView").getByRole("button", {name: "Undo Swap", exact: true}).waitFor();
      await total(100);
      const afterSwap = await copyDeck();
      assert.match(afterSwap, new RegExp("^1 " + incoming.name + "$", "m"));
      assert.doesNotMatch(afterSwap, new RegExp("^1 " + outgoing.name + "$", "m"));
      await openAnalysis();
      await list("#roleRows", "draw", swappedDraw);
      await openGuide();
      const preview = p.locator(guide + " .deck-role").filter({has: p.locator('[data-role-count="draw"]')});
      await preview.getByRole("button", {name: incoming.name, exact: true}).waitFor();
      assert.equal(await preview.getByRole("button", {name: outgoing.name, exact: true}).count(), 0);
      await list(guide, "draw", swappedDraw);
      await mode("Tune");
      await tap(p.locator("#tuneView .undo-pair"));
      await openGuide();
      await list(guide, "draw", knownDraw);
      await preview.getByRole("button", {name: outgoing.name, exact: true}).waitFor();
      await total(100);
      assert.equal(await copyDeck(), beforeSwap);
      await openGuide();
      await list(guide, "ramp", knownRamp, {find: true});
    }
    assert.deepEqual(errors, []);
    console.log("PASS", engine, width, caseName, "role navigation and/or exact contributors");
  } finally {
    if (releaseRemoval) releaseRemoval();
    await ctx.close();
  }
}

(async () => {
  const [address, engine, only] = process.argv.slice(2);
  const url = new URL(address);
  assert.ok(["chromium", "webkit"].includes(engine));
  const browser = await (engine === "webkit" ? webkit : chromium).launch();
  try {
    if (only === "cut-role-review") {
      for (const [width, height] of [[390, 844], [440, 956], [320, 740], [1366, 900]]) {
        if (process.env.CUT_ROLE_WIDTH && Number(process.env.CUT_ROLE_WIDTH) !== width) continue;
        await run(browser, url, width, height, engine, only);
      }
      if (!process.env.CUT_ROLE_BASELINE && !process.env.CUT_ROLE_WIDTH) {
        for (const name of ["cut-role-wipe-tag", "cut-role-empty", "cut-role-mismatch"]) {
          await run(browser, url, 390, 844, engine, name);
        }
      }
      return;
    }
    if (only) {
      await run(browser, url, 390, 844, engine, only);
      return;
    }
    for (const [width, height] of [[1366, 900], [320, 740], [390, 844], [440, 956]]) {
      await run(browser, url, width, height, engine, "complete");
      await run(browser, url, width, height, engine, "overfull");
    }
    for (const name of ["underfull", "source-off", "incomplete", "mismatch", "wipe-tag"]) await run(browser, url, 390, 844, engine, name);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
