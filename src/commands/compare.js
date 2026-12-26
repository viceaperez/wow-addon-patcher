"use strict";
// Read-only views of what changed: history (the stock versions recorded), diff (stock vs build, an update, the game).
const history = {
  name: "history", usage: "history <project>...", summary: "the stock versions recorded for a project, and how much each update changed",
  run(ctx, args) {
    if (!args.length) throw new Error("which project? (history <project>)");
    for (const p of ctx.store.pick(args)) {
      const versions = (p.meta.vendorHistory || []).map((v, i, all) => {
        const prev = i ? all[i - 1].commit : null;
        const stat = prev ? p.git.run(["diff", "--shortstat", prev, v.commit]) : "first snapshot";
        return { version: v.version, fileId: v.fileId || null, recorded: v.recorded, commit: v.commit, changes: stat || "no file changes" };
      });
      if (ctx.json) { ctx.report(p.key, `${versions.length} versions`, { kind: "history", versions }); continue; }
      ctx.log(`\n${p.key}`);
      for (const v of versions) ctx.log(`  ${v.recorded}  ${String(v.version).padEnd(16)} ${v.fileId ? `file ${v.fileId}  ` : ""}${v.commit.slice(0, 7)}  ${v.changes}`);
    }
  },
};

// The two trees a diff compares: [from, to, what it shows].
function sides(ctx, p, opts) {
  const git = p.git;
  if (opts.update) {
    if (!git.rev("refs/heads/vendor~1")) throw new Error(`${p.key} has only one stock version: no update to compare`);
    return [git.tree("refs/heads/vendor~1"), git.tree("refs/heads/vendor"), "what the last update changed in the stock files"];
  }
  if (opts.game && p.testBuild) return [git.tree("refs/testbuild"), ctx.game.tree(p), "what differs in the game from the test build"];
  if (opts.game) return [git.tree("refs/deployed") || git.tree("refs/heads/build"), ctx.game.tree(p), "what differs in the game from the last deploy"];
  return [git.tree("refs/heads/vendor"), git.tree("refs/heads/build"), "what the active migrations change in the stock files"];
}

const diff = {
  name: "diff", usage: "diff <project> [<AddOns path>...] [--update | --game] [--stat]",
  summary: "stock vs build (what your migrations change); --update: what the last addon update changed; --game: hand edits since the last deploy",
  run(ctx, [name, ...paths], opts) {
    if (!name) throw new Error("which project? (diff <project>)");
    if (opts.update && opts.game) throw new Error("--update or --game, not both");
    const p = ctx.store.pick([name])[0];
    const [from, to, what] = sides(ctx, p, opts);
    const filter = paths.length ? ["--", ...paths] : [];
    const files = from && to ? p.git.run(["diff", "--name-status", "--no-renames", from, to, ...filter]).split("\n").filter(Boolean)
      .map(l => { const [status, file] = l.split("\t"); return { status, file }; }) : [];
    const patch = opts.stat || !files.length ? "" : p.git.run(["diff", "--no-renames", from, to, ...filter]);
    if (ctx.json) { ctx.report(p.key, `${files.length} files: ${what}`, { kind: "diff", what, files, ...(opts.stat ? {} : { patch }) }); return; }
    ctx.log(`${p.key}: ${files.length} files: ${what}`);
    if (opts.stat) for (const f of files) ctx.log(`  ${f.status}  ${f.file}`);
    else if (patch) ctx.log(patch);
  },
};

module.exports = [history, diff];
