A migration is a plain text file in `<store>/<project>/migrations/`: a header of `# Field: value` lines, a line
holding only `#`, then a `git diff` (binary-safe, with full blob ids so it can be merged 3-way later).

```
# Title: one line: what and why
# Source: who made it
# Session: id of the run that made it (from sessionEnv)
# Created: 2026-01-31
# Status: active | disabled | upstreamed | dropped
# Origin: where it was developed (a fork branch)
# Upstream: the pull request or issue
# Copy: libs/MyLib -> SomeAddon/Libs/MyLib                (repeatable; copied in at deploy, never part of the patch)
# Copy: MyLib:MyLib-1.0 -> SomeAddon/Libs/MyLib-1.0        (from a configured repo at its ref)
# Copy: MyLib@v1.2:LibStub.lua -> SomeAddon/Libs/LibStub.lua  (pinned to another commit, branch or tag)
# Notes: free text                                         (repeatable)
#
diff --git a/SomeAddon/Core.lua b/SomeAddon/Core.lua
...
```

- **Paths are relative to `Interface/AddOns`**, so one project can patch every folder of its package.
- **Order**: file names start with a UTC timestamp (`20260131T153042-<slug>.patch`); migrations apply in file-name
  order, and a new one always sorts last.
- **Status**: only `active` migrations are built. `disabled` = off for now; `upstreamed` = the addon's author shipped
  it; `dropped` = abandoned or superseded. Change it with `set`, then `deploy`.
- **Copy** sources: a path relative to the config's `root`, or `<repo>:<path>` / `<repo>@<ref>:<path>` for a repo in the
  config's `repos` (taken from the commit, never the working tree). Copies are removed again by `revert` and when their
  migration is no longer active.
- Change the header with `set` (`copy=` / `note=` add a line, `copy-=` / `note-=` remove one). Never edit the diff by
  hand: `fix` and `capture` rewrite it for you.

## Store layout
```
<store>/
  embeds.json           what each embedded copy holds (repo, ref, commit, digest)
  <project>/
    addon.json          upstream project (source, id, url), folders (main first), vendor version + history
    migrations/         the migration files
    vendor.git/         bare git repo: branch vendor = stock snapshots (one commit per version),
                        branch build = vendor + active migrations, refs/deployed = what the game holds
    work-<session>/     a session's scratch checkout for edit / fix (a git worktree of vendor.git);
                        work/ when there's no session id
    work-<session>.json what that checkout was prepared for (base commit, migration being repaired, session)
    build-state.json    the last build: head commit and each migration's outcome
    copies.json         which commit each repo-sourced copy holds
    copy-targets.json   the AddOns paths the last deploy copied in (removed again once no migration declares them)
    .lock               present while a command writes this project
```
The previous stock version is always one commit back on `vendor`, so this shows what an update changed:
```
git --git-dir=<store>/<project>/vendor.git diff vendor~1 vendor
```
