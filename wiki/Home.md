**wow-addon-patcher** keeps your changes to installed World of Warcraft addons as ordered migrations on top of the
stock files, and puts them back after every addon update. The [README](https://github.com/viceaperez/wow-addon-patcher#readme)
covers why it exists and the minimal setup. This wiki is the full documentation.

**New here?** Start with [Getting started](Getting-Started): a first run from setup to surviving an addon update.
Questions: [FAQ](FAQ).

## Using it by hand
1. [Concepts](Concepts): vendor, migrations, build, deploy, and the game folder as a target
2. [Setup](Setup): installing, `init`, checking a setup with `doctor`, `wow-addon-patcher.json` (every key),
   environment, multi-client setups
3. [Status states](Status-States): what each state means and the next command to run
4. [Workflows](Workflows): adopt an addon, edit and capture, the quick in-game loop, fixes from a fork, switching
   migrations off, copying files in, undo
5. [After an addon update](After-an-Addon-Update): `sync`, `ALREADY IN VENDOR`, repairing a failed migration with `fix`
6. [Your own addons and libraries](Own-Addons-and-Libraries): linked folders, embedded libraries at a chosen ref,
   test builds of an addon you release
7. [Command reference](Command-Reference): every command and flag, output format, exit codes
8. [Migration files and the store](Migration-Files): the file format and what is kept where
9. [Troubleshooting](Troubleshooting): each error message, why it happens, what to do
10. [Good habits](Good-Habits)

## Using it from AI agents and scripts
[Using with AI agents and scripts](Using-with-AI-Agents): ground rules, a step-by-step protocol, reading results,
recipes, working alongside other agents, mistakes seen in real use, and a block to paste into your agent instructions.

## Working on the tool
[Development](Development): tests, module layout, adding a command or a vendor source, rules for changes.
