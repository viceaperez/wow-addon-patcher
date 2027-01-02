"use strict";
// The game's Interface/AddOns folder: a deployment target. Reads it as a tree, says what state a project is in there,
// and writes only the files the migrations change (plus the files they copy in).
const fs = require("fs"), path = require("path");
const { writeExclude } = require("./builder");

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const STATES = {
  NOT_INSTALLED: "not installed",
  BUILT: "built", COPIES_MISSING: "built, copies missing (deploy)", STOCK_ONLY: "stock (no active migrations)",
  STOCK: "stock (deploy)", OLDER: "older build (deploy)", NEW_VERSION: "new version (sync)",
  CHANGED: "changed in game (capture --from-game, or deploy --force)",
  COPIES_OUTDATED: "built, copies outdated (deploy)",
  TEST_BUILD: "test build (revert ends it)", TEST_CHANGED: "test build, changed in game (testbuild --force, or revert --force)",
};
const DEPLOYABLE = new Set([STATES.BUILT, STATES.COPIES_MISSING, STATES.COPIES_OUTDATED, STATES.STOCK_ONLY, STATES.STOCK, STATES.OLDER]);

class GameFolder {
  // repos: SourceRepos, for copies taken from a configured repo at a ref ("<repo>[@<ref>]:<path>").
  // ignore: files in AddOns that something else keeps rewriting (see config.js).
  constructor({ addonsDir, root, vendor, repos = null, ignore = [] }) {
    this.dir = addonsDir;
    this.root = root;
    this.vendor = vendor;
    this.repos = repos;
    this.ignore = ignore;
  }
  repoSource(src) { return this.repos ? this.repos.parse(src) : null; }
  folders(project) { return project.folders.filter(f => fs.existsSync(path.join(this.dir, f))); }

  // Installed folders that are a junction or symlink to somewhere else (e.g. a git repo of your own): { folder: target }.
  // Deploys write through the link, so migrations land in that folder's working tree.
  links(project) {
    const out = {};
    for (const f of this.folders(project)) {
      const p = path.join(this.dir, f);
      if (fs.lstatSync(p).isSymbolicLink()) out[f] = fs.realpathSync(p);
    }
    return out;
  }

  // The configured files to ignore in this project: { ignored: Set, patched: Set } of paths, spelled as in the trees.
  // One that a migration changes can't be ignored: the patch has to be seen and written.
  ignoredFiles(project, tree = null) {
    const git = project.git, vendor = git.tree("refs/heads/vendor"), build = git.tree("refs/heads/build");
    const want = new Set(this.ignore.map(f => f.toLowerCase())), ignored = new Set(), patched = new Set();
    if (!vendor || !project.folders.some(f => [...want].some(w => w.startsWith(`${f.toLowerCase()}/`)))) return { ignored, patched };
    const changed = new Set(git.diffNames(vendor, build));
    for (const f of new Set([vendor, build, tree].filter(Boolean).flatMap(t => git.fileNames(t))))
      if (want.has(f.toLowerCase())) (changed.has(f) ? patched : ignored).add(f);
    return { ignored, patched };
  }

  // The project's folders as installed, as a git tree (copied-in files left out). Ignored files read as the stock
  // version we know, whatever the game holds.
  tree(project) {
    writeExclude(project);
    const git = project.git, links = this.links(project);
    const plain = this.folders(project).filter(f => !links[f]);
    let tree = git.withIndex(env => {
      if (plain.length) git.run(["add", "-A", "--", ...plain], { env, workTree: this.dir });
      return git.run(["write-tree"], { env });
    });
    // git doesn't follow a link (one to a repo becomes a single "embedded repository" entry): read it where it points.
    for (const [folder, target] of Object.entries(links)) {
      const skip = project.copyTargets().filter(t => t.startsWith(`${folder}/`)).map(t => `:(exclude)${t.slice(folder.length + 1)}`);
      const sub = git.withIndex(env => {
        git.run(["add", "-A", "--", ".", ...skip], { env, workTree: target });
        return git.run(["write-tree"], { env });
      });
      tree = git.replaceTop(tree, folder, sub === EMPTY_TREE ? null : sub);
    }
    return git.replaceFiles(tree, "refs/heads/vendor", [...this.ignoredFiles(project, tree).ignored]);
  }

  state(project) {
    const folders = this.folders(project);
    if (!folders.length) return STATES.NOT_INSTALLED;
    const git = project.git, t = this.tree(project), test = project.testBuild;
    if (test && t === git.tree("refs/testbuild")) return STATES.TEST_BUILD;
    if (t === git.tree("refs/heads/build")) {
      if (t === git.tree("refs/heads/vendor")) return STATES.STOCK_ONLY;
      const copies = project.migrations.activeCopies();
      if (!copies.every(([, dst]) => fs.existsSync(path.join(this.dir, dst)))) return STATES.COPIES_MISSING;
      return this.outdatedCopies(project).length ? STATES.COPIES_OUTDATED : STATES.BUILT;
    }
    if (t === git.tree("refs/heads/vendor")) return STATES.STOCK;
    if (t === git.tree("refs/deployed")) return STATES.OLDER;
    if (this.vendor.isNewInstalled(project)) return STATES.NEW_VERSION;
    return test ? STATES.TEST_CHANGED : STATES.CHANGED;
  }

  // Makes the game hold the build. Only files some migration changes (now or at the last deploy) are written.
  deploy(project, { force = false } = {}) {
    const st = this.state(project), { ignored } = this.ignoredFiles(project);
    if (!force && !DEPLOYABLE.has(st)) throw new Error(`${project.key} is "${st}" in the game: not deploying`);
    const git = project.git;
    const vendor = git.rev("refs/heads/vendor"), build = git.rev("refs/heads/build"), deployed = git.rev("refs/deployed");
    const files = new Set([...git.diffNames(vendor, build), ...git.diffNames(vendor, deployed), ...(force ? git.diffNames(this.tree(project), build) : [])]);
    this.writeFrom(project, build, [...files].filter(f => !ignored.has(f)));
    const keep = new Set(project.migrations.activeCopies().map(c => c[1]));
    for (const t of project.copyTargets()) if (!keep.has(t)) this.removeCopy(t);
    const copied = {};
    for (const [src, dst] of project.migrations.activeCopies()) { const r = this.copyIn(src, dst); if (r) copied[dst] = r; }
    project.setState("copies", copied);
    project.setState("copy-targets", [...keep]);
    git.updateRef("refs/deployed", build);
    return files.size;
  }

  // Puts the stock files back and removes copied-in files.
  revert(project) {
    const git = project.git;
    const vendor = git.rev("refs/heads/vendor"), build = git.rev("refs/heads/build"), deployed = git.rev("refs/deployed");
    const files = new Set([...git.diffNames(vendor, build), ...git.diffNames(vendor, deployed)]), { ignored } = this.ignoredFiles(project);
    this.writeFrom(project, vendor, [...files].filter(f => !ignored.has(f)));
    for (const t of project.copyTargets()) this.removeCopy(t);
    project.setState("copies", {});
    project.setState("copy-targets", []);
    git.updateRef("refs/deployed", vendor);
    return files.size;
  }

  // The state, after forgetting a test build that is no longer there (the release was reinstalled over it, or removed).
  settle(project) {
    const st = this.state(project);
    if (project.testBuild && ![STATES.TEST_BUILD, STATES.TEST_CHANGED, STATES.NEW_VERSION].includes(st)) project.setTestBuild(null);
    return st;
  }

  // Makes the game hold exactly the package <pkg> (see packager.js) instead of the build. Returns the files changed.
  installTestBuild(project, pkg, { force = false } = {}) {
    const st = this.settle(project), git = project.git;
    if (st === STATES.NEW_VERSION) throw new Error(`${project.key} has a new release in the game: sync it first`);
    if (!force && [STATES.CHANGED, STATES.TEST_CHANGED].includes(st)) throw new Error(`${project.key} was changed in the game by hand: --force throws those edits away`);
    const linked = Object.keys(this.links(project));
    if (linked.length) throw new Error(`${linked.join(", ")} is a link: a test build would write into the folder it points to`);
    const foreign = pkg.folders.filter(f => !project.folders.includes(f) && fs.existsSync(path.join(this.dir, f)));
    if (foreign.length) throw new Error(`the package has the folder ${foreign.join(", ")}, which another addon already has in the game`);
    for (const t of project.copyTargets()) this.removeCopy(t);
    const before = this.tree(project);
    project.setState("copies", {});
    project.setState("copy-targets", []);
    // Recorded before writing, so a run that's cut short reads as a changed test build, not as hand edits.
    project.setTestBuild({ version: pkg.version, tocs: pkg.tocs, folders: pkg.folders, at: new Date().toISOString() });
    const tree = git.withIndex(env => {
      git.run(["-c", "core.fileMode=false", "add", "-A", "-f", "--", "."], { env, workTree: pkg.dir });
      return git.run(["write-tree"], { env });
    });
    git.updateRef("refs/testbuild", git.commitTree(tree, [], `${project.key} test build ${pkg.version}`));
    const { ignored } = this.ignoredFiles(project, tree);
    const files = git.diffNames(before, tree).filter(f => !ignored.has(f) || !fs.existsSync(path.join(this.dir, f)));
    this.writeFrom(project, tree, files, pkg.dir);
    // What the game folder reads as from here on (ignore rules on this machine may hide a file).
    git.updateRef("refs/testbuild", git.commitTree(this.tree(project), [], `${project.key} test build ${pkg.version}`));
    return files.length;
  }

  // Puts the stock files back in place of a test build (none, for an addon that was never released).
  revertTestBuild(project, { force = false } = {}) {
    const st = this.state(project), git = project.git;
    if (st === STATES.NEW_VERSION) throw new Error(`${project.key} has a new release in the game: sync drops the test build`);
    if (st === STATES.TEST_CHANGED && !force) throw new Error("the test build was changed in the game by hand: --force throws those edits away");
    const vendor = git.rev("refs/heads/vendor"), files = git.diffNames(this.tree(project), vendor);
    this.writeFrom(project, vendor, files);
    git.updateRef("refs/deployed", vendor);
    project.setTestBuild(null);
    return files.length;
  }

  // Forgets a test build that a release was installed over; <released>: the release's folders. Folders only the test
  // build had are removed, unless they were edited.
  dropTestBuild(project, released) {
    const git = project.git, test = project.testBuild, now = this.tree(project);
    for (const f of test.folders.filter(x => !released.includes(x)))
      if (git.rev(`${now}:${f}`) && git.rev(`${now}:${f}`) === git.rev(`refs/testbuild:${f}`)) fs.rmSync(path.join(this.dir, f), { recursive: true, force: true });
    project.setTestBuild(null);
    return test.version;
  }

  // Records what the game holds now as the deployed state (after edits captured straight from it).
  markDeployed(project, message) {
    const git = project.git, t = this.tree(project);
    if (t === git.tree("refs/heads/build")) { git.updateRef("refs/deployed", "refs/heads/build"); return true; }
    git.updateRef("refs/deployed", git.commitTree(t, [git.rev("refs/deployed")], message));
    return false;
  }

  // dir: a folder that holds the same files as <ref>, quicker to read from.
  writeFrom(project, ref, files, dir = null) {
    for (const f of files) {
      const target = path.join(this.dir, f), from = dir && path.join(dir, f);
      const blob = !dir ? project.git.blob(ref, f) : fs.existsSync(from) ? fs.readFileSync(from) : null;
      if (blob === null) { fs.rmSync(target, { force: true }); this.pruneEmpty(path.dirname(target)); continue; }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, blob);
    }
  }
  // Removes <dir> and the folders above it, inside AddOns, that are empty.
  pruneEmpty(dir) {
    for (let d = dir; path.relative(this.dir, d) && !path.relative(this.dir, d).startsWith(".."); d = path.dirname(d)) {
      if (!fs.existsSync(d)) continue;
      if (fs.lstatSync(d).isSymbolicLink() || fs.readdirSync(d).length) break;
      fs.rmdirSync(d);
    }
  }
  // What the deployed repo copies hold: { dst: { repo, ref, commit, tree } } (plain-path copies aren't recorded).
  repoCopies(project) { return project.state("copies") || {}; }
  // Active repo copies whose ref now points at other files than the ones deployed: [dst].
  outdatedCopies(project) {
    const held = this.repoCopies(project);
    return project.migrations.activeCopies().filter(([src, dst]) => {
      const s = this.repoSource(src);
      if (!s) return false;
      const h = held[dst];
      if (!h || h.repo !== s.repo || h.ref !== s.ref) return true;
      try { return this.repos.locate(s).tree !== h.tree; } catch { return true; }
    }).map(([, dst]) => dst);
  }

  // Copies <src> to AddOns/<dst>. A repo source is taken from its ref's commit; returns what was copied, for the record.
  copyIn(src, dst) {
    const to = path.join(this.dir, dst), s = this.repoSource(src);
    if (s) {
      const at = this.repos.locate(s), files = this.repos.files(s.repo, at.commit, s.path);
      fs.rmSync(to, { recursive: true, force: true });
      for (const f of files) {
        const p = at.isFile ? to : path.join(to, ...f.rel.split("/"));
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, f.data);
      }
      return { repo: s.repo, ref: s.ref, commit: at.commit, tree: at.tree };
    }
    const from = path.resolve(this.root, src);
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
