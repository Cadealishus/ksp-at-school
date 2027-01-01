  // ---------------------------------------------------------------------------
  // From C# instructions to WebAssembly
  //
  // A plugin's instructions are written for a machine that keeps its values on a
  // stack. Each function becomes one WebAssembly function that works on the
  // game's own memory and calls the game's functions directly, just like the
  // code of the game itself.
  //
  //   - Numbers and objects live in WebAssembly variables.
  //   - Structs (and variables whose address is needed) live in the game's stack.
  //   - Loops and branches are rebuilt from the jumps (after Norman Ramsey,
  //     "Beyond Relooper", 2022). Code that jumps too wildly gets a switch in a loop.
  //   - Something the port no longer has becomes an error at that place, so the
  //     rest of the plugin keeps working.
  // ---------------------------------------------------------------------------
  const WT = { i: 0x7f, j: 0x7e, f: 0x7d, d: 0x7c };
  const leb = (out, v) => { v >>>= 0; while (v > 127) { out.push((v & 127) | 128); v >>>= 7; } out.push(v); };
  const sleb = (out, v) => { v |= 0; for (;;) { const b = v & 127; v >>= 7; if ((v === 0 && !(b & 64)) || (v === -1 && b & 64)) { out.push(b); return; } out.push(b | 128); } };
  const sleb64 = (out, v) => { v = BigInt.asIntN(64, v); for (;;) { const b = Number(v & 127n); v >>= 7n; if ((v === 0n && !(b & 64)) || (v === -1n && b & 64)) { out.push(b); return; } out.push(b | 128); } };
  const float32 = new DataView(new ArrayBuffer(8));
  const OBJECT = { cls: 0, head: 8 }, ARRAY = { bounds: 8, length: 12, data: 16 };
  const KLASS = { statics: 92, ready: 116, faces: 88, faceCount: 182, vtable: 192 };
  const INFO = { code: 0, virtual: 4, invoker: 8, flags: 40, params: 46, bits: 47 };
  const DELEGATE = { code: 8, invoke: 12, target: 16, method: 20, multicast: 28, self: 32, list: 60 };

  // how long the value after an instruction is, and how to read it
  const IL_SHAPE = (() => {
    const s = new Array(512).fill("");
    for (const o of [0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13]) s[o] = "u1";
    s[0x1f] = "i1"; s[0x20] = "i4"; s[0x21] = "i8"; s[0x22] = "r4"; s[0x23] = "r8"; s[0x45] = "switch"; s[0xdd] = "br4"; s[0xde] = "br1";
    for (let o = 0x2b; o <= 0x37; o++) s[o] = "br1";
    for (let o = 0x38; o <= 0x44; o++) s[o] = "br4";
    for (const o of [0x27, 0x28, 0x29, 0x6f, 0x70, 0x71, 0x72, 0x73, 0x74, 0x75, 0x79, 0x7b, 0x7c, 0x7d, 0x7e, 0x7f, 0x80, 0x81, 0x8c, 0x8d, 0x8f, 0xa3, 0xa4, 0xa5, 0xc2, 0xc6, 0xd0, 0x106, 0x107, 0x115, 0x116, 0x11c]) s[o] = "i4";
    for (const o of [0x109, 0x10a, 0x10b, 0x10c, 0x10d, 0x10e]) s[o] = "u2";
    s[0x112] = "u1"; s[0x119] = "u1";
    return s;
  })();

  function Compiler(world, classes, link) {
    const { simple, named, fill, layout, single, plain, isStruct, isValue, isObject, travel, signature } = world;
    const types = [], typeIndex = new Map(), functions = [], queue = [], known = new Map(), notes = new Map(), helpers = {};
    const T = (sig) => { let i = typeIndex.get(sig); if (i === undefined) { i = types.length; types.push(sig); typeIndex.set(sig, i); } return i; };
    // what the WebAssembly module takes from the game (see GAME_HELPERS) and from this script
    const IMPORTS = [["init", "vi"], ["initClass", "vi"], ["newObject", "ii"], ["newArray", "iii"], ["box", "iii"], ["isInst", "iii"], ["badCast", "vii"], ["nullError", "v"], ["rangeError", "v"], ["raise", "vii"], ["raiseAgain", "vi"], ["findFace", "iiii"], ["caught", "i"], ["safeText", "iiii"], ["safeNumber", "fiifii"], ["gridArray", "iii"]];
    const IMPORT = Object.fromEntries(IMPORTS.map(([n], i) => [n, i]));
    const note = (what, where) => { if (!notes.has(what)) notes.set(what, new Set()); notes.get(what).add(where); };
    const addFunction = (sig, name, make) => { const f = { index: IMPORTS.length + functions.length, sig, name, make, bytes: null, place: 0 }; functions.push(f); return f; };
    // a place in the game's table of functions, so the game can call it too
    const tabled = (f) => f.place || (f.place = link.tablePlace(f));
    const kind = (t) => { t = plain(t); return t.k === "i8" || t.k === "u8" ? "j" : t.k === "r4" ? "f" : t.k === "r8" ? "d" : t.k === "typedref" || isStruct(t) ? "S" : "i"; };

    // --- small functions every plugin needs
    function helper(name) {
      if (helpers[name]) return helpers[name].index;
      const b = [], op = (...x) => b.push(...x), i32 = (v) => { b.push(0x41); sleb(b, v); }, mem = (o, at) => { b.push(o, 0); leb(b, at); };
      const make = {
        // (object, interface, number) -> where the function is
        face: ["iiii", "iii", () => { // locals 3: class, 4: list, 5: end
          op(0x20, 0); mem(0x28, 0); op(0x22, 3); mem(0x28, KLASS.faces); op(0x22, 4); op(0x20, 3); mem(0x2f, KLASS.faceCount); i32(3); op(0x74, 0x6a, 0x21, 5);
          op(0x02, 0x40, 0x03, 0x40, 0x20, 4, 0x20, 5, 0x46, 0x0d, 1); op(0x20, 4); mem(0x28, 0); op(0x20, 1, 0x46, 0x04, 0x40); op(0x20, 3); op(0x20, 4); mem(0x28, 4); op(0x20, 2, 0x6a); i32(3); op(0x74, 0x6a); i32(KLASS.vtable); op(0x6a, 0x0f, 0x0b);
          op(0x20, 4); i32(8); op(0x6a, 0x21, 4, 0x0c, 0, 0x0b, 0x0b); op(0x20, 0, 0x20, 1, 0x20, 2, 0x10); leb(b, IMPORT.findFace);
        }],
        // (list): fills in everything one function needs, the first time it runs
        prepare: ["vi", "ii", () => { // 1: place, 2: end
          op(0x20, 0); i32(8); op(0x6a, 0x22, 1); op(0x20, 0); mem(0x28, 4); i32(2); op(0x74, 0x6a, 0x21, 2);
          op(0x02, 0x40, 0x03, 0x40, 0x20, 1, 0x20, 2, 0x46, 0x0d, 1); op(0x20, 1); mem(0x28, 0); op(0x10); leb(b, IMPORT.init); op(0x20, 1); i32(4); op(0x6a, 0x21, 1, 0x0c, 0, 0x0b, 0x0b); op(0x20, 0); i32(1); mem(0x36, 0);
        }],
        // (class, constructor, text): makes an error and throws it
        fail: ["viii", "i", () => {
          op(0x20, 0, 0x10); leb(b, IMPORT.init); op(0x20, 2, 0x10); leb(b, IMPORT.init); op(0x20, 0); mem(0x28, 0); op(0x10); leb(b, IMPORT.newObject); op(0x22, 3); op(0x20, 2); mem(0x28, 0); i32(0); op(0x20, 1, 0x11); leb(b, T("viii")); op(0); op(0x20, 3); i32(0); op(0x10); leb(b, IMPORT.raise); op(0x00);
        }],
        cast: ["iii", "i", () => { // (object, class)
          op(0x20, 0, 0x45, 0x04, 0x40); i32(0); op(0x0f, 0x0b); op(0x20, 0); mem(0x28, 0); op(0x20, 1, 0x46, 0x04, 0x40, 0x20, 0, 0x0f, 0x0b); op(0x20, 0, 0x20, 1, 0x10); leb(b, IMPORT.isInst); op(0x22, 2, 0x45, 0x04, 0x40, 0x20, 0, 0x20, 1, 0x10); leb(b, IMPORT.badCast); op(0x00, 0x0b, 0x20, 2);
        }],
        is: ["iii", "", () => { op(0x20, 0, 0x45, 0x04, 0x40); i32(0); op(0x0f, 0x0b); op(0x20, 0); mem(0x28, 0); op(0x20, 1, 0x46, 0x04, 0x40, 0x20, 0, 0x0f, 0x0b); op(0x20, 0, 0x20, 1, 0x10); leb(b, IMPORT.isInst); }],
      }[name];
      const f = addFunction(make[0], "helper " + name, null);
      helpers[name] = f;
      make[2]();
      const head = []; if (make[1]) { head.push(1); leb(head, make[1].length); head.push(0x7f); } else head.push(0);
      f.bytes = [...head, ...b, 0x0b];
      return f.index;
    }

    // --- the functions of the plugins
    const keyOf = (m, owner, margs) => m.i + ":" + (owner.args || []).map((a) => a.id).join() + "/" + margs.map((a) => a.id).join();
    function functionFor(m, owner, margs = []) {
      const key = keyOf(m, owner, margs);
      if (known.has(key)) return known.get(key);
      if (depthOf([...(owner.args || []), ...margs]) > 14) throw new Error("types inside types without end");
      const params = m.params.map((p) => fill(p, owner.args, margs)), returns = fill(m.returns, owner.args, margs);
      const f = addFunction(signature(!m.static, params, returns), classes.show(owner) + "." + m.name, null);
      Object.assign(f, { m, owner, margs, params, returns });
      known.set(key, f);
      queue.push(f);
      if (owner.args && owner.args.length && !owner.seen) { owner.seen = true; for (const e of classes.vtable(owner).entries) if (e && !e.m.game && !e.m.abstract && !e.m.genericCount) functionFor(e.m, e.owner || owner); }
      if ((owner.args && owner.args.length) || margs.length) link.genericFunction(f);
      if (m.name !== ".cctor") firstRun(owner);
      return f;
    }
    // The game runs a class's static constructor by itself, but only finds it if it is in the tables.
    function firstRun(t) { const d = t.def; if (d && !d.game && !d.missing && d.hasCctor && t.args && t.args.length) functionFor(d.methods.find((q) => q.name === ".cctor"), t); }
    // "MakeGenericMethod" picks types while the game runs, when it is too late to translate anything. The name of the function
    // is a text nearby, and the rules for its type say which classes can come, so all of those are made ready.
    function foresee(p, code) {
      const calls = code.some((c) => { if (c.op !== 0x28 && c.op !== 0x6f) return false; const r = classes.member(p, c.arg); return r.m && r.m.game && r.m.name === "MakeGenericMethod"; }); if (!calls) return;
      const names = new Set(code.filter((c) => c.op === 0x72).map((c) => p.dll.userString(c.arg & 0xffffff))), rules = p.dll.t("GenericParamConstraint");
      for (const d of p.defs) for (const m of d.methods) {
        if (m.genericCount !== 1 || d.genericCount || m.abstract || !names.has(m.name)) continue;
        const row = p.methodGenerics.get(m.row)[0], need = []; for (let r = 1; r <= rules.rows; r++) if (rules.owner(r) === row) need.push(classes.tokenType(p, rules.type(r)));
        if (!need.length) continue;
        const fits = (t) => need.every((n) => { for (const c of classes.chain(t)) if (c === n || classes.facesOf(c).includes(n)) return true; return false; });
        for (const q of classes.plugins) for (const c of q.defs) if (!c.broken && !c.genericCount && !c.isInterface && !(c.flags & 0x80) && fits(named(c))) functionFor(m, named(d), [named(c)]);
      }
    }
    const depthOf = (list) => list.reduce((d, t) => Math.max(d, 1 + depthOf(t.args || (t.of ? [t.of] : []))), 0);

    function compileAll() {
      for (const p of classes.plugins) for (const d of p.defs) {
        if (d.broken || d.genericCount) continue;
        const owner = named(d);
        for (const m of d.methods) if (!m.abstract && !m.genericCount) functionFor(m, owner);
        // Unity calls functions like "Awake" by their name, also those that come from a generic parent.
        for (let t = d.parent; t && t.def && !t.def.game && !t.def.missing; t = t.def.parent && fill(t.def.parent, t.args)) if (t.args && t.args.length) for (const m of t.def.methods) if (!m.abstract && !m.genericCount) functionFor(m, t);
      }
      while (queue.length) {
        const f = queue.shift();
        try { f.bytes = Body(f); } catch (err) {
          note("cannot translate: " + String(err.message || err).slice(0, 120), f.name);
          if (link.debug) link.debug(f.name, err);
          f.bytes = failing(f, "This function of the plugin could not be translated: " + f.name);
        }
      }
    }
    function failing(f, text, error = "System.NotSupportedException") {
      const b = [0]; emitFail(b, error, text); b.push(0x00, 0x0b); return b;
    }
    function emitFail(b, error, text) {
      // Not every kind of error can carry a text in the browser version: then the one it is based on fills it in.
      const d = world.byName.get(error) || world.byName.get("System.Exception"); let ctor = null;
      for (let x = d; x && !ctor; x = x.parent && (x.parent.def || world.defOf(x.parent))) ctor = x.methods.find((m) => m.name === ".ctor" && m.count === 1 && m.params[0].k === "string" && m.code);
      const c = link.slot("class", named(d)), s = link.slot("text", text), h = helper("fail");
      b.push(0x41); sleb(b, c); b.push(0x41); sleb(b, ctor.code); b.push(0x41); sleb(b, s); b.push(0x10); leb(b, h);
    }

    // =========================================================================
    // one function
    // =========================================================================
    function Body(f) {
      const { m, owner, margs, params, returns } = f, { dll } = m.plugin, out = [], wasmLocals = [];
      const ft = (t) => fill(t, owner.args, margs);
      const sret = travel(returns) === "S", paramBase = (sret ? 1 : 0) + (m.static ? 0 : 1), paramCount = paramBase + params.length + 1;
      const op = (...x) => { for (const v of x) out.push(v); };
      const i32 = (v) => { out.push(0x41); sleb(out, v); }, get = (l) => { out.push(0x20); leb(out, l); }, set = (l) => { out.push(0x21); leb(out, l); }, tee = (l) => { out.push(0x22); leb(out, l); };
      const mem = (o, at) => { out.push(o, 0); leb(out, at); }, call = (i) => { out.push(0x10); leb(out, i); }, imp = (name) => call(IMPORT[name]);
      const local = (k) => { wasmLocals.push(k); return paramCount + wasmLocals.length - 1; };
      const maker = m.owner.parent && m.owner.parent.def && m.owner.parent.def.fullName === "System.MulticastDelegate";
      if (m.iflags & 3 && !maker) return failing(f, "Not in the browser: " + f.name);
      if (m.iflags & 3 || (m.owner.parent && m.owner.parent.def && m.owner.parent.def.fullName === "System.MulticastDelegate")) return delegateBody(f);
      if (m.flags & 0x2000 || !m.rva) return failing(f, "The plugin wants to run a program from outside the game: " + m.name, "System.DllNotFoundException");

      // --- read the function
      const at = dll.place(m.rva), head = dll.bytes[at], v = dll.view;
      let codeAt, codeSize, localTypes = [], clauses = [];
      if ((head & 3) === 2) { codeAt = at + 1; codeSize = head >> 2; } else {
        const flags = v.getUint16(at, true), sig = v.getUint32(at + 8, true); codeSize = v.getUint32(at + 4, true); codeAt = at + 12;
        if (sig) localTypes = Dll.reader(dll.blob(dll.t("StandAloneSig").sig(sig & 0xffffff))).locals().map((t) => ft(classes.typeOf(m.plugin, t)));
        if (flags & 8) for (let p = (codeAt + codeSize + 3) & ~3, more = true; more;) {
          const k = dll.bytes[p], fat = k & 0x40, size = fat ? v.getUint32(p, true) >>> 8 : dll.bytes[p + 1]; more = !!(k & 0x80);
          if (k & 1) for (let q = p + 4; q + (fat ? 24 : 12) <= p + size; q += fat ? 24 : 12) {
            const r = fat ? Array.from({ length: 6 }, (_, n) => v.getUint32(q + n * 4, true)) : [v.getUint16(q, true), v.getUint16(q + 2, true), dll.bytes[q + 4], v.getUint16(q + 5, true), dll.bytes[q + 7], v.getUint32(q + 8, true)];
            clauses.push({ kind: r[0] & 7, from: r[1], to: r[1] + r[2], hfrom: r[3], hto: r[3] + r[4], extra: r[5] });
          }
          p = (p + size + 3) & ~3;
        }
      }
      const code = [], index = new Map();
      for (let p = codeAt; p < codeAt + codeSize;) {
        const ins = { at: p - codeAt, op: dll.bytes[p++], arg: 0, next: 0 };
        if (ins.op === 0xfe) ins.op = 0x100 + dll.bytes[p++];
        switch (IL_SHAPE[ins.op]) {
          case "u1": ins.arg = dll.bytes[p++]; break; case "i1": ins.arg = v.getInt8(p++); break; case "u2": ins.arg = v.getUint16(p, true); p += 2; break;
          case "i4": ins.arg = v.getInt32(p, true); p += 4; break; case "i8": ins.arg = v.getBigInt64(p, true); p += 8; break; case "r4": ins.arg = v.getFloat32(p, true); p += 4; break; case "r8": ins.arg = v.getFloat64(p, true); p += 8; break;
          case "br1": ins.arg = p + 1 + v.getInt8(p) - codeAt; p++; break; case "br4": ins.arg = p + 4 + v.getInt32(p, true) - codeAt; p += 4; break;
          case "switch": { const n = v.getUint32(p, true), base = p + 4 + n * 4 - codeAt; ins.arg = Array.from({ length: n }, (_, k) => base + v.getInt32(p + 4 + k * 4, true)); p += 4 + n * 4; break; }
        }
        ins.next = p - codeAt; index.set(ins.at, code.length); code.push(ins);
      }
      foresee(m.plugin, code);

      // --- where the variables live
      const exposed = new Set();
      for (const c of code) { if (c.op === 0x12 || c.op === 0x10d) exposed.add("l" + c.arg); if (c.op === 0x0f || c.op === 0x10a) exposed.add("a" + c.arg); }
      const fp = local("i"); let frame = 0;
      const room = (size, align = 8) => { align = Math.max(align, 4); frame = Math.ceil(frame / align) * align; const p = frame; frame += size; return p; };
      const roomFor = (t) => { const l = layout(t); return room(l.size, l.align); };
      const vars = localTypes.map((t, n) => { const k = kind(t); return k === "S" || exposed.has("l" + n) ? { t, k, frame: roomFor(t), exposed: exposed.has("l" + n) } : { t, k, l: local(k) }; });
      const cleared = frame; // these start as zero
      const args = []; const prologue = [];
      if (!m.static) { const t = owner.def.isStruct ? world.of("ref", owner) : owner; args.push({ t, k: "i", l: sret ? 1 : 0, self: true }); }
      params.forEach((t, n) => {
        const k = kind(t), l = paramBase + n, one = k === "S" && single(t);
        if (k === "S" && !one) args.push({ t, k, l, exposed: exposed.has("a" + args.length) });
        else if (k === "S" || exposed.has("a" + args.length)) { const a = { t, k, frame: roomFor(t), exposed: exposed.has("a" + args.length) }; prologue.push([a, l, one || t]); args.push(a); } else args.push({ t, k, l });
      });
      if (!m.static && exposed.has("a0")) { const a = { t: args[0].t, k: "i", frame: room(4), exposed: true }; prologue.push([a, args[0].l, simple("object")]); args[0] = a; }

      // --- the stack of values
      let stack = [];
      const temps = new Map(), scratch = new Map();
      const temp = (d, k) => { const key = d + k; if (!temps.has(key)) temps.set(key, local(k)); return temps.get(key); };
      const tempStruct = (d, t) => { const key = d + "S" + t.id; if (!temps.has(key)) temps.set(key, roomFor(t)); return temps.get(key); };
      const spare = (k, n = 0) => { const key = k + n; if (!scratch.has(key)) scratch.set(key, local(k)); return scratch.get(key); };
      const push = (k, t) => { const l = temp(stack.length, k); set(l); stack.push({ k, l, t }); };
      const pushConst = (k, c, more) => stack.push({ k, c, ...more });
      const pop = () => { if (!stack.length) throw new Error("the stack is empty"); return stack.pop(); };
      const address = (e) => { if (e.frame !== undefined) { get(fp); if (e.frame) { i32(e.frame); op(0x6a); } } else get(e.l); };
      const load = (e, want = e.k) => { // puts a value where WebAssembly expects it
        if (e.c !== undefined) { if (e.k === "i") i32(e.c); else if (e.k === "j") { op(0x42); sleb64(out, e.c); } else if (e.k === "f") { op(0x43); float32.setFloat32(0, e.c, true); for (let n = 0; n < 4; n++) op(float32.getUint8(n)); } else { op(0x44); float32.setFloat64(0, e.c, true); for (let n = 0; n < 8; n++) op(float32.getUint8(n)); } } else if (e.k === "S") { address(e); return; } else get(e.l);
        if (want !== e.k) convert(e.k, want);
      };
      const convert = (from, to) => { const c = { fd: 0xbb, df: 0xb6, ij: 0xac, ji: 0xa7, id: 0xb7, if: 0xb2, jd: 0xb9, jf: 0xb4 }[from + to]; if (!c) throw new Error("cannot use " + from + " as " + to); op(c); };
      const loadOp = (t, at2 = 0) => { t = plain(t); mem({ bool: 0x2d, u1: 0x2d, i1: 0x2c, char: 0x2f, u2: 0x2f, i2: 0x2e, i8: 0x29, u8: 0x29, r4: 0x2a, r8: 0x2b }[t.k] || 0x28, at2); };
      const storeOp = (t, at2 = 0) => { t = plain(t); mem({ bool: 0x3a, u1: 0x3a, i1: 0x3a, char: 0x3b, u2: 0x3b, i2: 0x3b, i8: 0x37, u8: 0x37, r4: 0x38, r8: 0x39 }[t.k] || 0x36, at2); };
      // copies a struct; both addresses are already in variables
      const copy = (to, toAt, from, fromAt, size) => {
        if (size > 64) { get(to); if (toAt) { i32(toAt); op(0x6a); } get(from); if (fromAt) { i32(fromAt); op(0x6a); } i32(size); op(0xfc, 10, 0, 0); return; }
        for (let n = 0; n < size;) { const w = size - n >= 8 ? [8, 0x29, 0x37] : size - n >= 4 ? [4, 0x28, 0x36] : size - n >= 2 ? [2, 0x2f, 0x3b] : [1, 0x2d, 0x3a]; get(to); get(from); mem(w[1], fromAt + n); mem(w[2], toAt + n); n += w[0]; }
      };
      const clear = (to, toAt, size) => { if (size > 64) { get(to); if (toAt) { i32(toAt); op(0x6a); } i32(0); i32(size); op(0xfc, 11, 0); return; } for (let n = 0; n < size;) { const w = size - n >= 8 ? [8, 0x37] : size - n >= 4 ? [4, 0x36] : size - n >= 2 ? [2, 0x3b] : [1, 0x3a]; get(to); if (w[0] === 8) op(0x42, 0); else i32(0); mem(w[1], toAt + n); n += w[0]; } };
      const copyEntry = (e, toLocal, toAt, t) => { if (e.frame !== undefined) copy(toLocal, toAt, fp, e.frame, layout(t).size); else copy(toLocal, toAt, e.l, 0, layout(t).size); };
      // moves a value off a variable that is about to change
      const settle = (e, d) => {
        if (e.k === "S") { const to = tempStruct(d, e.t); if (e.frame === to) return { k: "S", t: e.t, frame: to, own: true }; copyEntry(e, fp, to, e.t); return { k: "S", t: e.t, frame: to, own: true }; }
        const l = temp(d, e.k); if (e.l !== l) { load(e); set(l); } return { k: e.k, l, t: e.t };
      };
      const spill = (hit) => { stack.forEach((e, d) => { if (e.c === undefined && hit(e)) stack[d] = settle(e, d); }); };
      // a place for a result that none of these values is in
      const clearRoom = (t, busy) => {
        const size = layout(t).size, hit = (p) => busy.some((e) => e && e.k === "S" && e.frame !== undefined && e.frame < p + size && p < e.frame + layout(e.t).size);
        for (const d of [stack.length, stack.length + "r", stack.length + "s"]) { const p = tempStruct(d, t); if (!hit(p)) return p; }
        throw new Error("no room for a result");
      };
      const pushStruct = (t) => { const e = { k: "S", t, frame: tempStruct(stack.length, t), own: true }; stack.push(e); return e; };
      // reads what is at an address (the address is on WebAssembly's stack)
      const pushFrom = (t, at2 = 0) => {
        if (kind(t) === "S") { const p = spare("i", 9); set(p); const e = pushStruct(t); copy(fp, e.frame, p, at2, layout(t).size); } else { loadOp(t, at2); push(kind(t), t); }
      };
      // writes e to an address held in a variable
      const storeTo = (l, at2, t, e) => { if (kind(t) === "S") copyEntry(e, l, at2, t); else { get(l); load(e, kind(t)); storeOp(t, at2); } };

      // --- things from the game, filled in the first time the function runs
      const needed = new Set();
      const slot = (what, x, more) => { const a = link.slot(what, x, more); needed.add(a); i32(a); mem(0x28, 0); };
      const ready = (t) => { const c = spare("i", 8); slot("class", t); tee(c); mem(0x28, KLASS.ready); op(0x45, 0x04, 0x40); get(c); imp("initClass"); op(0x0b); return c; };
      const nullCheck = (e) => { if (e.self || e.sure || (e.l !== undefined && !m.static && !exposed.has("a0") && e.l === args[0].l && !changesThis)) return; if (e.c !== undefined && e.c !== 0) return; load(e); op(0x45, 0x04, 0x40); imp("nullError"); op(0x00, 0x0b); };
      const changesThis = code.some((c) => (c.op === 0x10 || c.op === 0x10b) && c.arg === 0);
      const gone = (what) => { note("missing: " + what, f.name); emitFail(out, "System.MissingMethodException", "The browser version of the game does not have " + what); op(0x00); };
      const pushAny = (t) => { if (t.k === "void") return; const k = kind(t); if (k === "S") { const e = pushStruct(t); clear(fp, e.frame, layout(t).size); } else pushConst(k, k === "j" ? 0n : 0, { t }); };

      // the address of a function, for a delegate
      function pointTo(r) {
        const on = ft(r.owner), given = r.margs.map(ft);
        if (!r.m.game && !r.m.abstract && ((on.args && on.args.length) || given.length)) functionFor(r.m, on, given); // so that the game finds its code
        slot("method", { m: r.m, owner: on, margs: given }); push("i");
      }
      // --- calls
      function callMethod(c, virtual, constrained, make) {
        const ref = classes.member(m.plugin, c.arg);
        callFound(ref, virtual, constrained, make);
        if (ref.makes && !make) { // "new" for a struct that is already in its place
          const made = pop(), place = pop(); if (made.k !== "S") return;
          const l = spare("i", 6); load(place); set(l); storeTo(l, 0, made.t, made); return;
        }
        if (!ref.wanted || make || ref.array || ref.missing) return;
        // Another version of a mod may have the same function with and without a result.
        const wants = ref.wanted.k !== "void", gives = ref.m.returns.k !== "void";
        if (wants && !gives) { const t = fill(fill(ref.wanted, ref.owner.args, ref.margs), owner.args, margs); if (t.k === "bool") pushConst("i", 1); else pushAny(t); } else if (gives && !wants) pop();
      }
      function callFound(ref, virtual, constrained, make) {
        if (ref.array) return arrayCall(ref, make);
        if (ref.behind) return field(null, ref.behind.get ? 0x7b : 0x7d, ref.behind);
        if (ref.missing) { const sig = ref.sig || { params: [], returns: simple("void"), self: false }; for (const _ of sig.params) pop(); if (sig.self && !make) pop(); gone(ref.missing); if (make) pushAny(ft(ref.owner)); else pushAny(fill(fill(sig.returns, ref.owner.args, ref.margs || []), owner.args, margs)); return; }
        if (ref.extra) virtual = make = false, constrained = null;
        const on = ft(ref.owner), cm = ref.m, cargs = ref.margs.map(ft), def = cm.owner;
        const ps = cm.params.map((p) => fill(p, on.args, cargs)), back = fill(cm.returns, on.args, cargs);
        if (intrinsic(def, cm, on, cargs, ps, back, make)) return;
        const given = ps.map(() => pop()).reverse(), d0 = stack.length;
        let self = null, made = null;
        if (make) {
          if (def.isStruct) { made = { k: "S", t: on, frame: clearRoom(on, given), own: true }; clear(fp, made.frame, layout(on).size); self = { k: "i", l: spare("i", 7) }; address(made); set(self.l); } else if (def.fullName === "System.String") self = { k: "i", c: 0 };
          else { if (def.hasCctor) ready(on); slot("class", on); imp("newObject"); const l = temp(stack.length + given.length + 1, "i"); set(l); self = { k: "i", l, sure: true }; }
        } else if (!cm.static) self = pop();
        let target = cm, how = virtual && cm.virtual && !cm.final && !(def.flags & 0x100) ? "virtual" : "direct", holderType = on;
        if (constrained && self) {
          const t = constrained;
          if (!isValue(t)) { load(self); loadOp(simple("object")); const l = temp(d0 + given.length + 1, "i"); set(l); self = { k: "i", l }; } else {
            // a struct: use its own function if it has one, otherwise put it in a box
            const own = ownVersion(t, cm, on);
            if (own) { target = own.m; holderType = own.owner; how = "direct"; } else { slot("class", t); load(self); imp("box"); const l = temp(d0 + given.length + 1, "i"); set(l); self = { k: "i", l, sure: true }; }
          }
        }
        if (self && self.k === "S") { const l = temp(d0 + given.length + 1, "i"); address(self); set(l); self = { k: "i", l }; }
        if (self && !make && !target.owner.isStruct) nullCheck(self);
        if (target.static && target.owner.hasCctor && target.owner !== m.owner) ready(holderType);
        const result = invoke(target, holderType, cargs, how, self, given, ps, back, make && def.fullName === "System.String");
        if (make) { if (def.isStruct) stack.push(made); else if (def.fullName !== "System.String") { load(self); push("i", on); } else result(); } else result();
      }
      // the function a struct has for a virtual call, without boxing it
      function ownVersion(t, cm, on) {
        const d = t.def || world.defOf(t);
        if (!d) return null;
        const table = classes.vtable(t); let n = cm.slot;
        if (cm.owner.isInterface) { const x = table.faces.find((q) => q[0] === on); if (!x) return null; n += x[1]; }
        const e = table.entries[n];
        return e && e.m.owner === d && !e.m.genericCount ? { m: e.m, owner: t } : null;
      }
      // every class of the plugins that has its own version of a generic virtual function
      function genericVersions(cm, on) {
        const found = [];
        for (const p of classes.plugins) for (const d of p.defs) {
          if (d.broken || d.genericCount || d.isInterface || d === cm.owner) continue;
          const type = named(d), table = classes.vtable(type); let at = cm.slot;
          if (cm.owner.isInterface) { const x = table.faces.find((q) => q[0] === on); if (!x) continue; at += x[1]; } else if (![...classes.chain(type)].includes(on)) continue;
          const e = table.entries[at];
          if (e && e.m.genericCount === cm.genericCount && !e.m.abstract && !e.m.game && (cm.owner.isInterface || e.m.owner === d)) found.push({ type, m: e.m, owner: e.owner || type, depth: [...classes.chain(type)].length });
        }
        return found.sort((a, b) => b.depth - a.depth);
      }
      function invoke(cm, on, cargs, how, self, given, ps, back) {
        const generic = (on.args && on.args.length > 0) || cargs.length > 0, shape = generic && cm.game ? world.shared(cm) : null, loose = shape && (shape.params.includes("A") || shape.back === "A");
        const plainSig = signature(!cm.static, ps, back), retKind = back.k === "void" ? "v" : kind(back), retTravel = travel(back);
        const into = retKind === "S" ? clearRoom(back, [...given, self, ...stack]) : 0;
        const same = (e) => { // the other function may change the struct it gets
          if (e.own) return e; const n = { k: "S", t: e.t, frame: roomOnce("arg" + given.indexOf(e), e.t) }; copyEntry(e, fp, n.frame, e.t); return n;
        };
        const plainArgs = () => { if (self) load(self); given.forEach((e, n) => { const t = ps[n], k = kind(t); if (k === "S") { const one = single(t); if (one) { address(e); loadOp(one); } else { const c = same(e); address(c); } } else load(e, k); }); };
        // afterwards the result is either in the frame (structs) or on WebAssembly's stack
        const plainCall = (emitCall, last) => { if (retTravel === "S") { get(fp); i32(into); op(0x6a); } plainArgs(); last(); emitCall(plainSig); if (retKind === "S" && retTravel !== "S") { const k = retTravel, l = spare(k, 5); set(l); get(fp); get(l); storeOp(single(back), into); } };
        const keep = () => { if (retKind !== "v" && retKind !== "S") set(temp(stack.length, retKind)); };
        const sharedCall = (emitCall, last) => {
          const s = shape;
          if (s.back === "S") { get(fp); i32(into); op(0x6a); }
          if (self) load(self);
          given.forEach((e, n) => {
            const t = ps[n], k = kind(t);
            if (s.params[n] === "A") { if (!isValue(t)) load(e, "i"); else if (k === "S") { const c = same(e); address(c); } else { const p = roomOnce("box" + n, t); get(fp); load(e, k); storeOp(t, p); get(fp); i32(p); op(0x6a); } } else if (k === "S") { const one = single(t); if (one) { address(e); loadOp(one); } else address(same(e)); } else load(e, k);
          });
          let back2 = 0;
          if (s.back === "A") { back2 = retKind === "S" ? into : roomOnce("back", back); get(fp); i32(back2); op(0x6a); }
          last(); emitCall(s.sig);
          if (s.back === "A" && retKind !== "S" && retKind !== "v") { get(fp); loadOp(back, back2); } else if (retKind === "S" && s.back !== "A" && s.back !== "S") { const l = spare(s.back, 5); set(l); get(fp); get(l); storeOp(single(back), into); }
        };
        // the way that always works: all values by address, through the function's own "invoker"
        const openCall = (info) => {
          const list = given.length ? roomOnce("values" + given.length, world.of("list", simple("object")), given.length * 4) : 0; let back2 = into;
          given.forEach((e, n) => { const t = ps[n], k = kind(t); get(fp); if (!isValue(t)) load(e, "i"); else if (k === "S") address(same(e)); else { const p = roomOnce("box" + n, t); get(fp); load(e, k); storeOp(t, p); get(fp); i32(p); op(0x6a); } mem(0x36, list + n * 4); });
          if (retKind !== "v" && retKind !== "S") back2 = roomOnce("back", back);
          get(info); mem(0x28, INFO.virtual); get(info); load(self); get(fp); i32(list); op(0x6a); get(fp); i32(back2); op(0x6a); get(info); mem(0x28, INFO.invoker); op(0x11); leb(out, T("viiiii")); op(0);
          if (retKind !== "v" && retKind !== "S") { get(fp); loadOp(back, back2); }
        };
        const finish = () => { if (retKind === "v") return; if (retKind === "S") stack.push({ k: "S", t: back, frame: into, own: true }); else stack.push({ k: retKind, l: temp(stack.length, retKind), t: back }); };
        const indirect = (place) => (sig) => { place(); op(0x11); leb(out, T(sig)); op(0); };
        if (how === "virtual" && cm.genericCount) {
          // The game's tables have no place for these, so ask the object what it is, the youngest class first.
          const versions = cm.game ? [] : genericVersions(cm, on), base = !cm.abstract && !cm.owner.isInterface && !cm.game;
          if (!versions.length && !base) { gone(cm.owner.fullName + "." + cm.name + " (generic and virtual)"); return () => pushAny(back); }
          const run = (v) => { const g = functionFor(v.m, v.owner, cargs); plainCall(() => call(g.index), () => i32(0)); keep(); };
          for (const v of versions) { load(self); slot("class", v.type); call(helper("is")); op(0x04, 0x40); run(v); op(0x05); }
          if (base) run({ m: cm, owner: on }); else emitFail(out, "System.MissingMethodException", "No version of " + cm.owner.fullName + "." + cm.name + " fits this object");
          for (const _ of versions) op(0x0b);
          return finish;
        }
        if (how === "virtual") {
          const d = spare("i", 3), info = spare("i", 4);
          if (cm.owner.isInterface) { load(self); slot("class", on); i32(cm.slot); call(helper("face")); } else { load(self); mem(0x28, 0); i32(KLASS.vtable + cm.slot * 8); op(0x6a); }
          tee(d); mem(0x28, 4); set(info);
          const place = spare("i", 2); get(d); mem(0x28, 0); set(place);
          const last = () => get(info), go = indirect(() => get(place));
          // Someone else's version may want its values the other way; its record says so.
          if (loose) { get(info); mem(0x2d, INFO.bits); i32(8); op(0x71, 0x04, 0x40); openCall(info); keep(); op(0x05); plainCall(go, last); keep(); op(0x0b); } else { plainCall(go, last); keep(); }
          return finish;
        }
        if (!cm.game) { const g = functionFor(cm, on, cargs); plainCall(() => call(g.index), () => i32(0)); keep(); return finish; }
        if (!generic) { if (!cm.code) { gone(cm.owner.fullName + "." + cm.name); return () => pushAny(back); } plainCall(indirect(() => i32(cm.code)), () => i32(0)); keep(); return finish; }
        const which = world.version(cm, on.args || [], cargs);
        if (!which) { gone(cm.owner.fullName + "." + cm.name); return () => pushAny(back); }
        const info = spare("i", 4); slot("method", { m: cm, owner: on, margs: cargs }); set(info);
        const go = indirect(() => i32(which.code));
        if (which.how === "plain" || !loose) plainCall(go, () => get(info)); else sharedCall(go, () => get(info));
        keep();
        return finish;
      }
      const once = new Map(), roomOnce = (key, t, size) => { key += ":" + t.id; if (!once.has(key)) once.set(key, size ? room(size) : roomFor(t)); return once.get(key); };

      // --- a few functions are simpler to write out than to call
      function intrinsic(def, cm, on, cargs, ps, back, make) {
        const n = def.fullName;
        if (n === "System.Object" && cm.name === ".ctor" && !make) { pop(); return true; }
        if (n === "System.Runtime.CompilerServices.RuntimeHelpers" && cm.name === "InitializeArray") {
          const field = pop(), list = pop(); if (!field.data) throw new Error("unknown array contents");
          const size = layout(field.data.type).size, from = link.data(dll.bytes.subarray(dll.place(m.plugin.data.get(field.data.row)), dll.place(m.plugin.data.get(field.data.row)) + size));
          load(list); i32(ARRAY.data); op(0x6a); i32(from); i32(size); op(0xfc, 10, 0, 0); return true;
        }
        // The browser can't look back along the calls, but who asks is known here.
        if (n === "System.Reflection.Assembly" && /^Get(Executing|Calling)Assembly$/.test(cm.name) && !m.plugin.extra) {
          const type = world.byName.get("System.Type"), of = (name) => type.methods.find((q) => q.name === name), T = named(type);
          handle("Type", () => slot("type", named(m.plugin.defs[0])));
          invoke(of("GetTypeFromHandle"), T, [], "direct", null, [pop()], of("GetTypeFromHandle").params, T)();
          invoke(of("get_Assembly"), T, [], "virtual", pop(), [], [], back)(); return true;
        }
        if (n === "System.Reflection.MethodBase" && cm.name === "GetCurrentMethod" && !m.plugin.extra) {
          const q = def.methods.find((x) => x.name === "GetMethodFromHandle" && x.count === 1);
          handle("Method", () => slot("method", { m, owner, margs })); invoke(q, on, [], "direct", null, [pop()], q.params, back)(); return true;
        }
        if (n === "System.String" && make) { const build = def.methods.find((q) => q.name === "CreateString" && q.count === ps.length && q.params.every((p, k) => p === ps[k])); if (!build) return false; const given = ps.map(() => pop()).reverse(); invoke(build, on, [], "direct", build.static ? null : { k: "i", c: 0 }, given, ps, simple("string"))(); return true; }
        if (n === "System.Threading.Interlocked" && (cm.name === "CompareExchange" || cm.name === "Exchange") && kind(back) !== "S") { // nothing else runs at the same time
          const t = back, k = kind(t), compare = cm.name === "CompareExchange" ? pop() : null, value = pop(), place = pop(), old = spare(k, 6);
          load(place); loadOp(t); set(old);
          if (compare) { get(old); load(compare, k); op({ i: 0x46, j: 0x51, f: 0x5b, d: 0x61 }[k], 0x04, 0x40); }
          load(place); load(value, k); storeOp(t); if (compare) op(0x0b);
          get(old); push(k, t); return true;
        }
        if (n === "System.Nullable`1" && !make && !cm.static) {
          const l = layout(on).offsets, names = [...l.keys()], has = l.get(names.find((x) => /has/i.test(x))), val = l.get(names.find((x) => !/has/i.test(x)));
          if (cm.name === "get_HasValue") { const s = pop(); load(s); mem(0x2d, has); push("i", simple("bool")); return true; }
          if (cm.name === "GetValueOrDefault" && !ps.length) { const s = pop(); load(s); pushFrom(on.args[0], val); return true; }
        }
        if (n === "System.Nullable`1" && make && ps.length === 1) { const e = pop(), l = layout(on).offsets, names = [...l.keys()], s = pushStruct(on); clear(fp, s.frame, layout(on).size); get(fp); i32(1); mem(0x3a, s.frame + l.get(names.find((x) => /has/i.test(x)))); storeTo(fp, s.frame + l.get(names.find((x) => !/has/i.test(x))), on.args[0], e); return true; }
        if ((n === "System.Math" || n === "UnityEngine.Mathf") && ps.length === 1 && ps[0] === back) {
          const k = kind(back), o = { d: { Sqrt: 0x9f, Abs: 0x99, Floor: 0x9c, Ceiling: 0x9b }, f: { Sqrt: 0x91, Abs: 0x8b, Floor: 0x8e, Ceil: 0x8d } }[k]; if (o && o[cm.name]) { load(pop(), k); op(o[cm.name]); push(k, back); return true; }
        }
        return false;
      }
      // arrays with more than one dimension: int[,]
      function arrayCall(ref, make) {
        const t = ft(ref.owner), el = t.of, rank = t.rank, put = ref.array === "Set" ? pop() : null, size = layout(el).size;
        if (make) {
          const sizes = Array.from({ length: ref.sig.params.length }, () => pop()).reverse(), p = room(rank * 4); if (sizes.length !== rank) throw new Error("array with lower bounds");
          sizes.forEach((e, n) => { get(fp); load(e, "i"); mem(0x36, p + n * 4); }); slot("class", t); get(fp); i32(p); op(0x6a); imp("gridArray"); push("i", t); return;
        }
        const places = Array.from({ length: rank }, () => pop()).reverse(), list = pop(), n = spare("i", 6), bounds = spare("i", 5); nullCheck(list);
        load(list); mem(0x28, ARRAY.bounds); set(bounds);
        places.forEach((e, k) => { load(e, "i"); get(bounds); mem(0x28, k * 8); op(0x4f, 0x04, 0x40); imp("rangeError"); op(0x00, 0x0b); if (k) { get(n); get(bounds); mem(0x28, k * 8); op(0x6c); } load(e, "i"); if (k) op(0x6a); set(n); });
        get(n); i32(size); op(0x6c); load(list); op(0x6a); i32(ARRAY.data); op(0x6a);
        if (ref.array === "Get") pushFrom(el); else if (ref.array === "Address") push("i"); else { const l = spare("i", 7); set(l); storeTo(l, 0, el, put); }
      }

      // --- arrays with one dimension
      function element(t) { // leaves the address of an element
        const i = pop(), list = pop(), size = layout(t).size; nullCheck(list);
        load(i, "i"); load(list); mem(0x28, ARRAY.length); op(0x4f, 0x04, 0x40); imp("rangeError"); op(0x00, 0x0b);
        load(list); load(i, "i"); if (size > 1) { if ((size & (size - 1)) === 0) { i32(31 - Math.clz32(size)); op(0x74); } else { i32(size); op(0x6c); } } op(0x6a);
      }
      const ELEMENT = { 0x90: "i1", 0x91: "u1", 0x92: "i2", 0x93: "u2", 0x94: "i4", 0x95: "u4", 0x96: "i8", 0x97: "i", 0x98: "r4", 0x99: "r8", 0x9a: "object", 0x9b: "i", 0x9c: "i1", 0x9d: "i2", 0x9e: "i4", 0x9f: "i8", 0xa0: "r4", 0xa1: "r8", 0xa2: "object" };
      const INDIRECT = { 0x46: "i1", 0x47: "u1", 0x48: "i2", 0x49: "u2", 0x4a: "i4", 0x4b: "u4", 0x4c: "i8", 0x4d: "i", 0x4e: "r4", 0x4f: "r8", 0x50: "object", 0x51: "object", 0x52: "i1", 0x53: "i2", 0x54: "i4", 0x55: "i8", 0x56: "r4", 0x57: "r8", 0xdf: "i" };

      // --- numbers
      const widest = (a, b) => (a.k === b.k ? a.k : "df".includes(a.k) && "df".includes(b.k) ? "d" : a.k === "j" || b.k === "j" ? "j" : a.k === "S" || b.k === "S" ? "S" : "df".includes(a.k) ? a.k : b.k);
      const MATH = { 0x58: [0x6a, 0x7c, 0x92, 0xa0], 0x59: [0x6b, 0x7d, 0x93, 0xa1], 0x5a: [0x6c, 0x7e, 0x94, 0xa2], 0x5b: [0x6d, 0x7f, 0x95, 0xa3], 0x5c: [0x6e, 0x80], 0x5d: [0x6f, 0x81], 0x5e: [0x70, 0x82], 0x5f: [0x71, 0x83], 0x60: [0x72, 0x84], 0x61: [0x73, 0x85], 0x62: [0x74, 0x86], 0x63: [0x75, 0x87], 0x64: [0x76, 0x88] };
      const COMPARE = { eq: [0x46, 0x51, 0x5b, 0x61], ne: [0x47, 0x52, 0x5c, 0x62], lt: [0x48, 0x53, 0x5d, 0x63], ltu: [0x49, 0x54], gt: [0x4a, 0x55, 0x5e, 0x64], gtu: [0x4b, 0x56], le: [0x4c, 0x57, 0x5f, 0x65], leu: [0x4d, 0x58], ge: [0x4e, 0x59, 0x60, 0x66], geu: [0x4f, 0x5a] };
      const KI = { i: 0, j: 1, f: 2, d: 3 };
      function math(o) {
        const b = pop(), a = pop(), k = o >= 0x62 && o <= 0x64 ? a.k : widest(a, b), n = KI[k];
        if ((o === 0x5b || o === 0x5d || o === 0x5c || o === 0x5e) && n < 2) {
          if (b.c === undefined || !b.c) { load(b, k); op(k === "j" ? 0x50 : 0x45, 0x04, 0x40); emitFail(out, "System.DivideByZeroException", "Attempted to divide by zero."); op(0x00, 0x0b); }
          if ((o === 0x5b || o === 0x5d) && (b.c === undefined || Number(b.c) === -1)) { // the one division that does not fit
            const r = temp(stack.length, k), bb = spare(k, 4); load(b, k); tee(bb); if (k === "j") op(0x42, 0x7f, 0x51); else { i32(-1); op(0x46); } op(0x04, 0x40); if (o === 0x5b) { if (k === "j") op(0x42, 0); else i32(0); load(a, k); op(k === "j" ? 0x7d : 0x6b); } else if (k === "j") op(0x42, 0); else i32(0);
            set(spare(k, 3)); op(0x05); load(a, k); get(bb); op(MATH[o][n]); set(spare(k, 3)); op(0x0b); get(spare(k, 3)); push(k); return;
          }
        }
        if (o === 0x5d && n > 1) { // a % b for broken numbers: a - trunc(a / b) * b, and a itself if b has no end
          const x = spare("d", 1), y = spare("d", 2); load(a, "d"); set(x); load(b, "d"); set(y); get(x); get(x); get(y); op(0xa3, 0x9d); get(y); op(0xa2, 0xa1); get(x); op(0xa6); get(x); get(y); op(0x99, 0x44, 0, 0, 0, 0, 0, 0, 0xf0, 0x7f, 0x62, 0x1b); if (k === "f") op(0xb6); push(k); return;
        }
        load(a, k); if (o >= 0x62 && o <= 0x64) { load(b, "i"); if (k === "j") op(0xad); } else load(b, k);
        if (MATH[o][n] === undefined) throw new Error("unknown sum");
        op(MATH[o][n]); push(k, a.t && a.t.k === "ref" ? a.t : undefined);
      }
      const OVERFLOW = { 0xd6: [0x7c, 1], 0xd7: [0x7c, 0], 0xd8: [0x7e, 1], 0xd9: [0x7e, 0], 0xda: [0x7d, 1], 0xdb: [0x7d, 0] };
      const tooBig = () => { emitFail(out, "System.OverflowException", "Arithmetic operation resulted in an overflow."); op(0x00, 0x0b); };
      function checkedMath(o) {
        const b = pop(), a = pop(), [w, signed] = OVERFLOW[o], k = widest(a, b);
        if (k === "j") { load(a, k); load(b, k); op(w); push("j"); return; }
        const r = spare("j", 1), x = signed ? 0xac : 0xad; load(a, "i"); op(x); load(b, "i"); op(x, w); tee(r); get(r); op(0xa7, x, 0x52, 0x04, 0x40); tooBig(); get(r); op(0xa7); push("i");
      }
      function compare(name, a, b) { // leaves 0 or 1
        const k = widest(a, b), n = KI[k]; if (k === "S") throw new Error("compares structs");
        load(a, k); load(b, k);
        if (n > 1 && name.endsWith("u")) { op(COMPARE[{ ltu: "ge", gtu: "le", leu: "gt", geu: "lt" }[name]][n], 0x45); return; } // also true if one of them is not a number
        op(COMPARE[name][n]);
      }
      // [what it becomes, from unsigned]
      const CONVERT = { 0x67: "i1", 0x68: "i2", 0x69: "i4", 0x6a: "i8", 0x6b: "r4", 0x6c: "r8", 0x6d: "u4", 0x6e: "u8", 0x76: "r8u", 0xd1: "u2", 0xd2: "u1", 0xd3: "i", 0xe0: "u", 0x82: "i1", 0x83: "i2", 0x84: "i4", 0x85: "i8u", 0x86: "u1", 0x87: "u2", 0x88: "u4", 0x89: "u8", 0x8a: "i", 0x8b: "u", 0xb3: "i1", 0xb4: "u1", 0xb5: "i2", 0xb6: "u2", 0xb7: "i4", 0xb8: "u4", 0xb9: "i8", 0xba: "u8", 0xd4: "i", 0xd5: "u" };
      function conversion(o) {
        const e = pop(), to = CONVERT[o], fromUnsigned = (o >= 0x82 && o <= 0x8b) || o === 0x76, F = e.k === "f" || e.k === "d"; load(e);
        if (to === "r4" || to === "r8" || to === "r8u") {
          const k = to === "r4" ? "f" : "d"; if (F) { if (e.k !== k) convert(e.k, k); } else op(k === "f" ? (e.k === "i" ? 0xb2 : 0xb4) : fromUnsigned ? (e.k === "i" ? 0xb8 : 0xba) : e.k === "i" ? 0xb7 : 0xb9);
          push(k, simple(k === "f" ? "r4" : "r8")); return;
        }
        if (to === "i8" || to === "u8" || to === "i8u") { if (F) op(0xfc, (e.k === "f" ? 4 : 6) + (to === "u8" ? 1 : 0)); else if (e.k === "i") op(to === "u8" || fromUnsigned ? 0xad : 0xac); push("j"); return; }
        if (F) { // by way of 64 bits, like a processor does it
          op(0xfc, e.k === "f" ? 4 : 6, 0xa7);
        } else if (e.k === "j") op(0xa7);
        if (to === "i1") op(0xc0); else if (to === "i2") op(0xc1); else if (to === "u1") { i32(255); op(0x71); } else if (to === "u2") { i32(65535); op(0x71); }
        push("i");
      }

      // --- one instruction; returns true if it ends the block
      let constrained = null;
      function instruction(c) {
        const o = c.op;
        const readVar = (x) => { if (x.k === "S") { const e = { k: "S", t: x.t, frame: x.frame, l: x.l, from: x }; if (x.exposed) stack.push(settle(e, stack.length)); else stack.push(e); } else if (x.frame !== undefined) { get(fp); loadOp(x.t, x.frame); push(x.k, x.t); } else stack.push({ k: x.k, l: x.l, t: x.t, self: x.self && !changesThis }); };
        const writeVar = (x) => { const e = pop(); if (x.k === "S") { spill((q) => q.from === x); if (e.frame !== undefined && e.frame === x.frame) return; if (x.frame !== undefined) copyEntry(e, fp, x.frame, x.t); else copyEntry(e, x.l, 0, x.t); } else if (x.frame !== undefined) { get(fp); load(e, x.k); storeOp(x.t, x.frame); } else { spill((q) => q.l === x.l); load(e, x.k); narrow(x.t); set(x.l); } };
        const narrow = (t) => { t = plain(t); if (t.k === "i1") op(0xc0); else if (t.k === "i2") op(0xc1); else if (t.k === "u1" || t.k === "bool") { i32(255); op(0x71); } else if (t.k === "u2" || t.k === "char") { i32(65535); op(0x71); } };
        const addressOf = (x) => { if (x.frame !== undefined) { get(fp); i32(x.frame); op(0x6a); } else get(x.l); push("i", world.of("ref", x.t)); stack[stack.length - 1].sure = true; };
        if (o >= 0x02 && o <= 0x05) { readVar(args[o - 2]); return; }
        if (o >= 0x06 && o <= 0x09) { readVar(vars[o - 6]); return; }
        if (o >= 0x0a && o <= 0x0d) { writeVar(vars[o - 10]); return; }
        if (o >= 0x15 && o <= 0x1e) { pushConst("i", o - 0x16); return; }
        if (MATH[o]) { math(o); return; }
        if (OVERFLOW[o]) { checkedMath(o); return; }
        if (CONVERT[o]) { conversion(o); return; }
        if (ELEMENT[o]) { const t = simple(ELEMENT[o]); if (o <= 0x9a) { element(t); pushFrom(t, ARRAY.data); } else { const e = pop(); element(t); load(e, kind(t)); storeOp(t, ARRAY.data); } return; }
        if (INDIRECT[o]) { const t = simple(INDIRECT[o]); if (o <= 0x50) { const p = pop(); nullCheck(p); load(p); pushFrom(t); } else { const e = pop(), p = pop(); nullCheck(p); load(p); load(e, kind(t)); storeOp(t); } return; }
        switch (o) {
          case 0x00: case 0x01: case 0x112: case 0x113: case 0x114: case 0x119: case 0x11e: return;
          case 0x0e: case 0x109: readVar(args[c.arg]); return;
          case 0x0f: case 0x10a: addressOf(args[c.arg]); return;
          case 0x10: case 0x10b: writeVar(args[c.arg]); return;
          case 0x11: case 0x10c: readVar(vars[c.arg]); return;
          case 0x12: case 0x10d: addressOf(vars[c.arg]); return;
          case 0x13: case 0x10e: writeVar(vars[c.arg]); return;
          case 0x14: pushConst("i", 0, { t: simple("object") }); return;
          case 0x1f: case 0x20: pushConst("i", c.arg); return;
          case 0x21: pushConst("j", c.arg); return;
          case 0x22: pushConst("f", c.arg); return;
          case 0x23: pushConst("d", c.arg); return;
          case 0x25: { const e = stack[stack.length - 1]; if (e.own) e.own = false; stack.push({ ...e, own: false }); return; }
          case 0x26: pop(); return;
          case 0x28: callMethod(c, false, constrained, false); constrained = null; return;
          case 0x6f: callMethod(c, true, constrained, false); constrained = null; return;
          case 0x73: callMethod(c, false, null, true); return;
          case 0x65: { const e = pop(); if (e.k === "i") { i32(0); load(e); op(0x6b); } else if (e.k === "j") { op(0x42, 0); load(e); op(0x7d); } else { load(e); op(e.k === "f" ? 0x8c : 0x9a); } push(e.k); return; }
          case 0x66: { const e = pop(); load(e); if (e.k === "i") { i32(-1); op(0x73); } else op(0x42, 0x7f, 0x85); push(e.k); return; }
          case 0x70: { const from = pop(), to = pop(), t = ft(classes.tokenType(m.plugin, c.arg)), a = spare("i", 5), b = spare("i", 6); load(from); set(a); load(to); set(b); copy(b, 0, a, 0, layout(t).size); return; }
          case 0x71: { const p = pop(), t = ft(classes.tokenType(m.plugin, c.arg)); nullCheck(p); load(p); pushFrom(t); return; }
          case 0x81: { const e = pop(), p = pop(), t = ft(classes.tokenType(m.plugin, c.arg)), l = spare("i", 6); nullCheck(p); load(p); set(l); storeTo(l, 0, t, e); return; }
          case 0x115: { const p = pop(), t = ft(classes.tokenType(m.plugin, c.arg)), l = spare("i", 6); load(p); set(l); clear(l, 0, layout(t).size); return; }
          case 0x11c: pushConst("i", layout(ft(classes.tokenType(m.plugin, c.arg))).size); return;
          case 0x72: slot("text", dll.userString(c.arg & 0xffffff)); push("i", simple("string")); stack[stack.length - 1].sure = true; return;
          case 0x74: case 0x75: { const e = pop(), t = ft(classes.tokenType(m.plugin, c.arg)); if (t.def && t.def.missing) { if (o === 0x74) gone(t.def.name); pushConst("i", 0, { t: simple("object") }); return; } load(e); slot("class", t); call(helper(o === 0x74 ? "cast" : "is")); push("i", t); return; }
          case 0x79: case 0xa5: {
            const e = pop(), t = ft(classes.tokenType(m.plugin, c.arg));
            if (o === 0xa5 && !isValue(t)) { load(e); slot("class", t); call(helper("cast")); push("i", t); return; }
            if (t.def && t.def.fullName === "System.Nullable`1") { const s = pushStruct(t), l = layout(t).offsets, names = [...l.keys()], has = l.get(names.find((x) => /has/i.test(x))), val = l.get(names.find((x) => !/has/i.test(x))), src = spare("i", 6); clear(fp, s.frame, layout(t).size); load(e); tee(src); op(0x04, 0x40); get(fp); i32(1); mem(0x3a, s.frame + has); copy(fp, s.frame + val, src, 8, layout(t.args[0]).size); op(0x0b); return; }
            nullCheck(e); load(e); mem(0x28, 0); slot("class", t); op(0x47, 0x04, 0x40); load(e); slot("class", t); call(helper("cast")); op(0x1a, 0x0b);
            load(e); if (o === 0x79) { i32(8); op(0x6a); push("i"); } else pushFrom(t, 8); return;
          }
          case 0x8c: {
            const e = pop(), t = ft(classes.tokenType(m.plugin, c.arg)); if (!isValue(t)) { stack.push(e); return; }
            slot("class", t); if (e.k === "S") address(e); else { const p = roomOnce("boxing", t); get(fp); load(e, kind(t)); storeOp(t, p); get(fp); i32(p); op(0x6a); } imp("box"); push("i", t); stack[stack.length - 1].sure = !(t.def && t.def.fullName === "System.Nullable`1"); return;
          }
          case 0x8d: { const e = pop(), t = ft(classes.tokenType(m.plugin, c.arg)); slot("class", world.of("list", t)); load(e, "i"); imp("newArray"); push("i", world.of("list", t)); stack[stack.length - 1].sure = true; return; }
          case 0x8e: { const e = pop(); nullCheck(e); load(e); mem(0x28, ARRAY.length); push("i"); return; }
          case 0x8f: { const t = ft(classes.tokenType(m.plugin, c.arg)); element(t); i32(ARRAY.data); op(0x6a); push("i", world.of("ref", t)); stack[stack.length - 1].sure = true; return; }
          case 0xa3: { const t = ft(classes.tokenType(m.plugin, c.arg)); element(t); pushFrom(t, ARRAY.data); return; }
          case 0xa4: { const e = pop(), t = ft(classes.tokenType(m.plugin, c.arg)), l = spare("i", 6); element(t); set(l); storeTo(l, ARRAY.data, t, e); return; }
          case 0x7b: case 0x7c: case 0x7d: return field(c, o);
          case 0x7e: case 0x7f: case 0x80: return staticField(c, o);
          case 0xd0: return token(c);
          case 0x106: { const r = classes.member(m.plugin, c.arg); if (r.missing || r.makes || r.onStruct) { gone(r.missing || r.m.name); pushConst("i", 0); return; }
            pointTo(r); return; }
          case 0x107: {
            const r = classes.member(m.plugin, c.arg), e = pop(); if (r.missing) { gone(r.missing); pushConst("i", 0); return; } if (r.extra) { pointTo(r); return; }
            if (!r.m.virtual || r.m.final) { pointTo(r); return; }
            nullCheck(e); load(e); if (r.m.owner.isInterface) { slot("class", ft(r.owner)); i32(r.m.slot); call(helper("face")); } else { mem(0x28, 0); i32(KLASS.vtable + r.m.slot * 8); op(0x6a); } mem(0x28, 4); push("i"); return;
          }
          case 0x101: case 0x102: case 0x103: case 0x104: case 0x105: { const b = pop(), a = pop(); compare({ 0x101: "eq", 0x102: "gt", 0x103: "gtu", 0x104: "lt", 0x105: "ltu" }[o], a, b); push("i", simple("bool")); return; }
          case 0x10f: { const e = pop(), p = spare("i", 6); op(0x23, 0); load(e, "i"); i32(15); op(0x6a); i32(-16); op(0x71, 0x6b); tee(p); op(0x24, 0); get(p); i32(0); load(e, "i"); op(0xfc, 11, 0); get(p); push("i"); return; }
          case 0x116: constrained = ft(classes.tokenType(m.plugin, c.arg)); return;
          case 0x117: { const n = pop(), from = pop(), to = pop(); load(to); load(from); load(n, "i"); op(0xfc, 10, 0, 0); return; }
          case 0x118: { const n = pop(), v2 = pop(), to = pop(); load(to); load(v2); load(n, "i"); op(0xfc, 11, 0); return; }
          case 0xc3: return;
          default: throw new Error("unknown instruction 0x" + o.toString(16));
        }
      }
      function field(c, o, known) {
        const r = known || classes.member(m.plugin, c.arg), e = o === 0x7d ? pop() : null, on = pop();
        if (r.missing) { gone(r.missing); if (o !== 0x7d) pushConst("i", 0, { t: simple("object") }); return; }
        const t = ft(r.owner), type = fill(fill(r.f.type, r.owner.args), owner.args, margs), struct = t.def && t.def.isStruct, pl = struct ? layout(t).offsets : classes.place(t).offsets;
        if (r.f.static) { if (e) stack.push(e); return staticField(c, o + 3); }
        const at2 = pl.get(r.f.name); if (at2 === undefined) throw new Error("no place for " + r.f.name);
        if (on.k === "S") { // straight out of a struct
          if (o !== 0x7b) throw new Error("address inside a value");
          if (on.frame !== undefined) { if (kind(type) === "S") stack.push({ k: "S", t: type, frame: on.frame + at2, from: on.from, own: false }); else { get(fp); loadOp(type, on.frame + at2); push(kind(type), type); } } else { get(on.l); pushFrom(type, at2); }
          if (stack[stack.length - 1].k === "S" && !on.from) stack[stack.length - 1] = settle(stack[stack.length - 1], stack.length - 1);
          return;
        }
        if (!on.sure) nullCheck(on);
        if (o === 0x7b) { load(on); pushFrom(type, at2); } else if (o === 0x7c) { load(on); if (at2) { i32(at2); op(0x6a); } push("i", world.of("ref", type)); stack[stack.length - 1].sure = true; } else if (kind(type) === "S") { const l = spare("i", 6); load(on); set(l); storeTo(l, at2, type, e); } else { load(on); load(e, kind(type)); storeOp(type, at2); }
      }
      function staticField(c, o) {
        const r = classes.member(m.plugin, c.arg), e = o === 0x80 ? pop() : null;
        if (r.missing) { gone(r.missing); if (o !== 0x80) pushConst("i", 0, { t: simple("object") }); return; }
        const t = ft(r.owner), type = fill(fill(r.f.type, r.owner.args), owner.args, margs), d = t.def || world.defOf(t);
        if (!d.game && r.f.flags & 0x100 && m.plugin.data.has(r.f.row)) { const p = dll.place(m.plugin.data.get(r.f.row)), a = link.data(dll.bytes.subarray(p, p + layout(type).size)); if (o === 0x7f) pushConst("i", a, { sure: true }); else if (o === 0x7e) { i32(a); pushFrom(type); } else throw new Error("writes to fixed data"); return; }
        const at2 = classes.statics(t.def ? t : named(d)).offsets.get(r.f.name); if (at2 === undefined || at2 < 0) throw new Error("no place for " + r.f.name);
        const own = d === m.owner && m.name === ".cctor"; if (d.hasCctor && !own) { firstRun(t); const k = ready(t); get(k); } else slot("class", t);
        mem(0x28, KLASS.statics);
        if (o === 0x7e) pushFrom(type, at2); else if (o === 0x7f) { i32(at2); op(0x6a); push("i", world.of("ref", type)); stack[stack.length - 1].sure = true; } else if (kind(type) === "S") { const l = spare("i", 6); set(l); storeTo(l, at2, type, e); } else { load(e, kind(type)); storeOp(type, at2); }
      }
      const handle = (name, fill) => { const l = spare("i", 9); if (fill) { fill(); set(l); } const e = pushStruct(named(world.byName.get("System.Runtime" + name + "Handle"))); if (fill) { get(fp); get(l); mem(0x36, e.frame); } return e; };
      function token(c) { // typeof(...) and friends: a handle is a struct with one address in it
        const table = c.arg >>> 24, r = table === 4 || table === 6 || table === 10 || table === 43 ? classes.member(m.plugin, c.arg) : null;
        if (r && r.missing) { gone(r.missing); handle(r.f || table === 4 ? "Field" : "Method"); return; }
        if (r && r.f) { if (!r.f.game && m.plugin.data.has(r.f.row)) pushConst("i", 0, { data: r.f }); else handle("Field", () => slot("field", { f: r.f, owner: ft(r.owner) })); return; }
        if (r) { handle("Method", () => slot("method", { m: r.m, owner: ft(r.owner), margs: r.margs.map(ft) })); return; }
        const t = ft(classes.tokenType(m.plugin, c.arg)); if (t.def && t.def.missing) { gone(t.def.name); handle("Type"); return; }
        handle("Type", () => slot("type", t));
      }

      // =======================================================================
      // jumps
      // =======================================================================
      const leaders = new Set([0]);
      for (const c of code) {
        const s = IL_SHAPE[c.op];
        if (s === "br1" || s === "br4") { leaders.add(c.arg); leaders.add(c.next); } else if (s === "switch") { c.arg.forEach((x) => leaders.add(x)); leaders.add(c.next); } else if (c.op === 0x2a || c.op === 0x7a || c.op === 0xdc || c.op === 0x111 || c.op === 0x11a || c.op === 0x27) leaders.add(c.next);
      }
      // try blocks: each is one node in the code around it
      const regions = [], top = { from: 0, to: codeSize, children: [], up: null }; regions.push(top);
      const tries = [];
      for (const x of clauses) {
        for (const q of [x.from, x.to, x.hfrom, x.hto]) leaders.add(q);
        if (x.kind === 1) leaders.add(x.extra);
        let t = x.kind < 2 ? tries.find((q) => q.from === x.from && q.to === x.to && q.kinds === "catch") : null;
        if (!t) { t = { from: x.from, to: x.to, kinds: x.kind < 2 ? "catch" : x.kind === 2 ? "finally" : "fault", handlers: [], body: { from: x.from, to: x.to, children: [] } }; tries.push(t); regions.push(t.body); t.body.of = t; }
        const h = { from: x.kind === 1 ? x.extra : x.hfrom, start: x.hfrom, to: x.hto, children: [], of: t, type: x.kind === 0 ? x.extra : 0, filter: x.kind === 1 ? { from: x.extra, to: x.hfrom, children: [], of: t } : null };
        if (h.filter) { regions.push(h.filter); h.from = x.hfrom; }
        t.handlers.push(h); regions.push(h);
      }
      const inside = (r, o) => o >= r.from && o < r.to;
      for (const t of tries) { // the smallest part that holds the whole try
        const all = [t.body, ...t.handlers], list = regions.filter((r) => r.of !== t && inside(r, t.from) && t.to <= r.to && !(r.from === t.from && r.to === t.to && tries.indexOf(r.of) < tries.indexOf(t)));
        t.up = list.sort((a, b) => (a.to - a.from) - (b.to - b.from) || tries.indexOf(a.of) - tries.indexOf(b.of))[0]; t.up.children.push(t);
      }
      const starts = [...leaders].filter((o) => o < codeSize).sort((a, b) => a - b), blocks = new Map();
      const regionOf = (o) => regions.filter((r) => inside(r, o)).sort((a, b) => (a.to - a.from) - (b.to - b.from) || tries.indexOf(a.of) - tries.indexOf(b.of))[0];
      starts.forEach((s, n) => { const end = n + 1 < starts.length ? starts[n + 1] : codeSize; if (!index.has(s)) throw new Error("jump into an instruction"); blocks.set(s, { at: s, end, region: regionOf(s) }); });
      const nodeAt = (r, o) => r.children.find((t) => t.from === o) || blocks.get(o);
      const exits = new Map(), exitId = (o) => { if (!exits.has(o)) exits.set(o, exits.size + 1); return exits.get(o); };
      const exitLocal = clauses.length ? local("i") : 0;
      const last = (b) => { let n = index.get(b.at); while (n + 1 < code.length && code[n].next < b.end) n++; return code[n]; };
      // where a block can go to next (places in the code)
      function targets(b) {
        if (b.body) { const s = new Set(); const look = (r) => { for (const x of blocks.values()) if (x.region === r) { const c = last(x); if (c.op === 0xdd || c.op === 0xde) s.add(c.arg); } for (const t of r.children) for (const o of targets(t)) s.add(o); }; look(b.body); for (const h of b.handlers) { look(h); } for (const o of [...s]) if (inside(b.body, o) || b.handlers.some((h) => inside(h, o))) s.delete(o); return [...s]; }
        const c = last(b), o = c.op;
        if (o === 0x2b || o === 0x38) return [c.arg];
        if (o === 0xdd || o === 0xde) return inside(b.region, c.arg) ? [c.arg] : [];
        if ((o >= 0x2c && o <= 0x37) || (o >= 0x39 && o <= 0x44)) return [c.next, c.arg];
        if (o === 0x45) return [...c.arg, c.next];
        if (o === 0x2a || o === 0x7a || o === 0xdc || o === 0x111 || o === 0x11a) return [];
        return [b.end];
      }
      const labels = []; // what each open WebAssembly block is for
      const depth = (test) => { for (let n = labels.length - 1; n >= 0; n--) if (test(labels[n])) return labels.length - 1 - n; throw new Error("no place to jump to"); };
      const open = (o, what, type = 0x40) => { op(o, type); labels.push(what); }, close = () => { op(0x0b); labels.pop(); };

      function emitRegion(r, entry, first) {
        const nodes = [], seen = new Map();
        const visit = (o) => { // depth first, the order the code will have
          const n = nodeAt(r, o); if (!n) throw new Error("jump to nowhere"); if (seen.has(n)) return; seen.set(n, true);
          const next = targets(n).filter((x) => inside(r, x)); n.next = next.map((x) => nodeAt(r, x)); for (const x of [...next].reverse()) visit(x); nodes.unshift(n);
        };
        visit(entry);
        nodes.forEach((n, k) => { n.order = k; n.before = []; n.loop = false; n.merge = false; n.kids = []; n.stackIn = undefined; });
        for (const n of nodes) for (const x of n.next) x.before.push(n);
        // which node always comes before which
        nodes[0].above = nodes[0];
        for (let n = 1; n < nodes.length; n++) nodes[n].above = null;
        for (let again = true; again;) { again = false; for (let k = 1; k < nodes.length; k++) { let d = null; for (const p of nodes[k].before) if (p.above) { if (!d) d = p; else { let a = p, b = d; while (a !== b) { while (a.order > b.order) a = a.above; while (b.order > a.order) b = b.above; } d = a; } } if (nodes[k].above !== d) { nodes[k].above = d; again = true; } } }
        const rules = (a, b) => { for (let x = b; ; x = x.above) { if (x === a) return true; if (x === nodes[0]) return false; } };
        let wild = false;
        for (const n of nodes) { let forward = 0; for (const p of n.before) if (p.order >= n.order) { n.loop = true; if (!rules(n, p)) wild = true; } else forward++; n.merge = forward > 1; }
        for (const n of nodes) { const c = !n.body && last(n); if (c && c.op === 0x45) for (const x of n.next) if (x.order > n.order) x.merge = true; }
        nodes[0].stackIn = first;
        if (wild) return emitWild(r, nodes);
        for (let n = 1; n < nodes.length; n++) nodes[n].above.kids.push(nodes[n]);

        const tree = (n) => {
          const later = n.kids.filter((k) => k.merge).sort((a, b) => b.order - a.order);
          if (n.loop) open(0x03, { loop: n });
          const nest = (k) => { if (k === later.length) { emitNode(r, n, go); return; } open(0x02, { block: later[k] }); nest(k + 1); close(); tree(later[k]); };
          nest(0);
          if (n.loop) { close(); op(0x00); }
        };
        const go = (from, o) => { // jump, or just write the next block here
          const n = nodeAt(r, o); hand(n);
          if (n.order <= from.order) { op(0x0c); leb(out, depth((l) => l.loop === n)); } else if (n.merge) { op(0x0c); leb(out, depth((l) => l.block === n)); } else tree(n);
        };
        tree(nodes[0]);
      }
      // the next block expects its values in fixed places
      function hand(n) { // the stack at a jump
        if (n.stackIn === undefined) { stack = stack.map((e, d) => settle(e, d)); n.stackIn = stack.slice(); } else if (stack.length) {
          stack.forEach((e, d) => { const w = n.stackIn[d]; if (!w) return; if (e.k === "S") { settle(e, d); return; } const l = temp(d, w.k); if (e.l === l && e.k === w.k) return; load(e, w.k); set(l); });
        }
      }
      function emitWild(r, nodes) { // any jumps at all: a loop with a switch inside
        r.wild = true;
        const pc = local("i"); nodes.sort((a, b) => a.from === undefined && b.from === undefined ? a.at - b.at : (a.at ?? a.from) - (b.at ?? b.from));
        const first = nodes.findIndex((n) => n.order === 0); i32(first); set(pc);
        open(0x03, { wild: r });
        for (const n of [...nodes].reverse()) open(0x02, { wildBlock: n });
        get(pc); op(0x0e); leb(out, nodes.length); nodes.forEach((n, k) => leb(out, k)); leb(out, 0);
        nodes.forEach((n, k) => { close(); emitNode(r, n, (from, o) => { const to = nodeAt(r, o); hand(to); i32(nodes.indexOf(to)); set(pc); op(0x0c); leb(out, depth((l) => l.wild === r)); }, k); });
        op(0x00); close(); op(0x00);
      }

      function emitNode(r, n, go) {
        stack = (n.stackIn || []).slice();
        if (n.body) return emitTry(r, n, go);
        let k = index.get(n.at);
        for (; k < code.length && code[k].at < n.end; k++) {
          const c = code[k], o = c.op;
          if (o === 0x2b || o === 0x38) { go(n, c.arg); return; }
          if (o === 0xdd || o === 0xde) { stack = []; if (inside(r, c.arg)) { go(n, c.arg); return; } leave(r, c.arg); return; }
          if ((o >= 0x2c && o <= 0x37) || (o >= 0x39 && o <= 0x44)) {
            const q = o >= 0x39 ? o - 0x0d : o; // short and long jumps mean the same
            const w = { 0x2c: "zero", 0x2d: "some", 0x2e: "eq", 0x2f: "ge", 0x30: "gt", 0x31: "le", 0x32: "lt", 0x33: "ne", 0x34: "geu", 0x35: "gtu", 0x36: "leu", 0x37: "ltu" }[q];
            const b = w === "zero" || w === "some" ? null : pop(), a = pop(), t = spare("i", 1);
            if (!b) { load(a); if (a.k === "j") op(0x50, 0x45); else if (a.k === "f" || a.k === "d") { op(a.k === "f" ? 0x43 : 0x44, ...new Array(a.k === "f" ? 4 : 8).fill(0), a.k === "f" ? 0x5c : 0x62); } if (w === "zero") op(0x45); } else compare(w, a, b);
            if (stack.length) { set(t); const before = stack; stack = stack.map((e, d) => settle(e, d)); get(t); }
            const keep = stack.slice();
            open(0x04, { if: n }); go(n, c.arg); close(); stack = keep; go(n, c.next); return;
          }
          if (o === 0x45) {
            const e = pop(); stack = stack.map((x, d) => settle(x, d)); const keep = stack.slice();
            if (r.wild) { const v2 = spare("i", 1); load(e, "i"); set(v2); c.arg.forEach((x, q) => { get(v2); i32(q); op(0x46); open(0x04, {}); stack = keep.slice(); go(n, x); close(); }); stack = keep.slice(); go(n, c.next); return; }
            for (const x of [...c.arg, c.next]) { stack = keep.slice(); hand(nodeAt(r, x)); }
            load(e, "i"); op(0x0e); leb(out, c.arg.length); for (const x of [...c.arg, c.next]) { const to = nodeAt(r, x); leb(out, depthTo(n, to)); } return;
          }
          if (o === 0x2a) { giveBack(); return; }
          if (o === 0x7a) { const e = pop(); nullCheck(e); load(e); i32(0); imp("raise"); op(0x00); return; }
          if (o === 0x11a) { let h = r; while (h.caught === undefined) h = h.of.up; get(h.caught); imp("raiseAgain"); op(0x00); return; }
          if (o === 0xdc) { op(0x0c); leb(out, depth((l) => l.done === r)); return; }
          if (o === 0x111) { const e = pop(); load(e, "i"); set(r.answer); op(0x0c); leb(out, depth((l) => l.done === r)); return; }
          instruction(c);
        }
        go(n, n.end);
      }
      const depthTo = (from, to) => (to.order <= from.order ? depth((l) => l.loop === to) : depth((l) => l.block === to));
      function giveBack() {
        if (returns.k !== "void") { const e = pop(), k = kind(returns); if (k === "S") { const one = single(returns); if (one) { address(e); loadOp(one); } else copyEntry(e, 0, 0, returns); } else load(e, k); }
        get(fp); i32(FRAME); op(0x6a, 0x24, 0); op(0x0f);
      }
      // out of a try block, by way of everything that has to run on the way
      function leave(r, o) { i32(exitId(o)); set(exitLocal); op(0x0c); leb(out, depth((l) => l.out === r.of)); }

      function emitTry(r, t, go) {
        const error = local("i"), saved = local("i"); stack = [];
        i32(0); set(error);
        open(0x02, { out: t });
        open(0x06, { try: t }); // try
        emitRegion(t.body, t.body.from, []);
        op(0x19); // catch everything
        get(fp); op(0x24, 0); imp("caught"); tee(error); op(0x45); open(0x04, {}); op(0x09); leb(out, 1); close(); // not an error of the game: pass it on
        close();
        if (t.kinds === "catch") {
          for (const h of t.handlers) {
            h.caught = error;
            if (h.filter) {
              h.filter.caught = error; h.filter.answer = spare("i", 30 + tries.indexOf(t)); open(0x02, { done: h.filter }); stack = []; emitRegion(h.filter, h.filter.from, [{ k: "i", l: error, t: simple("object") }]); close(); get(h.filter.answer);
            } else { const type = ft(classes.tokenType(m.plugin, h.type)); if (type.def && type.def.missing) i32(0); else if (type.k === "object" || (type.def && type.def.fullName === "System.Exception")) i32(1); else { get(error); slot("class", type); call(helper("is")); } }
            open(0x04, { if: h }); stack = []; emitRegion(h, h.start, [{ k: "i", l: error, t: simple("object"), sure: true }]); close();
          }
          get(error); imp("raiseAgain"); op(0x00);
          close();
        } else {
          close();
          const h = t.handlers[0]; get(exitLocal); set(saved);
          if (t.kinds === "fault") { get(error); open(0x04, {}); }
          open(0x02, { done: h }); stack = []; emitRegion(h, h.start, []); close();
          if (t.kinds === "fault") close();
          get(error); open(0x04, {}); get(error); imp("raiseAgain"); op(0x00); close();
          get(saved); set(exitLocal);
        }
        const to = targets(t); stack = [];
        to.forEach((o, n) => { const more = n + 1 < to.length; if (more) { get(exitLocal); i32(exitId(o)); op(0x46); open(0x04, {}); } stack = []; if (inside(r, o)) go(t, o); else { op(0x0c); leb(out, depth((l) => l.out === r.of)); } if (more) close(); });
        if (!to.length) op(0x00);
      }

      const FRAME = 0x0fffffff; // stands for the size, which is known only at the end
      emitRegion(top, 0, []);
      op(0x00);

      // --- now the beginning can be written
      const bodyBytes = out.splice(0);
      const size = (frame + 15) & ~15;
      op(0x23, 0); i32(size); op(0x6b); tee(fp); op(0x24, 0);
      if (cleared) clear(fp, 0, cleared);
      for (const [a, l, t] of prologue) { get(fp); get(l); storeOp(t, a.frame); }
      if (needed.size) { const list = link.list([...needed]); i32(list); mem(0x28, 0); op(0x45, 0x04, 0x40); i32(list); call(helper("prepare")); op(0x0b); }
      if (m.name === ".ctor" && owner.def.hasCctor && !owner.def.isStruct && !(owner.def.flags & 0x100000)) { const a = link.slot("class", owner); i32(a); imp("init"); i32(a); mem(0x28, 0); const c = spare("i", 8); tee(c); mem(0x28, KLASS.ready); op(0x45, 0x04, 0x40); get(c); imp("initClass"); op(0x0b); }
      // put the real size in place of FRAME (5 bytes in both cases)
      const mark = []; mark.push(0x41); sleb(mark, FRAME); const real = [0x41]; for (let n = 0, x = size; n < mark.length - 1; n++) { real.push((x & 127) | (n < mark.length - 2 ? 128 : 0)); x >>= 7; }
      for (let n = 0; n + mark.length <= bodyBytes.length; n++) if (bodyBytes[n] === 0x41 && mark.every((x, q) => bodyBytes[n + q] === x)) { for (let q = 0; q < real.length; q++) bodyBytes[n + q] = real[q]; n += real.length; }
      const lead = [], groups = []; for (const k of wasmLocals) { const g = groups[groups.length - 1]; if (g && g[1] === k) g[0]++; else groups.push([1, k]); }
      leb(lead, groups.length); for (const [n, k] of groups) { leb(lead, n); lead.push(WT[k]); }
      const all = new Uint8Array(lead.length + out.length + bodyBytes.length + 1); all.set(lead); all.set(out, lead.length); all.set(bodyBytes, lead.length + out.length); all[all.length - 1] = 0x0b;
      return all;
    }

    // --- delegates: a function in a variable
    function delegateBody(f) {
      const { m, params, returns } = f, b = [0], sret = travel(returns) === "S" ? 1 : 0, n = f.sig.length - 1; // all values, with the last one (the record)
      const get = (l) => { b.push(0x20); leb(b, l); }, mem = (o, at) => { b.push(o, 0); leb(b, at); }, i32 = (v) => { b.push(0x41); sleb(b, v); };
      const self = sret, pass = () => { for (let k = self + 1; k < n - 1; k++) get(k); };
      if (m.name === "Invoke") {
        if (sret) get(0); get(self); mem(0x28, DELEGATE.self); pass(); get(self); mem(0x28, DELEGATE.method); get(self); mem(0x28, DELEGATE.invoke); b.push(0x11); leb(b, T(f.sig)); b.push(0, 0x0b); return b;
      }
      if (m.name === ".ctor") { // (this, object, function's record)
        const invoke = f.owner.def.methods.find((x) => x.name === "Invoke"), g = functionFor(invoke, f.owner), sr = travel(g.returns) === "S" ? 1 : 0, sig = g.sig, staticSig = sig.slice(0, 1 + sr) + sig.slice(2 + sr);
        // a function without an object: leave the object out
        const open = (g.open = g.open || addFunction(sig, g.name + " static", null)); if (!open.bytes) { const o = [0], go = (l) => { o.push(0x20); leb(o, l); }; if (sr) go(0); for (let k = sr + 1; k < sig.length - 1; k++) go(k); go(sr); o.push(0x28, 0); leb(o, DELEGATE.code); o.push(0x11); leb(o, T(staticSig)); o.push(0, 0x0b); open.bytes = o; }
        // several functions in one: call them all
        const many = (g.many = g.many || addFunction(sig, g.name + " many", null));
        if (!many.bytes) {
          const o = [], rk = sig[0], base = sig.length - 1, go = (l) => { o.push(0x20); leb(o, l); }, st = (l) => { o.push(0x21); leb(o, l); }, mm = (q, at) => { o.push(q, 0); leb(o, at); };
          o.push(rk === "v" ? 1 : 2, 3, 0x7f); if (rk !== "v") o.push(1, WT[rk]); // list, place, one of them, result
          go(sr); mm(0x28, DELEGATE.list); st(base); o.push(0x02, 0x40, 0x03, 0x40); go(base + 1); go(base); mm(0x28, ARRAY.length); o.push(0x4f, 0x0d, 1);
          go(base); go(base + 1); o.push(0x41, 2, 0x74, 0x6a); mm(0x28, ARRAY.data); st(base + 2); if (sr) go(0); go(base + 2); mm(0x28, DELEGATE.self); for (let k = sr + 1; k < sig.length - 2; k++) go(k); go(base + 2); mm(0x28, DELEGATE.method); go(base + 2); mm(0x28, DELEGATE.invoke); o.push(0x11); leb(o, T(sig)); o.push(0); if (rk !== "v") st(base + 3);
          go(base + 1); o.push(0x41, 1, 0x6a); st(base + 1); o.push(0x0c, 0, 0x0b, 0x0b); if (rk !== "v") go(base + 3); o.push(0x0b); many.bytes = o;
        }
        return delegateMaker(invoke.params.length, tabled(open), tabled(many));
      }
      return failing(f, "A plugin wants to run something in the background: " + f.name);
    }
    function delegateMaker(wanted, open, many) { // (this, object, function's record)
      const b = [0], get = (l) => { b.push(0x20); leb(b, l); }, mem = (o, at) => { b.push(o, 0); leb(b, at); }, i32 = (v) => { b.push(0x41); sleb(b, v); };
      get(0); get(2); mem(0x28, INFO.virtual); mem(0x36, DELEGATE.code); get(0); get(2); mem(0x36, DELEGATE.method); get(0); get(1); mem(0x36, DELEGATE.target); get(0); i32(many); mem(0x36, DELEGATE.multicast);
      get(2); mem(0x2f, INFO.flags); i32(16); b.push(0x71, 0x04, 0x40); // static
      get(2); mem(0x2d, INFO.params); i32(wanted); b.push(0x46, 0x04, 0x40); get(0); i32(open); mem(0x36, DELEGATE.invoke); get(0); get(0); mem(0x36, DELEGATE.self); b.push(0x0f, 0x0b, 0x0b);
      get(0); get(2); mem(0x28, INFO.virtual); mem(0x36, DELEGATE.invoke); get(0); get(1); mem(0x36, DELEGATE.self); b.push(0x0b);
      return b;
    }

    // --- so the game can call a function without knowing its shape: everything by address
    const invokers = new Map();
    function invokerFor(f) {
      const form = (t) => { if (!isValue(t)) return "o"; const p = kind(t) === "S" ? single(t) : plain(t); return p ? p.k : "S"; };
      const key = (f.m.static ? "s" : "i") + f.params.map(form).join() + ">" + (f.returns.k === "void" ? "v" : form(f.returns));
      if (invokers.has(key)) return invokers.get(key);
      const b = [], get = (l) => { b.push(0x20); leb(b, l); }, mem = (o, at) => { b.push(o, 0); leb(b, at); }, back = f.returns.k === "void" ? "v" : form(f.returns), rk = f.sig[0];
      if (rk === "v") b.push(0); else b.push(1, 1, WT[rk]);
      if (back === "S") get(4);
      if (!f.m.static) get(2);
      f.params.forEach((t, n) => { const k = form(t); get(3); mem(0x28, n * 4); if (k !== "o" && k !== "S") mem({ bool: 0x2d, u1: 0x2d, i1: 0x2c, char: 0x2f, u2: 0x2f, i2: 0x2e, i8: 0x29, u8: 0x29, r4: 0x2a, r8: 0x2b }[k] || 0x28, 0); });
      get(1); get(0); b.push(0x11); leb(b, T(f.sig)); b.push(0);
      if (rk !== "v") { b.push(0x21, 5); get(4); get(5); mem({ bool: 0x3a, u1: 0x3a, i1: 0x3a, char: 0x3b, u2: 0x3b, i2: 0x3b, i8: 0x37, u8: 0x37, r4: 0x38, r8: 0x39 }[back] || 0x36, 0); }
      b.push(0x0b);
      const g = addFunction("viiiii", "invoker " + key, null); g.bytes = b; invokers.set(key, g); return g;
    }
    // the same function of a struct, called on the struct in its box
    function unboxed(f) {
      if (f.unboxed) return f.unboxed;
      const b = [0], sr = travel(f.returns) === "S" ? 1 : 0; for (let k = 0; k < f.sig.length - 1; k++) { b.push(0x20); leb(b, k); if (k === sr) b.push(0x41, 8, 0x6a); } b.push(0x10); leb(b, f.index); b.push(0x0b);
      const g = addFunction(f.sig, f.name + " boxed", null); g.bytes = b; return (f.unboxed = g);
    }

    // What the game asks a part's plugin while it loads: texts for the editor, extra mass and cost.
    // An error in there would stop the whole game from loading.
    const ASKED = { GetInfo: "iii", GetModuleTitle: "iii", GetPrimaryField: "iii", GetModuleMass: "fifii", GetModuleCost: "fifii" };
    function guarded(f) {
      const m = f.m; if (!m.virtual || m.static || m.owner.isStruct || ASKED[m.name] !== f.sig || (f.sig === "iii" && m.returns.k !== "string")) return f;
      if (f.guarded) return f.guarded;
      const b = [0, 0x41], g = addFunction(f.sig, f.name + " guarded", null); sleb(b, tabled(f)); for (let k = 0; k < f.sig.length - 1; k++) b.push(0x20, k); b.push(0x10); leb(b, f.sig === "iii" ? IMPORT.safeText : IMPORT.safeNumber); b.push(0x0b);
      g.bytes = b; return (f.guarded = g);
    }

    // --- the finished module
    function build(tableFrom, placed, withNames) {
      const sections = [], section = (id, bytes) => { const h = [id]; leb(h, bytes.length); sections.push(Uint8Array.from(h), bytes); };
      const text = (s) => { const u = new TextEncoder().encode(s), o = []; leb(o, u.length); for (const x of u) o.push(x); return o; };
      for (const f of functions) T(f.sig); for (const [, s] of IMPORTS) T(s);
      { const o = []; leb(o, types.length); for (const s of types) { o.push(0x60); leb(o, s.length - 1); for (const c of s.slice(1)) o.push(WT[c]); if (s[0] === "v") o.push(0); else o.push(1, WT[s[0]]); } section(1, Uint8Array.from(o)); }
      { const o = []; leb(o, IMPORTS.length + 3); for (const [n, s] of IMPORTS) { o.push(...text("g"), ...text(n), 0); leb(o, T(s)); } o.push(...text("g"), ...text("memory"), 2, 0); leb(o, 1); o.push(...text("g"), ...text("table"), 1, 0x70, 0); leb(o, 1); o.push(...text("g"), ...text("sp"), 3, 0x7f, 1); section(2, Uint8Array.from(o)); }
      { const o = []; leb(o, functions.length); for (const f of functions) leb(o, T(f.sig)); section(3, Uint8Array.from(o)); }
      { const o = [1, 0, 0x41]; sleb(o, tableFrom); o.push(0x0b); leb(o, placed.length); for (const f of placed) leb(o, f.index); section(9, Uint8Array.from(o)); }
      {
        const parts = []; let size = 0; const c = []; leb(c, functions.length); parts.push(Uint8Array.from(c)); size += c.length;
        for (const f of functions) { const h = []; leb(h, f.bytes.length); parts.push(Uint8Array.from(h), f.bytes instanceof Uint8Array ? f.bytes : Uint8Array.from(f.bytes)); size += h.length + f.bytes.length; }
        const all = new Uint8Array(size); let p = 0; for (const x of parts) { all.set(x, p); p += x.length; } section(10, all);
      }
      if (withNames) { const o = text("name"), n = []; leb(n, functions.length); for (const f of functions) { leb(n, f.index); n.push(...text(f.name.slice(0, 120))); } o.push(1); leb(o, n.length); for (const x of n) o.push(x); section(0, Uint8Array.from(o)); }
      const total = 8 + sections.reduce((s, x) => s + x.length, 0), all = new Uint8Array(total); all.set([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]); let p = 8; for (const x of sections) { all.set(x, p); p += x.length; }
      return all;
    }
    return { compileAll, functionFor, invokerFor, unboxed, guarded, tabled, build, functions, notes, IMPORTS, kind };
  }
