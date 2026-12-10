"use strict";
// Turning an edit (a pair of trees) into a migration, shared by capture and add.
const { ApplyConflict } = require("./git");
const { eolOf, toEol, isBinary } = require("./eol");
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

// An edit must not change a file's line breaks: editors and tools (sed -i under Git Bash, for one) save CRLF files as
// LF, and the migration would rewrite the whole file. Each file edited base→tree whose line breaks were all CRLF or
// all LF is given those back. Returns { tree, fixed: [paths] }; files that were mixed, new or binary are left alone.
function keepLineEndings(project, base, tree) {
  const git = project.git;
  const changed = git.run(["diff-tree", "-r", "--no-renames", "--name-status", base, tree]).split("\n")
    .filter(l => l.startsWith("M\t")).map(l => l.slice(2));
  const fixes = [];
  for (const file of changed) {
    const before = git.blob(base, file), after = git.blob(tree, file);
    if (!before || !after || isBinary(before) || isBinary(after)) continue;
    const want = eolOf(before);
    if ((want === "crlf" || want === "lf") && eolOf(after) !== want && eolOf(after) !== null) fixes.push([file, toEol(after, want)]);
  }
  if (!fixes.length) return { tree, fixed: [] };
  const fixed = git.withIndex(env => {
    git.run(["read-tree", tree], { env });
    for (const [file, data] of fixes) {
      const blob = git.run(["hash-object", "-w", "--stdin"], { input: data });
      const mode = git.run(["ls-tree", tree, "--", file]).split(" ")[0];
      git.run(["update-index", "--cacheinfo", `${mode},${blob},${file}`], { env });
    }
    return git.run(["write-tree"], { env });
  });
  return { tree: fixed, fixed: fixes.map(f => f[0]) };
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

module.exports = { carryOnto, record, keepLineEndings };
