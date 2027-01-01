// Reads a .mu model: its objects, and which material and textures each of them wears.
const readModel = (bytes) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), decoder = new TextDecoder();
  let p = 0;
  const int = () => { p += 4; return view.getInt32(p - 4, true); }, float = () => { p += 4; return view.getFloat32(p - 4, true); }, skip = (n) => { p += n; };
  const string = () => { let n = 0, shift = 0, b; do { b = bytes[p++]; n |= (b & 127) << shift; shift += 7; } while (b & 128); p += n; return decoder.decode(bytes.subarray(p - n, p)); };
  const floats = (n) => Array.from({ length: n }, float);
  if (int() !== 76543) throw new Error("not a .mu model");
  const version = int(); string();
  const materials = [], textures = [];
  function mesh() {
    const m = { points: null, faces: [] };
    if (int() !== 13) throw new Error("bad mesh");
    const count = int(); skip(4);
    for (let type; (type = int()) !== 22;) {
      if (type === 14) { m.points = new Float32Array(count * 3); for (let i = 0; i < count * 3; i++) m.points[i] = float(); }
      else if (type === 15 || type === 16) { if (type === 15) m.uvAt = p; skip(count * 8); }
      else if (type === 17) skip(count * 12);
      else if (type === 18) skip(count * 16);
      else if (type === 19) { const n = int(), f = new Uint32Array(n); for (let i = 0; i < n; i++) f[i] = int(); m.faces.push(f); }
      else if (type === 20) skip(count * 32);
      else if (type === 21) skip(int() * 64);
      else if (type === 32) skip(count * 4);
      else throw new Error("unknown mesh part " + type);
    }
    return m;
  }
  const list = () => Array.from({ length: int() }, int);
  function material() {
    const m = { name: string(), textures: {} };
    const texture = (key) => { m.textures[key] = int(); skip(16); };
    if (version >= 4) {
      m.shaderAt = p; m.shader = string(); m.shaderEnd = p;
      for (let n = int(); n > 0; n--) { const key = string(), type = int(); if (type < 2) skip(16); else if (type < 4) skip(4); else texture(key); }
      return m;
    }
    const type = int(), T = "t", C = "c", F = "f";
    const has = { 1: [T], 2: [T, C, F], 3: [T, "b"], 4: [T, "b", C, F], 5: [T, "e", C], 6: [T, C, F, "e", C], 7: [T, "b", C, F, "e", C], 8: [T, F], 9: [T, "b", F], 10: [T], 11: [T, F, C, F], 12: [T, C], 13: [T, C], 14: [T, C, F], 15: [T, C, F] }[type];
    if (!has) throw new Error("unknown material " + type);
    for (const x of has) if (x === F) skip(4); else if (x === C) skip(16); else texture({ t: "_MainTex", b: "_BumpMap", e: "_Emissive" }[x]);
    return m;
  }
  function animation() {
    for (let clips = int(); clips > 0; clips--) {
      string(); skip(12 + 12 + 4);
      for (let curves = int(); curves > 0; curves--) { string(); string(); int(); skip(8); skip(int() * 20); }
    }
    string(); skip(1);
  }
  function object(parent) {
    const o = { name: string(), parent, position: floats(3), turn: floats(4), scale: floats(3), children: [], wears: [], mesh: null };
    if (version < 3 && view.getUint32(p, true) > 31) skip(4); // some old files have something here, others go on with the first piece
    while (p < bytes.length) {
      const type = int();
      if (type === 1) break;
      if (type === 0) o.children.push(object(o));
      else if (type === 2) animation();
      else if (type === 3) { skip(1); mesh(); }
      else if (type === 4) skip(16);
      else if (type === 5) skip(24);
      else if (type === 6) skip(24);
      else if (type === 7) o.mesh = mesh();
      else if (type === 8) { if (version >= 1) skip(2); o.wears = list(); }
      else if (type === 9) { o.wears = list(); skip(24 + 4 + 1); o.skinned = true; for (let n = int(); n > 0; n--) string(); o.mesh = mesh(); }
      else if (type === 10) for (let n = int(); n > 0; n--) materials.push(material());
      else if (type === 12) for (let n = int(); n > 0; n--) { textures.push(string()); skip(4); }
      else if (type === 23) { skip(32); if (version > 1) skip(4); }
      else if (type === 24) { o.tag = string(); o.layer = int(); }
      else if (type === 25) { skip(2); mesh(); }
      else if (type === 26) skip(17);
      else if (type === 27) skip(25);
      else if (type === 28) skip(25);
      else if (type === 29) skip(76);
      else if (type === 30) skip(41);
      else if (type === 31) { skip(286); o.wears = [int()]; }
      else throw new Error("unknown piece " + type + " in " + o.name);
    }
    return o;
  }
  const root = object(null);
  for (const m of materials) for (const k in m.textures) m.textures[k] = textures[m.textures[k]] || null;
  return { root, materials, textures };
};
