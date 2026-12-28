"use strict";
// Setting up and checking a setup: init, doctor.
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const { CONFIG_FILE } = require("../config");
const { DEFAULT_MANIFEST } = require("../sources/curseforge");
const { findClients, tocSuffixStats, guessTocSuffixes } = require("../discover");
const { runChecks } = require("../doctor");

// What a git repo of the store leaves out: scratch checkouts (worktrees of each vendor.git) and run locks.
const STORE_GITIGNORE = "# wow-addon-patcher: scratch checkouts and locks aren't part of a backup\nwork/\nwork-*/\nwork.json\nwork-*.json\nvendor.git/worktrees/\n.lock\nwatch.json\nwatch.log\nwatch.log.old\n";

// Makes the store a git repo for backups (commit and push it to a private remote yourself). Leaves an existing repo be.
function initStoreRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const ignore = path.join(dir, ".gitignore");
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, STORE_GITIGNORE);
  if (fs.existsSync(path.join(dir, ".git"))) return `${dir} is already a git repo (.gitignore checked)`;
  execFileSync("git", ["init", "-q", dir]);
  return `${dir} is now a git repo: commit it and push it to a PRIVATE remote for a backup (it holds the addons' code)`;
}

const describe = c => `${c.name} (${c.addons}; ${c.addonCount} addons${c.curseforge !== undefined ? ", CurseForge app" : ""})`;

// Which client to set up: the one named, else the only one found, else the only one the CurseForge app manages.
function pickClient(clients, opts) {
  if (opts.addons) {
    const addons = path.resolve(String(opts.addons));
    if (!fs.existsSync(addons)) throw new Error(`not found: ${addons}`);
    return clients.find(c => path.resolve(c.addons).toLowerCase() === addons.toLowerCase())
      || { name: path.basename(path.dirname(path.dirname(addons))), addons, addonCount: fs.readdirSync(addons).length };
  }
  if (opts.client) {
    const c = clients.find(x => x.name.toLowerCase() === String(opts.client).toLowerCase());
    if (!c) throw new Error(`no client "${opts.client}" found${clients.length ? ` (found: ${clients.map(x => x.name).join(", ")})` : ""}: use --addons <AddOns folder>`);
    return c;
  }
  if (!clients.length) throw new Error("no WoW client found: run init --addons <path to Interface/AddOns> (or --root <World of Warcraft folder>)");
  if (clients.length === 1) return clients[0];
  const managed = clients.filter(c => c.curseforge !== undefined);
  if (managed.length === 1) return managed[0];
  throw new Error(`found ${clients.length} clients, pick one with --client <name> (or --addons <path>): ${clients.map(describe).join("; ")}`);
}

const init = {
  name: "init", createsConfig: true, usage: "init [--client <_name_> | --addons <AddOns folder>] [--root <WoW folder>] [--store <dir>] [--store-git] [--force]",
  summary: "find your WoW client and write wow-addon-patcher.json for it (then run doctor)",
  run(ctx, args, opts) {
    const file = ctx.config.requested || path.join(ctx.config.cwd, CONFIG_FILE);
    if (fs.existsSync(file) && !opts.force) throw new Error(`${file} already exists: init --force replaces it`);
    const manifest = ctx.config.vendorSource.manifest || DEFAULT_MANIFEST;
    const clients = findClients({ manifest, ...(opts.root ? { roots: [path.resolve(String(opts.root))] } : {}) });
    const client = pickClient(clients, opts);

    const stats = tocSuffixStats(client.addons);
    const guess = guessTocSuffixes(client.name, stats);
    const store = typeof opts.store === "string" ? opts.store : "addon-patches";
    const rel = p => { const r = path.relative(path.dirname(file), p); return (r && !r.startsWith("..") && !path.isAbsolute(r) ? r : p).split(path.sep).join("/"); };
    const config = { addons: client.addons.split(path.sep).join("/"), store: rel(path.resolve(path.dirname(file), store)), tocSuffixes: guess.suffixes };
    if (client.curseforge === undefined) config.vendorSource = { type: "none" };
    fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");

    ctx.report("config", `wrote ${file}`);
    ctx.report("client", describe(client));
    const seen = Object.entries(stats).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(", ") || "none";
    ctx.report("tocSuffixes", guess.suffixes.length ? `${JSON.stringify(guess.suffixes)}: ${guess.reason}`
      : `none set (${guess.reason}); installed suffixes: ${seen}. Put yours in "tocSuffixes", most specific first`);
    ctx.report("vendor source", client.curseforge !== undefined ? `CurseForge app (${client.curseforge} addons)` : "none: this client isn't managed by the CurseForge app");
    if (opts["store-git"]) ctx.report("store", initStoreRepo(path.resolve(path.dirname(file), store)));
    ctx.report("next", "wow-addon-patcher doctor, then: addons, adopt <Folder>");
  },
};

const doctor = {
  name: "doctor", usage: "doctor", summary: "check the setup: node, git, config, AddOns, vendor source, store, every project, links, repos, embeds",
  run(ctx) {
    const findings = runChecks(ctx);
    for (const f of findings) ctx.report(f.name, f.level === "ok" ? `ok: ${f.msg}` : f.level === "warn" ? `WARN: ${f.msg}` : `ERROR: ${f.msg}`, { level: f.level });
    const n = l => findings.filter(f => f.level === l).length;
    ctx.report("doctor", `${n("error")} errors, ${n("warn")} warnings${n("error") ? "" : n("warn") ? ": works, see the warnings" : ": all good"}`);
  },
};

module.exports = [init, doctor];
