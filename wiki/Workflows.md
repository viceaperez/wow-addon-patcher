### Start managing an addon (`adopt`)
```
wow-addon-patcher adopt Questie
```
This snapshots the installed folders as the vendor version. **The installed copy must be stock**: if you already
hand-patched it, the patch would be swallowed into "stock". In that case:
- Easiest: get the release zip of the version you have installed (the addon's download page lists every file), then
  ```
  wow-addon-patcher adopt Questie --stock-zip Questie-12.18.0.zip
  wow-addon-patcher capture Questie --from-game --title "My old hand patch" --source me
  ```
  The stock files come from the zip, byte for byte. `adopt` then says the game differs from them, and `capture
  --from-game` turns your edits into the first migration.
- Or restore the stock files first (reinstall, or copy them from a backup), `adopt`, then put your edited files back
  and `capture --from-game`.
- Or, if your patches already live in git: `adopt Questie --repo <repo> --stock <ref> [--patched <ref> --source me]`.
  The main folder's stock files come from `--stock`, and each commit up to `--patched` becomes a migration. The other
  folders of the package are taken from the game as installed.

`--key <name>` gives the project another name; `--doc <path>` points it at its own notes file.

### Change an addon (edit, capture, deploy)
```
wow-addon-patcher edit Questie            # your scratch checkout = the current build (it prints where)
# ... edit files under <store>/Questie/work-<session>/Questie/... (or work/Questie/...) ...
wow-addon-patcher capture Questie --title "Don't error on a nil quest id" --source me
wow-addon-patcher show Questie <id>       # check the patch holds only the lines you meant
wow-addon-patcher diff Questie            # everything the active migrations change, together
wow-addon-patcher deploy Questie
```
- `--title` is one line: what and why. `--source` says who made the change (a person, a tool, a chat). Set
  `WAP_SOURCE` to skip typing it.
- Optional headers: `--origin` (where it was developed, e.g. a fork branch), `--upstream` (PR or issue URL),
  `--note` (repeatable), `--copy "src -> dst"` (repeatable, see below), `--slug` (file name part).
- **Line endings**: a file that was all CRLF (or all LF) keeps them, even if your editor or a tool saved it otherwise;
  `capture` says which files it fixed (and with `--from-game` writes them back to the game). Files that were
  already mixed are left as they are. `--keep-eol` records the edit exactly as saved. If a migration still rewrites
  many lines that differ only in line breaks, `capture` (and `add`, and `doctor` for every active migration) warns.
- If another migration landed while you were editing, `capture` carries your edit onto the new build (3-way merge)
  and says so. It refuses only on a real clash. Then start again from the current build: `edit`, redo, `capture`.
- **Where you edit**: each session has its own scratch checkout, `<store>/<project>/work-<session>/`, where the session
  id comes from the config's `sessionEnv` (e.g. your agent runtime's session variable). Without a session id it is
  `<store>/<project>/work/`. So two agents (or terminals with different ids) can edit the same addon at once.
- `edit` refuses while your checkout holds edits that were never captured. Capture them, or throw them away with
  `discard <project> --force`. `discard <project>` without `--force` removes a checkout that has nothing pending.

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
Also `upstream=<url>`, `title=<text>`, `note=<text>` (adds a note), `copy=<src -> dst>` (adds a copy line), and
`note-=<text>` / `copy-=<line, source or AddOns path>` to remove one. Pairs apply in order, so this replaces a copy:
```
wow-addon-patcher set Questie <id> "copy-=Questie/Libs/MyLib" "copy=MyLib:MyLib-1.0 -> Questie/Libs/MyLib"
wow-addon-patcher deploy Questie        # the old copy is removed, the new one written
```
A `copy-=` or `note-=` that matches nothing is an error, and nothing is saved. Never delete a migration file of
someone else's: drop it, so the history stays.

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
