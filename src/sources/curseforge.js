"use strict";
// Vendor source backed by the CurseForge app's record of what it installed (AddonGameInstance.json).
const fs = require("fs"), os = require("os"), path = require("path");

const DEFAULT_MANIFEST = process.platform === "win32"
  ? path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "CurseForge", "agent", "GameInstances", "AddonGameInstance.json")
  : null;

const norm = p => path.resolve(p).replace(/[\\/]+$/, "").toLowerCase();

class CurseForgeSource {
  // addonsDir picks the game instance: the one whose install path contains that AddOns folder.
  constructor({ manifest = DEFAULT_MANIFEST } = {}, addonsDir) {
    this.manifest = manifest;
    this.addonsDir = addonsDir;
    this.entries = null;
  }
  get name() { return "CurseForge"; }

  list() {
    if (this.entries) return this.entries;
    this.entries = [];
    if (!this.manifest || !fs.existsSync(this.manifest) || !this.addonsDir) return this.entries;
    const target = norm(this.addonsDir);
    const instance = JSON.parse(fs.readFileSync(this.manifest, "utf8"))
      .filter(i => i.installPath && target.startsWith(norm(i.installPath)))
      .sort((a, b) => b.installPath.length - a.installPath.length)[0];
    for (const a of (instance && instance.installedAddons) || []) {
      const f = a.installedFile || {};
      this.entries.push({
        projectId: a.addonID, name: a.name, url: a.webSiteURL,
        fileId: f.id ?? null, fileName: f.fileName ?? null, fileDate: f.fileDate ?? null,
        folders: (f.modules || []).map(m => m.foldername),
      });
    }
    return this.entries;
  }
  byFolder(folder) { return this.list().find(a => a.folders.includes(folder)) || null; }
  byProject(id) { return this.list().find(a => a.projectId === id) || null; }
}

module.exports = { CurseForgeSource, DEFAULT_MANIFEST };
