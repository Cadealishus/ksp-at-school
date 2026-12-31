// Builds ../kspweb-fixes.user.js from fixes.src.js + drag-measurements.json, and puts the version on the page.
// usage: node src/make.js
"use strict";
const fs = require("fs"), path = require("path"), at = (f) => path.join(__dirname, f);
const res = JSON.parse(fs.readFileSync(at("drag-measurements.json"))), data = {}; let cubes = 0;
const n = (x) => +x.toPrecision(4);
for (const url in res) {
  if (/Potato/.test(url)) continue; // asteroids and comets get their shape at runtime
  const list = res[url].map((c) => (c.keep || !c.f || c.f.some(([a, d]) => !(a >= 0) || !(d >= 0)) ? 0 : (cubes++, c.f.flatMap(([a, d]) => [n(a), n(d)]))));
  if (list.some(Boolean)) data[url.replace("Squad/Parts/", "")] = list;
}
const out = fs.readFileSync(at("fixes.src.js"), "utf8").replace("/*DRAG_DATA*/{}", () => JSON.stringify(data));
fs.writeFileSync(at("../kspweb-fixes.user.js"), out);
const version = /@version\s+(\S+)/.exec(out)[1], page = at("../index.html");
fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace(/(<span id="version">)[^<]*/, "$1" + version));
console.log("version", version, "parts", Object.keys(data).length, "shapes", cubes, "size", (out.length / 1024 | 0) + " KB");
