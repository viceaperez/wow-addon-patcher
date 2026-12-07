"use strict";
// Stock (vendor) snapshots: what the addon manager installed, and whether a newer file has been installed since.
const path = require("path");
const { tocVersions } = require("./toc");

class Vendor {
  constructor({ source, addonsDir, tocSuffixes }) {
    this.source = source;
    this.addonsDir = addonsDir;
    this.tocSuffixes = tocSuffixes;
  }
  entryFor(project) { return project.meta.project ? this.source.byProject(project.meta.project.id) : null; }

  // What is installed now: version (from the target client's toc), every toc's version, and the manager's file.
  installed(project) {
    const tocs = tocVersions(path.join(this.addonsDir, project.mainFolder), this.tocSuffixes);
    const e = this.entryFor(project);
    return { version: Object.values(tocs)[0] || "unknown", tocs,
      fileId: e ? e.fileId : null, fileName: e ? e.fileName : null, fileDate: e ? e.fileDate : null };
  }

  // A different file than the recorded vendor snapshot is installed.
  isNewInstalled(project) {
    const v = project.meta.vendor || {}, now = this.installed(project);
    if (v.fileId && now.fileId && v.fileId !== now.fileId) return true;
    if (v.tocs) return Object.keys({ ...now.tocs, ...v.tocs }).some(t => now.tocs[t] !== v.tocs[t]);
    return !!(v.version && now.version !== "unknown" && now.version !== v.version);
  }

  // Records <tree> as the new vendor snapshot.
  record(project, tree, info = this.installed(project)) {
    const git = project.git;
    const msg = `${project.key} ${info.version}` + (info.fileId ? ` (file ${info.fileId} ${info.fileName})` : "");
    const commit = git.commitTree(tree, [git.rev("refs/heads/vendor")], msg);
    git.updateRef("refs/heads/vendor", commit);
    const recorded = new Date().toISOString().slice(0, 10);
    project.meta.vendor = { ...info, commit, recorded };
    project.meta.vendorHistory = [...(project.meta.vendorHistory || []), { version: info.version, fileId: info.fileId, commit, recorded }];
    project.save();
    return commit;
  }
}

module.exports = { Vendor };
