"use strict";
// Commands that write migrations: edit, capture, fix, add, set.
const fs = require("fs"), os = require("os"), path = require("path");
const { build } = require("../builder");
const { WorkArea } = require("../work");
const { carryOnto, record, keepLineEndings } = require("../patching");
const { adaptDiff, eolOf, lineEndingChurn } = require("../eol");
const { newHeader, logReminder, warnLua } = require("./shared");

// Warns when a migration mostly rewrites line endings (the safety net behind keepLineEndings and add's matching).
function warnChurn(ctx, p, m) {
  for (const c of lineEndingChurn(m.body))
    ctx.report(p.key, `WARN: ${m.id} rewrites ${c.lines} lines of ${c.file} that differ only in line breaks: if that isn't intended, ` +
      `set ${p.key} ${m.id} status=dropped, restore the file's line endings, and capture again`);
}

const edit = {
  name: "edit", usage: "edit <project>", summary: "work/ = the current build, to write a new migration in",
  run(ctx, [name]) {
    ctx.each(ctx.store.pick([name]), p => {
      build(p);
      const work = new WorkArea(p, ctx.config.session);
      work.prepare(p.git.rev("refs/heads/build"), { session: ctx.config.session });
      ctx.report(p.key, `edit in ${work.dir} (paths are AddOns-relative), then: capture ${p.key} --title ... --source ...`);
    });
  },
};

// A migration that no longer applies: work/ gets the build up to just before it, with the migration merged in and
// conflict markers where it clashes. Resolve them, then capture: the migration is rewritten in place.
const fix = {
  name: "fix", usage: "fix <project> <migration>", summary: "repair a migration that no longer applies (then capture)",
  run(ctx, [name, id]) {
    ctx.each(ctx.store.pick([name]), p => {
      const m = p.migrations.find(id);
      const { head } = build(p, { until: m.id });
      const work = new WorkArea(p, ctx.config.session);
      work.prepare(head, { replacing: m.id, session: ctx.config.session });
      const tmp = path.join(os.tmpdir(), `wap-fix-${process.pid}.patch`);
      fs.writeFileSync(tmp, m.body);
      let conflicts;
      try { conflicts = work.applyWithMarkers(tmp); } finally { fs.rmSync(tmp, { force: true }); }
      ctx.report(p.key, `${m.id} ${conflicts.length ? `CONFLICTS in ${conflicts.join(", ")}` : "applied cleanly"} in ${work.dir}; ` +
        `resolve, then: capture ${p.key} --source ...`);
    });
  },
};

const capture = {
  name: "capture", usage: "capture <project> --title <text> --source <who> [--from-game] [--keep-eol] [--slug s] [--origin o] [--upstream url] [--copy 'src -> dst'] [--note n]",
  summary: "turn edits (in work/, or in the game with --from-game) into a migration",
  run(ctx, [name], opts) {
    ctx.each(ctx.store.pick([name]), p => {
      const fromGame = !!opts["from-game"];
      if (fromGame) ctx.game.settle(p);
      if (fromGame && p.testBuild) throw new Error("the game holds a test build: make the change in the addon's own repo");
      const work = new WorkArea(p, ctx.config.session);
      const info = (!fromGame && work.info()) || { base: null, replacing: null };
      if (!info.replacing && !opts.title) throw new Error("--title is required (one line: what and why)");
      ctx.author(opts);
      build(p);
      // base = what the edit started from, tree = the edited files.
      let base, tree;
      if (fromGame) {
        // The game holds what was last deployed (another migration may have been built since).
        base = p.git.tree("refs/deployed") || p.git.tree("refs/heads/build");
        tree = ctx.game.tree(p);
      } else {
        if (!work.exists() || !info.base) throw new Error(`no work checkout: run edit ${p.key} (or fix) first`);
        tree = work.tree();
        base = p.git.tree(info.base);
      }
      let eolFixed = [];
      if (!opts["keep-eol"]) ({ tree, fixed: eolFixed } = keepLineEndings(p, base, tree));
      if (eolFixed.length) ctx.report(p.key, `kept the files' line endings (the edit had changed them): ${eolFixed.join(", ")}`);
      const current = p.git.tree("refs/heads/build");
      if (!info.replacing && base !== current) {
        tree = carryOnto(p, base, tree, current);
        base = current;
        ctx.report(p.key, "the build moved since this edit started (another migration landed): edit carried onto it cleanly");
      }
      const header = info.replacing ? { Title: opts.title } : newHeader(ctx, opts);
      const note = info.replacing ? `${new Date().toISOString().slice(0, 10)}: refreshed onto vendor ${p.meta.vendor.version} by ${ctx.author(opts)}` : undefined;
      const r = record(p, { base, tree, replacing: info.replacing, header, slug: opts.slug, note });
      warnChurn(ctx, p, r.migration);
      warnLua(ctx, p, r.migration);
      let next = `deploy ${p.key} to put it in the game`;
      // The game still holds the files with the changed line breaks: write them back as recorded.
      if (fromGame && eolFixed.length) ctx.game.writeFrom(p, tree, eolFixed);
      if (fromGame) next = ctx.game.markDeployed(p, `game after capturing ${r.migration.id}`)
        ? "the game already has it" : `the game has it, but not other migrations built since the last deploy: deploy ${p.key}`;
      else work.prepare(p.git.rev("refs/heads/build"), { session: ctx.config.session, discard: true });
      ctx.report(p.key, `${r.migration.id}${info.replacing ? " (rewritten)" : ""}: ${r.outcome}; ${next}${logReminder(ctx, p)}`);
      for (const x of r.build.results) if (x.outcome === "failed") ctx.report(p.key, `still FAILED: ${x.id}`);
    });
  },
};

// A diff made elsewhere (a fork's branch), normalized to a migration. --directory: the AddOns path its paths are
// relative to (an addon folder, or a library inside one). Its content lines are first given the line endings of the
// files they apply to (a repo with core.autocrlf=true makes LF diffs of CRLF addons); --keep-eol skips that.
const add = {
  name: "add", usage: "add <project> <diff-file> --title <text> --source <who> [--directory <AddOns path>] [-p N] [--keep-eol] [--origin o] [--upstream url]",
  summary: "add a diff made elsewhere (e.g. a fork branch) as a migration",
  run(ctx, [name, diffFile], opts) {
    ctx.each(ctx.store.pick([name]), p => {
      if (!opts.title) throw new Error("--title is required");
      if (!diffFile) throw new Error("which diff file?");
      const header = newHeader(ctx, opts);
      build(p);
      const base = p.git.tree("refs/heads/build");
      let diff = fs.readFileSync(path.resolve(diffFile));
      if (!opts["keep-eol"]) {
        const adapted = adaptDiff(diff, file => eolOf(p.git.blob("refs/heads/build", file)),
          { strip: opts.p === undefined ? 1 : +opts.p, directory: opts.directory || "" });
        diff = adapted.diff;
        if (adapted.converted.length) ctx.report(p.key, `line endings matched to the addon's files: ${adapted.converted.join(", ")}`);
      }
      let tree;
      try { tree = p.git.applyOnto(base, diff, { cwd: p.dir, directory: opts.directory, strip: opts.p }); }
      catch (e) { throw new Error(`the diff doesn't apply on the current build: ${e.message}`); }
      const r = record(p, { base, tree, header, slug: opts.slug });
      warnChurn(ctx, p, r.migration);
      warnLua(ctx, p, r.migration);
      ctx.report(p.key, `${r.migration.id}: ${r.outcome}; deploy ${p.key} to put it in the game${logReminder(ctx, p)}`);
    });
  },
};

const set = {
  name: "set", usage: "set <project> <migration> key=value... (status=active|disabled|upstreamed|dropped, upstream=, title=, note=, copy=; note-=, copy-= remove a line)",
  summary: "change a migration's header (then deploy if the status or the copies changed)",
  run(ctx, [name, id, ...pairs]) {
    ctx.each(ctx.store.pick([name]), p => {
      let m = p.migrations.find(id);
      if (!pairs.length) throw new Error("nothing to set (key=value)");
      for (const kv of pairs) {
        const [k, v] = kv.split(/=(.*)/s);
        if (v === undefined) throw new Error(`expected key=value, got "${kv}"`);
        // One at a time, in order: repeated note= / copy= add up, and "copy-=old copy=new" replaces a line.
        m = k.endsWith("-") ? m.without(k.slice(0, -1), v) : m.withChanges({ [k]: v });
      }
      m.save();
      ctx.report(p.key, `${m.id} updated; deploy ${p.key} if the status or the copies changed`);
    });
  },
};

const discard = {
  name: "discard", usage: "discard <project> [--force]",
  summary: "remove your scratch checkout (work/ of this session); --force also throws away edits not captured yet",
  run(ctx, [name], opts) {
    ctx.each(ctx.store.pick([name]), p => {
      const work = new WorkArea(p, ctx.config.session);
      ctx.report(p.key, work.remove({ force: !!opts.force }) ? `removed ${work.dir}` : `no scratch checkout (${work.name})`);
    });
  },
};

module.exports = [edit, capture, fix, add, set, discard];
