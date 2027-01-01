  // ---------------------------------------------------------------------------
  // Talking to the game's own code
  //
  // The game was C# before it was compiled, and it still carries a table with the
  // names of its classes, fields and functions. With that table a script can read
  // a field or call a function by its C# name, for example
  //   Game.cls("Orbit").method("SetOrbit", 8)
  // If a name is not there (a new version of the port), it fails with an error
  // instead of writing to the wrong place.
  // ---------------------------------------------------------------------------
  const Game = (() => {
    const u32 = (at) => gameModule.HEAPU32[at >>> 2], i32 = (at) => gameModule.HEAP32[at >>> 2];
    const f32 = (at) => gameModule.HEAPF32[at >>> 2], f64 = (at) => gameModule.HEAPF64[at >>> 3], u8 = (at) => gameModule.HEAPU8[at >>> 0];
    const setU32 = (at, v) => { gameModule.HEAPU32[at >>> 2] = v; }, setF64 = (at, v) => { gameModule.HEAPF64[at >>> 3] = v; }, setF32 = (at, v) => { gameModule.HEAPF32[at >>> 2] = v; };
    const cstr = (at) => { const h = gameModule.HEAPU8, end = h.indexOf(0, at); return text(h.slice(at, Math.min(end, at + 200))); };
    // Places in the engine's own records (Il2CppClass, FieldInfo, MethodInfo).
    const CLASS = { name: 8, space: 12, parent: 44, self: 60, fields: 64, methods: 76, statics: 92 };
    const METHOD = { code: 0, name: 12, owner: 16, params: 46 };
    let names = null; const classes = new Map();

    function findNames() {
      const h = gameModule.HEAPU32;
      for (let i = h.indexOf(0xfab11baf); i >= 0; i = h.indexOf(0xfab11baf, i + 1)) {
        if (h[i + 1] < 27 || h[i + 1] > 40 || h[i + 2] > 4096) continue;
        return { from: i * 4 + h[i + 6], to: i * 4 + h[i + 6] + h[i + 7] };
      }
      throw new Error("the game's name table was not found");
    }
    function namePlace(name) {
      names = names || findNames();
      const h = gameModule.HEAPU8, want = [0, ...new TextEncoder().encode(name), 0];
      for (let i = h.indexOf(want[1], names.from); i >= 0 && i < names.to; i = h.indexOf(want[1], i + 1)) {
        if (want.every((b, k) => h[i - 1 + k] === b)) return i;
      }
      return 0;
    }

    function cls(name, space = "") {
      const key = space + "." + name;
      if (classes.has(key)) return classes.get(key);
      const at = namePlace(name), h = gameModule.HEAPU32;
      for (let i = at ? h.indexOf(at) : -1; i >= 0; i = h.indexOf(at, i + 1)) {
        const c = i * 4 - CLASS.name;
        if (u32(c + CLASS.self) === c && u32(c + CLASS.space) && cstr(u32(c + CLASS.space)) === space) {
          const found = wrap(c, name);
          classes.set(key, found);
          return found;
        }
      }
      throw new Error("the game has no " + name + " yet");
    }

    function wrap(at, name) {
      const fields = new Map();
      for (let c = at; c; c = u32(c + CLASS.parent)) {
        for (let f = u32(c + CLASS.fields); f && u32(f + 8) === c; f += 20) { const n = cstr(u32(f)); if (!fields.has(n)) fields.set(n, u32(f + 12)); }
      }
      const offset = (field) => { if (!fields.has(field)) throw new Error("no " + name + "." + field); return fields.get(field); };
      const methods = new Map();
      const method = (wanted, params) => {
        const key = wanted + "/" + params;
        if (methods.has(key)) return methods.get(key);
        for (let c = at; c; c = u32(c + CLASS.parent)) {
          for (let m = u32(c + CLASS.methods), info; m && (info = u32(m)) && u32(info + METHOD.owner) === c; m += 4) {
            if (u8(info + METHOD.params) !== params || cstr(u32(info + METHOD.name)) !== wanted) continue;
            const code = gameModule.asm.__indirect_function_table.get(u32(info + METHOD.code));
            const call = (...args) => code(...args, info);
            methods.set(key, call);
            return call;
          }
        }
        throw new Error("no " + name + "." + wanted + " with " + params + " values");
      };
      return { at, name, fields, offset, method, statics: () => u32(at + CLASS.statics), isOf: (object) => { for (let c = object ? u32(object) : 0; c; c = u32(c + CLASS.parent)) if (c === at) return true; return false; } };
    }
    const classOf = (object) => { const c = u32(object); if (!classes.has(c)) classes.set(c, wrap(c, cstr(u32(c + CLASS.name)))); return classes.get(c); };
    const at = (object, field) => object + classOf(object).offset(field);
    const stringOf = (s) => (s ? String.fromCharCode(...gameModule.HEAPU16.subarray((s + 12) >>> 1, ((s + 12) >>> 1) + i32(s + 8))) : "");
    const list = (l) => { const size = i32(at(l, "_size")), items = u32(at(l, "_items")); return Array.from({ length: size }, (_, i) => u32(items + 16 + i * 4)); };
    const vec = (p) => [f64(p), f64(p + 8), f64(p + 16)];
    // Values that are bigger than one number travel through the game's stack.
    function withStack(work) {
      const top = gameModule.stackSave();
      try { return work((bytes) => (gameModule.stackAlloc(bytes + 8) + 7) & ~7); } finally { gameModule.stackRestore(top); }
    }
    return { cls, classOf, at, u32, i32, u8, f32, f64, setU32, setF32, setF64, stringOf, list, vec, withStack, cstr };
  })();
