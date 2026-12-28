"use strict";
// watch: re-apply migrations after the addon manager's updates, unattended. queue: what it couldn't finish.
const fs = require("fs"), path = require("path");
const { Watcher, summarize, notify } = require("../watcher");
const { Queue } = require("../queue");
const { watchState, writeWatchState } = require("../watch-state");

const LOG_MAX = 1 << 20;
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function seconds(opts, name, fallback) {
  if (opts[name] === undefined) return fallback;
  const n = Number(opts[name]);
  if (opts[name] === true || !(n >= 0)) throw new Error(`--${name} needs a number of seconds`);
  return n * 1000;
}

const watch = {
  name: "watch", usage: "watch [--once] [--settle <seconds>] [--interval <seconds>]",
  summary: "keep running, and sync each managed addon by itself after the addon manager updates it",
  run(ctx, args, opts) {
    const settle = seconds(opts, "settle", 60e3), interval = seconds(opts, "interval", 10e3), store = ctx.config.store;
    if (args.length) throw new Error("watch looks after every managed addon: it takes no names");
    if (!ctx.source.manifest || !fs.existsSync(ctx.source.manifest)) throw new Error("watch needs the CurseForge app's list of installed addons (vendorSource)");
    const other = watchState(store);
    if (other && other.running) throw new Error(`already watching (pid ${other.pid}, since ${other.started})`);
    const logFile = path.join(store, "watch.log");
    const log = line => {
      const text = `${new Date().toISOString()} ${line}`;
      ctx.log(text);
      try {
        if (fs.existsSync(logFile) && fs.statSync(logFile).size > LOG_MAX) fs.renameSync(logFile, `${logFile}.old`);
        fs.appendFileSync(logFile, text + "\n");
      } catch { /* a full disk must not stop the watch */ }
    };
    const w = new Watcher({ makeContext: () => ctx.fresh(), settle, log, ...(opts.once ? { giveUp: settle } : {}) });
    const started = new Date().toISOString();
    let trouble = null;
    log(`watching ${ctx.source.manifest}`);
    try {
      for (;;) {
        writeWatchState(store, { pid: process.pid, started, seen: Date.now(), trouble });
        let done = [];
        // The list may be half written, or a disk busy: the next round tries again.
        try { done = w.tick(); trouble = null; }
        catch (e) { const msg = e.message.split("\n")[0]; if (msg !== trouble) log(`trouble: ${msg}`); trouble = msg; }
        for (const r of done) {
          log(`${r.key}: ${r.ok ? `patched again on ${r.version}${r.merged.length ? `, merged: ${r.merged.join(", ")}` : ""}` : `queued: ${r.reason}`}`);
          ctx.report(r.key, r.ok ? `synced to ${r.version}` : `queued: ${r.reason}`, { ok: r.ok, version: r.version, merged: r.merged, inVendor: r.inVendor });
        }
        if (done.length) {
          const problem = notify(ctx.fresh().config.notify, "Addon patches", summarize(done));
          if (problem) log(`notify failed: ${problem}`);
        }
        if (opts.once && !w.waiting.size) break;
        if (!opts.once) ctx.takeResults(); // already logged; don't pile up for days
        sleep(opts.once ? Math.min(interval, Math.max(settle, 50)) : interval);
      }
      if (trouble) throw new Error(trouble);
    } finally { writeWatchState(store, null); }
  },
};

const queue = {
  name: "queue", usage: "queue", summary: "addon updates that watch couldn't finish: which addon, version and why",
  run(ctx) {
    const open = Object.entries(new Queue(ctx).open());
    for (const [key, e] of open) ctx.report(key, `${e.version || "?"} (${e.at.slice(0, 10)}): ${e.reason}`, { level: "warn", ...e });
    if (!open.length) ctx.log("nothing queued");
  },
};

module.exports = [watch, queue];
