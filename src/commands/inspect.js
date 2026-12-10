"use strict";
// Read-only commands: status, list, show, addons.
const fs = require("fs");

const status = {
  name: "status", usage: "status [<project>...]", summary: "game state of each project, and failing migrations",
  run(ctx, args) {
    for (const p of ctx.store.pick(args)) {
      const all = p.migrations.all(), active = all.filter(m => m.active).length;
      const bs = p.state("build-state");
      const fresh = bs && bs.head === p.git.rev("refs/heads/build");
      const problems = fresh && bs.problems.length ? ` | PROBLEMS: ${bs.problems.map(x => x.id).join(", ")} (run build ${p.key})` : "";
      const links = Object.entries(ctx.game.links(p)).map(([f, t]) => `${f} -> ${t}`);
      const held = [...new Set(Object.values(ctx.game.repoCopies(p)).map(c => `${c.repo} ${c.ref} @ ${c.commit.slice(0, 7)}`))];
      ctx.report(p.key, `${ctx.game.state(p)} | vendor ${p.meta.vendor ? p.meta.vendor.version : "?"} | ${active} active of ${all.length} migrations${problems}` +
        (links.length ? ` | linked: ${links.join(", ")}` : "") + (held.length ? ` | copies from ${held.join(", ")}` : ""));
    }
    // The config's linked folders, when no project was named.
    if (!args.length && Object.keys(ctx.config.links).length)
      for (const f of ctx.links.folders()) ctx.report(f, `link: ${ctx.links.state(f)} -> ${ctx.links.target(f)}`);
    // The config's embedded copies, likewise.
    if (!args.length && Object.keys(ctx.config.embeds).length)
      for (const d of ctx.embeds.dests()) {
        try { ctx.report(d, `embed: ${ctx.embeds.state(d).detail}`); }
        catch (e) { ctx.report(d, `embed: ERROR: ${e.message.split("\n")[0]}`); }
      }
  },
};

const list = {
  name: "list", usage: "list [<project>...]", summary: "migrations with their status, source and upstream",
  run(ctx, args) {
    for (const p of ctx.store.pick(args)) {
      const pr = p.meta.project, v = p.meta.vendor || {};
      ctx.log(`\n${p.key}  (${pr ? `${pr.source} ${pr.id}` : "no upstream project"}; vendor ${v.version || "?"}` +
        `${v.fileId ? ` file ${v.fileId}` : ""}${ctx.docFor(p) ? `; doc ${ctx.docFor(p)}` : ""})`);
      for (const m of p.migrations.all()) {
        const h = m.header;
        ctx.log(`  ${m.status.padEnd(10)} ${m.id}\n             ${m.title}\n             source: ${h.Source || "?"}` +
          `${h.Upstream ? ` | upstream: ${h.Upstream}` : ""}${h.Origin ? ` | origin: ${h.Origin}` : ""} | files: ${m.files.length}`);
      }
    }
  },
};

const show = {
  name: "show", usage: "show <project> <migration>", summary: "one migration in full",
  run(ctx, [name, id]) {
    const m = ctx.store.pick([name])[0].migrations.find(id);
    ctx.log(fs.readFileSync(m.file, "utf8").replace(/\r?\n$/, ""));
  },
};

const addons = {
  name: "addons", usage: "addons", summary: "installed addons the vendor source knows, and which are managed",
  run(ctx) {
    const managed = ctx.store.list();
    for (const a of [...ctx.source.list()].sort((x, y) => x.folders[0].localeCompare(y.folders[0]))) {
      const p = managed.find(m => m.meta.project && m.meta.project.id === a.projectId);
      ctx.report(a.folders[0], `${String(a.projectId).padEnd(8)} ${(a.fileName || "").padEnd(44)} ${p ? `managed as ${p.key}` : ""}`);
    }
  },
};

module.exports = [status, list, show, addons];
