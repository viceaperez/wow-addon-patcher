"use strict";
const { describe } = require("../builder");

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

module.exports = { newHeader, logResults, logReminder };
