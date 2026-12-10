A first run, start to finish, with the output you should see. It patches one installed addon, here called `Foo`
(its package installs two folders, `Foo` and `Foo_Data`), then survives an update of it. Use any addon you have:
one you can open and read, ideally one that the CurseForge app installed. Close the game first, or `/reload` after
each deploy.

## 1. Set up
```
git clone https://github.com/viceaperez/wow-addon-patcher
cd my-wow-work                                   # any folder: the config and the store will live here
node ../wow-addon-patcher/bin/wow-addon-patcher.js init
node ../wow-addon-patcher/bin/wow-addon-patcher.js doctor
```
`init` prints which client it picked and why. `doctor` should end with `0 errors`. If init found several clients,
run it again with `--client <_name_>`. Details: [Setup](Setup).

The rest of this page writes `wow-addon-patcher` for `node ../wow-addon-patcher/bin/wow-addon-patcher.js` (run
`npm link` in the clone to get that command for real).

## 2. Pick an addon and adopt it
```
$ wow-addon-patcher addons
Foo                      4242     Foo-1.0.0.zip

$ wow-addon-patcher adopt Foo
Foo                      adopted (CurseForge 4242, vendor 1.0.0, folders Foo, Foo_Data); game: stock (no active migrations)
```
`adopt` records the files exactly as installed: that's the **stock** version. Adopt an addon only while its
installed copy is untouched; see [Workflows](Workflows#start-managing-an-addon-adopt) if it isn't.

## 3. Change it
```
$ wow-addon-patcher edit Foo
Foo                      edit in <your folder>/addon-patches/Foo/work (paths are AddOns-relative), then: capture Foo --title ... --source ...
```
In the folder `edit` printed (`work/`, or `work-<session>/` when your environment sets a session id), open
`Foo/Core.lua`, the same path as under `Interface/AddOns`. Change a line and save, keeping the file's line endings.
Then:
```
$ wow-addon-patcher capture Foo --title "Fix the off-by-one in core12" --source me
Foo                      20261210T161905-fix-the-off-by-one-in-core12: applied; deploy Foo to put it in the game

$ wow-addon-patcher show Foo off-by-one          # the migration: a header and a patch with just your line
$ wow-addon-patcher deploy Foo
Foo                      deployed (1 files)

$ wow-addon-patcher status
Foo                      built | vendor 1.0.0 | 1 active of 1 migrations
```
Your change is now a **migration**, a file in `addon-patches/Foo/migrations/`, and the game holds stock + migration
(**built**). `/reload` in game to see it.

Faster while testing: edit the file in the game folder itself, `/reload`, and when it works,
`capture Foo --from-game --title "..." --source me`.

## 4. The addon gets updated
Let the CurseForge app update `Foo`. The update overwrites your change in the game, and the tool notices:
```
$ wow-addon-patcher status
Foo                      new version (sync) | vendor 1.0.0 | 1 active of 1 migrations

$ wow-addon-patcher sync
  Foo: 20261210T161905-fix-the-off-by-one-in-core12  applied
Foo                      vendor 1.1.0 recorded, migrations re-applied, deployed
```
Your change is back, on top of the new version. Two other outcomes are possible:
- **`ALREADY IN VENDOR`**: the author shipped your fix. Check it, then
  `set Foo off-by-one status=upstreamed` and `deploy Foo`.
- **`FAILED`**: the update changed the same lines. That addon runs stock (working, without your change) until you
  repair it: `fix Foo off-by-one`, resolve the conflict markers, `capture Foo --source me`, `deploy Foo`.
  See [After an addon update](After-an-Addon-Update).

## 5. Where to go next
- `wow-addon-patcher help <command>` explains any command. `diff Foo` shows everything your migrations change,
  `history Foo` the versions you've had.
- [Workflows](Workflows): fixes from a fork, switching a migration off, copying files in, undo.
- [Your own addons and libraries](Own-Addons-and-Libraries), if you develop addons.
- [Using with AI agents and scripts](Using-with-AI-Agents), if something other than you will run it.
