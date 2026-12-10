Requirements: Node.js 20+ and git on the PATH. No packages to install.

1. Clone the repo anywhere.
2. Create `wow-addon-patcher.json` in the folder you'll work from (it's searched for upward from the current folder;
   `--config <file>` or `WAP_CONFIG` point elsewhere). Relative paths in it are relative to the file itself.
   ```json
   {
     "addons": "C:/Program Files (x86)/World of Warcraft/_retail_/Interface/AddOns",
     "store": "addon-patches",
     "tocSuffixes": ["_Mainline"],
     "docTemplate": "notes/addons/{key}.md"
   }
   ```
   All keys are listed under [Configuration keys](#configuration-keys) below.
3. Optional: a one-line wrapper script in your workspace that runs the tool with that workspace as the current
   folder, so every caller gets the same config:
   ```js
   // tools/patches.js
   process.exitCode = require("<clone>/src/cli").main(process.argv.slice(2), { cwd: require("path").join(__dirname, "..") });
   ```
4. `wow-addon-patcher addons` lists what the addon manager installed and which addons are already managed.

Multi-client setups (Retail + Classic): use one config per client folder, each with its own `addons`, `store` and
`tocSuffixes`, and select it with `--config` or `WAP_CONFIG`.

## Running it
`node <clone>/bin/wow-addon-patcher.js <command>`, or run `npm link` once in the clone to get a `wow-addon-patcher`
command. `wow-addon-patcher help` prints the usage of every command.

## Configuration keys
| Key | |
|---|---|
| `addons` | the client's `Interface/AddOns` folder (required for anything that touches the game) |
| `store` | where projects are kept (default `addon-patches`). Keep it out of public repos: patches contain pieces of the addons' code |
| `root` | base folder for plain-path `# Copy:` sources (default: the config's folder); a source written `<repo>:<path>` comes from `repos` instead |
| `tocSuffixes` | toc suffixes of your client, most specific first (`_Mainline`, `_Vanilla`, `_Cata`...); used to read the installed version |
| `vendorSource` | `{ "type": "curseforge", "manifest": "<path to AddonGameInstance.json>" }` (by default it finds the CurseForge app's file on Windows), or `{ "type": "none" }` |
| `sessionEnv` | environment variables that identify the run making a change, recorded as `# Session:` in each migration (default `["WAP_SESSION"]`; first one set wins) |
| `docTemplate` | optional notes file per project to remind you about, `{key}` replaced: `"notes/addons/{key}.md"` |
| `links` | optional addon folders to link into the game: `{ "MyAddon": "C:/src/MyAddon" }` (see [Your own addons and libraries](Own-Addons-and-Libraries)) |
| `repos` | optional git repos to copy files from at a chosen ref: `{ "MyLib": { "path": "C:/src/MyLib", "ref": "main" } }` |
| `embeds` | optional copies of a repo's files in AddOns: `{ "MyAddon/Libs/MyLib-1.0": "MyLib:MyLib-1.0" }`, or `{ "repo", "path", "ref" }` to pin one copy to another ref |

## Environment
| Variable | |
|---|---|
| `WAP_CONFIG` | the config file to use |
| `WAP_ADDONS`, `WAP_STORE`, `WAP_MANIFEST` | override `addons`, `store`, the CurseForge manifest path |
| `WAP_SOURCE` | default for `--source` |
| whatever `sessionEnv` names | recorded as `# Session:` |
