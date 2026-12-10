### Does it change the game client, or anything Blizzard would object to?
No. It only writes addon files in `Interface/AddOns`, the same files you could edit by hand. It never touches the
client, the WTF folder or SavedVariables. Changes take effect at the next `/reload` or login, like any addon edit.

### Which addon managers does it work with?
It reads the **CurseForge app**'s list of installed addons to know which project and file each folder came from,
and to notice updates by file id. Without it (`"vendorSource": { "type": "none" }`) everything still works: updates
are noticed by the `## Version` lines in the addon's `.toc` files, and `sync <project> --accept` covers an addon whose
tocs have no version. Support for other managers is a vendor source in `src/sources/`: see
[Development](Development#adding-things).

### Will the addon manager's next update wipe my patches?
It overwrites them in the game, as always. Your migrations are kept in the store, though. `status` says
`new version (sync)`, and `sync` puts them back on top of the new version, or tells you which ones need a look.

### Can I share my store, or put it on GitHub?
Keep it private. The patches and the stock snapshots contain the addons' code, and many addons are "All Rights
Reserved". A private git repo of the store makes a good backup: `init --store-git`, or see
[Backing up the store](Setup#backing-up-the-store). To share a fix, send it upstream as a pull request
(develop it in a fork, then [`add`](Workflows#a-fix-from-a-fork-add) it with `--upstream <PR url>`).

### What if the addon's author ships my fix?
`sync` reports the migration as `ALREADY IN VENDOR`. Check it really is the same fix, then
`set <project> <id> status=upstreamed`. The migration stays in the history but isn't applied any more. If the author
fixed it differently, read the change with `diff <project> --update`.

### Two people, scripts or AI agents patch the same addon. Is that safe?
Yes, that's what it was built for. Each migration records who made it (`--source`) and in which session. Each session
edits in its own checkout, writes take a per-project lock, and an edit is carried onto migrations that landed
meanwhile. Only a real clash on the same lines is refused. See [Using with AI agents and
scripts](Using-with-AI-Agents#working-alongside-other-agents).

### Does it work for Classic, Retail and private clients?
Yes, for any client folder with an `Interface/AddOns`. Use one config per client (`init --client <_name_> --config
<file>`) and pick it with `--config` or `WAP_CONFIG`. Set `tocSuffixes` to the client's toc suffix, so installed
versions are read from the right `.toc`; `init` works it out when it can.

### Windows only?
It's tested on Windows and Linux with Node 20 and 22. On macOS it should work, but isn't tested yet. The CurseForge
app's file is only found automatically on Windows; elsewhere set `vendorSource.manifest`.

### How do I undo everything?
`revert <project>` puts the stock files back and removes copied-in files; `deploy` brings your migrations back.
To stop managing an addon, revert it and delete its folder from the store.

### Something's wrong. Where do I start?
`wow-addon-patcher doctor`, then [Troubleshooting](Troubleshooting).
