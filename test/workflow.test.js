"use strict";
// End-to-end: every command against a fake install (see fixture.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { execFileSync } = require("child_process");
const { Fixture, luaLines } = require("./fixture");

function setup(t) {
  const f = new Fixture();
  t.after(() => f.cleanup());
  const r = f.run("adopt", "Foo");
  assert.equal(r.code, 0, r.out);
  return f;
}
const ok = (r, re) => { assert.equal(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };
const fails = (r, re) => { assert.notEqual(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };
const migrations = f => fs.readdirSync(path.join(f.store, "Foo", "migrations")).map(n => n.replace(/^\d{8}T\d+-/, ""));

// A migration made in work/ and deployed.
function addWorkMigration(f, title, rel, line, text) {
  ok(f.run("edit", "Foo"));
  f.editLine(rel, line, text, f.work(rel));
  ok(f.run("capture", "Foo", "--title", title));
}

test("adopt records the package, its upstream project and vendor version", t => {
  const f = setup(t);
  const meta = JSON.parse(fs.readFileSync(path.join(f.store, "Foo", "addon.json"), "utf8"));
  assert.deepEqual(meta.folders, ["Foo", "Foo_Data"]);
  assert.deepEqual(meta.project, { source: "CurseForge", id: 4242, url: "https://example.invalid/foo" });
  assert.equal(meta.vendor.version, "1.0.0");
  assert.equal(meta.vendor.fileId, 100);
  ok(f.run("status"), /Foo +stock \(no active migrations\) \| vendor 1\.0\.0/);
  ok(f.run("addons"), /Foo +4242 +Foo-1\.0\.0\.zip +managed as Foo/);
});

test("capture --from-game, then the game already has it", t => {
  const f = setup(t);
  f.editLine("Foo/Core.lua", 5, "local core5 = 'patched'");
  ok(f.run("status"), /changed in game/);
  ok(f.run("capture", "Foo", "--from-game", "--title", "Patch core"), /applied; the game already has it; log it in notes\/Foo\.md/);
  ok(f.run("status"), /Foo +built \| .*1 active of 1/);
  const m = ok(f.run("list", "Foo")).out;
  assert.match(m, /active +\d{8}T\d{6}-patch-core\n +Patch core\n +source: test A/);
  const file = fs.readdirSync(path.join(f.store, "Foo", "migrations"))[0];
  const text = fs.readFileSync(path.join(f.store, "Foo", "migrations", file), "utf8");
  assert.match(text, /^# Session: session-A$/m);
  assert.match(text, /^diff --git a\/Foo\/Core\.lua b\/Foo\/Core\.lua$/m);
});

test("capture needs a title and a source", t => {
  const f = setup(t);
  f.editLine("Foo/Core.lua", 5, "x");
  fails(f.run("capture", "Foo", "--from-game"), /title is required/);
  fails(f.run({ WAP_SOURCE: "" }, "capture", "Foo", "--from-game", "--title", "x"), /say who is making this change/);
});

test("edit / capture / deploy / revert, patching two folders of one package", t => {
  const f = setup(t);
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/UI.lua", 3, "local ui3 = 'work'", f.work("Foo/UI.lua"));
  f.editLine("Foo_Data/Data.lua", 7, "local data7 = 'work'", f.work("Foo_Data/Data.lua"));
  ok(f.run("capture", "Foo", "--title", "Work edit"), /applied; deploy Foo/);
  assert.doesNotMatch(f.read("Foo/UI.lua"), /'work'/);
  ok(f.run("status"), /older build \(deploy\)|stock \(deploy\)/);
  ok(f.run("deploy", "Foo"), /deployed \(2 files\)/);
  assert.match(f.read("Foo/UI.lua"), /local ui3 = 'work'\r\n/);
  assert.match(f.read("Foo_Data/Data.lua"), /local data7 = 'work'\r\n/);
  ok(f.run("status"), /Foo +built/);
  ok(f.run("revert", "Foo"), /stock files back \(2 files\)/);
  assert.doesNotMatch(f.read("Foo/UI.lua"), /'work'/);
  ok(f.run("status"), /stock \(deploy\)/);
});

test("copies are deployed, and removed with their empty folder when the migration is disabled", t => {
  const f = setup(t);
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/Foo.toc", 4, "Libs\\MyLib\\MyLib.lua", f.work("Foo/Foo.toc"));
  ok(f.run("capture", "Foo", "--title", "Load MyLib", "--copy", "lib/MyLib -> Foo/Libs/MyLib"));
  ok(f.run("deploy", "Foo"));
  assert.ok(fs.existsSync(f.path("Foo/Libs/MyLib/MyLib.lua")));
  ok(f.run("status"), /Foo +built/);
  fs.rmSync(f.path("Foo/Libs"), { recursive: true });
  ok(f.run("status"), /built, copies missing/);
  ok(f.run("set", "Foo", "mylib", "status=disabled", "note=testing", "note=twice"));
  const text = ok(f.run("show", "Foo", "mylib"));
  ok(f.run("deploy", "Foo"));
  assert.ok(!fs.existsSync(f.path("Foo/Libs")), "Libs folder left behind");
  ok(f.run("status"), /stock \(no active migrations\)/);
  ok(f.run("set", "Foo", "mylib", "status=active"));
  ok(f.run("deploy", "Foo"));
  assert.ok(fs.existsSync(f.path("Foo/Libs/MyLib/MyLib.lua")));
  fails(f.run("set", "Foo", "mylib", "status=bogus"), /status must be one of/);
  void text;
});

test("set copy-= / note-= remove header lines; a dropped copy leaves the game on the next deploy", t => {
  const f = setup(t);
  fs.mkdirSync(path.join(f.root, "lib", "Other"), { recursive: true });
  fs.writeFileSync(path.join(f.root, "lib", "Other", "Other.lua"), "-- other\n");
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/Foo.toc", 4, "Libs\\MyLib\\MyLib.lua", f.work("Foo/Foo.toc"));
  ok(f.run("capture", "Foo", "--title", "Load MyLib", "--copy", "lib/MyLib -> Foo/Libs/MyLib", "--note", "keep me", "--note", "drop me"));
  ok(f.run("deploy", "Foo"));

  // Replace a copy line (remove by its AddOns path, add the new one) and remove a note, in one call.
  ok(f.run("set", "Foo", "mylib", "copy-=Foo/Libs/MyLib", "copy=lib/Other -> Foo/Libs/Other", "note-=drop me"), /deploy Foo if the status or the copies changed/);
  const show = ok(f.run("show", "Foo", "mylib")).out;
  assert.match(show, /# Copy: lib\/Other -> Foo\/Libs\/Other/);
  assert.doesNotMatch(show, /MyLib ->/);
  assert.match(show, /# Notes: keep me/);
  assert.doesNotMatch(show, /drop me/);
  // The old copy is still in the game but no longer declared: it isn't read as a hand edit, and deploy removes it.
  ok(f.run("status", "Foo"), /Foo +built, copies missing \(deploy\)/);
  ok(f.run("deploy", "Foo"));
  assert.ok(!fs.existsSync(f.path("Foo/Libs/MyLib")), "the dropped copy is removed");
  assert.ok(fs.existsSync(f.path("Foo/Libs/Other/Other.lua")));
  ok(f.run("status", "Foo"), /Foo +built \|/);

  // A line matched by its source works too; nothing matching is an error, and the file is left as it was.
  ok(f.run("set", "Foo", "mylib", "copy-=lib/Other"));
  fails(f.run("set", "Foo", "mylib", "copy-=nothing/like/this"), /no Copy line matches "nothing\/like\/this"/);
  fails(f.run("set", "Foo", "mylib", "title-=x"), /only copy and note lines can be removed/);
  ok(f.run("deploy", "Foo"));
  assert.ok(!fs.existsSync(f.path("Foo/Libs")), "last copy gone, empty Libs folder pruned");
});

test("set keeps every note= given", t => {
  const f = setup(t);
  addWorkMigration(f, "One", "Foo/Core.lua", 2, "x");
  ok(f.run("set", "Foo", "one", "note=first", "note=second", "upstream=https://example.invalid/pr/1"));
  const out = ok(f.run("show", "Foo", "one")).out;
  assert.match(out, /# Notes: first\n# Notes: second/);
  assert.match(out, /# Upstream: https:\/\/example\.invalid\/pr\/1/);
});

test("two sessions: an edit is carried onto a migration that landed meanwhile; a same-line clash is refused", t => {
  const f = setup(t);
  ok(f.run("deploy", "Foo"));
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/UI.lua", 10, "local ui10 = 'A'", f.work("Foo/UI.lua"));
  f.editLine("Foo/Core.lua", 20, "local core20 = 'B'");
  ok(f.run({ WAP_SOURCE: "test B" }, "capture", "Foo", "--from-game", "--title", "B edit"));
  ok(f.run("capture", "Foo", "--title", "A edit"), /carried onto it cleanly/);
  assert.deepEqual(migrations(f), ["b-edit.patch", "a-edit.patch"]);

  ok(f.run("deploy", "Foo"));
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/Core.lua", 20, "local core20 = 'A2'", f.work("Foo/Core.lua"));
  f.editLine("Foo/Core.lua", 20, "local core20 = 'B2'");
  ok(f.run({ WAP_SOURCE: "test B" }, "capture", "Foo", "--from-game", "--title", "B2"));
  fails(f.run("capture", "Foo", "--title", "A2"), /conflicts with a migration added since it started/);
  assert.match(fs.readFileSync(f.work("Foo/Core.lua"), "utf8"), /'A2'/, "refused capture lost the edit");
  fails(f.run("edit", "Foo"), /edits not captured yet/);
});

test("capture --from-game doesn't undo a migration that was built but not deployed", t => {
  const f = setup(t);
  ok(f.run("deploy", "Foo"));
  addWorkMigration(f, "Undeployed", "Foo/Core.lua", 3, "local core3 = 'built'");
  f.editLine("Foo/UI.lua", 3, "local ui3 = 'game'");
  ok(f.run("capture", "Foo", "--from-game", "--title", "In game"), /not other migrations built since the last deploy/);
  ok(f.run("status"), /older build \(deploy\)/);
  ok(f.run("deploy", "Foo"));
  assert.match(f.read("Foo/Core.lua"), /'built'/);
  assert.match(f.read("Foo/UI.lua"), /'game'/);
  ok(f.run("status"), /Foo +built/);
});

test("new migrations always sort after existing ones", t => {
  const f = setup(t);
  for (const n of ["zeta", "alpha", "mid"]) addWorkMigration(f, n, "Foo/Core.lua", 10, `local core10 = '${n}'`);
  assert.deepEqual(migrations(f), ["zeta.patch", "alpha.patch", "mid.patch"]);
});

test("add: a diff made in a fork, paths relative to the addon folder", t => {
  const f = setup(t);
  const fork = path.join(f.root, "fork");
  fs.mkdirSync(fork);
  const git = (...a) => execFileSync("git", ["-c", "core.autocrlf=false", "-C", fork, ...a], { encoding: "utf8" });
  git("init", "-q");
  fs.copyFileSync(f.path("Foo/Core.lua"), path.join(fork, "Core.lua"));
  git("add", "."); git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "stock");
  f.editLine("Foo/Core.lua", 8, "local core8 = 'fork'", path.join(fork, "Core.lua"));
  fs.writeFileSync(path.join(f.root, "fork.diff"), git("diff"));
  ok(f.run("add", "Foo", path.join(f.root, "fork.diff"), "--directory", "Foo", "--title", "Fork fix", "--origin", "fork fix/x"), /applied/);
  ok(f.run("deploy", "Foo"));
  assert.match(f.read("Foo/Core.lua"), /local core8 = 'fork'\r\n/);
  fails(f.run("add", "Foo", path.join(f.root, "fork.diff"), "--directory", "Foo", "--title", "Again"), /doesn't apply/);
});

test("add: an LF diff from a core.autocrlf=true repo is matched to the addon's CRLF files", t => {
  const f = setup(t);
  const fork = path.join(f.root, "lf-fork");
  fs.mkdirSync(fork);
  const git = (...a) => execFileSync("git", ["-c", "core.autocrlf=true", "-c", "user.name=t", "-c", "user.email=t@t", "-C", fork, ...a], { encoding: "utf8" });
  git("init", "-q");
  fs.copyFileSync(f.path("Foo/Core.lua"), path.join(fork, "Core.lua"));
  git("add", "."); git("commit", "-qm", "stock");
  f.editLine("Foo/Core.lua", 9, "local core9 = 'lf fork'", path.join(fork, "Core.lua"));
  git("commit", "-qam", "fix");
  const diff = execFileSync("git", ["-c", "core.autocrlf=false", "-C", fork, "diff", "HEAD~1", "HEAD"]);
  assert.ok(!diff.includes("\r"), "fixture: the repo's diff should be LF");
  const file = path.join(f.root, "lf.diff");
  fs.writeFileSync(file, diff);
  fails(f.run("add", "Foo", file, "--directory", "Foo", "--title", "Kept", "--keep-eol"), /doesn't apply/);
  ok(f.run("add", "Foo", file, "--directory", "Foo", "--title", "LF fork fix"), /line endings matched to the addon's files: Foo\/Core\.lua[\s\S]*applied/);
  ok(f.run("deploy", "Foo"));
  const core = fs.readFileSync(f.path("Foo/Core.lua"), "latin1");
  assert.match(core, /local core9 = 'lf fork'\r\n/);
  assert.ok(!/[^\r]\n/.test(core), "a bare LF slipped into the CRLF file");
});

test("sync after an update: re-applies, notices a migration upstream shipped", t => {
  const f = setup(t);
  addWorkMigration(f, "Keep", "Foo/Core.lua", 4, "local core4 = 'ours'");
  addWorkMigration(f, "Shipped", "Foo/UI.lua", 6, "local ui6 = 'fixed'");
  ok(f.run("deploy", "Foo"));
  const ui = f.read("Foo/UI.lua").split("\r\n");
  f.installStock("1.1.0", 101, { "Foo/UI.lua": ui.slice(0, -1), "Foo/NewFile.lua": ["-- new"] });
  ok(f.run("status"), /new version \(sync\)/);
  const r = ok(f.run("sync", "Foo"));
  assert.match(r.out, /shipped +ALREADY IN VENDOR/);
  assert.match(r.out, /vendor 1\.1\.0 recorded, migrations re-applied, deployed/);
  assert.match(f.read("Foo/Core.lua"), /'ours'/);
  ok(f.run("status"), /Foo +built \| vendor 1\.1\.0 .*PROBLEMS: .*shipped/);
  ok(f.run("set", "Foo", "shipped", "status=upstreamed"));
  ok(f.run("build", "Foo"), /shipped +upstreamed/);
  ok(f.run("status"), /Foo +built \| vendor 1\.1\.0 \| 1 active of 2 migrations$/m);
  const meta = JSON.parse(fs.readFileSync(path.join(f.store, "Foo", "addon.json"), "utf8"));
  assert.deepEqual(meta.vendorHistory.map(v => [v.version, v.fileId]), [["1.0.0", 100], ["1.1.0", 101]]);
});

test("--json: one document per run, with the same exit code and structured fields", t => {
  const f = setup(t);
  const json = (...argv) => { const r = f.run(...argv, "--json"); return { ...r, doc: JSON.parse(r.out) }; };
  addWorkMigration(f, "Touch line 12", "Foo/Core.lua", 12, "local core12 = 'ours'");

  let r = json("status");
  assert.equal(r.code, 0);
  assert.equal(r.doc.command, "status");
  assert.equal(r.doc.ok, true);
  assert.deepEqual(r.doc.results.map(x => [x.name, x.kind, x.state, x.active, x.total, x.level]), [["Foo", "project", "stock (deploy)", 1, 1, "ok"]]);
  assert.match(r.doc.results[0].message, /stock \(deploy\) \| vendor 1\.0\.0/, "the text message is kept");

  r = json("list", "Foo");
  assert.deepEqual(r.doc.results[0].migrations.map(m => [m.status, m.title, m.source, m.files]), [["active", "Touch line 12", "test A", ["Foo/Core.lua"]]]);
  assert.equal(r.doc.results[0].project.id, 4242);
  assert.ok(!r.doc.text, "no free text when the data is structured");
  r = json("show", "Foo", "touch-line-12");
  assert.equal(r.doc.results[0].header.Title, "Touch line 12");
  assert.match(r.doc.results[0].patch, /^diff --git a\/Foo\/Core\.lua/);

  // A failing sync: exit 1, ok false, the failed migration's outcome on the project's result.
  ok(f.run("deploy", "Foo"));
  const core = f.read("Foo/Core.lua").split("\r\n");
  core[11] = "local core12 = 'theirs'";
  f.installStock("2.0.0", 200, { "Foo/Core.lua": core.slice(0, -1) });
  r = json("sync", "Foo");
  assert.equal(r.code, 1);
  assert.equal(r.doc.ok, false);
  const foo = r.doc.results.find(x => x.name === "Foo");
  assert.equal(foo.level, "error");
  assert.deepEqual(foo.migrations.map(m => [m.outcome, typeof m.detail]), [["failed", "string"]]);
  r = json("fix", "Foo", "touch-line-12");
  assert.equal(r.doc.results[0].level, "warn", "conflicts to resolve");

  // doctor sets each finding's level; an error before the run starts is JSON too.
  r = json("doctor");
  assert.ok(r.doc.results.some(x => x.name === "Foo" && x.level === "warn"));
  assert.ok(r.doc.results.some(x => x.name === "node" && x.level === "ok"));
  r = json("status", "--config", "missing.json");
  assert.equal(r.code, 1);
  assert.deepEqual([r.doc.ok, r.doc.results[0].name, r.doc.results[0].level], [false, "ERROR", "error"]);
  // Text output is unchanged without the flag.
  ok(f.run("status"), /^Foo {21}PROBLEMS|^Foo +\S/m);
});

test("each session edits in its own work folder; discard removes yours only", t => {
  const f = setup(t);
  const A = { WAP_SESSION: "session-A", WAP_SOURCE: "agent A" }, B = { WAP_SESSION: "session B/2", WAP_SOURCE: "agent B" };
  // Two sessions start editing the same addon at the same time.
  ok(f.run(A, "edit", "Foo"), /edit in .*work-session-A/);
  ok(f.run(B, "edit", "Foo"), /edit in .*work-session-B-2/);
  f.editLine("Foo/Core.lua", 2, "local core2 = 'A'", f.work("Foo/Core.lua", "session-A"));
  f.editLine("Foo/UI.lua", 2, "local ui2 = 'B'", f.work("Foo/UI.lua", "session-B-2"));
  // Neither sees the other's files.
  assert.doesNotMatch(fs.readFileSync(f.work("Foo/Core.lua", "session-B-2"), "utf8"), /'A'/);
  ok(f.run(A, "capture", "Foo", "--title", "A's edit"));
  ok(f.run(B, "capture", "Foo", "--title", "B's edit"), /edit carried onto it cleanly/);
  assert.deepEqual(migrations(f), ["a-s-edit.patch", "b-s-edit.patch"]);

  // doctor names the session of a folder with edits not captured.
  ok(f.run(B, "edit", "Foo"));
  f.editLine("Foo/UI.lua", 3, "local ui3 = 'pending'", f.work("Foo/UI.lua", "session-B-2"));
  ok(f.run("doctor"), /work-session-B-2\/ has edits not captured yet \(session session B\/2\)/);
  // discard: refuses edits not captured yet, removes with --force, and only ever the caller's own folder.
  fails(f.run(B, "discard", "Foo"), /edits not captured yet: capture them, or discard --force/);
  ok(f.run(B, "discard", "Foo", "--force"), /removed .*work-session-B-2/);
  assert.ok(!fs.existsSync(f.work("", "session-B-2")));
  assert.ok(fs.existsSync(f.work("", "session-A")), "the other session's folder is kept");
  ok(f.run(B, "discard", "Foo"), /no scratch checkout \(work-session-B-2\)/);
  // Without a session id, the shared work/ as before.
  ok(f.run({ WAP_SESSION: "" }, "edit", "Foo"), /edit in .*[\\/]work \(paths/);
});

test("a new version is detected from the toc even without a file id change", t => {
  const f = setup(t);
  ok(f.run("deploy", "Foo"));
  f.editLine("Foo/Foo_Vanilla.toc", 3, "## Version: 1.0.1");
  ok(f.run("status"), /new version \(sync\)/);
});

test("conflicting update: nothing deployed; fix, resolve, capture rewrites the migration in place", t => {
  const f = setup(t);
  addWorkMigration(f, "Touch line 12", "Foo/Core.lua", 12, "local core12 = 'ours'");
  ok(f.run("deploy", "Foo"));
  const core = f.read("Foo/Core.lua").split("\r\n");
  core[11] = "local core12 = 'theirs'";
  f.installStock("2.0.0", 200, { "Foo/Core.lua": core.slice(0, -1) });
  fails(f.run("sync", "Foo"), /NOT deployed, a migration failed/);
  assert.match(f.read("Foo/Core.lua"), /'theirs'/);
  ok(f.run("status"), /PROBLEMS: .*touch-line-12/);
  ok(f.run("fix", "Foo", "touch-line-12"), /CONFLICTS in Foo\/Core\.lua/);
  fails(f.run("capture", "Foo"), /conflict markers left/);
  const w = f.work("Foo/Core.lua");
  const resolved = fs.readFileSync(w, "utf8").replace(/<<<<<<< [^\n]*\n[\s\S]*?=======\r?\n([\s\S]*?)>>>>>>> [^\n]*\n/, "local core12 = 'both'\r\n");
  fs.writeFileSync(w, resolved);
  ok(f.run("capture", "Foo"), /touch-line-12 \(rewritten\): applied/);
  const show = ok(f.run("show", "Foo", "touch-line-12")).out;
  assert.match(show, /# Title: Touch line 12/);
  assert.match(show, /refreshed onto vendor 2\.0\.0 by test A/);
  ok(f.run("deploy", "Foo"));
  assert.match(f.read("Foo/Core.lua"), /local core12 = 'both'\r\n/);
  ok(f.run("status"), /Foo +built \| vendor 2\.0\.0/);
});

test("adopt from a git repo: stock from one ref, its commits up to another become migrations", t => {
  const f = new Fixture();
  t.after(() => f.cleanup());
  const repo = path.join(f.root, "foo-repo");
  fs.mkdirSync(repo);
  const git = (...a) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "user.name=t", "-c", "user.email=t@t", "-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "stock");
  fs.cpSync(f.path("Foo"), repo, { recursive: true });
  git("add", "."); git("commit", "-qm", "Foo 1.0.0");
  git("checkout", "-qb", "patched");
  f.editLine("Foo/Core.lua", 1, "local core1 = 'one'", path.join(repo, "Core.lua"));
  git("commit", "-qam", "First fix (Foo 1.0.0)", "-m", "Why it was needed.");
  f.editLine("Foo/UI.lua", 1, "local ui1 = 'two'", path.join(repo, "UI.lua"));
  git("commit", "-qam", "Second fix");
  fs.cpSync(repo, f.path("Foo"), { recursive: true, filter: s => !s.includes(".git") });
  const r = ok(f.run("adopt", "Foo", "--repo", repo, "--stock", "stock", "--patched", "patched", "--source", "importer"));
  assert.match(r.out, /2 migrations imported\); game: built/);
  assert.deepEqual(migrations(f), ["first-fix.patch", "second-fix.patch"]);
  assert.match(ok(f.run("show", "Foo", "first-fix")).out, /# Source: importer\n[\s\S]*# Notes: Why it was needed\./);
  ok(f.run("revert", "Foo"));
  assert.doesNotMatch(f.read("Foo/Core.lua"), /'one'/);
});

test("a folder linked to the player's own git repo: read through the link, deployed into the repo's working tree", t => {
  const f = new Fixture();
  t.after(() => f.cleanup());
  const repo = f.link("Foo");
  const git = (...a) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "user.name=t", "-c", "user.email=t@t", "-C", repo, ...a], { encoding: "utf8" });
  git("init", "-q");
  fs.writeFileSync(path.join(repo, ".gitignore"), "*.bak\n");
  git("add", "."); git("commit", "-qm", "stock");
  fs.writeFileSync(path.join(repo, "notes.bak"), "ignored by the repo\n");

  ok(f.run("adopt", "Foo"), /adopted .*game: stock \(no active migrations\)/);
  const vendor = path.join(f.store, "Foo", "vendor.git");
  const ls = execFileSync("git", ["--git-dir", vendor, "ls-tree", "-r", "--name-only", "refs/heads/vendor"], { encoding: "utf8" }).split("\n");
  assert.ok(ls.includes("Foo/Core.lua"), "linked folder's files are in the vendor snapshot");
  assert.ok(!ls.some(x => x.startsWith("Foo/.git/")), "the linked repo's .git is not");
  assert.ok(!ls.includes("Foo/notes.bak"), "files the linked repo ignores are not");
  assert.ok(ls.includes("Foo_Data/Data.lua"), "the package's other (plain) folders still are");
  ok(f.run("status", "Foo"), new RegExp(`linked: Foo -> ${fs.realpathSync(repo).replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}`));

  ok(f.run("edit", "Foo"));
  f.editLine("Foo/Core.lua", 6, "local core6 = 'through the link'", f.work("Foo/Core.lua"));
  f.editLine("Foo/Foo.toc", 4, "Libs\\MyLib\\MyLib.lua", f.work("Foo/Foo.toc"));
  ok(f.run("capture", "Foo", "--title", "Linked edit", "--copy", "lib/MyLib -> Foo/Libs/MyLib"));
  ok(f.run("deploy", "Foo"), /deployed \(2 files\)/);
  assert.match(fs.readFileSync(path.join(repo, "Core.lua"), "utf8"), /'through the link'/);
  assert.ok(fs.existsSync(path.join(repo, "Libs", "MyLib", "MyLib.lua")), "copy landed in the linked repo");
  assert.ok(fs.lstatSync(f.path("Foo")).isSymbolicLink(), "the link itself is left in place");
  ok(f.run("status", "Foo"), /Foo +built \|/);
  assert.match(git("status", "--short"), /M Core\.lua/);

  f.editLine("Foo/UI.lua", 2, "local ui2 = 'in the repo'");
  ok(f.run("status", "Foo"), /changed in game/);
  ok(f.run("capture", "Foo", "--from-game", "--title", "Edit in the repo"), /the game already has it/);
  ok(f.run("revert", "Foo"));
  assert.equal(git("status", "--short").trim(), "", "revert leaves the repo as committed");
  assert.ok(!fs.existsSync(path.join(repo, "Libs")), "copies removed from the linked repo");
});

test("link: the config's links are made, re-pointed only with --force, and removed without touching their targets", t => {
  const f = new Fixture();
  t.after(() => f.cleanup());
  const mine = path.join(f.root, "dev", "Mine"), data = path.join(f.root, "data", "Mine_Data"), other = path.join(f.root, "Other");
  for (const d of [mine, data, other]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "x.lua"), "-- x\n"); }
  const cfg = JSON.parse(fs.readFileSync(f.config, "utf8"));
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, links: { Mine: "dev/Mine", Mine_Data: "data/Mine_Data", Gone: "nowhere", Foo: "Other" } }));

  ok(f.run("status"), /Mine +link: not linked \(link\)/);
  const r = fails(f.run("link"), /Foo +ERROR: .*real folder, not a link/);
  assert.match(r.out, /Mine +linked -> /);
  assert.match(r.out, /Mine_Data +linked -> /);
  assert.match(r.out, /Gone +ERROR: target is not a folder/);
  assert.ok(fs.existsSync(f.path("Foo/Core.lua")), "a real folder in the way is left alone");
  assert.equal(fs.readFileSync(f.path("Mine/x.lua"), "utf8"), "-- x\n");
  assert.ok(fs.lstatSync(f.path("Mine")).isSymbolicLink());
  ok(f.run("link", "Mine"), /Mine +already linked/);
  ok(f.run("status"), /Mine +link: linked -> /);

  // A link pointing somewhere else is only re-pointed with --force.
  fs.unlinkSync(f.path("Mine"));
  fs.symlinkSync(other, f.path("Mine"), "junction");
  ok(f.run("status"), /Mine +link: linked elsewhere/);
  fails(f.run("link", "Mine"), /links to .*--force/);
  ok(f.run("link", "Mine", "--force"), /Mine +relinked -> /);
  assert.ok(fs.existsSync(path.join(other, "x.lua")), "the old target is kept");
  fails(f.run("link", "Nope"), /no link "Nope"/);

  ok(f.run("unlink", "Mine", "Mine_Data"), /Mine_Data +unlinked/);
  assert.ok(!fs.existsSync(f.path("Mine")) && !fs.existsSync(f.path("Mine_Data")));
  assert.ok(fs.existsSync(path.join(mine, "x.lua")) && fs.existsSync(path.join(data, "x.lua")), "targets are kept");
  fails(f.run("unlink", "Foo"), /real folder, not a link/);
  assert.ok(fs.existsSync(f.path("Foo/Core.lua")));
  fails(f.run("unlink"), /which folders/);
  fails(f.run("unlink", ".."), /not an addon folder name/);
});

test("link: config errors", t => {
  const f = new Fixture();
  t.after(() => f.cleanup());
  fails(f.run("link"), /no links configured/);
  const cfg = JSON.parse(fs.readFileSync(f.config, "utf8"));
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, links: ["dev/Mine"] }));
  fails(f.run("link"), /"links" .* must be an object/);
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, links: { Mine: "" } }));
  fails(f.run("link"), /"links" .* must be an object/);
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, links: { "a/b": "dev/Mine" } }));
  fails(f.run("link"), /not an addon folder name/);
});

test("embed: a library from a repo at a chosen ref, never its working tree", t => {
  const f = new Fixture();
  t.after(() => f.cleanup());
  // The library's repo: v1 on main, v2 on a branch, an uncommitted edit on top.
  const lib = path.join(f.root, "dev", "Lib");
  fs.mkdirSync(path.join(lib, "Lib-1.0"), { recursive: true });
  const git = (...a) => execFileSync("git", ["-C", lib, ...a], { encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  git("init", "-q", "-b", "main"); git("config", "core.autocrlf", "false");
  fs.writeFileSync(path.join(lib, "Lib-1.0", "Lib.lua"), "-- v1\n");
  fs.writeFileSync(path.join(lib, "README.md"), "readme\n");
  git("add", "-A"); git("commit", "-q", "-m", "v1");
  const v1 = git("rev-parse", "HEAD").trim();
  git("switch", "-q", "-c", "next");
  fs.mkdirSync(path.join(lib, "Lib-1.0", "sub"));
  fs.writeFileSync(path.join(lib, "Lib-1.0", "sub", "More.lua"), "-- v2 more\n");
  git("add", "-A"); git("commit", "-q", "-m", "v2");
  fs.writeFileSync(path.join(lib, "Lib-1.0", "Lib.lua"), "-- uncommitted\n");

  // The addon that loads it: Foo/Libs/Lib-1.0, today a link into the repo's working tree.
  fs.mkdirSync(f.path("Foo/Libs"));
  fs.symlinkSync(path.join(lib, "Lib-1.0"), f.path("Foo/Libs/Lib-1.0"), "junction");
  const cfg = JSON.parse(fs.readFileSync(f.config, "utf8"));
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, repos: { Lib: { path: "dev/Lib", ref: "main" } },
    embeds: { "Foo/Libs/Lib-1.0": "Lib:Lib-1.0", "Foo_Data/Libs/Lib-1.0": { repo: "Lib", path: "Lib-1.0/", ref: v1 } } }));

  ok(f.run("status"), /Foo\/Libs\/Lib-1\.0 +embed: a link is in its place/);
  let r = ok(f.run("embed", "Foo"), /Foo\/Libs\/Lib-1\.0 +embedded Lib:Lib-1\.0 main @ \w{7} \(1 files\); replaced a link/);
  assert.doesNotMatch(r.out, /Foo_Data/, "a folder name picks only the embeds inside it");
  assert.ok(!fs.lstatSync(f.path("Foo/Libs/Lib-1.0")).isSymbolicLink(), "a real copy now");
  assert.equal(f.read("Foo/Libs/Lib-1.0/Lib.lua"), "-- v1\n", "committed main, not the working tree");
  assert.equal(fs.readFileSync(path.join(lib, "Lib-1.0", "Lib.lua"), "utf8"), "-- uncommitted\n", "the repo is untouched");
  ok(f.run("status"), /Foo\/Libs\/Lib-1\.0 +embed: embedded Lib:Lib-1\.0 main @ /);
  ok(f.run("embed", "Foo/Libs/Lib-1.0"), /already main @ /);

  // Testing a branch: --ref for one run; status says it differs from the config.
  ok(f.run("embed", "Foo", "--ref", "next"), /next @ \w{7} \(2 files\)/);
  assert.equal(f.read("Foo/Libs/Lib-1.0/sub/More.lua"), "-- v2 more\n");
  ok(f.run("status"), /embed: other ref \(embed\): holds Lib:Lib-1\.0 next @ \w{7}, config says Lib:Lib-1\.0 @ main/);
  ok(f.run("embed", "Foo"), /main @ /);
  assert.ok(!fs.existsSync(f.path("Foo/Libs/Lib-1.0/sub")), "files the ref doesn't have are gone");

  // The configured branch moves: status says so, embed follows it.
  git("switch", "-q", "--discard-changes", "main"); git("merge", "-q", "--ff-only", "next");
  ok(f.run("status"), /Foo\/Libs\/Lib-1\.0 +embed: ref moved \(embed\): holds main @ \w{7}, main is now \w{7}/);
  ok(f.run("embed", "Foo"), /\(2 files\)/);
  // A commit that doesn't touch the embedded folder doesn't count as moved.
  fs.writeFileSync(path.join(lib, "README.md"), "readme 2\n");
  git("commit", "-qam", "docs");
  ok(f.run("status"), /Foo\/Libs\/Lib-1\.0 +embed: embedded /);

  // A hand edit is never overwritten silently; --force moves it aside.
  fs.writeFileSync(f.path("Foo/Libs/Lib-1.0/Lib.lua"), "-- hand edit\n");
  ok(f.run("status"), /embed: changed since embedded/);
  fails(f.run("embed", "Foo"), /changed since embedded: embed --force/);
  r = ok(f.run("embed", "Foo", "--force"), /old folder moved to .*Lib-1\.0\.wap-old-/);
  const aside = fs.readdirSync(f.path("Foo/Libs")).find(n => n.includes(".wap-old-"));
  assert.equal(fs.readFileSync(f.path(`Foo/Libs/${aside}/Lib.lua`), "utf8"), "-- hand edit\n", "the hand edit is kept aside");

  // A pinned commit; a missing parent folder; bad refs.
  ok(f.run("embed", "Foo_Data"), /Foo_Data\/Libs\/Lib-1\.0 +embedded Lib:Lib-1\.0 [0-9a-f]{40} @ /);
  assert.equal(f.read("Foo_Data/Libs/Lib-1.0/Lib.lua"), "-- v1\n");
  fails(f.run("embed", "Foo", "--ref", "nope"), /"nope" is not a commit, branch or tag/);
  fails(f.run("embed", "Bar"), /no embed "Bar"/);
  fs.rmSync(f.path("Foo_Data"), { recursive: true });
  ok(f.run("status"), /Foo_Data\/Libs\/Lib-1\.0 +embed: its addon folder is missing/);
});

test("copy from a repo at a ref: deployed from the commit, outdated when the ref moves", t => {
  const f = setup(t);
  const lib = path.join(f.root, "dev", "Lib");
  fs.mkdirSync(path.join(lib, "Lib-1.0"), { recursive: true });
  const git = (...a) => execFileSync("git", ["-C", lib, ...a], { encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  git("init", "-q", "-b", "main"); git("config", "core.autocrlf", "false");
  fs.writeFileSync(path.join(lib, "Lib-1.0", "Lib.lua"), "-- v1\n");
  fs.writeFileSync(path.join(lib, "LibStub.lua"), "-- stub v1\n");
  git("add", "-A"); git("commit", "-q", "-m", "v1");
  const v1 = git("rev-parse", "HEAD").trim();
  fs.writeFileSync(path.join(lib, "Lib-1.0", "Lib.lua"), "-- uncommitted\n");
  const cfg = JSON.parse(fs.readFileSync(f.config, "utf8"));
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, repos: { Lib: { path: "dev/Lib", ref: "main" } } }));

  ok(f.run("edit", "Foo"));
  f.editLine("Foo/Core.lua", 3, "local core3 = LibStub('Lib-1.0')", f.work("Foo/Core.lua"));
  ok(f.run("capture", "Foo", "--title", "Use Lib", "--copy", "Lib:Lib-1.0 -> Foo/Libs/Lib-1.0", "--copy", `Lib@${v1}:LibStub.lua -> Foo/Libs/LibStub.lua`));
  ok(f.run("deploy", "Foo"));
  assert.equal(f.read("Foo/Libs/Lib-1.0/Lib.lua"), "-- v1\n", "the committed ref, not the working tree");
  assert.equal(f.read("Foo/Libs/LibStub.lua"), "-- stub v1\n", "a single file lands at its AddOns path");
  ok(f.run("status", "Foo"), new RegExp(`Foo +built \\| .* \\| copies from Lib main @ ${v1.slice(0, 7)}, Lib ${v1} @ ${v1.slice(0, 7)}`));

  // The branch moves: only a change to a copied path makes the copies outdated.
  git("checkout", "-q", "--", "."); fs.writeFileSync(path.join(lib, "README.md"), "docs\n");
  git("add", "-A"); git("commit", "-q", "-m", "docs");
  ok(f.run("status", "Foo"), /Foo +built \|/);
  fs.writeFileSync(path.join(lib, "Lib-1.0", "Lib.lua"), "-- v2\n"); fs.writeFileSync(path.join(lib, "LibStub.lua"), "-- stub v2\n");
  git("commit", "-qam", "v2");
  ok(f.run("status", "Foo"), /Foo +built, copies outdated \(deploy\)/);
  ok(f.run("deploy", "Foo"));
  assert.equal(f.read("Foo/Libs/Lib-1.0/Lib.lua"), "-- v2\n");
  assert.equal(f.read("Foo/Libs/LibStub.lua"), "-- stub v1\n", "a pinned commit stays put");
  ok(f.run("status", "Foo"), /Foo +built \|/);

  // revert removes repo copies too; a ref that no longer exists stops the deploy.
  ok(f.run("revert", "Foo"));
  assert.ok(!fs.existsSync(f.path("Foo/Libs")), "copies removed");
  ok(f.run("deploy", "Foo"));
  git("branch", "-m", "main", "trunk");
  fails(f.run("deploy", "Foo"), /"main" is not a commit, branch or tag/);
});

test("embed: config errors", t => {
  const f = new Fixture();
  t.after(() => f.cleanup());
  fails(f.run("embed"), /no embeds configured/);
  const cfg = JSON.parse(fs.readFileSync(f.config, "utf8"));
  const write = extra => fs.writeFileSync(f.config, JSON.stringify({ ...cfg, ...extra }));
  write({ repos: { Lib: { path: "dev/Lib" } } });
  fails(f.run("status"), /"repos" .* must be an object/);
  write({ repos: { Lib: { path: "dev/Lib", ref: "main" } }, embeds: { "Foo/Libs/L": "Other:L" } });
  fails(f.run("status"), /no repo "Other"/);
  write({ repos: { Lib: { path: "dev/Lib", ref: "main" } }, embeds: { "Foo/Libs/L": "L" } });
  fails(f.run("status"), /expected "<repo>:<path in repo>"/);
  write({ repos: { Lib: { path: "dev/Lib", ref: "main" } }, embeds: { "../x": "Lib:L" } });
  fails(f.run("status"), /not an addon folder name/);
});

test("adopt refuses twice, unknown folders, and leaves nothing half-made", t => {
  const f = setup(t);
  fails(f.run("adopt", "Foo"), /already adopted/);
  fails(f.run("adopt", "Nope"), /not installed/);
  assert.ok(!fs.existsSync(path.join(f.store, "Nope")));
  fails(f.run("adopt", "Foo_Data", "--key", "Other", "--repo", path.join(f.root, "missing"), "--stock", "x"));
  assert.ok(!fs.existsSync(path.join(f.store, "Other")));
});

test("a running lock blocks a second writer", t => {
  const f = setup(t);
  fs.writeFileSync(path.join(f.store, "Foo", ".lock"), JSON.stringify({ pid: process.pid, time: Date.now(), owner: "other" }));
  fails(f.run("build", "Foo"), /locked by another run/);
  fs.writeFileSync(path.join(f.store, "Foo", ".lock"), JSON.stringify({ pid: process.pid, time: Date.now() - 3600e3 }));
  ok(f.run("build", "Foo"));
});

test("help and unknown commands", t => {
  const f = setup(t);
  ok(f.run("help"), /capture <project>/);
  fails(f.run("bogus"));
  fails(f.run("list", "Nope"), /no project "Nope"/);
});

test("an edit started in the shared work/ before per-session folders is still captured by its session", t => {
  const f = setup(t);
  ok(f.run({ WAP_SESSION: "" }, "edit", "Foo"));
  // What an older version left: work/ prepared by session-A.
  const st = path.join(f.store, "Foo", "work.json");
  fs.writeFileSync(st, JSON.stringify({ ...JSON.parse(fs.readFileSync(st, "utf8")), session: "session-A" }));
  f.editLine("Foo/Core.lua", 2, "local core2 = 'old work'", f.work("Foo/Core.lua", null));
  ok(f.run("capture", "Foo", "--title", "From the old work folder"));
  ok(f.run("deploy", "Foo"));
  assert.match(f.read("Foo/Core.lua"), /'old work'/);
  // Another session doesn't pick it up.
  ok(f.run({ WAP_SESSION: "session-C" }, "edit", "Foo"), /work-session-C/);
});

test("sync --accept: an update the tool can't recognise (no vendor source, no toc version) is taken as the new stock", t => {
  const f = new Fixture();
  t.after(() => f.cleanup());
  const cfg = JSON.parse(fs.readFileSync(f.config, "utf8"));
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, vendorSource: { type: "none" } }));
  const noVersion = {
    "Foo/Foo.toc": ["## Interface: 11508", "## Title: Foo", "", "Core.lua", "UI.lua"],
    "Foo/Foo_Vanilla.toc": ["## Interface: 11508", "## Title: Foo", "", "Core.lua", "UI.lua"],
    "Foo_Data/Foo_Data.toc": ["## Interface: 11508", "", "Data.lua"],
  };
  f.installStock("x", 100, noVersion);
  ok(f.run("adopt", "Foo"));
  ok(f.run("status", "Foo"), /vendor unknown/);
  addWorkMigration(f, "Ours on line 12", "Foo/Core.lua", 12, "local core12 = 'ours'");
  ok(f.run("deploy", "Foo"));

  // Updated by hand: the new Core.lua overwrites the patched one. Nothing says it's a new version.
  const core = luaLines("core");
  core[29] = "local core30 = 'v2'";
  f.installStock("x", 100, { ...noVersion, "Foo/Core.lua": core });
  ok(f.run("status", "Foo"), /changed in game/);
  ok(f.run("sync"), /Foo +changed in game .*check by hand \(if it's an update the tool couldn't recognise: sync Foo --accept\)/);
  fails(f.run("deploy", "Foo"), /not deploying/);
  fails(f.run("sync", "--accept"), /name the projects/);

  const r = ok(f.run("sync", "Foo", "--accept", "--version", "2.0-manual"), /accepted what the game holds as the new stock version \(2\.0-manual\)/);
  assert.match(r.out, /vendor 2\.0-manual recorded, migrations re-applied, deployed/);
  assert.match(f.read("Foo/Core.lua"), /local core30 = 'v2'/);
  assert.match(f.read("Foo/Core.lua"), /local core12 = 'ours'/);
  ok(f.run("status", "Foo"), /Foo +built \| vendor 2\.0-manual/);
  ok(f.run("sync"), /Foo +up to date/);
});

test("history and diff: stock versions, what migrations change, what an update changed, hand edits in the game", t => {
  const f = setup(t);
  fails(f.run("diff", "Foo", "--update"), /only one stock version/);
  addWorkMigration(f, "Ours", "Foo/Core.lua", 4, "local core4 = 'ours'");
  ok(f.run("deploy", "Foo"));
  f.installStock("1.1.0", 101, { "Foo_Data/Data.lua": ["-- new data"] });
  ok(f.run("sync", "Foo"));

  let r = ok(f.run("history", "Foo"));
  assert.match(r.out, /1\.0\.0 +file 100 +\w{7} +first snapshot/);
  assert.match(r.out, /1\.1\.0 +file 101 +\w{7} +4 files changed/);
  // Default: stock vs build, as a patch.
  r = ok(f.run("diff", "Foo"));
  assert.match(r.out, /Foo: 1 files: what the active migrations change/);
  assert.match(r.out, /^\+local core4 = 'ours'/m);
  // --update --stat: what the last update changed, names only; a path filter narrows it.
  r = ok(f.run("diff", "Foo", "--update", "--stat"));
  assert.match(r.out, /M +Foo_Data\/Data\.lua/);
  assert.doesNotMatch(r.out, /^diff --git/m);
  ok(f.run("diff", "Foo", "--update", "--stat", "Foo/Core.lua"), /0 files/);
  // --game: a hand edit since the last deploy.
  f.editLine("Foo/UI.lua", 2, "local ui2 = 'by hand'");
  r = ok(f.run("diff", "Foo", "--game"));
  assert.match(r.out, /^\+local ui2 = 'by hand'/m);
  // --json
  const doc = JSON.parse(f.run("diff", "Foo", "--game", "--json").out);
  assert.deepEqual(doc.results[0].files, [{ status: "M", file: "Foo/UI.lua" }]);
  assert.match(doc.results[0].patch, /by hand/);
  const hist = JSON.parse(f.run("history", "Foo", "--json").out).results[0].versions;
  assert.deepEqual(hist.map(v => [v.version, v.fileId]), [["1.0.0", 100], ["1.1.0", 101]]);
  fails(f.run("diff", "Foo", "--update", "--game"), /not both/);
  fails(f.run("history"), /which project/);
});

// A .zip with these files (deflated, or stored when store is set). CRCs are left at 0: the reader doesn't check them.
function makeZip(file, entries, { store = false } = {}) {
  const zlib = require("zlib");
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = Buffer.from(text), body = store ? data : zlib.deflateRawSync(data), nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(body.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, body);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(entries).length, 8); end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...locals, cd, end]));
}

test("adopt --stock-zip: an install already patched by hand gets its stock files from the release zip", t => {
  const f = new Fixture();
  t.after(() => f.cleanup());
  // The release zip, as downloaded: CRLF files, both folders of the package, a folder entry.
  const zipEntries = {};
  for (const rel of ["Foo/Foo.toc", "Foo/Foo_Vanilla.toc", "Foo/Core.lua", "Foo/UI.lua", "Foo_Data/Foo_Data.toc", "Foo_Data/Data.lua"])
    zipEntries[rel] = fs.readFileSync(f.path(rel));
  zipEntries["Foo/Libs/"] = "";
  const zip = path.join(f.root, "Foo-1.0.0.zip");
  makeZip(zip, zipEntries);
  // Someone patched the installed copy by hand before adopting.
  f.editLine("Foo/Core.lua", 7, "local core7 = 'hand patch'");

  const r = ok(f.run("adopt", "Foo", "--stock-zip", zip));
  assert.match(r.out, /adopted .*stock from Foo-1\.0\.0\.zip\); game: changed in game/);
  assert.match(r.out, /the game differs from the zip's files: capture Foo --from-game/);
  ok(f.run("capture", "Foo", "--from-game", "--title", "The old hand patch"), /the game already has it/);
  ok(f.run("status", "Foo"), /Foo +built \| vendor 1\.0\.0 \| 1 active of 1 migrations/);
  const show = ok(f.run("show", "Foo", "old-hand-patch")).out;
  assert.match(show, /^\+local core7 = 'hand patch'\r?$/m);
  assert.equal((show.match(/^diff --git/gm) || []).length, 1, "only the patched file, byte for byte (CRLF kept)");

  // Stored entries read the same; bad input is refused and leaves nothing behind.
  const stored = path.join(f.root, "stored.zip");
  makeZip(stored, { "Foo/Core.lua": "x" }, { store: true });
  assert.deepEqual(require("../src/zip").readZip(stored).map(e => [e.name, e.data.toString()]), [["Foo/Core.lua", "x"]]);
  const g = new Fixture();
  t.after(() => g.cleanup());
  makeZip(path.join(g.root, "other.zip"), { "Bar/Bar.lua": "x" });
  fails(g.run("adopt", "Foo", "--stock-zip", path.join(g.root, "other.zip")), /has none of the folders Foo, Foo_Data/);
  fails(g.run("adopt", "Foo", "--stock-zip", path.join(g.root, "missing.zip")), /not found/);
  fs.writeFileSync(path.join(g.root, "bad.zip"), "not a zip");
  fails(g.run("adopt", "Foo", "--stock-zip", path.join(g.root, "bad.zip")), /is not a zip file/);
  makeZip(path.join(g.root, "evil.zip"), { "Foo/../../evil.lua": "x" });
  fails(g.run("adopt", "Foo", "--stock-zip", path.join(g.root, "evil.zip")), /unsafe path/);
  ok(g.run("adopt", "Foo"), /adopted/);
});

test("line endings: a CRLF file saved as LF (sed -i, an editor) still makes a one-line migration", t => {
  const f = setup(t);
  // What sed -i under Git Bash does: the whole file comes back LF, plus the one intended change.
  const saveAsLf = (file, n, text) => {
    const lines = fs.readFileSync(file, "utf8").split("\r\n");
    lines[n - 1] = text;
    fs.writeFileSync(file, lines.join("\n"));
  };
  ok(f.run("edit", "Foo"));
  saveAsLf(f.work("Foo/Core.lua"), 5, "local core5 = 'via sed'");
  let r = ok(f.run("capture", "Foo", "--title", "Via sed"));
  assert.match(r.out, /kept the files' line endings \(the edit had changed them\): Foo\/Core\.lua/);
  assert.doesNotMatch(r.out, /WARN/);
  let show = ok(f.run("show", "Foo", "via-sed")).out;
  assert.equal((show.match(/^[-+](?![-+])/gm) || []).length, 2, "one line removed, one added");
  ok(f.run("deploy", "Foo"));
  assert.match(f.read("Foo/Core.lua"), /local core5 = 'via sed'\r\nlocal core6/, "CRLF kept in the game");

  // The quick loop: an editor saved the game's file as LF. The game gets its CRLF back, and is "built".
  saveAsLf(f.path("Foo/UI.lua"), 3, "local ui3 = 'editor'");
  r = ok(f.run("capture", "Foo", "--from-game", "--title", "Editor in game"), /kept the files' line endings .*Foo\/UI\.lua/);
  assert.match(r.out, /the game already has it/);
  assert.match(f.read("Foo/UI.lua"), /local ui3 = 'editor'\r\n/);
  ok(f.run("status", "Foo"), /Foo +built \|/);

  // --keep-eol records the line-ending change on purpose; the safety net warns, and doctor too.
  ok(f.run("edit", "Foo"));
  saveAsLf(f.work("Foo_Data/Data.lua"), 2, "local data2 = 'lf on purpose'");
  r = ok(f.run("capture", "Foo", "--title", "LF on purpose", "--keep-eol"));
  assert.match(r.out, /WARN: \S+lf-on-purpose rewrites \d+ lines of Foo_Data\/Data\.lua that differ only in line breaks/);
  ok(f.run("doctor"), /Foo +WARN: \S+lf-on-purpose rewrites \d+ lines of Foo_Data\/Data\.lua/);
  ok(f.run("set", "Foo", "lf-on-purpose", "status=dropped"));
  assert.doesNotMatch(f.run("doctor").out, /lf-on-purpose/, "only active migrations are checked");
});

test("a file with a non-ASCII name is deployed and reverted like any other", t => {
  const f = setup(t);
  ok(f.run("edit", "Foo"));
  fs.writeFileSync(f.work("Foo/Añadido.lua"), "local n = 1\n");
  ok(f.run("capture", "Foo", "--title", "New file"));
  ok(f.run("deploy", "Foo"), /deployed \(1 files\)/);
  assert.equal(f.read("Foo/Añadido.lua"), "local n = 1\n");
  ok(f.run("status", "Foo"), /Foo +built/);
  ok(f.run("revert", "Foo"));
  assert.ok(!fs.existsSync(f.path("Foo/Añadido.lua")));
});
