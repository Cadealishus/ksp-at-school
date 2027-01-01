  // ---------------------------------------------------------------------------
  // The classes of the plugins
  //
  // They get the same shape as the game's own classes (see world.js), so the rest
  // of the code does not care who wrote a class. Everything a plugin refers to is
  // looked up here: first in the other plugins, then in the game.
  // ---------------------------------------------------------------------------
  function PluginClasses(world, files) {
    const { simple, of, holder, named, fn, fill, byName } = world, problems = [];
    const firstType = world.defs.length, firstMethod = world.section.methods.rows, firstField = world.section.fields.rows;
    let nextType = firstType, nextMethod = firstMethod, nextField = firstField;
    const plugins = files.map(({ file, dll, extra }) => ({ file, dll, extra, name: dll.name, defs: [], methods: [], fields: [], byName: new Map(), refs: new Map(), members: new Map(), specs: new Map() }));
    const byAssembly = new Map(plugins.map((p) => [p.name.toLowerCase(), p]));
    const inGame = new Map(); // names that several parts of the game use
    for (const d of world.defs) { const k = d.image.name.replace(/\.dll$/, "") + ":" + d.fullName; inGame.set(k, d); }

    class PluginDef {
      constructor(plugin, row) {
        const t = plugin.dll.t("TypeDef");
        this.plugin = plugin; this.row = row; this.id = this.i = nextType++; this.name = t.name(row); this.space = t.space(row); this.flags = t.flags(row); this.token = 0x2000000 | row;
        this.isInterface = !!(this.flags & 0x20); this.explicit = (this.flags & 0x18) === 0x10; this.outer = null; this.genericCount = 0; this.genericRows = []; this.fields = []; this.methods = []; this.interfaces = []; this.pack = 0; this.minSize = 0; this.broken = ""; this.inner = []; this.properties = []; this.events = [];
      }
      get fullName() { return this.outer ? this.outer.fullName + "/" + this.name : (this.space ? this.space + "." : "") + this.name; }
      get hasCctor() { const v = this.methods.some((m) => m.name === ".cctor"); Object.defineProperty(this, "hasCctor", { value: v }); return v; }
    }
    const OUR_HELPERS = /^(ToolbarControl|ClickThroughBlocker|KSP_Log|SpaceTuxUtility)$/; // see extras/Helpers.cs
    const missing = new Map(), extras = new Map(); // extras: see extras/Extras.cs
    // Something the port no longer has. Code that needs it fails only when it runs.
    const gone = (name) => { if (!missing.has(name)) missing.set(name, { id: -1 - missing.size, missing: true, name, space: "", fullName: name, flags: 0, isStruct: false, isEnum: false, fields: [], methods: [], interfaces: [], parent: simple("object"), genericCount: 0, image: { name: "?" } }); return missing.get(name); };

    // --- references
    function defOfRef(plugin, row) {
      if (plugin.refs.has(row)) return plugin.refs.get(row);
      const { dll } = plugin, r = dll.t("TypeRef"), scope = r.scope(row), table = scope >>> 24, name = (r.space(row) ? r.space(row) + "." : "") + r.name(row);
      let found;
      if (table === 1) { const outer = defOfRef(plugin, scope & 0xffffff); found = outer.missing ? null : outer.plugin ? outer.plugin.byName.get(outer.fullName + "/" + r.name(row)) : byName.get(outer.fullName + "/" + r.name(row)); if (!found) found = extras.get(outer.fullName + "/" + r.name(row)) || gone(outer.fullName + "/" + r.name(row)); }
      else {
        const from = table === 35 ? dll.t("AssemblyRef").name(scope & 0xffffff) : plugin.name, other = table === 35 ? byAssembly.get(from.toLowerCase()) : plugin;
        found = (other && other.byName.get(name)) || inGame.get(from + ":" + name) || (OUR_HELPERS.test(from) && extras.get(name)) || byName.get(name) || extras.get(name) || gone(name);
      }
      plugin.refs.set(row, found);
      return found;
    }
    function typeOf(plugin, s) { // from a signature to one of our types
      switch (s.kind) {
        case "class": case "struct": return tokenType(plugin, s.token);
        case "var": case "mvar": return holder(s.kind, s.n);
        case "generic": { const t = tokenType(plugin, s.token), args = s.args.map((a) => typeOf(plugin, a)); return named(t.def || world.defOf(t), args); }
        case "list": case "ptr": case "ref": return of(s.kind, typeOf(plugin, s.of));
        case "array": return of("array", typeOf(plugin, s.of), s.rank);
        case "fn": return fn(signatureOf(plugin, s.sig));
        default: return simple(s.kind);
      }
    }
    const signatureOf = (plugin, sig) => ({ self: sig.self, generic: sig.generic, returns: typeOf(plugin, sig.returns), params: sig.params.map((p) => typeOf(plugin, p)) });
    function tokenType(plugin, token) {
      const row = token & 0xffffff;
      if (token >>> 24 === 2) return named(plugin.defs[row - 1]);
      if (token >>> 24 === 1) return named(defOfRef(plugin, row));
      if (!plugin.specs.has(row)) plugin.specs.set(row, typeOf(plugin, Dll.reader(plugin.dll.blob(plugin.dll.t("TypeSpec").sig(row))).type()));
      return plugin.specs.get(row);
    }

    // --- read all plugins: first the names, then what they say
    for (const p of plugins) {
      const t = p.dll.t("TypeDef");
      for (let r = 1; r <= t.rows; r++) p.defs.push(new PluginDef(p, r));
      const n = p.dll.t("NestedClass");
      for (let r = 1; r <= n.rows; r++) { const d = p.defs[n.inner(r) - 1]; d.outer = p.defs[n.outer(r) - 1]; d.outer.inner.push(d); }
      for (const d of p.defs) { p.byName.set(d.fullName, d); if (p.extra) extras.set(d.fullName, d); }
      const g = p.dll.t("GenericParam");
      p.methodGenerics = new Map();
      for (let r = 1; r <= g.rows; r++) { const o = g.owner(r), row = o & 0xffffff; if (o >>> 24 === 2) { p.defs[row - 1].genericRows.push(r); p.defs[row - 1].genericCount++; } else p.methodGenerics.set(row, [...(p.methodGenerics.get(row) || []), r]); }
    }
    for (const p of plugins) {
      const { dll } = p, t = dll.t("TypeDef"), f = dll.t("Field"), m = dll.t("MethodDef"), l = dll.t("ClassLayout"), at = dll.t("FieldLayout"), x = dll.t("InterfaceImpl"), rvas = dll.t("FieldRVA");
      for (let r = 1; r <= l.rows; r++) { const d = p.defs[l.type(r) - 1]; d.pack = l.pack(r); d.minSize = l.size(r); }
      const places = new Map(); for (let r = 1; r <= at.rows; r++) places.set(at.field(r), at.offset(r));
      p.data = new Map(); for (let r = 1; r <= rvas.rows; r++) p.data.set(rvas.field(r), rvas.rva(r));
      for (const d of p.defs) {
        const base = t.base(d.row);
        d.parent = base ? tokenType(p, base) : d.isInterface || d.row === 1 ? null : simple("object");
        if (d.row === 1) d.parent = null;
        const parentName = d.parent && d.parent.def ? d.parent.def.fullName : "";
        d.isEnum = parentName === "System.Enum"; d.isStruct = d.isEnum || parentName === "System.ValueType";
        if (d.parent && d.parent.def && d.parent.def.missing) d.broken = "needs " + d.parent.def.name;
        const [ff, fe] = dll.range(2, "fields", d.row, 4), [mf, me] = dll.range(2, "methods", d.row, 6);
        for (let r = ff; r < fe; r++) { const flags = f.flags(r); let type; try { type = typeOf(p, Dll.reader(dll.blob(f.sig(r))).field()); } catch { type = simple("object"); } const field = { owner: d, plugin: p, row: r, i: nextField++, name: f.name(r), flags, static: !!(flags & 0x10), type, at: places.get(r) || 0, offset: -1 }; d.fields.push(field); p.fields[r] = field; }
        if (d.isEnum) d.under = d.fields.find((q) => !q.static).type;
        for (let r = mf; r < me; r++) {
          const flags = m.flags(r), generics = p.methodGenerics.get(r) || [], sig = signatureOf(p, Dll.reader(dll.blob(m.sig(r))).method());
          const method = { owner: d, plugin: p, row: r, i: nextMethod++, name: m.name(r), flags, iflags: m.impl(r), token: 0x6000000 | r, static: !!(flags & 0x10), virtual: !!(flags & 0x40), abstract: !!(flags & 0x400), final: !!(flags & 0x20), newslot: !!(flags & 0x100), slot: 65535, rva: m.rva(r), returns: sig.returns, params: sig.params, count: sig.params.length, genericCount: generics.length, genericRows: generics };
          d.methods.push(method); p.methods[r] = method;
        }
      }
      for (let r = 1; r <= x.rows; r++) { const d = p.defs[x.type(r) - 1], face = tokenType(p, x.face(r)); if (face.def && face.def.missing) { if (!/^System\.Runtime|IReadOnly|ISerializable/.test(face.def.name)) d.broken = d.broken || "needs " + face.def.name; } else d.interfaces.push(face); }
      for (const [map, from, what, other] of [["PropertyMap", "properties", "Property", 23], ["EventMap", "events", "Event", 20]]) { const q = dll.t(map); for (let r = 1; r <= q.rows; r++) { const [a, b] = dll.range(map === "PropertyMap" ? 21 : 18, from, r, other), d = p.defs[q.type(r) - 1]; for (let k = a; k < b; k++) d[from].push({ row: k, name: dll.t(what).name(k), get: null, set: null }); } }
      const s = dll.t("MethodSemantics"), owners = new Map(); for (const d of p.defs) { for (const q of d.properties) owners.set((23 << 24) | q.row, q); for (const q of d.events) owners.set((20 << 24) | q.row, q); }
      for (let r = 1; r <= s.rows; r++) { const o = owners.get(s.owner(r)), w = s.what(r), method = p.methods[s.method(r)]; if (o) { if (w & 1 || w & 16) o.set = method; if (w & 2 || w & 8) o.get = method; } }
    }
    for (let again = true; again;) { again = false; for (const p of plugins) for (const d of p.defs) if (!d.broken) { const why = (d.parent && d.parent.def && d.parent.def.broken) || d.interfaces.map((i) => i.def && i.def.broken).find(Boolean); if (why) { d.broken = why; again = true; } } }
    for (const p of plugins) for (const d of p.defs) if (d.broken) problems.push({ plugin: p.name, what: "class " + d.fullName + " is left out: " + d.broken });

    // --- finding the function or field that a plugin means
    const chain = function* (t) { for (let c = t; c;) { yield c; const d = c.def || world.defOf(c); c = d && d.parent ? fill(d.parent, c.args) : null; } };
    const sameParams = (m, margs, c, params) => m.params.length === params.length && m.params.every((q, k) => fill(q, c.args) === params[k]);
    function findMethod(owner, name, sig) {
      const want = sig.params.map((q) => fill(q, owner.args)), back = fill(sig.returns, owner.args);
      for (const strict of [true, false]) {
        const queue = [...chain(owner)];
        if ((owner.def || {}).isInterface) { for (const i of facesOf(owner)) queue.push(i); queue.push(simple("object")); }
        for (const c of queue) {
          const d = c.def || world.defOf(c); if (!d) continue;
          for (const m of d.methods) if (m.name === name && m.genericCount === sig.generic && m.static === !sig.self && sameParams(m, null, c, want) && (!strict || fill(m.returns, c.args) === back)) return { owner: c, m };
          if (name === ".ctor") break;
        }
        if (/^op_/.test(name)) break;
      }
      return null;
    }
    // The same function in our own library. What belongs to an object there takes the object first.
    function findExtra(owner, name, sig, where = "Extra.") {
      const d = owner.def || world.defOf(owner), home = d && extras.get(where + d.fullName.replace(/[.\/`]/g, "_")); if (!home) return null;
      const make = name === ".ctor", first = Array.from({ length: d.genericCount }, (_, k) => holder("mvar", k)), rest = Array.from({ length: sig.generic || 0 }, (_, k) => holder("mvar", d.genericCount + k));
      const me = d.genericCount ? named(d, first) : d.fullName === "System.String" ? simple("string") : named(d), want = [...(sig.self && !make ? [d.isStruct ? of("ref", me) : me] : []), ...sig.params.map((q) => fill(q, first, rest))];
      const m = home.methods.find((q) => q.name === (make ? "New" : name) && q.genericCount === first.length + rest.length && q.params.length === want.length && q.params.every((x, k) => x === want[k]));
      return m ? { owner: named(home), m, margs: owner.args || [], before: owner.args || [], extra: true, makes: make, onStruct: sig.self && d.isStruct } : null; // a delegate can hold any of these, but not the address of a struct
    }
    function findField(owner, name) { for (const c of chain(owner)) { const d = c.def || world.defOf(c), f = d && d.fields.find((q) => q.name === name); if (f) return { owner: c, f }; } return null; }
    // Small "get_X" and "set_X" functions were often left out of the game, while the field behind them is still there.
    function findBehind(owner, name, sig) {
      const q = /^([gs])et_(.)(.*)$/.exec(name), get = q && q[1] === "g"; if (!q || !sig.self || sig.generic || sig.params.length !== (get ? 0 : 1)) return null;
      const want = get ? sig.returns : sig.params[0], low = q[2].toLowerCase() + q[3], X = q[2] + q[3];
      for (const n of ["m_" + X, "m_" + X[0].toUpperCase() + X.slice(1), "m_" + low, "_" + low, low, `<${X}>k__BackingField`]) { const r = findField(owner, n); if (r && !r.f.static && (r.owner.def || world.defOf(r.owner)).game && r.f.type === want) return { ...r, get }; }
      return null;
    }
    // token -> { owner, m } or { owner, f }, both with the placeholders of the class they are written in
    function member(p, token) {
      if (p.members.has(token)) return p.members.get(token);
      const row = token & 0xffffff, { dll } = p; let v;
      const self = (d) => named(d, Array.from({ length: d.genericCount }, (_, k) => holder("var", k)));
      switch (token >>> 24) {
        case 4: v = { owner: self(p.fields[row].owner), f: p.fields[row] }; break;
        case 6: v = { owner: self(p.methods[row].owner), m: p.methods[row], margs: [] }; break;
        case 43: { const s = dll.t("MethodSpec"), r = Dll.reader(dll.blob(s.sig(row))), args = r.args().map((a) => typeOf(p, a)), base = member(p, s.method(row)); v = base.missing ? { ...base, margs: args } : { ...base, margs: [...(base.before || []), ...args] }; break; }
        case 10: {
          const r = dll.t("MemberRef"), parent = r.parent(row), blob = dll.blob(r.sig(row)), name = r.name(row), table = parent >>> 24;
          if (table === 6) { v = { owner: self(p.methods[parent & 0xffffff].owner), m: p.methods[parent & 0xffffff], margs: [] }; break; }
          const owner = tokenType(p, parent);
          if ((blob[0] & 15) === 6) { const f = owner.def && owner.def.missing ? null : findField(owner, name); v = f || { missing: (owner.def || world.defOf(owner) || { fullName: owner.k }).fullName + "." + name, owner }; break; }
          const sig = signatureOf(p, Dll.reader(blob).method());
          if (owner.k === "array") { v = { owner, array: name, sig, margs: [] }; break; }
          const better = p.extra ? null : findExtra(owner, name, sig, "Instead.");
          const m = better || (owner.def && owner.def.missing) ? null : findMethod(owner, name, sig);
          const other = better || (m || (owner.def && owner.def.missing) ? null : findExtra(owner, name, sig));
          v = m ? { ...m, margs: [], wanted: sig.returns } : other || { missing: (owner.def || world.defOf(owner) || { fullName: owner.k }).fullName + "." + name + "(" + sig.params.map(show).join(", ") + ")", owner, sig, behind: owner.def && owner.def.missing ? null : findBehind(owner, name, sig) };
          break;
        }
        default: throw new Error("unknown token " + token.toString(16));
      }
      p.members.set(token, v);
      return v;
    }
    const show = (t) => (t.k === "named" ? t.def.name.replace(/`\d+$/, "") + (t.args.length ? "<" + t.args.map(show).join(", ") + ">" : "") : t.of ? show(t.of) + { list: "[]", array: "[,]", ptr: "*", ref: "&" }[t.k] : t.k + (t.n !== undefined ? t.n : ""));

    // --- interfaces and the table of virtual functions
    function facesOf(t) { // all interfaces a class has, without those of its parents
      const d = t.def || world.defOf(t), list = [];
      const add = (i) => { if (!list.includes(i)) { list.push(i); for (const k of (i.def ? i.def.interfaces : [])) add(fill(k, i.args)); } };
      if (d) for (const i of d.interfaces) add(fill(i, t.args));
      return list;
    }
    const decode = (code) => { // an entry of the game's own tables
      const kind = code >>> 29, i = (code & 0x1fffffff) >>> 1;
      if (!kind) return null; // abstract: a place without a function
      if (kind === 3) { const m = world.methodAt(i); return { owner: null, m, margs: [] }; }
      const s = world.specAt(i);
      return { owner: named(s.m.owner, s.cargs), m: s.m, margs: s.margs };
    };
    const tables = new Map();
    // { entries: [{ owner, m }], faces: [[interface, place]] } for a class with its types filled in
    function vtable(t) {
      if (tables.has(t)) return tables.get(t);
      const d = t.def || world.defOf(t); let v;
      if (d.game) v = { entries: d.vtable.map((c) => { const e = decode(c); return e && { owner: e.owner ? fill(e.owner, t.args) : ownerFor(t, e.m), m: e.m }; }), faces: d.interfaceOffsets.map(([i, at]) => [fill(i, t.args), at]) };
      else v = d.missing ? vtable(simple("object")) : build(t, d);
      tables.set(t, v);
      return v;
    }
    const ownerFor = (t, m) => { for (const c of chain(t)) if ((c.def || world.defOf(c)) === m.owner) return c; return named(m.owner, []); };
    function build(t, d) {
      if (d.isInterface) { d.methods.forEach((m, k) => { m.slot = k; }); return { entries: [], faces: [] }; }
      const up = d.parent ? vtable(fill(d.parent, t.args)) : { entries: [], faces: [] };
      const entries = up.entries.slice(), faces = up.faces.slice(), own = new Map();
      const added = facesOf(t);
      for (const i of added) if (!faces.some((x) => x[0] === i)) { const n = methodsOfFace(i); faces.push([i, entries.length]); for (let k = 0; k < n; k++) entries.push(null); }
      const placeOf = (i) => { const x = faces.find((q) => q[0] === i); return x ? x[1] : -1; };
      const isFace = (k) => faces.some(([i, at]) => k >= at && k < at + methodsOfFace(i));
      const put = (slot, m) => { const before = entries[slot]; entries[slot] = { owner: t, m }; if (before && !before.m.owner.isInterface) for (let k = 0; k < entries.length; k++) if (entries[k] && entries[k].m === before.m && k !== slot) entries[k] = { owner: t, m }; };
      for (const m of d.methods) {
        if (!m.virtual) continue;
        let slot = -1;
        if (!m.newslot) for (const c of chain(d.parent ? fill(d.parent, t.args) : null)) {
          const cd = c.def || world.defOf(c); if (!cd) continue;
          if (!cd.game) vtable(c);
          const o = cd.methods.find((q) => q.virtual && q.name === m.name && q.genericCount === m.genericCount && q.params.length === m.params.length && q.params.every((x, k) => fill(x, c.args) === fill(m.params[k], t.args)));
          if (o) { slot = o.slot; break; }
        }
        if (slot >= 0 && slot < entries.length) put(slot, m); else { slot = entries.length; entries.push({ owner: t, m }); }
        m.slot = slot;
      }
      const fixed = new Set(), impl = d.plugin.dll.t("MethodImpl");
      for (const r of (d.plugin.impls || (d.plugin.impls = readImpls(impl))).get(d.row) || []) {
        const body = member(d.plugin, impl.body(r)), decl = member(d.plugin, impl.declaration(r));
        if (!body.m || !decl.m) continue;
        const owner = fill(decl.owner, t.args), dd = decl.m.owner; if (!dd.game) vtable(owner);
        if (dd.isInterface) { const at = placeOf(owner); if (at >= 0) { entries[at + decl.m.slot] = { owner: t, m: body.m }; fixed.add(at + decl.m.slot); } } else put(decl.m.slot, body.m);
      }
      // Which function answers for each function of an interface. An abstract parent leaves some of them open.
      for (const [i, at] of faces) {
        const inherited = !added.includes(i); if (!i.def.game) vtable(i);
        for (const q of i.def.methods) {
          if (!q.virtual || fixed.has(at + q.slot) || (inherited && entries[at + q.slot] && !entries[at + q.slot].m.abstract)) continue;
          for (const c of chain(t)) {
            const cd = c.def || world.defOf(c); if (!cd) continue;
            const o = cd.methods.find((m) => m.virtual !== undefined && !m.static && (m.flags & 7) === 6 && m.name === q.name && m.genericCount === q.genericCount && m.params.length === q.params.length && m.params.every((x, k) => fill(x, c.args) === fill(q.params[k], i.args)) && fill(m.returns, c.args) === fill(q.returns, i.args));
            if (o) { const final = o.virtual && o.slot < entries.length && entries[o.slot] && !isFace(o.slot) ? entries[o.slot] : { owner: c, m: o }; entries[at + q.slot] = final; break; }
          }
        }
      }
      return { entries, faces };
    }
    const methodsOfFace = (i) => i.def.methods.length;
    const readImpls = (impl) => { const v = new Map(); for (let r = 1; r <= impl.rows; r++) { const d = impl.type(r); v.set(d, [...(v.get(d) || []), r]); } return v; };

    // --- where the fields of a class are
    function place(t) { // { size, actual, align, offsets }
      if (t.place) return t.place;
      const d = t.def || world.defOf(t);
      if (!d) return (t.place = { size: 8, actual: 8, align: 4, offsets: new Map() });
      if (d.game && !t.args?.length && d.size) return (t.place = { size: d.size.instance, actual: d.size.instance, align: 4, offsets: new Map(d.fields.filter((f) => !f.static).map((f) => [f.name, f.offset])) });
      if (d.isStruct) { const l = world.layout(t); return (t.place = { size: l.size + 8, actual: l.size + 8, align: l.align, offsets: new Map([...(l.offsets || [])].map(([k, v]) => [k, v + 8])) }); }
      const up = d.parent ? place(fill(d.parent, t.args)) : { size: 8, actual: 8, align: 4 }, offsets = new Map();
      let at = up.actual, align = up.align;
      for (const f of d.fields) { if (f.static) continue; const l = world.layout(fill(f.type, t.args)); at = Math.ceil(at / l.align) * l.align; offsets.set(f.name, at); at += Math.max(l.size, 1); align = Math.max(align, l.align); }
      return (t.place = { actual: at, size: Math.ceil(at / align) * align, align, offsets });
    }
    function statics(t) { // static fields live together in a block of their own
      if (t.statics) return t.statics;
      const d = t.def || world.defOf(t), offsets = new Map(); let at = 0;
      if (d.game && !(t.args || []).length) return (t.statics = { size: d.size.statics, offsets: new Map(d.fields.filter((f) => f.static).map((f) => [f.name, f.offset])) });
      for (const f of d.fields) { if (!f.static || f.flags & 0x40) continue; const l = world.layout(fill(f.type, t.args)); at = Math.ceil(at / l.align) * l.align; offsets.set(f.name, at); at += Math.max(l.size, 1); }
      return (t.statics = { size: at, offsets });
    }
    // Reads every class and the head of every function, to find a broken file.
    const check = () => { for (const p of plugins) for (const d of p.defs) if (!d.broken) { d.fields.length; for (const m of d.methods) { m.params.length; m.returns; } vtable(named(d, Array.from({ length: d.genericCount }, (_, n) => holder("var", n)))); } };
    return { check, plugins, problems, tokenType, typeOf, signatureOf, member, vtable, facesOf, place, statics, chain, show, findMethod, findField, firstType, firstMethod, firstField, counts: () => ({ types: nextType, methods: nextMethod, fields: nextField }) };
  }
