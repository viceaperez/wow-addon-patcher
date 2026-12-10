"use strict";
// Finding WoW clients on this machine and guessing their toc suffixes, for `init`. Read-only.
const fs = require("fs"), path = require("path");

const WOW_GAME_TYPE = 1; // CurseForge's gameTypeID for World of Warcraft
const norm = p => path.resolve(p).replace(/[\\/]+$/, "");
const same = (a, b) => (process.platform === "win32" ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b));
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// Folders that usually hold a WoW install (each with one folder per client: _retail_, _classic_era_, ...).
function defaultRoots() {
  if (process.platform === "darwin") return ["/Applications/World of Warcraft"];
  if (process.platform !== "win32") return [];
  const out = [];
  for (let c = 67; c <= 90; c++) { // C: .. Z:
    const d = `${String.fromCharCode(c)}:/`;
    if (!isDir(d)) continue;
    for (const p of ["Program Files (x86)/World of Warcraft", "Program Files/World of Warcraft", "World of Warcraft", "Games/World of Warcraft"])
      out.push(d + p);
  }
  return out;
}

// The client folders under a WoW install: [{ name: "_retail_", addons }]. A client may not have an AddOns folder yet.
function clientsUnder(root) {
  if (!isDir(root)) return [];
  return fs.readdirSync(root).filter(n => /^_[a-z0-9_]+_$/i.test(n) && isDir(path.join(root, n, "Interface")))
    .map(n => ({ name: n, addons: path.join(root, n, "Interface", "AddOns") }));
}

// WoW installs the CurseForge app manages: [{ name, addons, curseforge: n addons }].
function clientsFromManifest(manifest) {
  if (!manifest || !fs.existsSync(manifest)) return [];
  let list;
  try { list = JSON.parse(fs.readFileSync(manifest, "utf8")); } catch { return []; }
  return (Array.isArray(list) ? list : []).filter(i => i && i.gameTypeID === WOW_GAME_TYPE && i.installPath).map(i => ({
    name: path.basename(norm(i.installPath)), addons: path.join(i.installPath, "Interface", "AddOns"),
    curseforge: (i.installedAddons || []).length,
  }));
}

// Every client found, CurseForge-managed ones first, without duplicates.
function findClients({ manifest, roots = defaultRoots() }) {
  const out = [];
  const add = c => {
    const known = out.find(x => same(x.addons, c.addons));
    if (known) { if (c.curseforge !== undefined) known.curseforge = c.curseforge; return; }
    out.push({ curseforge: undefined, ...c });
  };
  clientsFromManifest(manifest).forEach(add);
  for (const r of roots) clientsUnder(r).forEach(add);
  return out.map(c => ({ ...c, addonCount: isDir(c.addons) ? fs.readdirSync(c.addons).filter(n => isDir(path.join(c.addons, n))).length : 0 }));
}

// How many installed addons ship a toc for each suffix: Foo/Foo_Vanilla.toc counts "_Vanilla". Per-class tocs are skipped.
function tocSuffixStats(addonsDir) {
  const counts = {};
  if (!isDir(addonsDir)) return counts;
  for (const folder of fs.readdirSync(addonsDir)) {
    const dir = path.join(addonsDir, folder);
    if (!isDir(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      const name = f.replace(/\.toc$/i, "");
      if (name === f || !name.toLowerCase().startsWith(folder.toLowerCase())) continue;
      const suffix = name.slice(folder.length);
      if (!/^[_-][A-Za-z]+$/.test(suffix) || suffix.slice(1) === suffix.slice(1).toUpperCase()) continue;
      counts[suffix] = (counts[suffix] || 0) + 1;
    }
  }
  return counts;
}

// Suffixes Blizzard documents for clients whose folder name says which game they are.
const KNOWN = { _retail_: ["_Mainline"], _ptr_: ["_Mainline"], _xptr_: ["_Mainline"], _beta_: ["_Mainline"], _classic_era_: ["_Vanilla"], _classic_era_ptr_: ["_Vanilla"] };

// { suffixes, reason }: the suffix named like the client folder (_myclient_ -> _Myclient) when addons use it, else a
// documented one for well-known folders, else nothing (the caller says which suffixes exist, to pick by hand).
function guessTocSuffixes(clientName, stats) {
  const word = clientName.replace(/^_+|_+$/g, "").toLowerCase();
  const named = Object.keys(stats).find(s => s.slice(1).toLowerCase() === word);
  const known = KNOWN[clientName.toLowerCase()] || [];
  if (named) return { suffixes: [named, ...known.filter(s => s !== named)], reason: `addons ship ${named} tocs, named like the client folder` };
  if (known.length) return { suffixes: known, reason: `the documented suffix for ${clientName}` };
  return { suffixes: [], reason: "can't tell from the folder name" };
}

module.exports = { defaultRoots, clientsUnder, clientsFromManifest, findClients, tocSuffixStats, guessTocSuffixes, WOW_GAME_TYPE };
