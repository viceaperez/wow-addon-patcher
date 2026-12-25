"use strict";
// Lua syntax check with Elune (https://github.com/meorawr/elune), the Lua 5.1 that follows the game client's. The
// config's "elune" names its interpreter. Files are only compiled, never run.
const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");

// Numbered files in the current folder, so no path (non-ASCII, long) ever reaches Lua. The client skips a UTF-8 byte
// order mark and refuses compiled Lua.
const SCRIPT = `
if type(debug.settaintmode) ~= "function" then print("not elune") return end
print("elune")
for i = 1, tonumber(arg[1]) do
  local f = assert(io.open(i .. ".lua", "rb"))
  local s = f:read("*a")
  f:close()
  if s:sub(1, 3) == "\\239\\187\\191" then s = s:sub(4) end
  local ok, err
  if s:byte(1) == 27 then err = "F:1: compiled Lua, which the game refuses" else ok, err = loadstring(s, "=F") end
  if not ok then print(i .. "\\t" .. err:gsub("%c", " ")) end
end
`;

class LuaChecker {
  // command: [executable, ...arguments before the script].
  constructor(command) { this.command = command; }

  // files: [{ file, data }]. Returns the ones that don't compile: [{ file, line, message }].
  check(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wap-lua-"));
    try {
      fs.writeFileSync(path.join(dir, "check.lua"), SCRIPT);
      files.forEach((f, i) => fs.writeFileSync(path.join(dir, `${i + 1}.lua`), f.data));
      const [exe, ...args] = this.command;
      let out;
      try {
        out = execFileSync(exe, [...args, "check.lua", String(files.length)], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
      } catch (e) { throw new Error(`Elune can't run (${exe}): ${`${e.stderr || ""}`.trim().split("\n")[0] || e.message.split("\n")[0]}`); }
      const [first, ...lines] = out.split(/\r?\n/).filter(Boolean);
      if (first !== "elune") throw new Error(`"elune" in the config is another Lua, not Elune: ${exe}`);
      return lines.map(l => {
        const [, i, line, message] = /^(\d+)\tF:(\d+): (.*)$/.exec(l) || [];
        if (!i) throw new Error(`Elune answered something unexpected: ${l}`);
        return { file: files[i - 1].file, line: +line, message };
      });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // The .lua files among <files> as <ref> has them. A file that <stock> already ships broken is left out: it isn't
  // the change's doing.
  checkTree(git, ref, files, stock = null) {
    const read = (from, names) => names.map(file => ({ file, data: git.blob(from, file) })).filter(f => f.data !== null);
    const lua = read(ref, files.filter(f => /\.lua$/i.test(f)));
    if (!lua.length) return [];
    const bad = this.check(lua);
    if (!bad.length || !stock) return bad;
    const before = read(stock, [...new Set(bad.map(b => b.file))]);
    const already = new Set(before.length ? this.check(before).map(b => b.file) : []);
    return bad.filter(b => !already.has(b.file));
  }
}

const describeLua = problems => problems.map(b => `${b.file}:${b.line}: ${b.message}`).join("; ");

module.exports = { LuaChecker, describeLua };
