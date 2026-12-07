"use strict";
// A project's migrations/ folder: ordered by file name, which starts with a UTC timestamp.
const fs = require("fs"), path = require("path");
const { Migration } = require("./migration");

const stamp = d => d.toISOString().replace(/[-:]/g, "").slice(0, 15); // 20260131T153042
const unstamp = id => {
  const m = id.match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)?/);
  if (!m) throw new Error(`migration id without a timestamp: ${id}`);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
};
const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "patch";

class MigrationSet {
  constructor(dir) { this.dir = dir; }

  names() { return fs.existsSync(this.dir) ? fs.readdirSync(this.dir).filter(f => f.endsWith(".patch")).sort() : []; }
  all() { return this.names().map(f => Migration.read(path.join(this.dir, f))); }
  active() { return this.all().filter(m => m.active); }
  activeCopies() { return this.active().flatMap(m => m.copies); }
  copyTargets() { return [...new Set(this.all().flatMap(m => m.copies.map(c => c[1])))]; }

  find(query) {
    const hits = this.all().filter(m => m.id === query || m.id.includes(query));
    if (hits.length === 1) return hits[0];
    throw new Error(hits.length ? `"${query}" matches ${hits.map(m => m.id).join(", ")}` : `no migration "${query}"`);
  }

  // A new migration always sorts after every existing one, so it is applied last.
  create(slug, header, body, when = new Date()) {
    fs.mkdirSync(this.dir, { recursive: true });
    const last = this.names().pop();
    if (last && `${stamp(when)}-` <= last) when = new Date(Math.max(when.getTime(), unstamp(last).getTime()) + 1000);
    let id = `${stamp(when)}-${slugify(slug)}`;
    for (let n = 2; fs.existsSync(path.join(this.dir, `${id}.patch`)); n++) id = `${stamp(when)}-${slugify(slug)}-${n}`;
    return new Migration(path.join(this.dir, `${id}.patch`), header, body).save();
  }
}

module.exports = { MigrationSet, stamp, unstamp, slugify };
