Projects can be named by key, by any of their folders, or by their upstream project id. With no project named, a
command applies to all projects.

| Command | Does |
|---|---|
| `init [--client <_name_> \| --addons <dir>] [--root <WoW folder>] [--store <dir>] [--store-git] [--force]` | find your WoW client and write `wow-addon-patcher.json` (see [Setup](Setup)) |
| `doctor` | check the setup; exit 1 only on errors (see [Setup](Setup#checking-a-setup-doctor)) |
| `status [project...]` | state of each project in the game; with no project named, also links and embeds |
| `list [project...]` | migrations with status, title, source, upstream, origin, number of files |
| `show <project> <migration>` | one migration file in full |
| `diff <project> [<AddOns path>...] [--update \| --game] [--stat]` | what the active migrations change in the stock files; `--update`: what the last addon update changed; `--game`: what differs in the game from the last deploy (hand edits); `--stat`: file names only |
| `history <project>...` | the stock versions recorded (date, version, file id) and how much each update changed |
| `addons` | installed addons the vendor source knows, and which project manages each |
| `adopt <Folder> [--key k] [--doc d] [--repo r --stock ref [--patched ref --source s] \| --stock-zip <release.zip>]` | start managing an installed addon; stock from the game, a git ref, or the release zip |
| `edit <project>` | build, then your scratch checkout (`work-<session>/`, or `work/` without a session id) = the build |
| `capture <project> --title t --source s [--from-game] [--keep-eol] [--origin o] [--upstream u] [--copy "src -> dst"]... [--note n]... [--slug s]` | `work/` (or the game, with `--from-game`) → a new migration; after `fix`, rewrites that migration |
| `add <project> <diff> --title t --source s [--directory d] [-p N] [--keep-eol] [--origin o] [--upstream u]` | a diff made elsewhere → a migration |
| `fix <project> <migration>` | prepare your scratch checkout to repair a migration that no longer applies |
| `discard <project> [--force]` | remove your scratch checkout; `--force` also throws away edits not captured yet |
| `set <project> <migration> key=value...` | change header fields: `status`, `upstream`, `title`; `note=` / `copy=` add a line, `note-=` / `copy-=` remove one |
| `build [project...]` | rebuild and report each migration's outcome; doesn't touch the game |
| `deploy [project...] [--partial] [--force] [--no-check]` | build, [check the Lua](Setup#checking-lua-before-a-deploy-elune), then make the game hold it; `--no-check` skips the check |
| `watch [--once] [--settle <s>] [--interval <s>]` | keep running, and `sync` each addon by itself after the addon manager updates it (see [Letting it happen by itself](After-an-Addon-Update#letting-it-happen-by-itself-watch)) |
| `queue` | the updates `watch` couldn't finish, and why |
| `testbuild <addon>... [--force] [--no-check]` | package your own addon's working tree and put it in the game until `revert` or its next release (see [Test builds](Own-Addons-and-Libraries#test-builds-of-your-own-addon-testbuild)) |
| `revert [project...] [--force]` | stock files back, copies removed; ends a test build (`--force`: even one edited by hand in the game) |
| `sync [project...] [--partial] [--accept [--version <label>]] [--no-check]` | after an update: new vendor snapshot, re-apply, deploy; `--accept` (named projects only) takes a "changed in game" folder as the new stock version |
| `link [folder...] [--force]` / `unlink <folder>...` | make / remove the config's linked folders |
| `embed [path...] [--ref r] [--force]` | write the config's embedded copies |
| `help [command]` / `<command> --help` | every command's usage; with a command, its details and its wiki page |

Global: `--config <file>`, `--json` (one JSON document instead of text: see
[Using with AI agents](Using-with-AI-Agents#reading-results)). Environment: `WAP_CONFIG`, `WAP_ADDONS`, `WAP_STORE`, `WAP_MANIFEST`, `WAP_ELUNE`, `WAP_SOURCE`, plus
whatever `sessionEnv` names (recorded as `# Session:`).

**Output**: one line per project or folder, `<name padded to 24> <message>`. The exit code is 1 if any line is an
`ERROR` or says `FAILED`, `INCOMPLETE` or `NOT deployed`; otherwise 0. An error in one project doesn't stop the others.
