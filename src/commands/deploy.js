"use strict";
// Commands that move files between the build and the game: build, deploy, revert, sync.
const fs = require("fs"), path = require("path");
const { build } = require("../builder");
const { STATES } = require("../game");
const { logResults, logReminder } = require("./shared");

const buildCmd = {
  name: "build", usage: "build [<project>...]", summary: "rebuild and report each migration (the game is not touched)",
  run(ctx, args) {
    ctx.each(ctx.store.pick(args), p => {
      const r = build(p);
      logResults(ctx, p, r.results);
      ctx.report(p.key, r.complete ? "build complete" : "build INCOMPLETE (see FAILED above)");
    });
  },
};

const deploy = {
  name: "deploy", usage: "deploy [<project>...] [--partial] [--force]",
  summary: "build, then write the changed files into the game and copy files in",
  run(ctx, args, opts) {
    ctx.each(ctx.store.pick(args), p => {
      const r = build(p);
      if (!r.complete && !opts.partial) {
        logResults(ctx, p, r.results);
        ctx.report(p.key, "NOT deployed: a migration failed (--partial deploys the rest)");
        return;
      }
      const n = ctx.game.deploy(p, { force: !!opts.force });
      ctx.report(p.key, `deployed (${n} files)${r.complete ? "" : " PARTIAL"}${logReminder(ctx, p)}`);
    });
  },
};

const revert = {
  name: "revert", usage: "revert [<project>...]", summary: "put the stock files back, remove copied-in files",
  run(ctx, args) {
    ctx.each(ctx.store.pick(args), p => ctx.report(p.key, `stock files back (${ctx.game.revert(p)} files)`));
  },
};

// After the addon manager installed a new version: snapshot it, re-apply the migrations, deploy if they all apply.
const sync = {
  name: "sync", usage: "sync [<project>...] [--partial]", summary: "after an update: new vendor snapshot, re-apply, deploy",
  run(ctx, args, opts) {
    ctx.each(ctx.store.pick(args), p => {
      const st = ctx.game.state(p);
      if (st === STATES.BUILT || st === STATES.STOCK_ONLY) { ctx.report(p.key, "up to date"); return; }
      if ([STATES.COPIES_MISSING, STATES.STOCK, STATES.OLDER].includes(st)) {
        build(p); ctx.game.deploy(p); ctx.report(p.key, `was "${st}": deployed`); return;
      }
      if (st !== STATES.NEW_VERSION) { ctx.report(p.key, `${st}: check by hand`); return; }
      const entry = ctx.vendor.entryFor(p);
      if (entry) {
        // The package may have gained or lost folders; the main one stays first.
        const installed = entry.folders.filter(f => fs.existsSync(path.join(ctx.game.dir, f)));
        p.meta.folders = [p.mainFolder, ...installed.filter(f => f !== p.mainFolder)];
      }
      const info = ctx.vendor.installed(p);
      ctx.vendor.record(p, ctx.game.tree(p), info);
      p.git.updateRef("refs/deployed", "refs/heads/vendor"); // the game holds the new stock now
      const r = build(p);
      logResults(ctx, p, r.results);
      if (!r.complete && !opts.partial) { ctx.report(p.key, `vendor ${info.version} recorded; NOT deployed, a migration failed (repair: fix): the game runs stock`); return; }
      ctx.game.deploy(p);
      ctx.report(p.key, `vendor ${info.version} recorded, migrations re-applied, deployed${r.complete ? "" : " PARTIAL"}${logReminder(ctx, p)}`);
    });
  },
};

module.exports = [buildCmd, deploy, revert, sync];
