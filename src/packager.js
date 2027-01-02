"use strict";
// Builds your own addon the way its release is built, with the BigWigs packager (release.sh from
// https://github.com/BigWigsMods/packager) run locally: nothing is uploaded and no zip is made. Edits that aren't
// committed are included, except files git doesn't know yet, which the packager leaves out.
const fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
const { Git } = require("./git");
const { tocVersions } = require("./toc");

const SUFFIX = "-test";
// The packager wants its output folder the way bash writes paths, which pwd gives on Windows too.
const SCRIPT = 'cd "$1" && out="$(pwd)" && cd "$2" && exec "$BASH" "$3" -d -z -r "$out"';

// On Windows the "bash" on the PATH may be WSL's: use the one that comes with Git.
function findBash() {
  if (process.platform !== "win32") return "bash";
  const core = execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim();
  for (let dir = path.resolve(core); path.dirname(dir) !== dir; dir = path.dirname(dir)) {
    const bash = path.join(dir, "bin", "bash.exe");
    if (fs.existsSync(bash)) return bash;
  }
  throw new Error("the packager needs Git Bash, and there is none next to git");
}

function listFiles(dir, prefix) {
  return fs.readdirSync(path.join(dir, prefix), { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? listFiles(dir, `${prefix}/${e.name}`) : [`${prefix}/${e.name}`]);
}

// So the game (and status) tells a test build from the release it's based on.
function markVersion(dir) {
  for (const f of fs.readdirSync(dir).filter(n => /\.toc$/i.test(n))) {
    const file = path.join(dir, f), text = fs.readFileSync(file, "latin1");
    fs.writeFileSync(file, text.replace(/^(##[ \t]*Version:[ \t]*)([^\r\n]*?)([ \t]*\r?)$/gm, (l, a, v, z) => (v.endsWith(SUFFIX) ? l : `${a}${v}${SUFFIX}${z}`)), "latin1");
  }
}

// The packager only knows a checkout whose .git is a folder. In a git worktree it's a file, so there it gets a
// throwaway clone with the worktree's index and its tracked files as they are on disk.
function asCheckout(repo, fn) {
  const at = path.join(repo, ".git");
  if (!fs.existsSync(at) || fs.statSync(at).isDirectory()) return fn(repo);
  const git = new Git(null), copy = fs.mkdtempSync(path.join(os.tmpdir(), "wap-checkout-"));
  try {
    git.run(["clone", "-q", "--shared", "--no-checkout", repo, copy]);
    fs.copyFileSync(path.resolve(repo, git.run(["rev-parse", "--git-path", "index"], { cwd: repo })), path.join(copy, ".git", "index"));
    for (const file of git.run(["ls-files", "-z"], { cwd: repo }).split("\0").filter(Boolean))
      if (fs.existsSync(path.join(repo, file))) fs.cpSync(path.join(repo, file), path.join(copy, file), { recursive: true });
    return fn(copy);
  } finally { fs.rmSync(copy, { recursive: true, force: true }); }
}

// Packages <repo> and calls fn({ dir, folders, files, version, tocs, untracked }); dir is gone afterwards.
// name: the addon's main folder, which the package must have.
function withPackage({ script, repo, name, tocSuffixes }, fn) {
  if (!script) throw new Error('no packager configured: set "packager" to the release.sh of BigWigsMods/packager');
  if (!fs.existsSync(script)) throw new Error(`packager not found: ${script}`);
  if (!fs.existsSync(repo)) throw new Error(`addon repo not found: ${repo}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wap-package-"));
  try {
    // In CI the packager skips some builds; this is always a local one.
    const { GITHUB_ACTIONS, TRAVIS, ...env } = process.env;
    try {
      asCheckout(repo, from => execFileSync(findBash(), ["-c", SCRIPT, "packager", ...[dir, from, script].map(p => p.split(path.sep).join("/"))],
        { env, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] }));
    } catch (e) {
      const lines = `${e.stdout || ""}\n${e.stderr || ""}`.replace(/\x1b\[[\d;]*m/g, "").split("\n").map(l => l.trim()).filter(Boolean);
      throw new Error(`the packager failed: ${lines.find(l => /error|unable|no git/i.test(l)) || lines.pop() || e.message.split("\n")[0]}`);
    }
    const found = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith(".")).map(e => e.name).sort();
    if (!found.includes(name)) throw new Error(`the package has no ${name} folder (it has: ${found.join(", ") || "nothing"})`);
    const folders = [name, ...found.filter(f => f !== name)];
    for (const f of folders) markVersion(path.join(dir, f));
    const tocs = tocVersions(path.join(dir, name), tocSuffixes);
    const untracked = new Git(null).run(["ls-files", "--others", "--exclude-standard", "-z"], { cwd: repo }).split("\0").filter(Boolean);
    return fn({ dir, folders, files: folders.flatMap(f => listFiles(dir, f)), version: Object.values(tocs)[0] || "unknown", tocs, untracked });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { withPackage, findBash };
