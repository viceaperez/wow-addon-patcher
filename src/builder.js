"use strict";
// build = vendor + every active migration, in order, one commit each. Never touches the game folder.
const fs = require("fs"), path = require("path");
const { ApplyConflict } = require("./git");

const APPLIED = "applied", MERGED = "applied (3-way merge)", IN_VENDOR = "already in vendor", FAILED = "failed";

// Applies one migration onto <tree>: { outcome, tree, detail }.
function applyMigration(git, tree, m, cwd) {
  if (git.canApply(tree, m.body, { cwd })) return { outcome: APPLIED, tree: git.applyOnto(tree, m.body, { cwd }) };
  if (git.canApply(tree, m.body, { cwd, reverse: true })) return { outcome: IN_VENDOR, tree };
  try { return { outcome: MERGED, tree: git.applyOnto(tree, m.body, { cwd, threeWay: true }) }; }
  catch (e) {
    if (e instanceof ApplyConflict) return { outcome: FAILED, tree, detail: e.message };
    throw e;
  }
}

// until: stop before that migration and return the head there without moving any ref (used to repair it).
function build(project, { until } = {}) {
  const git = project.git;
  const vendor = git.rev("refs/heads/vendor");
  if (!vendor) throw new Error(`${project.key} has no vendor snapshot`);
  let head = vendor;
  const results = [];
  for (const m of project.migrations.all()) {
    if (until && m.id === until) break;
    if (!m.active) { results.push({ id: m.id, outcome: m.status }); continue; }
    const r = applyMigration(git, git.tree(head), m, project.dir);
    results.push({ id: m.id, outcome: r.outcome, detail: r.detail });
    if (r.outcome === APPLIED || r.outcome === MERGED) head = git.commitTree(r.tree, [head], `${m.id}: ${m.title}`);
  }
  const complete = !results.some(r => r.outcome === FAILED);
  if (until) return { head, results, complete };
  git.updateRef("refs/heads/build", head);
  writeExclude(project);
  project.setState("build-state", {
    head, complete, at: new Date().toISOString(),
    problems: results.filter(r => r.outcome === FAILED || r.outcome === IN_VENDOR).map(r => ({ id: r.id, outcome: r.outcome, detail: r.detail || null })),
  });
  return { head, results, complete };
}

// Files copied in at deploy are never part of a tree.
function writeExclude(project) {
  const info = path.join(project.git.gitDir, "info");
  fs.mkdirSync(info, { recursive: true });
  fs.writeFileSync(path.join(info, "exclude"), project.migrations.copyTargets().map(t => `/${t.replace(/^\/+/, "")}`).join("\n") + "\n");
}

function describe(r) {
  if (r.outcome === FAILED) return `FAILED (conflicts with the stock files): ${r.detail}`;
  if (r.outcome === IN_VENDOR) return "ALREADY IN VENDOR: upstream shipped it? Check, then set status=upstreamed";
  return r.outcome;
}

module.exports = { build, writeExclude, applyMigration, describe, OUTCOMES: { APPLIED, MERGED, IN_VENDOR, FAILED } };
