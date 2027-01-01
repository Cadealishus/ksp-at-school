  // ---------------------------------------------------------------------------
  // Reading a plugin (.dll)
  //
  // A plugin is C# that was compiled for an imaginary computer. The file holds
  // tables with every class, field and function in it, and the instructions of
  // each function. The layout is in the ECMA-335 standard, part II.
  // ---------------------------------------------------------------------------
  const Dll = (() => {
    const utf8 = new TextDecoder(), utf16 = new TextDecoder("utf-16le");
    const TABLE = { Module: 0, TypeRef: 1, TypeDef: 2, Field: 4, MethodDef: 6, Param: 8, InterfaceImpl: 9, MemberRef: 10, Constant: 11, CustomAttribute: 12, FieldMarshal: 13, DeclSecurity: 14, ClassLayout: 15, FieldLayout: 16, StandAloneSig: 17, EventMap: 18, Event: 20, PropertyMap: 21, Property: 23, MethodSemantics: 24, MethodImpl: 25, ModuleRef: 26, TypeSpec: 27, ImplMap: 28, FieldRVA: 29, Assembly: 32, AssemblyRef: 35, File: 38, ExportedType: 39, ManifestResource: 40, NestedClass: 41, GenericParam: 42, MethodSpec: 43, GenericParamConstraint: 44 };
    // What each column of a table is: 2 or 4 bytes, s(tring) g(uid) b(lob), the
    // number of a row in one table, or a mix of tables that shares its low bits.
    const MIX = {
      TypeDefOrRef: [2, 1, 27], HasConstant: [4, 8, 23], HasCustomAttribute: [6, 4, 1, 2, 8, 9, 10, 0, 14, 23, 20, 17, 26, 27, 32, 35, 38, 39, 40, 42, 44, 43], HasFieldMarshal: [4, 8], HasDeclSecurity: [2, 6, 32],
      MemberRefParent: [2, 1, 26, 6, 27], HasSemantics: [20, 23], MethodDefOrRef: [6, 10], MemberForwarded: [4, 6], Implementation: [38, 35, 39], CustomAttributeType: [-1, -1, 6, 10, -1], ResolutionScope: [0, 26, 35, 1], TypeOrMethodDef: [2, 6],
    };
    const MIX_BITS = { TypeDefOrRef: 2, HasConstant: 2, HasCustomAttribute: 5, HasFieldMarshal: 1, HasDeclSecurity: 2, MemberRefParent: 3, HasSemantics: 1, MethodDefOrRef: 1, MemberForwarded: 1, Implementation: 2, CustomAttributeType: 3, ResolutionScope: 2, TypeOrMethodDef: 1 };
    const COLUMNS = {
      0: "gen:2 name:s mvid:g encId:g encBase:g", 1: "scope:ResolutionScope name:s space:s", 2: "flags:4 name:s space:s base:TypeDefOrRef fields:#4 methods:#6", 3: "field:#4", 4: "flags:2 name:s sig:b", 5: "method:#6",
      6: "rva:4 impl:2 flags:2 name:s sig:b params:#8", 7: "param:#8", 8: "flags:2 order:2 name:s", 9: "type:#2 face:TypeDefOrRef", 10: "parent:MemberRefParent name:s sig:b", 11: "type:2 parent:HasConstant value:b", 12: "parent:HasCustomAttribute type:CustomAttributeType value:b",
      13: "parent:HasFieldMarshal type:b", 14: "action:2 parent:HasDeclSecurity set:b", 15: "pack:2 size:4 type:#2", 16: "offset:4 field:#4", 17: "sig:b", 18: "type:#2 events:#20", 19: "event:#20", 20: "flags:2 name:s type:TypeDefOrRef", 21: "type:#2 properties:#23", 22: "property:#23",
      23: "flags:2 name:s sig:b", 24: "what:2 method:#6 owner:HasSemantics", 25: "type:#2 body:MethodDefOrRef declaration:MethodDefOrRef", 26: "name:s", 27: "sig:b", 28: "flags:2 member:MemberForwarded name:s scope:#26", 29: "rva:4 field:#4", 30: "token:4 func:4", 31: "token:4",
      32: "hash:4 major:2 minor:2 build:2 revision:2 flags:4 key:b name:s culture:s", 33: "cpu:4", 34: "platform:4 major:4 minor:4", 35: "major:2 minor:2 build:2 revision:2 flags:4 key:b name:s culture:s hash:b", 36: "cpu:4 ref:#35", 37: "platform:4 major:4 minor:4 ref:#35", 38: "flags:4 name:s hash:b",
      39: "flags:4 id:4 name:s space:s where:Implementation", 40: "offset:4 flags:4 name:s where:Implementation", 41: "inner:#2 outer:#2", 42: "order:2 flags:2 owner:TypeOrMethodDef name:s", 43: "method:MethodDefOrRef sig:b", 44: "owner:#42 type:TypeDefOrRef",
    };

    function read(bytes) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), u16 = (p) => view.getUint16(p, true), u32 = (p) => view.getUint32(p, true);
      if (u16(0) !== 0x5a4d) throw new Error("not a plugin file");
      const pe = u32(0x3c), optional = pe + 24, sections = Array.from({ length: u16(pe + 6) }, (_, i) => { const s = optional + u16(pe + 20) + i * 40; return { at: u32(s + 12), size: Math.max(u32(s + 8), u32(s + 16)), file: u32(s + 20) }; });
      const place = (rva) => { const s = sections.find((x) => rva >= x.at && rva < x.at + x.size); if (!s) throw new Error("bad address in the plugin file"); return rva - s.at + s.file; };
      const directory = u32(optional + (u16(optional) === 0x20b ? 112 : 96) + 14 * 8);
      if (!directory) throw new Error("this .dll holds no C# code");
      const cli = place(directory), root = place(u32(cli + 8)), resources = u32(cli + 24) ? place(u32(cli + 24)) : 0;
      const streams = {};
      let p = root + 16 + u32(root + 12);
      const count = u16(p + 2);
      p += 4;
      for (let i = 0; i < count; i++) {
        const from = root + u32(p), size = u32(p + 4);
        let end = p + 8; while (bytes[end]) end++;
        streams[utf8.decode(bytes.subarray(p + 8, end))] = { from, size };
        p = (end + 4) & ~3; if ((p - root) % 4) p += 4 - (p - root) % 4;
      }
      const S = streams["#Strings"].from, B = (streams["#Blob"] || { from: 0 }).from, US = (streams["#US"] || { from: 0 }).from;
      const strings = new Map();
      const string = (i) => { if (!strings.has(i)) { let e = S + i; while (bytes[e]) e++; strings.set(i, utf8.decode(bytes.subarray(S + i, e))); } return strings.get(i); };
      const sized = (at) => { const b = bytes[at]; return b < 128 ? [at + 1, b] : b < 192 ? [at + 2, ((b & 63) << 8) | bytes[at + 1]] : [at + 4, ((b & 31) << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]]; };
      const blob = (i) => { const [from, size] = sized(B + i); return bytes.subarray(from, from + size); };
      const userString = (i) => { const [from, size] = sized(US + i); return utf16.decode(bytes.subarray(from, from + Math.max(0, size - 1))); };

      // The tables. Columns are 2 or 4 bytes wide, depending on how much they have to reach.
      const T = (streams["#~"] || streams["#-"]).from, wide = bytes[T + 6], rows = new Array(64).fill(0);
      const valid = [u32(T + 8), u32(T + 12)];
      let at = T + 24;
      for (let t = 0; t < 64; t++) if ((valid[t >> 5] >>> (t & 31)) & 1) { rows[t] = u32(at); at += 4; }
      const tables = {};
      for (let t = 0; t < 45; t++) if (COLUMNS[t]) {
        let offset = 0;
        const columns = COLUMNS[t].split(" ").map((c) => {
          const [name, kind] = c.split(":");
          const size = kind === "2" ? 2 : kind === "4" ? 4 : kind === "s" ? (wide & 1 ? 4 : 2) : kind === "g" ? (wide & 2 ? 4 : 2) : kind === "b" ? (wide & 4 ? 4 : 2)
            : kind[0] === "#" ? (rows[+kind.slice(1)] > 0xffff ? 4 : 2) : (Math.max(...MIX[kind].map((x) => (x < 0 ? 0 : rows[x]))) >= 2 ** (16 - MIX_BITS[kind]) ? 4 : 2);
          const column = { name, kind, size, offset };
          offset += size;
          return column;
        });
        const from = at, width = offset, get = {};
        for (const c of columns) {
          const raw = c.size === 2 ? (row) => u16(from + (row - 1) * width + c.offset) : (row) => u32(from + (row - 1) * width + c.offset);
          const bits = MIX_BITS[c.kind];
          // A mixed number becomes a token: the table in the top byte, the row below.
          get[c.name] = c.kind === "s" ? (row) => string(raw(row)) : bits ? (row) => { const v = raw(row), to = MIX[c.kind][v & ((1 << bits) - 1)]; return v >>> bits ? ((to << 24) | (v >>> bits)) >>> 0 : 0; } : raw;
        }
        tables[t] = { rows: rows[t], ...get };
        at += width * rows[t];
      }
      const t = (name) => tables[TABLE[name]];
      // The rows of another table that belong to this row, like the fields of a class.
      const range = (table, column, row, other) => { const from = tables[table][column](row), to = row < tables[table].rows ? tables[table][column](row + 1) : tables[other].rows + 1; return [from, to]; };
      return { bytes, view, tables, t, blob, string, userString, place, range, resources, sized, name: t("Assembly").rows ? t("Assembly").name(1) : "" };
    }

    // --- what a signature says: the types of a field, a function or its variables
    const BASIC = { 1: "void", 2: "bool", 3: "char", 4: "i1", 5: "u1", 6: "i2", 7: "u2", 8: "i4", 9: "u4", 10: "i8", 11: "u8", 12: "r4", 13: "r8", 14: "string", 22: "typedref", 24: "i", 25: "u", 28: "object" };
    function reader(blob) {
      let p = 0;
      const number = () => { const b = blob[p]; if (b < 128) { p++; return b; } if (b < 192) { p += 2; return ((b & 63) << 8) | blob[p - 1]; } p += 4; return ((b & 31) << 24) | (blob[p - 3] << 16) | (blob[p - 2] << 8) | blob[p - 1]; };
      const token = () => { const v = number(); return ([2, 1, 27][v & 3] << 24) | (v >>> 2); };
      function type() {
        const e = number();
        if (BASIC[e]) return { kind: BASIC[e] };
        switch (e) {
          case 0x0f: return { kind: "ptr", of: type() };
          case 0x10: return { kind: "ref", of: type() };
          case 0x11: return { kind: "struct", token: token() };
          case 0x12: return { kind: "class", token: token() };
          case 0x13: return { kind: "var", n: number() };
          case 0x1e: return { kind: "mvar", n: number() };
          case 0x14: { const of = type(), rank = number(), sizes = Array.from({ length: number() }, number), lows = Array.from({ length: number() }, number); return { kind: "array", of, rank, sizes, lows }; }
          case 0x15: { const value = number() === 0x11, t = token(), args = Array.from({ length: number() }, type); return { kind: "generic", value, token: t, args }; }
          case 0x1b: return { kind: "fn", sig: method() };
          case 0x1d: return { kind: "list", of: type() };
          case 0x1f: case 0x20: token(); return type(); // notes for the compiler
          case 0x41: return type(); // the end of the fixed values
          case 0x45: return { ...type(), pinned: true };
          default: throw new Error("unknown type code " + e);
        }
      }
      function method() {
        const how = number(), generic = how & 16 ? number() : 0, count = number();
        return { self: !!(how & 32), how, generic, returns: type(), params: Array.from({ length: count }, type) };
      }
      return {
        type, method, number,
        field: () => { number(); return type(); },
        locals: () => { number(); return Array.from({ length: number() }, type); },
        args: () => { number(); return Array.from({ length: number() }, type); },
      };
    }
    return { read, reader, TABLE };
  })();
