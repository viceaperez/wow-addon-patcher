# wow-addon-patcher

Keep your changes to installed World of Warcraft addons as **ordered migrations on top of the stock files**, and
re-apply them after every addon update.

## Why
You fix a bug in someone else's addon, or make it work with another addon. Then the addon manager installs a new
version and your change is gone. You redo it by hand, if you remember what it was. It gets worse when several people
or tools patch the same addons: changes overwrite each other, nobody knows which patch came from where, and nobody
notices when the author has shipped the fix and the patch is no longer needed.

## What it does
- Records the **stock files** of each addon you patch (every version, so you can see what an update changed).
- Keeps each change as a **migration**: a small patch file that says what it does, who made it, and whether it was
  sent upstream. Migrations apply in order, like database migrations. Several people, scripts or AI agents can add
  them to the same addon without stepping on each other.
- **After an update**, `sync` snapshots the new stock files and re-applies your migrations. It flags the ones the author
  already shipped, and leaves out the ones that no longer apply, to be repaired in place.
- Treats the game's AddOns folder as a **deployment target**: only the files your migrations change are written, and
  edits made there by hand are detected, never silently overwritten.
- Knows which project and file the **CurseForge app** installed for each folder.
- Also puts **your own addons** into the game as links to their repos, and copies the libraries you develop at a
  chosen commit instead of whatever their working tree holds.

## Setup
Requires Node.js 20+ and git. No dependencies.
```
git clone https://github.com/viceaperez/wow-addon-patcher
```
In the folder you'll work from:
```
node wow-addon-patcher/bin/wow-addon-patcher.js init               # finds your WoW client, writes wow-addon-patcher.json
node wow-addon-patcher/bin/wow-addon-patcher.js doctor             # checks the setup
```
Then:
```
node wow-addon-patcher/bin/wow-addon-patcher.js adopt Questie      # start managing an installed (stock) addon
node wow-addon-patcher/bin/wow-addon-patcher.js edit Questie       # <store>/Questie/work/ = the current build
   ... edit the files under addon-patches/Questie/work/Questie/ ...
node wow-addon-patcher/bin/wow-addon-patcher.js capture Questie --title "Don't error on a nil quest id" --source me
node wow-addon-patcher/bin/wow-addon-patcher.js deploy Questie     # write it into the game
node wow-addon-patcher/bin/wow-addon-patcher.js sync               # after the addon manager updated your addons
```
(`npm link` in the clone gives you a plain `wow-addon-patcher` command.) Keep the store private: patches contain
pieces of the addons' code.

## Documentation
Everything else is in the **[wiki](https://github.com/viceaperez/wow-addon-patcher/wiki)**: concepts, every config key,
`status` states, workflows, the routine after updates, your own addons and libraries, the command reference,
troubleshooting, a guide for driving the tool from AI agents and scripts, and development notes.

## License
MIT
