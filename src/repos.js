"use strict";
// Git repos the config names as file sources (the "repos" key): a library you develop, say, whose copies in the game
// should come from one chosen commit, branch or tag instead of whatever its working tree holds right now.
const { Git } = require("./git");

class SourceRepos {
  // repos: { name: { path: absolute repo folder, ref: default commit / branch / tag } }
  constructor(repos) { this.repos = repos || {}; }

  get(name) {
    const r = this.repos[name];
    if (!r) throw new Error(`no repo "${name}" in the config's "repos"`);
    return r;
  }
  git(name) { const cwd = this.get(name).path; return { run: (args, o = {}) => new Git(null).run(args, { ...o, cwd }) }; }

  // The commit a ref names now (a branch follows its tip; a commit id stays put).
  resolve(name, ref) {
    try { return this.git(name).run(["rev-parse", "--verify", "-q", `${ref}^{commit}`]); }
    catch { throw new Error(`${name}: "${ref}" is not a commit, branch or tag of ${this.get(name).path}`); }
  }
  // The git tree (or blob) id of <sub> at <commit>: same id = same files.
  treeId(name, commit, sub) {
    try { return this.git(name).run(["rev-parse", "--verify", "-q", `${commit}:${sub}`]); }
    catch { throw new Error(`${name}: no "${sub}" at ${commit.slice(0, 7)}`); }
  }

  // A "# Copy:" source that names a configured repo: "<repo>:<path>" (its configured ref) or "<repo>@<ref>:<path>".
  // Anything else (a plain path, "C:/..." included) is not one: null.
  parse(src) {
    const m = /^([^:@\\/]{2,})(?:@([^:]+))?:(.+)$/.exec(src);
    if (!m || !this.repos[m[1]]) return null;
    return { repo: m[1], ref: m[2] || this.repos[m[1]].ref, path: m[3].replace(/^\/+|\/+$/g, "") };
  }
  // What <sub> is at <ref> now: { commit, tree, isFile }.
  locate({ repo, ref, path: sub }) {
    const commit = this.resolve(repo, ref), tree = this.treeId(repo, commit, sub);
    return { commit, tree, isFile: this.git(repo).run(["cat-file", "-t", tree]) === "blob" };
  }

  // The files under <sub> at <commit>, as a checkout of that repo would write them (its line-ending settings applied):
  // [{ rel: path inside <sub>, data: Buffer }]. A single file comes back as its own name.
  files(name, commit, sub) {
    const git = this.git(name);
    const entries = git.run(["ls-tree", "-r", "-z", "--full-tree", commit, "--", sub]).split("\0").filter(Boolean);
    if (!entries.length) throw new Error(`${name}: no "${sub}" at ${commit.slice(0, 7)}`);
    return entries.map(e => {
      const [meta, file] = e.split("\t"), mode = meta.split(" ")[0];
      if (mode === "120000" || mode === "160000") throw new Error(`${name}: ${file} is a ${mode === "120000" ? "symlink" : "submodule"}: not supported`);
      const rel = file === sub ? file.split("/").pop() : file.slice(sub.replace(/\/$/, "").length + 1);
      return { rel, data: git.run(["cat-file", "--filters", `${commit}:${file}`], { buffer: true }) };
    });
  }
}

module.exports = { SourceRepos };
