  // ---------------------------------------------------------------------------
  // Linking: the plugins become part of the game
  //
  // The game's own tables get new rows at the end: classes, functions, fields,
  // texts, attributes and the types they use. When the game then starts, it finds
  // the plugins' classes as if they had been there when it was built. That is
  // why reflection, "save this field", coroutines and so on simply work.
  //
  // "machine" gives access to the game's memory: alloc(bytes) and bytes().
  // ---------------------------------------------------------------------------
  function Rows(size = 4096) {
    let a = new Uint8Array(size), v = new DataView(a.buffer), n = 0;
    const fit = (k) => { if (n + k > a.length) { const b = new Uint8Array(Math.max(a.length * 2, n + k)); b.set(a); a = b; v = new DataView(a.buffer); } };
    return {
      get length() { return n; },
      u8(x) { fit(1); a[n++] = x; }, u16(x) { fit(2); v.setUint16(n, x, true); n += 2; },
      i32(...xs) { fit(xs.length * 4); for (const x of xs) { v.setInt32(n, x, true); n += 4; } },
      add(bytes) { fit(bytes.length); a.set(bytes, n); n += bytes.length; },
      // small numbers take less room in the game's tables
      small(x) { x >>>= 0; if (x < 0x80) this.u8(x); else if (x < 0x4000) { this.u8(0x80 | (x >> 8)); this.u8(x & 255); } else if (x < 0x20000000) { this.u8(0xc0 | (x >>> 24)); this.u8((x >>> 16) & 255); this.u8((x >>> 8) & 255); this.u8(x & 255); } else if (x === 0xfffffffe) this.u8(0xfe); else if (x === 0xffffffff) this.u8(0xff); else { this.u8(0xf0); this.i32(x); } },
      smallSigned(x) { this.small(x === -2147483648 ? 0xffffffff : x < 0 ? ((-(x + 1)) << 1) | 1 : x << 1); },
      bytes() { return a.subarray(0, n); },
    };
  }

  function Linker(world, files, machine, options = {}) {
    const { section, metaReg, codeReg, named, isValue, isStruct, open } = world, utf8 = new TextEncoder();
    const classes = PluginClasses(world, files), { plugins } = classes;
    const mem = () => { const b = machine.bytes(); return new DataView(b.buffer, b.byteOffset, b.byteLength); };
    const put = (at, ...xs) => { const v = mem(); xs.forEach((x, n) => v.setInt32(at + n * 4, x, true)); return at; };

    // pieces of the game's memory, taken in large blocks
    let block = 0, left = 0;
    const alloc = (size, align = 4) => { const skip = (align - (block % align)) % align; if (left < size + skip) { const n = Math.max(size + 16, 1 << 20); block = (machine.alloc(n) + 15) & ~15; left = n - 16; machine.bytes().fill(0, block, block + left); return alloc(size, align); } const at = block + skip; block += size + skip; left -= size + skip; return at; };

    // --- new rows
    const extra = Object.fromEntries(Object.keys(SECTION).map((n) => [n, Rows(n === "strings" || n === "types" ? 65536 : 4096)]));
    const strings = new Map();
    const str = (s) => { if (!strings.has(s)) { strings.set(s, section.strings.size + extra.strings.length); extra.strings.add(utf8.encode(s)); extra.strings.u8(0); } return strings.get(s); };
    let nextParam = section.genericParams.rows, nextOwner = section.genericOwners.rows;
    for (const p of plugins) for (const d of p.defs) { if (d.genericCount) { d.owner = nextOwner++; d.firstParam = nextParam; nextParam += d.genericCount; } for (const m of d.methods) if (m.genericCount) { m.ownerRow = nextOwner++; m.firstParam = nextParam; nextParam += m.genericCount; } }

    // --- types, as the game writes them down
    const typeRows = new Map(), newTypes = [], newInsts = [], newClasses = [], newSpecs = [], specRows = new Map(), instRows = new Map(), classRows = new Map();
    for (let i = 0; i < metaReg.instCount; i++) { const at = world.mem.getUint32(metaReg.insts + i * 4, true), key = world.instFrom(at).map((t) => t.id).join(); if (!instRows.has(key)) instRows.set(key, { i, at }); }
    for (let i = 0; i < metaReg.classCount; i++) { const at = world.mem.getUint32(metaReg.classes + i * 4, true), g = world.typeFrom(world.mem.getUint32(at, true)), inst = world.mem.getUint32(at + 4, true), key = (g.def || world.defOf(g)).id + "<" + world.instFrom(inst).map((t) => t.id).join(); if (!classRows.has(key)) classRows.set(key, at); }
    const where = (t, c) => (open(t) ? "@" + (c.def ? c.def.id : "") + (c.method ? "." + c.method.i : "") : "");
    const CODE = Object.fromEntries(Object.entries(SIMPLE).map(([n, k]) => [k, +n]));
    // the address of the record of a type
    function typeRow(t, c = {}, attrs = 0) {
      if (t.def && t.def.missing) t = world.simple("object");
      const key = t.id + where(t, c) + ":" + attrs;
      if (typeRows.has(key)) return typeRows.get(key);
      const at = alloc(8), v = { at, i: metaReg.typeCount + newTypes.length };
      typeRows.set(key, v); newTypes.push(at);
      let data = 0, code = 0, bits = 0, x = t;
      if (x.k === "ref") { bits |= 0x20; x = x.of; if (x.def && x.def.missing) x = world.simple("object"); }
      if (x.k !== "void" && isValue(x)) bits |= 0x80;
      if (x.k === "named" && x.args.length) {
        code = 0x15; const g = (x.def.id) + "<" + x.args.map((a) => a.id).join(), gk = g + where(x, c);
        if (!classRows.has(gk)) { const inst = instRow(x.args, c), base = typeRow(named(x.def)), r = alloc(16); put(r, base.at, inst.at, 0, 0); classRows.set(gk, r); newClasses.push(r); }
        data = classRows.get(gk);
      } else if (x.k === "named") { code = x.def.isStruct ? 0x11 : 0x12; data = x.def.i; } else if (x.k === "list") { code = 0x1d; data = typeRow(x.of, c).at; } else if (x.k === "ptr") { code = 0x0f; data = typeRow(x.of, c).at; } else if (x.k === "array") { code = 0x14; data = alloc(16); put(data, typeRow(x.of, c).at, x.rank, 0, 0); } else if (x.k === "var" || x.k === "mvar") {
        code = x.k === "var" ? 0x13 : 0x1e; const o = x.k === "var" ? c.def : c.method; if (!o || o.firstParam === undefined) throw new Error("placeholder without an owner"); data = o.firstParam + x.n;
      } else if (x.k === "fn") code = 0x18; else { code = CODE[x.k]; data = world.simpleDef(x.k).i; }
      const w = mem(); w.setUint32(at, data, true); w.setUint16(at + 4, attrs, true); w.setUint8(at + 6, code); w.setUint8(at + 7, bits);
      return v;
    }
    function instRow(list, c = {}) {
      const key = list.map((t) => t.id).join() + (list.some(open) ? where(list.find(open), c) : "");
      if (!instRows.has(key)) { const args = list.map((t) => typeRow(t, c).at), argv = alloc(4 * list.length), at = alloc(8); put(argv, ...args); put(at, list.length, argv); instRows.set(key, { i: metaReg.instCount + newInsts.length, at }); newInsts.push(at); }
      return instRows.get(key);
    }
    function specRow(m, cargs, margs, c = {}) {
      const a = cargs.length ? instRow(cargs, c).i : -1, b = margs.length ? instRow(margs, c).i : -1, key = m.i + ":" + a + ":" + b;
      if (!specRows.has(key)) { specRows.set(key, metaReg.specCount + newSpecs.length); newSpecs.push([m.i, a, b]); }
      return specRows.get(key);
    }

    // --- places that the game fills in when they are first needed
    const roomForSlots = 4096 + files.reduce((s, f) => s + (f.dll.bytes.length >> 3), 0), slotsAt = machine.alloc(roomForSlots * 4 + 16), slots = new Map(), texts = new Map();
    let slotCount = 0; const slotNames = []; // (names only for tests)
    const encode = (kind, i) => ((kind << 29) | (i << 1) | 1) | 0;
    function slot(what, x) {
      let value;
      if (what === "text") { if (!texts.has(x)) { const u = utf8.encode(x); texts.set(x, section.literals.rows + texts.size); extra.literals.i32(u.length, section.literalData.size + extra.literalData.length); extra.literalData.add(u); } value = encode(5, texts.get(x)); } else if (what === "class") value = encode(1, typeRow(x).i); else if (what === "type") value = encode(2, typeRow(x).i); else if (what === "field") { extra.fieldRefs.i32(typeRow(x.owner).i, x.f.i - firstFieldOf(x.f)); value = encode(4, section.fieldRefs.rows + extra.fieldRefs.length / 8 - 1); } else {
        const cargs = (x.owner && x.owner.args) || [];
        value = cargs.length || x.margs.length ? encode(6, specRow(x.m, cargs, x.margs)) : encode(3, x.m.i);
      }
      if (slots.has(value)) return slots.get(value);
      if (slotCount >= roomForSlots) throw new Error("too many things in one plugin");
      const at = slotsAt + slotCount++ * 4; put(at, value); slots.set(value, at);
      if (options.debug) slotNames.push([at, what, x]);
      return at;
    }
    const firstFieldOf = (f) => (f.owner.game ? world.md.getInt32(f.owner.p + 32, true) : f.owner.fields[0].i);
    const data = (bytes) => { const at = alloc(bytes.length, 8); machine.bytes().set(bytes, at); return at; };
    const list = (addresses) => { const at = alloc(8 + addresses.length * 4); put(at, 0, addresses.length, ...addresses); return at; };

    // --- the code
    const placed = [], generic = [];
    const compiler = Compiler(world, classes, { slot, data, list, debug: options.debug, tablePlace: (f) => { placed.push(f); return machine.table + placed.length - 1; }, genericFunction: (f) => generic.push(f) });
    // Every function needs its place in the class before code can call it.
    for (const p of plugins) for (const d of p.defs) if (!d.broken) classes.vtable(named(d, Array.from({ length: d.genericCount }, (_, n) => world.holder("var", n))));
    compiler.compileAll();
    // what the game needs to be told about each plugin
    const versionOf = (p) => { // from [assembly: KSPAssembly("name", 1, 2)], or else from the file itself
      const t = p.dll.t("CustomAttribute"), a = p.dll.t("Assembly"), v = a.rows ? [a.major(1), a.minor(1), a.build(1)] : [0, 0, 0];
      for (let r = 1; r <= t.rows; r++) { if (t.parent(r) !== 0x20000001) continue; const ref = classes.member(p, t.type(r)); if (!ref || !ref.m || ref.m.owner.fullName !== "KSPAssembly") continue; const b = p.dll.blob(t.value(r)), d = new DataView(b.buffer, b.byteOffset), at = 3 + b[2]; return [0, 1, 2].map((n) => (n + 2 < ref.m.params.length + 1 && at + n * 4 + 4 <= b.length - 2 ? d.getInt32(at + n * 4, true) : 0)); }
      return v;
    };
    const location = (p) => { // as on a desktop: the folder, and the whole path of the file
      const file = p.file.replace(/\\/g, "/").replace(/^\/?(GameData\/)?/i, "");
      return { url: slot("text", file.replace(/\/?[^/]*$/, "")), path: slot("text", "/GameData/" + file) };
    };
    const registered = plugins.map((p) => ({ name: p.name, version: p.extra ? [4, 2, 3] : versionOf(p), any: slot("class", named(p.defs[0])), title: slot("text", p.name), nothing: slot("text", ""), ...location(p) }));

    // --- attributes, like [KSPField(isPersistant = true)]
    function attributes(p) {
      const t = p.dll.t("CustomAttribute"), groups = new Map();
      for (let r = 1; r <= t.rows; r++) { const k = t.parent(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      const rows = [];
      for (const [token, list2] of groups) {
        const made = [];
        for (const r of list2) {
          try { const a = attribute(p, classes.member(p, t.type(r)), p.dll.blob(t.value(r))); if (a) made.push(a); } catch (err) { if (options.debug) options.debug("attribute of " + p.name, err); }
        }
        if (made.length) rows.push([token, made]);
      }
      rows.sort((a, b) => a[0] - b[0]);
      const from = section.attributeRanges.rows + extra.attributeRanges.length / 8;
      for (const [token, made] of rows) {
        extra.attributeRanges.i32(token, section.attributeData.size + extra.attributeData.length);
        extra.attributeData.small(made.length); for (const a of made) extra.attributeData.i32(a.ctor); for (const a of made) extra.attributeData.add(a.bytes);
      }
      extra.attributeRanges.i32(0x20000000, section.attributeData.size + extra.attributeData.length); // where the last one ends
      return [from, rows.length];
    }
    const SKIP = /^System\.(Runtime\.(CompilerServices|InteropServices|Versioning)|Diagnostics|Security|ComponentModel)\./;
    function attribute(p, ref, blob) {
      if (!ref || ref.missing || !ref.m) return null;
      const d = ref.m.owner; if (SKIP.test(d.fullName) || d.broken) return null;
      const v = new DataView(blob.buffer, blob.byteOffset, blob.byteLength), out = Rows(64); let at = 2;
      const size = () => { const b = blob[at]; if (b < 128) { at++; return b; } if (b < 192) { at += 2; return ((b & 63) << 8) | blob[at - 1]; } at += 4; return ((b & 31) << 24) | (blob[at - 3] << 16) | (blob[at - 2] << 8) | blob[at - 1]; };
      const text = () => { if (blob[at] === 255) { at++; return null; } const n = size(); at += n; return new TextDecoder().decode(blob.subarray(at - n, at)); };
      const byName = (s) => { const [full, asm] = s.split(/,\s*/), n = full.replace(/\+/g, "/"); for (const q of asm ? plugins.filter((x) => x.name === asm) : [p]) if (q.byName.has(n)) return named(q.byName.get(n)); for (const q of [p, ...plugins]) if (q.byName.has(n)) return named(q.byName.get(n)); const g = world.byName.get(n); if (!g) throw new Error("unknown type " + s); return named(g); };
      const readType = () => { const c = blob[at++]; if (c === 0x1d) return world.of("list", readType()); if (c === 0x50) return { k: "systemtype" }; if (c === 0x51) return world.simple("object"); if (c === 0x55) return byName(text()); return world.simple(SIMPLE[c]); };
      const tag = (t) => { if (t.k === "named" && t.def.isEnum) { out.u8(0x55); out.smallSigned(typeRow(t).i); } else if (t.k === "systemtype") out.u8(0xff); else if (t.k === "list") out.u8(0x1d); else out.u8(CODE[t.k]); };
      const value = (t, tagged) => {
        if (t.k === "named" && t.def.fullName === "System.Type") t = { k: "systemtype" };
        if (t.k === "object") { value(readType(), true); return; }
        if (tagged) tag(t);
        const e = t.k === "named" && t.def.isEnum ? world.plain(t) : t;
        if (t.k === "list") { const n = v.getInt32(at, true); at += 4; if (n === -1) { out.smallSigned(-1); return; } out.smallSigned(n); let of = t.of; if (of.k === "named" && of.def.fullName === "System.Type") of = { k: "systemtype" }; if (of.k === "object") { tag(of); out.u8(1); for (let n2 = 0; n2 < n; n2++) value(of, true); } else { tag(of); out.u8(0); for (let n2 = 0; n2 < n; n2++) value(of, false); } return; }
        switch (e.k) {
          case "string": { const s = text(); if (s === null) out.smallSigned(-1); else { const u = utf8.encode(s); out.smallSigned(u.length); out.add(u); } return; }
          case "systemtype": { const s = text(); out.smallSigned(s === null ? -1 : typeRow(byName(s)).i); return; }
          case "bool": case "u1": case "i1": out.u8(blob[at++]); return;
          case "char": case "i2": case "u2": out.u16(v.getUint16(at, true)); at += 2; return;
          case "i4": out.smallSigned(v.getInt32(at, true)); at += 4; return;
          case "u4": out.small(v.getUint32(at, true)); at += 4; return;
          case "i8": case "u8": case "r8": out.add(blob.subarray(at, at + 8)); at += 8; return;
          case "r4": out.add(blob.subarray(at, at + 4)); at += 4; return;
          default: throw new Error("unknown attribute value " + e.k);
        }
      };
      const params = ref.m.params, fixed = Rows(64);
      params.forEach((t) => value(t, true)); fixed.add(out.bytes());
      const after = out.length, count = v.getUint16(at, true); at += 2; const fields = [], props = [];
      for (let n = 0; n < count; n++) {
        const isField = blob[at++] === 0x53, t = readType(), name = text(), from = out.length; value(t, true); const bytes = out.bytes().slice(from);
        let home = null; for (const c of classes.chain(named(d))) { const q = c.def || world.defOf(c), all = isField ? q.fields : propertiesOf(q), i = all.findIndex((x) => x.name === name); if (i >= 0) { home = [q, i]; break; } }
        if (!home) continue; // the game forgot this setting
        const w = Rows(64); w.add(bytes); if (home[0] === d) w.smallSigned(home[1]); else { w.smallSigned(-(home[1] + 1)); w.small(home[0].i); } (isField ? fields : props).push(w.bytes());
      }
      const done = Rows(64); done.small(params.length); done.small(fields.length); done.small(props.length); done.add(fixed.bytes().subarray(0, after)); for (const x of [...fields, ...props]) done.add(x);
      return { ctor: ref.m.i, bytes: done.bytes() };
    }
    const propertiesOf = (d) => (d.game ? Array.from({ length: world.md.getUint16(d.p + 66, true) }, (_, n) => ({ name: world.string(world.md.getInt32(world.row("properties", world.md.getInt32(d.p + 44, true) + n), true)) })) : d.properties);

    // --- the rows of every class
    const PLACEHOLDERS = (d) => Array.from({ length: d.genericCount }, (_, n) => world.holder("var", n));
    const self = (d) => named(d, PLACEHOLDERS(d));
    let paramRow = section.params.rows, propertyRow = section.properties.rows, eventRow = section.events.rows, nestedRow = section.nested.rows, faceRow = section.interfaces.rows, tableRow = section.vtables.rows, offsetRow = section.interfaceOffsets.rows;
    const fieldOffsets = [], sizes = [], defaults = [], paramDefaults = [], modules = [];
    const finalizer = world.simpleDef("object").methods.find((m) => m.name === "Finalize");
    plugins.forEach((p, pn) => {
      const { dll } = p, params = dll.t("Param"), gp = dll.t("GenericParam"), imageRow = section.images.rows + pn, firstType = p.defs[0].i, paramAt = new Map();
      for (const d of p.defs) {
        const ok = !d.broken, t = self(d), c = { def: d }, table = ok && !d.isInterface ? classes.vtable(t) : { entries: [], faces: [] }, place = ok && d.parent ? classes.place(t) : { size: 8, offsets: new Map() }, still = classes.statics(d.genericCount ? t : named(d));
        const methods = ok ? d.methods : [], byval = typeRow(named(d)).i, hasFinalizer = table.entries[1] && table.entries[1].m !== finalizer;
        const w = extra.types;
        w.i32(str(d.name), str(d.space), byval, d.outer ? typeRow(named(d.outer)).i : -1, d.parent ? typeRow(ok ? d.parent : world.simple("object"), c).i : -1, d.isEnum ? typeRow(d.under).i : byval, d.genericCount ? d.owner : -1, d.flags,
          d.fields.length ? d.fields[0].i : -1, methods.length ? methods[0].i : -1, d.events.length && ok ? eventRow : -1, d.properties.length && ok ? propertyRow : -1, d.inner.length ? nestedRow : -1, ok && d.interfaces.length ? faceRow : -1, table.entries.length ? tableRow : -1, table.faces.length ? offsetRow : -1);
        w.u16(methods.length); w.u16(ok ? d.properties.length : 0); w.u16(d.fields.length); w.u16(ok ? d.events.length : 0); w.u16(d.inner.length); w.u16(table.entries.length); w.u16(ok ? d.interfaces.length : 0); w.u16(table.faces.length);
        w.i32((d.isStruct ? 1 : 0) | (d.isEnum ? 2 : 0) | (hasFinalizer ? 4 : 0) | (ok && d.hasCctor ? 8 : 0) | (d.pack ? 0 : 1 << 10) | (d.minSize ? 0 : 1 << 11), d.token);
        for (const f of d.fields) { let type; try { type = typeRow(f.type, c, f.flags).i; } catch { type = typeRow(world.simple("object"), {}, f.flags).i; } extra.fields.i32(str(f.name), type, 0x4000000 | f.row); }
        for (const m of d.methods) {
          const mc = { def: d, method: m.genericCount ? m : null }, [pf] = dll.range(6, "params", m.row, 8), names = new Map(), [, pe] = dll.range(6, "params", m.row, 8);
          for (let r = pf; r < pe; r++) { names.set(params.order(r), r); if (params.order(r)) paramAt.set(r, paramRow + params.order(r) - 1); }
          extra.methods.i32(str(m.name), d.i, typeRow(m.returns, mc).i, 0x8000000, m.params.length ? paramRow : -1, m.genericCount ? m.ownerRow : -1, m.token); extra.methods.u16(m.flags); extra.methods.u16(m.iflags); extra.methods.u16(m.slot); extra.methods.u16(m.params.length);
          m.params.forEach((q, n) => { const r = names.get(n + 1); extra.params.i32(str(r ? params.name(r) : "p" + n), 0x8000000 | (r || 0), typeRow(q, mc, r ? params.flags(r) : 0).i); paramRow++; });
        }
        if (ok) for (const q of d.properties) { const t2 = dll.t("Property"); extra.properties.i32(str(q.name), q.get ? q.get.i - d.methods[0].i : -1, q.set ? q.set.i - d.methods[0].i : -1, t2.flags(q.row), 0x17000000 | q.row); propertyRow++; }
        if (ok) for (const q of d.events) { const t2 = dll.t("Event"); extra.events.i32(str(q.name), typeRow(classes.tokenType(p, t2.type(q.row)), c).i, q.get ? q.get.i - d.methods[0].i : -1, q.set ? q.set.i - d.methods[0].i : -1, -1, 0x14000000 | q.row); eventRow++; }
        for (const q of d.inner) { extra.nested.i32(q.i); nestedRow++; }
        if (ok) for (const q of d.interfaces) { extra.interfaces.i32(typeRow(q, c).i); faceRow++; }
        for (const e of table.entries) { let code = 0; if (e) { const a = e.owner && e.owner.args && e.owner.args.length && e.owner !== t ? e.owner.args : []; code = e.m.abstract ? 0 : a.length ? encode(6, specRow(e.m, a, [], c)) : encode(3, e.m.i); } extra.vtables.i32(code); tableRow++; }
        for (const [face, at] of table.faces) { extra.interfaceOffsets.i32(typeRow(face, c).i, at); offsetRow++; }
        // sizes: only for classes without placeholders, the game works out the others itself
        if (d.fields.length) { const at = alloc(4 * d.fields.length); put(at, ...d.fields.map((f) => (d.genericCount ? 0 : f.static ? still.offsets.get(f.name) ?? 0 : place.offsets.get(f.name) ?? 0))); fieldOffsets.push(at); } else fieldOffsets.push(0);
        sizes.push(put(alloc(16), d.genericCount || d.isInterface || d.row === 1 ? 0 : place.size, d.isStruct && !d.genericCount ? place.size - 8 : -1, d.genericCount ? 0 : still.size, 0));
        // placeholders
        const owners = [[d, d.genericRows, d.owner, d.i, 0], ...d.methods.filter((m) => m.genericCount).map((m) => [m, m.genericRows, m.ownerRow, m.i, 1])];
        for (const [o, rows, , index, isMethod] of owners) { if (!rows.length) continue; extra.genericOwners.i32(index, rows.length, isMethod, o.firstParam); rows.forEach((r, n) => { extra.genericParams.i32(isMethod ? o.ownerRow : o.owner, str(gp.name(r))); extra.genericParams.u16(0); extra.genericParams.u16(0); extra.genericParams.u16(n); extra.genericParams.u16(gp.flags(r)); }); }
      }
      // fixed values: const fields, enum members, optional parameters
      const k = dll.t("Constant");
      for (let r = 1; r <= k.rows; r++) {
        const parent = k.parent(r), row = parent & 0xffffff, type = world.simple(SIMPLE[k.type(r)] || "object"), blob = dll.blob(k.value(r)), v = new DataView(blob.buffer, blob.byteOffset, blob.byteLength), at = section.defaultData.size + extra.defaultData.length, o = extra.defaultData;
        const isNull = k.type(r) === 0x12;
        if (!isNull) { if (type.k === "i4") o.smallSigned(v.getInt32(0, true)); else if (type.k === "u4") o.small(v.getUint32(0, true)); else if (type.k === "string") { const s = utf8.encode(new TextDecoder("utf-16le").decode(blob)); o.smallSigned(s.length); o.add(s); } else o.add(blob); }
        if (parent >>> 24 === 4) defaults.push([p.fields[row].i, typeRow(isNull ? world.simple("object") : type).i, isNull ? -1 : at]); else if (parent >>> 24 === 8 && paramAt.has(row)) paramDefaults.push([paramAt.get(row), typeRow(isNull ? world.simple("object") : type).i, isNull ? -1 : at]);
      }
      const [from, count] = attributes(p), fileName = str(p.name + ".dll"), a = dll.t("Assembly");
      extra.images.i32(fileName, section.assemblies.rows + pn, firstType, p.defs.length, -1, 0, -1, 1, from, count);
      extra.assemblies.i32(imageRow, 0x20000001, 0, 0, str(p.name), str(a.rows ? a.culture(1) : ""), str(""), 32772, 0, 0, a.rows ? a.major(1) : 0, a.rows ? a.minor(1) : 0, a.rows ? a.build(1) : 0, a.rows ? a.revision(1) : 0, 0, 0);
    });
    for (const r of defaults.sort((a, b) => a[0] - b[0])) extra.fieldDefaults.i32(...r);
    for (const r of paramDefaults.sort((a, b) => a[0] - b[0])) extra.paramDefaults.i32(...r);

    // --- where the code of every function is
    const invokerList = [], invokerRow = new Map(), invoker = (f) => { const g = compiler.invokerFor(f); if (!invokerRow.has(g)) { invokerRow.set(g, codeReg.invokerCount + invokerList.length); invokerList.push(compiler.tabled(g)); } return invokerRow.get(g); };
    for (const p of plugins) {
      const n = p.methods.length - 1 > 0 ? p.methods.length - 1 : 0, code = alloc(4 * n + 4), inv = alloc(4 * n + 4), thunks = [];
      for (let r = 1; r <= n; r++) {
        const m = p.methods[r]; let c = 0, i = -1;
        if (m && !m.abstract && !m.genericCount && !m.owner.genericCount && !m.owner.broken) { const f = compiler.functionFor(m, named(m.owner)); c = compiler.tabled(compiler.guarded(f)); i = invoker(f); if (m.virtual && m.owner.isStruct) thunks.push([m.token, compiler.tabled(compiler.unboxed(f))]); }
        put(code + (r - 1) * 4, c); put(inv + (r - 1) * 4, i);
      }
      const th = alloc(8 * thunks.length + 4); thunks.forEach(([t, c], k) => put(th + k * 8, t, c));
      modules.push(put(alloc(68), data(utf8.encode(p.name + ".dll\0")), n, code, thunks.length, th, inv, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0));
    }
    const genericRows = generic.map((f) => ({ spec: specRow(f.m, f.owner.args || [], f.margs), code: compiler.tabled(f), invoker: invoker(f), thunk: f.m.virtual && f.m.owner.isStruct ? compiler.tabled(compiler.unboxed(f)) : 0 }));

    // --- the longer lists in the game's memory
    const copyOf = (from, count, more) => { const at = alloc((count + more.length) * 4), b = machine.bytes(); b.copyWithin(at, from, from + count * 4); put(at + count * 4, ...more); return at; };
    const R = metaReg.at, K = codeReg.at, w32 = (at) => mem().getInt32(at, true);
    const longer = (countAt, more) => { const count = w32(countAt); if (!more.length) return; const at = copyOf(w32(countAt + 4), count, more); put(countAt, count + more.length, at); };
    const genericCount = w32(K + 8);
    { const at = copyOf(w32(K + 12), genericCount, genericRows.map((g) => g.code)), th = copyOf(w32(K + 16), genericCount, genericRows.map((g) => g.thunk)); put(K + 8, genericCount + genericRows.length, at, th); }
    longer(K + 20, invokerList);
    longer(K + 60, modules);
    longer(R, newClasses); longer(R + 8, newInsts);
    { const n = w32(R + 16), at = alloc((n + genericRows.length) * 16), b = machine.bytes(); b.copyWithin(at, w32(R + 20), w32(R + 20) + n * 16); genericRows.forEach((g, k) => put(at + (n + k) * 16, g.spec, genericCount + k, g.invoker, g.thunk ? genericCount + k : -1)); put(R + 16, n + genericRows.length, at); }
    longer(R + 24, newTypes);
    { const n = w32(R + 32), at = alloc((n + newSpecs.length) * 12), b = machine.bytes(); b.copyWithin(at, w32(R + 36), w32(R + 36) + n * 12); newSpecs.forEach((s, k) => put(at + (n + k) * 12, ...s)); put(R + 32, n + newSpecs.length, at); }
    longer(R + 40, fieldOffsets); longer(R + 48, sizes);

    // --- the name table with the new rows
    const order = Object.entries(SECTION).sort((a, b) => a[1] - b[1]).map(([n]) => n), old = world.metadata;
    let total = 256; for (const n of order) total += ((section[n].size + extra[n].length + 3) & ~3);
    const metadata = new Uint8Array(total), head = new DataView(metadata.buffer); metadata.set(old.subarray(0, 8)); let at = 256;
    order.forEach((n, k) => { const s = section[n], more = extra[n].bytes(); head.setInt32(8 + k * 8, at, true); head.setInt32(12 + k * 8, s.size + more.length, true); metadata.set(old.subarray(s.at, s.at + s.size), at); metadata.set(more, at + s.size); at += (s.size + more.length + 3) & ~3; });

    const wasm = compiler.build(machine.table, placed, options.names !== false);
    return { world, metadata, wasm, table: placed.length, classes, compiler, problems: classes.problems, notes: compiler.notes, slots: slotCount, slotNames, registered, added: Object.fromEntries(order.map((n) => [n, extra[n].length])) };
  }
