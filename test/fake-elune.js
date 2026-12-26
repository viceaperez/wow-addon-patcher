"use strict";
// Stands in for Elune where it isn't installed: "= =" is the only syntax error it knows. Same call and output.
const fs = require("fs");
console.log("elune");
for (let i = 1; i <= +process.argv[3]; i++) {
  const n = fs.readFileSync(`${i}.lua`, "utf8").split("\n").findIndex(l => l.includes("= ="));
  if (n >= 0) console.log(`${i}\tF:${n + 1}: unexpected symbol near '='`);
}
