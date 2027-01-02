"use strict";
// Test builds of your own addon. Runs with a stand-in for the BigWigs packager, or the real release.sh when
// WAP_TEST_PACKAGER names it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const { Fixture } = require("./fixture");

const PACKAGER = process.env.WAP_TEST_PACKAGER || path.join(__dirname, "fake-release.sh");
const FAKE_ELUNE = [process.execPath, path.join(__dirname, "fake-elune.js")];
const ok = (r, re) => { assert.equal(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };
const fails = (r, re) => { assert.notEqual(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };

// A repo of addon <name> (tagged v3.0) with a second folder, a test file the package leaves out, and edits on top.
function repo(f, name) {
  const dir = path.join(f.root, `${name}-src`);
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  const git = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { stdio: "pipe" });
  write(`${name}.toc`, `## Interface: 11508\n## Title: ${name}\n## Version: @project-version@\n\nCore.lua\n`);
  write("Core.lua", "local a = 1\n");
  write(`${name}_Extra/${name}_Extra.toc`, "## Interface: 11508\n## Version: @project-version@\n\nExtra.lua\n");
  write(`${name}_Extra/Extra.lua`, "local e = 1\n");
  write("tests/a.lua", "-- not shipped\n");
  write(".pkgmeta", `package-as: ${name}\nignore:\n  - tests\nmove-folders:\n  ${name}/${name}_Extra: ${name}_Extra\n`);
  git("init", "-q"); git("add", "-A"); git("commit", "-q", "-m", "Release"); git("tag", "v3.0");
  write("Core.lua", "local a = 'uncommitted'\n");
  return { dir, write, git };
}
function setup(t, name = "Foo", config = {}) {
  const f = new Fixture();
  t.after(() => f.cleanup());
  const src = repo(f, name);
  f.configure = c => fs.writeFileSync(f.config, JSON.stringify({ ...JSON.parse(fs.readFileSync(f.config, "utf8")), ...c }));
  f.configure({ packager: PACKAGER, testBuilds: { [name]: `${name}-src` }, ...config });
  return { f, src };
}
const snapshot = f => Object.fromEntries(fs.readdirSync(f.addons, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
  .map(e => path.join(e.parentPath || e.path, e.name)).sort().map(p => [path.relative(f.addons, p), fs.readFileSync(p, "latin1")]));

test("a test build replaces the release and its patches; revert and deploy bring both back exactly", t => {
  const { f, src } = setup(t);
  ok(f.run("adopt", "Foo"));
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/UI.lua", 2, "local ui2 = 'patch'", f.work("Foo/UI.lua"));
  ok(f.run("capture", "Foo", "--title", "Patch", "--copy", "lib/MyLib -> Foo/Libs/MyLib"));
  ok(f.run("deploy", "Foo"));
  const release = snapshot(f);
  src.write("New.lua", "local n = 1\n");

  let r = ok(f.run("testbuild", "Foo"), /Foo +test build v3\.0-test in the game .*revert Foo puts the release back/);
  assert.match(r.out, /WARN: left out, because git doesn't know them yet \(git add them\): New\.lua/);
  assert.match(f.read("Foo/Core.lua"), /uncommitted/);
  assert.match(f.read("Foo/Foo.toc"), /^## Version: v3\.0-test\r?$/m);
  for (const gone of ["Foo/UI.lua", "Foo/Foo_Vanilla.toc", "Foo/Libs", "Foo_Data", "Foo/tests", "Foo/New.lua"]) assert.ok(!fs.existsSync(f.path(gone)), gone);
  assert.ok(fs.existsSync(f.path("Foo_Extra/Extra.lua")));
  ok(f.run("status", "Foo"), /test build \(revert ends it\) \| test build v3\.0-test \| vendor 1\.0\.0/);
  ok(f.run("doctor"), /Foo +ok: test build v3\.0-test/);

  // Nothing else touches it.
  fails(f.run("deploy", "Foo"), /NOT deployed: a test build is in the game/);
  fails(f.run("deploy", "Foo", "--force"), /NOT deployed: a test build/);
  ok(f.run("deploy"), /skipped: a test build/);
  ok(f.run("sync"), /no new release: left as it is/);
  fails(f.run("capture", "Foo", "--from-game", "--title", "x"), /the game holds a test build/);

  // The next one replaces it.
  src.write("Core.lua", "local a = 'second'\n");
  ok(f.run("testbuild", "Foo"), /\(1 files changed\)|\(2 files changed\)/);
  assert.match(f.read("Foo/Core.lua"), /second/);

  ok(f.run("revert", "Foo"), /test build removed, stock files back .*deploy Foo puts your migrations back/);
  ok(f.run("status", "Foo"), /stock \(deploy\)/);
  assert.ok(!fs.existsSync(f.path("Foo_Extra")));
  ok(f.run("deploy", "Foo"));
  assert.deepEqual(snapshot(f), release);
});

test("hand edits on a test build are never lost silently", t => {
  const { f } = setup(t);
  ok(f.run("adopt", "Foo"));
  f.editLine("Foo/Core.lua", 2, "local core2 = 'mine'");
  fails(f.run("testbuild", "Foo"), /changed in the game by hand/);
  ok(f.run("testbuild", "Foo", "--force"));
  fs.writeFileSync(f.path("Foo/Core.lua"), "local a = 'by hand'\n");
  ok(f.run("status", "Foo"), /test build, changed in game/);
  ok(f.run("diff", "Foo", "--game", "--stat"), /1 files: what differs in the game from the test build/);
  fails(f.run("testbuild", "Foo"), /changed in the game by hand/);
  fails(f.run("revert", "Foo"), /changed in the game by hand/);
  ok(f.run("sync", "Foo"), /check by hand/);
  ok(f.run("revert", "Foo", "--force"), /stock files back/);
  ok(f.run("status", "Foo"), /stock \(no active migrations\)/);
});

test("sync drops the test build when the next release is installed, and re-applies the patches", t => {
  const { f } = setup(t);
  ok(f.run("adopt", "Foo"));
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/UI.lua", 2, "local ui2 = 'patch'", f.work("Foo/UI.lua"));
  ok(f.run("capture", "Foo", "--title", "Patch"));
  ok(f.run("testbuild", "Foo"));
  f.installStock("3.1.0", 300);
  ok(f.run("status", "Foo"), /new version \(sync\)/);
  fails(f.run("revert", "Foo"), /has a new release in the game/);
  fails(f.run("testbuild", "Foo", "--force"), /has a new release in the game: sync it first/);
  const r = ok(f.run("sync", "Foo"), /test build v3\.0-test dropped: a release was installed over it/);
  assert.match(r.out, /vendor 3\.1\.0 recorded, migrations re-applied, deployed/);
  assert.ok(!fs.existsSync(f.path("Foo_Extra")), "the folder only the test build had is gone");
  assert.match(f.read("Foo/UI.lua"), /'patch'/);
  ok(f.run("status", "Foo"), /Foo +built \| vendor 3\.1\.0/);
});

test("the same release reinstalled over a test build: the test build is forgotten", t => {
  const { f } = setup(t);
  ok(f.run("adopt", "Foo"));
  ok(f.run("testbuild", "Foo"));
  fs.rmSync(f.path("Foo_Extra"), { recursive: true });
  f.installStock("1.0.0", 100);
  ok(f.run("sync", "Foo"), /up to date/);
  ok(f.run("status", "Foo"), /stock \(no active migrations\) \| vendor 1\.0\.0/);
});

test("an addon that was never released: revert removes it, its first release is picked up", t => {
  const { f, src } = setup(t, "Bar");
  const before = snapshot(f);
  ok(f.run("testbuild", "Bar"), /revert Bar removes it/);
  ok(f.run("status", "Bar"), /test build v3\.0-test \| vendor none yet/);
  ok(f.run("revert", "Bar"), /test build removed/);
  assert.deepEqual(snapshot(f), before);
  assert.ok(!fs.existsSync(f.path("Bar")) && !fs.existsSync(f.path("Bar_Extra")));
  assert.ok(!fs.existsSync(path.join(f.store, "Bar")), "nothing is left in the store");

  ok(f.run("testbuild", "Bar"));
  fs.rmSync(f.path("Bar"), { recursive: true });
  f.write("Bar/Bar.toc", ["## Version: 3.0", "", "Core.lua"]);
  f.write("Bar/Core.lua", ["local a = 1"]);
  const m = JSON.parse(fs.readFileSync(f.manifest, "utf8"));
  m[1].installedAddons.push({ addonID: 77, name: "Bar", webSiteURL: "https://example.invalid/bar", installedFile: { id: 5, fileName: "Bar.zip", modules: [{ foldername: "Bar" }] } });
  fs.writeFileSync(f.manifest, JSON.stringify(m));
  ok(f.run("sync", "Bar"), /dropped: a release was installed over it/);
  ok(f.run("status", "Bar"), /stock \(no active migrations\) \| vendor 3\.0/);
  ok(f.run("addons"), /Bar +77 .*managed as Bar/);
  assert.ok(!fs.existsSync(f.path("Bar_Extra")));
  void src;
});

test("a test build from a git worktree: its branch, staged files and uncommitted edits", t => {
  const { f, src } = setup(t);
  const tree = path.join(f.root, "Foo-tree");
  src.git("worktree", "add", "-q", "-b", "next", tree);
  fs.writeFileSync(path.join(tree, "Core.lua"), "local a = 'worktree'\n");
  fs.writeFileSync(path.join(tree, "Added.lua"), "local b = 1\n");
  fs.writeFileSync(path.join(tree, "Unknown.lua"), "local c = 1\n");
  execFileSync("git", ["-C", tree, "add", "Added.lua"], { stdio: "pipe" });
  execFileSync("git", ["-C", tree, "rm", "-q", "--cached", "tests/a.lua"], { stdio: "pipe" });
  const state = () => execFileSync("git", ["-C", tree, "status", "--porcelain"], { encoding: "utf8" }), before = state();
  f.configure({ testBuilds: { Foo: "Foo-tree" } });
  ok(f.run("adopt", "Foo"));
  const release = snapshot(f);
  const r = ok(f.run("testbuild", "Foo"), /test build v3\.0-test in the game/);
  assert.match(r.out, /WARN: left out.*Unknown\.lua/);
  assert.match(f.read("Foo/Core.lua"), /worktree/);
  assert.ok(fs.existsSync(f.path("Foo/Added.lua")) && !fs.existsSync(f.path("Foo/Unknown.lua")));
  assert.equal(state(), before, "the worktree is left as it was");
  ok(f.run("revert", "Foo"));
  assert.deepEqual(snapshot(f), release);
});

test("refusals leave the game and the store alone", t => {
  const { f, src } = setup(t, "Foo", { elune: FAKE_ELUNE });
  const before = snapshot(f);
  fails(f.run("testbuild"), /which addon\? \(configured: Foo\)/);
  fails(f.run("testbuild", "Nope"), /no "Nope" in the config's "testBuilds"/);
  fails(f.run("testbuild", "Foo"), /installed but not managed: adopt Foo first/);
  ok(f.run("adopt", "Foo"));
  src.write("Core.lua", "local a = = 1\n");
  fails(f.run("testbuild", "Foo"), /NOT deployed: Lua syntax error: Foo\/Core\.lua:1/);
  src.write("Core.lua", "local a = 1\n");
  f.write("Foo_Extra/Other.toc", ["## Title: someone else's"]);
  fails(f.run("testbuild", "Foo"), /Foo_Extra, which another addon already has/);
  fs.rmSync(f.path("Foo_Extra"), { recursive: true });
  f.configure({ packager: "nowhere.sh" });
  fails(f.run("testbuild", "Foo"), /packager not found/);
  fails(f.run("doctor"), /packager +ERROR: not found/);
  f.configure({ packager: PACKAGER });
  assert.deepEqual(snapshot(f), before);
  // A linked folder would be written through, into the repo itself.
  const target = f.link("Foo");
  const linked = fs.readFileSync(path.join(target, "Core.lua"), "utf8");
  fails(f.run("testbuild", "Foo"), /Foo is a link/);
  assert.equal(fs.readFileSync(path.join(target, "Core.lua"), "utf8"), linked);
  ok(f.run("status", "Foo"), /stock/);
});
