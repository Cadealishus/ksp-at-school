// Offline checks for the drag patch. usage: node test.js <dir with m.json + packs>
"use strict";
const fs = require("fs"), assert = require("assert");
const src = fs.readFileSync(__dirname + "/../kspweb-fixes.user.js", "utf8");
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const fix = new Function(cut("const DRAG_DATA", "let gameModule") + cut("function fixDragText", "function fixDrag()") + "return fixDragText")();
const dir = process.argv[2], m = JSON.parse(fs.readFileSync(dir + "/m.json")), e = m.entries.find((q) => q.p.endsWith("PartDatabase.cfg"));
const text = fs.readFileSync(`${dir}/core.00${e.k}.pack`).subarray(e.o, e.o + e.l).toString();
const cubes = (t) => [...t.matchAll(/cube\s*=\s*(.+)/g)].map((q) => q[1].split(",").map((s) => s.trim()));
const a = cubes(text), r = fix(text), b = cubes(r.out);
assert.equal(a.length, b.length); let changed = 0;
a.forEach((x, i) => {
  const y = b[i], at = x.length - 24; assert.equal(x.length, y.length); if (x.join() !== y.join()) changed++;
  x.forEach((v, k) => { const j = k - at, face = j >= 0 && j < 18 && j % 3 < 2; if (!face) assert.equal(v, y[k], "depth, center, size and name must not change"); else { const n = Number(y[k]); assert(Number.isFinite(n) && n >= 0, "bad number"); } });
});
assert.equal(changed, r.fixed);
assert.equal(text.replace(/cube\s*=.*/g, ""), r.out.replace(/cube\s*=.*/g, ""), "rest of the file must not change");
assert.equal(fix(r.out).fixed, 0, "running twice must change nothing");
assert.equal(fix(text.replace(/\n/g, "\r\n")).fixed, r.fixed, "Windows line endings");
for (const t of ["", "garbage", "PART\n{\n}\n", text.slice(0, 5000)]) fix(t);
console.log("all good:", r.fixed, "of", a.length, "shapes corrected, everything else identical");
