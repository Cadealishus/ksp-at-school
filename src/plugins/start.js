  // ---------------------------------------------------------------------------
  // Plugins: real C# mods inside the browser version
  //
  // Only when switched on and a mod with a plugin is installed:
  //   1. While the game downloads, a few of its inner functions are made reachable
  //      and its table of functions may grow.
  //   2. Before the game starts, the plugins are linked into its tables (link.js)
  //      and translated to WebAssembly (compile.js).
  //   3. When the game looks for mods, it is told about the new ones.
  // ---------------------------------------------------------------------------
  const Plugins = (() => {
    // Places of the game's inner functions. They have no names, so they only fit
    // this build of the port: with any other number of functions, plugins stay off.
    const EXTRAS = "/*EXTRAS*/"; // extras/Extras.cs, compiled
    const BUILD = { functions: 119663, types: 1502, stack: 0, errorKind: 3053912 };
    const HELPERS = { init: 1953, initClass: 94165, newObject: 1666, newArray: 1959, box: 1968, isInst: 1967, badCast: 1972, nullError: 1973, rangeError: 1975, raise: 1964, raiseAgain: 1306, findFace: 1367, gridArray: 1960 };
    let on = false, files = [], fits = false, result = null, lastError = 0, environment = null, ready = null;
    let sounds = []; // [{ name, buffer }], unpacked sounds of mods
    const gameReady = new Promise((done) => { ready = done; });
    const METADATA = "/Il2CppData/Metadata/global-metadata.dat";

    // --- 1. the game's file while it arrives: returns the bytes that can go on
    function opener() {
      let held = new Uint8Array(0), done = false;
      return (piece) => {
        if (done) return piece;
        const all = new Uint8Array(held.length + piece.length); all.set(held); all.set(piece, held.length); held = all;
        let p = 8; const parts = [all.subarray(0, 8)], size = (at) => { let v = 0, s = 1, q = at, b; do { if (q >= all.length) return null; b = all[q++]; v += (b & 127) * s; s *= 128; } while (b & 128); return [v, q]; };
        let functions = 0, types = 0;
        while (p < all.length) {
          const id = all[p], n = size(p + 1); if (!n || n[1] + n[0] > all.length) return new Uint8Array(0);
          const from = n[1], to = from + n[0], count = size(from);
          if (id === 1) types = count[0];
          if (id === 3) functions = count[0];
          if (id === 4) { // table: kind, "has an end", smallest, largest
            const copy = all.slice(p, to), low = size(count[1] + 2), high = low[1] - p; for (let k = high; k < copy.length; k++) copy[k] = k < copy.length - 1 ? 0xff : 0x7f; parts.push(copy);
          } else if (id === 7) {
            fits = functions === BUILD.functions && types === BUILD.types;
            if (fits) {
              const more = []; for (const [name, index] of Object.entries(HELPERS)) { const s = "kw_" + name; more.push(s.length, ...new TextEncoder().encode(s), 0); leb(more, index); } more.push(5, ...new TextEncoder().encode("kw_sp"), 3, BUILD.stack);
              const body = []; leb(body, count[0] + Object.keys(HELPERS).length + 1); const head = [7]; leb(head, body.length + (to - count[1]) + more.length);
              parts.push(Uint8Array.from(head), Uint8Array.from(body), all.subarray(count[1], to), Uint8Array.from(more));
            } else parts.push(all.subarray(p, to));
            parts.push(all.subarray(to)); done = true; held = null;
            const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0)); let q = 0; for (const x of parts) { out.set(x, q); q += x.length; } return out;
          } else parts.push(all.subarray(p, to));
          p = to;
        }
        return new Uint8Array(0);
      };
    }
    // The game throws its errors through the browser. Remember which one came last.
    function watchErrors(imports) {
      const env = { ...imports.env }, { __cxa_throw: thrown, __resumeException: again, __cxa_begin_catch: begin } = env;
      env.__cxa_throw = (p, t, d) => { lastError = p; if (debug) tell(p); return thrown(p, t, d); };
      env.__resumeException = (record) => { lastError = gameModule.HEAPU32[record >>> 2]; return again(record); };
      env.__cxa_begin_catch = (record) => { lastError = 0; return begin(record); };
      environment = env;
      return { ...imports, env };
    }
    // To find mistakes: localStorage.kspwebDebug = "1" shows the way to every error.
    const debug = (() => { try { return localStorage.getItem("kspwebDebug") === "1"; } catch (_) { return false; } })();
    function tell(p) {
      try {
        const error = gameModule.HEAPU32[p >>> 2], way = (new Error().stack || "").split("\n").slice(3).map((l) => (/at (?:async )?(.+?) \(wasm/.exec(l) || /wasm-function(\[\d+\])/.exec(l) || [])[1]).filter(Boolean);
        console.warn("[KSPWeb Fixes] error " + Game.classOf(error).name + ": " + Game.stringOf(gameModule.HEAPU32[(error + 16) >>> 2]) + "\n  " + way.slice(0, 40).join(" < "));
      } catch (_) { /* only a helper */ }
    }
    // For a plugin's "catch": which error is flying by? 0: not one of the game's.
    const caught = () => {
      const p = lastError, heap = gameModule.HEAPU32; lastError = 0;
      if (!p || heap[(p - 12) >>> 2] !== BUILD.errorKind) return 0;
      const error = heap[p >>> 2], record = gameModule.asm.malloc(8) >>> 0; // the game's own way to end an error
      gameModule.HEAPU32[record >>> 2] = p; gameModule.HEAPU32[(record + 4) >>> 2] = 0;
      environment.__cxa_begin_catch(record); environment.__cxa_end_catch();
      return error;
    };

    // Asks a plugin something. After an error the game goes on without an answer.
    function ask(self, run, otherwise) {
      const asm = gameModule.asm, top = asm.kw_sp.value;
      try { return run(asm.__indirect_function_table); } catch (err) {
        asm.kw_sp.value = top; const error = caught(); if (!error) throw err;
        log("plugins: " + Game.classOf(self).name + " gave no answer: " + Game.classOf(error).name + " " + Game.stringOf(gameModule.HEAPU32[(error + 16) >>> 2]));
        return otherwise();
      }
    }
    const safeText = (place, self, info) => ask(self, (t) => t.get(place)(self, info), () => { const slot = result.registered[0].nothing; gameModule.asm.kw_init(slot); return gameModule.HEAPU32[slot >>> 2]; });
    const safeNumber = (place, self, x, when, info) => ask(self, (t) => t.get(place)(self, x, when, info), () => 0);

    // --- 2. before the game starts
    async function prepare(m, mods) {
      if (!on) return;
      m.addRunDependency("kspweb-plugins");
      try {
        files = files.concat(await mods);
        if (!files.length) return;
        note("Translating plugins...", 0);
        const game = await gameReady;
        if (!fits) throw new Error("the game was updated, so plugins need an update too");
        let file = null; while (!(file = findFile(METADATA)) || !file.contents || !file.usedBytes) await new Promise((r) => setTimeout(r, 20));
        const started = performance.now(), times = [], lap = (what) => times.push(what + " " + Math.round(performance.now() - started));
        const x = game.exports, bytes = () => new Uint8Array(x.memory.buffer), table = x.__indirect_function_table;
        const known = World(file.contents.slice(0, file.usedBytes), bytes().slice(0, 6 << 20));
        // Some famous mods are already built into the port.
        files = files.filter(({ file, dll }) => {
          const t = dll.t("TypeDef"); let twice = 0; for (let n = 2; n <= t.rows; n++) { const space = t.space(n), d = known.byName.get((space ? space + "." : "") + t.name(n)); if (d) twice++; }
          if (twice * 2 > t.rows || known.images.some((i) => i.name.replace(/\.dll$/, "") === dll.name)) { log("plugins: " + dll.name + " is already part of the game"); return false; }
          return true;
        });
        if (!files.length) return;
        files.push({ file: "ModuleManager.4.2.3.dll", dll: Dll.read(Uint8Array.from(atob(EXTRAS), (c) => c.charCodeAt(0))), extra: true });
        lap("tables");
        const machine = { table: table.length, bytes, alloc: (n) => { const at = x.malloc(n) >>> 0; if (!at) throw new Error("no memory left for plugins"); return at; } };
        const link = (world) => Linker(world, files, machine, { debug: (where, err) => console.warn("[KSPWeb Fixes] plugin code:", where, err) });
        try { result = link(known); } catch (err) {
          // One broken file should not take the others with it. Leave out those that can't even be read.
          const fresh = () => World(file.contents.slice(0, file.usedBytes), bytes().slice(0, 6 << 20)), count = files.length;
          files = files.filter((f) => {
            try { PluginClasses(fresh(), [f]).check(); return true; } catch (why) { log("plugins: " + f.file + " is broken: " + why.message); return false; }
          });
          if (files.length === count) throw err;
          note("Some plugins are broken and were left out.", 10);
          result = link(fresh());
        }
        lap("translated");
        const g = { memory: x.memory, table, sp: x.kw_sp, caught, safeText, safeNumber };
        for (const n of Object.keys(HELPERS)) g[n] = x["kw_" + n];
        table.grow(result.table);
        result.instance = (await WebAssembly.instantiate(result.wasm, { g })).instance;
        file.contents = result.metadata; file.usedBytes = result.metadata.length;
        // Unity's own list of files with scripts. What is in it can be used by the windows in asset bundles.
        const list = findFile("/ScriptingAssemblies.json"), names = JSON.parse(new TextDecoder().decode(list.contents.slice(0, list.usedBytes)));
        for (const f of files) { names.names.push(f.dll.name + ".dll"); names.types.push(16); }
        setContent(list, new TextEncoder().encode(JSON.stringify(names)));
        serveFiles();
        log("plugins: " + (files.length - 1) + " linked into the game, " + result.compiler.functions.length + " functions, " + Math.round(performance.now() - started) + " ms (" + times.join(", ") + ")");
        for (const p of result.problems) log("plugins: " + p.plugin + ": " + p.what);
        for (const [what, who] of result.notes) log("plugins: " + what + " (" + [...who].slice(0, 3).join(", ") + (who.size > 3 ? " and " + (who.size - 3) + " more" : "") + ")");
      } catch (err) {
        result = null; console.error("[KSPWeb Fixes] plugins failed, the game starts without them:", err); note("The plugins could not be used: " + err.message, 15);
      } finally { m.removeRunDependency("kspweb-plugins"); }
    }
    // Plugins may also ask for a file like for a web page: "file:///ksp/GameData/..."
    function serveFiles() {
      const ask = window.fetch;
      window.fetch = function (what, how) {
        const url = String((what && what.url) || what);
        if (!url.startsWith("file:")) return ask.apply(this, arguments);
        let path = new URL(url.replace(/^file:\/*/, "file:///")).pathname; try { path = decodeURIComponent(path); } catch (_) { /* a real % */ } // this also follows the ".." in it
        const file = findFile(path.replace(/^\/GameData\//, "/ksp/GameData/")), bytes = file && file.contents && file.contents.slice(0, file.usedBytes);
        return Promise.resolve(bytes ? new Response(bytes, { status: 200, headers: { "Content-Length": String(bytes.length), "Content-Type": "application/octet-stream" } }) : new Response(null, { status: 404 }));
      };
    }
    // Plugins look for their files in "/GameData", the port keeps them in "/ksp/GameData".
    function showFiles() {
      if (!result || findFile("/GameData") || !findFile("/ksp/GameData")) return;
      gameModule.FS_createPath("/", "GameData", true, true);
      findFile("/").contents.GameData.mounted = { root: findFile("/ksp/GameData") };
    }

    // --- 3. the game goes through its list of mods: add ours
    function register() {
      if (!result) return;
      const asm = gameModule.asm, table = asm.__indirect_function_table, code = (type, name, count) => table.get(result.world.byName.get(type).methods.find((m) => m.name === name && m.count === count).code);
      const open = (slot) => { asm.kw_init(slot); return gameModule.HEAPU32[slot >>> 2]; };
      const known = new Map();
      for (const p of result.registered) {
        const type = code("System.Type", "GetTypeFromHandle", 1)(open(p.any) + 16, 0), assembly = code("System.RuntimeType", "get_Assembly", 0)(type, 0);
        code("AssemblyLoader", "RegisterCompiledAssembly", 6)(assembly, open(p.title), open(p.title), ...p.version, 0);
        known.set(assembly, p);
      }
      // The port guesses the names and places from the title. Plugins look for their files with these.
      const fields = (type) => Object.fromEntries(result.world.byName.get(type).fields.map((f) => [f.name, f.offset])), heap = () => gameModule.HEAPU32, get = (at, offset) => heap()[(at + offset) >>> 2];
      const F = fields("AssemblyLoader/LoadedAssembly"), list = get(get(Game.cls("AssemblyLoader").at, 92) + fields("AssemblyLoader").loadedAssemblies, 0), items = get(list, fields("AssemblyLoader/LoadedAssembyList").assemblies);
      for (let k = 0; k < get(items, 12); k++) {
        const one = get(get(items, 8) + 16, 4 * k), p = known.get(get(one, F["<assembly>k__BackingField"])); if (!p) continue;
        for (const [name, text] of [["name", p.title], ["dllName", p.title], ["url", p.url], ["path", p.path]]) heap()[(one + F["<" + name + ">k__BackingField"]) >>> 2] = open(text);
      }
      log("plugins: " + (result.registered.length - 1) + " registered with the game");
    }
    // --- 4. the files are loaded, the parts are next: hand over the sounds of mods
    function addSounds() {
      if (!result || !sounds.length) return;
      const asm = gameModule.asm, table = asm.__indirect_function_table, code = (name) => table.get(result.compiler.functions.find((f) => f.name === "ModSounds." + name).place);
      const newText = table.get(result.world.byName.get("System.String").methods.find((m) => m.name === "FastAllocateString" && m.count === 1).code);
      for (const { name, buffer } of sounds) {
        const n = buffer.numberOfChannels, at = (code("Room")(buffer.length * n, 0) + 16) >>> 2, out = gameModule.HEAPF32;
        for (let c = 0; c < n; c++) { const from = buffer.getChannelData(c); for (let k = 0; k < from.length; k++) out[at + k * n + c] = from[k]; }
        const text = newText(name.length, 0); for (let k = 0; k < name.length; k++) gameModule.HEAPU16[((text + 12) >>> 1) + k] = name.charCodeAt(k);
        code("Add")(text, n, buffer.sampleRate, 0);
      }
      log("plugins: " + sounds.length + " sounds of mods added"); sounds = [];
    }
    return {
      register, showFiles, addSounds,
      set sounds(list) { sounds = list; },
      get on() { return on; }, get result() { return result; },
      decide() { on = on || (pluginsOn() && !stockOnly() && localStorage.getItem("kspwebMods") === "1"); }, // has to be known before the game downloads
      use(list) { files = list.map((f) => ({ file: f.file, dll: Dll.read(f.bytes) })); on = files.length > 0; }, // for tests
      opener, watchErrors, prepare, started: (instance) => ready(instance),
    };
  })();
