"use strict";
// `help <command>`: what each command does in more depth than its one-line summary, and where the wiki covers it.
// Every command must have an entry (a test checks it).
const WIKI = "https://github.com/viceaperez/wow-addon-patcher/wiki";

const HELP = {
  init: { page: "Setup", text: [
    "Finds the WoW clients on this machine (the CurseForge app's WoW instances and the usual install folders),",
    "picks the only one, or the only one the CurseForge app manages, and writes wow-addon-patcher.json for it.",
    "--client <_name_>   pick a client when there are several (e.g. _retail_, _classic_era_)",
    "--addons <dir>      set up any Interface/AddOns folder directly",
    "--root <dir>        look for clients under this World of Warcraft folder instead of the usual places",
    "--store <dir>       where projects are kept (default addon-patches);  --store-git  make it a git repo for backups",
    "--config <file>     write this file instead of ./wow-addon-patcher.json;  --force  replace an existing one",
  ] },
  doctor: { page: "Setup#checking-a-setup-doctor", text: [
    "Checks node, git, the config, the AddOns folder, toc suffixes, the vendor source, the store, every project",
    "(repo, migrations, lock, edits not captured, last build, state in the game), links, repos, embeds, Elune and test builds.",
    "Prints ok / WARN / ERROR per finding; exit code 1 only on errors. Changes nothing.",
  ] },
  status: { page: "Status-States", text: [
    "The state of each project in the game, with the next command to run in brackets: built, stock, older build",
    "(deploy), copies missing / outdated (deploy), new version (sync), changed in game (capture --from-game, or",
    "deploy --force), not installed. With no project named, also every configured link and embed.",
  ] },
  list: { page: "Workflows", text: ["Each project's migrations in order: status, id, title, source, upstream, origin, number of files."] },
  show: { page: "Migration-Files", text: ["One migration file in full: header and patch. <migration> can be any unique part of its id."] },
  addons: { page: "Setup", text: ["The addons the vendor source (the CurseForge app) installed in this client, and which project manages each."] },
  history: { page: "After-an-Addon-Update", text: ["Every stock version recorded for a project: date, version, file id, commit, and how much each update changed."] },
  diff: { page: "Workflows", text: [
    "What the active migrations change in the stock files, as a patch.",
    "--update   what the last addon update changed in the stock files",
    "--game     what differs in the game from the last deploy (hand edits)",
    "--stat     file names only;  <AddOns path>...  only these files or folders",
  ] },
  adopt: { page: "Workflows#start-managing-an-addon-adopt", text: [
    "Starts managing an installed addon: snapshots its folders as the stock version. The installed copy must be",
    "stock, unless the stock files come from elsewhere (--stock-zip, --repo).",
    "--repo <repo> --stock <ref> [--patched <ref> --source <who>]   stock files from a git ref; each commit up to",
    "                                                              --patched becomes a migration",
    "--stock-zip <release.zip>   stock files from the addon's release zip, for an install already patched by hand:",
    "                            then capture --from-game keeps those edits as a migration",
    "--key <name>   another project name;  --doc <file>   its notes file",
  ] },
  edit: { page: "Workflows#change-an-addon-edit-capture-deploy", text: [
    "Builds, then makes your scratch checkout (work-<session>/, or work/ without a session id) the current build.",
    "Edit the files there (paths are AddOns-relative), then capture.",
  ] },
  capture: { page: "Workflows#change-an-addon-edit-capture-deploy", text: [
    "Turns your edits into a new migration (after fix: rewrites that migration in place).",
    "--title <text>       one line: what and why (required for a new migration)",
    "--source <who>       who is making the change (or WAP_SOURCE)",
    "--from-game          take the edits from the game folder instead of your checkout (the quick loop)",
    "--keep-eol           record line breaks as saved (by default each file keeps its own CRLF/LF)",
    "--origin, --upstream, --note (repeatable), --copy \"src -> dst\" (repeatable), --slug   header fields",
    "If another migration landed meanwhile, the edit is carried onto it; only a real clash is refused.",
  ] },
  add: { page: "Workflows#a-fix-from-a-fork-add", text: [
    "Turns a diff made elsewhere (e.g. a fork branch) into a migration. Line endings are matched to the addon's files.",
    "--directory <AddOns path>   what the diff's paths are relative to;  -p N   strip N path parts",
    "--keep-eol   apply the diff as it is;  --title, --source, --origin, --upstream   as for capture",
  ] },
  fix: { page: "After-an-Addon-Update", text: [
    "Prepares your checkout to repair a migration that no longer applies: the build up to just before it, with it",
    "merged in and conflict markers where it clashes. Resolve them, then capture (same id, same position).",
  ] },
  set: { page: "Workflows#switch-a-migration-off-or-retire-it-set", text: [
    "Changes a migration's header; pairs apply in order.",
    "status=active|disabled|upstreamed|dropped   upstream=<url>   title=<text>",
    "note=<text> / copy=<src -> dst>     add a line;   note-=<text> / copy-=<line, source or path>   remove one",
    "Deploy afterwards if the status or the copies changed.",
  ] },
  discard: { page: "Workflows#change-an-addon-edit-capture-deploy", text: [
    "Removes your scratch checkout. Refuses if it holds edits not captured yet, unless --force. Never touches",
    "another session's checkout.",
  ] },
  build: { page: "Command-Reference", text: ["Rebuilds stock + active migrations and reports each migration's outcome, and Lua syntax errors when Elune is",
    "configured. Doesn't touch the game."] },
  deploy: { page: "Workflows", text: [
    "Builds, then makes the game hold the build: writes only files some migration changes, copies files in, removes",
    "copies no migration wants any more. Refuses when the game was changed by hand.",
    "With Elune configured, refuses when a file the migrations changed has a Lua syntax error.",
    "--force     overwrite hand edits in the game;  --partial   deploy the migrations that apply when one fails",
    "--no-check  skip the Lua check",
  ] },
  watch: { page: "After-an-Addon-Update#letting-it-happen-by-itself-watch", text: [
    "Keeps running. When a managed addon was updated, by the CurseForge app or by anything else that changes its version,",
    "and its files have stopped changing, runs sync on it: migrations that still apply go into the game without asking. One that doesn't, or a Lua syntax error, leaves",
    "that addon on the new stock version and puts it in the queue. Updates made while it wasn't running are caught at start.",
    "--settle <s>     how long the files must stay the same first (default 60);  --interval <s>   between looks (default 10)",
    "--once           deal with the updates there are, then stop",
    "Writes <store>/watch.log, and runs the config's notify command with a title and a text.",
  ] },
  queue: { page: "After-an-Addon-Update#letting-it-happen-by-itself-watch", text: [
    "The updated addons watch couldn't finish, and why. An addon leaves the list once it is built again.",
  ] },
  testbuild: { page: "Own-Addons-and-Libraries#test-builds-of-your-own-addon-testbuild", text: [
    "Builds an addon you develop from its repo's working tree, with the BigWigs packager, and puts it in the game in",
    "place of the installed release. Uncommitted edits are included; files git doesn't know yet are not, and are named.",
    "It is not a migration: revert ends it, and sync drops it once the addon's next release is installed.",
    "--force     throw away edits made by hand in the game;  --no-check   skip the Lua check",
  ] },
  revert: { page: "Workflows#undo", text: ["Puts the stock files back and removes copied-in files. The migrations are kept: deploy puts them back.",
    "Ends a test build: the release comes back, or the addon goes if it never had one. --force  even if it was edited."] },
  sync: { page: "After-an-Addon-Update", text: [
    "After the addon manager updated an addon: records the new stock files, re-applies the migrations, deploys.",
    "A migration that fails leaves that addon on stock (repair it with fix); one the author shipped is reported",
    "as ALREADY IN VENDOR. --partial deploys the rest anyway; --no-check skips the Lua check.",
    "--accept [--version <label>]   for projects named: take a folder that is \"changed in game\" as the new stock",
    "                               version (an update the tool can't recognise)",
  ] },
  link: { page: "Own-Addons-and-Libraries#linked-folders-links-link-unlink", text: [
    "Makes the config's links: AddOns/<folder> pointing at a folder elsewhere (a junction on Windows).",
    "Never replaces a real folder; re-points a link that goes elsewhere only with --force.",
  ] },
  unlink: { page: "Own-Addons-and-Libraries#linked-folders-links-link-unlink", text: ["Removes links from AddOns. The folders they point to are kept; a real folder is refused."] },
  embed: { page: "Own-Addons-and-Libraries#embedded-libraries-repos-embeds-embed", text: [
    "Writes the config's embeds: a repo's files at a commit, branch or tag, never its working tree.",
    "--ref <ref>   another ref for this run;  --force   replace a copy edited by hand (it is moved aside)",
    "A folder name picks every embed inside it.",
  ] },
};

// Lines for `help <command>`.
function commandHelp(command) {
  const h = HELP[command.name];
  return [`usage: wow-addon-patcher ${command.usage}`, "", command.summary + ".", "", ...(h ? h.text : []),
    "", `More: ${WIKI}/${h ? h.page : "Command-Reference"}`];
}

module.exports = { HELP, WIKI, commandHelp };
