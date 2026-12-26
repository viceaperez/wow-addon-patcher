"use strict";
// Commands that move files between the build and the game: build, deploy, revert, sync.
const fs = require("fs"), path = require("path");
const { build } = require("../builder");
const { STATES } = require("../game");
const { describeLua } = require("../lua");
const { logResults, logReminder, luaProblems } = require("./shared");

// The reason not to deploy the current build, or null: a file the migrations changed that doesn't compile.
function luaStop(ctx, p, opts) {
  const bad = opts["no-check"] ? [] : luaProblems(ctx, p);
  if (!bad.length) return null;
  ctx.attach(p.key, { lua: bad });
  return `Lua syntax error: ${describeLua(bad)} (--no-check deploys anyway)`;
}

const buildCmd = {
  name: "build", usage: "build [<project>...]", summary: "rebuild and report each migration (the game is not touched)",
  run(ctx, args) {
    ctx.each(ctx.store.pick(args), p => {
      const r = build(p);
      logResults(ctx, p, r.results);
      const bad = luaProblems(ctx, p);
      if (bad.length) ctx.report(p.key, `FAILED Lua check: ${describeLua(bad)}`, { lua: bad });
      ctx.report(p.key, r.complete ? "build complete" : "build INCOMPLETE (see FAILED above)");
    });
  },
};

const deploy = {
  name: "deploy", usage: "deploy [<project>...] [--partial] [--force] [--no-check]",
  summary: "build, then write the changed files into the game and copy files in",
  run(ctx, args, opts) {
    ctx.each(ctx.store.pick(args), p => {
      ctx.game.settle(p);
      if (p.testBuild) { ctx.report(p.key, `${args.length ? "NOT deployed" : "skipped"}: a test build is in the game (revert ${p.key} first)`); return; }
      const r = build(p);
      if (!r.complete && !opts.partial) {
        logResults(ctx, p, r.results);
        ctx.report(p.key, "NOT deployed: a migration failed (--partial deploys the rest)");
        return;
      }
      const stop = luaStop(ctx, p, opts);
      if (stop) { ctx.report(p.key, `NOT deployed: ${stop}`); return; }
      const n = ctx.game.deploy(p, { force: !!opts.force });
      ctx.report(p.key, `deployed (${n} files)${r.complete ? "" : " PARTIAL"}${logReminder(ctx, p)}`);
    });
  },
};

const revert = {
  name: "revert", usage: "revert [<project>...] [--force]", summary: "put the stock files back, remove copied-in files; ends a test build",
  run(ctx, args, opts) {
    ctx.each(ctx.store.pick(args), p => {
      ctx.game.settle(p);
      if (!p.testBuild) { ctx.report(p.key, `stock files back (${ctx.game.revert(p)} files)`); return; }
      const n = ctx.game.revertTestBuild(p, { force: !!opts.force }), migrations = p.migrations.all();
      if (p.unreleased && !migrations.length) { ctx.store.remove(p.key); ctx.report(p.key, `test build removed (${n} files)`); return; }
      ctx.report(p.key, `test build removed, stock files back (${n} files)${migrations.some(m => m.active) ? `; deploy ${p.key} puts your migrations back` : ""}`);
    });
  },
};

// After the addon manager installed a new version: snapshot it, re-apply the migrations, deploy if they all apply.
// --accept: for projects named, take a "changed in game" folder as the new stock version too (an update the tool
// couldn't recognise: an addon installed by hand whose tocs carry no version). --version labels that version.
const sync = {
  name: "sync", usage: "sync [<project>...] [--partial] [--accept --version <label>] [--no-check]",
  summary: "after an update: new vendor snapshot, re-apply, deploy; --accept takes a changed folder as the new stock",
  run(ctx, args, opts) {
    if (opts.accept && !args.length) throw new Error("sync --accept takes the game's files as stock: name the projects (sync <project> --accept)");
    if (opts.version === true) throw new Error("--version needs a label");
    ctx.each(ctx.store.pick(args), p => {
      const st = ctx.game.settle(p);
      if (st === STATES.TEST_BUILD) { ctx.report(p.key, "test build in the game, no new release: left as it is"); return; }
      if (st === STATES.BUILT || st === STATES.STOCK_ONLY) { ctx.report(p.key, "up to date"); return; }
      if ([STATES.COPIES_MISSING, STATES.STOCK, STATES.OLDER].includes(st)) {
        build(p);
        const stop = luaStop(ctx, p, opts);
        if (stop) { ctx.report(p.key, `was "${st}": NOT deployed: ${stop}`); return; }
        ctx.game.deploy(p); ctx.report(p.key, `was "${st}": deployed`); return;
      }
      const accepting = opts.accept && [STATES.CHANGED, STATES.TEST_CHANGED].includes(st);
      if (st !== STATES.NEW_VERSION && !accepting) {
        ctx.report(p.key, [STATES.CHANGED, STATES.TEST_CHANGED].includes(st) ? `${st}: check by hand (if it's an update the tool couldn't recognise: sync ${p.key} --accept)` : `${st}: check by hand`);
        return;
      }
      const entry = ctx.vendor.entryFor(p);
      if (entry) {
        // The package may have gained or lost folders; the main one stays first.
        const installed = entry.folders.filter(f => fs.existsSync(path.join(ctx.game.dir, f)));
        p.meta.folders = [p.mainFolder, ...installed.filter(f => f !== p.mainFolder)];
        if (!p.meta.project) p.meta.project = { source: ctx.source.name, id: entry.projectId, url: entry.url };
      }
      if (p.testBuild) ctx.report(p.key, `test build ${ctx.game.dropTestBuild(p, p.meta.folders)} dropped: a release was installed over it`);
      const info = ctx.vendor.installed(p);
      if (typeof opts.version === "string") info.version = opts.version;
      if (accepting) ctx.report(p.key, `accepted what the game holds as the new stock version (${info.version})`);
      ctx.vendor.record(p, ctx.game.tree(p), info);
      p.git.updateRef("refs/deployed", "refs/heads/vendor"); // the game holds the new stock now
      const r = build(p);
      logResults(ctx, p, r.results);
      if (!r.complete && !opts.partial) { ctx.report(p.key, `vendor ${info.version} recorded; NOT deployed, a migration failed (repair: fix): the game runs stock`); return; }
      const stop = luaStop(ctx, p, opts);
      if (stop) { ctx.report(p.key, `vendor ${info.version} recorded; NOT deployed: ${stop}: the game runs stock`); return; }
      ctx.game.deploy(p);
      ctx.report(p.key, `vendor ${info.version} recorded, migrations re-applied, deployed${r.complete ? "" : " PARTIAL"}${logReminder(ctx, p)}`);
    });
  },
};

module.exports = [buildCmd, deploy, revert, sync];
