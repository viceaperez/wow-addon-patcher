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

// allowMissing: a config file named by --config / WAP_CONFIG may not exist yet (init creates it): use defaults.
function loadConfig({ file, cwd = process.cwd(), env = process.env, allowMissing = false } = {}) {
  const requested = file || env.WAP_CONFIG || null;
  let cfgFile = requested || findConfig(cwd);
  if (cfgFile && allowMissing && !fs.existsSync(cfgFile)) cfgFile = null;
  const raw = cfgFile ? JSON.parse(fs.readFileSync(cfgFile, "utf8")) : {};
  const base = cfgFile ? path.dirname(path.resolve(cfgFile)) : cwd;
  const abs = p => (p ? path.resolve(base, p) : null);
  const cfg = {
    file: cfgFile,
    // The folder the tool was started from (init writes the config there).
    cwd: path.resolve(cwd),
    // The config file asked for by --config / WAP_CONFIG, existing or not.
    requested: requested ? path.resolve(cwd, requested) : null,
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
    // Elune's Lua interpreter, for the syntax check before a deploy: a path, a name on the PATH, or [path, ...arguments].
    elune: [env.WAP_ELUNE || raw.elune || []].flat(),
    // Your own addons' repos, for test builds: { "<main folder>": "<repo folder>" }, and the packager that builds them:
    // the release.sh of BigWigsMods/packager.
    testBuilds: Object.fromEntries(Object.entries(raw.testBuilds || {}).map(([n, r]) => [n, abs(r)])),
    packager: abs(raw.packager),
    // A command `watch` runs to tell the person what it did; a title and a text are added: [path, ...arguments].
    notify: raw.notify ? [raw.notify].flat() : null,
    // Files in AddOns that something else keeps rewriting (e.g. an addon's desktop app): ["<folder>/<file>"]. What the game
    // holds there is never read as a change, and never written over.
    ignore: [],
    // Environment variables that identify the session or tool making a change (first one set wins).
    sessionEnv: raw.sessionEnv || ["WAP_SESSION"],
    // Optional per-project notes file to remind about, "{key}" replaced: e.g. "docs/addons/{key}.md".
    docTemplate: raw.docTemplate || null,
    // Addon folders to link into the game: { "<AddOns folder>": "<folder elsewhere>" } (see links.js).
    links: Object.fromEntries(Object.entries(raw.links || {}).map(([f, t]) => [f, abs(t)])),
    // Git repos to take files from at a chosen ref: { "<name>": { "path": "<repo folder>", "ref": "<commit/branch/tag>" } }.
    repos: Object.fromEntries(Object.entries(raw.repos || {}).map(([n, r]) => [n, { ...r, path: abs(r && r.path) }])),
    // Copies of a repo's files in AddOns: { "<AddOns path>": "<repo>:<path in repo>" | { repo, path, ref } } (see embeds.js).
    embeds: {},
    defaultSource: env.WAP_SOURCE || null,
  };
  const isMap = v => typeof v === "object" && v !== null && !Array.isArray(v);
  if (raw.repos !== undefined && (!isMap(raw.repos) || Object.values(raw.repos).some(r => !isMap(r) || typeof r.path !== "string" || !r.path || typeof r.ref !== "string" || !r.ref)))
    throw new Error(`"repos" in ${FILE} must be an object: { "<name>": { "path": "<repo folder>", "ref": "<commit, branch or tag>" } }`);
  if (raw.embeds !== undefined && !isMap(raw.embeds))
    throw new Error(`"embeds" in ${FILE} must be an object: { "<AddOns path>": "<repo>:<path in repo>" }`);
  for (const [dest, e] of Object.entries(raw.embeds || {})) {
    const spec = typeof e === "string" ? { repo: e.split(":")[0], path: e.slice(e.indexOf(":") + 1) } : isMap(e) ? { ...e } : null;
    if (!spec || (typeof e === "string" && !e.includes(":")) || !spec.repo || !spec.path)
      throw new Error(`embed "${dest}" in ${FILE}: expected "<repo>:<path in repo>" or { "repo", "path", "ref" }`);
    if (!cfg.repos[spec.repo]) throw new Error(`embed "${dest}" in ${FILE}: no repo "${spec.repo}" in "repos"`);
    spec.path = spec.path.replace(/^\/+|\/+$/g, "");
    spec.ref = spec.ref || cfg.repos[spec.repo].ref;
    cfg.embeds[dest] = spec;
  }
  if (raw.links !== undefined && (typeof raw.links !== "object" || raw.links === null || Array.isArray(raw.links) ||
      Object.values(raw.links).some(t => typeof t !== "string" || !t)))
    throw new Error(`"links" in ${FILE} must be an object: { "<AddOns folder>": "<folder elsewhere>" }`);
  const rel = v => (typeof v === "string" ? v.replace(/\\/g, "/").replace(/^\/+/, "") : "");
  if (raw.ignore !== undefined && (!Array.isArray(raw.ignore) || raw.ignore.some(v => !/^[^/]+\/.*[^/]$/.test(rel(v)))))
    throw new Error(`"ignore" in ${FILE} must be a list of files in AddOns: ["<addon folder>/<file>"]`);
  cfg.ignore = (raw.ignore || []).map(rel);
  if (cfg.notify && cfg.notify.some(v => typeof v !== "string" || !v)) throw new Error(`"notify" in ${FILE} must be a command: "<path>" or ["<path>", "<argument>", ...]`);
  if (cfg.elune.some(v => typeof v !== "string" || !v)) throw new Error(`"elune" in ${FILE} must be the path of Elune's Lua interpreter`);
  cfg.elune = cfg.elune.length ? [/[\\/]/.test(cfg.elune[0]) ? abs(cfg.elune[0]) : cfg.elune[0], ...cfg.elune.slice(1)] : null;
  if (raw.testBuilds !== undefined && (!isMap(raw.testBuilds) || Object.values(raw.testBuilds).some(r => typeof r !== "string" || !r)))
    throw new Error(`"testBuilds" in ${FILE} must be an object: { "<addon folder>": "<its repo's folder>" }`);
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
