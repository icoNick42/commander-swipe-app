"use strict";
const fs = require("node:fs");
const path = require("node:path");
const {spawn} = require("node:child_process");
const {root} = require("./preview");

module.exports = async function runLogged(name, args, dir, env = process.env) {
  const log = path.join(dir, name + ".log");
  const fd = fs.openSync(log, "wx");
  console.log("Checking", name, "→", log);
  try {
    const child = spawn(process.execPath, args, {
      cwd: root, env, stdio: ["ignore", fd, fd], timeout: 180_000
    });
    const result = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve(code ?? signal));
    });
    if (result !== 0 || !fs.statSync(log).size) {
      throw new Error(name + " failed or produced no evidence (exit: " + result + ")");
    }
  } catch (error) {
    fs.writeSync(fd, "\n" + error.message + "\n");
    console.error(fs.readFileSync(log, "utf8"));
    throw error;
  } finally {
    fs.closeSync(fd);
  }
  return log;
};
