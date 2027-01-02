`status` with no arguments shows every project, then every configured link and embed. Each project line reads
`<state> | vendor <version> | <n> active of <m> migrations`, plus problems, links and copy refs when there are any.

| State | Meaning | What to do |
|---|---|---|
| `built` | the game holds exactly the build | nothing |
| `stock (no active migrations)` | game = stock, and nothing is active | nothing |
| `stock (deploy)` | game = stock, but migrations are active (after `revert`, or a fresh adopt with imported migrations) | `deploy` |
| `older build (deploy)` | game holds an earlier build (a migration was added or disabled since) | `deploy` |
| `built, copies missing (deploy)` | build is in place, but a `# Copy:` target is gone | `deploy` |
| `built, copies outdated (deploy)` | a repo-sourced copy's ref now points at other files | `deploy` |
| `new version (sync)` | the addon manager installed another version | `sync` |
| `changed in game (capture --from-game, or deploy --force)` | someone edited files in the game folder, or an addon without a version was updated by hand | keep the edits: `capture --from-game`; discard them: `deploy --force`; it's an update: `sync <project> --accept`; the addon's own app wrote it: [`ignore`](After-an-Addon-Update#files-an-addons-own-app-rewrites-ignore) |
| `test build (revert ends it)` | a [`testbuild`](Own-Addons-and-Libraries#test-builds-of-your-own-addon-testbuild) replaces the release; its version follows | nothing; `revert` when done |
| `test build, changed in game (…)` | someone edited the test build in the game folder | move the edits to the addon's repo, then `testbuild --force` or `revert --force` |
| `not installed` | none of the project's folders are in AddOns | reinstall, or leave it |

`| PROBLEMS: <ids> (run build <project>)` means the last build had a migration that failed or that the vendor already
contains. Run `build <project>` to see which.
