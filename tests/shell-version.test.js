// node --test tests/shell-version.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (name) => fs.readFileSync(path.join(__dirname, "..", name), "utf8");

test("the offline copy saves the same core.js the page asks for", () => {
  const address = /core\.js\?v=\d+/;
  assert.equal(read("sw.js").match(address)[0], read("index.html").match(address)[0]);
});
