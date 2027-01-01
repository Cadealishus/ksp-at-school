  // ---------------------------------------------------------------------------
  // What the game knows about its own classes
  //
  // The game comes with a name table (global-metadata.dat) and, inside its code,
  // two registration records that say where every function starts and how big
  // every class is. With both, a plugin's "call Vessel.GetHeightFromTerrain" can
  // be turned into a jump to the right place.
  //
  // Types of the game and of plugins are described the same way:
  //   { k: "i4" }                     a basic type (see SIMPLE)
  //   { k: "named", def, args }       a class, struct, enum or interface
  //   { k: "list"|"array"|"ptr"|"ref", of }
  //   { k: "var"|"mvar", n }          a placeholder of a generic class or function
  // Equal types are the same object, so they can be compared with ===.
  // ---------------------------------------------------------------------------
  const SIMPLE = { 1: "void", 2: "bool", 3: "char", 4: "i1", 5: "u1", 6: "i2", 7: "u2", 8: "i4", 9: "u4", 10: "i8", 11: "u8", 12: "r4", 13: "r8", 14: "string", 22: "typedref", 24: "i", 25: "u", 28: "object" };
  const SIMPLE_SIZE = { bool: 1, char: 2, i1: 1, u1: 1, i2: 2, u2: 2, i4: 4, u4: 4, i8: 8, u8: 8, r4: 4, r8: 8, i: 4, u: 4 };
  const SIMPLE_CLASS = { void: "Void", bool: "Boolean", char: "Char", i1: "SByte", u1: "Byte", i2: "Int16", u2: "UInt16", i4: "Int32", u4: "UInt32", i8: "Int64", u8: "UInt64", r4: "Single", r8: "Double", string: "String", typedref: "TypedReference", i: "IntPtr", u: "UIntPtr", object: "Object" };
  const CLASS_SIMPLE = Object.fromEntries(Object.entries(SIMPLE_CLASS).map(([k, v]) => ["System." + v, k]));
  const SECTION = { literals: 0, literalData: 1, strings: 2, events: 3, properties: 4, methods: 5, paramDefaults: 6, fieldDefaults: 7, defaultData: 8, marshaledSizes: 9, params: 10, fields: 11, genericParams: 12, genericLimits: 13, genericOwners: 14, nested: 15, interfaces: 16, vtables: 17, interfaceOffsets: 18, types: 19, images: 20, assemblies: 21, fieldRefs: 22, references: 23, attributeData: 24, attributeRanges: 25, unresolvedParams: 26, unresolvedRanges: 27, winNames: 28, winStrings: 29, exported: 30 };
  const SECTION_ROW = { literals: 8, events: 24, properties: 20, methods: 36, paramDefaults: 12, fieldDefaults: 12, params: 12, fields: 12, genericParams: 16, genericLimits: 4, genericOwners: 16, nested: 4, interfaces: 4, vtables: 4, interfaceOffsets: 8, types: 88, images: 40, assemblies: 64, fieldRefs: 8, references: 4, attributeRanges: 8 };

  function World(metadata, memory) {
    const utf8 = new TextDecoder();
    const md = new DataView(metadata.buffer, metadata.byteOffset, metadata.byteLength), i32 = (p) => md.getInt32(p, true), u16 = (p) => md.getUint16(p, true), u32 = (p) => md.getUint32(p, true);
    if (u32(0) !== 0xfab11baf || i32(4) !== 31) throw new Error("this version of the game keeps its name table in another format");
    const mem = new DataView(memory.buffer, memory.byteOffset, memory.byteLength), m32 = (p) => mem.getUint32(p, true), mi32 = (p) => mem.getInt32(p, true);
    const section = Object.fromEntries(Object.entries(SECTION).map(([name, n]) => [name, { at: i32(8 + n * 8), size: i32(12 + n * 8), rows: SECTION_ROW[name] ? i32(12 + n * 8) / SECTION_ROW[name] : 0 }]));
    const row = (name, i) => section[name].at + i * SECTION_ROW[name];
    const names = new Map();
    const string = (i) => { let s = names.get(i); if (s === undefined) { let e = section.strings.at + i; const from = e; while (metadata[e]) e++; names.set(i, s = utf8.decode(metadata.subarray(from, e))); } return s; };

    // --- the registration records: found by their shape
    const words = new Uint32Array(memory.buffer, memory.byteOffset, memory.byteLength >> 2), typeCount = section.types.rows;
    const metaReg = (() => {
      for (let i = words.indexOf(typeCount); i > 0; i = words.indexOf(typeCount, i + 1)) if (words[i + 2] === typeCount && i >= 10) return { at: (i - 10) * 4, classes: words[i - 9], classCount: words[i - 10], instCount: words[i - 8], insts: words[i - 7], tableCount: words[i - 6], table: words[i - 5], typeCount: words[i - 4], types: words[i - 3], specCount: words[i - 2], specs: words[i - 1], fieldOffsets: words[i + 1], sizes: words[i + 3] };
      throw new Error("the game's class sizes were not found");
    })();
    const text = (p) => { let e = p; while (memory[e]) e++; return utf8.decode(memory.subarray(p, e)); };
    const imageCount = section.images.rows;
    const codeReg = (() => {
      for (let i = words.indexOf(imageCount, 15); i > 0; i = words.indexOf(imageCount, i + 1)) {
        const list = words[i + 1];
        if (list % 4 || list < 1024 || list + imageCount * 4 > memory.length) continue;
        const first = m32(list), name = first > 1024 && first < memory.length - 64 ? m32(first) : 0;
        if (name > 1024 && name < memory.length && /^[\w.\-]+\.dll$/.test(text(name).slice(0, 80))) { const at = (i - 15) * 4; return { at, generic: m32(at + 12), genericCount: m32(at + 8), invokers: m32(at + 24), invokerCount: m32(at + 20), modules: list, moduleCount: imageCount }; }
      }
      throw new Error("the game's function tables were not found");
    })();
    const modules = new Map();
    for (let i = 0; i < codeReg.moduleCount; i++) { const at = m32(codeReg.modules + i * 4); modules.set(text(m32(at)), { at, count: m32(at + 4), code: m32(at + 8), invokers: m32(at + 20) }); }

    // --- types, one object per different type
    const known = new Map();
    let ids = 0;
    const intern = (key, make) => { let t = known.get(key); if (!t) { t = make(); t.id = ++ids; t.key = key; known.set(key, t); } return t; };
    const simple = (k) => intern(k, () => ({ k }));
    const of = (k, inner, rank = 1) => intern(k + (k === "array" ? rank : "") + "(" + inner.id + ")", () => ({ k, of: inner, rank }));
    const holder = (k, n) => intern(k + n, () => ({ k, n }));
    const named = (def, args = []) => {
      if (!args.length && def.simple) return simple(def.simple);
      return intern("n" + def.id + (args.length ? "<" + args.map((a) => a.id).join(",") + ">" : ""), () => ({ k: "named", def, args }));
    };
    const fn = (sig) => intern("fn" + sig.returns.id + "(" + sig.params.map((p) => p.id).join(",") + ")", () => ({ k: "fn", sig }));
    const open = (t) => (t.open !== undefined ? t.open : (t.open = t.k === "var" || t.k === "mvar" || (t.of ? open(t.of) : !!t.args && t.args.some(open))));
    // Put real types in place of the placeholders.
    function fill(t, args, margs) {
      if (!open(t)) return t;
      if (t.k === "var") return args && args[t.n] ? args[t.n] : t;
      if (t.k === "mvar") return margs && margs[t.n] ? margs[t.n] : t;
      if (t.of) return of(t.k, fill(t.of, args, margs), t.rank);
      return named(t.def, t.args.map((a) => fill(a, args, margs)));
    }

    // --- the game's own classes
    const defs = new Array(typeCount), byName = new Map(), images = [];
    for (let i = 0; i < imageCount; i++) { const p = row("images", i); images.push({ i, name: string(i32(p)), assembly: i32(p + 4), from: i32(p + 8), count: i32(p + 12), module: modules.get(string(i32(p))) }); }
    const imageOf = (i) => images.find((m) => i >= m.from && i < m.from + m.count);
    class GameDef {
      constructor(i) {
        const p = row("types", i);
        this.id = i; this.i = i; this.p = p; this.game = true; this.name = string(i32(p)); this.space = string(i32(p + 4)); this.flags = u32(p + 28);
        const bits = u32(p + 80); this.isStruct = !!(bits & 1); this.isEnum = !!(bits & 2); this.hasCctor = !!(bits & 8); this.token = u32(p + 84);
        this.isInterface = !!(this.flags & 0x20); this.outer = null;
      }
      get fullName() { return this.outer ? this.outer.fullName + "/" + this.name : (this.space ? this.space + "." : "") + this.name; }
      get image() { const v = imageOf(this.i); Object.defineProperty(this, "image", { value: v }); return v; }
      get byval() { return i32(this.p + 8); }
      get parent() { const at = i32(this.p + 16), v = at < 0 ? null : typeAt(at); Object.defineProperty(this, "parent", { value: v }); return v; }
      get under() { return this.isEnum ? typeAt(i32(this.p + 20)) : null; } // what an enum is made of
      get genericCount() { const g = i32(this.p + 24); return g < 0 ? 0 : i32(row("genericOwners", g) + 4); }
      get interfaces() { const from = i32(this.p + 52), v = Array.from({ length: u16(this.p + 76) }, (_, k) => typeAt(i32(row("interfaces", from + k)))); Object.defineProperty(this, "interfaces", { value: v }); return v; }
      get vtableCount() { return u16(this.p + 74); }
      get vtable() { const from = i32(this.p + 56), v = Array.from({ length: u16(this.p + 74) }, (_, k) => u32(row("vtables", from + k))); Object.defineProperty(this, "vtable", { value: v }); return v; }
      get interfaceOffsets() { const from = i32(this.p + 60), v = Array.from({ length: u16(this.p + 78) }, (_, k) => { const q = row("interfaceOffsets", from + k); return [typeAt(i32(q)), i32(q + 4)]; }); Object.defineProperty(this, "interfaceOffsets", { value: v }); return v; }
      get fields() {
        const from = i32(this.p + 32), offsets = m32(metaReg.fieldOffsets + this.i * 4), v = [];
        for (let k = 0; k < u16(this.p + 68); k++) { const q = row("fields", from + k), type = i32(q + 4); v.push({ owner: this, i: from + k, k, name: string(i32(q)), type: typeAt(type), flags: attrsAt(type), offset: offsets ? mi32(offsets + k * 4) : -1, static: !!(attrsAt(type) & 0x10) }); }
        Object.defineProperty(this, "fields", { value: v }); return v;
      }
      get methods() { const from = i32(this.p + 36), v = Array.from({ length: u16(this.p + 64) }, (_, k) => new GameMethod(this, from + k)); Object.defineProperty(this, "methods", { value: v }); return v; }
      get size() { const s = m32(metaReg.sizes + this.i * 4); return s ? { instance: m32(s), native: mi32(s + 4), statics: m32(s + 8) } : null; }
    }
    class GameMethod {
      constructor(owner, i) {
        const p = row("methods", i);
        this.owner = owner; this.i = i; this.p = p; this.game = true; this.name = string(i32(p)); this.token = u32(p + 24); this.flags = u16(p + 28); this.iflags = u16(p + 30); this.slot = u16(p + 32); this.count = u16(p + 34);
        this.static = !!(this.flags & 0x10); this.virtual = !!(this.flags & 0x40); this.abstract = !!(this.flags & 0x400);
      }
      get returns() { const v = typeAt(i32(this.p + 8)); Object.defineProperty(this, "returns", { value: v }); return v; }
      get params() { const from = i32(this.p + 16), v = Array.from({ length: this.count }, (_, k) => typeAt(i32(row("params", from + k) + 8))); Object.defineProperty(this, "params", { value: v }); return v; }
      get genericCount() { const g = i32(this.p + 20); return g < 0 ? 0 : i32(row("genericOwners", g) + 4); }
      // where the function sits in the game's table of functions; 0: it was removed, or it only exists for certain types
      get code() { const m = this.owner.image.module; return m && m.code ? m32(m.code + ((this.token & 0xffffff) - 1) * 4) : 0; }
    }
    const typeCache = new Array(metaReg.typeCount);
    const attrsAt = (i) => mem.getUint16(m32(metaReg.types + i * 4) + 4, true);
    function typeAt(i) { return typeCache[i] || (typeCache[i] = typeFrom(m32(metaReg.types + i * 4))); }
    function typeFrom(p) {
      const data = m32(p), code = memory[p + 6], byref = memory[p + 7] & 0x20;
      let t;
      if (SIMPLE[code]) t = simple(SIMPLE[code]);
      else if (code === 0x11 || code === 0x12) t = named(def(data));
      else if (code === 0x13 || code === 0x1e) t = holder(code === 0x13 ? "var" : "mvar", u16(row("genericParams", data) + 12));
      else if (code === 0x1d) t = of("list", typeFrom(data));
      else if (code === 0x0f) t = of("ptr", typeFrom(data));
      else if (code === 0x14) t = of("array", typeFrom(m32(data)), memory[data + 4]);
      else if (code === 0x15) { const g = typeFrom(m32(data)), inst = m32(data + 4); t = named(g.def || byName.get("System." + SIMPLE_CLASS[g.k]), instFrom(inst)); }
      else throw new Error("unknown type in the game: " + code);
      return byref ? of("ref", t) : t;
    }
    const instFrom = (p) => Array.from({ length: m32(p) }, (_, k) => typeFrom(m32(m32(p + 4) + k * 4)));
    const def = (i) => defs[i];
    for (let i = 0; i < typeCount; i++) defs[i] = new GameDef(i);
    for (const d of defs) { const from = i32(d.p + 48), n = u16(d.p + 72); for (let k = 0; k < n; k++) { const inner = defs[i32(row("nested", from + k))]; if (inner) inner.outer = d; } }
    for (const d of defs) { const n = d.fullName; if (!byName.has(n)) byName.set(n, d); if (CLASS_SIMPLE[n] && d.image.name === "mscorlib.dll") d.simple = CLASS_SIMPLE[n]; }
    const simpleDef = (k) => byName.get("System." + SIMPLE_CLASS[k]);
    const defOf = (t) => (t.k === "named" ? t.def : SIMPLE_CLASS[t.k] ? simpleDef(t.k) : t.k === "list" || t.k === "array" ? byName.get("System.Array") : null);

    // --- sizes, and how a value travels between functions
    const isStruct = (t) => t.k === "named" && t.def.isStruct && !t.def.isEnum;
    const isValue = (t) => (t.k === "named" ? t.def.isStruct : !!SIMPLE_SIZE[t.k] || t.k === "typedref");
    const isObject = (t) => !isValue(t) && t.k !== "ref" && t.k !== "ptr" && t.k !== "void" && t.k !== "fn";
    const plain = (t) => (t.k === "named" && t.def.isEnum ? t.def.under : t); // an enum is just a number
    const fieldsOf = (t) => t.def.fields.filter((f) => !f.static && !(f.flags & 0x40)).map((f) => ({ ...f, type: fill(f.type, t.args) }));
    // The same rules the game uses when it meets a struct it has not seen.
    function layout(t) {
      if (t.layout) return t.layout;
      t = plain(t);
      if (SIMPLE_SIZE[t.k]) return (t.layout = { size: SIMPLE_SIZE[t.k], align: SIMPLE_SIZE[t.k] });
      if (t.k === "typedref") return (t.layout = { size: 12, align: 4 });
      if (!isStruct(t)) return (t.layout = { size: 4, align: 4 });
      let at = 0, align = 1; const offsets = new Map(), d = t.def, pack = d.pack || 0;
      for (const f of fieldsOf(t)) {
        const l = layout(f.type), a = pack ? Math.min(pack, l.align) : l.align;
        if (d.explicit) { at = Math.max(at, f.at + l.size); offsets.set(f.name, f.at); align = Math.max(align, a); continue; }
        at = Math.ceil(at / a) * a; offsets.set(f.name, at); at += l.size; align = Math.max(align, a);
      }
      const size = Math.max(Math.ceil(Math.max(at, d.minSize || 0) / align) * align, 1);
      if (d.game && !t.args.length && d.size) return (t.layout = { size: d.size.instance - 8, align, offsets: new Map(d.fields.filter((f) => !f.static).map((f) => [f.name, f.offset - 8])) });
      return (t.layout = { size, align, offsets });
    }
    // A struct with a single number in it travels as that number.
    function single(t) {
      if (t.single !== undefined) return t.single;
      const f = t.def.explicit || t.def.flags & 0x10 ? [] : fieldsOf(t);
      if (f.length !== 1) return (t.single = null);
      const inner = plain(f[0].type);
      return (t.single = isStruct(inner) ? single(inner) : inner.k === "typedref" ? null : inner);
    }
    // i = 32 bits, j = 64 bits, f = float, d = double, S = the address of a struct
    function travel(t) {
      t = plain(t);
      if (t.k === "i8" || t.k === "u8") return "j";
      if (t.k === "r4") return "f";
      if (t.k === "r8") return "d";
      if (t.k === "void") return "v";
      if (t.k === "typedref") return "S";
      if (isStruct(t)) { const one = single(t); return one ? travel(one) : "S"; }
      return "i";
    }
    const signature = (self, params, returns) => {
      const r = travel(returns);
      return (r === "S" ? "v" : r) + ((r === "S" ? "S" : "") + (self ? "i" : "") + params.map(travel).join("")).replace(/S/g, "i") + "i"; // the last one is the function's own record
    };
    // Generic functions of the game exist once for all types. Values whose type is
    // not known beforehand then travel as an address, and come back through one.
    const alwaysObject = (owner, method, t) => {
      const g = t.k === "var" ? i32(owner.p + 24) : i32(method.p + 20); if (g < 0) return false;
      const p = row("genericParams", i32(row("genericOwners", g) + 12) + t.n);
      if (u16(p + 14) & 4) return true;
      for (let k = 0; k < mi16(p + 10); k++) { const c = typeAt(i32(row("genericLimits", mi16(p + 8) + k))), d = defOf(c); if (d && !d.isInterface && !d.isStruct && !/^System\.(ValueType|Enum|Object)$/.test(d.fullName)) return true; }
      return false;
    };
    const mi16 = (p) => md.getInt16(p, true);
    const unknownSize = (owner, method, t) => (t.k === "var" || t.k === "mvar" ? !alwaysObject(owner, method, t) : isStruct(t) && open(t) && fieldsOf(t).some((f) => unknownSize(owner, method, f.type)));
    function shared(m) { // how such a function wants its values: A = the address of a value of unknown size
      if (m.shared) return m.shared;
      const how = (t) => (unknownSize(m.owner, m, t) ? "A" : travel(t)), params = m.params.map(how), back = how(m.returns);
      return (m.shared = { params, back, sig: (back === "A" || back === "S" ? "v" : back) + (m.static ? "" : "i") + (back === "S" ? "i" : "") + params.map((k) => (k === "A" || k === "S" ? "i" : k)).join("") + (back === "A" ? "i" : "") + "i" });
    }
    // Which version of a generic function will the game pick, and where is it? null: it has none.
    let generics = null;
    const asObject = (t) => (isObject(t) ? simple("object") : t);
    function version(m, cargs, margs) {
      if (!generics) { generics = new Map(); for (let i = 0; i < metaReg.tableCount; i++) { const p = metaReg.table + i * 16, spec = metaReg.specs + m32(p) * 12, key = mi32(spec), all = specAt(m32(p)), full = [...all.cargs, ...all.margs].some((t) => t.k === "named" && /FullySharedGeneric/.test(t.def.name)); generics.set(full ? key : key + ":" + [...all.cargs, 0, ...all.margs].map((t) => t && t.id).join(), m32(codeReg.generic + m32(p + 4) * 4)); } }
      const exact = generics.get(m.i + ":" + [...cargs, 0, ...margs].map((t) => t && asObject(t).id).join()), any = generics.get(m.i);
      return exact ? { how: "plain", code: exact } : any ? { how: "shared", code: any } : null;
    }

    const starts = defs.map((d) => i32(d.p + 36));
    const methodAt = (i) => { // the class whose list of functions holds number i; empty classes say -1 or share a start
      if (!methodOwner) { methodOwner = new Int32Array(section.methods.rows); for (const d of defs) { const n = u16(d.p + 64); for (let k = 0; k < n; k++) methodOwner[starts[d.i] + k] = d.i; } }
      const d = defs[methodOwner[i]]; return d.methods[i - starts[d.i]];
    };
    let methodOwner = null;
    const instAt = (i) => (i < 0 ? [] : instFrom(m32(metaReg.insts + i * 4)));
    const specAt = (i) => { const s = metaReg.specs + i * 12; return { m: methodAt(mi32(s)), cargs: instAt(mi32(s + 4)), margs: instAt(mi32(s + 8)) }; };
    return { methodAt, instAt, specAt, shared, version, unknownSize, md, mem, memory, metadata, section, row, string, metaReg, codeReg, modules, images, defs, byName, simple, of, holder, named, fn, fill, open, typeAt, typeFrom, instFrom, defOf, simpleDef, isStruct, isValue, isObject, plain, fieldsOf, layout, single, travel, signature, text };
  }
