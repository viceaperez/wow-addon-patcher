"use strict";
// watch and queue: updates by the addon manager, handled unattended. The Watcher is driven with a fake clock.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const { Fixture } = require("./fixture");
const { Watcher, summarize } = require("../src/watcher");
const { Context } = require("../src/context");
const { loadConfig } = require("../src/config");

const ok = (r, re) => { assert.equal(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };
const fails = (r, re) => { assert.notEqual(r.code, 0, r.out); if (re) assert.match(r.out, re); return r; };

function setup(t, config = {}) {
  const f = new Fixture();
  t.after(() => f.cleanup());
  f.configure = c => fs.writeFileSync(f.config, JSON.stringify({ ...JSON.parse(fs.readFileSync(f.config, "utf8")), ...c }));
  f.configure(config);
  ok(f.run("adopt", "Foo"));
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/Core.lua", 5, "local core5 = 'patch'", f.work("Foo/Core.lua"));
  ok(f.run("capture", "Foo", "--title", "Patch"));
  ok(f.run("deploy", "Foo"));
  f.time = 1e6;
  f.logged = [];
  f.watcher = () => new Watcher({ makeContext: () => new Context({ config: loadConfig({ file: f.config, cwd: f.root, env: f.env }), json: true, out: () => {} }),
    settle: 60e3, now: () => f.time, log: l => f.logged.push(l) });
  // The list's modification time must differ from the last look's, however fast the test runs.
  f.update = (...a) => { f.installStock(...a); fs.utimesSync(f.manifest, new Date(), new Date(Date.now() + (f.bump = (f.bump || 0) + 5000))); };
  return f;
}
const patched = f => /'patch'/.test(f.read("Foo/Core.lua"));

test("an update is patched again once its files have settled, and only then", t => {
  const f = setup(t), w = f.watcher();
  assert.deepEqual(w.tick(), []);
  f.update("2.0.0", 200);
  assert.deepEqual(w.tick(), []);
  f.time += 50e3;
  f.write("Foo/Late.lua", ["local late = 1"]); // still installing
  assert.deepEqual(w.tick(), []);
  f.time += 50e3;
  assert.deepEqual(w.tick(), []);
  assert.ok(!patched(f));
  f.time += 11e3;
  const [r] = w.tick();
  assert.deepEqual([r.key, r.ok, r.version], ["Foo", true, "2.0.0"]);
  assert.ok(patched(f));
  ok(f.run("status", "Foo"), /Foo +built \| vendor 2\.0\.0/);
  assert.deepEqual(w.tick(), []);
  ok(f.run("queue"), /nothing queued/);
});

test("an addon whose folders aren't all there yet, or whose files lag behind the list, is waited for", t => {
  const f = setup(t), w = f.watcher();
  const old = path.join(f.root, "old");
  fs.cpSync(f.addons, old, { recursive: true });
  f.update("2.0.0", 200);
  const fresh = path.join(f.root, "fresh");
  fs.renameSync(f.path("Foo_Data"), fresh);
  w.tick(); f.time += 120e3;
  assert.deepEqual(w.tick(), [], "a folder is missing");
  fs.renameSync(fresh, f.path("Foo_Data"));
  fs.renameSync(f.path("Foo"), fresh);
  fs.cpSync(path.join(old, "Foo"), f.path("Foo"), { recursive: true });
  w.tick(); f.time += 120e3;
  fs.rmSync(f.path("Foo"), { recursive: true });
  fs.renameSync(fresh, f.path("Foo"));
  assert.deepEqual(w.tick(), [], "the files changed since the last look");
  f.time += 61e3;
  assert.equal(w.tick()[0].ok, true);
  assert.ok(patched(f));
});

test("a patch that no longer applies: the game runs the new stock, the queue says what to fix, until it is", t => {
  const f = setup(t), w = f.watcher();
  const lines = Array.from({ length: 30 }, (_, i) => `local other${i} = ${i}`);
  f.update("2.0.0", 200, { "Foo/Core.lua": lines });
  w.tick(); f.time += 61e3;
  const [r] = w.tick();
  assert.equal(r.ok, false);
  assert.match(r.reason, /no longer applies: \S+-patch \(fix Foo/);
  assert.match(f.read("Foo/Core.lua"), /other3/);
  assert.match(f.run("queue").out, /Foo +2\.0\.0 \(\d{4}-\d\d-\d\d\): no longer applies: \S+-patch/);
  f.time += 700e3;
  assert.deepEqual(w.tick(), [], "it isn't tried over and over");
  const id = fs.readdirSync(path.join(f.store, "Foo", "migrations"))[0].replace(/\.\w+$/, "");
  ok(f.run("set", "Foo", id, "status=dropped"));
  ok(f.run("deploy", "Foo"));
  ok(f.run("queue"), /nothing queued/);
});

test("a Lua error after an update is queued", t => {
  const f = setup(t, { elune: [process.execPath, path.join(__dirname, "fake-elune.js")] }), w = f.watcher();
  ok(f.run("edit", "Foo"));
  f.editLine("Foo/UI.lua", 5, "local ui5 = = 1", f.work("Foo/UI.lua"));
  ok(f.run("capture", "Foo", "--title", "Typo"));
  f.update("2.0.0", 200);
  w.tick(); f.time += 61e3;
  assert.match(w.tick()[0].reason, /Lua syntax error: Foo\/UI\.lua:5/);
  assert.ok(!patched(f));
  assert.match(f.run("queue").out, /Lua syntax error/);
});

test("another run's lock is waited out; hand edits and test builds are left alone", t => {
  const f = setup(t), w = f.watcher();
  const lock = path.join(f.store, "Foo", ".lock");
  f.update("2.0.0", 200);
  w.tick(); f.time += 61e3;
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, time: Date.now() }));
  assert.deepEqual(w.tick(), []);
  assert.ok(f.logged.some(l => /in use by another run/.test(l)));
  fs.rmSync(lock);
  assert.equal(w.tick()[0].ok, true);
  // Same file id: whatever changed in the game, it wasn't an update.
  f.editLine("Foo/Core.lua", 7, "local core7 = 'by hand'");
  fs.utimesSync(f.manifest, new Date(), new Date(Date.now() + 9e5));
  w.tick(); f.time += 700e3;
  assert.deepEqual(w.tick(), []);
  assert.match(f.read("Foo/Core.lua"), /by hand/);
});

test("a new file with the contents we know still gets its patches back", t => {
  const f = setup(t), w = f.watcher();
  f.update("1.0.0", 101);
  w.tick(); f.time += 61e3;
  assert.deepEqual(w.tick(), []);
  f.time += 600e3;
  assert.equal(w.tick()[0].ok, true);
  assert.ok(patched(f));
});

test("watch --once: catches up, notifies, logs; a second watch is refused; doctor knows", async t => {
  const f = setup(t);
  const heard = path.join(f.root, "heard.txt");
  fs.writeFileSync(path.join(f.root, "notify.js"), `require("fs").writeFileSync(${JSON.stringify(heard)}, process.argv.slice(2).join("|"))`);
  f.configure({ notify: [process.execPath, path.join(f.root, "notify.js")] });
  assert.doesNotMatch(f.run("doctor").out, /^watch /m);
  f.update("2.0.0", 200);
  ok(f.run("watch", "--once", "--settle", "0"), /Foo +synced to 2\.0\.0/);
  assert.ok(patched(f));
  assert.equal(fs.readFileSync(heard, "utf8"), "Addon patches|Patched again: Foo 2.0.0. If the game is open, restart it.");
  assert.match(fs.readFileSync(path.join(f.store, "watch.log"), "utf8"), /Foo: patched again on 2\.0\.0/);
  ok(f.run("doctor"), /watch +WARN: not running/);
  fails(f.run("watch", "Foo"), /takes no names/);
  fails(f.run("watch", "--settle", "x"), /needs a number/);

  const child = spawn(process.execPath, [path.join(__dirname, "..", "bin", "wow-addon-patcher.js"), "watch", "--settle", "0", "--interval", "0.2"], { cwd: f.root, env: { ...process.env, ...f.env }, stdio: "ignore" });
  const until = async (what, fn) => { for (let i = 0; i < 150; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 100)); } assert.fail(`never: ${what}`); };
  try {
    await until("watching", () => fs.existsSync(path.join(f.store, "watch.json")));
    fails(f.run("watch", "--once"), /already watching \(pid \d+/);
    ok(f.run("doctor"), /watch +ok: running since/);
    f.update("3.0.0", 300);
    await until("patched", () => { try { return patched(f) && /vendor 3\.0\.0/.test(f.run("status", "Foo").out); } catch { return false; } });
  } finally { const gone = new Promise(r => child.on("exit", r)); child.kill(); await gone; }
  assert.match(f.run("doctor").out, /watch +WARN: not running/);
});

test("the summary names what to test and what to repair", () => {
  const r = (key, o) => ({ key, version: "2", ok: true, merged: [], inVendor: [], ...o });
  assert.equal(summarize([r("A"), r("B", { merged: ["x"] }), r("C", { ok: false }), r("D", { inVendor: ["y"] })]),
    "Patched again: A 2, B 2, D 2. Needs repair: C 2. Test these, a patch was merged into changed code: B. The author may have shipped our fix: D. If the game is open, restart it.");
});

test("two runs starting together: only one gets a project's lock", t => {
  const f = setup(t);
  const script = `const { ProjectStore } = require(${JSON.stringify(path.join(__dirname, "..", "src", "project"))});
    try { new ProjectStore(${JSON.stringify(f.store)}).pick(["Foo"])[0].lock("x"); console.log("got"); setTimeout(() => {}, 1500); } catch (e) { console.log("no"); }`;
  const runs = Array.from({ length: 4 }, () => new Promise(res => {
    const c = spawn(process.execPath, ["-e", script]); let out = ""; c.stdout.on("data", d => (out += d)); c.on("exit", () => res(out.trim()));
  }));
  return Promise.all(runs).then(o => assert.equal(o.filter(x => x === "got").length, 1, o.join()));
});
