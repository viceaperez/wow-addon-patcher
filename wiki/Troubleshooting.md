Start with `wow-addon-patcher doctor`: it checks the setup, every project, the links and the embeds in one go.

| You see | Why | Do |
|---|---|---|
| `<project> is locked by another run (pid …)` | another command is writing that project (locks expire after 15 min or when that process is gone) | wait and run again |
| `… is "changed in game …": not deploying` | files in the game differ from every known build | `capture --from-game` to keep them, `deploy --force` to drop them |
| `no changes to capture` | `work/` (or the game) equals the build | nothing to do, or you edited the wrong folder (paths are AddOns-relative: `work/<Folder>/...`) |
| `has edits not captured yet` | a previous edit in your checkout was never captured | capture it, or `discard <project> --force` |
| `no work checkout: run edit … first` | `capture` without `--from-game` in a session that never ran `edit` (each session has its own checkout) | `edit` first, or capture from the session that made the edit |
| `this edit conflicts with a migration added since it started` | someone changed the same lines meanwhile | `edit` again from the current build and redo it |
| `the diff doesn't apply on the current build` | `add` with a diff made against other files | rebase the branch, check `--directory` / `-p`, or redo it with `edit` |
| `kept the files' line endings (the edit had changed them): …` | your editor or a tool saved the file with other line breaks (e.g. `sed -i` in Git Bash turns CRLF into LF) | nothing: `capture` gave the files their line endings back, so the migration holds only your change |
| `WARN: … rewrites N lines of … that differ only in line breaks` (from `capture`, `add` or `doctor`) | a migration rewrites line endings: a file that was already mixed, `--keep-eol`, or a diff made that way | if that isn't intended: `set <id> status=dropped`, restore the line endings, capture again |
| `NOT deployed: Lua syntax error: <file>:<line>: …` | a migration makes that file fail to compile | `edit`, fix it, `capture`, `deploy` |
| `Elune can't run`, or `another Lua, not Elune` | the config's `elune` path is wrong | point it at Elune's `lua` interpreter, or remove the key |
| `conflict markers left in work/` | `capture` after `fix` with unresolved markers | resolve them first |
| `vendor unknown` in `status` | the addon's `.toc` files have no `## Version` line | harmless while the vendor source (e.g. the CurseForge app) knows the addon: updates are recognised by its file id. An addon installed by hand *and* without versions can't be told apart from hand edits: after updating one, it shows as "changed in game" and `sync` says `check by hand`. Then `sync <project> --accept [--version <label>]` (see [After an addon update](After-an-Addon-Update#an-update-the-tool-cant-recognise---accept)) |
| `"<ref>" is not a commit, branch or tag` | a `repos` ref or `--ref` doesn't exist (branch renamed or deleted) | fix the ref in the config |
| `copy source missing: <path>` | a plain-path `# Copy:` source was moved | fix the path, or switch it to a `<repo>:<path>` source |
