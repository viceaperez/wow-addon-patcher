"use strict";
// Vendor sources say which project an installed addon folder belongs to and which file of it is installed.
// Interface: { name, list(), byFolder(folder), byProject(id) }; entries are
// { projectId, name, url, fileId, fileName, fileDate, folders: [] }.
// To support another addon manager, add a class here and a "type" for it; nothing else changes.
const { CurseForgeSource } = require("./curseforge");

class NoSource {
  get name() { return "none"; }
  list() { return []; }
  byFolder() { return null; }
  byProject() { return null; }
}

const TYPES = { curseforge: CurseForgeSource, none: NoSource };

function createVendorSource(options = {}, addonsDir) {
  const Type = TYPES[options.type || "curseforge"];
  if (!Type) throw new Error(`unknown vendorSource type "${options.type}" (known: ${Object.keys(TYPES).join(", ")})`);
  return new Type(options, addonsDir);
}

module.exports = { createVendorSource, NoSource };
