"use strict";
// Commands for linked folders (the config's "links"): link, unlink.
const path = require("path");
const { removeLink, checkFolder } = require("../links");

// Runs fn for each named folder (all configured links if none); an error in one doesn't stop the others.
function eachLink(ctx, folders, fn) {
  const names = folders.length ? folders : ctx.links.folders();
  if (!names.length) throw new Error('no links configured: add "links": { "<AddOns folder>": "<folder elsewhere>" } to the config');
  for (const f of names) {
    try { fn(f); } catch (e) { ctx.report(f, `ERROR: ${e.message.split("\n")[0]}`); }
  }
}

const link = {
  name: "link", usage: "link [<folder>...] [--force]",
  summary: "make the config's linked folders (junctions on Windows) in AddOns; --force re-points one that links elsewhere",
  run(ctx, args, opts) {
    eachLink(ctx, args, f => ctx.report(f, `${ctx.links.link(f, { force: !!opts.force })} -> ${ctx.links.target(f)}`));
  },
};

// Any link in AddOns can be removed, configured or not (the config entry may already be gone). Never a real folder,
// and never what the link points to.
const unlink = {
  name: "unlink", usage: "unlink <folder>...", summary: "remove links from AddOns (the folders they point to are kept)",
  run(ctx, args) {
    if (!args.length) throw new Error("which folders? (unlink only removes the folders you name)");
    const dir = ctx.links.dir;
    for (const f of args) {
      try { checkFolder(f); removeLink(path.join(dir, f)); ctx.report(f, "unlinked"); }
      catch (e) { ctx.report(f, `ERROR: ${e.message.split("\n")[0]}`); }
    }
  },
};

module.exports = [link, unlink];
