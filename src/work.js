"use strict";
// work/: a detached checkout (a worktree of vendor.git) to write or repair a migration in. Each session gets its own
// (work-<session>/, from the config's sessionEnv), so runs editing the same addon don't share one; without a session
// id it is work/. <name>.json says what it is for: { base: <commit it started from>, replacing: <migration id> | null, session }.
const fs = require("fs"), path = require("path");
const { Git } = require("./git");

class WorkArea {
  constructor(project, session = null) {
    this.project = project;
    this.name = project.workName(session);
    // A session that started an edit in the shared work/ (before work folders were per session) keeps it until done.
    if (session && !fs.existsSync(path.join(project.dir, this.name))) {
      const shared = project.state("work");
      if (shared && shared.session === session && fs.existsSync(path.join(project.dir, "work"))) this.name = "work";
    }
    this.dir = path.join(project.dir, this.name);
    this.git = new Git(null);
  }
  exists() { return fs.existsSync(this.dir); }
  info() { return this.project.state(this.name); }
  dirty() { return this.exists() && !!this.git.run(["-C", this.dir, "status", "--porcelain"]); }

  // Checks out <commit>. Refuses to throw away edits not captured yet unless discard.
  prepare(commit, { replacing = null, session = null, discard = false } = {}) {
    if (!this.exists()) this.project.git.run(["worktree", "add", "-q", "--detach", this.dir, commit]);
    else {
      if (!discard && this.dirty())
        throw new Error(`${this.dir} has edits not captured yet: capture them, or discard ${this.project.key} --force`);
      for (const args of [["reset", "-q"], ["checkout", "-q", "--detach", "-f", commit], ["clean", "-q", "-fd"]]) this.git.run(["-C", this.dir, ...args]);
    }
    this.project.setState(this.name, { base: commit, replacing, session });
  }

  // Removes this checkout and what it was for. Refuses edits not captured yet unless force.
  remove({ force = false } = {}) {
    if (!this.exists()) return false;
    if (!force && this.dirty()) throw new Error(`${this.dir} has edits not captured yet: capture them, or discard --force`);
    this.project.git.run(["worktree", "remove", "--force", this.dir]);
    fs.rmSync(path.join(this.project.dir, `${this.name}.json`), { force: true });
    return true;
  }

  // Applies a patch with conflict markers where it clashes; returns the conflicting files.
  applyWithMarkers(patchFile) {
    try { this.git.run(["-C", this.dir, "apply", "--3way", patchFile]); return []; }
    catch (e) { return [...(e.output || "").matchAll(/^U (.+)$/gm)].map(m => m[1]); }
  }

  // The edited files as a tree, read through a throwaway index so work/ itself is left as it is.
  tree() {
    return this.git.withIndex(env => {
      const o = { env, cwd: this.dir };
      this.git.run(["read-tree", "HEAD"], o);
      this.git.run(["add", "-A"], o);
      if (this.git.try(["grep", "--cached", "-l", "-E", "^(<<<<<<<|>>>>>>>)( |$)"], o)) throw new Error("conflict markers left in work/");
      return this.git.run(["write-tree"], o);
    });
  }
}

module.exports = { WorkArea };
