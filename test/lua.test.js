"use strict";
// The Lua check. Runs with a stand-in for Elune, or the real one when WAP_TEST_ELUNE names its interpreter.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { Fixture } = require("./fixture");
const { LuaChecker } = require("../src/lua");

const REAL = process.env.WAP_TEST_ELUNE;
const ELUNE = REAL ? [REAL] : [process.execPath, path.join(__dirname, "fake-elune.js")];
const ok = (r, re) => { assert.equal(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };
const fails = (r, re) => { assert.notEqual(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };
function setup(t, elune = ELUNE, extra) {
  const f = new Fixture();
  t.after(() => f.cleanup());
  if (extra) f.installStock("1.0.0", 100, extra);
  fs.writeFileSync(f.config, JSON.stringify({ ...JSON.parse(fs.readFileSync(f.config, "utf8")), elune }));
  ok(f.run("adopt", "Foo"));
  return f;
}
function patch(f, title, rel, line, text) {
  ok(f.run("edit", "Foo"));
  f.editLine(rel, line, text, f.work(rel));
  return ok(f.run("capture", "Foo", "--title", title));
}

test("a syntax error: capture warns, build and deploy stop, --no-check deploys anyway", t => {
  const f = setup(t);
  assert.match(patch(f, "Typo", "Foo/Core.lua", 5, "local core5 = = 1").out, /WARN: Lua syntax error: Foo\/Core\.lua:5: unexpected symbol near '='/);
  fails(f.run("build", "Foo"), /FAILED Lua check: Foo\/Core\.lua:5/);
  fails(f.run("deploy", "Foo"), /NOT deployed: Lua syntax error: Foo\/Core\.lua:5: .*--no-check/);
  assert.doesNotMatch(f.read("Foo/Core.lua"), /= =/, "the game is untouched");
  const json = JSON.parse(fails(f.run("deploy", "Foo", "--json")).out);
  assert.deepEqual(json.results[0].lua.map(b => [b.file, b.line]), [["Foo/Core.lua", 5]]);
  fails(f.run("sync", "Foo"), /was "stock \(deploy\)": NOT deployed: Lua syntax error/);
  ok(f.run("deploy", "Foo", "--no-check"), /deployed \(1 files\)/);
});

test("sync after an update stops on a syntax error and leaves stock in the game", t => {
  const f = setup(t);
  patch(f, "Typo", "Foo/Core.lua", 5, "local core5 = = 1");
  f.installStock("2.0.0", 200);
  fails(f.run("sync", "Foo"), /vendor 2\.0\.0 recorded; NOT deployed: Lua syntax error: .*the game runs stock/);
  ok(f.run("status", "Foo"), /stock \(deploy\) \| vendor 2\.0\.0/);
});

test("good code deploys; a file the addon ships broken doesn't stop a patch to it", t => {
  const f = setup(t, ELUNE, { "Foo/UI.lua": ["local a = 1", "local b = = 2", "local c = 3"] });
  patch(f, "Good", "Foo/Core.lua", 5, "local core5 = 6");
  patch(f, "In a broken file", "Foo/UI.lua", 1, "local a = 2");
  ok(f.run("deploy", "Foo"), /deployed \(2 files\)/);
});

test("doctor names Elune; one that can't run is an error there and stops a deploy", t => {
  const f = setup(t);
  ok(f.run("doctor"), /elune +ok: /);
  patch(f, "Good", "Foo/Core.lua", 5, "local core5 = 6");
  const cfg = JSON.parse(fs.readFileSync(f.config, "utf8"));
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, elune: "nowhere/lua" }));
  fails(f.run("doctor"), /elune +ERROR: Elune can't run/);
  fails(f.run("deploy", "Foo"), /ERROR: Elune can't run/);
  fs.writeFileSync(f.config, JSON.stringify({ ...cfg, elune: undefined }));
  ok(f.run("doctor"), /elune +ok: not set/);
  ok(f.run("deploy", "Foo"), /deployed/);
});

test("the real Elune: byte order mark, CRLF, later Lua's syntax, compiled Lua", { skip: !REAL && "WAP_TEST_ELUNE not set" }, () => {
  const file = (name, text) => ({ file: name, data: Buffer.from(text, "latin1") });
  const bad = new LuaChecker(ELUNE).check([file("bom", "\xef\xbb\xbflocal a = 1\r\n"), file("empty", ""), file("goto", "local a = 1\r\ngoto x\r\n::x::\r\n"),
    file("neq", "if 1 != 2 then end"), file("open", "function f()\nreturn 1\n"), file("compiled", "\x1bLua")]);
  assert.deepEqual(bad.map(b => [b.file, b.line]), [["goto", 2], ["neq", 1], ["open", 3], ["compiled", 1]]);
});
