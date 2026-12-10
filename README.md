# wow-addon-patcher

Keep your changes to installed World of Warcraft addons as **ordered migrations on top of the stock files**, and
re-apply them after every addon update.

You fix a bug in someone else's addon, or make it talk to another addon. Then the addon manager installs a new
version and your change is gone. wow-addon-patcher records the stock files of each addon you patch, keeps each change
as a small patch file that says who made it and why, and puts stock + patches back into the game after an update. It
also tells you when the addon's author has shipped your fix.

- One **project** per patched addon, covering every folder its package installs.
- Each change is a **migration**: a patch file with a header (title, who made it, status, upstream PR). Migrations
  apply in creation order. Several people or tools can add them to the same addon without stepping on each other:
  an edit started on an older build is carried onto the current one (3-way merge), and refused only on a real clash.
- **After an update**, `sync` snapshots the new stock files and re-applies the migrations. One the author already
  shipped is flagged; one that no longer applies is left out and can be repaired in place with `fix`.
- The game's AddOns folder is only a **deployment target**: only files your migrations change are written, and hand
  edits there are detected rather than overwritten.
- Knows which project and file the **CurseForge app** installed for each folder (other addon managers can be added
  as vendor sources).

Requires Node.js 20+ and git. No dependencies.

**Guides:** [docs/cli.md](docs/cli.md) (using it by hand: concepts, `status` states, workflows, updates, troubleshooting)
and [docs/agents.md](docs/agents.md) (driving it from AI agents or scripts: ground rules, a step-by-step protocol,
reading results, working alongside other agents, and a block to paste into your agent instructions).

## Setup
```
git clone https://github.com/viceaperez/wow-addon-patcher
```
Create `wow-addon-patcher.json` in the folder you'll run it from (or any parent folder; or pass `--config`):
```json
{
  "addons": "C:/Program Files (x86)/World of Warcraft/_retail_/Interface/AddOns",
  "store": "addon-patches",
  "tocSuffixes": ["_Mainline"]
}
```
| Key | |
|---|---|
| `addons` | the client's `Interface/AddOns` folder |
| `store` | where projects are kept (default `addon-patches`). Keep it out of public repos: patches contain bits of the addons' code |
| `root` | base folder for the source side of `# Copy:` lines (default: the config's folder); a source written `<repo>:<path>` comes from `repos` instead |
| `tocSuffixes` | toc suffixes of your client, most specific first (`_Mainline`, `_Vanilla`, `_Cata`...); used to read the installed version |
| `vendorSource` | `{ "type": "curseforge", "manifest": "<path to AddonGameInstance.json>" }` (the default finds the CurseForge app's file on Windows), or `{ "type": "none" }` |
| `sessionEnv` | environment variables that identify who/what runs a command, recorded in each migration (default `["WAP_SESSION"]`) |
| `docTemplate` | optional notes file per project to remind you about, e.g. `"docs/{key}.md"` |
| `links` | optional addon folders to link into the game: `{ "MyAddon": "C:/src/MyAddon" }` (see [Linked folders](#linked-folders)) |
| `repos` | optional git repos to copy files from at a chosen ref: `{ "MyLib": { "path": "C:/src/MyLib", "ref": "main" } }` (see [Embedded copies](#embedded-copies)) |
| `embeds` | optional copies of a repo's files in AddOns: `{ "MyAddon/Libs/MyLib-1.0": "MyLib:MyLib-1.0" }`, or `{ "repo", "path", "ref" }` to pin one copy to another ref |

Environment overrides: `WAP_CONFIG`, `WAP_ADDONS`, `WAP_STORE`, `WAP_MANIFEST`, `WAP_SOURCE` (default `--source`).

Run it as `node <clone>/bin/wow-addon-patcher.js <command>` (or `npm link` in the clone for a `wow-addon-patcher`
command).

## Use
```
wow-addon-patcher adopt Questie                  # start managing an installed (stock) addon
wow-addon-patcher edit Questie                   # <store>/Questie/work/ = the current build
   ... edit work/Questie/... ...
wow-addon-patcher capture Questie --title "Don't error on nil quest" --source me
wow-addon-patcher deploy Questie                 # write it into the game
```
Quick loop: edit the file in the game folder, `/reload`, test, then `capture <project> --from-game --title ...`.

After an addon update:
```
wow-addon-patcher status                         # "new version (sync)"
wow-addon-patcher sync
```
- `ALREADY IN VENDOR`: the author shipped that change: `set <project> <migration> status=upstreamed`.
- `FAILED`: nothing is deployed for that addon (the game runs the new stock version). `fix <project> <migration>`
  puts it in `work/` with conflict markers; resolve them, `capture`, `deploy`. The migration keeps its place and id.

A fix developed in a fork of the addon (one branch per pull request) reaches your game as a migration:
```
git -c core.autocrlf=false diff upstream/main my-fix > my-fix.diff
wow-addon-patcher add Questie my-fix.diff --directory Questie --title "..." --source me --upstream <PR url>
```
`--directory` is the AddOns path the diff's paths are relative to. Line endings are matched to the addon's files
(a fork with `core.autocrlf=true` makes LF diffs of CRLF addons); `--keep-eol` applies the diff as it is.

An addon folder that is a junction or symlink to somewhere else (say, your own git repo of that addon) works too.
It's read where the link points (git on its own would record a repo behind a link as one "embedded repository"
entry), `status` shows `linked: <folder> -> <target>`, and `deploy` / `revert` write through the link, so migrations
show up as uncommitted changes in that repo's working tree. Files the linked repo ignores aren't part of the
snapshot. Keep that working tree on one branch: switching branches there reads as "changed in game". An addon manager update may
write through the link or replace it with a plain folder; either way `sync` treats it as a new stock version.

### Linked folders
Your own addons (or anything you develop outside the game) can live in their repos and be put into the game as links:
list them under `links` in the config, then
```
wow-addon-patcher link                           # makes every missing link (a junction on Windows: no admin rights)
wow-addon-patcher unlink MyAddon                 # removes the link; the folder it points to is kept
```
`link` never touches a real folder that is in the way (move it yourself), and re-points a link that goes somewhere
else only with `--force`. `unlink` only ever removes links. `status` (no project named) shows each configured link:
linked, not linked, linked elsewhere, a folder in the way, or target missing.

### Embedded copies
A library you develop in its own repo, loaded by an addon from its `Libs/` folder: point the game at a chosen commit,
branch or tag of it instead of whatever its working tree holds. List the repo under `repos` and each copy under
`embeds` (key: the AddOns path; value: `<repo>:<path in the repo>`), then
```
wow-addon-patcher embed                          # writes every embed from its configured ref
wow-addon-patcher embed MyAddon --ref my-branch  # every embed inside MyAddon/, from another ref for this run
```
Files come from the commit itself (`git cat-file --filters`, so line endings are what a checkout of that repo would
write), never from the working tree. The new copy is written next to the old one and swapped in. A branch ref follows
the branch: `status` says when it moved (only commits that change the embedded folder count), when a copy holds another
ref than the config, and when a copy was edited by hand. What was written is recorded in `<store>/embeds.json`. A
link in the way is replaced (the link only); a folder `embed` didn't make, or one edited since, is moved aside as
`<name>.wap-old-<time>`, and only with `--force`. If the copy lands inside your own addon's repo (through a link),
have that repo ignore it.

The same repos can feed migrations' `# Copy:` lines: a source written `<repo>:<path>` comes from the repo's configured
ref, and `<repo>@<ref>:<path>` pins one copy to another commit, branch or tag. `deploy` writes it from that commit,
never the working tree, and records what it wrote; `status` shows `copies from <repo> <ref> @ <commit>` and says
`built, copies outdated (deploy)` once the ref points at other files. So the library your addon loads and the copies
your patches put into other addons can all come from one chosen commit.

Already keep an addon's patches in git? `adopt <Folder> --repo <repo> --stock <ref> --patched <ref> --source me`
takes the stock files from one ref and turns each commit up to the other into a migration.

## Commands
| | |
|---|---|
| `status [project...]` | state in the game: built / stock / older build / new version / changed in game, plus failing migrations (no project named: also each link and embed) |
| `list [project...]` / `show <project> <migration>` | migrations with status, source, upstream / one in full |
| `adopt <Folder> [--key] [--doc] [--repo --stock [--patched --source]]` | start managing an installed addon |
| `edit <project>` | scratch checkout of the current build in `work/` |
| `capture <project> --title --source [--from-game] [--origin] [--upstream] [--copy "src -> dst"] [--note]` | edits → a new migration (or, after `fix`, the repaired one) |
| `add <project> <diff> --title --source [--directory] [-p N] [--keep-eol]` | a diff made elsewhere → a migration (line endings matched to the addon's files) |
| `fix <project> <migration>` | repair a migration that no longer applies |
| `set <project> <migration> status=... upstream=... note=...` | change a migration's header |
| `build [project...]` | rebuild and report, without touching the game |
| `deploy [project...] [--partial] [--force]` | put the build in the game |
| `revert [project...]` | put the stock files back |
| `sync [project...] [--partial]` | after an update: new stock snapshot, re-apply, deploy |
| `addons` | installed addons the vendor source knows, and which are managed |
| `link [folder...] [--force]` / `unlink <folder>...` | make the config's linked folders in AddOns / remove links |
| `embed [path...] [--ref <ref>] [--force]` | write the config's embedded copies (a repo's files at a ref); a folder name picks the embeds inside it |

Projects can be named by key, by any of their folders, or by their CurseForge project id. Commands that write take a
per-project lock.

## Migration files
```
# Title: one line: what and why
# Source: who made it
# Session: id of the run that made it (from sessionEnv)
# Created: 2026-01-31
# Status: active | disabled | upstreamed | dropped
# Origin: where it was developed (a fork branch)
# Upstream: the pull request or issue
# Copy: libs/MyLib -> SomeAddon/Libs/MyLib      (repeatable; copied in at deploy, never part of the patch)
# Copy: MyLib:MyLib-1.0 -> SomeAddon/Libs/MyLib-1.0   (from a configured repo at its ref; MyLib@<ref>:... pins one)
# Notes: free text                               (repeatable)
#
diff --git a/SomeAddon/Core.lua b/SomeAddon/Core.lua
...
```
Paths are relative to `Interface/AddOns`, so one project can patch all the folders of its package. File names start
with a UTC timestamp; a new migration always sorts last.

## Store layout
`<store>/<project>/`: `addon.json` (upstream project, folders, vendor version and history), `migrations/`,
`vendor.git` (a bare git repo: `vendor` = stock snapshots, `build` = vendor + active migrations, `refs/deployed` =
what the game holds), `work/` (scratch checkout).

## Development
`npm test` runs the suite against a generated fake install (no game or addon manager needed).
Layout: `src/git.js` (git adapter), `config.js`, `toc.js`, `migration.js` / `migration-set.js` (file format, ordering),
`project.js` (store), `builder.js`, `game.js` (state, deploy, revert), `vendor.js` (stock snapshots),
`work.js`, `patching.js`, `eol.js` (line endings), `links.js` (linked folders), `repos.js` / `embeds.js` (embedded copies), `sources/` (vendor sources), `commands/` (one module per group, each command
`{ name, usage, summary, run(ctx, args, opts) }`).

## License
MIT
