"use strict";
// Health checks for `doctor`. Each check returns findings: { name, level: "ok" | "warn" | "error", msg }.
// Read-only: nothing here changes the store, the game folder or a repo.
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const { Migration } = require("./migration");
const { STATES } = require("./game");
const { LINK_STATES } = require("./links");
const { EMBED_STATES } = require("./embeds");
const { tocSuffixStats } = require("./discover");
const { lineEndingChurn } = require("./eol");
const { findBash } = require("./packager");
const { watchState } = require("./watch-state");
const { Queue } = require("./queue");

const MIN_NODE = 20, MIN_GIT = [2, 25];
const ok = (name, msg) => ({ name, level: "ok", msg });
const warn = (name, msg) => ({ name, level: "warn", msg });
const error = (name, msg) => ({ name, level: "error", msg });
const LOCK_TTL = 15 * 60e3;

function checkNode() {
  const major = +process.versions.node.split(".")[0];
  return [major >= MIN_NODE ? ok("node", process.versions.node) : error("node", `${process.versions.node}: needs ${MIN_NODE} or later`)];
}

function checkGit() {
  let v;
  try { v = execFileSync("git", ["--version"], { encoding: "utf8" }).trim(); } catch { return [error("git", "not found on the PATH")]; }
  const m = /(\d+)\.(\d+)/.exec(v), [maj, min] = m ? [+m[1], +m[2]] : [0, 0];
  const good = maj > MIN_GIT[0] || (maj === MIN_GIT[0] && min >= MIN_GIT[1]);
  return [good ? ok("git", v) : error("git", `${v}: needs ${MIN_GIT.join(".")} or later`)];
}

function checkConfig(ctx) {
  const c = ctx.config;
  if (!c.file) return [warn("config", "no wow-addon-patcher.json found (run init): using defaults")];
  const out = [ok("config", c.file)];
  if (!c.addons) out.push(error("addons", 'not set: "addons" in the config, or WAP_ADDONS'));
  else if (!fs.existsSync(c.addons)) out.push(error("addons", `not found: ${c.addons}`));
  else out.push(ok("addons", `${c.addons} (${fs.readdirSync(c.addons).length} entries)`));
  return out;
}

function checkTocSuffixes(ctx) {
  const c = ctx.config;
  if (!c.addons || !fs.existsSync(c.addons)) return [];
  const stats = tocSuffixStats(c.addons);
  const seen = Object.entries(stats).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(", ") || "none";
  if (!c.tocSuffixes.length) return [warn("tocSuffixes", `none set: installed versions are read from plain .toc files only (installed suffixes: ${seen})`)];
  const unused = c.tocSuffixes.filter(s => !stats[s]);
  return [unused.length ? warn("tocSuffixes", `no installed addon ships ${unused.join(", ")} tocs (installed suffixes: ${seen})`)
    : ok("tocSuffixes", c.tocSuffixes.map(s => `${s} (${stats[s]} addons)`).join(", "))];
}

function checkVendorSource(ctx) {
  const vs = ctx.config.vendorSource;
  if (vs.type === "none") return [ok("vendor source", "none (versions come from .toc files)")];
  if (!ctx.config.addons || !fs.existsSync(ctx.config.addons)) return [];
  let src;
  try { src = ctx.source; } catch (e) { return [error("vendor source", e.message)]; }
  if (vs.type === "curseforge") {
    if (!src.manifest || !fs.existsSync(src.manifest)) return [warn("vendor source", `CurseForge app file not found (${src.manifest || "no default on this system"}): set vendorSource.manifest, or type "none"`)];
    const n = src.list().length;
    return [n ? ok("vendor source", `CurseForge app: ${n} addons installed in this client`) : warn("vendor source", "CurseForge app knows no addons in this AddOns folder (another client?)")];
  }
  return [ok("vendor source", `${src.name}: ${src.list().length} addons`)];
}

function checkStore(ctx) {
  const dir = ctx.config.store;
  if (!fs.existsSync(dir)) return [ok("store", `${dir} (created on first adopt)`)];
  const probe = path.join(dir, `.doctor-${process.pid}`);
  try { fs.writeFileSync(probe, ""); fs.rmSync(probe); } catch { return [error("store", `${dir} is not writable`)]; }
  let git = "not in a git repo: no backup (see the wiki's Setup page)";
  try {
    execFileSync("git", ["-C", dir, "rev-parse", "--is-inside-work-tree"], { stdio: "pipe" });
    let ignored = false;
    try { execFileSync("git", ["-C", dir, "check-ignore", "-q", "."], { stdio: "pipe" }); ignored = true; } catch { /* not ignored */ }
    git = ignored ? "inside a git repo that ignores it: no backup" : "in a git repo";
  } catch { /* not a repo */ }
  return [ok("store", `${dir} (${ctx.store.list().length} projects; ${git})`)];
}

function checkElune(ctx) {
  if (!ctx.lua) return [ok("elune", "not set: Lua files aren't checked before a deploy")];
  ctx.lua.check([]); // throws when it can't run or is another Lua
  return [ok("elune", ctx.config.elune.join(" "))];
}

// One project: its repo, migration files, lock, uncaptured edits, last build and state in the game.
function checkProject(ctx, p) {
  const out = [];
  if (!p.git.rev("refs/heads/vendor")) return [error(p.key, "vendor.git has no vendor branch: the project is damaged")];
  for (const name of p.migrations.names()) {
    let m;
    try { m = Migration.read(path.join(p.migrations.dir, name)); } catch (e) { out.push(error(p.key, `migration ${name} can't be read: ${e.message}`)); continue; }
    if (m.active) for (const c of lineEndingChurn(m.body))
      out.push(warn(p.key, `${m.id} rewrites ${c.lines} lines of ${c.file} that differ only in line breaks (whole-file line-ending change?)`));
  }
  const lockFile = path.join(p.dir, ".lock");
  if (fs.existsSync(lockFile)) {
    let l = {}; try { l = JSON.parse(fs.readFileSync(lockFile, "utf8")); } catch { /* unreadable: treated as stale */ }
    let alive = false; try { process.kill(l.pid, 0); alive = true; } catch { /* gone */ }
    out.push(alive && Date.now() - l.time < LOCK_TTL ? warn(p.key, `in use by another run (pid ${l.pid}${l.owner ? `, ${l.owner}` : ""})`)
      : warn(p.key, "stale lock (its run is gone): the next command takes it over"));
  }
  for (const w of p.workAreas()) {
    const info = p.state(w.name) || {};
    const who = info.session ? ` (session ${info.session})` : "";
    try {
      const dirty = execFileSync("git", ["-C", w.dir, "status", "--porcelain"], { encoding: "utf8" }).trim();
      if (dirty) out.push(warn(p.key, `${w.name}/ has edits not captured yet${who}: capture them, or discard ${p.key} --force from that session`));
    } catch (e) { out.push(warn(p.key, `${w.name}/ can't be read: ${e.message.split("\n")[0]}`)); }
  }
  const bs = p.state("build-state");
  if (bs && bs.head === p.git.rev("refs/heads/build") && bs.problems.length)
    out.push(warn(p.key, `last build: ${bs.problems.map(x => `${x.id} ${x.outcome}`).join(", ")}`));
  try {
    const st = ctx.game.state(p);
    if (![STATES.BUILT, STATES.STOCK_ONLY, STATES.TEST_BUILD].includes(st)) out.push(warn(p.key, st));
  } catch (e) { out.push(error(p.key, `state in the game can't be read: ${e.message.split("\n")[0]}`)); }
  return out.length ? out : [ok(p.key, p.testBuild ? `test build ${p.testBuild.version}` : "built")];
}

function checkProjects(ctx) {
  if (!ctx.config.addons || !fs.existsSync(ctx.config.addons)) return [];
  return ctx.store.list().flatMap(p => checkProject(ctx, p));
}

function checkLinks(ctx) {
  if (!Object.keys(ctx.config.links).length || !fs.existsSync(ctx.config.addons || "")) return [];
  return ctx.links.folders().map(f => {
    const st = ctx.links.state(f);
    return st === LINK_STATES.LINKED ? ok(f, "linked") : st === LINK_STATES.NO_TARGET ? error(f, `link target missing: ${ctx.links.target(f)}`) : warn(f, `link: ${st}`);
  });
}

function checkRepos(ctx) {
  return Object.entries(ctx.config.repos).map(([name, r]) => {
    if (!fs.existsSync(r.path)) return error(`repo ${name}`, `not found: ${r.path}`);
    try { return ok(`repo ${name}`, `${r.ref} @ ${ctx.repos.resolve(name, r.ref).slice(0, 7)}`); }
    catch (e) { return error(`repo ${name}`, e.message); }
  });
}

function checkEmbeds(ctx) {
  if (!Object.keys(ctx.config.embeds).length || !fs.existsSync(ctx.config.addons || "")) return [];
  return ctx.embeds.dests().map(d => {
    try {
      const s = ctx.embeds.state(d);
      return s.state === EMBED_STATES.EMBEDDED ? ok(d, s.detail) : warn(d, `embed: ${s.detail}`);
    } catch (e) { return error(d, `embed: ${e.message.split("\n")[0]}`); }
  });
}

function checkTestBuilds(ctx) {
  const c = ctx.config, names = Object.keys(c.testBuilds);
  if (!names.length) return [];
  const out = names.filter(n => !fs.existsSync(path.join(c.testBuilds[n], ".git"))).map(n => error(n, `test builds: not a git repo: ${c.testBuilds[n]}`));
  if (!c.packager || !fs.existsSync(c.packager)) out.push(error("packager", c.packager ? `not found: ${c.packager}` : 'not set: "packager" in the config, for test builds'));
  else { findBash(); out.push(ok("packager", c.packager)); }
  return out;
}

function checkIgnored(ctx) {
  const c = ctx.config;
  if (!c.ignore.length || !fs.existsSync(c.addons || "")) return [];
  const projects = ctx.store.list(), patched = new Set(projects.flatMap(p => [...ctx.game.ignoredFiles(p).patched]).map(f => f.toLowerCase()));
  return c.ignore.map(f => {
    if (!projects.some(p => p.folders.some(x => f.toLowerCase().startsWith(`${x.toLowerCase()}/`)))) return warn(f, "ignore: no project manages that folder");
    if (patched.has(f.toLowerCase())) return warn(f, "ignore: has no effect, a migration changes this file");
    return fs.existsSync(path.join(c.addons, f)) ? ok(f, "ignored") : warn(f, "ignore: not in the game");
  });
}

// Only for a setup that uses it: it left a log.
function checkWatch(ctx) {
  const s = watchState(ctx.config.store), used = fs.existsSync(path.join(ctx.config.store, "watch.log"));
  if (!s && !used) return [];
  const out = [!s || !s.running ? warn("watch", "not running: addon updates aren't patched again by themselves")
    : s.trouble ? warn("watch", `running, with trouble: ${s.trouble}`) : ok("watch", `running since ${s.started}`)];
  const open = Object.keys(new Queue(ctx).open());
  if (open.length) out.push(warn("queue", `updates to repair: ${open.join(", ")} (run queue)`));
  return out;
}

const CHECKS = [checkNode, checkGit, checkConfig, checkTocSuffixes, checkVendorSource, checkStore, checkElune, checkProjects, checkLinks, checkRepos, checkEmbeds, checkTestBuilds, checkIgnored, checkWatch];

// Runs every check; one that throws becomes an error finding instead of stopping the rest.
function runChecks(ctx, checks = CHECKS) {
  return checks.flatMap(c => { try { return c(ctx); } catch (e) { return [error(c.name.replace(/^check/, "").toLowerCase(), e.message.split("\n")[0])]; } });
}

module.exports = { runChecks, CHECKS };
