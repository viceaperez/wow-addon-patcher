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
  chosen commit instead of whatever their working tree holds. Test builds of them come from the BigWigs packager.
- Checks your patches' **Lua syntax** with Elune before they reach the game.

## Setup
Requires Node.js 20+ and git. No dependencies.
```
npm install -g wow-addon-patcher                  # or run any command with npx wow-addon-patcher <command>
```
In the folder you'll work from:
```
wow-addon-patcher init                            # finds your WoW client, writes wow-addon-patcher.json
wow-addon-patcher doctor                          # checks the setup
```
Then:
```
wow-addon-patcher adopt Questie                   # start managing an installed (stock) addon
wow-addon-patcher edit Questie                    # your scratch checkout = the current build (it prints where)
   ... edit the files there ...
wow-addon-patcher capture Questie --title "Don't error on a nil quest id" --source me
wow-addon-patcher deploy Questie                  # write it into the game
wow-addon-patcher sync                            # after the addon manager updated your addons
```
Keep the store private: patches contain pieces of the addons' code.

## Documentation
Everything else is in the **[wiki](https://github.com/viceaperez/wow-addon-patcher/wiki)**: concepts, every config key,
`status` states, workflows, the routine after updates, your own addons and libraries, the command reference,
troubleshooting, a guide for driving the tool from AI agents and scripts, and development notes.

## License
MIT
