"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { adaptDiff, eolOf } = require("../src/eol");

const b = s => Buffer.from(s, "latin1");
const s = buf => buf.toString("latin1");

test("eolOf", () => {
  assert.equal(eolOf(b("a\r\nb\r\n")), "crlf");
  assert.equal(eolOf(b("a\nb\n")), "lf");
  assert.equal(eolOf(b("a\r\nb\n")), "mixed");
  assert.equal(eolOf(b("no break")), null);
  assert.equal(eolOf(null), null);
});

const lfDiff = [
  "diff --git a/Core.lua b/Core.lua",
  "index 1111111..2222222 100644",
  "--- a/Core.lua",
  "+++ b/Core.lua",
  "@@ -1,3 +1,3 @@",
  " local a = 1",
  "--- a comment that looks like a header",
  "+-- the new comment",
  " local c = 3",
  "",
].join("\n");

test("LF diff for a CRLF file: content lines get \\r, headers don't", () => {
  const r = adaptDiff(b(lfDiff), p => (p === "Foo/Core.lua" ? "crlf" : null), { directory: "Foo" });
  assert.deepEqual(r.converted, ["Foo/Core.lua"]);
  const lines = s(r.diff).split("\n");
  assert.equal(lines[2], "--- a/Core.lua");
  assert.equal(lines[4], "@@ -1,3 +1,3 @@");
  assert.deepEqual(lines.slice(5, 9), [" local a = 1\r", "--- a comment that looks like a header\r", "+-- the new comment\r", " local c = 3\r"]);
});

test("CRLF diff for an LF file loses its \\r; matching endings are left alone", () => {
  const crlf = s(adaptDiff(b(lfDiff), () => "crlf").diff);
  const back = adaptDiff(b(crlf), () => "lf");
  assert.equal(s(back.diff), lfDiff);
  assert.deepEqual(adaptDiff(b(lfDiff), () => "lf").converted, []);
  assert.deepEqual(adaptDiff(b(lfDiff), () => "mixed").converted, [], "mixed files are left to git apply");
  assert.deepEqual(adaptDiff(b(lfDiff), () => null).converted, [], "new files keep the diff's endings");
});

test("-p and --directory pick the target path; the last line without a break stays bare", () => {
  const d = [
    "diff --git x/sub/A.lua y/sub/A.lua",
    "--- x/sub/A.lua",
    "+++ y/sub/A.lua",
    "@@ -1 +1 @@",
    "-old",
    "\\ No newline at end of file",
    "+new",
    "\\ No newline at end of file",
    "",
  ].join("\n");
  const seen = [];
  const r = adaptDiff(b(d), p => { seen.push(p); return "crlf"; }, { strip: 2, directory: "Addon/Libs" });
  assert.deepEqual(seen, ["Addon/Libs/A.lua"]);
  assert.equal(s(r.diff), d);
});

test("plain diff -u: each file decides for itself, timestamps after the path are ignored", () => {
  const d = [
    "--- a/A.lua\t2026-01-01 00:00:00.000000000 +0000", "+++ b/A.lua\t2026-01-02 00:00:00.000000000 +0000", "@@ -1 +1 @@", "-x", "+y",
    "--- a/B.lua\t2026-01-01 00:00:00.000000000 +0000", "+++ b/B.lua\t2026-01-02 00:00:00.000000000 +0000", "@@ -1 +1 @@", "-p", "+q", "",
  ].join("\n");
  const seen = [];
  const r = adaptDiff(b(d), p => { seen.push(p); return p === "A.lua" ? "crlf" : "lf"; });
  assert.deepEqual(seen, ["A.lua", "B.lua"]);
  assert.deepEqual(r.converted, ["A.lua"]);
  assert.match(s(r.diff), /^-x\r\n\+y\r\n[\s\S]*^-p\n\+q\n/m);
});

test("several files, deletions and binary patches", () => {
  const d = [
    "diff --git a/A.lua b/A.lua", "--- a/A.lua", "+++ b/A.lua", "@@ -1,2 +1,2 @@", "-x", "+y", " z",
    "diff --git a/Gone.lua b/Gone.lua", "deleted file mode 100644", "--- a/Gone.lua", "+++ /dev/null", "@@ -1 +0,0 @@", "-bye",
    "diff --git a/img.blp b/img.blp", "GIT binary patch", "literal 3", "Kcmb=Z0ssI2000", "", "literal 0", "HcmV?d00001", "",
    "diff --git a/B.lua b/B.lua", "--- a/B.lua", "+++ b/B.lua", "@@ -1 +1,2 @@", " k", "+v", "",
  ].join("\n");
  const r = adaptDiff(b(d), p => ({ "A.lua": "crlf", "Gone.lua": "crlf", "B.lua": "lf", "img.blp": "crlf" })[p]);
  assert.deepEqual(r.converted.sort(), ["A.lua", "Gone.lua"]);
  const out = s(r.diff);
  assert.match(out, /^-x\r\n\+y\r\n z\r\n/m);
  assert.match(out, /^-bye\r\n/m);
  assert.match(out, /^Kcmb=Z0ssI2000\n/m, "binary data untouched");
  assert.match(out, /^ k\n\+v\n/m);
});
