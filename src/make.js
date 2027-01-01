// Builds ../kspweb-fixes.user.js from the files in this folder, and puts the version and bookmark on the pages.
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
const read = (f) => fs.readFileSync(at(f), "utf8");
const indent = (code) => code.trimEnd().replace(/^(?=.)/gm, "  ");
const mods = indent(read("modulemanager.js")) + "\n\n" + indent(read("mu.js")) + "\n\n" + read("drag.js") + "\n" + read("standins.js") + "\n" + read("mods.js").replace("/*KNOWN_MODULES*/", () => read("known-modules.txt").trim()) + ["plugins/dll.js", "plugins/world.js", "plugins/classes.js", "plugins/compile.js", "plugins/link.js", "plugins/bundle.js", "plugins/shaders.js", "plugins/start.js", "models.js", "catalog.js", "game.js", "planets.js", "boom.js", "planetwindow.js"].map((f) => "\n" + read(f)).join("");
// The shaders lose their comments and indents, the rest of the code keeps them.
const shaders = Object.fromEntries(["clouds", "flames", "space"].flatMap((dir) => fs.readdirSync(at(dir)).filter((f) => /\.(vert|frag|glsl)$/.test(f)).map((f) => [f, read(dir + "/" + f).replace(/\/\*[^]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/^\s+|[ \t]+$/gm, "").replace(/\n+/g, "\n")])));
const clouds = ["gltools.js", "frame.js", "clouds/renderer.js", "clouds/kerbin.js", "space/space.js", "flames/meshes.js", "flames/flames.js", "graphics.js"].map((f) => "\n" + read(f)).join("").replace("/*SHADERS*/{}", () => JSON.stringify(shaders));
const out = read("fixes.src.js").replace("/*DRAG_DATA*/{}", () => JSON.stringify(data)).replace("/*MODS*/", () => mods + clouds).replace("/*EXTRAS*/", () => read("plugins/extras/extras.b64").trim());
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
