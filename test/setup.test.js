"use strict";
// init and doctor against a generated machine: a WoW install with several clients and a CurseForge app file.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { main } = require("../src/cli");
const { Fixture } = require("./fixture");
const { tocSuffixStats, guessTocSuffixes } = require("../src/discover");

function machine(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wap-setup-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const wow = path.join(root, "World of Warcraft");
  const addon = (client, folder, tocs) => {
    const dir = path.join(wow, client, "Interface", "AddOns", folder);
    fs.mkdirSync(dir, { recursive: true });
    for (const t of tocs) fs.writeFileSync(path.join(dir, `${folder}${t}.toc`), "## Interface: 1\n## Version: 1.0\n");
  };
  addon("_retail_", "Foo", ["", "_Mainline", "_Vanilla"]);
  addon("_classic_era_", "Foo", ["", "_Vanilla"]);
  addon("_myclient_", "Foo", ["", "_Myclient", "_Wrath"]);
  addon("_myclient_", "Bar", ["_Wrath", "_WARRIOR"]);
  const manifest = path.join(root, "AddonGameInstance.json");
  const writeManifest = clients => fs.writeFileSync(manifest, JSON.stringify([
    { gameTypeID: 78062, installPath: path.join(root, "Other Game") + path.sep, installedAddons: [] },
    ...clients.map(c => ({ gameTypeID: 1, installPath: path.join(wow, c) + path.sep, installedAddons: [{ addonID: 1 }, { addonID: 2 }] })),
  ]));
  writeManifest(["_myclient_"]);
  const cwd = path.join(root, "work"); fs.mkdirSync(cwd);
  const run = (...argv) => {
    const lines = [];
    const code = main(argv, { out: l => lines.push(l), env: { WAP_MANIFEST: manifest }, cwd });
    return { code, out: lines.join("\n") };
  };
  return { root, wow, cwd, manifest, writeManifest, run, config: () => JSON.parse(fs.readFileSync(path.join(cwd, "wow-addon-patcher.json"), "utf8")) };
}
const ok = (r, re) => { assert.equal(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };
const fails = (r, re) => { assert.notEqual(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };

test("toc suffixes: counted per addon, class tocs skipped, guessed from the client folder's name", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wap-toc-"));
  try {
    for (const [f, tocs] of [["Foo", ["Foo_Myclient", "Foo_Wrath", "Foo"]], ["Bar", ["Bar_Wrath", "Bar_WARRIOR", "Other_Vanilla"]]]) {
      fs.mkdirSync(path.join(dir, f));
      for (const t of tocs) fs.writeFileSync(path.join(dir, f, `${t}.toc`), "");
    }
    assert.deepEqual(tocSuffixStats(dir), { _Myclient: 1, _Wrath: 2 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.deepEqual(guessTocSuffixes("_myclient_", { _Myclient: 1, _Wrath: 2 }).suffixes, ["_Myclient"]);
  assert.deepEqual(guessTocSuffixes("_retail_", { _Mainline: 4 }).suffixes, ["_Mainline"]);
  assert.deepEqual(guessTocSuffixes("_classic_era_", {}).suffixes, ["_Vanilla"]);
  assert.deepEqual(guessTocSuffixes("_other_", { _Wrath: 9 }).suffixes, [], "the most common suffix is not a guess");
});

test("init: picks the client, writes a working config, never overwrites one silently", t => {
  const m = machine(t);
  // Three clients; only one is managed by the CurseForge app (the other game's entry is ignored), so that one is picked.
  let r = ok(m.run("init", "--root", m.wow), /client +_myclient_ .*CurseForge app/);
  assert.match(r.out, /tocSuffixes +\["_Myclient"\]: addons ship _Myclient tocs/);
  assert.match(r.out, /vendor source +CurseForge app \(2 addons\)/);
  assert.deepEqual(m.config(), { addons: path.join(m.wow, "_myclient_", "Interface", "AddOns").split(path.sep).join("/"), store: "addon-patches", tocSuffixes: ["_Myclient"] });

  fails(m.run("init", "--root", m.wow), /already exists: init --force/);
  // Two managed clients: ambiguous, so it asks for --client and lists what it found.
  m.writeManifest(["_myclient_", "_retail_"]);
  fails(m.run("init", "--root", m.wow, "--force"), /found 3 clients, pick one with --client .*_classic_era_ /);
  ok(m.run("init", "--root", m.wow, "--force", "--client", "_retail_"), /tocSuffixes +\["_Mainline"\]/);
  // A client the app doesn't manage gets vendorSource none; --store is written relative to the config.
  ok(m.run("init", "--root", m.wow, "--force", "--client", "_classic_era_", "--store", "patches/store"), /vendor source +none/);
  assert.equal(m.config().store, "patches/store");
  assert.deepEqual(m.config().vendorSource, { type: "none" });
  fails(m.run("init", "--root", m.wow, "--force", "--client", "_nope_"), /no client "_nope_" found \(found: /);

  // --addons for anything else; --config writes elsewhere, even when that file doesn't exist yet.
  const other = path.join(m.root, "Custom", "AddOns"); fs.mkdirSync(other, { recursive: true });
  ok(m.run("init", "--addons", other, "--config", "custom.json"), /wrote .*custom\.json/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(m.cwd, "custom.json"), "utf8")).addons, other.split(path.sep).join("/"));
  r = ok(m.run("init", "--addons", other, "--config", "custom2.json"), /tocSuffixes +none set/);
  m.writeManifest([]);
  fails(m.run("init", "--root", path.join(m.root, "nowhere"), "--config", "x.json"), /no WoW client found/);
  fails(m.run("status", "--config", "missing.json"), /ERROR/, "other commands still need an existing config");
});

test("doctor: reports what works and what doesn't, exit 1 only on errors", t => {
  const f = new Fixture();
  t.after(() => f.cleanup());
  ok(f.run("adopt", "Foo"));
  let r = ok(f.run("doctor"), /doctor +0 errors/);
  for (const re of [/node +ok: /, /git +ok: git version/, /config +ok: /, /addons +ok: /, /tocSuffixes +ok: _Vanilla \(1 addons\)/,
    /vendor source +ok: CurseForge app: 1 addons/, /store +ok: .*\(1 projects; /, /Foo +ok: built/]) assert.match(r.out, re);

  // Warnings: a project needing a deploy, uncaptured edits, a stale lock, a suffix no addon ships.
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/Core.lua", 2, "local core2 = 'x'", f.work("Foo/Core.lua"));
  fs.writeFileSync(path.join(f.store, "Foo", ".lock"), JSON.stringify({ pid: 999999, time: 0 }));
  f.editLine("Foo/UI.lua", 2, "local ui2 = 'hand edit'");
  const cfg = JSON.parse(fs.readFileSync(f.config, "utf8"));
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, tocSuffixes: ["_Nope"] }));
  r = ok(f.run("doctor"), /doctor +0 errors, \d+ warnings: works, see the warnings/);
  for (const re of [/Foo +WARN: work-session-A\/ has edits not captured yet \(session session-A\)/, /Foo +WARN: stale lock/, /Foo +WARN: changed in game/,
    /tocSuffixes +WARN: no installed addon ships _Nope tocs/]) assert.match(r.out, re);

  // Errors: a missing AddOns folder, a repo that doesn't exist.
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, repos: { Lib: { path: "nowhere", ref: "main" } } }));
  fails(f.run("doctor"), /repo Lib +ERROR: not found/);
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, addons: "gone" }));
  r = fails(f.run("doctor"), /addons +ERROR: not found/);
  assert.match(r.out, /doctor +1 errors/);
});

test("init --store-git: the store becomes a git repo that leaves out scratch checkouts and locks; doctor says so", t => {
  const { execFileSync } = require("child_process");
  const f = new Fixture();
  t.after(() => f.cleanup());
  ok(f.run("adopt", "Foo"));
  ok(f.run("doctor"), /store +ok: .*not in a git repo: no backup/);
  ok(f.run("edit", "Foo"));
  fs.writeFileSync(path.join(f.store, "Foo", ".lock"), JSON.stringify({ pid: 999999, time: 0 }));
  let r = ok(f.run("init", "--addons", f.addons, "--store", "store", "--store-git", "--config", "other.json"));
  assert.match(r.out, /store +.* is now a git repo: commit it and push it to a PRIVATE remote/);
  const files = execFileSync("git", ["-C", f.store, "status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" });
  assert.match(files, /Foo\/addon\.json/);
  assert.match(files, /Foo\/vendor\.git\/HEAD/);
  assert.doesNotMatch(files, /work-session-A|\.lock/, "scratch checkouts and locks are left out");
  ok(f.run("doctor"), /store +ok: .*in a git repo\)/);
  r = ok(f.run("init", "--addons", f.addons, "--store", "store", "--store-git", "--config", "third.json"));
  assert.match(r.out, /already a git repo/);
});
