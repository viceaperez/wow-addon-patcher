"use strict";
const { describe } = require("../builder");
const { describeLua } = require("../lua");

// Header of a new migration from the command line options.
function newHeader(ctx, opts) {
  return {
    Title: opts.title, Source: ctx.author(opts), Session: ctx.config.session,
    Created: new Date().toISOString().slice(0, 10), Status: "active",
    Origin: opts.origin, Upstream: opts.upstream, Copy: opts.copy, Notes: opts.note,
  };
}

// Each migration's outcome: text lines, or a "migrations" field on the project's result with --json.
function logResults(ctx, project, results) {
  if (ctx.json) ctx.attach(project.key, { migrations: results.map(r => ({ id: r.id, outcome: r.outcome, detail: r.detail || null })) });
  else for (const r of results) ctx.log(`  ${project.key}: ${r.id}  ${describe(r)}`);
}

function logReminder(ctx, project) {
  const doc = ctx.docFor(project);
  return doc ? `; log it in ${doc}` : "";
}

// Lua files the project's migrations changed that don't compile in the current build ([] without Elune configured).
function luaProblems(ctx, project, files = null) {
  const git = project.git, vendor = "refs/heads/vendor", built = "refs/heads/build";
  return ctx.lua ? ctx.lua.checkTree(git, built, files || git.diffNames(git.rev(vendor), git.rev(built)), vendor) : [];
}

// Warns about a migration just written whose files don't compile; the migration is kept either way.
function warnLua(ctx, project, migration) {
  let bad;
  try { bad = luaProblems(ctx, project, migration.files); }
  catch (e) { ctx.report(project.key, `WARN: Lua not checked: ${e.message.split("\n")[0]}`); return; }
  if (bad.length) ctx.report(project.key, `WARN: Lua syntax error: ${describeLua(bad)}`, { lua: bad });
}

module.exports = { newHeader, logResults, logReminder, luaProblems, warnLua };
