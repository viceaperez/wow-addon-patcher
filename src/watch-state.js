"use strict";
// <store>/watch.json: the running `watch`, kept fresh by it: { pid, started, seen, trouble }.
const fs = require("fs"), path = require("path");

const STALE = 30 * 60e3; // a sync of many addons can take a while

function watchState(store) {
  let s;
  try { s = JSON.parse(fs.readFileSync(path.join(store, "watch.json"), "utf8")); } catch { return null; }
  let alive = false;
  try { process.kill(s.pid, 0); alive = true; } catch (e) { alive = e.code === "EPERM"; }
  return { ...s, running: alive && Date.now() - s.seen < STALE };
}
function writeWatchState(store, s) {
  const f = path.join(store, "watch.json");
  if (s) fs.writeFileSync(f, JSON.stringify(s) + "\n"); else fs.rmSync(f, { force: true });
}

module.exports = { watchState, writeWatchState };
