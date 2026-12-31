// Builds ../kspweb-fixes.user.js from fixes.src.js + drag-measurements.json, and puts the version and bookmark on the pages.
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
const version = /@version\s+(\S+)/.exec(out)[1];
const bookmark = "javascript:" + fs.readFileSync(at("bookmark.js"), "utf8").replace(/^\/\/.*$/gm, "").replace(/\s*\n\s*/g, "");
if (/["%#&]/.test(bookmark)) throw new Error("the bookmark must not contain any of: \" % # &");
for (const name of ["index.html", "launcher.html"]) {
  const page = at("../" + name);
  fs.writeFileSync(page, fs.readFileSync(page, "utf8")
    .replace(/(<span id="version">)[^<]*/, (all, tag) => tag + version)
    .replace(/(<a id="bookmark"[^>]*? href=")[^"]*/, (all, tag) => tag + bookmark));
}
console.log("version", version, "parts", Object.keys(data).length, "shapes", cubes, "size", (out.length / 1024 | 0) + " KB");
