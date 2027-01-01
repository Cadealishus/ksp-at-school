  // ---------------------------------------------------------------------------
  // My mods: import the normal zip of a desktop KSP mod
  //
  // Works for models, textures and configs. Plugin code (.dll) cannot run,
  // because the port's code is compiled ahead of time. The zip is kept in this
  // browser. Unzipping has to wait for the browser, so prepareMods does it while
  // the game downloads, and the game does not start before it is done. The game
  // looks for mods in the same moment it has unpacked its own files, so then
  // applyMods writes everything without waiting for anything.
  // ---------------------------------------------------------------------------
  const KNOWN_MODULES = new Set("/*KNOWN_MODULES*/".split(" "));
  const GAMEDATA = "/ksp/GameData/";
  const IMAGE = /\.(dds|png|tga|jpe?g|mbm|truecolor)$/i;
  const text = (bytes) => new TextDecoder().decode(bytes);
  const bare = (path) => path.replace(/\.[^./]+$/, "").toLowerCase();
  const folder = (path) => path.slice(0, path.lastIndexOf("/") + 1);
  const values = (node, out = []) => { for (const [, v] of node.vals) out.push(v); for (const c of node.nodes) values(c, out); return out; };

  // --- storage: settings and zips apart, so a changed setting does not copy the zip
  function store(name, mode, work) {
    return new Promise((done, fail) => {
      const open = indexedDB.open("kspweb-mods", 1);
      open.onupgradeneeded = () => { open.result.createObjectStore("mods", { keyPath: "id" }); open.result.createObjectStore("zips"); };
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const db = open.result, t = db.transaction(name, mode), request = work(t.objectStore(name));
        t.oncomplete = () => { db.close(); done(request.result); };
        t.onerror = t.onabort = () => { db.close(); fail(t.error || new Error("could not save")); };
      };
    });
  }
  const listMods = () => store("mods", "readonly", (s) => s.getAll());
  async function saveMod(mod) {
    await store("mods", "readwrite", (s) => s.put(mod));
    rememberMods();
  }
  // The launch has to know right away whether there is anything to add.
  const rememberMods = async () => localStorage.setItem("kspwebMods", (await listMods()).some((m) => m.on) ? "1" : "0");
  async function removeMod(id) {
    await store("mods", "readwrite", (s) => s.delete(id));
    await store("zips", "readwrite", (s) => s.delete(id));
    rememberMods();
  }

  // --- zip files, read piece by piece so a big mod does not fill the memory
  async function openZip(blob) {
    const read = async (at, size) => new DataView(await blob.slice(at, at + size).arrayBuffer());
    const start = Math.max(0, blob.size - 65557), tail = await read(start, 65557);
    let end = tail.byteLength - 22;
    while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("This is not a zip file.");
    const count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), at = tail.getUint32(end + 16, true);
    if (count === 0xffff || at === 0xffffffff) throw new Error("This zip is too big to read (zip64).");
    const dir = await read(at, size), entries = [];
    for (let i = 0, p = 0; i < count; i++) {
      if (dir.getUint32(p, true) !== 0x02014b50) throw new Error("This zip is damaged.");
      const n = dir.getUint16(p + 28, true);
      const name = text(new Uint8Array(dir.buffer, p + 46, n)).replace(/\\/g, "/");
      entries.push({ name, locked: dir.getUint16(p + 8, true) & 1, method: dir.getUint16(p + 10, true), packed: dir.getUint32(p + 20, true), size: dir.getUint32(p + 24, true), at: dir.getUint32(p + 42, true) });
      p += 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    }
    const get = async (e) => {
      if (e.locked) throw new Error("This zip has a password.");
      const h = await read(e.at, 30), from = e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const data = blob.slice(from, from + e.packed);
      if (e.method === 0) return new Uint8Array(await data.arrayBuffer());
      if (e.method !== 8) throw new Error("This zip uses a packing method browsers cannot read.");
      return new Uint8Array(await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    };
    // Paths inside GameData, or everything if the zip has no GameData folder.
    const good = entries.filter((e) => !e.name.endsWith("/") && !e.name.split("/").includes(".."));
    const inside = (e) => /^(?:[^/]+\/)?GameData\/(.+)$/i.exec(e.name);
    const list = good.some(inside) ? good.map((e) => ({ e, m: inside(e) })).filter((x) => x.m).map((x) => ({ ...x.e, path: x.m[1] }))
      : good.filter((e) => e.name.includes("/")).map((e) => ({ ...e, path: e.name }));
    return { files: list, all: good, get };
  }

  // "ReStock/Patches/Engine/x.cfg" -> "Engine". Other files belong to no group.
  const groupOf = (path) => { const m = /^[^/]+\/Patches\/([^/]+)\/[^/]+$/i.exec(path); return m && m[1]; };

  // Changes made for a mod's own plugin, which is missing here.
  function withoutPlugin(node, missing, hidden) {
    const known = [];
    for (const c of node.nodes) {
      const name = /^[%&]?MODULE$/.test(c.name) ? MM.value(c, "name") : null;
      if (!name || KNOWN_MODULES.has(name)) { known.push(c); continue; }
      if (name === "ModuleRestockLaunchClamp") { c.vals.find((v) => v[0] === "name")[1] = "LaunchClamp"; known.push(c); continue; }
      const look = c.nodes.filter((n) => n.name === "LOOKATCONSTRAINT");
      if (name === "ModuleRestockConstraints" && look.length) {
        known.push({ name: "MODULE", vals: [["name", "FXModuleLookAtConstraint"]], nodes: look.map((n) => ({ ...n, name: "CONSTRAINTLOOKFX" })) });
        continue;
      }
      if (name === "ModuleRestockDepthMask") hidden.add(MM.value(c, "maskTransform"));
      missing.add(name);
    }
    node.nodes = known;
    return node;
  }
  // This one moves its parts in another way than the game's own module does.
  const NEEDS_PLUGIN = (n) => n.name === "MODULE" && MM.value(n, "name") === "ModuleRestockLinkedMesh";

  // --- Firefly is a plugin, so it can't run here. Its pictures of sparks and smoke can
  // be used for the re-entry flames though, in this order.
  const FIREFLY = ["ChunkSprite", "ChunkSprite1", "SmokeSprite", "SparkSprite"].map((n) => "firefly/assets/textures/" + n.toLowerCase() + ".png");
  const fireflyFiles = (zip) => FIREFLY.map((path) => zip.files.find((f) => f.path.toLowerCase() === path));
  async function fireflyPictures(zip) {
    const size = 256, canvas = document.createElement("canvas"), pen = canvas.getContext("2d", { willReadFrequently: true });
    canvas.width = canvas.height = size;
    const pictures = [];
    for (const f of fireflyFiles(zip)) {
      if (!f) { pictures.push(null); continue; }
      const image = await createImageBitmap(new Blob([await zip.get(f)], { type: "image/png" }));
      pen.clearRect(0, 0, size, size);
      pen.drawImage(image, 0, 0, size, size);
      pictures.push(new Uint8Array(pen.getImageData(0, 0, size, size).data.buffer));
    }
    return pictures;
  }

  // --- import
  async function importZip(file) {
    const zip = await openZip(file), count = {};
    if (fireflyFiles(zip).some(Boolean)) {
      const mod = { id: "firefly", name: "Firefly", on: true, shrink: 1, groups: {}, size: file.size, parts: 0, patches: 0, pictures: true, missing: [] };
      await store("zips", "readwrite", (s) => s.put(file, mod.id));
      await saveMod(mod);
      return mod;
    }
    const missing = new Set(), hidden = new Set(), groups = {}; let parts = 0, patches = 0;
    for (const f of zip.files) {
      if (!/\.cfg$/i.test(f.path)) continue;
      for (const n of MM.parse(text(await zip.get(f))).nodes) {
        const patch = MM.isPatch(n);
        if (n.name.startsWith("PART")) parts++; else if (patch) patches++; else continue;
        const top = f.path.split("/")[0];
        count[top] = (count[top] || 0) + (patch ? 1 : 1000);
        if (patch && groupOf(f.path)) groups[groupOf(f.path)] = true;
        const needs = MM.head(n.name).tags.NEEDS;
        if (needs === undefined) withoutPlugin(n, missing, hidden);
      }
    }
    const name = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    if (!name) throw new Error(zip.all.some((f) => /\.dll$/i.test(f.name) && !/ModuleManager/i.test(f.name)) ? "this mod is only plugin code, and plugins can't run in this port." : "there are no parts or patches in this zip.");
    const mod = { id: name.toLowerCase(), name, on: true, shrink: 1, groups, size: file.size, parts, patches, missing: [...missing].sort() };
    await store("zips", "readwrite", (s) => s.put(file, mod.id));
    await saveMod(mod);
    return mod;
  }

  // --- textures: leave out the biggest versions, which a .dds file stores first
  function shrinkTexture(bytes, times) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (bytes.length < 128 || v.getUint32(0, true) !== 0x20534444) return bytes;
    const block = { 0x31545844: 8, 0x33545844: 16, 0x35545844: 16 }[v.getUint32(84, true)];
    let h = v.getUint32(12, true), w = v.getUint32(16, true), mips = v.getUint32(28, true), skip = 0;
    const size = () => Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * block;
    if (!block) return bytes;
    while (times-- > 0 && mips > 1 && Math.min(w, h) > 128) { skip += size(); w >>= 1; h >>= 1; mips--; }
    if (!skip) return bytes;
    const out = new Uint8Array(bytes.length - skip);
    out.set(bytes.subarray(0, 128));
    out.set(bytes.subarray(128 + skip), 128);
    const o = new DataView(out.buffer);
    o.setUint32(12, h, true); o.setUint32(16, w, true); o.setUint32(20, size(), true); o.setUint32(28, mips, true);
    return out;
  }

  // Makes objects inside a .mu model invisible by setting their scale to zero.
  function hideInModel(bytes, names) {
    for (const name of names) {
      const key = [0, 0, 0, 0, name.length, ...new TextEncoder().encode(name)];
      for (let i = bytes.indexOf(name.length); i >= 0; i = bytes.indexOf(name.length, i + 1)) {
        if (i < 4 || !key.every((b, k) => bytes[i - 4 + k] === b)) continue;
        const scale = i + 1 + name.length + 28; // after position and rotation
        if (scale + 12 <= bytes.length) bytes.fill(0, scale, scale + 12);
      }
    }
  }

  // --- the game's files
  const contentOf = (node) => node.contents.slice(0, node.usedBytes);
  function setContent(node, bytes) { node.contents = bytes; node.usedBytes = bytes.length; }
  function filesIn(path, out = []) {
    const dir = findFile(path);
    for (const [name, node] of Object.entries((dir && dir.contents) || {})) {
      if (ArrayBuffer.isView(node.contents) || typeof node.usedBytes === "number") out.push({ path: path + name, node });
      else if (node.contents) filesIn(path + name + "/", out);
    }
    return out;
  }
  function addFile(path, bytes) {
    gameModule.FS_createPath("/", folder(path).slice(1, -1), true, true);
    if (findFile(path)) return setContent(findFile(path), bytes);
    gameModule.FS_createDataFile(folder(path).slice(0, -1), path.slice(path.lastIndexOf("/") + 1), bytes, true, true, true);
  }

  // --- launch, part 1: unzip everything the mods' configs name
  const added = []; // emptied once the game has loaded them
  let prepared = null;
  async function prepareMods(progress) {
    let mods = (await listMods()).filter((m) => m.on);
    const firefly = mods.find((m) => m.pictures);
    if (firefly) try {
      Flames.sprites = await fireflyPictures(await openZip(await store("zips", "readonly", (s) => s.get(firefly.id))));
    } catch (error) { console.error("[KSPWeb Fixes] Firefly pictures:", error); }
    mods = mods.filter((m) => !m.pictures);
    if (!mods.length) return null;
    progress("Reading mods...");
    const present = new Set(["squad"]), blacklist = [], configs = [], lookup = new Map(), byBare = new Map();
    for (const m of mods) {
      m.zip = await openZip(await store("zips", "readonly", (s) => s.get(m.id)));
      for (const f of m.zip.files) if (f.path.includes("/")) present.add(f.path.split("/")[0].toLowerCase());
    }
    for (const m of mods) for (const f of m.zip.files) {
      const path = f.path.toLowerCase();
      if (/\.(mu|dds|png|tga|jpe?g|mbm|truecolor)$/.test(path)) {
        lookup.set(path, { f, m });
        if (!byBare.has(bare(path))) byBare.set(bare(path), []);
        byBare.get(bare(path)).push(path);
      }
      if (/\.restockblacklist$/.test(path)) blacklist.push(...text(await m.zip.get(f)).split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
      if (!/\.cfg$/.test(path) || m.groups[groupOf(f.path)] === false) continue;
      const bytes = await m.zip.get(f);
      configs.push({ path: f.path, bytes, nodes: MM.parse(text(bytes)).nodes });
    }

    // Read them, several at a time. Models name the textures they use.
    const assets = new Map(), uses = new Map(); let done = 0;
    const load = async (paths) => {
      const queue = [...paths].filter((p) => !assets.has(p));
      await Promise.all(Array.from({ length: 6 }, async () => {
        for (let path; (path = queue.pop());) {
          const { f, m } = lookup.get(path);
          let bytes = await m.zip.get(f);
          if (path.endsWith(".mu")) {
            const inside = new TextDecoder("latin1").decode(bytes).toLowerCase(), here = folder(path);
            uses.set(path, [...lookup.keys()].filter((t) => IMAGE.test(t) && folder(t) === here && inside.includes(bare(t).slice(here.length) + ".")));
          } else bytes = shrinkTexture(bytes, m.shrink);
          assets.set(path, { path: f.path, bytes });
          if (++done % 10 === 0) progress("Reading mods: " + done + " files");
        }
      }));
    };
    const wanted = wantedBy(configs.map((c) => ({ ...c, mod: true })), byBare);
    await load([...wanted].filter((p) => p.endsWith(".mu")));
    for (const list of uses.values()) for (const t of list) wanted.add(t);
    await load([...wanted].filter((p) => !p.endsWith(".mu")));
    return { names: mods.map((m) => m.name), present, blacklist, configs, byBare, assets, uses };
  }

  // The models and textures that these configs ask for. The rest stays in the zip.
  function wantedBy(files, byBare) {
    const wanted = new Set(), want = (name) => { for (const path of byBare.get(name) || []) wanted.add(path); };
    const models = new Map();
    for (const list of byBare.values()) for (const path of list) {
      if (/\/flags\//.test(path)) wanted.add(path);
      if (path.endsWith(".mu")) models.set(folder(path), [...(models.get(folder(path)) || []), path]);
    }
    for (const f of files) {
      for (const n of f.nodes) for (const v of values(n)) for (const one of v.split(",")) { const s = one.trim().replace(/\\/g, "/").toLowerCase(); want(s); want(bare(s)); }
      // Without a MODEL node, a part or prop uses the model next to its config.
      if (f.mod && f.nodes.some((n) => /^(PART|PROP|INTERNAL)\b/.test(n.name) && !n.nodes.some((c) => c.name === "MODEL"))) {
        for (const path of models.get(folder(f.path.replace(GAMEDATA, "")).toLowerCase()) || []) wanted.add(path);
      }
    }
    return wanted;
  }

  // --- launch, part 2: patch the game's configs and add the files. The game is
  // waiting inside this call, so nothing in here may be asynchronous.
  function applyMods({ names, present, blacklist, configs, byBare, assets, uses }) {
    const missing = new Set(), hidden = new Set(), patches = [], files = [], raw = [];
    for (const f of Object.keys(findFile(GAMEDATA).contents)) present.add(f.toLowerCase());

    // The game's own configs. Translations are big and are never patched here.
    for (const f of filesIn(GAMEDATA)) {
      if (!/\.cfg$/i.test(f.path) || /\/Localization\//i.test(f.path)) continue;
      const nodes = MM.parse(text(contentOf(f.node))).nodes;
      files.push({ path: f.path, node: f.node, nodes, before: new Map(nodes.map((n) => [n, MM.print({ vals: [], nodes: [n] })])) });
    }

    // The mods' configs.
    for (const { path, bytes, nodes } of configs) {
      const normal = nodes.filter((n) => !MM.isPatch(n));
      patches.push(...nodes.filter(MM.isPatch));
      if (!normal.length) continue;
      if (/\/Localization\//i.test(path)) raw.push([path, bytes]);
      else files.push({ path: GAMEDATA + path, mod: true, nodes: normal.map((n) => MM.plain(n, present)).filter(Boolean) });
    }

    const { changed, applied } = MM.run(files, patches, present, (part, patch) => patch.nodes.some(NEEDS_PLUGIN));
    const print = (n) => MM.print({ vals: [], nodes: [n] });
    const absent = new Set(); let parts = 0, own = 0;
    for (const f of files) {
      if (!f.mod && !changed.has(f)) continue;
      f.nodes = f.nodes.filter((n) => {
        if (n.name !== "PART" || !(f.mod || n.patched)) return true;
        withoutPlugin(n, missing, hidden);
        // Some packs build on the models of another mod, like ReStock+ on ReStock.
        const from = n.nodes.filter((c) => c.name === "MODEL").map((c) => (MM.value(c, "model") || "").split("/")[0]).find((m) => m && !present.has(m.toLowerCase()));
        if (f.mod && from) { absent.add(from); return false; }
        if (!f.mod && print(n) === f.before.get(n)) return true; // the patch only added plugin features
        f.write = true;
        parts++;
        if (f.mod) own++;
        // BDArmory's plugin gives its parts a tab of their own. Without it they
        // would be in no tab. Parts that name no tab are hidden on purpose.
        const tab = n.vals.find(([k]) => k === "category");
        if (tab && /^none$/i.test(tab[1]) && MM.value(n, "bdacategory")) tab[1] = "Payload";
        return true;
      });
      if (f.mod || f.nodes.some((n) => n.patched && n.name !== "PART")) f.write = true;
    }
    const out = files.filter((f) => f.write);

    const wanted = wantedBy(out, byBare);
    for (const path of [...wanted]) for (const t of uses.get(path) || []) wanted.add(t);
    let count = 0, size = 0;
    for (const path of wanted) {
      const asset = assets.get(path);
      if (!asset) { log("mods: not unzipped:", path); continue; }
      if (path.endsWith(".mu")) hideInModel(asset.bytes, hidden);
      raw.push([asset.path, asset.bytes, true]);
      count++; size += asset.bytes.length;
    }

    const freed = dropReplaced(blacklist, files);
    for (const f of out) {
      const bytes = new TextEncoder().encode(f.nodes.map(print).join(""));
      if (f.node) setContent(f.node, bytes); else addFile(f.path, bytes);
    }
    for (const [path, bytes, asset] of raw) { addFile(GAMEDATA + path, bytes); if (asset) added.push(GAMEDATA + path); }
    return { names, parts, own, applied, files: count, size, freed, missing: [...missing], absent: [...absent] };
  }

  // Stock models that a mod replaces only cost memory. Drop one if the mod lists
  // it and no config uses it any more.
  function dropReplaced(blacklist, files) {
    if (!blacklist.length) return 0;
    const rules = blacklist.map((l) => new RegExp("^" + l.replace(/\.(mu|dds|png|tga|mbm)$/i, "").toLowerCase().replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + (l.endsWith("/") ? "" : "$")));
    const used = new Set();
    for (const f of files) for (const n of f.nodes) {
      for (const v of values(n)) for (const one of v.split(",")) { const s = one.trim().replace(/\\/g, "/").toLowerCase(); used.add(s); used.add(bare(s)); }
      if (n.name === "PART" && !n.nodes.some((c) => c.name === "MODEL")) used.add(folder(f.path).slice(GAMEDATA.length).toLowerCase());
    }
    let freed = 0;
    const stock = filesIn(GAMEDATA + "Squad/").filter((f) => /\.(mu|ktex)$/i.test(f.path)).map((f) => ({ ...f, id: bare(f.path.slice(GAMEDATA.length)) }));
    const kept = new Map(); // what the models that stay say about their textures
    for (const f of stock) if (/\.mu$/i.test(f.path) && (used.has(f.id) || used.has(folder(f.id)) || !rules.some((r) => r.test(f.id)))) {
      kept.set(folder(f.id), (kept.get(folder(f.id)) || "") + new TextDecoder("latin1").decode(contentOf(f.node)).toLowerCase());
      f.keep = true;
    }
    for (const f of stock) {
      if (f.keep || used.has(f.id) || !rules.some((r) => r.test(f.id))) continue;
      if (/\.ktex$/i.test(f.path) && (kept.get(folder(f.id)) || "").includes(f.id.slice(folder(f.id).length) + ".")) continue;
      freed += f.node.usedBytes;
      delete f.node.parent.contents[f.node.name];
    }
    return freed;
  }

  function forgetAdded() {
    for (const path of added) { const node = findFile(path); if (node) setContent(node, new Uint8Array(0)); }
    added.length = 0;
  }

  // Called when the launcher starts the game. "Run dependencies" are Emscripten's
  // own way to hold the start until something has loaded.
  function holdForMods(module) {
    if (localStorage.getItem("kspwebMods") !== "1") return;
    module.addRunDependency("kspweb-mods");
    prepareMods((message) => note(message, 0))
      .then((ready) => { prepared = ready; })
      .catch(modsFailed)
      .finally(() => module.removeRunDependency("kspweb-mods"));
  }
  function modsFailed(error) {
    console.error("[KSPWeb Fixes] mods failed:", error);
    note("The mods could not be added: " + error.message, 15);
  }

  let expected = null; // what the game should load, to check that it really did
  function addPrepared() {
    if (!prepared) return;
    const mods = prepared; prepared = null;
    try {
      const result = expected = applyMods(mods);
      log("mods:", result.names.join(", ") + ":", result.applied, "patches,", result.parts, "parts,", result.files, "files,", Math.round(result.size / 1e6), "MB, stock files dropped:", Math.round(result.freed / 1e6), "MB");
      if (result.missing.length) log("mods: plugin features left out:", result.missing.join(", "));
      note("Loading " + result.names.join(" and ") + "...", 6);
    } catch (error) { modsFailed(error); }
  }

  // The game names every model and part it loads.
  const loaded = { models: 0, parts: 0 };
  function countLoaded(line) {
    if (!expected) return;
    const m = /^(Load\(Model\):|PartLoader: Compiling Part) '?([^\/']+)\//.exec(line);
    if (!m || !expected.names.some((n) => n.toLowerCase() === m[2].toLowerCase())) return;
    if (m[1].startsWith("Load")) loaded.models++; else loaded.parts++;
  }
  function reportLoaded() {
    if (!expected) return;
    const { names, parts, own, absent } = expected;
    log("mods: the game loaded", loaded.models, "models and", loaded.parts, "of", own, "new parts");
    if (!loaded.models) note("The game did not load " + names.join(" and ") + ".", 15);
    else note(absent.length ? "Some parts were left out. They also need " + absent.join(" and ") + "." : names.join(" and ") + " added: " + parts + " parts.", absent.length ? 12 : 6);
    expected = null;
  }

  // --- the "My mods" window in the launcher
  function el(tag, props = {}, ...children) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...children);
    return e;
  }
  const megabytes = (n) => Math.max(1, Math.round(n / 1e6)) + " MB";

  async function showMods(message = "") {
    const old = document.getElementById("kspwebMods");
    const mods = await listMods().catch(() => null);
    const change = (mod, key, value) => { mod[key] = value; return saveMod(mod); };
    const status = el("p", { id: "kspwebModsStatus", textContent: message });
    status.setAttribute("role", "status");
    const rows = (mods || []).map((mod) => {
      const box = el("input", { type: "checkbox", checked: mod.on, onchange: () => change(mod, "on", box.checked) });
      const size = el("select", { onchange: () => change(mod, "shrink", +size.value) },
        ...[["Full textures (most memory)", 0], ["Half size textures", 1], ["Quarter size textures", 2]].map(([label, value]) => el("option", { value, textContent: label, selected: mod.shrink === value })));
      size.setAttribute("aria-label", "Texture size for " + mod.name);
      const names = Object.keys(mod.groups).sort();
      return el("li", {},
        el("div", { className: "kw-row" },
          el("label", {}, box, el("strong", { textContent: mod.name })), mod.pictures ? el("span", { textContent: "Sparks and smoke for the flames" }) : size,
          el("button", { textContent: "Remove", onclick: async () => { await removeMod(mod.id); showMods(mod.name + " was removed."); } })),
        names.length > 1 ? el("details", {}, el("summary", { textContent: "Choose part types" }),
          el("div", { className: "kw-groups" }, ...names.map((name) => {
            const g = el("input", { type: "checkbox", checked: mod.groups[name], onchange: () => { mod.groups[name] = g.checked; saveMod(mod); } });
            return el("label", {}, g, name.replace(/([a-z])([A-Z])/g, "$1 $2"));
          }))) : "",
        mod.missing.length ? el("details", {}, el("summary", { textContent: "Some features need plugin code and won't work (" + mod.missing.length + ")" }), el("p", { textContent: mod.missing.join(", ") })) : "");
    });
    const close = () => win.remove();
    const win = el("div", { id: "kspwebMods", onclick: (e) => { if (e.target === win) close(); }, onkeydown: (e) => { if (e.key === "Escape") close(); } },
      el("div", { className: "kw-box" },
        el("h2", { textContent: "My mods" }),
        !mods ? el("p", { textContent: "This browser is blocking storage, so mods can't be saved here." })
          : rows.length ? el("ul", {}, ...rows)
          : el("p", { textContent: "No mods yet. Import the same zip you would download for desktop KSP. Part packs work best. Mods that are mostly plugin code won't work." }),
        status,
        el("p", { className: "kw-small", textContent: "Changes count from the next time you press Play. Zips stay in this browser and are not uploaded." }),
        el("div", { className: "kw-row kw-end" },
          el("button", { textContent: "Import ZIP...", disabled: !mods, onclick: () => document.getElementById("zipPicker").click() }),
          el("button", { textContent: "Done", onclick: close }))));
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-label", "My mods");
    if (old) old.remove();
    document.body.append(win);
    win.querySelector(".kw-end button:last-child").focus();
  }

  // The launcher's own "Import ZIP" only pretends to import. Take over its file picker.
  window.addEventListener("change", async (e) => {
    if (!e.target || e.target.id !== "zipPicker") return;
    e.stopImmediatePropagation();
    const files = [...e.target.files], results = [];
    e.target.value = "";
    for (const file of files) {
      await showMods("Importing " + file.name + " (" + megabytes(file.size) + ")...");
      try {
        const mod = await importZip(file);
        results.push(mod.pictures ? "Firefly was imported. Its sparks and smoke will show up in the re-entry flames." : mod.name + " was imported.");
      } catch (error) {
        results.push(file.name + ": " + error.message);
      }
    }
    if (files.length) showMods(results.join(" "));
  }, true);

  function addModsButton() {
    const after = document.getElementById("tbFwd");
    if (!after || document.getElementById("tbMyMods")) return;
    const button = el("button", { className: "tool", id: "tbMyMods", title: "Import and choose your own mods", onclick: () => showMods() });
    button.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 8l9-5 9 5v9l-9 5-9-5z" fill="#e3b11c" stroke="#333"/><path d="M3 8l9 5 9-5M12 13v9" fill="none" stroke="#333"/></svg><span class="tool-label">My mods</span>';
    after.after(button);
    document.head.append(el("style", { textContent: `
      #kspwebMods { position: fixed; inset: 0; z-index: 3000; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.35); font: 14px/1.45 "Segoe UI", system-ui, sans-serif; color: #222; }
      #kspwebMods .kw-box { width: min(600px, 92vw); max-height: 86vh; overflow: auto; box-sizing: border-box; padding: 20px; background: #f0f0f0; border: 1px solid #888; border-radius: 6px; box-shadow: 0 8px 30px rgba(0,0,0,.35); }
      #kspwebMods h2 { margin: 0 0 12px; font-size: 20px; } #kspwebMods p { margin: 8px 0; font-size: 14px; } #kspwebMods .kw-small { font-size: 13px; color: #555; }
      #kspwebMods ul { list-style: none; margin: 0; padding: 0; } #kspwebMods li { padding: 12px; margin-bottom: 8px; background: #fff; border: 1px solid #ccc; border-radius: 4px; }
      #kspwebMods .kw-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; } #kspwebMods .kw-row label { flex: 1 1 160px; }
      #kspwebMods .kw-end { justify-content: flex-end; margin-top: 14px; } #kspwebMods label { display: flex; align-items: center; gap: 7px; font-size: 14px; }
      #kspwebMods label:before, #kspwebMods label:after { content: none; } #kspwebMods input[type=checkbox] { position: static; opacity: 1; appearance: auto; width: 16px; height: 16px; margin: 0; }
      #kspwebMods summary { margin-top: 8px; cursor: pointer; font-size: 13px; } #kspwebMods .kw-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; padding: 8px 0 0; }
      #kspwebMods button, #kspwebMods select { font-size: 14px; min-height: 30px; padding: 2px 12px; } #kspwebModsStatus:empty { display: none; } #kspwebModsStatus { font-weight: 600; }` }));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addModsButton);
  else addModsButton();
