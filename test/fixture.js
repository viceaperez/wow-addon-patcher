"use strict";
// A throwaway world for the tests: a fake game install with one addon package (two folders, CRLF files like most
// addons ship), a fake CurseForge app manifest, a library to copy in, and a config file pointing at all of it.
const fs = require("fs"), os = require("os"), path = require("path");
const { main } = require("../src/cli");

const crlf = lines => lines.join("\r\n") + "\r\n";
const luaLines = (name, n = 30) => Array.from({ length: n }, (_, i) => `local ${name}${i + 1} = ${i + 1}`);

class Fixture {
  constructor() {
    this.root = fs.mkdtempSync(path.join(os.tmpdir(), "wap-test-"));
    this.game = path.join(this.root, "game");
    this.addons = path.join(this.game, "Interface", "AddOns");
    this.store = path.join(this.root, "store");
    this.manifest = path.join(this.root, "AddonGameInstance.json");
    this.config = path.join(this.root, "wow-addon-patcher.json");
    this.env = { WAP_CONFIG: this.config, WAP_SOURCE: "test A", WAP_SESSION: "session-A" };
    this.installStock("1.0.0", 100);
    fs.mkdirSync(path.join(this.root, "lib", "MyLib"), { recursive: true });
    fs.writeFileSync(path.join(this.root, "lib", "MyLib", "MyLib.lua"), "-- library\n");
    fs.writeFileSync(this.config, JSON.stringify({
      addons: "game/Interface/AddOns", store: "store", root: ".",
      vendorSource: { type: "curseforge", manifest: "AddonGameInstance.json" }, tocSuffixes: ["_Vanilla"],
      docTemplate: "notes/{key}.md",
    }));
  }

  // What the addon manager would install: version <v>, file id <fileId>; extra = { "<path>": lines } overrides.
  installStock(version, fileId, extra = {}) {
    for (const f of ["Foo", "Foo_Data"]) fs.rmSync(path.join(this.addons, f), { recursive: true, force: true });
    const files = {
      "Foo/Foo.toc": ["## Interface: 11508", "## Title: Foo", `## Version: ${version}`, "", "Core.lua", "UI.lua"],
      "Foo/Foo_Vanilla.toc": ["## Interface: 11508", "## Title: Foo", `## Version: ${version}`, "", "Core.lua", "UI.lua"],
      "Foo/Core.lua": luaLines("core"),
      "Foo/UI.lua": luaLines("ui"),
      "Foo_Data/Foo_Data.toc": ["## Interface: 11508", `## Version: ${version}`, "", "Data.lua"],
      "Foo_Data/Data.lua": luaLines("data"),
      ...extra,
    };
    for (const [rel, lines] of Object.entries(files)) this.write(rel, lines);
    fs.writeFileSync(this.manifest, JSON.stringify([
      { installPath: path.join(this.root, "other-game") + path.sep, installedAddons: [] },
      { installPath: this.game + path.sep, installedAddons: [{
        addonID: 4242, name: "Foo Addon", webSiteURL: "https://example.invalid/foo",
        installedFile: { id: fileId, fileName: `Foo-${version}.zip`, fileDate: "2026-01-01T00:00:00Z",
          modules: [{ foldername: "Foo" }, { foldername: "Foo_Data" }] },
      }] },
    ]));
  }

  // Moves AddOns/<folder> to <root>/<name> and puts a junction (a directory symlink off Windows) in its place,
  // like an addon whose game folder points at the player's own repo. Returns the target folder.
  link(folder, name = `${folder}-repo`) {
    const target = path.join(this.root, name);
    fs.renameSync(this.path(folder), target);
    fs.symlinkSync(target, this.path(folder), "junction");
    return target;
  }

  path(rel) { return path.join(this.addons, rel); }
  read(rel) { return fs.readFileSync(this.path(rel), "utf8"); }
  write(rel, lines) { fs.mkdirSync(path.dirname(this.path(rel)), { recursive: true }); fs.writeFileSync(this.path(rel), crlf(lines)); }
  // Replaces line <n> (1-based) of an AddOns file, keeping CRLF.
  editLine(rel, n, text, base = this.path(rel)) {
    const lines = fs.readFileSync(base, "utf8").split("\r\n");
    lines[n - 1] = text;
    fs.writeFileSync(base, lines.join("\r\n"));
  }
  // A file in the scratch checkout of this fixture's session (WAP_SESSION), as edit / fix make it.
  work(rel, session = this.env.WAP_SESSION) { return path.join(this.store, "Foo", session ? `work-${session}` : "work", rel); }

  // Runs the CLI in-process; returns { code, out }.
  run(...argv) {
    const lines = [];
    let env = this.env;
    if (argv[0] && typeof argv[0] === "object") env = { ...env, ...argv.shift() };
    const code = main(argv, { out: l => lines.push(l), env, cwd: this.root });
    return { code, out: lines.join("\n") };
  }
  cleanup() { fs.rmSync(this.root, { recursive: true, force: true }); }
}

module.exports = { Fixture, crlf, luaLines };
