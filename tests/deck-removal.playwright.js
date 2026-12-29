// Usage: node tests/deck-removal.playwright.js URL [chromium|webkit]
// Removing a saved deck takes only the deck the player tapped, however slowly they tap again, and each one can come back.
"use strict";
const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict");
const CS = require("../core.js");
const url = process.argv[2] || "http://127.0.0.1:8000/",
  apple = process.argv[3] === "webkit";
const text = (name, n) =>
  "Commander\n1 " + name + "\nDeck\n" + (99 - n) + " Forest\n" + n + " Island";
const names = [
  "Kaust, Eyes of the Glade",
  "Riku of Two Reflections",
  "Krenko, Mob Boss",
  "Heliod, Sun-Crowned",
  "Breena, the Demagogue",
  "Phenax, God of Deception",
  "Tyvar Kell",
  "Worf, Son of Mogh",
  "Edric, Spymaster of Trest",
  "Animar, Soul of Elements",
];
const now = Date.now();
// The first two have the same commander, so their rows also name a card to tell them apart.
const seed = (n) => {
  const saved = {};
  for (let i = 0; i < n; i++) {
    const name = names[i === 1 ? 0 : i];
    saved["cs:recent:deck-" + i] = CS.newRecent(
      {
        commander: name,
        text:
          text(name, i + 1) +
          (i < 2 ? "\n1 " + ["Sol Ring", "Arcane Signet"][i] : ""),
        size: 100,
      },
      now - i * 60000,
    );
    const state = CS.newDeckState(name);
    state.decisions["card-" + i] = "add";
    saved["cs:deck2:deck-" + i] = state;
  }
  return saved;
};
const draft = (i) => ({
  ["cs:build:build-" + i]: {
    v: CS.BUILD_V,
    commander: names[5 + i],
    partner: "",
    text: "Commander\n1 " + names[5 + i],
    bracket: 2,
    basics: {},
    filled: [],
    seen: [],
    names: [],
    created: now,
    updated: now - i * 60000,
  },
});

async function run(browser, [width, height, scheme]) {
  const mobile = width < 900,
    label = width + "x" + height;
  async function start(saved) {
    const ctx = await browser.newContext({
      viewport: { width, height },
      hasTouch: mobile,
      isMobile: mobile,
      colorScheme: scheme,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    await ctx.route("**/*", (r) =>
      r.request().url().startsWith(url) ? r.continue() : r.abort(),
    );
    const p = await ctx.newPage(),
      errors = [];
    p.setDefaultTimeout(8000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    await p.evaluate(
      (s) =>
        Object.entries(s).forEach(([k, v]) =>
          localStorage.setItem(k, JSON.stringify(v)),
        ),
      saved,
    );
    await p.reload();
    const at = ([x, y]) =>
      mobile ? p.touchscreen.tap(x, y) : p.mouse.click(x, y);
    const spot = async (l) => {
      // Centered, so the button never sits behind the sticky bar at the top.
      await l.evaluate((e) =>
        e.scrollIntoView({ block: "center", behavior: "instant" }),
      );
      const b = await l.boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    return {
      p,
      at,
      spot,
      press: async (l) => {
        await p.waitForTimeout(550);
        await at(await spot(l));
      },
      disk: () =>
        p.evaluate(() =>
          JSON.stringify(
            Object.entries(localStorage)
              .filter(([k]) => /^cs:(recent|build|deck2):/.test(k))
              .sort(),
          ),
        ),
      ids: () =>
        p.evaluate(() =>
          Object.keys(localStorage)
            .filter((k) => /^cs:(recent|build):/.test(k))
            .map((k) => k.split(":")[2])
            .sort(),
        ),
      tops: () =>
        p
          .locator("#recentList > li")
          .evaluateAll((l) =>
            l.map((e) => Math.round(e.getBoundingClientRect().top + scrollY)),
          ),
      remove: (i) => p.locator("#recentList > li").nth(i).locator(".recentx"),
      undo: (list, i) =>
        p
          .locator(list + " > li")
          .nth(i)
          .getByRole("button", { name: /^Undo removing / }),
      done: async () => {
        assert.deepEqual(errors, []);
        await ctx.close();
      },
    };
  }
  // A second tap in the same place, at any speed, never reaches another deck.
  for (const gap of [0, 150, 350, 500, 550, 600, 700, 1000, 1600]) {
    const t = await start(seed(4)),
      spot = await t.spot(t.remove(0));
    await t.at(spot);
    if (gap) await t.p.waitForTimeout(gap);
    await t.at(spot);
    await t.p.waitForTimeout(80);
    assert.deepEqual(
      await t.ids(),
      ["deck-1", "deck-2", "deck-3"],
      label + " second tap after " + gap + " ms",
    );
    await t.done();
  }
  // Tapping Undo twice leaves the deck saved.
  for (const gap of [150, 600, 1000]) {
    const t = await start(seed(4));
    await t.press(t.remove(1));
    await t.p.waitForTimeout(550);
    const spot = await t.spot(t.undo("#recentList", 1));
    await t.at(spot);
    await t.p.waitForTimeout(gap);
    await t.at(spot);
    await t.p.waitForTimeout(80);
    assert.equal((await t.ids()).length, 4, label + " second Undo tap after " + gap + " ms");
    await t.done();
  }
  // Every removed deck has its own Undo, in any order, and comes back to its place with its choices.
  let t = await start(seed(4));
  const before = await t.disk(),
    places = await t.tops();
  for (const i of [1, 0, 2]) {
    await t.p.waitForTimeout(550);
    const spot = await t.spot(t.remove(i));
    await t.at(spot);
    const under = await t.p.evaluate(([x, y]) => {
      const e = document.elementFromPoint(x, y);
      return {
        row: [...document.querySelectorAll("#recentList > li")].indexOf(e.closest("li")),
        button: !!e.closest("button"),
      };
    }, spot);
    assert.deepEqual(under, { row: i, button: false }, "nothing to press where the tap was");
  }
  assert.deepEqual(await t.ids(), ["deck-3"]);
  // On the narrowest phone a longer note may push the rows below down a little.
  if (width > 320)
    assert.deepEqual(await t.tops(), places, "removing a deck leaves the others in place");
  assert.match(
    await t.p.textContent("#recentMsg"),
    /^Removed Krenko, Mob Boss\./,
  );
  for (const i of [0, 1, 2]) {
    const b = await t.undo("#recentList", i).boundingBox();
    assert.ok(
      b.width >= 44 && b.height >= 44 && b.x + b.width <= width,
      "Undo is easy to tap",
    );
  }
  assert.ok(
    await t.p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "no sideways scroll",
  );
  if (process.env.UX_VIEWS)
    await t.p.screenshot({
      path: process.env.UX_VIEWS + "/" + width + "-" + scheme + "-removed.png",
    });
  // They survive a reload in this tab.
  await t.p.reload();
  for (const i of [1, 2, 0]) await t.press(t.undo("#recentList", i));
  assert.equal(
    await t.disk(),
    before,
    "all three are back exactly as they were",
  );
  assert.deepEqual(await t.tops(), places);
  assert.match(
    await t.p.textContent("#recentMsg"),
    /^Kaust, Eyes of the Glade.* is back\.$/,
  );
  // The keyboard moves to Undo, then back to the deck.
  await t.remove(3).focus();
  await t.p.keyboard.press("Enter");
  assert.match(
    await t.p.evaluate(() => document.activeElement.getAttribute("aria-label")),
    /^Undo removing Heliod/,
  );
  await t.p.keyboard.press("Enter");
  assert.match(
    await t.p.evaluate(() => document.activeElement.textContent),
    /Heliod, Sun-Crowned/,
  );
  assert.equal(await t.disk(), before);
  // A deck that came back another way, or was removed too long ago, has no Undo left over.
  await t.press(t.remove(0));
  await t.press(t.remove(3));
  await t.p.evaluate((rec) => {
    localStorage.setItem("cs:recent:deck-0", JSON.stringify(rec));
    const kept = JSON.parse(sessionStorage.getItem("cs:removed"));
    kept.forEach((r) => {
      r.at -= 31 * 60000;
    });
    sessionStorage.setItem("cs:removed", JSON.stringify(kept));
  }, seed(1)["cs:recent:deck-0"]);
  await t.p.reload();
  assert.equal(await t.p.locator("#recentList > li").count(), 3);
  assert.equal(
    await t.p.getByRole("button", { name: /^Undo removing/ }).count(),
    0,
  );
  await t.done();
  // The last deck on the list, and one that can't be written back yet.
  t = await start(seed(1));
  await t.press(t.remove(0));
  assert.deepEqual(await t.ids(), []);
  await t.p.evaluate(() => {
    window.realSet = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw Error("full");
    };
  });
  await t.press(t.undo("#recentList", 0));
  assert.match(await t.p.textContent("#recentList"), /Could not save/);
  await t.p.evaluate(() => {
    Storage.prototype.setItem = window.realSet;
  });
  await t.press(t.undo("#recentList", 0));
  assert.deepEqual(await t.ids(), ["deck-0"]);
  await t.done();
  // Your Decks keeps ten. Undo never pushes one out and says what to do.
  t = await start(seed(10));
  await t.press(t.remove(4));
  await t.p.evaluate(
    (rec) => localStorage.setItem("cs:recent:deck-new", JSON.stringify(rec)),
    CS.newRecent(
      { commander: names[2], text: text(names[2], 50), size: 100 },
      now - 3600000,
    ),
  );
  await t.press(t.undo("#recentList", 4));
  assert.equal((await t.ids()).length, 10);
  assert.ok(!(await t.ids()).includes("deck-4"));
  assert.match(await t.p.textContent("#recentList"), /Your Decks is full/);
  await t.press(t.remove(0));
  await t.press(t.undo("#recentList", 4));
  assert.ok((await t.ids()).includes("deck-4"));
  assert.equal((await t.ids()).length, 10);
  await t.done();
  // Drafts follow the same rule, and removing a deck leaves their Undo alone.
  t = await start({ ...seed(2), ...draft(0), ...draft(1), ...draft(2) });
  const all = await t.disk();
  for (const i of [0, 1]) {
    await t.press(
      t.p.locator("#buildList > li").nth(i).locator(".discard-draft"),
    );
    await t.press(t.p.locator("#discardBuildYes"));
  }
  await t.press(t.remove(0));
  assert.deepEqual(await t.ids(), ["build-2", "deck-1"]);
  await t.press(t.undo("#buildList", 0));
  await t.press(t.undo("#buildList", 1));
  await t.press(t.undo("#recentList", 0));
  assert.equal(
    await t.disk(),
    all,
    "drafts and deck are back exactly as they were",
  );
  await t.done();
  console.log(apple ? "webkit" : "chromium", label, scheme, "ok");
}
(async () => {
  const browser = await (apple ? webkit : chromium).launch({
    executablePath:
      (apple ? process.env.WEBKIT_BIN : process.env.CHROME_BIN) || undefined,
  });
  try {
    for (const c of [
      [390, 760, "dark"],
      [320, 568, "light"],
      [1363, 936, "dark"],
    ])
      await run(browser, c);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
