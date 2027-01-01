  // Shaders in asset bundles. A bundle holds each shader once per graphics system. Browsers need "OpenGL ES 3",
  // which mods don't ship, but the Linux and Mac versions hold OpenGL text that is almost the same. So this
  // rewrites that text and changes the label. Shaders that exist only for Windows (Direct3D) can't be done this way.
  const Shaders = (() => {
    const CORE = 15, ES3 = 9, SHADER = 48, ascii = new TextDecoder("latin1");

    // A small reader for Unity's files: where are the fields of an object? The file brings a list of its fields.
    function openFile(b) {
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength), version = view.getUint32(8), big = !!b[16]; let at = version >= 22 ? 48 : 20;
      const i32 = () => { at += 4; return view.getInt32(at - 4, !big); }, i16 = () => { at += 2; return view.getInt16(at - 2, !big); };
      const data = version >= 22 ? Number(view.getBigInt64(32)) : view.getUint32(12);
      if (version < 15 || big) return null;
      while (b[at]) at++; at++; i32(); if (!b[at++]) return null; // no list of fields
      const types = [];
      for (let n = i32(); n > 0; n--) {
        const type = { id: i32(), fields: [] }; if (version >= 16) at++; if (version >= 17) i16();
        if (version >= 16 ? type.id === 114 : type.id < 0) at += 16; at += 16;
        const count = i32(), textSize = i32(), size = version >= 19 ? 32 : 24, texts = at + count * size;
        if (type.id === SHADER) for (let k = 0; k < count; k++) {
          const f = at + k * size, name = view.getUint32(f + 8, true); let end = texts + name; const own = name < 0x80000000; if (own) while (b[end]) end++;
          type.fields.push({ depth: b[f + 2], list: !!(b[f + 3] & 1), name: own ? ascii.decode(b.subarray(texts + name, end)) : "", size: view.getInt32(f + 12, true), align: !!(view.getInt32(f + 20, true) & 0x4000), inside: [] });
        }
        at = texts + textSize; if (version >= 21) { const more = i32(); at += 4 * more; }
        const above = []; for (const f of type.fields) { if (f.depth) above[f.depth - 1].inside.push(f); above[f.depth] = f; }
        types.push(type);
      }
      const objects = [];
      for (let n = i32(); n > 0; n--) {
        at = (at + 3) & ~3; at += 8; const entry = at, wide = version >= 22; at += wide ? 12 : 8; const from = data + (wide ? Number(view.getBigInt64(entry, true)) : view.getUint32(entry, true)), size = view.getUint32(entry + (wide ? 8 : 4), true), type = i32();
        if (version < 16) at += 2; if (version < 17) at += 2; if (version === 15 || version === 16) at++;
        objects.push({ entry, wide, from, size, type: version >= 16 ? types[type] : types.find((t) => t.id === type) });
      }
      return { view, version, data, objects };
    }

    // Goes through one object and calls see(field, place, number of entries) for the fields in "names".
    function walk(view, start, top, names, see) {
      const plain = (f) => f.size > 0 && !f.inside.length, fixed = new Map(); let at = start;
      const go = (f) => {
        if (names.has(f.name)) see(f.name, at);
        if (f.list) {
          const n = view.getInt32(at, true), each = f.inside[1]; at += 4;
          if (plain(each) && !each.align) at += n * each.size; else for (let k = 0; k < n; k++) go(each);
        } else if (f.inside.length) for (const x of f.inside) go(x); else at += Math.max(0, f.size);
        if (f.align) at = start + ((at - start + 3) & ~3);
      };
      go(top); return at - start;
    }

    const EARLY = "precision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler3D;\nprecision highp samplerCube;\nprecision highp sampler2DShadow;\nprecision highp samplerCubeShadow;\nprecision highp sampler2DArray;\n#define fma(a, b, c) ((a) * (b) + (c))\n";
    // What the first part hands to the second has a number there, which browsers only allow at the very ends.
    const unnumber = (s) => s.split(/(?=#ifdef (?:VERTEX|FRAGMENT|GEOMETRY|HULL|DOMAIN)\n)/).map((part) => part.replace(part.startsWith("#ifdef VERTEX") ? /layout\s*\(\s*location\s*=\s*\d+\s*\)\s*((?:flat\s+|centroid\s+)?out\b)/g : /layout\s*\(\s*location\s*=\s*\d+\s*\)\s*((?:flat\s+|centroid\s+)?in\b)/g, "$1")).join("");
    const convertText = (s) => unnumber(s).replace(/#version[^\n]*\n/g, "#version 300 es\n/*start*/").replace(/#extension[^\n]*\n/g, "")
      .replace(/(#define UNITY_LOCATION\(\w+\))[^\n]*/g, "$1").replace(/(#define UNITY_BINDING\((\w+)\))[^\n]*/g, "$1 layout(std140)")
      .replace(/layout\s*\(\s*location\s*=\s*\d+\s*\)\s*uniform/g, "uniform").replace(/layout\s*\(\s*binding\s*=\s*\d+\s*\)\s*/g, "").replace(/binding\s*=\s*\d+\s*,\s*|,\s*binding\s*=\s*\d+/g, "")
      .replace(/\bnoperspective\s+/g, "").replace(/\/\*start\*\//g, EARLY);

    // One program: a version, its kind, 4 numbers, keywords, the text, and then how its values are called.
    function program(b) {
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength), version = view.getInt32(0, true), kind = view.getInt32(4, true); let at = version >= 201608170 ? 24 : 20;
      if (kind < 6 || kind > 8) return b;
      for (let lists = version >= 201806140 && version < 202012090 ? 2 : 1; lists > 0; lists--) for (let n = view.getInt32((at += 4) - 4, true); n > 0; n--) { const long = view.getInt32(at, true); at += 4 + ((long + 3) & ~3); }
      const long = view.getInt32(at, true), text = ascii.decode(b.subarray(at + 4, at + 4 + long)), rest = at + 4 + ((long + 3) & ~3), fresh = Uint8Array.from(convertText(text), (c) => c.charCodeAt(0));
      const out = new Uint8Array(at + 4 + ((fresh.length + 3) & ~3) + b.length - rest), v = new DataView(out.buffer);
      out.set(b.subarray(0, at)); v.setInt32(4, 4, true); v.setInt32(at, fresh.length, true); out.set(fresh, at + 4); out.set(b.subarray(rest), at + 4 + ((fresh.length + 3) & ~3));
      return out;
    }

    // All programs for one graphics system: a table, then the programs.
    function programs(b, parts) { // parts: does the table name a part too?
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength), n = view.getInt32(0, true), row = parts ? 12 : 8, made = [];
      for (let k = 0; k < n; k++) { const at = view.getInt32(4 + k * row, true); made.push(program(b.subarray(at, at + view.getInt32(8 + k * row, true)))); }
      const out = new Uint8Array(4 + n * row + made.reduce((s, m) => s + m.length, 0)), v = new DataView(out.buffer); v.setInt32(0, n, true); let at = 4 + n * row;
      made.forEach((m, k) => { v.setInt32(4 + k * row, at, true); v.setInt32(8 + k * row, m.length, true); if (parts) v.setInt32(12 + k * row, view.getInt32(12 + k * row, true), true); out.set(m, at); at += m.length; });
      return out;
    }

    const FIELDS = new Set(["platforms", "offsets", "compressedLengths", "decompressedLengths", "compressedBlob", "m_GpuProgramType"]);
    function shader(b) { // → the new object, true when it is fine as it is, false when a browser can't use it
      const view = new DataView(b.bytes.buffer, b.bytes.byteOffset, b.bytes.byteLength), found = {}, kinds = [];
      if (walk(view, 0, b.type.fields[0], FIELDS, (name, at) => { if (name === "m_GpuProgramType") kinds.push(at); else found[name] = at; }) > b.bytes.length) throw new Error("a shader of an unknown kind");
      if (found.compressedBlob === undefined || !found.platforms) return false;
      const u32 = (at) => view.getUint32(at, true), count = u32(found.platforms), systems = Array.from({ length: count }, (_, k) => u32(found.platforms + 4 + 4 * k)), which = systems.indexOf(CORE);
      if (systems.includes(ES3) || which < 0) return systems.includes(ES3);
      // offsets and sizes are one number per system, or since Unity 2019.3 a list of numbers
      const offsets = b.type.fields[0].inside.find((f) => f.name === "offsets"), lists = !!offsets.inside[0].inside[1].inside.length;
      const places = (at) => { if (!lists) return [at + 4 + 4 * which]; let p = at + 4; for (let k = 0; k < which; k++) p += 4 + 4 * u32(p); return Array.from({ length: u32(p) }, (_, k) => p + 4 + 4 * k); };
      const from = places(found.offsets), packed = places(found.compressedLengths), size = places(found.decompressedLengths), blob = found.compressedBlob + 4, blobSize = u32(found.compressedBlob), tail = blob + ((blobSize + 3) & ~3);
      const fresh = []; let end = blobSize; const head = b.bytes.slice(0, blob), hv = new DataView(head.buffer);
      from.forEach((at, k) => {
        const start = blob + u32(at), made = programs(Bundles.unLz4(b.bytes, start, start + u32(packed[k]), u32(size[k])), lists), small = Bundles.squeeze(made);
        hv.setUint32(at, end, true); hv.setUint32(packed[k], small.length, true); hv.setUint32(size[k], made.length, true); fresh.push([end, small]); end += small.length;
      });
      hv.setUint32(found.platforms + 4 + 4 * which, ES3, true); hv.setUint32(found.compressedBlob, end, true);
      const out = new Uint8Array(blob + ((end + 3) & ~3) + b.bytes.length - tail);
      out.set(head); out.set(b.bytes.subarray(blob, blob + blobSize), blob); for (const [at, small] of fresh) out.set(small, blob + at);
      const after = blob + ((end + 3) & ~3); out.set(b.bytes.subarray(tail), after);
      for (const at of kinds) { const p = at < blob ? at : at - tail + after; if (out[p] >= 6 && out[p] <= 8) out[p] = 4; }
      return out;
    }

    // → the file with its shaders made ready for the browser. New ones go to the end of the file.
    function convert(b) {
      const file = openFile(b); if (!file) return { bytes: b, ready: false };
      const made = []; let ready = true; for (const o of file.objects) if (o.type && o.type.id === SHADER) { const fresh = shader({ type: o.type, bytes: b.subarray(o.from, o.from + o.size) }); if (!fresh) ready = false; else if (fresh !== true) made.push([o, fresh]); }
      if (!made.length) return { bytes: b, ready };
      let end = (b.length + 15) & ~15; const places = made.map(([, fresh]) => { const at = end; end = (end + fresh.length + 15) & ~15; return at; });
      const out = new Uint8Array(end), v = new DataView(out.buffer); out.set(b);
      made.forEach(([o, fresh], k) => { out.set(fresh, places[k]); const at = places[k] - file.data; if (o.wide) v.setBigInt64(o.entry, BigInt(at), true); else v.setUint32(o.entry, at, true); v.setUint32(o.entry + (o.wide ? 8 : 4), fresh.length, true); });
      if (file.version >= 22) v.setBigInt64(24, BigInt(end)); else v.setUint32(4, end);
      return { bytes: out, ready };
    }

    return { convert };
  })();
