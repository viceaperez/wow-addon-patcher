Requirements: Node.js 20+ and git on the PATH. The package has no dependencies.

1. Install it: `npm install -g wow-addon-patcher` (or prefix each command with `npx`). To run it from source
   instead: clone https://github.com/viceaperez/wow-addon-patcher and run `npm link` in the clone.
2. In the folder you'll work from, run `wow-addon-patcher init`. It finds your WoW clients (the ones the CurseForge
   app manages, and the usual install folders; `--root <World of Warcraft folder>` looks elsewhere), picks one, works
   out its toc suffix and writes `wow-addon-patcher.json`:
   - **Which client**: the only one found, or the only one the CurseForge app manages. If that doesn't settle it, init
     lists the clients and asks for `--client <_name_>` (e.g. `--client _classic_era_`). `--addons <AddOns folder>`
     sets up any folder directly.
   - **tocSuffixes**: a suffix named like the client folder if installed addons ship it (`_myclient_` → `_Myclient`),
     else the documented one for `_retail_` (`_Mainline`) and `_classic_era_` (`_Vanilla`). Otherwise it leaves the list
     empty and shows which suffixes the installed addons ship, so you can pick. The most common suffix is not used as a
     guess, because many addons ship tocs for every client.
   - **vendorSource**: the CurseForge app when it manages that client, else `none`.
   - `--store <dir>` sets the store (default `addon-patches`), `--store-git` makes it a git repo for backups (see
     [Backing up the store](#backing-up-the-store)), `--config <file>` writes somewhere else, and `--force` replaces an
     existing config.

   The file is plain JSON; edit it any time. Relative paths in it are relative to the file itself. It's searched for
   upward from the current folder; `--config <file>` or `WAP_CONFIG` point elsewhere. A minimal one:
   ```json
   {
     "addons": "C:/Program Files (x86)/World of Warcraft/_retail_/Interface/AddOns",
     "store": "addon-patches",
     "tocSuffixes": ["_Mainline"],
     "docTemplate": "notes/addons/{key}.md"
   }
   ```
   All keys are listed under [Configuration keys](#configuration-keys) below.
3. Run `wow-addon-patcher doctor`: see [Checking a setup](#checking-a-setup-doctor).
4. Optional: a one-line wrapper script in your workspace that runs the tool with that workspace as the current
   folder, so every caller gets the same config:
   ```js
   // tools/patches.js
   process.exitCode = require("<clone>/src/cli").main(process.argv.slice(2), { cwd: require("path").join(__dirname, "..") });
   ```
5. `wow-addon-patcher addons` lists what the addon manager installed and which addons are already managed.

Multi-client setups (Retail + Classic): use one config per client folder, each with its own `addons`, `store` and
`tocSuffixes`, and select it with `--config` or `WAP_CONFIG`.

## Checking a setup (`doctor`)
`doctor` checks everything the tool depends on and prints one line per finding (`ok:`, `WARN:` or `ERROR:`), then a
summary. It exits with 1 only when there's an error. It never changes anything.

| Checks | Errors | Warnings |
|---|---|---|
| Node.js, git | too old (Node 20, git 2.25) or missing | |
| config, `addons` | AddOns folder unset or missing | no config file found (defaults in use) |
| `tocSuffixes` | | none set, or no installed addon ships one of them (lists the suffixes that are installed) |
| vendor source | | CurseForge app file not found, or it knows no addons in this folder |
| store | not writable | |
| each project | damaged repo, unreadable migration, state in the game unreadable | not `built`, edits not captured in any session's checkout, a lock (in use or stale), failing migrations in the last build, an active migration that mostly rewrites line breaks |
| test builds | an addon's repo or the packager not found | |
| ignored files | | not in the game, in no project, or changed by a migration |
| `watch` (once used) | | not running or in trouble, updates in the queue |
| `elune` | set but can't run, or another Lua | |
| links, repos, embeds | link target missing, repo or ref not found | link or embed not in its expected state |

Run it after setting up, after an addon update, and whenever something looks wrong. In a script or CI job, treat
exit code 1 as "fix the setup first".

## Checking Lua before a deploy (`elune`)
A typo in a patch otherwise shows up as an error in the game. With [Elune](https://github.com/meorawr/elune), a Lua 5.1
that follows the game client's, the tool compiles the `.lua` files your migrations change (it never runs them) before they
reach the game. Build or install Elune, then name its interpreter (`lua`, not `luac`) in the config:
```json
"elune": "C:/tools/elune/bin/lua.exe"
```
- `deploy` and `sync` stop and name the file and line. `--no-check` deploys anyway.
- `build` reports it, and `capture` and `add` warn right after recording the migration.
- A file the addon itself ships broken doesn't count, and neither do files copied in by `# Copy:` lines.
- It finds syntax errors only: a misspelled function name or a nil value still needs a test in the game.

Another Lua is refused, because later versions accept code the client doesn't.

## Backing up the store
The store is the one thing you can't recreate: your migrations, and every stock version you've had. Keep it in a git
repo pushed to a **private** remote (it holds the addons' code, often "All Rights Reserved"):
```
wow-addon-patcher init --store-git ...        # when setting up: makes the store a git repo with the right .gitignore
```
For a store that already exists, create `<store>/.gitignore` with the lines below, then `git init` in the store:
```
work/
work-*/
work.json
work-*.json
vendor.git/worktrees/
.lock
watch.json
watch.log
watch.log.old
```
Then commit and push it now and then (after captures, syncs and adopts). The scratch checkouts and locks are left out:
they're rebuilt on demand. `doctor`'s store line says whether the store is in a git repo, and warns about one that
ignores it.

## Running it
`wow-addon-patcher <command>` (installed from npm), `npx wow-addon-patcher <command>`, or
`node <clone>/bin/wow-addon-patcher.js <command>` from a clone. `wow-addon-patcher help` prints the usage of every
command, `help <command>` the details of one. Update with `npm install -g wow-addon-patcher@latest`; the release
notes are on GitHub.

## Configuration keys
| Key | |
|---|---|
| `addons` | the client's `Interface/AddOns` folder (required for anything that touches the game) |
| `store` | where projects are kept (default `addon-patches`). Keep it out of public repos: patches contain pieces of the addons' code |
| `root` | base folder for plain-path `# Copy:` sources (default: the config's folder); a source written `<repo>:<path>` comes from `repos` instead |
| `tocSuffixes` | toc suffixes of your client, most specific first (`_Mainline`, `_Vanilla`, `_Cata`...); used to read the installed version |
| `vendorSource` | `{ "type": "curseforge", "manifest": "<path to AddonGameInstance.json>" }` (by default it finds the CurseForge app's file on Windows), or `{ "type": "none" }` |
| `elune` | optional path of Elune's Lua interpreter: turns on the [Lua check](#checking-lua-before-a-deploy-elune) |
| `sessionEnv` | environment variables that identify the run making a change, recorded as `# Session:` in each migration (default `["WAP_SESSION"]`; first one set wins) |
| `docTemplate` | optional notes file per project to remind you about, `{key}` replaced: `"notes/addons/{key}.md"` |
| `links` | optional addon folders to link into the game: `{ "MyAddon": "C:/src/MyAddon" }` (see [Your own addons and libraries](Own-Addons-and-Libraries)) |
| `repos` | optional git repos to copy files from at a chosen ref: `{ "MyLib": { "path": "C:/src/MyLib", "ref": "main" } }` |
| `embeds` | optional copies of a repo's files in AddOns: `{ "MyAddon/Libs/MyLib-1.0": "MyLib:MyLib-1.0" }`, or `{ "repo", "path", "ref" }` to pin one copy to another ref |
| `testBuilds` | optional repos of your own addons, for [`testbuild`](Own-Addons-and-Libraries#test-builds-of-your-own-addon-testbuild): `{ "MyAddon": "C:/src/MyAddon" }` |
| `notify` | optional command that [`watch`](After-an-Addon-Update#letting-it-happen-by-itself-watch) runs with a title and a text: `["<path>", "<argument>"]` |
| `ignore` | optional files in AddOns that [something else keeps rewriting](After-an-Addon-Update#files-an-addons-own-app-rewrites-ignore): `["SomeAddon/AppData.lua"]` |
| `packager` | the `release.sh` of the BigWigs packager, which builds them |

## Environment
| Variable | |
|---|---|
| `WAP_CONFIG` | the config file to use |
| `WAP_ADDONS`, `WAP_STORE`, `WAP_MANIFEST` | override `addons`, `store`, the CurseForge manifest path |
| `WAP_ELUNE` | overrides `elune` |
| `WAP_SOURCE` | default for `--source` |
| whatever `sessionEnv` names | recorded as `# Session:` |
