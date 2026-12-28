"use strict";
// <store>/queue.json: updated addons `watch` couldn't finish by itself: { <project>: { version, reason, at } }.
// An entry is open until its project is as it should be again; nobody has to close it.
const fs = require("fs"), path = require("path");
const { STATES } = require("./game");

class Queue {
  constructor(ctx) { this.ctx = ctx; this.file = path.join(ctx.config.store, "queue.json"); }
  read() { try { return JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { return {}; } }

  // The entries still open: { key: entry }.
  open() {
    const out = {};
    for (const p of this.ctx.store.list()) {
      const e = this.read()[p.key];
      if (!e) continue;
      const bs = p.state("build-state"), good = [STATES.BUILT, STATES.STOCK_ONLY, STATES.TEST_BUILD].includes(this.ctx.game.state(p));
      if (!good || (bs && bs.problems.length)) out[p.key] = e;
    }
    return out;
  }
  add(key, { version, reason }) {
    const all = { ...this.open(), [key]: { version, reason, at: new Date().toISOString() } };
    fs.writeFileSync(this.file, JSON.stringify(all, null, 2) + "\n");
  }
}

module.exports = { Queue };
