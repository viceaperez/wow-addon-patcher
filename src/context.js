"use strict";
// Wires configuration to the services commands use. Built lazily: commands that don't touch the game folder
// (list, show, set) work without one configured.
const { loadConfig, requireAddons } = require("./config");
const { ProjectStore } = require("./project");
const { createVendorSource } = require("./sources");
const { Vendor } = require("./vendor");
const { GameFolder } = require("./game");
const { LinkSet } = require("./links");
const { SourceRepos } = require("./repos");
const { EmbedSet } = require("./embeds");
const { LuaChecker } = require("./lua");
const path = require("path");

class Context {
  // json: print one JSON document at the end instead of text lines (--json). command: its name, for that document.
  constructor({ config = loadConfig(), out = console.log, json = false, command = null, env = process.env } = {}) {
    this.env = env;
    this.config = config;
    this.store = new ProjectStore(config.store);
    this.lines = [];
    this.out = out;
    this.json = json;
    this.command = command;
    this.pending = {};
    this.text = [];
  }
  get source() { return this._source || (this._source = createVendorSource(this.config.vendorSource, this.config.addons)); }
  get vendor() {
    return this._vendor || (this._vendor = new Vendor({ source: this.source, addonsDir: requireAddons(this.config), tocSuffixes: this.config.tocSuffixes }));
  }
  get game() {
    return this._game || (this._game = new GameFolder({ addonsDir: requireAddons(this.config), root: this.config.root, vendor: this.vendor, repos: this.repos, ignore: this.config.ignore }));
  }

  get links() {
    return this._links || (this._links = new LinkSet({ addonsDir: requireAddons(this.config), links: this.config.links }));
  }

  get repos() { return this._repos || (this._repos = new SourceRepos(this.config.repos)); }
  get embeds() {
    return this._embeds || (this._embeds = new EmbedSet({ addonsDir: requireAddons(this.config), embeds: this.config.embeds,
      repos: this.repos, recordFile: path.join(this.config.store, "embeds.json") }));
  }

  // The Lua syntax check, or null when the config names no Elune.
  get lua() { return this.config.elune ? this._lua || (this._lua = new LuaChecker(this.config.elune)) : null; }

  // The same setup read anew: config file, store, the addon manager's list. Results are collected, not printed.
  fresh() {
    const config = this.config.file ? loadConfig({ file: this.config.file, cwd: this.config.cwd, env: this.env }) : this.config;
    return new Context({ config, out: () => {}, json: true, command: this.command, env: this.env });
  }
  // The results so far, [name, message, data], which are then forgotten instead of printed.
  takeResults() { const l = this.lines; this.lines = []; return l; }

  // Who is making a change: --source, else WAP_SOURCE.
  author(opts) {
    const s = opts.source || this.config.defaultSource;
    if (!s) throw new Error('say who is making this change: --source "<name>" (or set WAP_SOURCE)');
    return s;
  }
  docFor(project) {
    if (project.meta.doc) return project.meta.doc;
    return this.config.docTemplate ? this.config.docTemplate.replace("{key}", project.key) : null;
  }

  // Runs fn for each project under its lock; an error in one doesn't stop the others.
  each(projects, fn) {
    for (const p of projects) {
      let unlock;
      try { unlock = p.lock(this.config.session); fn(p); }
      catch (e) { this.report(p.key, `ERROR: ${e.message.split("\n")[0]}`); }
      finally { if (unlock) unlock(); }
    }
  }
  // One result line: <name> <message>. data: structured fields for --json (text output doesn't show them).
  report(name, msg, data = null) {
    const extra = this.pending[name];
    delete this.pending[name];
    this.lines.push([name, msg, extra || data ? { ...extra, ...data } : null]);
  }
  // Structured fields for the next report about <name> (e.g. each migration's outcome before "build complete").
  attach(name, data) { this.pending[name] = { ...this.pending[name], ...data }; }
  // Free text (list, show, build outcomes). With --json it goes to the document's "text" array.
  log(line) { if (this.json) this.text.push(line); else this.out(line); }

  // Prints the results; returns true if anything failed (exit code 1).
  flush() {
    for (const [name, data] of Object.entries(this.pending)) this.lines.push([name, "", data]);
    this.pending = {};
    const failed = this.lines.some(([n, m]) => isFailure(n, m));
    if (this.json) {
      const results = this.lines.map(([name, message, data]) => ({ name, message, level: levelOf(name, message, data), ...data }));
      this.out(JSON.stringify({ command: this.command, ok: !failed, results, ...(this.text.length ? { text: this.text } : {}) }, null, 2));
      this.text = [];
    } else for (const [n, m] of this.lines) this.out(`${n.padEnd(24)} ${m}`);
    this.lines = [];
    return failed;
  }
}

// A result that makes the run fail (exit code 1).
function isFailure(name, msg) { return name === "ERROR" || /^ERROR|FAILED|INCOMPLETE|NOT deployed/.test(msg); }
// "error" | "warn" | "ok" for --json: a command may set it (doctor); otherwise it follows the message.
function levelOf(name, msg, data) {
  if (data && data.level) return data.level;
  if (isFailure(name, msg)) return "error";
  return /^WARN|ALREADY IN VENDOR|CONFLICTS/.test(msg) ? "warn" : "ok";
}

module.exports = { Context, isFailure, levelOf };
