"use strict";
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {execFileSync} = require("node:child_process");

const root = path.resolve(__dirname, "..");
const git = (...args) => execFileSync("git", args, {cwd: root, encoding: "utf8"}).trim();
const contentTypes = {
  html: "text/html", css: "text/css", js: "application/javascript", json: "application/json",
  png: "image/png", webmanifest: "application/manifest+json", svg: "image/svg+xml", woff2: "font/woff2"
};

async function preview(port = 0) {
  const assets = new Set(git("ls-files", "-z").split("\0").filter(file =>
    /^(index\.html|core\.js|reviewed-mode-context\.js|sw\.js|manifest\.webmanifest|(?:combos|fonts|icons|data)\/.+)$/.test(file)
  ));
  const server = http.createServer((req, res) => {
    const raw = req.url.split("?")[0];
    let file;
    try {
      file = raw === "/" ? "index.html" : decodeURIComponent(raw.slice(1));
    } catch {
      // Invalid encodings are outside the tracked asset allowlist.
    }
    if (!assets.has(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": contentTypes[path.extname(file).slice(1)] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    fs.createReadStream(path.join(root, file)).on("error", () => res.destroy()).pipe(res);
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  return {server, url: "http://127.0.0.1:" + server.address().port + "/"};
}

module.exports = {git, preview, root};
