// Offline check of the mod importer, with a stand-in for the game's file system.
// usage: node test-mods.js <dir with m.json + packs> <mod.zip[,second.zip]> <texture shrink steps>
"use strict";
const fs = require("fs"), assert = require("assert"), path = require("path");
(async () => {
  const [, , dir, zipPath, shrink = "1"] = process.argv;
  const man = JSON.parse(fs.readFileSync(path.join(dir, "m.json"))), packs = [0, 1].map((i) => fs.readFileSync(path.join(dir, `core.00${i}.pack`)));

  // The game's files, in the same shape as the real thing.
  const folderNode = (name, parent) => { const n = { name, contents: {} }; n.parent = parent || n; return n; };
  const root = folderNode("/");
  const find = (p) => { let n = root; for (const s of p.split("/").filter(Boolean)) n = n && n.contents && n.contents[s]; return n || null; };
  const game = {
    FS_createPath: (_, p) => { let n = root; for (const s of p.split("/").filter(Boolean)) n = n.contents[s] = n.contents[s] || folderNode(s, n); },
    FS_createDataFile: (d, name, bytes) => { const n = find(d); assert(n, "folder missing: " + d); assert(!n.contents[name], "exists: " + d + "/" + name); n.contents[name] = { name, parent: n, contents: bytes, usedBytes: bytes.length }; },
    waiting: 0, addRunDependency() { this.waiting++; }, removeRunDependency() { this.waiting--; },
  };
  for (const e of man.entries) {
    const p = "/ksp/" + e.p;
    game.FS_createPath("/", path.posix.dirname(p));
    game.FS_createDataFile(path.posix.dirname(p), path.posix.basename(p), new Uint8Array(packs[e.k].subarray(e.o, e.o + e.l)));
  }

  const src = fs.readFileSync(__dirname + "/../kspweb-fixes.user.js", "utf8");
  const code = src.slice(src.indexOf("  // A small ModuleManager"), src.indexOf('  log("loaded");')).replace("function store(", "function unusedStore(");
  const stores = { mods: new Map(), zips: new Map() }, notes = [];
  const store = async (name, mode, work) => { const m = stores[name]; return work({ getAll: () => [...m.values()], get: (k) => m.get(k), put: (v, k) => void m.set(k === undefined ? v.id : k, v), delete: (k) => void m.delete(k) }); };
  const page = { getElementById: () => null, readyState: "complete" }, noop = () => {};
  const api = new Function("store", "gameModule", "findFile", "note", "log", "document", "window", "localStorage",
    code + "\nreturn { MM, importZip, holdForMods, addPrepared, openZip, shrinkTexture, forgetAdded, filesIn, contentOf };")(
    store, game, find, (t) => notes.push(t), (...a) => console.log("  log:", ...a), page, { addEventListener: noop }, { setItem: noop, getItem: (k) => (k === "kspwebMods" ? "1" : null) });

  const before = new Map(api.filesIn("/ksp/GameData/").map((f) => [f.path, f.node.usedBytes]));
  let t = Date.now();
  const mods = [];
  for (const z of zipPath.split(",")) {
    const mod = await api.importZip(new File([await fs.openAsBlob(z)], path.basename(z)));
    console.log("import", Date.now() - t, "ms:", mod.name, "| patches", mod.patches, "| own parts", mod.parts, "| groups", Object.keys(mod.groups).length, "| missing", mod.missing.length);
    mod.shrink = +shrink;
    mods.push(mod.id + "/");
  }
  t = Date.now();
  api.holdForMods(game);
  assert.equal(game.waiting, 1, "the game must wait for the mods");
  while (game.waiting) await new Promise((r) => setTimeout(r, 20));
  console.log("unzip", Date.now() - t, "ms");
  t = Date.now();
  // The game looks for mods in the same moment, so all files must be there when this returns.
  api.addPrepared();
  console.log("add", Date.now() - t, "ms, last note:", notes[notes.length - 1]);

  // Every model a part uses must exist, and every texture its model names.
  const all = api.filesIn("/ksp/GameData/"), ids = new Map(all.map((f) => [f.path.slice(14).replace(/\.[^./]+$/, "").toLowerCase(), f]));
  let parts = 0, models = 0, hiddenParts = 0; const lost = new Set(), noTexture = new Set();
  for (const f of all) {
    if (!/\.cfg$/i.test(f.path) || /Localization/.test(f.path)) continue;
    for (const n of api.MM.parse(new TextDecoder().decode(api.contentOf(f.node))).nodes) {
      if (before.get(f.path) !== f.node.usedBytes) assert(!/^[@+$%!|]/.test(n.name), "patch left in " + f.path);
      if (n.name !== "PART") continue;
      parts++;
      if (/^none$/i.test(api.MM.value(n, "category") || "")) { hiddenParts++; assert(!api.MM.value(n, "bdacategory"), "in no tab: " + api.MM.value(n, "name")); }
      for (const m of n.nodes.filter((c) => c.name === "MODEL")) {
        models++;
        const id = (api.MM.value(m, "model") || "").toLowerCase(), hit = ids.get(id);
        if (!hit) { lost.add(id + " <- " + api.MM.value(n, "name")); continue; }
        if (!mods.some((m) => id.startsWith(m))) continue;
        for (const [, tex] of Buffer.from(api.contentOf(hit.node)).toString("latin1").matchAll(/([\w\- ]+)\.(?:tga|dds|png|mbm)/gi)) {
          const clean = tex.toLowerCase(), here = id.slice(0, id.lastIndexOf("/") + 1);
          if (![...Array(3).keys()].some((k) => ids.has(here + clean.slice(k)))) noTexture.add(here + clean);
        }
      }
    }
  }
  console.log("parts", parts, "| in no tab on purpose", hiddenParts, "| models used", models, "| models missing", [...lost], "| textures missing", [...noTexture].slice(0, 12));
  const now = new Map(all.map((f) => [f.path, f.node.usedBytes])), gone = [...before.keys()].filter((p) => !now.has(p));
  console.log("stock files dropped", gone.length, "| total MB before", Math.round([...before.values()].reduce((a, b) => a + b) / 1e6), "after", Math.round([...now.values()].reduce((a, b) => a + b) / 1e6));

  // Shrunk textures must have exactly the size their header promises.
  let dds = 0;
  for (const f of all) if (/\.dds$/i.test(f.path)) {
    const b = Buffer.from(api.contentOf(f.node)); let h = b.readUInt32LE(12), w = b.readUInt32LE(16), size = 128; const block = b.toString("latin1", 84, 88) === "DXT1" ? 8 : 16;
    if (!/^DXT/.test(b.toString("latin1", 84, 88))) continue;
    for (let i = Math.max(1, b.readUInt32LE(28)); i--; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) size += Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * block;
    assert.equal(b.length, size, "texture size wrong: " + f.path); dds++;
  }
  console.log("textures with a correct size:", dds);
  assert.equal(lost.size + noTexture.size, 0, "models or textures missing");
  api.forgetAdded();
  await assert.rejects(api.importZip(new File(["not a zip"], "x.zip")), /not a zip/);
  console.log("all good");
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
