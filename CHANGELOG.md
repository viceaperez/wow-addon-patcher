# Changelog

## v1.14 (2027-01-02)
- `watch` also notices updates the addon manager didn't make (an addon's own desktop app, a hand install), by the version
  in the `.toc` files.
- `ignore` in the config: files in AddOns that something else keeps rewriting, such as the data file of an addon's desktop
  app. They no longer make the addon read as "changed in game", and are never written over. `doctor` checks the list.
- `testbuild` works when `testBuilds` names a git worktree. The BigWigs packager refused those.

## v1.13 (2026-12-28)
- `watch`: keeps running and syncs each managed addon by itself after the CurseForge app updated it, once its files have
  stopped changing. Migrations that still apply go back into the game; one that doesn't, or a Lua syntax error, leaves that
  addon on stock and queues it. Writes `watch.log` in the store and runs the config's `notify` command. `--once` catches up
  and stops.
- `queue`: the updates `watch` couldn't finish, and why. `doctor` says whether `watch` runs and what is queued.
- Fix: two runs starting at the same moment could both get a project's lock.

## v1.12 (2026-12-25)
- `testbuild <addon>`: package your own addon's working tree with the [BigWigs packager](https://github.com/BigWigsMods/packager)
  (config: `packager`, `testBuilds`) and put it in the game in place of the release. It's a state of its own, not a
  migration: `revert` ends it, `sync` drops it once the next release is installed, and `deploy` and `capture --from-game`
  refuse while it's there. Works for an addon that was never released too. Versions get a `-test` suffix, and files git
  doesn't know yet, which the packager leaves out, are named.
- Fix: files with non-ASCII names were not deployed or reverted correctly.

## v1.11 (2026-12-25)
- Lua syntax check with [Elune](https://github.com/meorawr/elune), the Lua 5.1 that follows the game client's. Name its
  interpreter in the config (`elune`) and `deploy` and `sync` stop, with file and line, when a file your migrations
  changed doesn't compile; `--no-check` deploys anyway. `build` reports it and `capture` / `add` warn. A file the addon
  already ships broken doesn't count. `doctor` checks that Elune runs.
- Published on npm (`npm install -g wow-addon-patcher`). Releases publish through npm trusted publishing: no token
  is stored.

## v1.10 (2026-12-10)
- Fix: an edit saved with other line breaks (Git Bash `sed -i` and some editors write CRLF files as LF) was captured
  as a whole-file rewrite. `capture` now gives each edited file that was all CRLF or all LF its line endings back and
  says which (with `--from-game` it also writes them back to the game); mixed, new and binary files are left alone.
  `--keep-eol` records the edit as saved.
- `capture`, `add` and `doctor` (every active migration) warn about migrations that mostly rewrite line breaks.

## v1.9 (2026-12-10)
- `init --store-git`: make the store a git repo for backups, with a `.gitignore` that leaves out scratch checkouts,
  their state files and locks. `doctor` says whether the store is in a git repo (or in one that ignores it).

## v1.8 (2026-12-10)
- `adopt <Folder> --stock-zip <release.zip>`: take the stock files from the addon's release zip, so an install already
  patched by hand can be adopted, then `capture --from-game` turns those edits into a migration. Zips are read without
  dependencies (stored and deflated entries; unsafe paths refused).

## v1.7 (2026-12-10)
- `help <command>` (or `<command> --help`): what the command does in depth, its options, and the wiki page about it.
- Wiki: a Getting started walkthrough and a FAQ.

## v1.6 (2026-12-10)
- `diff <project> [<path>...]`: what the active migrations change in the stock files; `--update`: what the last addon
  update changed; `--game`: hand edits in the game since the last deploy; `--stat`: file names only.
- `history <project>`: the stock versions recorded and how much each update changed.

## v1.5 (2026-12-10)
- Fix: on/off flags (`--stat`, `--accept`, `--force`, `--partial`, `--from-game`, `--keep-eol`, `--json`, `--update`,
  `--game`) took the next word as their value, so `sync --accept Foo` or `deploy --force Foo` lost the project name
  and acted on every project or failed. They never take a value now.

## v1.4 (2026-12-10)
- `sync <project> --accept [--version <label>]`: take a "changed in game" folder as the new stock version, for updates
  the tool can't recognise (an addon installed by hand whose tocs carry no version), then re-apply and deploy. Only for
  projects named. A plain `sync` now suggests it for projects that changed in game.

## v1.3 (2026-12-10)
- `set ... copy-=<line, source or AddOns path>` and `note-=<text>` remove header lines; with `copy=` in the same call they
  replace a copy. A removal that matches nothing is an error.
- Fix: a copy whose `Copy` line was removed stayed in the game and made the addon read as "changed in game". `deploy`
  now records the copies it wrote (`copy-targets.json`) and removes the ones no migration declares any more.

## v1.2 (2026-12-10)
- Each session edits in its own scratch checkout, `work-<session>/` (session id from `sessionEnv`; `work/` without
  one), so agents editing the same addon no longer share files. An edit a session started in the shared `work/` before
  this is still captured by that session.
- `discard <project> [--force]`: remove your scratch checkout (`--force` also throws away edits not captured yet).
- `doctor` checks every checkout and names its session.

## v1.1 (2026-12-10)
- `--json` on every command: one JSON document (`command`, `ok` = exit code, `results` with `name`, `message`, `level`
  and structured fields: states, migrations and their outcomes, copies, doctor levels) instead of text lines, for
  agents and scripts.

## v1.0 (2026-12-10)
- `init`: finds your WoW clients (from the CurseForge app's list and the usual install folders), picks one or asks
  which, works out its toc suffix and writes `wow-addon-patcher.json`.
- `doctor`: checks Node, git, the config, the AddOns folder, toc suffixes, the vendor source, the store, every project
  (repo, migrations, locks, uncaptured edits, last build, state in the game), links, repos and embeds. Exit 1 only on errors.
- From here on, every feature or fix is its own release: v1.1, v1.2, ...
- The wiki's pages live in `wiki/` and are published by the `wiki` workflow on every merge to `main`, so
  documentation changes go through pull requests together with the code.

## v0.6 (2026-12-10)
First release. The version counts the commits that added features or fixes so far (six).

- First version: projects per patched addon, migrations, `adopt` (also from an existing git repo), `edit`, `capture`
  (also `--from-game`), `add`, `fix`, `set`, `build`, `deploy`, `revert`, `sync`, `status`, `list`, `show`, `addons`.
- CurseForge app vendor source.
- `add` matches a diff's line endings to the files it applies to, so an LF diff from a repo with
  `core.autocrlf=true` applies to an addon that ships CRLF files (and the other way round). `--keep-eol` turns it off.
- Addon folders that are a junction or symlink (e.g. to your own repo of the addon) can be managed: they're read
  where the link points, and deploys write through it. `status` shows the link.
- `link` / `unlink`: put folders that live elsewhere (your own addons' repos) into AddOns as links (junctions on
  Windows), listed under `links` in the config. Real folders are never removed or replaced, and neither are link
  targets; `status` shows each configured link's state.
- `embed`: copies of a repo's files at a chosen commit, branch or tag (`repos` + `embeds` in the config), e.g. a
  library your addon loads from `Libs/`, so the game never runs the library's working tree. `--ref` for one run;
  `status` shows each copy's ref and whether it moved, holds another ref or was edited by hand.
- Documentation in the GitHub wiki (concepts, setup, states, workflows, updates, own addons and libraries, command
  reference, troubleshooting, use from AI agents and scripts, development); the README keeps the why, the what and a
  minimal setup.
- `# Copy:` sources can name a configured repo: `<repo>:<path>` (its ref) or `<repo>@<ref>:<path>`. `deploy` copies
  from that commit instead of the working tree; `status` shows the ref each project's copies hold and says
  "copies outdated (deploy)" once it moves.
