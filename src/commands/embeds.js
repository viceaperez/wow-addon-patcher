"use strict";
// embed: (re)write the config's embedded copies from their repo at the configured ref.

const embed = {
  name: "embed", usage: "embed [<AddOns path>...] [--ref <commit/branch/tag>] [--force]",
  summary: "write the config's embeds (a repo's files at a chosen ref) into AddOns; a folder name picks every embed inside it",
  run(ctx, args, opts) {
    if (!ctx.embeds.dests().length) throw new Error('no embeds configured: add "repos" and "embeds" to the config');
    if (opts.ref === true) throw new Error("--ref needs a commit, branch or tag");
    for (const d of ctx.embeds.pick(args)) {
      try { ctx.report(d, ctx.embeds.embed(d, { ref: opts.ref, force: !!opts.force })); }
      catch (e) { ctx.report(d, `ERROR: ${e.message.split("\n")[0]}`); }
    }
  },
};

module.exports = [embed];
