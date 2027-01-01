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
    // A pack that only helped this mod goes with it.
    const rest = await listMods(), spare = rest.find((x) => x.helper && !rest.some((y) => (y.needs || []).includes(x.id.slice(PACK.length))));
    if (spare) await removeMod(spare.id);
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
    // KSP itself never reads these folders. Mods keep optional patches and old parts in there.
    const safe = entries.filter((e) => !e.name.endsWith("/") && !e.name.split("/").includes("..") && !/(^|\/)(zDeprecated|__MACOSX)\//i.test(e.name));
    const good = safe.filter((e) => !/(^|\/)PluginData\//i.test(e.name));
    const inside = (e) => /^(?:[^/]+\/)?GameData\/(.+)$/i.exec(e.name);
    const packed = good.some(inside), placed = (from) => (packed ? from.map((e) => ({ e, m: inside(e) })).filter((x) => x.m).map((x) => ({ ...x.e, path: x.m[1] }))
      : from.filter((e) => e.name.includes("/")).map((e) => ({ ...e, path: e.name })));
    // forPlugins: everything a plugin may want to open by itself
    return { files: placed(good), forPlugins: () => placed(safe).filter((e) => !/\.(dll|pdb|mdb|cs|csproj|sln|cfg|mu|dds|craft|md|zip|blend|psd|xcf)$|(^|\/)(Source|src)\//i.test(e.path) || (/PluginData\//i.test(e.path) && !/\.(dll|pdb|mdb)$/i.test(e.path))), all: good, get };
  }

  // "ReStock/Patches/Engine/x.cfg" -> "Engine". Other files belong to no group.
  const groupOf = (path) => { const m = /^[^/]+\/Patches\/([^/]+)\/[^/]+$/i.exec(path); return m && m[1]; };

  // Plugins (.dll) only run when switched on, because translating them takes a moment at every start.
  const pluginsOn = () => { try { return localStorage.getItem("kspwebPlugins") === "1"; } catch (_) { return false; } };
  function setPlugins(on) {
    try { localStorage.setItem("kspwebPlugins", on ? "1" : "0"); } catch (_) { /* a private window forgets it */ }
    const button = document.getElementById("tbPlugins");
    if (!button) return;
    button.setAttribute("aria-pressed", String(on));
    button.querySelector(".tool-label").textContent = on ? "Plugins: on" : "Plugins: off";
  }
  // Not worth loading: what this script does itself, what only looks for updates, and what rewrites running C# code.
  const USELESS = /^(ModuleManager|0Harmony|HarmonyInstaller|MiniAVC|KSP-AVC|CKAN|Mono\.|System\.|UnityEngine|Assembly-CSharp)/i;
  const IN_GAME = /^(mscorlib|netstandard|System|UnityEngine|UnityEditor|Unity\.|Mono\.|Assembly-CSharp|KSPAssets|KSPUtil|Ionic|ICSharpCode|RedShell|MechJebLib|alglib|Scale_Redist|Interstellar_Redist)/i; // also small helpers that plugins do without
  const WE_HELP = /^(ToolbarControl|ClickThroughBlocker|KSP_Log|SpaceTuxUtility|Shabby|KSPCommunityFixes)$/; // small helper mods that come with this script, see plugins/extras
  const SOUND = /\.(ogg|wav|mp3)$/i;
  let ownSounds = new Set(); // the sounds of mods with a running plugin, without their ending
  const pluginsIn = (zip) => zip.files.filter((f) => /\.dll$/i.test(f.path) && !USELESS.test(f.path.split("/").pop()));
  let pluginClasses = new Set(); // what the plugins of this start bring along

  // Changes made for a mod's own plugin, when that is missing.
  function withoutPlugin(node, missing, hidden) {
    const known = [];
    for (const c of node.nodes) {
      const name = /^[%&]?MODULE$/.test(c.name) ? MM.value(c, "name") : null;
      if (!name || KNOWN_MODULES.has(name) || REPLACED.has(name) || pluginClasses.has(name)) { known.push(c); continue; }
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
  // entry: what the catalog says about one of its own packs
  async function importZip(file, entry) {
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
    const plugins = pluginsIn(zip).map((f) => f.path), gives = new Set(), wants = new Set(), native = zip.files.filter((f) => /\.(so|dylib)$/i.test(f.path)).map((f) => f.path.split("/").pop());
    for (const f of pluginsIn(zip)) try {
      const dll = Dll.read(await zip.get(f)), refs = dll.t("AssemblyRef");
      gives.add(dll.name);
      for (let n = 1; n <= refs.rows; n++) if (!IN_GAME.test(refs.name(n))) wants.add(refs.name(n));
    } catch (_) { native.push(f.path.split("/").pop()); }
    const harmony = wants.delete("0Harmony");
    const name = Object.keys(count).sort((a, b) => count[b] - count[a])[0] || (entry && entry.name) || (plugins.length && plugins[0].split("/")[0]);
    if (!name) throw new Error("there are no parts, patches or plugins in this zip.");
    const mod = { id: name.toLowerCase(), name, on: true, shrink: 1, groups, size: file.size, parts, patches, plugins, gives: [...gives], wants: [...wants].filter((name) => !gives.has(name)), native, harmony, missing: [...missing].sort() };
    if (entry) Object.assign(mod, { id: PACK + entry.id, name: entry.name, parts: entry.parts, shrink: 0, memory: entry.memory, provides: entry.provides, needs: entry.needs, helper: !!entry.helper });
    await store("zips", "readwrite", (s) => s.put(file, mod.id));
    await saveMod(mod);
    // A fresh copy gets another chance with parts that stopped the loading before.
    const again = skipped(), still = again.filter((url) => !(url.split("/")[0] in count));
    if (still.length < again.length) localStorage.setItem(SKIP, JSON.stringify(still));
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
    if ((w % 4 || h % 4) && bytes.length >= 128 + size()) { // a browser wants the size in fours. The file is stored in fours anyway, it just doesn't say so.
      const out = bytes.slice(0, 128 + size()), o = new DataView(out.buffer);
      o.setUint32(12, (h + 3) & ~3, true); o.setUint32(16, (w + 3) & ~3, true); o.setUint32(20, size(), true); o.setUint32(28, 1, true);
      o.setUint32(8, v.getUint32(8, true) & ~0x20000, true); o.setUint32(108, v.getUint32(108, true) & ~0x400008, true); // "has no smaller versions": those no longer fit
      return out;
    }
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

  // Some models ask for a shader from a plugin. The game can't load those, so
  // they get the closest one of its own.
  const OWN_SHADER = /^(KSP|Legacy Shaders|Mobile|Unlit|Particles|Standard)\b/;
  function stockShaders(bytes) {
    let model;
    try { model = readModel(bytes); } catch (_) { return bytes; }
    const wrong = model.materials.filter((m) => m.shader && !OWN_SHADER.test(m.shader)).sort((a, b) => b.shaderAt - a.shaderAt);
    for (const m of wrong) {
      const name = new TextEncoder().encode(m.textures._BumpMap !== undefined ? "KSP/Bumped Specular" : "KSP/Diffuse");
      const out = new Uint8Array(bytes.length - (m.shaderEnd - m.shaderAt) + name.length + 1);
      out.set(bytes.subarray(0, m.shaderAt)); out[m.shaderAt] = name.length; out.set(name, m.shaderAt + 1);
      out.set(bytes.subarray(m.shaderEnd), m.shaderAt + 1 + name.length);
      bytes = out;
    }
    return bytes;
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
  const PACK = "pack:";
  function setStockOnly(on) {
    try { localStorage.setItem("kspwebStockOnly", on ? "1" : "0"); } catch (_) { /* a private window forgets it */ }
    const button = document.getElementById("tbStockOnly");
    if (!button) return;
    button.setAttribute("aria-pressed", String(on));
    button.querySelector(".tool-label").textContent = on ? "Parts: stock only" : "Parts: stock + mods";
  }
  const stockOnly = () => { try { return localStorage.getItem("kspwebStockOnly") === "1"; } catch (_) { return false; } };
  // Plugins that change other mods' parts. They can't run, so what they would take over has to stay.
  const ABSENT = new Set(["waterfall", "stockwaterfalleffects", "waterfallrestock", "smokescreen", "realplume", "realplume-stock", "jsi", "realfuels", "ferramaerospaceresearch", "texturesunlimited", "000_texturesunlimited", "kiss", "kerbalism"]);
  async function prepareMods(progress) {
    let mods = (await listMods()).filter((m) => m.on && (m.pictures || !stockOnly()));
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
      for (const name of m.provides || []) present.add(name.toLowerCase());
    }
    for (const name of ABSENT) present.delete(name);
    // Their plugins, each only once: mods often bring along the same helper. The newest one counts.
    const versionOf = (dll) => { const a = dll.t("Assembly"); return a.rows ? [a.major(1), a.minor(1), a.build(1), a.revision(1)] : [0, 0, 0, 0]; };
    const newer = (a, b) => { const k = a.findIndex((x, n) => x !== b[n]); return k >= 0 && a[k] > b[k]; };
    const plugins = [], data = [], running = new Set(); pluginClasses = new Set();
    if (pluginsOn()) for (const m of mods) {
      let some = false;
      for (const f of pluginsIn(m.zip)) {
        const file = f.path.split("/").pop(), bytes = await m.zip.get(f);
        try {
          const dll = Dll.read(bytes), types = dll.t("TypeDef"), same = plugins.findIndex((p) => p.file.split("/").pop().toLowerCase() === file.toLowerCase());
          some = true;
          if (same >= 0) { if (!newer(versionOf(dll), versionOf(plugins[same].dll))) continue; plugins.splice(same, 1); }
          for (let n = 1; n <= types.rows; n++) pluginClasses.add(types.name(n));
          for (const name of [dll.name, file.replace(/\.dll$/i, "")]) present.add(name.toLowerCase());
          plugins.push({ file: f.path, dll });
        } catch (error) { log("plugins: " + file + " can't be used: " + error.message); }
      }
      if (some) running.add(m);
      if (some) for (const f of m.zip.forPlugins()) if (f.size < 2e7) data.push([f.path, await m.zip.get(f)]);
    }
    await repackBundles(data, progress);
    const taken = new Set(); // mods often bring along the same helper files
    for (const m of mods) for (const f of m.zip.files) {
      const path = f.path.toLowerCase();
      if (taken.has(path)) continue;
      taken.add(path);
      if (/\.(mu|dds|png|tga|jpe?g|mbm|truecolor)$/.test(path)) {
        lookup.set(path, { f, m });
        if (!byBare.has(bare(path))) byBare.set(bare(path), []);
        byBare.get(bare(path)).push(path);
      }
      if (/\.restockblacklist$/.test(path)) blacklist.push(...text(await m.zip.get(f)).split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
      if (!/\.cfg$/.test(path) || m.groups[groupOf(f.path)] === false) continue;
      const bytes = await m.zip.get(f);
      configs.push({ path: f.path, bytes, nodes: MM.parse(text(bytes)).nodes, ready: m.id.startsWith(PACK) });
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
    // A plugin can ask for any model or texture by its name. So it gets everything, except what lies with parts that are switched off.
    const sounds = Plugins.sounds = await unpackSounds(data);
    ownSounds = new Set(sounds.map((s) => s.name.toLowerCase()));
    const withParts = configs.filter((c) => c.nodes.some((n) => /^(PART|PROP|INTERNAL)\b/.test(n.name))).map((c) => folder(c.path.replace(GAMEDATA, "")).toLowerCase());
    const forCode = [...lookup].filter(([path, { m }]) => running.has(m) && !/(^|\/)(parts|plugindata)\//.test(path) && !withParts.some((p) => path.startsWith(p))).map(([path]) => path);
    const wanted = wantedBy(configs.map((c) => ({ ...c, mod: true })), byBare);
    for (const path of forCode) wanted.add(path);
    await load([...wanted].filter((p) => p.endsWith(".mu")));
    for (const list of uses.values()) for (const t of list) wanted.add(t);
    await load([...wanted].filter((p) => !p.endsWith(".mu")));
    return { names: mods.map((m) => m.name), folders: new Set([...taken].map((p) => p.split("/")[0])), present, blacklist, configs, byBare, assets, uses, plugins, data, forCode };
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
        const here = folder(f.path.replace(GAMEDATA, "")).toLowerCase();
        for (const path of models.get(here) || []) wanted.add(path);
        // The oldest parts keep their picture in a folder named "textures".
        for (const n of f.nodes) for (const [k, v] of n.vals) if (k === "texture") want(here + "textures/" + bare(v.trim().toLowerCase()));
      }
    }
    return wanted;
  }

  // --- launch, part 2: patch the game's configs and add the files. The game is
  // waiting inside this call, so nothing in here may be asynchronous.
  function applyMods({ names, folders, present, blacklist, configs, byBare, assets, uses, plugins, data, forCode }) {
    const missing = new Set(), hidden = new Set(), patches = [], files = [], raw = [];
    for (const f of Object.keys(findFile(GAMEDATA).contents)) present.add(f.toLowerCase());

    // The game's own configs. Translations are big and are never patched here.
    for (const f of filesIn(GAMEDATA)) {
      if (!/\.cfg$/i.test(f.path) || /\/Localization\//i.test(f.path)) continue;
      const nodes = MM.parse(text(contentOf(f.node))).nodes;
      files.push({ path: f.path, node: f.node, nodes, before: new Map(nodes.map((n) => [n, MM.print({ vals: [], nodes: [n] })])) });
    }

    // The mods' configs.
    const skip = new Set(skipped());
    for (const { path, bytes, nodes, ready } of configs) {
      const normal = nodes.filter((n) => !MM.isPatch(n));
      if (ready) for (const n of nodes) n.ready = true;
      patches.push(...nodes.filter(MM.isPatch));
      if (!normal.length) continue;
      if (/\/Localization\//i.test(path)) raw.push([path, bytes]);
      else files.push({ path: GAMEDATA + path, mod: true, nodes: normal.map((n) => MM.plain(n, present)).filter((n) => n && !skip.has(urlOf(GAMEDATA + path, n))) });
    }

    // Mods from the list leave the stock parts alone: half of their changes would
    // need their plugin, and craft should fly the same with and without them.
    const stock = new Set(files.filter((f) => !f.mod).flatMap((f) => f.nodes.filter((n) => n.name === "PART")));
    const { changed, applied } = MM.run(files, patches, present, (part, patch) => patch.nodes.some(NEEDS_PLUGIN) || (patch.ready && stock.has(part) && !/^[+$]/.test(patch.name)));
    const print = (n) => MM.print({ vals: [], nodes: [n] });
    const world = worldOf(files, configs, assets);
    const absent = new Set(), unknown = new Set(), urls = new Set(); let parts = 0, own = 0, dragged = 0, twice = 0, broken = 0, secrets = 0;
    const partName = (n) => (MM.value(n, "name") || "").replace(/_/g, "."), used = new Set();
    for (const f of files) if (!f.mod) for (const n of f.nodes) if (n.name === "PART" && !n.fresh) used.add(partName(n));
    for (const f of files) {
      if (!f.mod && !changed.has(f)) continue;
      f.nodes = f.nodes.filter((n) => {
        const isNew = f.mod || n.fresh; // a new part, maybe a copy of a stock one
        if (n.name !== "PART" || !(isNew || n.patched)) return true;
        const unseen = useStandIns(n, world);
        withoutPlugin(n, missing, hidden);
        // Some packs build on the models of another mod, like ReStock+ on ReStock.
        // Small extras that are not there, like another mod's lamps, are left off.
        if (isNew) {
          let main = true, from = "";
          n.nodes = n.nodes.filter((c) => {
            if (c.name !== "MODEL") return true;
            const v = c.vals.find(([k]) => k === "model"), url = v && world.exactly(v[1].trim().replace(/\\/g, "/"));
            if (url) v[1] = url; // the game minds big and small letters
            else if (main) from = (v ? v[1] : "").split("/")[0] || "?";
            main = false;
            return !!url;
          });
          if (from) { if (present.has(from.toLowerCase())) broken++; else absent.add(from); return false; }
        }
        // Old parts name no model and use the one next to them.
        if (f.mod && !n.fresh && !n.nodes.some((c) => c.name === "MODEL") && !world.modelIn(folder(f.path).slice(GAMEDATA.length))) { broken++; return false; }
        const fuel = isNew && unknownFuel(n, world);
        if (fuel) { unknown.add(fuel); return false; }
        // Two parts with one name mix up every saved craft. The first one stays.
        if (isNew) { if (used.has(partName(n))) { twice++; return false; } used.add(partName(n)); }
        if (!isNew && print(n) === f.before.get(n)) return true; // the patch only added plugin features
        f.write = true;
        parts++;
        if (isNew) { own++; urls.add(urlOf(f.path, n)); }
        // A few mods forgot some English names. "TG_crew" still beats "#LOC_TG_crew_title".
        if (isNew) for (const v of n.vals) if (/^(title|description|manufacturer)$/.test(v[0]) && /^#(?!autoLOC_\d)\S+$/.test(v[1].trim()) && !world.words.has(v[1].trim()))
          v[1] = v[0] === "title" ? (MM.value(n, "name") || "").replace(/[_.\-]+/g, " ").trim() : "";
        if (isNew) try {
          if (!n.nodes.some((c) => c.name === "MODEL")) n.ownModel = world.modelIn(folder(f.path).slice(GAMEDATA.length));
          if (addDrag(n, unseen, world.modelOf, world.chute)) dragged++;
        } catch (error) { log("mods: no drag shape for", MM.value(n, "name") + ":", error.message); }
        // BDArmory's plugin gives its parts a tab of their own. Without it they
        // would be in no tab. Parts that name no tab are hidden on purpose.
        const tab = n.vals.find(([k]) => k === "category");
        if (tab && /^none$/i.test(tab[1]) && MM.value(n, "bdacategory")) tab[1] = "Payload";
        if (isNew) {
          // The Community Category Kit does the same for greenhouses and others.
          const tags = MM.value(n, "tags") || "", secret = (v) => /^(none|-1)$/i.test(v.trim());
          if (tab && secret(tab[1]) && /\bcck-/i.test(world.words.get(tags.trim()) || tags) && !/^true$/i.test(MM.value(n, "TechHidden") || "")) tab[1] = "Utility";
          readable(n, tab);
          if (!tab || secret(tab[1])) secrets++;
        }
        return true;
      });
      if ((f.mod && f.nodes.length) || f.nodes.some((n) => (n.patched || n.fresh) && n.name !== "PART")) f.write = true;
    }
    const out = files.filter((f) => f.write);

    const wanted = wantedBy(out, byBare);
    for (const path of forCode) wanted.add(path);
    for (const path of [...wanted]) for (const t of uses.get(path) || []) wanted.add(t);
    let count = 0, size = 0;
    for (const path of wanted) {
      const asset = assets.get(path);
      if (!asset) { log("mods: not unzipped:", path); continue; }
      if (path.endsWith(".mu")) { hideInModel(asset.bytes, hidden); asset.bytes = stockShaders(asset.bytes); }
      raw.push([asset.path, asset.bytes, true]);
      count++; size += asset.bytes.length;
    }

    const freed = dropReplaced(blacklist, files);
    for (const f of out) {
      const bytes = new TextEncoder().encode(f.nodes.map(print).join(""));
      if (f.node) setContent(f.node, bytes); else addFile(f.path, bytes);
    }
    for (const [path, bytes] of data) if (!SOUND.test(path) && !findFile(GAMEDATA + path)) addFile(GAMEDATA + path, bytes);
    for (const [path, bytes, asset] of raw) { addFile(GAMEDATA + path, bytes); if (asset) added.push(GAMEDATA + path); }
    if (secrets) log("mods:", secrets, "parts are in no tab, like their mods want it");
    if (broken) log("mods:", broken, "parts left out, because their model is missing");
    if (absent.size) log("mods: parts left out, because they are built on", [...absent].join(", "));
    if (twice) log("mods:", twice, "parts left out, because another part has the same name");
    if (unknown.size) log("mods: parts left out, because nothing defines their fuel:", [...unknown].join(", "));
    return { names, folders, urls, parts, own, dragged, applied, files: count, size, freed, missing: [...missing], absent: [...absent] };
  }

  // What the stand-ins need to know: fuels, tank types, English names and models.
  function worldOf(files, configs, assets) {
    const fuels = new Map(), tanks = new Map(), words = new Map(), models = new Map(), chute = [];
    for (const f of files) for (const n of f.nodes) {
      if (n.name === "RESOURCE_DEFINITION") fuels.set(MM.value(n, "name"), number(MM.value(n, "unitCost")));
      if (n.name === "B9_TANK_TYPE") tanks.set(MM.value(n, "name"), n);
    }
    for (const { nodes } of configs) for (const n of nodes) if (n.name === "Localization") for (const c of n.nodes) if (c.name === "en-us") for (const [k, v] of c.vals) words.set(k, v);
    const modelOf = (path) => {
      const id = path.toLowerCase();
      if (!models.has(id)) {
        const mod = assets.get(id + ".mu"), stock = !mod && findFile(GAMEDATA + path + ".mu");
        let model = null;
        try { if (mod || stock) model = readModel(mod ? mod.bytes : contentOf(stock)); } catch (error) { log("mods: can't read", path + ":", error.message); }
        models.set(id, model);
      }
      return models.get(id);
    };
    const modelIn = (dir) => { const at = dir.toLowerCase(); for (const path of assets.keys()) if (path.endsWith(".mu") && folder(path) === at) return path.slice(0, -3); return ""; };
    // Parachutes open up, which a model can't show. Use the shape of the game's own.
    const file = findFile("/ksp/userdata/PartDatabase.cfg"), block = file && text(contentOf(file)).split(/^PART\s*$/m).find((b) => b.includes("parachuteMk16/"));
    for (const m of (block || "").matchAll(/cube\s*=\s*((?:SEMI)?DEPLOYED,.+)/g)) chute.push(m[1].trim());
    const exact = new Map(), remember = (path) => exact.set(path.slice(0, -3).toLowerCase(), path.slice(0, -3));
    for (const f of filesIn(GAMEDATA)) if (/\.mu$/i.test(f.path)) remember(f.path.slice(GAMEDATA.length));
    for (const [id, { path }] of assets) if (id.endsWith(".mu")) remember(path);
    return { fuels, tanks, words, modelOf, modelIn, chute, exactly: (url) => exact.get(url.toLowerCase()) };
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

  const several = (names) => (names.length > 3 ? names.length + " mods" : names.join(" and "));
  function forgetAdded() {
    for (const path of added) { const node = findFile(path); if (node) setContent(node, new Uint8Array(0)); }
    added.length = 0;
  }

  // Called when the launcher starts the game. "Run dependencies" are Emscripten's
  // own way to hold the start until something has loaded.
  function holdForMods(module) {
    if (localStorage.getItem("kspwebMods") !== "1") return Promise.resolve([]);
    module.addRunDependency("kspweb-mods");
    return prepareMods((message) => note(message, 0))
      .then((ready) => { prepared = ready; return ready ? ready.plugins : []; })
      .catch((error) => { modsFailed(error); return []; })
      .finally(() => module.removeRunDependency("kspweb-mods"));
  }
  function modsFailed(error) {
    console.error("[KSPWeb Fixes] mods failed:", error);
    note("The mods could not be added: " + error.message, 15);
  }

  let expected = null; // what the game should load, to check that it really did
  // Asset bundles, made ready for the browser. That takes a moment, so the browser remembers the result.
  // Many mods have one file for Windows, one for Linux and one for Mac. Only one has to be done: it then goes by all three names.
  const PLATFORM = /[-_.]?(windows|win64|win32|win|linux64|linux|macosx|macos|osx|mac|x64|x86)(?=[-_.]|$)/gi, REPACKED = "kspweb-bundles-2";
  const HANDS_OFF = /(^|\/)(EnvironmentalVisualEnhancements|scatterer|StockVolumetricClouds)\//i; // their author does not want them changed
  async function repackBundles(data, progress) {
    const groups = new Map(), store = await caches.open(REPACKED).catch(() => null);
    for (const entry of data) if (Bundles.is(entry[1]) && !HANDS_OFF.test(entry[0])) { const key = folder(entry[0]) + entry[0].slice(folder(entry[0]).length).replace(PLATFORM, "*").toLowerCase(); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(entry); }
    const rank = ([path]) => /linux/i.test(path) ? 0 : /mac|osx/i.test(path) ? 1 : 2; let done = 0;
    for (const group of groups.values()) {
      let best = null;
      for (const entry of group.sort((a, b) => rank(a) - rank(b))) {
        try {
          const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", entry[1])), (b) => b.toString(16).padStart(2, "0")).join(""), key = location.origin + "/kspweb-bundle/" + hash;
          const old = store && await store.match(key); let made;
          if (old) made = { bytes: new Uint8Array(await old.arrayBuffer()), ready: old.headers.get("X-Ready") === "1" }; else {
            progress("Preparing mod files: " + entry[0].split("/").pop()); await new Promise((r) => setTimeout(r));
            made = Bundles.repack(entry[1]);
            if (store) await store.put(key, new Response(made.bytes, { headers: { "X-Ready": made.ready ? "1" : "0" } })).catch(() => {});
          }
          if (!best || made.ready) best = made;
          if (made.ready) break;
        } catch (err) { log("mods: " + entry[0] + " can't be used: " + err.message); }
      }
      if (best) { for (const entry of group) entry[1] = best.bytes; done++; }
    }
    if (done) log("mods: " + done + " asset bundles made ready for the browser");
  }

  // The game could only get sounds from the website. Those of a mod are in its zip, so the browser
  // unpacks them here, and Plugins.addSounds gives them to the game.
  async function unpackSounds(data) {
    const files = data.filter(([path]) => SOUND.test(path)), room = files.length && new OfflineAudioContext(2, 1, 32000);
    return (await Promise.all(files.map(async ([path, bytes]) => {
      try { return { name: path.replace(SOUND, ""), buffer: await room.decodeAudioData(bytes.slice().buffer) }; } catch (_) { log("mods: the browser can't play " + path); return null; }
    }))).filter(Boolean);
  }

  function addPrepared() {
    if (!prepared) return;
    const mods = prepared; prepared = null;
    try {
      const result = expected = applyMods(mods);
      watchLoading();
      log("mods:", (result.names.length > 6 ? result.names.length + " mods" : result.names.join(", ")) + ":", result.applied, "patches,", result.own, "new parts,", result.parts - result.own, "changed parts,", result.dragged, "drag shapes,", result.files, "files,", Math.round(result.size / 1e6), "MB, stock files dropped:", Math.round(result.freed / 1e6), "MB");
      if (result.missing.length) log("mods: plugin features left out:", result.missing.join(", "));
      note("Loading " + several(result.names) + "...", 6);
    } catch (error) { modsFailed(error); }
  }

  // One broken part can stop the whole game from loading. Remember its name when
  // that happens, and leave it out the next time.
  const SKIP = "kspwebSkipParts";
  const skipped = () => { try { return JSON.parse(localStorage.getItem(SKIP)) || []; } catch (e) { return []; } };
  // The game skips a part when it does not know its tab or its kind.
  const TABS = ["none", "Propulsion", "Control", "Structural", "Aero", "Utility", "Science", "Pods", "FuelTank", "Engine", "Communication", "Electrical", "Ground", "Thermal", "Payload", "Coupling", "Cargo", "Robotics"];
  function readable(n, tab) {
    if (tab && !/^-?\d+$/.test(tab[1].trim())) tab[1] = TABS.find((t) => t.toLowerCase() === tab[1].trim().toLowerCase()) || (/deprecated|hidden/i.test(tab[1]) ? "none" : "Utility");
    // So does one with "2010.9" or "10,000" where a plain number has to be.
    n.vals = n.vals.filter((v) => {
      const whole = /^(entryCost|subcategory|CrewCapacity|stageOffset|childStageOffset)$/.test(v[0]);
      if (!whole && !/^(cost|mass|rescaleFactor|maxTemp|skinMaxTemp|crashTolerance|breakingForce|breakingTorque|maximum_drag|minimum_drag|angularDrag)$/.test(v[0])) return true;
      if ((whole ? /^[+-]?\d+$/ : /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i).test(v[1].trim())) return true;
      const x = parseFloat(v[1].replace(/(\d),(?=\d{3}\b)/g, "$1"));
      v[1] = String(whole ? Math.round(x) : x);
      return Number.isFinite(x);
    });
    const kind = n.vals.find(([k]) => k === "module");
    if (!kind || /^(Part|CompoundPart)$/.test(kind[1].trim())) return;
    const lift = MM.value(n, "deflectionLiftCoeff");
    if (kind[1].trim() === "Winglet" && lift) n.nodes.push({ name: "MODULE", vals: [["name", "ModuleLiftingSurface"], ["deflectionLiftCoeff", lift], ["dragAtMaxAoA", "0.5"], ["dragAtMinAoA", "0.0"]], nodes: [] });
    kind[1] = "Part";
  }
  const urlOf = (path, n) => path.slice(GAMEDATA.length).replace(/\.cfg$/i, "") + "/" + (MM.value(n, "name") || "");
  let compiling = "", stuckTimer = 0, originalError = null;
  function watchLoading() {
    if (originalError) return;
    originalError = console.error;
    console.error = function (...args) {
      originalError.apply(console, args);
      if (/^PartCompiler: Cannot compile part/.test(String(args[0])) && expected && expected.urls.has(compiling)) { loaded.parts--; loaded.failed.push(compiling.split("/").pop()); }
      if (!compiling || !/Exception|RuntimeError/.test(String(args[0]))) return;
      const at = compiling;
      clearTimeout(stuckTimer);
      stuckTimer = setTimeout(() => { if (compiling === at) stuckOn(at); }, 15000);
    };
  }
  function stopWatching() {
    clearTimeout(stuckTimer);
    if (originalError) console.error = originalError;
    originalError = null; compiling = "";
  }
  function stuckOn(url) {
    const list = skipped(), name = url.split("/").pop(), fixable = !url.startsWith("Squad") && !list.includes(url);
    if (fixable) localStorage.setItem(SKIP, JSON.stringify([...list, url]));
    log("mods: loading stopped at", url);
    note(fixable ? "The part " + name + " stopped the game from loading. Reload the page and press Play. It will be left out." + (pluginsOn() ? " If it happens again, switch Plugins off." : "") : "A mod stopped the game from loading. Reload the page and turn on “Stock parts only”, or remove the newest mod." + (pluginsOn() ? " Switching Plugins off may help too." : ""), 0);
  }

  // The game names every model and part it loads.
  const loaded = { models: 0, parts: 0, failed: [] };
  function countLoaded(line) {
    if (!expected) return;
    const now = /^PartLoader: Compiling (?:Part|Internal Prop|Internal Space) '(.+)'/.exec(line), model = /^Load\(Model\): '?([^\/']+)\//.exec(line);
    if (now) { compiling = now[1]; if (expected.urls.has(compiling)) loaded.parts++; }
    else if (model && expected.folders.has(model[1].toLowerCase())) loaded.models++;
  }
  function reportLoaded() {
    stopWatching();
    if (!expected) return;
    const { names, parts, own, absent } = expected;
    log("mods: the game loaded", loaded.models, "models and", loaded.parts, "of", own, "new parts");
    if (loaded.failed.length) log("mods: the game skipped", loaded.failed.join(", "));
    if (!loaded.models) note("The game did not load " + several(names) + ".", 15);
    else note(absent.length ? "Some parts were left out. They also need " + absent.join(" and ") + "." : several(names) + " added: " + parts + " parts.", absent.length ? 12 : 6);
    expected = null;
  }

  // --- the "My mods" window in the launcher
  function el(tag, props = {}, ...children) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...children);
    return e;
  }
  const megabytes = (n) => Math.max(1, Math.round(n / 1e6)) + " MB";

  // What is switched on needs about this much memory in the game.
  const memoryOf = (mod) => mod.memory || Math.round(mod.size * 1.6 / (mod.shrink ? 2 * mod.shrink : 1));
  const ROOM = 0.9e9; // with 1.2 GB, 2100 parts, the main menu had 0.2 of the 4 GB left
  let modsTab = "installed";

  async function showMods(message = "", tab = modsTab) {
    modsTab = tab;
    const old = document.getElementById("kspwebMods"), mods = await listMods().catch(() => null);
    const status = el("p", { id: "kspwebModsStatus", textContent: message });
    status.setAttribute("role", "status");
    const close = () => win.remove();
    const tabs = el("div", { className: "kw-tabs" }, ...[["installed", "Installed (" + (mods || []).length + ")"], ["catalog", "Get part mods"]].map(([id, label]) => {
      const b = el("button", { textContent: label, onclick: () => showMods("", id) });
      b.setAttribute("aria-pressed", String(id === tab));
      return b;
    }));
    const stock = el("input", { type: "checkbox", checked: stockOnly(), onchange: () => { setStockOnly(stock.checked); meter(); } });
    const plugins = el("input", { type: "checkbox", checked: pluginsOn(), onchange: () => { setPlugins(plugins.checked); showMods("", tab); } });
    const room = el("p", { className: "kw-small", id: "kspwebModsRoom" });
    async function meter() {
      const on = (await listMods().catch(() => [])).filter((m) => m.on && !m.pictures), size = on.reduce((n, m) => n + memoryOf(m), 0), count = on.filter((m) => !m.helper).length;
      room.textContent = stockOnly() ? "Stock parts only: the game starts without your part mods." : !count ? "No part mods are switched on." : count + (count === 1 ? " mod" : " mods") + " switched on, " + on.reduce((n, m) => n + m.parts, 0).toLocaleString("en") + " parts, about " + megabytes(size) + " of memory." + (size > ROOM ? " That is a lot. If the game runs out of memory, switch some off." : "");
      room.classList.toggle("kw-warn", size > ROOM && !stockOnly());
    }
    const body = el("div", { className: "kw-body" });
    const win = el("div", { id: "kspwebMods", onclick: (e) => { if (e.target === win) close(); }, onkeydown: (e) => { if (e.key === "Escape") close(); } },
      el("div", { className: "kw-box" + (tab === "catalog" ? " kw-wide" : "") },
        el("h2", { textContent: "My mods" }), tabs,
        el("label", { className: "kw-stock" }, stock, el("span", {}, el("strong", { textContent: "Stock parts only" }), " for the fastest loading. Your mods stay installed.")),
        el("label", { className: "kw-stock" }, plugins, el("span", {}, el("strong", { textContent: "Run plugins" }), " (experimental). Runs the code of imported mods. Starting takes longer.")),
        body, status, room,
        el("div", { className: "kw-row kw-end" },
          el("button", { textContent: "Import ZIP...", disabled: !mods, onclick: () => document.getElementById("zipPicker").click() }),
          el("button", { textContent: "Done", onclick: close }))));
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-label", "My mods");
    if (!mods) body.append(el("p", { textContent: "This browser is blocking storage, so mods can't be saved here." }));
    else if (tab === "catalog") showCatalog(body, status, meter, new Map(mods.map((m) => [m.id, m])));
    else body.append(installedList(mods, meter));
    meter();
    if (old) old.remove();
    document.body.append(win);
    win.querySelector(tab === "catalog" ? ".kw-tabs [aria-pressed=true]" : ".kw-end button:last-child").focus();
  }

  function installedList(mods, changed) {
    const change = async (mod, key, value) => { mod[key] = value; await saveMod(mod); changed(); };
    const lacks = (mod, all) => (pluginsOn() ? (mod.wants || []).filter((name) => !WE_HELP.test(name) && name !== "0Harmony" && !all.some((m) => m.on && (m.gives || []).includes(name))) : []);
    if (!mods.length) return el("p", {}, "No mods yet. Open ", el("strong", { textContent: "Get part mods" }), " to add some with one click, or import the same zip you would download for desktop KSP. If the mod has a plugin (.dll), also turn on “Run plugins”.");
    return el("ul", {}, ...mods.map((mod) => {
      const box = el("input", { type: "checkbox", checked: mod.on, onchange: () => change(mod, "on", box.checked) });
      const size = el("select", { onchange: () => change(mod, "shrink", +size.value) },
        ...[["Full textures (most memory)", 0], ["Half size textures", 1], ["Quarter size textures", 2]].map(([label, value]) => el("option", { value, textContent: label, selected: mod.shrink === value })));
      size.setAttribute("aria-label", "Texture size for " + mod.name);
      const names = Object.keys(mod.groups).sort(), fromCatalog = mod.id.startsWith(PACK);
      return el("li", {},
        el("div", { className: "kw-row" },
          el("label", {}, box, el("strong", { textContent: mod.name })), mod.pictures ? el("span", { textContent: "Sparks and smoke for the flames" }) : fromCatalog ? el("span", { textContent: mod.parts ? mod.parts + " parts, " + megabytes(mod.memory) : "Used by other mods" }) : size,
          el("button", { textContent: "Remove", onclick: async () => { await removeMod(mod.id); showMods(mod.name + " was removed."); } })),
        names.length > 1 ? el("details", {}, el("summary", { textContent: "Choose part types" }),
          el("div", { className: "kw-groups" }, ...names.map((name) => {
            const g = el("input", { type: "checkbox", checked: mod.groups[name], onchange: () => { mod.groups[name] = g.checked; saveMod(mod); } });
            return el("label", {}, g, name.replace(/([a-z])([A-Z])/g, "$1 $2"));
          }))) : "",
        (mod.plugins || []).length ? el("p", { className: "kw-small", textContent: (pluginsOn() ? "Its plugin will run: " : "Its plugin is off: ") + mod.plugins.map((f) => f.split("/").pop()).join(", ") + (pluginsOn() ? "" : ". Turn on “Run plugins” to use it.") }) : "",
        lacks(mod, mods).length ? el("p", { className: "kw-small", textContent: "Its plugin also wants " + lacks(mod, mods).join(", ") + ". Without that, some of it may not work." }) : "",
        (mod.native || []).length ? el("p", { className: "kw-small", textContent: "Won't work here: " + mod.native.join(", ") + (mod.native.length > 1 ? " are" : " is") + " machine code for a desktop computer, which no browser can run. The rest of the mod is used." }) : "",
        mod.harmony && pluginsOn() ? el("p", { className: "kw-small", textContent: "Its plugin also changes the game's own code while it runs (with “Harmony”). Those changes can't be made in a browser, so some features will be missing." }) : "",
        mod.missing.length && !(pluginsOn() && (mod.plugins || []).length) ? el("details", {}, el("summary", { textContent: ((mod.plugins || []).length ? "Some features need its plugin (" : "Some features need plugin code and won't work (") + mod.missing.length + ")" }), el("p", { textContent: mod.missing.join(", ") })) : "");
    }));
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
    const stock = el("button", { className: "tool", id: "tbStockOnly", title: "Start without part mods. Your mods stay installed.", onclick: () => { setStockOnly(!stockOnly()); if (document.getElementById("kspwebMods")) showMods(); } });
    stock.innerHTML = '<svg viewBox="0 0 24 24"><path d="M13 2L5 13h6l-1 9 8-12h-6z" fill="#ffd257" stroke="#333"/></svg><span class="tool-label"></span>';
    button.after(stock);
    const plugins = el("button", { className: "tool", id: "tbPlugins", title: "Run the code (.dll) of imported mods. Starting takes longer.", onclick: () => { setPlugins(!pluginsOn()); if (document.getElementById("kspwebMods")) showMods(); } });
    plugins.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 2v6M16 2v6" stroke="#333" stroke-width="2"/><path d="M5 8h14v4a7 7 0 0 1-14 0z" fill="#9fd08a" stroke="#333"/><path d="M12 19v4" stroke="#333" stroke-width="2"/></svg><span class="tool-label"></span>';
    stock.after(plugins);
    setStockOnly(stockOnly());
    setPlugins(pluginsOn());
    document.head.append(el("style", { textContent: `
      #kspwebMods { position: fixed; inset: 0; z-index: 3000; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.35); font: 14px/1.45 "Segoe UI", system-ui, sans-serif; color: #222; }
      #kspwebMods .kw-box { display: flex; flex-direction: column; width: min(640px, 92vw); max-height: 90vh; overflow: hidden; box-sizing: border-box; padding: 20px; background: #f0f0f0; border: 1px solid #888; border-radius: 6px; box-shadow: 0 8px 30px rgba(0,0,0,.35); }
      #kspwebMods h2 { margin: 0 0 12px; font-size: 20px; } #kspwebMods p { margin: 8px 0; font-size: 14px; } #kspwebMods .kw-small { font-size: 13px; color: #555; }
      #kspwebMods ul { list-style: none; margin: 0; padding: 0; } #kspwebMods li { padding: 12px; margin-bottom: 8px; background: #fff; border: 1px solid #ccc; border-radius: 4px; }
      #kspwebMods .kw-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; } #kspwebMods .kw-row label { flex: 1 1 160px; }
      #kspwebMods .kw-end { justify-content: flex-end; margin-top: 14px; } #kspwebMods label { display: flex; align-items: center; gap: 7px; font-size: 14px; }
      #kspwebMods label:before, #kspwebMods label:after { content: none; } #kspwebMods input[type=checkbox] { position: static; opacity: 1; appearance: auto; width: 16px; height: 16px; margin: 0; }
      #kspwebMods summary { margin-top: 8px; cursor: pointer; font-size: 13px; } #kspwebMods .kw-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; padding: 8px 0 0; }
      #kspwebMods button, #kspwebMods select { font-size: 14px; min-height: 30px; padding: 2px 12px; } #kspwebModsStatus:empty { display: none; } #kspwebModsStatus { font-weight: 600; }
      #kspwebMods .kw-wide { width: min(1060px, 96vw); height: 90vh; } #kspwebMods .kw-body { flex: 1 1 auto; min-height: 80px; overflow: auto; margin-top: 10px; }
      #kspwebMods .kw-tabs { display: flex; gap: 6px; border-bottom: 1px solid #aaa; margin-bottom: 10px; } #kspwebMods .kw-tabs button { border: 1px solid #aaa; border-bottom: 0; border-radius: 4px 4px 0 0; background: #ddd; color: #222; padding: 6px 14px; margin-bottom: -1px; cursor: pointer; }
      #kspwebMods .kw-tabs [aria-pressed=true] { background: #f0f0f0; font-weight: 600; padding-bottom: 7px; } #kspwebMods .kw-stock { flex: none; } #kspwebMods .kw-warn { color: #9a3b00; font-weight: 600; }
      #kspwebMods .kw-tools { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding-bottom: 10px; background: #f0f0f0; } #kspwebMods .kw-tools input { flex: 1 1 200px; min-height: 32px; box-sizing: border-box; padding: 4px 10px; font-size: 14px; border: 1px solid #999; border-radius: 3px; background: #fff; color: #222; }
      #kspwebMods .kw-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(225px, 1fr)); gap: 10px; } #kspwebMods .kw-card { display: flex; flex-direction: column; background: #fff; border: 1px solid #ccc; border-radius: 4px; overflow: hidden; }
      #kspwebMods .kw-card.kw-have { border-color: #3d8b3d; box-shadow: 0 0 0 1px #3d8b3d; } #kspwebMods .kw-card img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; object-fit: cover; background: #2b3038; }
      #kspwebMods .kw-card div { display: flex; flex-direction: column; flex: 1; gap: 3px; padding: 9px 10px 10px; } #kspwebMods .kw-card strong { font-size: 15px; line-height: 1.25; } #kspwebMods .kw-card p { margin: 0; font-size: 13px; line-height: 1.35; } #kspwebMods .kw-card .kw-about { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; margin: 3px 0; }
      #kspwebMods .kw-card button, #kspwebMods .kw-card .kw-open { margin-top: auto; align-self: flex-start; cursor: pointer; } #kspwebMods a { color: #0b4f8a; } #kspwebMods h3 { margin: 22px 0 4px; font-size: 16px; } #kspwebMods .kw-row { flex: none; } #kspwebMods :focus-visible { outline: 2px solid #0b62b0; outline-offset: 1px; }` }));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addModsButton);
  else addModsButton();
