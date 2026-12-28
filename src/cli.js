"use strict";
const { Context } = require("./context");
const { loadConfig } = require("./config");
const commands = require("./commands");
const { commandHelp, WIKI } = require("./help");

const REPEATABLE = new Set(["copy", "note"]);
// Flags that are on or off: they never take the next word as a value ("diff Foo --stat Foo/Core.lua", "sync --accept Foo").
const SWITCHES = new Set(["help", "force", "partial", "from-game", "keep-eol", "json", "stat", "update", "game", "accept", "no-check", "once"]);

function parseArgs(argv) {
  const args = [], opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-p" && argv[i + 1]) { opts.p = argv[++i]; continue; }
    if (!a.startsWith("--")) { args.push(a); continue; }
    const [k, inline] = a.slice(2).split(/=(.*)/s);
    const next = argv[i + 1];
    const v = inline !== undefined ? inline : (!SWITCHES.has(k) && next !== undefined && !/^-[-a-zA-Z]/.test(next) ? argv[++i] : true);
    if (REPEATABLE.has(k)) (opts[k] = opts[k] || []).push(v); else opts[k] = v;
  }
  return { args, opts };
}

function help(out, name) {
  if (name && commands[name]) { for (const l of commandHelp(commands[name])) out(l); return; }
  out("wow-addon-patcher: patches to installed WoW addons, kept as ordered migrations on top of the stock files.\n");
  out("usage: wow-addon-patcher <command> [args] [--config <file>] [--json]\n");
  for (const c of Object.values(commands)) out(`  ${c.usage}\n      ${c.summary}`);
  out(`\nhelp <command> for details. Documentation: ${WIKI}`);
}

// Returns the exit code.
function main(argv, { out = console.log, env = process.env, cwd = process.cwd() } = {}) {
  const [name, ...rest] = argv;
  const { args, opts } = parseArgs(rest);
  // help, help <command>, <command> --help
  if (commands[name] && opts.help) { help(out, name); return 0; }
  if (!name || name === "help" || name === "--help" || !commands[name]) {
    const topic = ["help", "--help"].includes(name) ? args[0] : null;
    if (topic && !commands[topic]) { out(`no command "${topic}"`); help(out); return 1; }
    help(out, topic);
    return name && !["help", "--help"].includes(name) ? 1 : 0;
  }
  let ctx;
  try {
    ctx = new Context({ config: loadConfig({ file: opts.config, env, cwd, allowMissing: !!commands[name].createsConfig }), out, json: !!opts.json, command: name, env });
    commands[name].run(ctx, args, opts);
  } catch (e) {
    if (!ctx) {
      out(opts.json ? JSON.stringify({ command: name, ok: false, results: [{ name: "ERROR", message: e.message, level: "error" }] }, null, 2) : `ERROR ${e.message}`);
      return 1;
    }
    ctx.report("ERROR", e.message.split("\n")[0]);
  }
  return ctx.flush() ? 1 : 0;
}

module.exports = { main, parseArgs };
