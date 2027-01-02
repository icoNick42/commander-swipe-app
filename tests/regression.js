"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {git, preview, root} = require("./preview");
const runLogged = require("./run-logged");

const smoke = [
  ["hakbal", "chromium"],
  ["mobile-deck-shell", "webkit"],
  ["deck-search", "chromium"],
  ["plan-backup", "chromium"],
  ["tune-presentation", "chromium"],
  ["tune-delta", "chromium"],
  ["tune-delta", "webkit"],
  ["tune-choose-out", "chromium"],
  ["tune-choose-out", "webkit"],
  ["community-compact-scope", "chromium"],
  ["community-compact-scope", "webkit"],
  ["mana-labels", "chromium"],
  ["mana-labels", "webkit"],
  ["manual-swap-undo", "chromium"],
  ["manual-swap-undo", "webkit"],
  ["card-function-parity", "chromium"],
  ["card-function-parity", "webkit"],
  ["role-members", "chromium"],
  ["role-members", "webkit"],
  ["portable", "chromium"],
  ["portable", "webkit"],
  ["navigation", "chromium"],
  ["navigation", "webkit"],
  ["early-filter-notice", "chromium"],
  ["early-filter-notice", "webkit"],
  ["cut-reason-presentation", "chromium"],
  ["cut-reason-presentation", "webkit"],
  ["selected-role-presentation", "chromium"],
  ["selected-role-presentation", "webkit"]
];

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "command-craft-regression-"));
  console.log(git("rev-parse", "HEAD"), process.version, "Logs:", dir);
  const suites = fs.readdirSync(__dirname).filter(name => name.endsWith(".test.js")).sort();
  const failures = [];
  async function check(name, args, env) {
    try {
      await runLogged(name, args, dir, env);
    } catch {
      failures.push(name);
    }
  }
  await check("node", ["--test", "--test-concurrency=2", ...suites.map(name => path.join(root, "tests", name))]);
  const {server, url} = await preview();
  try {
    const env = {...process.env};
    for (const key of ["UX_VIEWS", "VIEWS", "SCREENSHOT_DIR"]) delete env[key];
    for (const [suite, engine] of smoke) {
      await check(suite + "-" + engine, [path.join("tests", suite + ".playwright.js"), url, engine], env);
    }
  } finally {
    server.close();
  }
  if (failures.length) throw new Error("Regression failures: " + failures.join(", "));
  console.log(suites.length, "Node suites and", smoke.length, "browser smoke checks passed. Logs:", dir);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
