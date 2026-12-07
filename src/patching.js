"use strict";
// Turning an edit (a pair of trees) into a migration, shared by capture and add.
const { ApplyConflict } = require("./git");
const { build, describe } = require("./builder");

// The edit base→tree, made on an older build, re-made on top of the current build (3-way).
function carryOnto(project, base, tree, current) {
  const edit = project.git.diff(base, tree);
  if (!edit.length) throw new Error("no changes to capture");
  try { return project.git.applyOnto(current, edit, { cwd: project.dir, threeWay: true }); }
  catch (e) {
    if (e instanceof ApplyConflict) throw new Error(`this edit conflicts with a migration added since it started (${e.message}): start again from the current build`);
    throw e;
  }
}

// Writes base→tree as a new migration (or as the new body of <replacing>), rebuilds, and returns what happened to it.
function record(project, { base, tree, replacing, header, slug, note }) {
  const body = project.git.diff(base, tree);
  if (!body.length) throw new Error("no changes to capture");
  let m;
  if (replacing) {
    const old = project.migrations.find(replacing);
    m = old.withBody(body).withChanges({ ...(header.Title ? { title: header.Title } : {}), ...(note ? { note } : {}) }).save();
  } else {
    m = project.migrations.create(slug || header.Title, header, body);
  }
  const r = build(project);
  const mine = r.results.find(x => x.id === m.id);
  return { migration: m, outcome: mine ? describe(mine) : "?", build: r };
}

module.exports = { carryOnto, record };
