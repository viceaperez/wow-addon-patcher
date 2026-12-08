"use strict";
// Line endings. Addons ship CRLF or LF files, while diffs made in a git repo with core.autocrlf=true come out LF.
// adaptDiff rewrites a diff's content lines to the line endings of the files it will be applied to.

// "crlf", "lf", "mixed", or null (no line breaks / no file).
function eolOf(buf) {
  if (!buf) return null;
  const s = buf.toString("latin1");
  const crlf = (s.match(/\r\n/g) || []).length, lf = (s.match(/\n/g) || []).length - crlf;
  if (crlf && lf) return "mixed";
  return crlf ? "crlf" : lf ? "lf" : null;
}

const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;
const NO_NEWLINE = "\\ No newline at end of file";

// diff: Buffer. eolFor(path) -> "crlf" | "lf" | anything else (left alone), where path is the target path: the
// diff's path with <strip> leading components removed (git apply's -p, default 1) and <directory> prepended.
// Returns { diff: Buffer, converted: [paths whose lines changed] }.
function adaptDiff(diff, eolFor, { strip = 1, directory = "" } = {}) {
  const lines = diff.toString("latin1").split("\n");
  const converted = new Set();
  const target = p => {
    const rel = p.replace(/\r$/, "").split("/").slice(strip).join("/");
    return directory ? `${directory.replace(/\/+$/, "")}/${rel}` : rel;
  };
  let file = null, want = null, oldLeft = 0, newLeft = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (oldLeft > 0 || newLeft > 0) {
      // Inside a hunk: every line is content (even one that starts with "--- "), until both counts run out.
      if (l.startsWith("\\")) continue;
      const kind = l[0];
      if (kind === " " || kind === undefined) { oldLeft--; newLeft--; }
      else if (kind === "-") oldLeft--;
      else if (kind === "+") newLeft--;
      else { oldLeft = newLeft = 0; i--; continue; } // malformed: leave the rest to git apply
      // The file's last line without a line break gets none.
      if (lines[i + 1] && lines[i + 1].startsWith(NO_NEWLINE)) continue;
      const bare = l.endsWith("\r") ? l.slice(0, -1) : l;
      const fixed = want === "crlf" ? bare + "\r" : want === "lf" ? bare : l;
      if (fixed !== l) { lines[i] = fixed; converted.add(file); }
      continue;
    }
    if (l.startsWith("diff --git ")) { file = null; want = undefined; continue; }
    if (l.startsWith("--- ") || l.startsWith("+++ ")) {
      // The new side names the file; a deletion (+++ /dev/null) only has the old side. A plain `diff -u` has no
      // "diff --git" lines, so "--- " also starts a new file; it may put a tab and a timestamp after the path.
      if (l.startsWith("--- ")) { file = null; want = undefined; }
      const p = l.slice(4).replace(/\r$/, "").split("\t")[0];
      if (p !== "/dev/null") file = target(p);
      continue;
    }
    const h = l.match(HUNK);
    if (h) {
      if (want === undefined) want = file ? eolFor(file) : null; // once per file
      oldLeft = h[1] === undefined ? 1 : +h[1]; newLeft = h[2] === undefined ? 1 : +h[2];
    }
  }
  return { diff: Buffer.from(lines.join("\n"), "latin1"), converted: [...converted] };
}

module.exports = { eolOf, adaptDiff };
