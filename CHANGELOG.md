# Changelog

## 0.1.0 (unreleased)
- First version: projects per patched addon, migrations, `adopt` (also from an existing git repo), `edit`, `capture`
  (also `--from-game`), `add`, `fix`, `set`, `build`, `deploy`, `revert`, `sync`, `status`, `list`, `show`, `addons`.
- CurseForge app vendor source.
- `add` matches a diff's line endings to the files it applies to, so an LF diff from a repo with
  `core.autocrlf=true` applies to an addon that ships CRLF files (and the other way round). `--keep-eol` turns it off.
