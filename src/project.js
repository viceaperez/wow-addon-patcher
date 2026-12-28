"use strict";
// A project = one patched addon (all the folders its package installs) in <store>/<key>/:
//   addon.json      metadata (below)            migrations/   the patches, in order
//   vendor.git      refs/heads/vendor = stock snapshots, refs/heads/build = vendor + active migrations,
//                   refs/deployed = what the game folder holds
//   work/           scratch checkout (edit / fix)   work.json, build-state.json, .lock
//
// addon.json: { key, name, project: { source, id, url } | null, folders: [main, ...], doc,
//               vendor: { version, tocs, fileId, fileName, fileDate, commit, recorded }, vendorHistory: [] }
const fs = require("fs"), path = require("path");
const { Git } = require("./git");
const { MigrationSet } = require("./migration-set");

const readJSON = f => JSON.parse(fs.readFileSync(f, "utf8"));
const writeJSON = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2) + "\n");

class Project {
  constructor(dir) {
    this.dir = dir;
    this.key = path.basename(dir);
    this.metaFile = path.join(dir, "addon.json");
    this.meta = Project.upgrade(readJSON(this.metaFile));
    this.git = new Git(path.join(dir, "vendor.git"));
    this.migrations = new MigrationSet(path.join(dir, "migrations"));
  }
  // The scratch checkout of one session ("work-<session>"), or the shared "work" when there's no session id.
  workName(session) { return session ? `work-${String(session).replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 48)}` : "work"; }
  // Every AddOns path a migration declares as a copy, plus the ones the last deploy wrote (a Copy line may be gone
  // since): never part of a snapshot of the game, and removed again when no active migration wants them.
  // A test build has no copies: all its files are its own.
  copyTargets() { return this.testBuild ? [] : [...new Set([...this.migrations.copyTargets(), ...(this.state("copy-targets") || [])])]; }
  // Every scratch checkout that exists: [{ name, dir }].
  workAreas() {
    return fs.existsSync(this.dir) ? fs.readdirSync(this.dir).filter(n => (n === "work" || n.startsWith("work-")) && fs.statSync(path.join(this.dir, n)).isDirectory())
      .map(name => ({ name, dir: path.join(this.dir, name) })) : [];
  }
  // Older addon.json files stored the CurseForge project under "curseforge".
  static upgrade(meta) {
    if (meta.curseforge && !meta.project) meta.project = { source: "CurseForge", id: meta.curseforge.projectId, url: meta.curseforge.url };
    delete meta.curseforge;
    return meta;
  }
  // { version, tocs, folders, at } while a test build (refs/testbuild) replaces the addon in the game, else null.
  get testBuild() { return this.state("test-build"); }
  setTestBuild(info) {
    if (info) this.setState("test-build", info);
    else fs.rmSync(path.join(this.dir, "test-build.json"), { force: true });
  }
  // Only ever installed as test builds: there's no stock version yet.
  get unreleased() { return !this.meta.vendor; }
  get folders() { const t = this.testBuild; return t ? [...new Set([...this.meta.folders, ...t.folders])] : this.meta.folders; }
  get mainFolder() { return this.meta.folders[0]; }
  save() { writeJSON(this.metaFile, this.meta); }

  state(name) { const f = path.join(this.dir, `${name}.json`); return fs.existsSync(f) ? readJSON(f) : null; }
  setState(name, value) { writeJSON(path.join(this.dir, `${name}.json`), value); }

  // Commands that write take the project lock, so two runs can't rebuild one addon at the same time.
  lock(owner) {
    const f = path.join(this.dir, ".lock");
    const mine = JSON.stringify({ pid: process.pid, time: Date.now(), owner: owner || null }) + "\n";
    // Created in one step, so of two runs starting together only one gets it.
    const take = () => { try { fs.writeFileSync(f, mine, { flag: "wx" }); return true; } catch (e) { if (e.code === "EEXIST") return false; throw e; } };
    if (!take()) {
      let l = { pid: 0, time: 0 };
      try { l = readJSON(f); } catch {
        // Being written this very moment, or just released; an old unreadable one is taken over below.
        if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < 5e3) throw new Error(`${this.key} is locked by another run`);
      }
      let alive = true; try { process.kill(l.pid, 0); } catch { alive = false; }
      if (alive && Date.now() - l.time < 15 * 60e3) throw new Error(`${this.key} is locked by another run (pid ${l.pid}${l.owner ? `, ${l.owner}` : ""})`);
      fs.rmSync(f, { force: true });
      if (!take()) throw new Error(`${this.key} is locked by another run`);
    }
    return () => fs.rmSync(f, { force: true });
  }
}

class ProjectStore {
  constructor(dir) { this.dir = dir; }

  list() {
    if (!fs.existsSync(this.dir)) return [];
    return fs.readdirSync(this.dir).filter(n => fs.existsSync(path.join(this.dir, n, "addon.json")))
      .sort((a, b) => a.localeCompare(b)).map(n => new Project(path.join(this.dir, n)));
  }
  // By key, by any of its folders, or by its upstream project id. No names = all.
  pick(names) {
    const all = this.list();
    if (!names.length) return all;
    return names.map(n => {
      const l = String(n).toLowerCase();
      const p = all.find(x => x.key.toLowerCase() === l) || all.find(x => x.folders.some(f => f.toLowerCase() === l)) ||
        all.find(x => x.meta.project && String(x.meta.project.id) === String(n));
      if (!p) throw new Error(`no project "${n}" (adopt it first)`);
      return p;
    });
  }
  create(key, { folders, entry, sourceName, doc }) {
    const dir = path.join(this.dir, key);
    if (fs.existsSync(path.join(dir, "addon.json"))) throw new Error(`${key} is already adopted`);
    fs.mkdirSync(path.join(dir, "migrations"), { recursive: true });
    Git.initBare(path.join(dir, "vendor.git"));
    writeJSON(path.join(dir, "addon.json"), {
      key, name: entry ? entry.name : key,
      project: entry ? { source: sourceName, id: entry.projectId, url: entry.url } : null,
      folders, doc: doc || null, vendor: null, vendorHistory: [],
    });
    return new Project(dir);
  }
  // A project for an addon that has no release yet: its stock version is empty.
  createUnreleased(key) {
    const p = this.create(key, { folders: [key], entry: null });
    const git = p.git, tree = git.run(["mktree"], { input: "" });
    const empty = git.commitTree(tree, [], `${key}: not released yet`);
    for (const ref of ["refs/heads/vendor", "refs/heads/build", "refs/deployed"]) git.updateRef(ref, empty);
    return p;
  }
  remove(key) { fs.rmSync(path.join(this.dir, key), { recursive: true, force: true }); }
}

module.exports = { Project, ProjectStore };
