"use strict";
// adopt: start managing an installed addon.
//   adopt <Folder>                                  the installed copy is stock: snapshot it as the vendor version
//   adopt <Folder> --repo <git repo> --stock <ref>  the main folder's stock files come from that ref instead
//                  [--patched <ref> --source <who>] and the commits stock..patched become migrations, in order
//   adopt <Folder> --stock-zip <release.zip>        the stock files come from the addon's release zip (for an install
//                  you already patched: capture --from-game afterwards turns your edits into a migration)
// The repo's root is the addon's main folder. The other folders of the package are taken from the game as installed.
const fs = require("fs"), os = require("os"), path = require("path");
const { readZip } = require("../zip");
const { Git } = require("../git");
const { build } = require("../builder");
const { STATES } = require("../game");

function packageFolders(ctx, folder) {
  const entry = ctx.source.byFolder(folder);
  const installed = (entry ? entry.folders : [folder]).filter(f => fs.existsSync(path.join(ctx.game.dir, f)));
  if (!installed.includes(folder)) throw new Error(`${folder} is not installed in ${ctx.game.dir}`);
  return { entry, folders: [folder, ...installed.filter(f => f !== folder).sort()] };
}

// The package's folders as the release zip has them, put into <tree> (folders the zip lacks stay as installed).
function stockFromZip(p, tree, zipFile) {
  const files = readZip(zipFile).filter(e => p.folders.includes(e.name.split("/")[0]));
  if (!files.length) throw new Error(`${zipFile} has none of the folders ${p.folders.join(", ")} at its top level`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wap-zip-"));
  try {
    for (const e of files) {
      const to = path.join(dir, ...e.name.split("/"));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, e.data);
    }
    const all = p.git.withIndex(env => {
      p.git.run(["add", "-A", "--", "."], { env, workTree: dir });
      return p.git.run(["write-tree"], { env });
    });
    const inZip = [...new Set(files.map(e => e.name.split("/")[0]))];
    for (const folder of inZip) tree = p.git.replaceTop(tree, folder, p.git.rev(`${all}:${folder}`));
    return { tree, folders: inZip };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function importCommits(ctx, p, folder, from, to, author) {
  const commits = p.git.run(["rev-list", "--reverse", `${from}..${to}`]).split("\n").filter(Boolean);
  for (const c of commits) {
    const subject = p.git.run(["log", "-1", "--format=%s", c]);
    const body = p.git.run(["log", "-1", "--format=%b", c]).split("\n").map(s => s.trim()).filter(Boolean);
    const when = new Date(p.git.run(["log", "-1", "--format=%cI", c]));
    p.migrations.create(subject.replace(/\(.*?\)/g, ""), {
      Title: subject, Source: author, Session: ctx.config.session, Created: when.toISOString().slice(0, 10), Status: "active",
      Notes: [`imported from commit ${c.slice(0, 7)}`, ...body],
    }, p.git.diff(`${c}^`, c, { prefix: `${folder}/` }), when);
  }
  return commits.length;
}

const adopt = {
  name: "adopt", usage: "adopt <Folder> [--key name] [--doc file] [--repo <git repo> --stock <ref> [--patched <ref> --source <who>] | --stock-zip <release.zip>]",
  summary: "start managing an installed addon (optionally importing its patches from a git repo)",
  run(ctx, [folder], opts) {
    if (!folder) throw new Error("which addon folder?");
    if (opts.patched) ctx.author(opts);
    if ((opts.stock || opts.patched) && !opts.repo) throw new Error("--stock / --patched need --repo");
    if (opts["stock-zip"] && opts.repo) throw new Error("--stock-zip or --repo, not both");
    if (opts["stock-zip"] === true) throw new Error("--stock-zip needs the release zip's path");
    const zipFile = opts["stock-zip"] ? path.resolve(String(opts["stock-zip"])) : null;
    if (zipFile && !fs.existsSync(zipFile)) throw new Error(`not found: ${zipFile}`);
    const { entry, folders } = packageFolders(ctx, folder);
    const key = opts.key || folder;
    const p = ctx.store.create(key, { folders, entry, sourceName: ctx.source.name, doc: opts.doc });
    try {
      let tree = ctx.game.tree(p);
      if (opts.repo) {
        const repo = path.resolve(opts.repo);
        const gitDir = fs.existsSync(path.join(repo, ".git")) ? path.join(repo, ".git") : repo;
        p.git.run(["fetch", "-q", "--no-tags", gitDir, `+${opts.stock || "HEAD"}:refs/import/stock`,
          ...(opts.patched ? [`+${opts.patched}:refs/import/patched`] : [])]);
        tree = p.git.replaceTop(tree, folder, p.git.tree("refs/import/stock"));
      }
      let fromZip = null;
      if (zipFile) ({ tree, folders: fromZip } = stockFromZip(p, tree, zipFile));
      ctx.vendor.record(p, tree);
      const n = opts.patched ? importCommits(ctx, p, folder, "refs/import/stock", "refs/import/patched", ctx.author(opts)) : 0;
      const r = build(p);
      if (opts.patched && p.git.rev(`refs/heads/build:${folder}`) !== p.git.tree("refs/import/patched"))
        throw new Error(`the imported migrations don't rebuild ${opts.patched} exactly (${r.results.map(x => x.outcome).join(", ")})`);
      const st = ctx.game.state(p);
      if ([STATES.BUILT, STATES.COPIES_MISSING, STATES.STOCK_ONLY].includes(st)) p.git.updateRef("refs/deployed", "refs/heads/build");
      else if (st === STATES.STOCK) p.git.updateRef("refs/deployed", "refs/heads/vendor");
      ctx.report(p.key, `adopted (${entry ? `${ctx.source.name} ${entry.projectId}` : "no upstream project"}, vendor ${p.meta.vendor.version}, ` +
        `folders ${folders.join(", ")}${n ? `, ${n} migrations imported` : ""}${fromZip ? `, stock from ${path.basename(zipFile)}` : ""}); game: ${st}`);
      if (fromZip && st === STATES.CHANGED) ctx.report(p.key, `the game differs from the zip's files: capture ${p.key} --from-game --title "..." --source ... keeps those edits as a migration`);
    } catch (e) {
      ctx.store.remove(key); // half-made: start clean next time
      throw e;
    }
  },
};

module.exports = [adopt];
