wow-addon-patcher was built to be driven by several agents at once (AI coding assistants, scripts, CI jobs), each
patching addons for its own task, alongside a person. This guide is the contract for such callers. Read
the [command-line pages](Home) for what each command does; this page says how to use them safely without a person watching every
step.

- [Why it suits agents](#why-it-suits-agents)
- [Ground rules](#ground-rules)
- [The protocol](#the-protocol)
- [Reading results](#reading-results)
- [Recipes](#recipes)
- [Working alongside other agents](#working-alongside-other-agents)
- [Mistakes agents have made](#mistakes-agents-have-made)
- [A block for your agent instructions](#a-block-for-your-agent-instructions)

## Why it suits agents
- **No prompts, ever.** Every command runs non-interactively, so it is safe in any shell, CI job or sandbox.
- **Everything is a file plus git**: migrations are plain patch files with a readable header. An agent can `show`
  them, read the diff and reason about it.
- **Attributed**: each migration records `Source` (who: `--source` or `WAP_SOURCE`) and `Session` (which run: the
  first environment variable named in the config's `sessionEnv` that is set). Point `sessionEnv` at your agent
  runtime's session id variable, so every change can be traced to the conversation that made it.
- **Safe by default**: it never overwrites hand edits in the game, never deletes a real folder it didn't make,
  never deploys a half-applied build unless told to (`--partial`), and per-project locks stop two runs from writing the
  same addon at once.
- **One exit code**: 1 if anything needs attention, 0 otherwise (see [Reading results](#reading-results)).

## Ground rules
1. **The tool is the only writer of the AddOns folder.** No copying files in, no editing files there and leaving them,
   no other script deploying a managed addon. If something can't be done with the tool, stop and ask the person.
   Don't work around it.
2. **Never edit the store by hand**: not `vendor.git` and its refs, not `addon.json`, not the migration files. `set`
   changes every header field, including adding and removing `Copy` and `Notes` lines (`copy-=`, `note-=`).
3. **Never delete or rewrite another source's migration.** Add your own, or `set ... status=disabled|dropped` with a
   `note=` saying why, after the person agrees.
4. **Ask first** before anything a person would want to know about:
   - `deploy --force`, which throws away edits in the game;
   - `revert`;
   - `embed --force`;
   - changing another source's migration;
   - adopting a new addon;
   - deploying while the game is running. Harmless, but the person must `/reload` to see it, so say so.
5. **One change, one migration**, with a title that says what and why. Don't bundle unrelated fixes. Small
   migrations survive addon updates; big ones conflict.
6. **Line endings are handled for you, but check.** `capture` gives each edited file back its own CRLF/LF, even when
   a tool rewrote them (`sed -i` under Git Bash turns CRLF into LF), and `capture`, `add` and `doctor` warn about a
   migration that still rewrites line breaks. Treat that warning as a reason to look before deploying.
7. **Nothing from the store goes public.** Patches contain other authors' code.

## The protocol
For every task that touches an addon:

**1. Orient (read-only)**
```
wow-addon-patcher status                 # all projects, links, embeds: is anything not "built"?
wow-addon-patcher list <project>         # what's already patched there, by whom, upstreamed or not
```
If the project's notes file exists (`docTemplate`), read it before changing anything. If the project isn't
`built` / `stock` and you didn't cause that, don't "fix" it silently. Someone may be mid-task (see
[Working alongside other agents](#working-alongside-other-agents)).

**2. Change** (pick one)
- Edit in `work/`:
  `edit <project>`, then change files under the checkout it prints (`<store>/<project>/work-<session>/<Folder>/`), then
  `capture <project> --title "..." --source "<you>"`.
- A diff from a fork branch:
  `add <project> <file.diff> --directory <Folder> --title "..." --source "<you>" [--upstream <url>]`.
- Edited in the game for a quick test:
  `capture <project> --from-game --title "..." --source "<you>"`, immediately after the edit.

**3. Verify before deploying**
```
wow-addon-patcher show <project> <new id>   # only the intended lines? no whole-file rewrite?
```
If the patch rewrites whole files, line endings changed: `set <project> <id> status=dropped note="line endings"`,
fix the file and capture again. With `elune` in the config, `capture` warns about Lua syntax
errors and `deploy` refuses them: fix the code, don't reach for `--no-check`. When the addon has unit tests, run them on
the files in `work/`.

**4. Deploy, then re-check**
```
wow-addon-patcher deploy <project>
wow-addon-patcher status <project>          # expect "built"
```

**5. Report and log.** Tell the person what changed, the migration id, whether it still needs an in-game check
(`/reload`), and how to undo it (`set <id> status=disabled` + `deploy`). If your setup keeps per-addon notes, log it
there. Commands that change a project end their message with a reminder naming the notes file when one is configured.

## Reading results
**Use `--json`.** Every command takes it and prints one JSON document instead of text lines:
```json
{ "command": "status", "ok": true, "results": [
  { "name": "Foo", "message": "built | vendor 1.2 | 1 active of 1 migrations", "level": "ok",
    "kind": "project", "state": "built", "vendor": "1.2", "active": 1, "total": 1, "problems": [], "links": {}, "copies": {} } ] }
```
- `ok` matches the exit code. Each result has `name`, `message` (the text line) and `level`: `ok`, `warn` (look at it:
  `ALREADY IN VENDOR`, `CONFLICTS`, a doctor warning) or `error`. Branch on `level` and the structured fields, never
  on the wording of `message`.
- Structured fields, by command: `status` → `kind` (`project`, `link`, `embed`), `state` and, for projects, `vendor`,
  `active`, `total`, `problems`, `links`, `copies`. `list` → `project`, `vendor`, `fileId`, `doc`, `migrations` (id,
  status, title, source, upstream, origin, copies, files). `show` → `header`, `patch`. `build`, `deploy`, `sync`,
  `capture` → `migrations` with each one's `outcome` (`applied`, `applied (3-way merge)`, `already in vendor`, `failed`,
  or the status of an inactive one) and `detail`. `doctor` → `level` per finding.
- Free text a command prints besides its results goes into a `text` array.

Without `--json`:
- Output is one line per project or folder: `<name padded to 24 chars> <message>`. Parse the first 24 columns as
  the name and treat the rest as free text. Don't match whole sentences: they may change. Match these markers:
  - `ERROR:`, `FAILED`, `INCOMPLETE`, `NOT deployed`: something needs attention (these also set exit code 1);
  - `ALREADY IN VENDOR`: the author shipped it; check, then `set status=upstreamed`;
  - `CONFLICTS in <files>` after `fix`: resolve the markers in `work/`, then `capture`;
  - `PROBLEMS:` in `status`: run `build <project>` to see the outcomes.
- An error in one project doesn't stop the others in the same run: read every line, not just the exit code.
- States from `status` are listed in [Status states](Status-States). The text in brackets is the next command to
  run: `(deploy)`, `(sync)`, `(capture --from-game, or deploy --force)`, `(embed)`, `(link)`.
- A lock error (`is locked by another run`) is transient: wait a little and retry. Don't delete `.lock` files: a lock
  whose process is gone, or older than 15 minutes, is taken over automatically.

## Recipes

### Fix an error report in someone else's addon
1. Find the managed project from the file in the stack trace: `status <Folder>` (a project can be named by any of its
   folders).
2. If the addon isn't managed yet: check `addons`, ask the person, then `adopt <Folder>`. Its installed copy must be
   stock; if it was hand-patched, see [Workflows](Workflows#start-managing-an-addon-adopt).
3. Protocol steps 2–5. Put the error text and its cause in `--note`, so the next agent understands the migration
   without your conversation.
4. If the fix should go upstream, develop it in a fork branch and bring it in with `add --upstream <PR url>`. Keep the
   upstream diff minimal. That makes it easy for the author to merge, and easy for `sync` to recognise as
   `ALREADY IN VENDOR` later.

### After the person updated their addons
`sync`, then for each project report one of four results:
- deployed;
- `ALREADY IN VENDOR`: verify that the shipped code covers the fix, then `set status=upstreamed` and `deploy`;
- `FAILED`: `fix <project> <id>`, resolve, `capture`, `deploy`;
- the author fixed it differently: the migration fails or is now redundant, so read
  `diff <project> --update [<file>]`, then set it `upstreamed` or `dropped`.

Until a failed migration is repaired, that addon runs stock. Say so.

### Test a library branch in the game
With `repos` / `embeds` configured: `embed <addon> --ref <branch>`, ask the person to `/reload` and test, then
`embed <addon>` to go back to the configured ref. Never check out branches in the library's repo to test: with
embeds, the game doesn't read its working tree.

When the change is merged into the configured ref, `status` shows `built, copies outdated (deploy)` on each project
whose migrations copy the library. `deploy` them, so every copy comes from that commit.

### A migration that needs a library or file the addon doesn't ship
Use `--copy "<repo>:<path> -> <Addon>/<path>"` (a repo from the config, at its ref), not a working-tree path. The
game then never runs uncommitted work, and `status` can tell when the copy is outdated.

### Test an unreleased build of the person's own released addon
`testbuild <addon>`, ask the person to `/reload` (or restart the game when files were added) and test, then
`revert <addon>`. Look for `left out` in the output: those files need a `git add` in the addon's repo. Make changes in
that repo, never in the game folder, and never record a test build as a migration.

### Repair what `watch` couldn't
Where `watch` runs, don't `sync` after updates yourself: look at `queue`. For each entry, follow
[After an addon update](After-an-Addon-Update) from the repair step on. Never start a second `watch`.

## Working alongside other agents
- **Locks** cover one project for the length of one command. They don't cover a whole edit-capture session.
  Another agent can capture between your `edit` and `capture`; the tool then carries your edit onto the new build
  and tells you (`the build moved since this edit started`). Only a real clash on the same lines is refused: run
  `edit` again and redo the change.
- **Each session edits in its own checkout** (`work-<session>/`), as long as the config's `sessionEnv` names your
  runtime's session variable, so agents don't share scratch files. Without a session id everyone shares `work/`: set
  one. `discard <project>` only ever removes your own checkout. `doctor` lists every checkout with edits not captured
  yet and the session it belongs to.
- **"changed in game"** that you didn't cause means someone is in the middle of the quick loop. Don't `deploy --force`
  over it: ask, or wait for their `capture --from-game`.
- **Use one `--source` name per agent or task**, the same every time, so `list` stays readable, e.g.
  `"Error fixing agent"` or `"Tooltip integration chat"`.
- **Pass work to the person, not straight to another agent**, when it touches a migration someone else owns.

## Mistakes agents have made
These come from real multi-agent use:
- **Whole-file patches from line-ending rewrites.** `sed -i` under Git Bash turned a CRLF file into LF, and the
  capture became a whole-file diff. It had to be dropped and captured again. Since v1.10 `capture` restores the
  line endings itself, and `doctor` flags any active migration that rewrites them.
- **LF diffs from a fork onto CRLF addons.** A repo with `core.autocrlf=true` gave LF diffs. `add` now matches line
  endings itself, but `capture` takes files exactly as they are.
- **Copying a library from a working tree.** Copy lines pointing at a repo's working tree shipped whatever branch was
  checked out, including unfinished work. Use `<repo>:<path>` sources and embeds.
- **Adopting an already-patched install.** The patch became part of "stock" and vanished from the migration list.
  Use `adopt <Folder> --stock-zip <release zip>` (or restore the stock files first), then `capture --from-game`.
- **Leaving a quick-loop edit uncaptured.** The project stayed "changed in game", and every deploy of it was refused
  until the edit was captured.
- **Marking `upstreamed` on trust.** The author's version of a fix can differ: it covers the bug but not an edge case,
  or it adds behaviour. Read the new stock code before retiring a migration.
- **Testing a library by switching branches in its repo**, while the game loaded that repo through a link. Any
  half-finished edit went live at the next `/reload`. Use `embed --ref`.

## A block for your agent instructions
Paste this into your workspace's agent instructions (`AGENTS.md`, `CLAUDE.md` or similar), filling in the parts in
angle brackets:

```markdown
## Addon patches
- Every change to an installed WoW addon, and every deploy into `<AddOns path>`, goes through wow-addon-patcher:
  `<command>` (config: `<path to wow-addon-patcher.json>`). Nothing else writes into the AddOns folder.
  If a task can't be done with it, stop and ask.
- Flow: `status` → `list <project>` → `edit` → change files under the checkout `edit` prints →
  `capture <project> --title "<what and why>" --source "<this agent's name>"` → `show <project> <id>` (only the intended
  lines) → `deploy <project>` → `status <project>` (expect "built").
  Quick loop: edit in the game folder, `/reload`, then `capture --from-game` right away.
- After addon updates: `sync`; `FAILED` → `fix`, resolve, `capture`, `deploy`; `ALREADY IN VENDOR` → verify, then
  `set <id> status=upstreamed`.
- Never edit the store by hand, never delete another source's migration, heed line-ending warnings. Ask before
  `deploy --force`, `revert`, `embed --force`, or adopting an addon.
- Log every capture, deploy and sync in `<notes path>/<Addon>.md`.
```
