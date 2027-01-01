// ==UserScript==
// @name         KSPWeb Fixes
// @namespace    kspweb-fixes
// @version      0.10.0
// @license      GPL-3.0-only
// @description  Bug fixes for KSPWeb: double fuel, missing drag, white VAB, invisible water, right-click menus, F5 quicksave, typing in text boxes, mod toggles, clouds. Also imports KSP mods from their zip.
// @match        https://ksp.ishotupa.school/*
// @run-at       document-start
// @inject-into  page
// @noframes
// @grant        none
// ==/UserScript==

(function () {
  "use strict";

  const log = (...a) => console.log("[KSPWeb Fixes]", ...a);
  const canvas = () => document.getElementById("unityCanvas");
  const gameRunning = () => {
    const box = document.getElementById("unityContainer");
    return !!box && box.style.display === "block";
  };

  // A short note on the page, so you can tell whether the fixes are on.
  function note(text, seconds = 6) {
    const show = () => {
      const old = document.getElementById("kspwebFixesNote");
      if (old) old.remove();
      const el = document.createElement("div");
      el.id = "kspwebFixesNote";
      el.setAttribute("role", "status");
      el.textContent = text;
      el.style.cssText = "position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:2147483647;" +
        "max-width:90vw;padding:12px 18px;border-radius:4px;background:#e3b11c;color:#202326;" +
        "font:600 16px/1.35 system-ui,sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.4);pointer-events:none";
      document.body.append(el);
      if (seconds) setTimeout(() => el.remove(), seconds * 1000);
    };
    if (document.body) show();
    else document.addEventListener("DOMContentLoaded", show);
  }

  // This can start from Tampermonkey, from the bookmark, or from both. It must
  // only run once, and it must be here before the game starts loading.
  if (window.__kspwebFixes) return note("The fixes are already on.");
  if (window.createUnityInstance) return note("Too late for this run. Reload, then click the bookmark before you press Play.");
  window.__kspwebFixes = true;
  note("Fixes are on. Press Play.");

  // ---------------------------------------------------------------------------
  // Fix 1: mod toggles do nothing (every mod is always loaded)
  //
  // The launcher declares its own `var history = []`, which shadows
  // window.history. Its history.replaceState("?mods=...") call then throws, a
  // try/catch hides it, and the game never sees the mod list. That variable is
  // private, but it is an array, so giving arrays a replaceState that forwards
  // to the real one repairs the call.
  //
  // kOS always stays on: without it the game throws an error while loading the
  // main menu and none of the menu buttons work.
  // ---------------------------------------------------------------------------
  Object.defineProperty(Array.prototype, "replaceState", {
    configurable: true,
    enumerable: false,
    writable: true,
    value: function (state, title, url) {
      const target = new URL(url, location.href);
      const mods = (target.searchParams.get("mods") || "").split(",").filter((m) => m && m !== "none");
      if (!mods.includes("kos")) mods.push("kos");
      target.searchParams.set("mods", mods.join(","));
      window.history.replaceState(state, title, target.pathname + target.search);
      log("mod list passed to the game:", new URLSearchParams(location.search).get("mods"));
    },
  });

  // ---------------------------------------------------------------------------
  // Fix 2: browser shortcuts firing instead of game keys (F5 reloads the page)
  //
  // Only the browser's default action is cancelled. The event still reaches the
  // game. F11, F12 and copy/paste are left alone on purpose.
  // ---------------------------------------------------------------------------
  const GAME_KEYS = new Set([
    "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10",
    "Tab", "Space", "Backspace", "Slash", "Quote",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  ]);
  // Ctrl is throttle-down, so Ctrl + a flight key is easy to hit by accident.
  const CTRL_KEYS = new Set([
    "KeyS", "KeyD", "KeyA", "KeyE", "KeyR", "KeyF", "KeyG", "KeyH", "KeyJ",
    "KeyK", "KeyL", "KeyO", "KeyP", "KeyU", "KeyB", "KeyM", "KeyZ", "KeyY",
  ]);
  const isTextInput = (el) => !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

  window.addEventListener("keydown", (e) => {
    if (!gameRunning() || isTextInput(e.target)) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl ? !e.shiftKey && CTRL_KEYS.has(e.code) : GAME_KEYS.has(e.code)) e.preventDefault();
  }, true);

  // Browsers do not let a page block Ctrl+W, so ask before the tab closes.
  window.addEventListener("beforeunload", (e) => {
    if (!gameRunning()) return;
    e.preventDefault();
    e.returnValue = "";
  });

  // ---------------------------------------------------------------------------
  // Fix 3: cannot type in text boxes
  //
  // Clicking a text box makes the game ask for a keyboard, but it only opens at
  // the next touch, which a mouse never sends. Ctrl+click (Cmd+click on a Mac)
  // does the normal click and then taps the same spot, which opens a typing bar
  // at the bottom of the screen. Press Enter to confirm.
  // ---------------------------------------------------------------------------
  function sendTouch(type, x, y) {
    const target = canvas();
    const touch = {
      identifier: 1, target,
      clientX: x, clientY: y, pageX: x, pageY: y,
      screenX: x, screenY: y, force: 1, radiusX: 1, radiusY: 1, rotationAngle: 0,
    };
    const active = type === "touchend" ? [] : [touch];
    // A plain Event, because the Touch constructor is missing on some desktops.
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(e, {
      touches: { value: active },
      targetTouches: { value: active },
      changedTouches: { value: [touch] },
      ctrlKey: { value: false }, shiftKey: { value: false },
      altKey: { value: false }, metaKey: { value: false },
    });
    target.dispatchEvent(e);
  }

  // One tap is not always enough, so repeat until the typing bar shows up.
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const typingBarOpen = () => isTextInput(document.activeElement);
  let tapping = false;
  async function tap(x, y) {
    if (tapping) return;
    tapping = true;
    try {
      await wait(500); // let the game handle the click first
      for (let tries = 0; tries < 3 && !typingBarOpen(); tries++) {
        sendTouch("touchstart", x, y);
        await wait(300); // long enough to be seen at a low frame rate
        sendTouch("touchend", x, y);
        for (let i = 0; i < 10 && !typingBarOpen(); i++) await wait(100);
      }
    } finally {
      tapping = false;
    }
  }

  window.addEventListener("mouseup", (e) => {
    if (!gameRunning() || e.target !== canvas() || e.button !== 0) return;
    if (e.ctrlKey || e.metaKey) tap(e.clientX, e.clientY);
  }, true);

  // The game listens for keys on the whole window, so letters typed in the bar
  // would also steer menus. This runs before the game's own listener. Typing
  // still works, but Enter has to be handled here.
  const isTypingBar = (el) => isTextInput(el) && !el.closest("#ckan, #modalBg");
  for (const type of ["keydown", "keypress", "keyup"]) {
    window.addEventListener(type, (e) => {
      if (!gameRunning() || !isTypingBar(e.target)) return;
      if (/^(Tab|F7|F8)$/.test(e.key) && e.target.closest(".kspwebWindow")) return; // these open and close the windows of this script
      e.stopImmediatePropagation();
      if (type === "keydown" && e.key === "Enter" && e.target.tagName === "INPUT") e.target.blur();
    }, true);
  }

  // When the typing bar closes, focus is left on the page and the game stops
  // hearing the keyboard. Hand it back.
  window.addEventListener("focusout", (e) => {
    if (!gameRunning() || !isTextInput(e.target)) return;
    setTimeout(() => {
      if (document.activeElement === document.body) canvas().focus();
    }, 350);
  }, true);

  // ---------------------------------------------------------------------------
  // Fix 5: right-clicking a part does not open its menu
  //
  // KSP ignores a right-click if the button seems to be held too long. At a low
  // frame rate a normal click already looks too long. So the press is held back
  // and delivered together with the release. If the mouse moves or the button
  // stays down, it is a camera drag and the press is delivered right away.
  // ---------------------------------------------------------------------------
  const RIGHT = 2, CLICK_MS = 400, DRAG_PX = 6;
  let press = null;
  function releasePress() {
    if (!press) return;
    const { event, timer } = press;
    press = null;
    clearTimeout(timer);
    const copy = new MouseEvent("mousedown", event);
    copy.fromPatch = true;
    canvas().dispatchEvent(copy);
  }
  window.addEventListener("mousedown", (e) => {
    if (e.fromPatch || e.button !== RIGHT || !gameRunning() || e.target !== canvas()) return;
    e.stopImmediatePropagation();
    press = { event: e, timer: setTimeout(releasePress, CLICK_MS) };
  }, true);
  window.addEventListener("mousemove", (e) => {
    if (press && Math.hypot(e.clientX - press.event.clientX, e.clientY - press.event.clientY) > DRAG_PX) releasePress();
  }, true);
  window.addEventListener("mouseup", (e) => { if (e.button === RIGHT) releasePress(); }, true);

  // ---------------------------------------------------------------------------
  // Fix 4: almost no atmospheric drag
  //
  // PartDatabase.cfg stores each part's drag shape: for 6 sides, the area, how
  // blunt it is, and its depth. The copy shipped with the port was generated by
  // a broken renderer: bluntness is 0.498 (mid-gray) everywhere and the areas
  // are wrong. DRAG_DATA holds area and bluntness measured from the part models.
  // Only shapes that still show the 0.498 signature are replaced, so this does
  // nothing once the port ships good data.
  // ---------------------------------------------------------------------------
  const DRAG_DATA = /*DRAG_DATA*/{};
  let gameContext = null;
  let gameModule = null;

  document.addEventListener("load", (e) => {
    if (!/Build\.loader\.js/.test((e.target && e.target.src) || "")) return;
    const create = window.createUnityInstance;
    window.createUnityInstance = (canvasEl, config, onProgress) => {
      Plugins.decide();
      config.preRun = [(m) => { gameModule = m; Plugins.prepare(m, holdForMods(m)); }].concat(config.preRun || []);
      return create(canvasEl, config, onProgress);
    };
  }, true);

  // The game's file system is private, but creating a file returns its node, and
  // from there the whole tree is reachable.
  let fsRoot = null;
  function findFile(path) {
    if (!fsRoot) {
      fsRoot = gameModule.FS_createDataFile("/tmp", "kspweb-fixes-probe", "x", true, true, true);
      while (fsRoot.parent !== fsRoot) fsRoot = fsRoot.parent;
    }
    let node = fsRoot;
    for (const part of path.split("/").filter(Boolean)) {
      node = node && node.contents && node.contents[part];
      if (node && node.mounted) node = node.mounted.root;
    }
    return node || null;
  }

  function fixDragText(text) {
    let fixed = 0;
    const out = text.split(/^(?=PART\s*$)/m).map((block) => {
      const url = /url\s*=\s*(\S.*)/.exec(block);
      const shapes = url && DRAG_DATA[url[1].trim().replace("Squad/Parts/", "")];
      if (!shapes) return block;
      let i = 0;
      return block.replace(/(cube\s*=\s*)(.+)/g, (line, head, body) => {
        const good = shapes[i++];
        const v = body.split(",").map((s) => s.trim());
        const at = v.length - 24; // values start after the optional name
        if (!good || at < 0) return line;
        for (let f = 0; f < 6; f++) {
          const blunt = Number(v[at + f * 3 + 1]);
          if (blunt !== 0 && Math.abs(blunt - 0.498) > 0.002) return line;
        }
        for (let f = 0; f < 6; f++) {
          v[at + f * 3] = good[f * 2];
          v[at + f * 3 + 1] = good[f * 2 + 1];
        }
        fixed++;
        return head + v.join(", ");
      });
    }).join("");
    return { out, fixed };
  }

  function fixDrag() {
    const file = findFile("/ksp/userdata/PartDatabase.cfg");
    if (!file) return log("drag: PartDatabase.cfg not found, skipped");
    const text = new TextDecoder().decode(Uint8Array.from(file.contents.subarray(0, file.usedBytes)));
    const { out, fixed } = fixDragText(text);
    if (fixed) {
      file.contents = new TextEncoder().encode(out);
      file.usedBytes = file.contents.length;
    }
    log("drag: corrected", fixed, "part shapes");
  }

  // ---------------------------------------------------------------------------
  // Fix 9: EVE is on, but there are no clouds
  //
  // Three things stop them. After loading, the port deletes all textures to save
  // memory, but EVE only reads its cloud textures later. The cloud settings also
  // name textures that were never shipped, and use a shadow shader that is not in
  // the build. EVE drops a whole layer for any of these.
  // ---------------------------------------------------------------------------
  const CLOUDS = "/ksp/GameData/StockVolumetricClouds/Clouds/";
  const cloudTextures = [];
  let cloudConfig = null; // the settings as they were, for the volumetric clouds
  function keepClouds() {
    const settings = findFile(CLOUDS + "clouds.cfg");
    if (!settings) return;
    for (const { path, node } of filesIn(CLOUDS + "Textures/")) if (/\.ktex$/.test(path)) cloudTextures.push([path, contentOf(node)]);
    const lost = (v) => /^StockVolumetricClouds\//.test(v) && !findFile(GAMEDATA + v + ".ktex");
    const prune = (n) => {
      n.vals = n.vals.filter(([, v]) => !lost(v));
      n.nodes = n.nodes.filter((c) => c.name !== "shadowMaterial" && !c.vals.some(([k, v]) => k === "value" && lost(v)));
      n.nodes.forEach(prune);
    };
    const doc = MM.parse(text(contentOf(settings)));
    cloudConfig = MM.parse(MM.print(doc));
    for (const list of doc.nodes) for (const layer of list.nodes) {
      if (!layer.nodes.some((c) => c.name === "layer2D")) continue;
      // The volumetric version does nothing in this build, the flat one works.
      layer.nodes = layer.nodes.filter((c) => c.name !== "layerRaymarchedVolumeV5");
      prune(layer);
    }
    setContent(settings, new TextEncoder().encode(MM.print(doc)));
  }
  function restoreClouds() {
    for (const [path, bytes] of cloudTextures) addFile(path, bytes);
    if (cloudTextures.length) log("clouds: kept", cloudTextures.length, "textures for EVE");
    cloudTextures.length = 0;
  }

  // ---------------------------------------------------------------------------
  // Fix 10: broken models and textures once the game uses more than 2 GB
  //
  // Addresses above 2 GB reach JavaScript as negative numbers. The port corrects
  // that in most places, but not where it hands memory to WebGL 2, so the browser
  // refuses the data. Only switched on when the memory gets that big.
  // ---------------------------------------------------------------------------
  function fixBigMemory() {
    const gl = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype;
    if (!gl) return;
    const fix = (name, view, index) => {
      const original = gl[name];
      if (!original) return;
      gl[name] = function (...args) {
        const heap = args[view];
        if (args[index] < 0 && ArrayBuffer.isView(heap)) {
          args[view] = heap.subarray(args[index] + 2 ** 32 / heap.BYTES_PER_ELEMENT);
          args[index] = 0;
        }
        return original.apply(this, args);
      };
    };
    // name, position of the memory, position of the address
    for (const type of ["fv", "iv", "uiv"]) for (const n of [1, 2, 3, 4]) fix("uniform" + n + type, 1, 2);
    for (const name of ["uniformMatrix2fv", "uniformMatrix3fv", "uniformMatrix4fv", "clearBufferfv", "clearBufferiv", "clearBufferuiv", "getBufferSubData", "bufferSubData"]) fix(name, 2, 3);
    fix("bufferData", 1, 3);
    fix("readPixels", 6, 7);
    fix("texImage2D", 8, 9); fix("texSubImage2D", 8, 9); fix("texImage3D", 9, 10); fix("texSubImage3D", 10, 11);
    fix("compressedTexImage2D", 6, 7); fix("compressedTexSubImage2D", 7, 8); fix("compressedTexImage3D", 7, 8); fix("compressedTexSubImage3D", 9, 10);
    log("more than 2 GB of memory in use: fixed how it reaches the graphics card");
  }
  const growMemory = WebAssembly.Memory.prototype.grow;
  WebAssembly.Memory.prototype.grow = function (pages) {
    const before = growMemory.call(this, pages);
    if (this.buffer.byteLength > 2 ** 31) { WebAssembly.Memory.prototype.grow = growMemory; attempt("big memory fix", fixBigMemory); }
    return before;
  };

  // The game's own messages say how far it is.
  const attempt = (name, work) => { try { work(); } catch (err) { console.error("[KSPWeb Fixes] " + name + " failed:", err); } };
  const originalLog = console.log;
  console.log = function (...args) {
    originalLog.apply(console, args);
    const line = typeof args[0] === "string" ? args[0] : "";
    if (line.includes("[KSPWeb] Virtual filesystem ready")) { // unpacked, parts not loaded yet
      attempt("drag fix", fixDrag);
      attempt("cloud fix", keepClouds);
      attempt("mods", addPrepared);
      attempt("plugins", Plugins.showFiles);
    } else if (line.includes("AssemblyLoader: Loading assemblies")) { // the game looks for mods with a plugin
      attempt("plugins", Plugins.register);
    } else if (line.includes("[ModuleManager] The files are loaded")) {
      attempt("sounds", Plugins.addSounds);
    } else if (line.includes("[KSPWeb] Reclaimed")) { // everything loaded, files deleted
      attempt("cloud fix", restoreClouds);
      attempt("mods", forgetAdded);
    } else if (/Scene Change : From LOADING/.test(line)) { // the main menu opens
      console.log = originalLog;
      attempt("mods", reportLoaded);
      attempt("graphics", startGraphics);
    } else countLoaded(line);
  };

  // ---------------------------------------------------------------------------
  // Fix 6: every part has its fuel (and all other resources) twice
  //
  // A new part should copy its resource list from the part template. The port
  // runs on a newer Unity, which already copies half of that list by itself, so
  // the game thinks the list is ready. Loading the ship then does not find the
  // fuel in it and adds it again. The check is inside Part.SetupResources in the
  // compiled game, so it is replaced while the game downloads: always rebuild
  // the list, and drop the second copy used for delta-v so it is rebuilt too.
  //
  // Code is found by pattern ("??" = any byte), not by position. If a future
  // version of the port changes this code, nothing is touched.
  // ---------------------------------------------------------------------------
  const CODE_PATCHES = [{
    name: "double fuel",
    //     block block | this.resources != null      | && IsValid -> skip   | end
    find: "02 40 02 40 20 00 28 02 a8 0b 22 01 04 40 20 01 41 00 10 ?? ?? 0d 01 0b 41 00 21 01 02 40 20 00 28 02 40 22 02 45 0d 00",
    //                 this.simulationResources = null, then do nothing
    put:  "02 40 02 40 20 00 41 00 36 02 ac 0b 01 01 01 01 01 01 01 01 01 01 01 01",
  }].map((p) => ({
    name: p.name, hits: 0,
    find: p.find.split(" ").map((h) => (h === "??" ? -1 : parseInt(h, 16))),
    put: p.put.split(" ").map((h) => parseInt(h, 16)),
  }));
  const LONGEST = Math.max(...CODE_PATCHES.map((p) => p.find.length));

  function patchCode(bytes) {
    for (const p of CODE_PATCHES) {
      const { find, put } = p, n = find.length, last = bytes.length - n;
      for (let i = bytes.indexOf(find[0]); i >= 0 && i <= last; i = bytes.indexOf(find[0], i + 1)) {
        let k = 1;
        while (k < n && (find[k] < 0 || bytes[i + k] === find[k])) k++;
        if (k === n) { bytes.set(put, i); p.hits++; }
      }
    }
  }

  const instantiateStreaming = WebAssembly.instantiateStreaming;
  if (instantiateStreaming) {
    WebAssembly.instantiateStreaming = async function (source, imports) {
      const response = await source;
      if (!/Build\.wasm/.test(response.url) || !response.body) return instantiateStreaming.call(WebAssembly, response, imports);
      // Work on the stream, so the browser can still compile while downloading.
      // The end of each piece is kept back in case a pattern crosses the edge.
      let kept = new Uint8Array(0);
      const open = Plugins.on ? Plugins.opener() : (piece) => piece;
      if (Plugins.on) imports = Plugins.watchErrors(imports);
      const patched = response.body.pipeThrough(new TransformStream({
        transform(part, out) {
          const piece = open(part);
          if (!piece.length) return;
          const bytes = new Uint8Array(kept.length + piece.length);
          bytes.set(kept);
          bytes.set(piece, kept.length);
          patchCode(bytes);
          const ready = Math.max(0, bytes.length - LONGEST);
          kept = bytes.slice(ready);
          if (ready) out.enqueue(bytes.subarray(0, ready));
        },
        flush(out) {
          out.enqueue(kept);
          for (const p of CODE_PATCHES) log(p.name + ":", p.hits === 1 ? "game code patched" : "not patched, found " + p.hits + " matches");
        },
      }));
      const game = await instantiateStreaming.call(WebAssembly, new Response(patched, { headers: { "Content-Type": "application/wasm" } }), imports);
      Plugins.started(game.instance);
      return game;
    };
  }

  // ---------------------------------------------------------------------------
  // Fix 7: the inside of the VAB and SPH is solid white
  //
  // Two mistakes in the port's converted shaders:
  //
  // a) Swapped values. Several values travel from vertex to fragment shader
  //    packed in one vec4, and the first and last component got swapped. The fog
  //    amount then holds a piece of the surface direction, so walls and floors
  //    disappear in fog. The shader text is repaired before it is compiled.
  //
  // b) Placeholder shaders. The pass that adds extra lights is missing for some
  //    materials and draws flat gray instead. It is added once per light, which
  //    ends in pure white. Those draws are skipped.
  // ---------------------------------------------------------------------------
  function unswapShader(source) {
    if (!source.includes("phase0_Output")) return source;
    const packed = {};
    const entry = (name) => packed[name] || (packed[name] = { writes: [], reads: [] });
    for (const m of source.matchAll(/\b(phase0_Output\d+_\d+)\.([xyzw]+) = /g)) entry(m[1]).writes.push(m[2]);
    for (const m of source.matchAll(/^\s*vs_\w+ = (phase0_Output\d+_\d+)\.([xyzw]+);/gm)) entry(m[1]).reads.push(m[2]);
    for (const [name, { writes, reads }] of Object.entries(packed)) {
      if (reads.length < 2) continue;
      const first = reads[0], last = reads[reads.length - 1];
      if (!/^x[yz]+$/.test(first) || last.length !== 1) continue;
      // Proof of the swap: x is written alone, and the last component is written
      // together with components of the first value.
      const mixed = writes.some((w) => w.includes(last) && !w.includes("x") && [...w].some((c) => c !== last && first.includes(c)));
      if (!writes.includes("x") || !mixed) continue;
      const swap = (mask) => mask.replace(/./g, (c) => (c === "x" ? last : c === last ? "x" : c));
      source = source.replace(new RegExp("^(\\s*vs_\\w+ = " + name + "\\.)([xyzw]+);", "gm"), (_, head, mask) => head + swap(mask) + ";");
    }
    return source;
  }

  // ---------------------------------------------------------------------------
  // Fix 8: the water surface is invisible
  //
  // _PlanetOpacity is how solid the distant planet model is: 0 near the ground,
  // 1 from space. The terrain fades with (1 - _PlanetOpacity), but the port's
  // ocean shader multiplies with it directly. Near the ground that is 0, so you
  // only see the sea floor.
  // ---------------------------------------------------------------------------
  function showWater(source) {
    if (!/uniform[^;]*\b_oceanOpacity;/.test(source)) return source;
    return source.replace(/(= )_PlanetOpacity;/g, "$11.0 - _PlanetOpacity;");
  }

  // ---------------------------------------------------------------------------
  // Fix 11: rainbow rings on Kerbin from space
  //
  // The port draws planets without writing their depth. The next thing drawn is
  // the far side of the atmosphere, which then shines through the planet, and
  // there its formula runs into infinity, one color after the other. Moons also
  // show through planets. A planet that is faded out (near the ground, where the
  // real terrain takes over) must stay see-through, so it writes "far away".
  // ---------------------------------------------------------------------------
  const PLANET = /uniform[^;]*\b_rimColorRamp;/;
  function solidPlanet(source) {
    if (!PLANET.test(source) || !/uniform[^;]*\b_Opacity;/.test(source) || source.includes("gl_FragDepth")) return source;
    return source.replace(/(\bSV_Target0\.w = _Opacity;)/i, "$1\n    gl_FragDepth = _Opacity < 0.5 ? 1.0 : gl_FragCoord.z;");
  }

  if (window.WebGL2RenderingContext) {
    const gl = WebGL2RenderingContext.prototype;
    const PLACEHOLDER = /SV_TARGET0 = vec4\(0\.5, 0\.5, 0\.5, 1\.0\);\s*return;/i;
    const placeholders = new WeakSet(), planets = new WeakSet();
    let usingPlaceholder = false, usingPlanet = false;
    const { shaderSource, attachShader, useProgram } = gl;

    gl.shaderSource = function (shader, source) {
      if (!gameContext) { gameContext = this; Flames.watch(this); }
      if (PLACEHOLDER.test(source)) placeholders.add(shader);
      const fixed = solidPlanet(showWater(unswapShader(source)));
      if (fixed.includes("gl_FragDepth = _Opacity")) planets.add(shader);
      return shaderSource.call(this, shader, fixed);
    };
    gl.attachShader = function (program, shader) {
      for (const kind of [placeholders, planets]) if (kind.has(shader)) kind.add(program);
      return attachShader.call(this, program, shader);
    };
    gl.useProgram = function (program) {
      usingPlaceholder = !!program && placeholders.has(program);
      usingPlanet = !!program && planets.has(program);
      return useProgram.call(this, program);
    };
    for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
      const draw = gl[name];
      gl[name] = function (a, b, c, d, e) {
        if (usingPlaceholder && this.isEnabled(this.BLEND) && this.getParameter(this.BLEND_SRC_RGB) === this.ONE &&
            this.getParameter(this.BLEND_DST_RGB) === this.ONE) return;
        if (usingPlanet) {
          const solid = this.getParameter(this.DEPTH_WRITEMASK);
          if (!solid) this.depthMask(true);
          draw.call(this, a, b, c, d, e);
          if (!solid) this.depthMask(false);
          return Frame.planetDone();
        }
        return draw.call(this, a, b, c, d, e);
      };
    }
  }

/*MODS*/
  log("loaded");
})();
