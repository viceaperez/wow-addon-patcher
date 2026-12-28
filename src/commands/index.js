"use strict";
// Every command is { name, usage, summary, run(ctx, args, opts) }. Adding one = adding it to a module listed here.
const commands = [
  ...require("./setup"),
  ...require("./inspect"),
  ...require("./compare"),
  ...require("./deploy"),
  ...require("./change"),
  ...require("./adopt"),
  ...require("./links"),
  ...require("./embeds"),
  ...require("./testbuild"),
  ...require("./watch"),
];

module.exports = Object.fromEntries(commands.map(c => [c.name, c]));
