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
  // An addon that only had test builds has no project id yet: its folder finds its first release.
  entryFor(project) {
    if (project.meta.project) return this.source.byProject(project.meta.project.id);
    return project.unreleased ? this.source.byFolder(project.mainFolder) : null;
  }

  // What is installed now: version (from the target client's toc), every toc's version, and the manager's file.
  installed(project) {
    const tocs = tocVersions(path.join(this.addonsDir, project.mainFolder), this.tocSuffixes);
    const e = this.entryFor(project);
    return { version: Object.values(tocs)[0] || "unknown", tocs,
      fileId: e ? e.fileId : null, fileName: e ? e.fileName : null, fileDate: e ? e.fileDate : null };
  }

  // A different file than the recorded vendor snapshot is installed.
  isNewInstalled(project) {
    if (project.unreleased) return !!this.entryFor(project);
    const v = project.meta.vendor, now = this.installed(project), test = project.testBuild;
    // A test build changes the tocs' versions itself: only the addon manager's file, or a third version, counts.
    if (test && v.fileId && now.fileId) return v.fileId !== now.fileId;
    if (test && Object.keys({ ...now.tocs, ...test.tocs }).every(t => now.tocs[t] === test.tocs[t])) return false;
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
