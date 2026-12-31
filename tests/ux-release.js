"use strict";
// Release evidence belongs outside the public checkout. See docs/ux-release.md.
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {git, preview, root} = require("./preview");
const runLogged = require("./run-logged");

const groups = {
  core: ["hakbal", "mobile-deck-shell", "plan-backup"],
  decks: ["commander-picker", "deck-reset"],
  tune: ["tune-presentation", "tune-delta", "tyvar-feedback/filters"],
  analysis: ["deck-analysis-ux"],
  combos: ["deck-analysis-ux", "combo-cuts"]
};

function head() {
  assert.equal(git("status", "--porcelain"), "", "Use a clean isolated checkout");
  return git("rev-parse", "HEAD");
}

function scopeFor(requested) {
  assert.ok(requested.every(name => Object.hasOwn(groups, name)),
    "Choose core, decks, tune, analysis and/or combos. Synergy Map is retired.");
  return ["core", ...Object.keys(groups).filter(name => name !== "core" &&
    (!requested.length || requested.includes(name)))];
}

function jobs(scope) {
  return [...new Set(scope.flatMap(name => groups[name]))].flatMap(check => {
    const [suite, ...args] = check.split("/");
    return ["webkit", "chromium"].map(engine => ({
      suite, engine, args, key: [suite, ...args, engine].join("-")
    }));
  });
}

function evidenceDir(folder, create) {
  const resolved = path.resolve(folder);
  const real = create
    ? path.join(fs.realpathSync(path.dirname(resolved)), path.basename(resolved))
    : fs.realpathSync(resolved);
  const relative = path.relative(fs.realpathSync(root), real);
  assert.ok(relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative),
    "Keep evidence outside the public checkout");
  if (create) fs.mkdirSync(real);
  return real;
}

const hash = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", {flag: "wx"});

function evidence(dir, checks) {
  const logs = {}, screens = {};
  for (const {key} of checks) {
    const log = path.join(dir, key + ".log");
    assert.ok(fs.statSync(log).size, key + " produced no evidence");
    logs[key] = hash(log);
    for (const file of fs.readdirSync(path.join(dir, key)).sort()) {
      if (file.endsWith(".png")) screens[key + "/" + file] = hash(path.join(dir, key, file));
    }
  }
  for (const [engine, widths] of [["webkit", [320, 390]], ["chromium", [320, 390, 1363]]]) {
    for (const width of widths) {
      const name = "hakbal-" + engine + "/home-" + width + ".png";
      assert.ok(screens[name], "Missing screenshot " + name);
    }
  }
  return {logs, screens};
}

function validReview(review, revision, scope) {
  assert.equal(review.revision, revision, "Independent review covers a different revision");
  assert.equal(review.independent, true, "Fresh review required");
  assert.equal(review.uncoached, true, "Give tasks only");
  assert.equal(review.openCritical, 0, "Critical blockers remain or are untriaged");
  assert.equal(review.openHigh, 0, "High blockers remain or are untriaged");
  for (const name of ["reviewer", "browser", "screensInspected", "recovery", "remainingLimits"]) {
    assert.ok(typeof review[name] === "string" && review[name].trim(), name + " needs evidence");
  }
  for (const stage of scope) {
    const row = review.journeys?.[stage];
    for (const key of ["task", "prediction", "observed", "evidence"]) {
      assert.ok(typeof row?.[key] === "string" && row[key].trim(), stage + " needs " + key);
    }
    assert.equal(row.passed, true, "Recheck " + stage);
  }
}

async function main() {
  const [mode, folder, ...requested] = process.argv.slice(2);
  if (mode === "serve") {
    console.log(head(), (await preview(Number(folder || 8650))).url);
    return;
  }
  assert.ok(["candidate", "verify", "verify-routine"].includes(mode) && folder, "See docs/ux-release.md");
  const scope = scopeFor(requested);
  const revision = head();
  const checks = jobs(scope);
  const dir = evidenceDir(folder, mode === "candidate");
  const file = path.join(dir, "candidate.json");
  const signoff = path.join(dir, "review.json");

  if (mode !== "candidate") {
    const report = readJson(file);
    assert.equal(report.revision, revision, "Candidate changed. Run checks on the new revision.");
    assert.deepEqual(report.scope, scope, "Check every changed journey");
    const {logs, screens} = evidence(dir, checks);
    assert.deepEqual(report.logs, logs, "Candidate test logs missing or changed");
    assert.deepEqual(report.screens, screens, "Candidate screenshots missing or changed");
    if (mode === "verify") {
      validReview(readJson(signoff), revision, scope);
      console.log("Recorded review and candidate evidence verified for", revision);
    } else {
      console.log("Automated candidate evidence verified for", revision);
      console.log("Record independent validation and owner authorization separately.");
    }
    return;
  }

  const {server, url} = await preview();
  console.log(revision, url, dir);
  try {
    const queue = [...checks];
    async function work() {
      while (queue.length) {
        const {suite, engine, args, key} = queue.shift();
        const views = path.join(dir, key);
        fs.mkdirSync(views);
        try {
          await runLogged(key, ["tests/" + suite + ".playwright.js", url, engine, ...args], dir,
            {...process.env, VIEWS: views, UX_VIEWS: views, SCREENSHOT_DIR: views});
        } catch (error) {
          queue.length = 0;
          throw error;
        }
      }
    }
    const results = await Promise.allSettled([work(), work()]);
    for (const result of results) if (result.status === "rejected") throw result.reason;
    assert.equal(head(), revision, "Checkout changed during tests");
  } finally {
    server.close();
  }
  writeJson(file, {revision, scope, ...evidence(dir, checks)});
  const journeys = Object.fromEntries(scope.map(key =>
    [key, {task: "", prediction: "", observed: "", evidence: "", passed: false}]
  ));
  writeJson(signoff, {revision, reviewer: "", independent: false, uncoached: false, browser: "",
    screensInspected: "", recovery: "", remainingLimits: "", openCritical: null, openHigh: null, journeys});
  console.log("Browser checks passed. Candidate evidence:", file);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
