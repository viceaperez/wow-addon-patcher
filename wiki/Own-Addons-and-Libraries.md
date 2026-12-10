### Linked folders (`links`, `link`, `unlink`)
Develop your addon in its own repo and have the game load it through a link (a junction on Windows, which needs no
admin rights):
```json
"links": { "MyAddon": "C:/src/MyAddon" }
```
```
wow-addon-patcher link            # makes every missing link
wow-addon-patcher unlink MyAddon  # removes the link only; the repo is untouched
```
`link` never replaces a real folder in the way, and only re-points a link that goes elsewhere when given `--force`. A
linked folder can also be adopted and patched: migrations then show up as uncommitted changes in that repo. Keep that
repo on one branch, because switching branches reads as "changed in game".

### Embedded libraries (`repos`, `embeds`, `embed`)
If your addon loads a library you also develop, don't link the library's working tree into the addon. Embed a chosen
ref instead:
```json
"repos":  { "MyLib": { "path": "C:/src/MyLib", "ref": "main" } },
"embeds": { "MyAddon/Libs/MyLib-1.0": "MyLib:MyLib-1.0", "MyAddon/Libs/LibStub": "MyLib:Libs/LibStub" }
```
```
wow-addon-patcher embed                          # all embeds from their configured ref
wow-addon-patcher embed MyAddon --ref my-branch  # test a branch in-game, no checkout needed
wow-addon-patcher embed MyAddon                  # back to the configured ref
```
A good routine for a library change:
1. Commit it on a branch, `embed <addon> --ref <branch>`, `/reload`, test.
2. Merge it into the configured ref, then `embed`.
3. `status` now shows `built, copies outdated (deploy)` on every project whose migrations copy the library, so run
   `deploy` on those projects.

Then every copy in the game comes from the same commit.

If the copy lands inside your own addon's repo through a link, git-ignore it there. A copy edited by hand is never
overwritten unless you pass `--force`, and even then it is moved aside as `<name>.wap-old-<time>`.

### Test builds of an addon you release elsewhere
If your addon is installed by an addon manager (so the installed copy is a release), adopt it like any other addon. A
test build of unreleased work is then one migration on top of the release:
1. Drop the previous test build: `set <project> <id> status=dropped`.
2. `edit <project>`, then replace `work/<Folder>` with your working tree as your packager would ship it (ignored files
   out, version tokens filled in).
3. `capture --title "Test build <version>" --source me`, then `deploy`.
4. When the real release arrives, drop the test build and `sync`.

A small script in your workspace can do steps 1–3.
