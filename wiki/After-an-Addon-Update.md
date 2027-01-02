With the game closed:
1. Before you update, `status` should show every project as `built` (or stock). Fix anything else first, so you
   know any later difference comes from the update.
2. Let the addon manager update.
3. `wow-addon-patcher sync`. For each project in `new version (sync)` it records the new stock files (and any folders
   the package gained or lost), re-applies every active migration and deploys. Per migration you see one of:
   - `applied`, or `applied (3-way merge)`: fine.
   - `ALREADY IN VENDOR`: the new version already contains the change. Check it really is the same fix, then
     `set <id> status=upstreamed` and `deploy`.
   - `FAILED`: it no longer applies. **Nothing is deployed for that project, and the game runs the new stock
     version** (working, just without your changes). `--partial` deploys the migrations that still apply.
4. Repair each failed migration:
   ```
   wow-addon-patcher fix Questie <id>      # work/ = build up to just before it, with it merged in and conflict markers
   # resolve the markers under work/
   wow-addon-patcher capture Questie --source me   # rewrites that migration in place: same id, same position
   wow-addon-patcher deploy Questie
   ```
5. The author may fix the same bug differently, so the migration fails or still applies but is no longer needed.
   Read what the update changed (`diff <project> --update`, or `--stat` for the file list), and if the fix is
   covered, mark yours `upstreamed`.
6. An update can also write through a linked folder, or replace the link with a plain folder. `sync` treats either as
   a new stock version, so check your linked repos are still clean.

`sync` on a project that is `built` says `up to date`. One that only needs a deploy is deployed. Any other state is
reported as `<state>: check by hand`.

### An update the tool can't recognise (`--accept`)
An update is recognised by the addon manager's file id, or else by the versions in the `.toc` files. An addon
installed by hand whose tocs carry no `## Version` has neither, so after updating it the folder just reads as
"changed in game", and `sync` says `check by hand`. If what changed really is the update:
```
wow-addon-patcher sync Foo --accept --version 2.0      # take the game's files as the new stock, label it 2.0
```
This records what the game holds as the new stock version, then re-applies the migrations and deploys, like any
sync. `--version` is optional (the label otherwise stays `unknown`). `--accept` only works on projects you name, and
only on ones that are "changed in game". **Anything else changed in that folder becomes "stock" too**: if you also
edited files there by hand, `capture --from-game` them first.

### Letting it happen by itself (`watch`)
`watch` does the routine above for you, unattended. It needs the CurseForge app as the vendor source.
```
wow-addon-patcher watch          # keeps running
wow-addon-patcher watch --once   # deal with the updates there are, then stop
wow-addon-patcher queue          # what it couldn't finish
```
- Every 10 seconds (`--interval`) it looks at the app's list of installed addons and at the versions in their `.toc`
  files. When a managed addon has another file, or another version because something else updated it (an addon's own
  desktop app, or you by hand), it waits until all its folders are there and nothing in them has changed for 60 seconds (`--settle`), so a half-installed
  update is never recorded as stock. Updates made while it wasn't running are found when it starts.
- Then it runs `sync` on that addon. **What still applies goes into the game without asking.**
- When a migration no longer applies, or a changed file has a Lua syntax error, the addon stays on the new stock version
  and goes into the queue with the reason. Repair it as above; it leaves the queue once it's built again. A migration
  the author has shipped is queued too, to be checked and marked `upstreamed`.
- Only a new file from the addon manager or a new version counts. Hand edits, test builds without a new release, and
  linked folders whose version you changed are left alone. So is an addon that something other than the addon manager
  reinstalled with the version it had: run `sync` for that. An addon you put back to stock with `revert` gets its migrations again with its next update; set
  them to `disabled` to prevent that.
- A project another run is using is tried again until it's free.
- A migration can apply cleanly and still be wrong for the author's new code. The message names the ones that had to be
  merged: test those.

It writes `<store>/watch.log`. To be told about each round, set `notify` in the config to a command; it gets a title and
a text as its last two arguments:
```json
"notify": ["powershell", "-NoProfile", "-File", "C:/tools/toast.ps1"]
```
To have it always running on Windows, make a scheduled task that starts it when you sign in, for example with
`conhost.exe --headless node <path to wow-addon-patcher.js> watch --config <config file>` as its action. `doctor` warns when
it has been used here but isn't running.

### Files an addon's own app rewrites (`ignore`)
Some addons come with a desktop app that keeps writing data into the addon's folder. Every refresh would read as
"changed in game", and `deploy` would refuse. Name such files in the config, as paths in AddOns:
```json
"ignore": ["SomeAddon/AppData.lua"]
```
What the game holds there is no longer looked at, written over (not even by `deploy --force` or `revert`) or recorded.
A file one of your migrations changes can't be ignored; `doctor` says so. List only files whose contents are data: the
tool won't tell you when an update changes them.
