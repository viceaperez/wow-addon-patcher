# Changelog

## Unreleased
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
