"use strict";
// testbuild: put an unreleased build of your own addon in the game, until revert or its next release.
// It isn't a migration: it replaces the whole addon and is never re-applied. An addon that was never released gets a
// project whose stock version is empty, so revert removes it.
const fs = require("fs"), path = require("path");
const { withPackage } = require("../packager");
const { describeLua } = require("../lua");
const { logReminder } = require("./shared");

function projectFor(ctx, name) {
  const found = ctx.store.list().find(p => p.key === name || p.meta.folders.includes(name));
  if (found) return { p: found, created: false };
  const at = path.join(ctx.game.dir, name);
  let st = null;
  try { st = fs.lstatSync(at); } catch { /* not there */ }
  if (st && st.isSymbolicLink()) throw new Error(`AddOns/${name} is a link to ${fs.readlinkSync(at)}: the game already runs that folder (unlink ${name} to use test builds)`);
  if (st) throw new Error(`${name} is installed but not managed: adopt ${name} first, so revert can put it back`);
  return { p: ctx.store.createUnreleased(name), created: true };
}

const testbuild = {
  name: "testbuild", usage: "testbuild <addon>... [--force] [--no-check]",
  summary: "package your own addon's working tree (config: testBuilds) and put it in the game until revert or its next release",
  run(ctx, names, opts) {
    const known = ctx.config.testBuilds;
    if (!names.length) throw new Error(`which addon? (configured: ${Object.keys(known).join(", ") || 'none; add "testBuilds" to the config'})`);
    for (const name of names) {
      try {
        if (!known[name]) throw new Error(`no "${name}" in the config's "testBuilds"`);
        withPackage({ script: ctx.config.packager, repo: known[name], name, tocSuffixes: ctx.config.tocSuffixes }, pkg => {
          const { p, created } = projectFor(ctx, name);
          let done = false;
          ctx.each([p], () => {
            const bad = ctx.lua && !opts["no-check"] ? ctx.lua.check(pkg.files.filter(f => /\.lua$/i.test(f)).map(file => ({ file, data: fs.readFileSync(path.join(pkg.dir, file)) }))) : [];
            if (bad.length) { ctx.report(p.key, `NOT deployed: Lua syntax error: ${describeLua(bad)} (--no-check deploys anyway)`, { lua: bad }); return; }
            const n = ctx.game.installTestBuild(p, pkg, { force: !!opts.force });
            done = true;
            if (pkg.untracked.length) ctx.report(p.key, `WARN: left out, because git doesn't know them yet (git add them): ${pkg.untracked.slice(0, 5).join(", ")}` +
              (pkg.untracked.length > 5 ? ` and ${pkg.untracked.length - 5} more` : ""), { untracked: pkg.untracked });
            ctx.report(p.key, `test build ${pkg.version} in the game (${n} files changed); revert ${p.key} ${p.unreleased ? "removes it" : "puts the release back"}${logReminder(ctx, p)}`, { testBuild: pkg.version });
          });
          if (created && !done) ctx.store.remove(p.key);
        });
      } catch (e) { ctx.report(name, `ERROR: ${e.message.split("\n")[0]}`); }
    }
  },
};

module.exports = [testbuild];
