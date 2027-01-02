## Running the tests
```
npm test
```
The suite (`node:test`, no dependencies) runs every command against a generated fake install: a fake AddOns folder,
a fake CurseForge manifest and throwaway git repos. No game or addon manager is needed. CI runs it on Linux, Windows and
macOS with Node 20 and 22. The Lua check's tests use a stand-in for Elune; set `WAP_TEST_ELUNE` to Elune's interpreter to run
them against the real one, as one CI job does. Likewise
`WAP_TEST_PACKAGER` names the real BigWigs `release.sh` for the test builds' tests; CI runs those on Linux and Windows. On Windows the tests use real junctions.

## Layout
| Module | Role |
|---|---|
| `bin/wow-addon-patcher.js` | entry point |
| `src/cli.js` | argument parsing, help, exit code |
| `src/context.js` | wires the config to the services commands use (built lazily) |
| `src/config.js` | finds, reads and validates `wow-addon-patcher.json` |
| `src/git.js` | the only place that runs git (throwaway indexes, `mktree`, 3-way apply) |
| `src/project.js` | a project in the store: `addon.json`, state files, the lock; `ProjectStore` finds projects |
| `src/migration.js`, `src/migration-set.js` | the migration file format; ordering, lookup, creation |
| `src/builder.js` | vendor + active migrations → `build`, with each migration's outcome |
| `src/patching.js`, `src/work.js` | capturing edits from `work/` or the game; the scratch worktree |
| `src/game.js` | the AddOns folder: its state, deploy, revert, copies |
| `src/vendor.js`, `src/toc.js`, `src/sources/` | stock snapshots; reading installed versions; vendor sources (CurseForge app, none) |
| `src/zip.js` | reading release zips (`adopt --stock-zip`) |
| `src/eol.js` | matching a diff's line endings to the addon's files |
| `src/lua.js` | the Lua syntax check with Elune |
| `src/watcher.js`, `src/watch-state.js`, `src/queue.js` | `watch`: noticing updates (by file id or version) and syncing them; whether it runs; what it couldn't finish |
| `src/packager.js` | test builds: running the BigWigs packager |
| `src/links.js` | linked folders |
| `src/repos.js`, `src/embeds.js` | repos at a ref; embedded copies |
| `src/discover.js` | finding WoW clients and guessing toc suffixes (`init`) |
| `src/doctor.js` | the health checks (`doctor`), one function each |
| `src/commands/` | one module per group of commands |

## Adding things
- **A command**: an object `{ name, usage, summary, run(ctx, args, opts) }` in a module under `src/commands/`, listed
  in `src/commands/index.js`. Report results with `ctx.report(name, message, data)`; `data` holds the structured fields `--json` adds to the
  result (text output ignores them), and `ctx.attach(name, data)` adds fields to the next result about `name`. A message that starts with `ERROR` or
  contains `FAILED`, `INCOMPLETE` or `NOT deployed` sets exit code 1. Commands that write wrap each project in
  `ctx.each(...)`, which takes the project lock and keeps one project's error from stopping the others.
- **A vendor source** (another addon manager): a class in `src/sources/` with `name`, `list()` → `[{ projectId,
  folders, fileId, fileName, fileDate, ... }]` and `byFolder(folder)`, registered in `src/sources/index.js`.
- **A config key**: read and validate it in `config.js`, and expose any service built from it in `context.js`.

## Rules for changes
- Nothing specific to one person's setup goes in the repo: game paths, client names and addon code belong in the
  user's config and store. Tests use generated fixtures only.
- Byte-exact handling of addon files: the vendor repos use `core.autocrlf=false`; never normalise line endings.
- Every change comes with a test in `test/`, and `npm test` must pass on Windows and Linux.
- Update the documentation (the `wiki/` folder; it is published to this wiki on merge) and `CHANGELOG.md` in the
  same change. Don't edit the wiki on GitHub: the next publish overwrites it.

## Releasing
Versions are `X.Y`: each feature or fix is its own release (`Y + 1`); docs-only changes don't bump the version.
1. In the change's pull request: set `version` in `package.json` to `X.Y.0` and add a `## vX.Y (date)` section at the top
   of `CHANGELOG.md`.
2. After merging: tag `vX.Y` on `main`, push the tag, and publish a GitHub release from that section of the changelog.
3. The `publish` workflow then runs the tests, checks the tag matches `package.json`, and publishes to npm with
   provenance through **trusted publishing**: the package's settings on npmjs.com trust this repo's `publish.yml`, so
   no npm token is stored anywhere. It can also be run by hand (Actions → publish), which publishes the current
   version if npm doesn't have it yet. Renaming or moving the workflow file means updating the trusted publisher on
   npmjs.com too.
