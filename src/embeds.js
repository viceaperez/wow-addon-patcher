"use strict";
// Embedded copies (the config's "embeds"): AddOns/<dest> = the files of <path> in a configured repo at a chosen ref.
// For a library your addon loads from its Libs/ folder: the game runs a known commit, never the library's working
// tree. What was written is recorded in <store>/embeds.json, so a hand edit is noticed and never overwritten silently.
// A link in the way is replaced (the link only, never what it points to); a folder not made here is moved aside, and
// only with --force.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { checkFolder } = require("./links");

const EMBED_STATES = {
  EMBEDDED: "embedded", MOVED: "ref moved (embed)", OTHER_REF: "other ref (embed)", MISSING: "not embedded (embed)",
  LINK: "a link is in its place (embed replaces it)", FOREIGN: "a folder not made by embed is in its place (embed --force)",
  CHANGED: "changed since embedded (embed --force)", NO_PARENT: "its addon folder is missing",
};

function checkDest(dest) {
  if (typeof dest !== "string" || path.isAbsolute(dest) || dest.includes("\\")) throw new Error(`not an AddOns path: "${dest}" (use / between folders)`);
  dest.split("/").forEach(checkFolder);
}
const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const sha1 = b => crypto.createHash("sha1").update(b).digest("hex");

// One digest for a set of files, independent of order: what was written vs what is on disk now.
function digest(files) {
  return sha1([...files].sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0)).map(f => `${f.rel}\0${sha1(f.data)}\n`).join(""));
}
function readDisk(dir) {
  const out = [];
  (function walk(d, prefix) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name), rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isSymbolicLink()) out.push({ rel, data: Buffer.from(`link -> ${fs.readlinkSync(p)}`) });
      else if (e.isDirectory()) walk(p, rel);
      else out.push({ rel, data: fs.readFileSync(p) });
    }
  })(dir, "");
  return out;
}

class EmbedSet {
  // embeds: { dest: { repo, path, ref } }; repos: SourceRepos; recordFile: where what was written is remembered.
  constructor({ addonsDir, embeds, repos, recordFile }) {
    this.dir = addonsDir;
    this.embeds = embeds || {};
    this.repos = repos;
    this.recordFile = recordFile;
    for (const d of Object.keys(this.embeds)) checkDest(d);
  }
  dests() { return Object.keys(this.embeds).sort((a, b) => a.localeCompare(b)); }
  spec(dest) {
    const s = this.embeds[dest];
    if (!s) throw new Error(`no embed "${dest}" in the config's "embeds"`);
    return s;
  }
  // Configured dests named exactly, or lying under a named folder ("MyAddon" = every embed inside MyAddon/).
  pick(names) {
    if (!names.length) return this.dests();
    return names.flatMap(n => {
      const hit = this.dests().filter(d => d === n || d.startsWith(`${n.replace(/\/$/, "")}/`));
      if (!hit.length) throw new Error(`no embed "${n}" in the config's "embeds"`);
      return hit;
    });
  }
  // An embed inside an addon folder needs that folder (installed or linked); one that is a whole AddOns folder doesn't.
  addonFolderExists(dest) { return !dest.includes("/") || fs.existsSync(path.join(this.dir, dest.split("/")[0])); }
  records() { try { return JSON.parse(fs.readFileSync(this.recordFile, "utf8")); } catch { return {}; } }
  saveRecord(dest, rec) {
    const all = this.records();
    all[dest] = rec;
    fs.mkdirSync(path.dirname(this.recordFile), { recursive: true });
    fs.writeFileSync(this.recordFile, JSON.stringify(all, null, 2) + "\n");
  }

  // { state, detail }: detail is the line status prints.
  state(dest) {
    const s = this.spec(dest), target = path.join(this.dir, dest), rec = this.records()[dest];
    const src = `${s.repo}:${s.path}`;
    if (!this.addonFolderExists(dest)) return { state: EMBED_STATES.NO_PARENT, detail: `${EMBED_STATES.NO_PARENT} (${src} @ ${s.ref})` };
    if (isLink(target)) return { state: EMBED_STATES.LINK, detail: `${EMBED_STATES.LINK}: -> ${fs.readlinkSync(target)}` };
    if (!fs.existsSync(target)) return { state: EMBED_STATES.MISSING, detail: `${EMBED_STATES.MISSING}: ${src} @ ${s.ref}` };
    if (!rec) return { state: EMBED_STATES.FOREIGN, detail: EMBED_STATES.FOREIGN };
    const at = `${rec.ref} @ ${rec.commit.slice(0, 7)}`;
    if (digest(readDisk(target)) !== rec.digest) return { state: EMBED_STATES.CHANGED, detail: `${EMBED_STATES.CHANGED}; was ${at}` };
    if (rec.repo !== s.repo || rec.path !== s.path || rec.ref !== s.ref)
      return { state: EMBED_STATES.OTHER_REF, detail: `${EMBED_STATES.OTHER_REF}: holds ${rec.repo}:${rec.path} ${at}, config says ${src} @ ${s.ref}` };
    const now = this.repos.resolve(s.repo, s.ref);
    if (now !== rec.commit && this.repos.treeId(s.repo, now, s.path) !== rec.tree)
      return { state: EMBED_STATES.MOVED, detail: `${EMBED_STATES.MOVED}: holds ${at}, ${s.ref} is now ${now.slice(0, 7)}` };
    return { state: EMBED_STATES.EMBEDDED, detail: `${EMBED_STATES.EMBEDDED} ${src} ${at}` };
  }

  // Writes AddOns/<dest> from the configured ref (or <ref>, for this run). Returns what was done.
  embed(dest, { ref, force = false } = {}) {
    const s = this.spec(dest), target = path.join(this.dir, dest), useRef = ref || s.ref;
    const st = this.state(dest).state;
    if (st === EMBED_STATES.NO_PARENT) throw new Error(`${path.join(this.dir, dest.split("/")[0])} doesn't exist (link or install the addon first)`);
    if (!force && (st === EMBED_STATES.FOREIGN || st === EMBED_STATES.CHANGED)) throw new Error(`${st.replace(/ \(.*\)$/, "")}: embed --force to replace it (the old folder is moved aside)`);
    const commit = this.repos.resolve(s.repo, useRef), tree = this.repos.treeId(s.repo, commit, s.path);
    const rec = this.records()[dest];
    if (!force && st !== EMBED_STATES.LINK && st !== EMBED_STATES.MISSING && rec && rec.tree === tree && rec.ref === useRef && rec.repo === s.repo && rec.path === s.path)
      return `already ${useRef} @ ${rec.commit.slice(0, 7)}`;
    const files = this.repos.files(s.repo, commit, s.path);

    // Write next to the target, then swap, so the game never sees half a library.
    const tmp = `${target}.wap-new-${process.pid}`;
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const f of files) {
      const p = path.join(tmp, ...f.rel.split("/"));
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, f.data);
    }
    let note = "";
    if (isLink(target)) { fs.unlinkSync(target); note = "; replaced a link"; }
    else if (fs.existsSync(target)) {
      if (st === EMBED_STATES.FOREIGN || st === EMBED_STATES.CHANGED) {
        const aside = `${target}.wap-old-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
        fs.renameSync(target, aside);
        note = `; old folder moved to ${aside}`;
      } else fs.rmSync(target, { recursive: true, force: true });
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(tmp, target);
    this.saveRecord(dest, { repo: s.repo, path: s.path, ref: useRef, commit, tree, digest: digest(files), files: files.length, at: new Date().toISOString() });
    return `embedded ${s.repo}:${s.path} ${useRef} @ ${commit.slice(0, 7)} (${files.length} files)${note}`;
  }
}

module.exports = { EmbedSet, EMBED_STATES, checkDest, digest };
