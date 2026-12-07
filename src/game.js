"use strict";
// The game's Interface/AddOns folder: a deployment target. Reads it as a tree, says what state a project is in there,
// and writes only the files the migrations change (plus the files they copy in).
const fs = require("fs"), path = require("path");
const { writeExclude } = require("./builder");

const STATES = {
  NOT_INSTALLED: "not installed", LINKED: "linked to a repo: patch it there",
  BUILT: "built", COPIES_MISSING: "built, copies missing (deploy)", STOCK_ONLY: "stock (no active migrations)",
  STOCK: "stock (deploy)", OLDER: "older build (deploy)", NEW_VERSION: "new version (sync)",
  CHANGED: "changed in game (capture --from-game, or deploy --force)",
};
const DEPLOYABLE = new Set([STATES.BUILT, STATES.COPIES_MISSING, STATES.STOCK_ONLY, STATES.STOCK, STATES.OLDER]);

class GameFolder {
  constructor({ addonsDir, root, vendor }) {
    this.dir = addonsDir;
    this.root = root;
    this.vendor = vendor;
  }
  folders(project) { return project.folders.filter(f => fs.existsSync(path.join(this.dir, f))); }

  // The project's folders as installed, as a git tree (copied-in files left out).
  tree(project) {
    writeExclude(project);
    const folders = this.folders(project);
    return project.git.withIndex(env => {
      if (folders.length) project.git.run(["add", "-A", "--", ...folders], { env, workTree: this.dir });
      return project.git.run(["write-tree"], { env });
    });
  }

  state(project) {
    const folders = this.folders(project);
    if (!folders.length) return STATES.NOT_INSTALLED;
    if (folders.some(f => fs.lstatSync(path.join(this.dir, f)).isSymbolicLink())) return STATES.LINKED;
    const git = project.git, t = this.tree(project);
    if (t === git.tree("refs/heads/build")) {
      if (t === git.tree("refs/heads/vendor")) return STATES.STOCK_ONLY;
      return project.migrations.activeCopies().every(([, dst]) => fs.existsSync(path.join(this.dir, dst))) ? STATES.BUILT : STATES.COPIES_MISSING;
    }
    if (t === git.tree("refs/heads/vendor")) return STATES.STOCK;
    if (t === git.tree("refs/deployed")) return STATES.OLDER;
    if (this.vendor.isNewInstalled(project)) return STATES.NEW_VERSION;
    return STATES.CHANGED;
  }

  // Makes the game hold the build. Only files some migration changes (now or at the last deploy) are written.
  deploy(project, { force = false } = {}) {
    const st = this.state(project);
    if (!force && !DEPLOYABLE.has(st)) throw new Error(`${project.key} is "${st}" in the game: not deploying`);
    const git = project.git;
    const vendor = git.rev("refs/heads/vendor"), build = git.rev("refs/heads/build"), deployed = git.rev("refs/deployed");
    const files = new Set([...git.diffNames(vendor, build), ...git.diffNames(vendor, deployed), ...(force ? git.diffNames(this.tree(project), build) : [])]);
    this.writeFrom(project, build, files);
    const keep = new Set(project.migrations.activeCopies().map(c => c[1]));
    for (const t of project.migrations.copyTargets()) if (!keep.has(t)) this.removeCopy(t);
    for (const [src, dst] of project.migrations.activeCopies()) this.copyIn(src, dst);
    git.updateRef("refs/deployed", build);
    return files.size;
  }

  // Puts the stock files back and removes copied-in files.
  revert(project) {
    const git = project.git;
    const vendor = git.rev("refs/heads/vendor"), build = git.rev("refs/heads/build"), deployed = git.rev("refs/deployed");
    const files = new Set([...git.diffNames(vendor, build), ...git.diffNames(vendor, deployed)]);
    this.writeFrom(project, vendor, files);
    for (const t of project.migrations.copyTargets()) this.removeCopy(t);
    git.updateRef("refs/deployed", vendor);
    return files.size;
  }

  // Records what the game holds now as the deployed state (after edits captured straight from it).
  markDeployed(project, message) {
    const git = project.git, t = this.tree(project);
    if (t === git.tree("refs/heads/build")) { git.updateRef("refs/deployed", "refs/heads/build"); return true; }
    git.updateRef("refs/deployed", git.commitTree(t, [git.rev("refs/deployed")], message));
    return false;
  }

  writeFrom(project, ref, files) {
    for (const f of files) {
      const target = path.join(this.dir, f), blob = project.git.blob(ref, f);
      if (blob === null) { fs.rmSync(target, { force: true }); continue; }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, blob);
    }
  }
  copyIn(src, dst) {
    const from = path.resolve(this.root, src), to = path.join(this.dir, dst);
    if (!fs.existsSync(from)) throw new Error(`copy source missing: ${src}`);
    fs.rmSync(to, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { recursive: true });
  }
  // Removes a copied-in file or folder and the folders it leaves empty (never the addon folder itself).
  removeCopy(dst) {
    fs.rmSync(path.join(this.dir, dst), { recursive: true, force: true });
    for (let d = path.posix.dirname(dst); d.includes("/"); d = path.posix.dirname(d)) {
      const abs = path.join(this.dir, d);
      if (!fs.existsSync(abs) || fs.readdirSync(abs).length) break;
      fs.rmdirSync(abs);
    }
  }
}

module.exports = { GameFolder, STATES };
