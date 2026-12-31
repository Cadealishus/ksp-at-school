// Minimal reader for KSP .mu models: transforms, meshes, tags and animations.
"use strict";
class Reader {
  constructor(buf) { this.b = buf; this.o = 0; }
  u8() { return this.b.readUInt8(this.o++); }
  i32() { const v = this.b.readInt32LE(this.o); this.o += 4; return v; }
  f32() { const v = this.b.readFloatLE(this.o); this.o += 4; return v; }
  floats(n) { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = this.f32(); return a; }
  skip(n) { this.o += n; }
  str() { let n = 0, s = 0, c; do { c = this.u8(); n |= (c & 127) << s; s += 7; } while (c & 128); const t = this.b.toString("utf8", this.o, this.o + n); this.o += n; return t; }
}
function mesh(r) {
  if (r.i32() !== 13) throw new Error("mesh start expected at " + r.o);
  const nv = r.i32(); r.i32();
  const m = { verts: new Float32Array(0), tris: [], weights: null, bind: null };
  for (;;) {
    const t = r.i32();
    if (t === 22) return m;
    if (t === 14) { m.verts = new Float32Array(nv * 3); for (let i = 0; i < nv * 3; i++) m.verts[i] = r.f32(); }
    else if (t === 15 || t === 16) r.skip(nv * 8);
    else if (t === 17) r.skip(nv * 12);
    else if (t === 18) r.skip(nv * 16);
    else if (t === 19) { const n = r.i32(); for (let i = 0; i < n; i++) m.tris.push(r.i32()); }
    else if (t === 20) { m.weights = []; for (let i = 0; i < nv; i++) { const w = []; for (let k = 0; k < 4; k++) w.push([r.i32(), r.f32()]); m.weights.push(w); } }
    else if (t === 21) { const n = r.i32(); m.bind = []; for (let i = 0; i < n; i++) m.bind.push(r.floats(16)); }
    else if (t === 32) r.skip(nv * 4);
    else throw new Error("mesh entry " + t);
  }
}
function animation(r) {
  const clips = [], n = r.i32();
  for (let i = 0; i < n; i++) {
    const c = { name: r.str(), curves: [] }; r.skip(24); r.i32();
    const k = r.i32();
    for (let j = 0; j < k; j++) {
      const cv = { path: r.str(), prop: r.str(), keys: [] }; r.skip(12);
      const q = r.i32(); for (let z = 0; z < q; z++) { cv.keys.push(r.floats(4)); r.i32(); }
      c.curves.push(cv);
    }
    clips.push(c);
  }
  r.str(); r.u8(); return clips;
}
function object(r, ver) {
  const o = { name: r.str(), pos: r.floats(3), rot: r.floats(4), scl: r.floats(3), kids: [], tag: "", layer: 0 };
  if (r.wide) r.skip(4); // some older files store a 4th scale value
  while (r.o + 4 <= r.b.length) {
    const t = r.i32();
    if (t === 0) o.kids.push(object(r, ver));
    else if (t === 1) return o;
    else if (t === 2) o.anim = animation(r);
    else if (t === 3) { r.u8(); mesh(r); }
    else if (t === 25) { r.skip(2); mesh(r); }
    else if (t === 4) r.skip(16); else if (t === 26) r.skip(17);
    else if (t === 5) r.skip(24); else if (t === 27) r.skip(25);
    else if (t === 6) r.skip(24); else if (t === 28) r.skip(25);
    else if (t === 29) r.skip(76);
    else if (t === 7) o.mesh = mesh(r);
    else if (t === 8) { o.rend = true; if (ver > 0) r.skip(2); r.skip(4 * r.i32()); }
    else if (t === 9) { o.rend = true; r.skip(4 * r.i32()); r.skip(29); const n = r.i32(); o.bones = []; for (let i = 0; i < n; i++) o.bones.push(r.str()); o.mesh = mesh(r); }
    else if (t === 24) { o.tag = r.str(); o.layer = r.i32(); }
    else if (t === 23) r.skip(ver > 1 ? 36 : 32);
    else if (t === 30) r.skip(41);
    else if (t === 31) r.skip(1 + 4 + 12 + 8 + 16 + 1 + 8 + 8 + 8 + 36 + 12 + 2 + 80 + 24 + 4 + 24 + 4 + 2 + 12 + 4 + 12);
    else if (t === 10 || t === 12) { r.o = r.b.length; return o; } // materials come last
    else throw new Error("object entry " + t + " at " + r.o);
  }
  return o;
}
module.exports = function parse(buf) {
  const go = (wide) => {
    const r = new Reader(buf); r.wide = wide;
    if (r.i32() !== 76543) throw new Error("not a .mu file");
    const ver = r.i32(); r.str(); return object(r, ver);
  };
  try { return go(false); } catch (e) { try { return go(true); } catch (_) { throw e; } }
};
