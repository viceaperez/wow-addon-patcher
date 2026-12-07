"use strict";
// Reads "## Version:" from an addon folder's toc files.
const fs = require("fs"), path = require("path");

// { "<file>.toc": "<version>" }, the target client's toc first: configured suffixes in order, then the plain toc.
function tocVersions(dir, suffixes = []) {
  if (!fs.existsSync(dir)) return {};
  const base = path.basename(dir).toLowerCase();
  const rank = f => {
    const name = f.toLowerCase().replace(/\.toc$/, "");
    const i = suffixes.findIndex(s => name === base + s.toLowerCase());
    return i >= 0 ? i : name === base ? suffixes.length : suffixes.length + 1;
  };
  const out = {};
  const tocs = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith(".toc"))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  for (const t of tocs) {
    const m = fs.readFileSync(path.join(dir, t), "utf8").match(/^## Version:\s*(.+?)\s*$/m);
    if (m) out[t] = m[1];
  }
  return out;
}

const tocVersion = (dir, suffixes) => Object.values(tocVersions(dir, suffixes))[0] || null;

module.exports = { tocVersions, tocVersion };
