"use strict";
// Addon folders that are links into the game: AddOns/<folder> -> a folder elsewhere (your own addon's repo, a data
// folder). Made as a junction on Windows (no admin rights needed) and a directory symlink elsewhere. Only links are ever
// removed or replaced here; a real folder in the way is reported, never touched.
const fs = require("fs"), path = require("path");

const LINK_STATES = {
  LINKED: "linked", MISSING: "not linked (link)", ELSEWHERE: "linked elsewhere (link --force)",
  FOLDER: "a real folder is in the way (move it)", NO_TARGET: "target missing",
};

function checkFolder(folder) {
  if (!folder || folder === "." || folder === ".." || /[\\/:*?"<>|]/.test(folder))
    throw new Error(`not an addon folder name: "${folder}"`);
}

function isLink(p) {
  try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
}

// Same folder? (case-insensitive on Windows, where a junction's target may come back in another case)
function samePath(a, b) {
  const norm = p => path.resolve(p.replace(/^\\\\\?\\/, "")).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
}

class LinkSet {
  // links: { folder: absolute target }
  constructor({ addonsDir, links }) {
    this.dir = addonsDir;
    this.links = links || {};
    for (const f of Object.keys(this.links)) checkFolder(f);
  }
  folders() { return Object.keys(this.links).sort((a, b) => a.localeCompare(b)); }
  target(folder) {
    const t = this.links[folder];
    if (!t) throw new Error(`no link "${folder}" in the config's "links"`);
    return t;
  }

  state(folder) {
    const target = this.target(folder), p = path.join(this.dir, folder);
    if (isLink(p)) return samePath(fs.readlinkSync(p), target) ? LINK_STATES.LINKED : LINK_STATES.ELSEWHERE;
    if (fs.existsSync(p)) return LINK_STATES.FOLDER;
    return fs.existsSync(target) ? LINK_STATES.MISSING : LINK_STATES.NO_TARGET;
  }

  // Makes AddOns/<folder> point at its target. Returns what was done: "linked", "relinked" or "already linked".
  link(folder, { force = false } = {}) {
    const target = this.target(folder), p = path.join(this.dir, folder);
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) throw new Error(`target is not a folder: ${target}`);
    const st = this.state(folder);
    if (st === LINK_STATES.LINKED) return "already linked";
    if (st === LINK_STATES.FOLDER) throw new Error(`${p} is a real folder, not a link: move it away first`);
    if (st === LINK_STATES.ELSEWHERE) {
      if (!force) throw new Error(`${folder} links to ${fs.readlinkSync(p)}: link --force to point it at ${target}`);
      removeLink(p);
    }
    fs.symlinkSync(target, p, "junction"); // the type is ignored off Windows
    return st === LINK_STATES.ELSEWHERE ? "relinked" : "linked";
  }
}

// Removes the link at p, never what it points to. A real folder is refused.
function removeLink(p) {
  if (!isLink(p)) throw new Error(fs.existsSync(p) ? `${p} is a real folder, not a link: not removing it` : `${p} doesn't exist`);
  fs.unlinkSync(p);
}

module.exports = { LinkSet, LINK_STATES, removeLink, checkFolder };
