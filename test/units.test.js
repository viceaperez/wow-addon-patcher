"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { Migration } = require("../src/migration");
const { MigrationSet, stamp, unstamp, slugify } = require("../src/migration-set");
const { tocVersions } = require("../src/toc");
const { loadConfig } = require("../src/config");
const { parseArgs } = require("../src/cli");
const { CurseForgeSource } = require("../src/sources/curseforge");
const { createVendorSource } = require("../src/sources");

const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "wap-unit-")); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test("migration header round-trips and keeps the patch bytes", () => {
  const body = Buffer.from("diff --git a/Foo/a.lua b/Foo/a.lua\r\n--- a/Foo/a.lua\r\n+++ b/Foo/a.lua\r\n@@ -1 +1 @@\r\n-x\r\n+y\r\n");
  const m = new Migration("/x/20260101T000000-a.patch", { Title: "T", Status: "active", Copy: ["a -> b"], Notes: ["n1", "n2"], Custom: "c" }, body);
  const back = Migration.parse(m.file, m.serialize());
  assert.deepEqual(back.header, m.header);
  assert.ok(back.body.equals(body));
  assert.deepEqual(back.copies, [["a", "b"]]);
  assert.deepEqual(back.files, ["Foo/a.lua"]);
  assert.equal(back.id, "20260101T000000-a");
});

test("withChanges validates status and appends notes", () => {
  const m = new Migration("/x/a.patch", { Title: "T" }, Buffer.alloc(0));
  const c = m.withChanges({ status: "disabled" }).withChanges({ note: "a" }).withChanges({ Note: "b" });
  assert.equal(c.status, "disabled");
  assert.deepEqual(c.header.Notes, ["a", "b"]);
  assert.equal(m.status, "active", "original unchanged");
  assert.throws(() => m.withChanges({ status: "nope" }), /status must be one of/);
});

test("ids: timestamps parse back, both formats", () => {
  const d = new Date(Date.UTC(2026, 0, 31, 15, 30, 42));
  assert.equal(stamp(d), "20260131T153042");
  assert.equal(unstamp("20260131T153042-x.patch").getTime(), d.getTime());
  assert.equal(unstamp("20260131T1530-x.patch").getTime(), Date.UTC(2026, 0, 31, 15, 30));
  assert.throws(() => unstamp("nope"));
  assert.equal(slugify("LibX: don't write (1.2)!"), "libx-don-t-write-1-2");
});

test("MigrationSet.create keeps order even with clock skew or same second", t => {
  const set = new MigrationSet(tmp(t));
  const when = new Date(Date.UTC(2026, 0, 1));
  set.create("b", { Title: "b" }, Buffer.alloc(0), when);
  set.create("a", { Title: "a" }, Buffer.alloc(0), when);
  set.create("c", { Title: "c" }, Buffer.alloc(0), new Date(Date.UTC(2025, 0, 1)));
  assert.deepEqual(set.all().map(m => m.title), ["b", "a", "c"]);
  assert.throws(() => set.find("zzz"), /no migration/);
});

test("toc versions: configured client suffix first, then plain", t => {
  const d = path.join(tmp(t), "Foo");
  fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, "Foo.toc"), "## Version: plain\n");
  fs.writeFileSync(path.join(d, "Foo_Mainline.toc"), "## Version: main\r\n");
  fs.writeFileSync(path.join(d, "Foo_Vanilla.toc"), "## Version: vanilla\n");
  assert.deepEqual(Object.values(tocVersions(d, ["_Vanilla"])), ["vanilla", "plain", "main"]);
  assert.deepEqual(Object.values(tocVersions(d, []))[0], "plain");
  assert.deepEqual(tocVersions(path.join(d, "missing")), {});
});

test("config: file found upward, paths relative to it, env overrides", t => {
  const d = tmp(t);
  fs.mkdirSync(path.join(d, "a", "b"), { recursive: true });
  fs.writeFileSync(path.join(d, "wow-addon-patcher.json"), JSON.stringify({ addons: "game/AddOns", store: "s", sessionEnv: ["MY_ID"] }));
  const c = loadConfig({ cwd: path.join(d, "a", "b"), env: { MY_ID: "42", WAP_SOURCE: "me" } });
  assert.equal(c.addons, path.join(d, "game", "AddOns"));
  assert.equal(c.store, path.join(d, "s"));
  assert.equal(c.session, "42");
  assert.equal(c.defaultSource, "me");
  const o = loadConfig({ cwd: path.join(d, "a"), env: { WAP_ADDONS: "/elsewhere", WAP_STORE: "x" } });
  assert.equal(o.addons, path.resolve(d, "/elsewhere"));
  assert.equal(o.store, path.join(d, "x"));
});

test("args: repeatable --copy/--note, --k=v, -p", () => {
  const { args, opts } = parseArgs(["Foo", "--title", "T", "--copy", "a -> b", "--copy=c -> d", "--from-game", "-p", "2", "--note", "n"]);
  assert.deepEqual(args, ["Foo"]);
  assert.deepEqual(opts, { title: "T", copy: ["a -> b", "c -> d"], "from-game": true, p: "2", note: ["n"] });
});

test("args: on/off flags never take the next word as their value", () => {
  assert.deepEqual(parseArgs(["Foo", "--stat", "Foo/Core.lua"]), { args: ["Foo", "Foo/Core.lua"], opts: { stat: true } });
  assert.deepEqual(parseArgs(["--accept", "Foo", "--version", "2.0"]), { args: ["Foo"], opts: { accept: true, version: "2.0" } });
  assert.deepEqual(parseArgs(["--json", "Foo", "--force", "Bar", "--game", "x"]).args, ["Foo", "Bar", "x"]);
  assert.deepEqual(parseArgs(["Foo", "--from-game", "--title", "T"]).opts, { "from-game": true, title: "T" });
});

test("CurseForge source picks the instance holding the AddOns folder", t => {
  const d = tmp(t);
  const manifest = path.join(d, "m.json");
  const entry = (id, folder) => ({ addonID: id, name: folder, installedFile: { id: id * 10, fileName: `${folder}.zip`, modules: [{ foldername: folder }] } });
  fs.writeFileSync(manifest, JSON.stringify([
    { installPath: path.join(d, "retail"), installedAddons: [entry(1, "A")] },
    { installPath: path.join(d, "classic") + path.sep, installedAddons: [entry(2, "B")] },
  ]));
  const s = new CurseForgeSource({ manifest }, path.join(d, "classic", "Interface", "AddOns"));
  assert.deepEqual(s.list().map(e => e.projectId), [2]);
  assert.equal(s.byFolder("B").fileId, 20);
  assert.equal(s.byFolder("A"), null);
  assert.equal(new CurseForgeSource({ manifest: path.join(d, "missing.json") }, d).list().length, 0);
  assert.equal(createVendorSource({ type: "none" }).byFolder("B"), null);
  assert.throws(() => createVendorSource({ type: "nope" }), /unknown vendorSource/);
});

test("help: every command has details and a wiki page; help <command>, <command> --help, unknown topics", () => {
  const commands = require("../src/commands");
  const { HELP } = require("../src/help");
  const { main } = require("../src/cli");
  for (const name of Object.keys(commands)) {
    assert.ok(HELP[name], `help.js has no entry for "${name}"`);
    assert.ok(HELP[name].text.length && HELP[name].page, `help for "${name}" is incomplete`);
  }
  assert.deepEqual(Object.keys(HELP).filter(n => !commands[n]), [], "help for commands that don't exist");
  const run = (...argv) => { const lines = []; const code = main(argv, { out: l => lines.push(l) }); return { code, out: lines.join("\n") }; };
  let r = run("help", "sync");
  assert.equal(r.code, 0);
  assert.match(r.out, /^usage: wow-addon-patcher sync /);
  assert.match(r.out, /--accept/);
  assert.match(r.out, /More: https:\/\/github\.com\/.+\/wiki\/After-an-Addon-Update$/);
  assert.match(run("set", "--help").out, /^usage: wow-addon-patcher set /);
  r = run("help", "nope");
  assert.equal(r.code, 1);
  assert.match(r.out, /no command "nope"/);
  assert.match(run("help").out, /help <command> for details/);
});

test("eol: toEol and lineEndingChurn", () => {
  const { toEol, lineEndingChurn } = require("../src/eol");
  assert.equal(toEol(Buffer.from("a\nb\r\nc\n"), "crlf").toString(), "a\r\nb\r\nc\r\n");
  assert.equal(toEol(Buffer.from("a\r\nb\nc\r\n"), "lf").toString(), "a\nb\nc\n");
  const body = n => Array.from({ length: n }, (_, i) => `l${i}`);
  const churn = ["diff --git a/F/x.lua b/F/x.lua", "--- a/F/x.lua", "+++ b/F/x.lua", "@@ -1,12 +1,12 @@",
    ...body(12).map(l => `-${l}\r`), ...body(12).map(l => `+${l}`)].join("\n");
  assert.deepEqual(lineEndingChurn(Buffer.from(churn)), [{ file: "F/x.lua", lines: 12 }]);
  const real = ["diff --git a/F/y.lua b/F/y.lua", "--- a/F/y.lua", "+++ b/F/y.lua", "@@ -1,12 +1,12 @@",
    ...body(12).map(l => `-${l}`), ...body(12).map(l => `+${l}x`)].join("\n");
  assert.deepEqual(lineEndingChurn(Buffer.from(real)), [], "real changes are not churn");
  assert.deepEqual(lineEndingChurn(Buffer.from(churn.split("\n").slice(0, 8).join("\n"))), [], "small diffs are ignored");
});
