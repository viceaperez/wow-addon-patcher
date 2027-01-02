"use strict";
// Thin adapter over the git CLI. Everything the tool stores goes through here.
const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");

const IDENTITY = {
  GIT_AUTHOR_NAME: "wow-addon-patcher", GIT_AUTHOR_EMAIL: "wow-addon-patcher@localhost",
  GIT_COMMITTER_NAME: "wow-addon-patcher", GIT_COMMITTER_EMAIL: "wow-addon-patcher@localhost",
};

class GitError extends Error {
  constructor(args, err) {
    const output = `${err.stdout || ""}${err.stderr || ""}`.toString().trim();
    super(output.split("\n").slice(0, 3).join(" / ") || err.message);
    this.args = args;
    this.output = output;
  }
}

class Git {
  // gitDir: a repository's git directory, or null to run in cwd (e.g. `-C <worktree>` passed in args).
  constructor(gitDir) { this.gitDir = gitDir; }

  run(args, o = {}) {
    const full = [...(this.gitDir ? [`--git-dir=${this.gitDir}`] : []), ...(o.workTree ? [`--work-tree=${o.workTree}`] : []), ...args];
    try {
      const out = execFileSync("git", full, {
        cwd: o.cwd || o.workTree || this.gitDir || process.cwd(),
        env: { ...process.env, ...IDENTITY, ...(o.env || {}) },
        input: o.input, maxBuffer: 1 << 30, stdio: ["pipe", "pipe", "pipe"], encoding: o.buffer ? "buffer" : "utf8",
      });
      return o.buffer ? out : out.trim();
    } catch (e) { throw new GitError(full, e); }
  }
  try(args, o) { try { return this.run(args, o); } catch { return null; } }

  rev(ref) { return this.try(["rev-parse", "--verify", "-q", ref]); }
  tree(ref) { return ref ? this.rev(`${ref}^{tree}`) : null; }
  updateRef(ref, target) { this.run(["update-ref", ref, target]); }
  commitTree(tree, parents, message) {
    return this.run(["commit-tree", tree, ...parents.filter(Boolean).flatMap(p => ["-p", p]), "-m", message]);
  }
  blob(ref, file) { return this.try(["cat-file", "blob", `${ref}:${file}`], { buffer: true }); }
  diffNames(a, b) {
    return a && b ? this.run(["diff-tree", "-r", "-z", "--name-only", "--no-renames", a, b]).split("\0").filter(Boolean) : [];
  }
  // Byte-exact patch between two trees (binary-safe, full blob ids so it can be applied with --3way later).
  diff(a, b, o = {}) {
    const prefixes = o.prefix ? [`--src-prefix=a/${o.prefix}`, `--dst-prefix=b/${o.prefix}`] : [];
    return this.run(["diff-tree", "-p", "--binary", "--full-index", "--no-renames", ...prefixes, a, b], { buffer: true });
  }

  // Runs fn with a private, throwaway index, so nothing ever needs a checkout.
  withIndex(fn) {
    const file = path.join(os.tmpdir(), `wap-index-${process.pid}-${Math.random().toString(36).slice(2)}`);
    try { return fn({ GIT_INDEX_FILE: file }); } finally { fs.rmSync(file, { force: true }); }
  }

  // tree with its top-level entry <name> replaced by <subtree> (removed when subtree is null).
  replaceTop(tree, name, subtree) {
    const lines = (tree ? this.run(["ls-tree", tree]).split("\n") : []).filter(l => l && l.split("\t")[1] !== name);
    if (subtree) lines.push(`040000 tree ${subtree}\t${name}`);
    return this.run(["mktree"], { input: lines.join("\n") + "\n" });
  }

  fileNames(tree) { return this.run(["ls-tree", "-r", "-z", "--name-only", tree]).split("\0").filter(Boolean); }
  // tree with each of <files> as it is in <ref> (removed when <ref> doesn't have it).
  replaceFiles(tree, ref, files) {
    if (!files.length) return tree;
    return this.withIndex(env => {
      this.run(["read-tree", tree], { env });
      const entries = files.map(f => {
        const m = /^(\d+) blob (\w+)\t/.exec(this.run(["--literal-pathspecs", "ls-tree", "-z", ref, "--", f]));
        return m ? `${m[1]} ${m[2]}\t${f}\0` : `0 ${"0".repeat(40)}\t${f}\0`; // mode 0 removes it
      });
      this.run(["update-index", "-z", "--index-info"], { env, input: entries.join("") });
      return this.run(["write-tree"], { env });
    });
  }

  // Applies a patch onto <tree> and returns the new tree. Throws ApplyConflict naming the clashing files.
  applyOnto(tree, patch, o = {}) {
    const tmp = path.join(os.tmpdir(), `wap-${process.pid}-${Math.random().toString(36).slice(2)}.patch`);
    fs.writeFileSync(tmp, patch);
    try {
      return this.withIndex(env => {
        const ro = { env, cwd: o.cwd };
        this.run(["read-tree", tree], ro);
        const extra = [...(o.directory ? [`--directory=${o.directory}`] : []), ...(o.strip ? [`-p${o.strip}`] : []), ...(o.reverse ? ["-R"] : [])];
        if (o.checkOnly) { this.run(["apply", "--cached", "--check", ...extra, tmp], ro); return tree; }
        try { this.run(["apply", "--cached", ...extra, ...(o.threeWay ? ["--3way"] : []), tmp], ro); }
        catch (e) { throw new ApplyConflict(e); }
        return this.run(["write-tree"], ro);
      });
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  canApply(tree, patch, o = {}) {
    try { this.applyOnto(tree, patch, { ...o, checkOnly: true }); return true; } catch { return false; }
  }

  static initBare(dir) {
    new Git(null).run(["init", "-q", "--bare", dir]);
    const g = new Git(dir);
    // Keep the addons' bytes exactly as shipped (CRLF or LF).
    g.run(["config", "core.autocrlf", "false"]);
    g.run(["config", "core.safecrlf", "false"]);
    g.run(["config", "gc.auto", "0"]);
    return g;
  }
}

class ApplyConflict extends Error {
  constructor(gitError) {
    const files = [...(gitError.output || "").matchAll(/^(?:U (.+)|error: (.+))$/gm)].map(m => m[1] || m[2]);
    super(files.join("; ") || gitError.message);
    this.files = files;
  }
}

module.exports = { Git, GitError, ApplyConflict };
