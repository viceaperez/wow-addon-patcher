# Using wow-addon-patcher from the command line

This guide is for people running the tool by hand. If an AI agent or a script runs it for you, also read
[agents.md](agents.md).

- [How it thinks](#how-it-thinks)
- [Setting up](#setting-up)
- [Reading `status`](#reading-status)
- [Everyday workflows](#everyday-workflows)
- [After an addon update](#after-an-addon-update)
- [Your own addons and libraries](#your-own-addons-and-libraries)
- [Command reference](#command-reference)
- [Troubleshooting](#troubleshooting)
- [Habits that save you trouble](#habits-that-save-you-trouble)

## How it thinks
- **Vendor**: the addon's files exactly as its author shipped them (the *stock* files). Every version you've had is
  kept, so you can always compare against the previous one.
- **Migration**: one change of yours, kept as a patch file with a header (title, who made it, status, upstream PR).
  Migrations apply in the order they were created, like database migrations.
- **Build**: vendor + every *active* migration, applied in order. It is computed, never edited by hand.
- **Deploy**: makes the game folder hold the build. Only files some migration touches are written; everything else in
  the addon folder is left alone.
- **The game folder is a target, not a source of truth.** If someone edits a file there, `status` notices, and
  `deploy` refuses to overwrite the edit until you either keep it (`capture --from-game`) or discard it
  (`deploy --force`).

A **project** is one addon package: every folder its addon manager installs (e.g. `Foo`, `Foo_Data`,
`Foo_Options`). Projects live in the **store** (a folder you choose), one subfolder each:

```
<store>/<project>/
  addon.json          upstream project id, folders, vendor version and history
  migrations/         the patch files, in order (file names start with a UTC timestamp)
  vendor.git          bare git repo: branch vendor = stock snapshots, build = vendor + migrations,
                      refs/deployed = what the game holds
  work/               scratch checkout for edit / fix (paths are AddOns-relative)
  build-state.json    the last build's results
  copies.json         which commit each repo-sourced copy holds
<store>/embeds.json   what each embedded copy holds
```

The store contains pieces of other people's code. Keep it out of public repositories. A private git repo of the store
makes a good backup.

## Setting up
Requirements: Node.js 20+ and git on the PATH. No packages to install.

1. Clone the repo anywhere.
2. Create `wow-addon-patcher.json` in the folder you'll work from (it's searched for upward from the current folder;
   `--config <file>` or `WAP_CONFIG` point elsewhere). Relative paths in it are relative to the file itself.
   ```json
   {
     "addons": "C:/Program Files (x86)/World of Warcraft/_retail_/Interface/AddOns",
     "store": "addon-patches",
     "tocSuffixes": ["_Mainline"],
     "docTemplate": "notes/addons/{key}.md"
   }
   ```
   All keys are listed in the [README](../README.md#setup).
3. Optional: a one-line wrapper script in your workspace that runs the tool with that workspace as the current
   folder, so every caller gets the same config:
   ```js
   // tools/patches.js
   process.exitCode = require("<clone>/src/cli").main(process.argv.slice(2), { cwd: require("path").join(__dirname, "..") });
   ```
4. `wow-addon-patcher addons` lists what the addon manager installed and which addons are already managed.

Multi-client setups (Retail + Classic): use one config per client folder, each with its own `addons`, `store` and
`tocSuffixes`, and select it with `--config` or `WAP_CONFIG`.

## Reading `status`
`status` with no arguments shows every project, then every configured link and embed. Each project line reads
`<state> | vendor <version> | <n> active of <m> migrations`, plus problems, links and copy refs when there are any.

| State | Meaning | What to do |
|---|---|---|
| `built` | the game holds exactly the build | nothing |
| `stock (no active migrations)` | game = stock, and nothing is active | nothing |
| `stock (deploy)` | game = stock, but migrations are active (after `revert`, or a fresh adopt with imported migrations) | `deploy` |
| `older build (deploy)` | game holds an earlier build (a migration was added or disabled since) | `deploy` |
| `built, copies missing (deploy)` | build is in place, but a `# Copy:` target is gone | `deploy` |
| `built, copies outdated (deploy)` | a repo-sourced copy's ref now points at other files | `deploy` |
| `new version (sync)` | the addon manager installed another version | `sync` |
| `changed in game (capture --from-game, or deploy --force)` | someone edited files in the game folder | keep: `capture --from-game`; discard: `deploy --force` |
| `not installed` | none of the project's folders are in AddOns | reinstall, or leave it |

`| PROBLEMS: <ids> (run build <project>)` means the last build had a migration that failed or that the vendor already
contains. Run `build <project>` to see which.

## Everyday workflows

### Start managing an addon (`adopt`)
```
wow-addon-patcher adopt Questie
```
This snapshots the installed folders as the vendor version. **The installed copy must be stock**: if you already
hand-patched it, the patch would be swallowed into "stock". In that case:
- Restore the stock files first (reinstall, or copy them from a backup or the release zip), `adopt`, then put your
  edited files back and `capture --from-game`. Your patch becomes the first migration.
- Or, if your patches already live in git: `adopt Questie --repo <repo> --stock <ref> [--patched <ref> --source me]`.
  The main folder's stock files come from `--stock`, and each commit up to `--patched` becomes a migration. The other
  folders of the package are taken from the game as installed.

`--key <name>` gives the project another name; `--doc <path>` points it at its own notes file.

### Change an addon (edit, capture, deploy)
```
wow-addon-patcher edit Questie            # <store>/Questie/work/ = the current build
# ... edit files under <store>/Questie/work/Questie/... ...
wow-addon-patcher capture Questie --title "Don't error on a nil quest id" --source me
wow-addon-patcher show Questie <id>       # check the patch holds only the lines you meant
wow-addon-patcher deploy Questie
```
- `--title` is one line: what and why. `--source` says who made the change (a person, a tool, a chat). Set
  `WAP_SOURCE` to skip typing it.
- Optional headers: `--origin` (where it was developed, e.g. a fork branch), `--upstream` (PR or issue URL),
  `--note` (repeatable), `--copy "src -> dst"` (repeatable, see below), `--slug` (file name part).
- If another migration landed while you were editing, `capture` carries your edit onto the new build (3-way merge)
  and says so. It refuses only on a real clash. Then start again from the current build: `edit`, redo, `capture`.
- `edit` refuses while `work/` holds edits that were never captured. Capture them, or discard them with
  `git -C <store>/<project>/work reset -q --hard` and `git -C <store>/<project>/work clean -fd`.

### The quick loop (edit in the game)
Edit the file straight in the game folder, `/reload`, test, and when it works:
```
wow-addon-patcher capture Questie --from-game --title "..." --source me
```
Capture **right away**. Until then the project is "changed in game", and every `deploy` of it (yours or anyone
else's) is refused so your edit isn't lost.

### A fix from a fork (`add`)
If you develop the fix in a git fork of the addon (best when you also send it upstream):
```
git -C <fork> -c core.autocrlf=false diff upstream/main my-fix > my-fix.diff
wow-addon-patcher add Questie my-fix.diff --directory Questie --title "..." --source me --upstream <PR url>
wow-addon-patcher deploy Questie
```
- `--directory` is the AddOns path the diff's paths are relative to (usually the addon folder); `-p N` strips path
  components like `git apply -p`.
- Line endings are matched to the addon's files. A fork with `core.autocrlf=true` produces LF diffs, while most
  addons ship CRLF. `--keep-eol` turns the matching off.
- The diff must apply to the *current build*. If it touches lines another migration changed, rebase the fork branch on
  a tree that has that change, or capture it with `edit` instead.

### Switch a migration off, or retire it (`set`)
```
wow-addon-patcher set Questie <id> status=disabled     # off for now, may come back
wow-addon-patcher set Questie <id> status=upstreamed   # the author shipped it
wow-addon-patcher set Questie <id> status=dropped      # abandoned or superseded
wow-addon-patcher deploy Questie                       # status changes take effect on deploy
```
Also `upstream=<url>`, `note=<text>` (adds a note), `title=<text>`, `copy=<src -> dst>` (adds a copy line). Never
delete a migration file of someone else's: drop it, so the history stays.

`<id>` can be the full file name without `.patch`, or any unique part of it (the slug or the timestamp).

### Copy files in with a migration (`# Copy:`)
Some patches need a file the addon doesn't ship, such as a library. `--copy "src -> dst"` on `capture` (or
`set ... copy=`) adds a header line, and `deploy` copies `src` to AddOns/`dst`. Copies are never part of the patch or
the vendor snapshot, and `revert` or a disabled migration removes them (plus any folders left empty).
- `src` is a path relative to the config's `root`, or `<repo>:<path>` / `<repo>@<ref>:<path>` for a repo in the config's
  `repos`. Repo sources come from the commit, never the working tree, and `status` shows which ref they hold. Prefer
  them for anything you develop, so the game never runs half-finished work.

### Undo
- `revert <project>`: stock files back, copies removed. The migrations are kept; `deploy` puts them back.
- `deploy --force <project>`: overwrite hand edits in the game with the build.
- One migration: `set <id> status=disabled`, then `deploy`.

## After an addon update
With the game closed:
1. Before you update, `status` should show every project as `built` (or stock). Fix anything else first, so you
   know any later difference comes from the update.
2. Let the addon manager update.
3. `wow-addon-patcher sync`. For each project in `new version (sync)` it records the new stock files (and any folders
   the package gained or lost), re-applies every active migration and deploys. Per migration you see one of:
   - `applied`, or `applied (3-way merge)`: fine.
   - `ALREADY IN VENDOR`: the new version already contains the change. Check it really is the same fix, then
     `set <id> status=upstreamed` and `deploy`.
   - `FAILED`: it no longer applies. **Nothing is deployed for that project, and the game runs the new stock
     version** (working, just without your changes). `--partial` deploys the migrations that still apply.
4. Repair each failed migration:
   ```
   wow-addon-patcher fix Questie <id>      # work/ = build up to just before it, with it merged in and conflict markers
   # resolve the markers under work/
   wow-addon-patcher capture Questie --source me   # rewrites that migration in place: same id, same position
   wow-addon-patcher deploy Questie
   ```
5. The author may fix the same bug differently, so the migration fails or still applies but is no longer needed.
   Read the new stock code (`git --git-dir=<store>/<project>/vendor.git diff vendor~1 vendor`), and if the fix is
   covered, mark yours `upstreamed`.
6. An update can also write through a linked folder, or replace the link with a plain folder. `sync` treats either as
   a new stock version, so check your linked repos are still clean.

`sync` on a project that is `built` says `up to date`. One that only needs a deploy is deployed. Any other state is
reported as `<state>: check by hand`.

## Your own addons and libraries

### Linked folders (`links`, `link`, `unlink`)
Develop your addon in its own repo and have the game load it through a link (a junction on Windows, which needs no
admin rights):
```json
"links": { "MyAddon": "C:/src/MyAddon" }
```
```
wow-addon-patcher link            # makes every missing link
wow-addon-patcher unlink MyAddon  # removes the link only; the repo is untouched
```
`link` never replaces a real folder in the way, and only re-points a link that goes elsewhere when given `--force`. A
linked folder can also be adopted and patched: migrations then show up as uncommitted changes in that repo. Keep that
repo on one branch, because switching branches reads as "changed in game".

### Embedded libraries (`repos`, `embeds`, `embed`)
If your addon loads a library you also develop, don't link the library's working tree into the addon. Embed a chosen
ref instead:
```json
"repos":  { "MyLib": { "path": "C:/src/MyLib", "ref": "main" } },
"embeds": { "MyAddon/Libs/MyLib-1.0": "MyLib:MyLib-1.0", "MyAddon/Libs/LibStub": "MyLib:Libs/LibStub" }
```
```
wow-addon-patcher embed                          # all embeds from their configured ref
wow-addon-patcher embed MyAddon --ref my-branch  # test a branch in-game, no checkout needed
wow-addon-patcher embed MyAddon                  # back to the configured ref
```
A good routine for a library change:
1. Commit it on a branch, `embed <addon> --ref <branch>`, `/reload`, test.
2. Merge it into the configured ref, then `embed`.
3. `status` now shows `built, copies outdated (deploy)` on every project whose migrations copy the library, so run
   `deploy` on those projects.

Then every copy in the game comes from the same commit.

If the copy lands inside your own addon's repo through a link, git-ignore it there. A copy edited by hand is never
overwritten unless you pass `--force`, and even then it is moved aside as `<name>.wap-old-<time>`.

### Test builds of an addon you release elsewhere
If your addon is installed by an addon manager (so the installed copy is a release), adopt it like any other addon. A
test build of unreleased work is then one migration on top of the release:
1. Drop the previous test build: `set <project> <id> status=dropped`.
2. `edit <project>`, then replace `work/<Folder>` with your working tree as your packager would ship it (ignored files
   out, version tokens filled in).
3. `capture --title "Test build <version>" --source me`, then `deploy`.
4. When the real release arrives, drop the test build and `sync`.

A small script in your workspace can do steps 1–3.

## Command reference
Projects can be named by key, by any of their folders, or by their upstream project id. With no project named, a
command applies to all projects.

| Command | Does |
|---|---|
| `status [project...]` | state of each project in the game; with no project named, also links and embeds |
| `list [project...]` | migrations with status, title, source, upstream, origin, number of files |
| `show <project> <migration>` | one migration file in full |
| `addons` | installed addons the vendor source knows, and which project manages each |
| `adopt <Folder> [--key k] [--doc d] [--repo r --stock ref [--patched ref --source s]]` | start managing an installed addon |
| `edit <project>` | build, then `work/` = the build |
| `capture <project> --title t --source s [--from-game] [--origin o] [--upstream u] [--copy "src -> dst"]... [--note n]... [--slug s]` | `work/` (or the game, with `--from-game`) → a new migration; after `fix`, rewrites that migration |
| `add <project> <diff> --title t --source s [--directory d] [-p N] [--keep-eol] [--origin o] [--upstream u]` | a diff made elsewhere → a migration |
| `fix <project> <migration>` | prepare `work/` to repair a migration that no longer applies |
| `set <project> <migration> key=value...` | change header fields: `status`, `upstream`, `note`, `title`, `copy` |
| `build [project...]` | rebuild and report each migration's outcome; doesn't touch the game |
| `deploy [project...] [--partial] [--force]` | build, then make the game hold it |
| `revert [project...]` | stock files back, copies removed |
| `sync [project...] [--partial]` | after an update: new vendor snapshot, re-apply, deploy |
| `link [folder...] [--force]` / `unlink <folder>...` | make / remove the config's linked folders |
| `embed [path...] [--ref r] [--force]` | write the config's embedded copies |
| `help` | usage of every command |

Global: `--config <file>`. Environment: `WAP_CONFIG`, `WAP_ADDONS`, `WAP_STORE`, `WAP_MANIFEST`, `WAP_SOURCE`, plus
whatever `sessionEnv` names (recorded as `# Session:`).

**Output**: one line per project or folder, `<name padded to 24> <message>`. The exit code is 1 if any line is an
`ERROR` or says `FAILED`, `INCOMPLETE` or `NOT deployed`; otherwise 0. An error in one project doesn't stop the others.

## Troubleshooting
| You see | Why | Do |
|---|---|---|
| `<project> is locked by another run (pid …)` | another command is writing that project (locks expire after 15 min or when that process is gone) | wait and run again |
| `… is "changed in game …": not deploying` | files in the game differ from every known build | `capture --from-game` to keep them, `deploy --force` to drop them |
| `no changes to capture` | `work/` (or the game) equals the build | nothing to do, or you edited the wrong folder (paths are AddOns-relative: `work/<Folder>/...`) |
| `has edits not captured yet` | a previous edit was never captured | capture it, or discard it (see above) |
| `this edit conflicts with a migration added since it started` | someone changed the same lines meanwhile | `edit` again from the current build and redo it |
| `the diff doesn't apply on the current build` | `add` with a diff made against other files | rebase the branch, check `--directory` / `-p`, or redo it with `edit` |
| a captured patch rewrites the whole file | the file's line endings were changed by your editor or a tool (e.g. `sed -i` in Git Bash turns CRLF into LF) | `set <id> status=dropped`, restore the line endings, capture again |
| `conflict markers left in work/` | `capture` after `fix` with unresolved markers | resolve them first |
| `vendor unknown` in `status` | the addon's `.toc` files have no `## Version` line | harmless while the vendor source (e.g. the CurseForge app) knows the addon: updates are recognised by its file id. An addon installed by hand *and* without versions can't be told apart from hand edits: after updating one, it shows as "changed in game", which `sync` leaves alone. That case isn't handled yet, so prefer managing addons the vendor source knows |
| `"<ref>" is not a commit, branch or tag` | a `repos` ref or `--ref` doesn't exist (branch renamed or deleted) | fix the ref in the config |
| `copy source missing: <path>` | a plain-path `# Copy:` source was moved | fix the path, or switch it to a `<repo>:<path>` source |

## Habits that save you trouble
- Run `status` first and last.
- `show` every migration you capture before deploying it. It should hold only the lines you meant to change.
- Keep the line endings files already have. Don't let a tool rewrite them.
- One migration per change, with a title that says what and why. Several small migrations survive updates better
  than one big one.
- Fixes worth sending upstream: develop them in a fork branch, `add` them with `--upstream`, and mark them
  `upstreamed` when the author ships them.
- Keep the store backed up and private.
- Keep per-addon notes (`docTemplate`) and log every capture, deploy and sync there: why, what, and how to undo it.
