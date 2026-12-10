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
   Read the new stock code (`git --git-dir=<store>/<project>/vendor.git diff vendor~1 vendor`), and if the fix is
   covered, mark yours `upstreamed`.
6. An update can also write through a linked folder, or replace the link with a plain folder. `sync` treats either as
   a new stock version, so check your linked repos are still clean.

`sync` on a project that is `built` says `up to date`. One that only needs a deploy is deployed. Any other state is
reported as `<state>: check by hand`.
