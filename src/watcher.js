"use strict";
// Re-applies the migrations of an addon after the addon manager updates it: `watch` runs sync on it as soon as the
// new files are all in place, and queues it for a person or agent when that doesn't work out.
// An update is another file in the addon manager's list or, for an addon something else updates (its own app, a hand
// install), another version in its toc files. Other changes in the AddOns folder aren't updates.
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const { STATES } = require("./game");
const { OUTCOMES } = require("./builder");
const { Queue } = require("./queue");

const GIVE_UP = 10 * 60e3;

class Watcher {
  // makeContext: a fresh Context (config, store and the addon manager's list are read again every time).
  // settle: how long (ms) an addon's files must stay the same before they're taken as complete.
  constructor({ makeContext, settle, giveUp = GIVE_UP, log = () => {}, now = Date.now }) {
    Object.assign(this, { makeContext, settle, giveUp, log, now });
    this.waiting = new Map();  // key -> { print, since, first }: updates whose files may still be changing
    this.handled = new Map();  // key -> the update dealt with (its id), whatever came of it
  }

  // One look. Returns what was done: [{ key, version, ok, reason, merged, inVendor }].
  tick() {
    const ctx = this.makeContext();
    const list = ctx.source.manifest;
    if (!list || !fs.existsSync(list)) throw new Error("watch needs the addon manager's list of installed addons (vendorSource)");
    const done = [], updated = new Set();
    for (const p of ctx.store.list()) {
      const u = this.updateOf(ctx, p);
      if (!u || this.handled.get(p.key) === u.id) continue;
      updated.add(p.key);
      try {
        const r = this.look(ctx, p, u);
        if (!r) continue;
        done.push(r);
      } catch (err) { done.push({ key: p.key, version: null, ok: false, reason: err.message.split("\n")[0], merged: [], inVendor: [] }); }
      this.waiting.delete(p.key);
      this.handled.set(p.key, u.id);
    }
    for (const k of this.waiting.keys()) if (!updated.has(k)) this.waiting.delete(k);
    const queue = new Queue(ctx);
    for (const r of done) if (!r.ok || r.inVendor.length) queue.add(r.key, { version: r.version, reason: r.reason || `already in the new version, check and set status=upstreamed: ${r.inVendor.join(", ")}` });
    return done;
  }

  // What looks like an update of <p>, or null: { id, label, folders, listed }. listed: the addon manager made it.
  updateOf(ctx, p) {
    const e = ctx.vendor.entryFor(p), had = p.meta.vendor ? p.meta.vendor.fileId : null;
    if (e && e.fileId && e.fileId !== had) return { id: `file ${e.fileId}`, label: e.fileName || e.fileId, folders: e.folders, listed: true };
    // No version at all: not installed, or being replaced right now.
    const { version, tocs } = ctx.vendor.installed(p);
    if (!Object.keys(tocs).length || !ctx.vendor.isNewInstalled(p)) return null;
    // A linked folder is a repo of the person's own: a version changed there is their work, not an update.
    if (Object.keys(ctx.game.links(p)).length) return null;
    return { id: `tocs ${JSON.stringify(tocs)}`, label: version, folders: [], listed: false };
  }

  // One updated addon: null while its files aren't settled, or another run holds it.
  look(ctx, p, update) {
    const settled = () => { this.handled.set(p.key, update.id); this.waiting.delete(p.key); return null; };
    // A migration may change the toc's version itself: then the game holds what we put there.
    if (!update.listed && ctx.game.state(p) !== STATES.NEW_VERSION) return settled();
    const missing = update.folders.filter(f => !fs.existsSync(path.join(ctx.game.dir, f)));
    const print = `${update.id} ${missing.join()} ${ctx.game.tree(p)}`, now = this.now();
    let w = this.waiting.get(p.key);
    if (!w) this.log(`${p.key}: update found (${update.label}${update.listed ? "" : ", not by the addon manager"}), waiting for its files to settle`);
    if (!w || w.print !== print) this.waiting.set(p.key, w = { print, since: now, first: w ? w.first : now });
    if (now - w.since < this.settle) return null;
    const st = ctx.game.state(p);
    if (missing.length || st !== STATES.NEW_VERSION) {
      // The list can be ahead of the files; or the new file has nothing new in it.
      if (now - w.since < this.giveUp) return null;
      // The new file's contents are the stock files we know: the patches were wiped all the same.
      if (!missing.length && st === STATES.STOCK) return this.sync(ctx, p);
      if ([STATES.BUILT, STATES.STOCK_ONLY, STATES.COPIES_MISSING, STATES.COPIES_OUTDATED].includes(st)) { this.log(`${p.key}: nothing to do, the game holds the build`); return settled(); }
      return { key: p.key, version: null, ok: false, reason: missing.length ? `folders of the update never appeared: ${missing.join(", ")}` : st, merged: [], inVendor: [] };
    }
    return this.sync(ctx, p);
  }

  sync(ctx, p) {
    require("./commands").sync.run(ctx, [p.key], {});
    const lines = ctx.takeResults().filter(([name]) => name === p.key);
    const text = lines.map(([, msg]) => msg).join("; ");
    if (/^ERROR: .* is locked by another run/.test(text)) { this.log(`${p.key}: in use by another run, trying again`); return null; }
    const migrations = lines.flatMap(([, , data]) => (data && data.migrations) || []);
    const named = outcome => migrations.filter(m => m.outcome === outcome).map(m => m.id);
    const q = ctx.store.pick([p.key])[0], st = ctx.game.state(q);
    const failed = named(OUTCOMES.FAILED);
    // With its only migration failing, the build is the stock files, so the state alone would look fine.
    const ok = !failed.length && [STATES.BUILT, STATES.STOCK_ONLY].includes(st);
    return { key: p.key, version: q.meta.vendor ? q.meta.vendor.version : null, ok, merged: named(OUTCOMES.MERGED), inVendor: named(OUTCOMES.IN_VENDOR),
      reason: ok ? null : failed.length ? `no longer applies: ${failed.join(", ")} (fix ${p.key} <migration>)` : text };
  }
}

// What to tell the person about one round of updates.
function summarize(results) {
  const name = r => `${r.key}${r.version ? ` ${r.version}` : ""}`;
  const good = results.filter(r => r.ok), bad = results.filter(r => !r.ok), out = [];
  if (good.length) out.push(`Patched again: ${good.map(name).join(", ")}.`);
  if (bad.length) out.push(`Needs repair: ${bad.map(name).join(", ")}.`);
  const merged = good.filter(r => r.merged.length), vendor = results.filter(r => r.inVendor.length);
  if (merged.length) out.push(`Test these, a patch was merged into changed code: ${merged.map(r => r.key).join(", ")}.`);
  if (vendor.length) out.push(`The author may have shipped our fix: ${vendor.map(r => r.key).join(", ")}.`);
  if (good.length) out.push("If the game is open, restart it.");
  return out.join(" ");
}

// Runs the config's "notify" command with a title and a text. A failure is returned, never thrown.
function notify(command, title, text) {
  if (!command) return null;
  try { execFileSync(command[0], [...command.slice(1), title, text], { stdio: "ignore", timeout: 20e3, windowsHide: true }); return null; }
  catch (e) { return e.message.split("\n")[0]; }
}

module.exports = { Watcher, summarize, notify };
