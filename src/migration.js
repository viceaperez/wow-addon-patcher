"use strict";
// The migration file format: a "# Key: value" header, then a git patch whose paths are relative to Interface/AddOns.
//
//   # Title: one line: what and why
//   # Source: who made it        # Session: id of the session/tool run
//   # Created: 2026-01-31        # Status: active | disabled | upstreamed | dropped
//   # Origin: where it was developed       # Upstream: PR or issue
//   # Copy: <source> -> <AddOns path>       (repeatable; copied in at deploy, never part of the patch)
//                                           <source>: a path (from the config's "root"), or "<repo>:<path>" /
//                                           "<repo>@<ref>:<path>" for a repo in the config's "repos" at a ref
//   # Notes: free text                      (repeatable)
//   #
//   diff --git a/<Folder>/file.lua b/<Folder>/file.lua
//   ...
const fs = require("fs"), path = require("path");

const STATUSES = ["active", "disabled", "upstreamed", "dropped"];
const FIELDS = ["Title", "Source", "Session", "Created", "Status", "Origin", "Upstream", "Copy", "Notes"];
const MULTI = new Set(["Copy", "Notes"]);

class Migration {
  constructor(file, header, body) {
    this.file = file;
    this.header = header;
    this.body = body;
  }
  get id() { return path.basename(this.file, ".patch"); }
  get title() { return this.header.Title || ""; }
  get status() { return (this.header.Status || "active").split(/\s/)[0]; }
  get active() { return this.status === "active"; }
  get copies() { return (this.header.Copy || []).map(c => c.split(/\s*->\s*/)).filter(c => c.length === 2); }
  get files() { return [...this.body.toString("latin1").matchAll(/^diff --git a\/(.+?) b\//gm)].map(m => m[1]); }

  static parse(file, buf) {
    const at = buf.indexOf("diff --git ");
    const head = (at < 0 ? buf : buf.subarray(0, at)).toString("utf8");
    const header = {};
    for (const line of head.split(/\r?\n/)) {
      const m = line.match(/^# ([A-Za-z-]+):\s?(.*)$/);
      if (!m) continue;
      if (MULTI.has(m[1])) (header[m[1]] = header[m[1]] || []).push(m[2]); else header[m[1]] = m[2];
    }
    return new Migration(file, header, at < 0 ? Buffer.alloc(0) : buf.subarray(at));
  }
  static read(file) { return Migration.parse(file, fs.readFileSync(file)); }

  serialize() {
    const lines = [];
    const keys = [...FIELDS, ...Object.keys(this.header).filter(k => !FIELDS.includes(k))];
    for (const k of keys) {
      const v = this.header[k];
      if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue;
      for (const x of [].concat(v)) lines.push(`# ${k}: ${x}`);
    }
    return Buffer.concat([Buffer.from(lines.join("\n") + "\n#\n"), this.body]);
  }
  save() { fs.writeFileSync(this.file, this.serialize()); return this; }

  // A copy with header changes applied: { status: "disabled", note: "...", upstream: "..." }.
  withChanges(changes) {
    const h = { ...this.header };
    for (const [k, v] of Object.entries(changes)) {
      const key = k[0].toUpperCase() + k.slice(1).toLowerCase();
      if (key === "Status" && !STATUSES.includes(v)) throw new Error(`status must be one of ${STATUSES.join(", ")}`);
      if (key === "Note" || key === "Notes") h.Notes = [...(h.Notes || []), v];
      else if (key === "Copy") h.Copy = [...(h.Copy || []), v];
      else h[key] = v;
    }
    return new Migration(this.file, h, this.body);
  }
  // A copy without the Copy or Notes lines matching <value>: a Copy line matches by the whole line, its source or its
  // AddOns path; a note by its text. Throws when nothing matches, so a typo doesn't pass silently.
  without(field, value) {
    const key = /^notes?$/i.test(field) ? "Notes" : /^copy$/i.test(field) ? "Copy" : null;
    if (!key) throw new Error(`only copy and note lines can be removed (copy-=, note-=), not "${field}"`);
    const want = value.trim();
    const matches = line => key === "Notes" ? line.trim() === want
      : line.trim() === want || line.split(/\s*->\s*/).map(x => x.trim()).includes(want);
    const kept = (this.header[key] || []).filter(l => !matches(l));
    if (kept.length === (this.header[key] || []).length) throw new Error(`no ${key === "Copy" ? "Copy" : "Notes"} line matches "${want}"`);
    return new Migration(this.file, { ...this.header, [key]: kept }, this.body);
  }
  withBody(body) { return new Migration(this.file, this.header, body); }
}

module.exports = { Migration, STATUSES };
