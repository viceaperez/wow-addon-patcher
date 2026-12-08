"use strict";
// Where things are. Read from wow-addon-patcher.json (found from the current folder upward, or --config /
// WAP_CONFIG), with environment overrides. Relative paths are relative to the config file's folder.
const fs = require("fs"), path = require("path");

const FILE = "wow-addon-patcher.json";

function findConfig(start) {
  for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
    const f = path.join(dir, FILE);
    if (fs.existsSync(f)) return f;
    if (path.dirname(dir) === dir) return null;
  }
}

function loadConfig({ file, cwd = process.cwd(), env = process.env } = {}) {
  const cfgFile = file || env.WAP_CONFIG || findConfig(cwd);
  const raw = cfgFile ? JSON.parse(fs.readFileSync(cfgFile, "utf8")) : {};
  const base = cfgFile ? path.dirname(path.resolve(cfgFile)) : cwd;
  const abs = p => (p ? path.resolve(base, p) : null);
  const cfg = {
    file: cfgFile,
    // Interface/AddOns of the game client the patches are deployed to.
    addons: abs(env.WAP_ADDONS || raw.addons),
    // Where projects (addon.json, migrations/, vendor.git) live.
    store: abs(env.WAP_STORE || raw.store || "addon-patches"),
    // Base folder for the source side of "# Copy:" lines.
    root: abs(raw.root || "."),
    // Which addon manager knows the installed projects and files: { type: "curseforge", manifest? } or { type: "none" }.
    vendorSource: { type: "curseforge", ...(raw.vendorSource || {}), ...(env.WAP_MANIFEST ? { manifest: env.WAP_MANIFEST } : {}) },
    // toc file suffixes of the target client, most specific first (e.g. ["_Mainline"]); the plain .toc comes after them.
    tocSuffixes: raw.tocSuffixes || [],
    // Environment variables that identify the session or tool making a change (first one set wins).
    sessionEnv: raw.sessionEnv || ["WAP_SESSION"],
    // Optional per-project notes file to remind about, "{key}" replaced: e.g. "docs/addons/{key}.md".
    docTemplate: raw.docTemplate || null,
    // Addon folders to link into the game: { "<AddOns folder>": "<folder elsewhere>" } (see links.js).
    links: Object.fromEntries(Object.entries(raw.links || {}).map(([f, t]) => [f, abs(t)])),
    defaultSource: env.WAP_SOURCE || null,
  };
  if (raw.links !== undefined && (typeof raw.links !== "object" || raw.links === null || Array.isArray(raw.links) ||
      Object.values(raw.links).some(t => typeof t !== "string" || !t)))
    throw new Error(`"links" in ${FILE} must be an object: { "<AddOns folder>": "<folder elsewhere>" }`);
  if (cfg.vendorSource.manifest) cfg.vendorSource.manifest = abs(cfg.vendorSource.manifest);
  cfg.session = cfg.sessionEnv.map(v => env[v]).find(Boolean) || null;
  return cfg;
}

function requireAddons(cfg) {
  if (!cfg.addons) throw new Error(`no AddOns folder configured: set "addons" in ${FILE} or WAP_ADDONS`);
  if (!fs.existsSync(cfg.addons)) throw new Error(`AddOns folder not found: ${cfg.addons}`);
  return cfg.addons;
}

module.exports = { loadConfig, requireAddons, CONFIG_FILE: FILE };
