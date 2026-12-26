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

### Test builds of your own addon (`testbuild`)
Try unreleased work in the game as your release would ship it, with the
[BigWigs packager](https://github.com/BigWigsMods/packager): ignored files out, folders moved, version tokens filled in.
Clone the packager, then name its script and your addons' repos in the config:
```json
"packager": "C:/src/packager/release.sh",
"testBuilds": { "MyAddon": "C:/src/MyAddon" }
```
The name is the addon's main folder in AddOns.
```
wow-addon-patcher testbuild MyAddon   # package the working tree, put it in the game
wow-addon-patcher revert MyAddon      # end it: the release is back
```
- **Uncommitted edits are included.** Files git doesn't know yet are not (the packager skips them): the command names
  them, and `git add` is enough to include them.
- Nothing is uploaded, and no zip is made. Libraries listed as `externals` in `.pkgmeta` are fetched each time.
- The version in the `.toc` files gets a `-test` suffix, so the game shows which one is running.
- **It isn't a migration.** It replaces the whole addon, your patches to it included, and is never re-applied. Run
  `testbuild` again for the next one. After `revert`, `deploy` puts your migrations back.
- **When the next release is installed**, `sync` drops the test build and carries on as after any update.
- An addon you installed from a release must be adopted first, so there's something to go back to. An addon that was never
  released needs nothing: `revert` removes it, and once its first release is installed `sync` starts managing that.
- A linked folder is refused: the game already runs your repo there, and a test build would write into it.
- With `elune` set, all of the package's Lua is [checked](Setup#checking-lua-before-a-deploy-elune) first.

The packager needs bash 4.3 or later. On Windows the tool uses the Git Bash that comes with git; macOS ships an older
bash, so install a newer one.
