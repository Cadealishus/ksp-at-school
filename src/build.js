// Rebuilds KSP drag cubes by measuring each part's silhouette from 6 sides.
// usage: node build.js <dir with m.json + core.00x.pack> [out.json]
"use strict";
const fs = require("fs"), path = require("path"), parseMu = require("./mu.js");
const dir = process.argv[2], out = process.argv[3], RES = 256;
const man = JSON.parse(fs.readFileSync(path.join(dir, "m.json")));
const packs = [0, 1].map((i) => fs.readFileSync(path.join(dir, `core.00${i}.pack`)));
const files = new Map(man.entries.map((e) => [e.p.toLowerCase(), e]));
const read = (e) => packs[e.k].subarray(e.o, e.o + e.l);
const text = (e) => read(e).toString("utf8").replace(/^\uFEFF/, "");

// ---- config nodes ----
function cfg(t) {
  const root = { n: "", v: [], c: [] }, st = [root]; let prev = "";
  for (let l of t.replace(/\/\/.*/g, "").replace(/([{}])/g, "\n$1\n").split("\n")) {
    if (!(l = l.trim())) continue;
    const top = st[st.length - 1];
    if (l === "{") { const n = { n: prev, v: [], c: [] }; top.c.push(n); st.push(n); }
    else if (l === "}") { if (st.length > 1) st.pop(); }
    else if (l.includes("=")) { const i = l.indexOf("="); top.v.push([l.slice(0, i).trim(), l.slice(i + 1).trim()]); }
    prev = l;
  }
  return root;
}
const val = (n, k, d) => { const x = n.v.find((q) => q[0] === k); return x ? x[1] : d; };
const vals = (n, k) => n.v.filter((q) => q[0] === k).map((q) => q[1]);
const kids = (n, k) => n.c.filter((q) => q.n === k);
const vec = (s, d) => { if (s == null) return d; const a = s.split(/[ ,\t]+/).filter(Boolean).map(Number); return a.length === 1 ? [a[0], a[0], a[0]] : a; };

// ---- matrices (row major 3x4) ----
function trs(p, q, s) {
  const [x, y, z, w] = q;
  return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y - z * w) * s[1], 2 * (x * z + y * w) * s[2], p[0],
    2 * (x * y + z * w) * s[0], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z - x * w) * s[2], p[1],
    2 * (x * z - y * w) * s[0], 2 * (y * z + x * w) * s[1], (1 - 2 * (x * x + y * y)) * s[2], p[2]];
}
function mul(a, b) {
  const r = new Array(12);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++)
    r[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0);
  return r;
}
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const axis = (i, deg) => { const q = [0, 0, 0, Math.cos(deg * Math.PI / 360)]; q[i] = Math.sin(deg * Math.PI / 360); return q; };
const euler = (e) => qmul(qmul(axis(1, e[1]), axis(0, e[0])), axis(2, e[2])); // Unity order: z, x, y

// ---- gather triangles for one state ----
function pose(node, anims, p, base) {
  const o = { pos: node.pos.slice(), rot: node.rot.slice(), scl: node.scl.slice() };
  for (const a of anims) for (const c of a.clip.curves) {
    if ((a.root ? (a.root + (c.path ? "/" + c.path : "")) : c.path) !== p) continue;
    const m = /^m_Local(Position|Rotation|Scale)\.([xyzw])$/.exec(c.prop); if (!m || !c.keys.length) continue;
    const t = a.t * Math.max(...a.clip.curves.map((q) => q.keys.length ? q.keys[q.keys.length - 1][0] : 0));
    let v = c.keys[0][1];
    for (let i = 0; i < c.keys.length; i++) { const k = c.keys[i]; if (t >= k[0]) { v = k[1]; const n = c.keys[i + 1]; if (n && t < n[0]) { const u = (t - k[0]) / (n[0] - k[0]); v = k[1] + (n[1] - k[1]) * u; } } }
    o[{ Position: "pos", Rotation: "rot", Scale: "scl" }[m[1]]]["xyzw".indexOf(m[2])] = v;
  }
  const L = Math.hypot(...o.rot) || 1; o.rot = o.rot.map((x) => x / L);
  if (base.turn && base.turn.name === node.name) o.rot = qmul(o.rot, axis(0, base.turn.deg));
  return o;
}
const strip = (n) => n.replace(/\(Clone\)$/, "");
function gather(models, state) {
  const tris = [];
  for (const md of models) {
    const world = new Map(), skins = [];
    (function walk(node, m, p, hidden) {
      const isRoot = p === null;
      const q = pose(node, state.anims.filter((a) => a.model === md), isRoot ? "" : p, state);
      const w = isRoot ? mul(m, trs([0, 0, 0], q.rot, q.scl)) : mul(m, trs(q.pos, q.rot, q.scl));
      world.set(node.name, w);
      hidden = hidden || state.hide.has(strip(node.name)) || node.tag === "Icon_Hidden" || node.tag === "Drag_Hidden" || node.layer === 1;
      if (node.mesh && node.rend && !hidden) {
        if (node.bones) skins.push([node, w]);
        else push(tris, node.mesh, (i) => { const v = node.mesh.verts; return xf(w, v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); });
      }
      for (const k of node.kids) walk(k, w, isRoot ? k.name : p + "/" + k.name, hidden);
    })(md.mu, md.m, null, false);
    for (const [node, w] of skins) {
      const me = node.mesh, ms = node.bones.map((b, i) => world.has(b) && me.bind && me.bind[i] ? mul(world.get(b), me.bind[i].slice(0, 12)) : w);
      push(tris, me, (i) => { const r = [0, 0, 0], x = me.verts[i * 3], y = me.verts[i * 3 + 1], z = me.verts[i * 3 + 2]; if (!me.weights) return xf(w, x, y, z); for (const [b, k] of me.weights[i]) if (k > 0 && ms[b]) { const q = xf(ms[b], x, y, z); r[0] += q[0] * k; r[1] += q[1] * k; r[2] += q[2] * k; } return r; });
    }
  }
  return tris;
}
const xf = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
function push(tris, me, f) { const n = me.verts.length / 3, c = new Array(n); for (let i = 0; i < n; i++) c[i] = f(i); for (let i = 0; i + 2 < me.tris.length; i += 3) tris.push([c[me.tris[i]], c[me.tris[i + 1]], c[me.tris[i + 2]]]); }
function bounds(tris) { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of tris) for (const p of t) for (let i = 0; i < 3; i++) { if (p[i] < lo[i]) lo[i] = p[i]; if (p[i] > hi[i]) hi[i] = p[i]; } return { lo, hi, size: hi.map((h, i) => h - lo[i]), center: hi.map((h, i) => (h + lo[i]) / 2) }; }

// ---- the photographer: silhouette area and mean facing (dot of normal and view) ----
function shoot(tris, b) {
  const faces = [];
  for (const [ax, sg] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, ext = Math.max(b.size[u], b.size[v], 1e-6) * 1.02, px = ext / RES;
    const u0 = b.center[u] - ext / 2, v0 = b.center[v] - ext / 2, zb = new Float32Array(RES * RES).fill(-1e9), nb = new Float32Array(RES * RES);
    for (const [p, q, r] of tris) {
      const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], L = Math.hypot(...n); if (L < 1e-14) continue;
      const face = n[ax] * sg / L; if (face <= 1e-4) continue; // back faces are culled
      const X = [p, q, r].map((k) => (k[u] - u0) / px - 0.5), Y = [p, q, r].map((k) => (k[v] - v0) / px - 0.5), Z = [p, q, r].map((k) => k[ax] * sg);
      const den = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2]); if (Math.abs(den) < 1e-12) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(...X))), x1 = Math.min(RES - 1, Math.floor(Math.max(...X))), y0 = Math.max(0, Math.ceil(Math.min(...Y))), y1 = Math.min(RES - 1, Math.floor(Math.max(...Y)));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const a = ((Y[1] - Y[2]) * (x - X[2]) + (X[2] - X[1]) * (y - Y[2])) / den, c = ((Y[2] - Y[0]) * (x - X[2]) + (X[0] - X[2]) * (y - Y[2])) / den, d = 1 - a - c;
        if (a < -1e-6 || c < -1e-6 || d < -1e-6) continue;
        const z = a * Z[0] + c * Z[1] + d * Z[2], i = y * RES + x; if (z > zb[i]) { zb[i] = z; nb[i] = face; }
      }
    }
    let cnt = 0, sum = 0; for (let i = 0; i < nb.length; i++) if (nb[i] > 0) { cnt++; sum += nb[i]; }
    faces.push([cnt * px * px, cnt ? sum / cnt : 0]);
  }
  return faces;
}

// ---- parts ----
function loadPart(e) {
  const root = cfg(text(e)), part = kids(root, "PART")[0]; if (!part) return null;
  const name = val(part, "name"), folder = e.p.replace(/\/[^/]*$/, ""), rs = Number(val(part, "rescaleFactor", "1.25")), sc = vec(val(part, "scale"), [1, 1, 1]);
  const models = [], add = (ent, m) => { try { models.push({ mu: parseMu(read(ent)), m }); } catch (x) { models.bad = x.message; } };
  for (const md of kids(part, "MODEL")) {
    const ent = files.get(("gamedata/" + val(md, "model", "") + ".mu").toLowerCase()); if (!ent) { models.bad = "missing " + val(md, "model"); continue; }
    add(ent, mul(trs([0, 0, 0], [0, 0, 0, 1], [rs, rs, rs]), trs(vec(val(md, "position"), [0, 0, 0]), euler(vec(val(md, "rotation"), [0, 0, 0])), vec(val(md, "scale"), [1, 1, 1]))));
  }
  if (!models.length) { const ent = man.entries.find((q) => q.p.startsWith(folder + "/") && q.p.endsWith(".mu") && !q.p.slice(folder.length + 1).includes("/")); if (ent) add(ent, trs([0, 0, 0], [0, 0, 0, 1], sc.map((x) => x * rs))); }
  return { name, url: e.p.slice(9, -4) + "/" + name, part, models };
}
function states(p) {
  const mods = kids(p.part, "MODULE"), jet = new Set(), sets = [];
  for (const m of mods) if (val(m, "name") === "ModuleJettison") for (const j of (val(m, "jettisonName", "") || "").split(",")) jet.add(j.trim());
  for (const m of mods) if (val(m, "name") === "ModulePartVariants") for (const vr of kids(m, "VARIANT")) { const h = new Set(); for (const g of kids(vr, "GAMEOBJECTS")) for (const [k, x] of g.v) if (/false/i.test(x)) h.add(k); sets.push(h); }
  if (!sets.length) sets.push(new Set());
  const clips = []; for (const md of p.models) (function w(n, pth) { if (n.anim) for (const c of n.anim) clips.push({ model: md, clip: c, root: pth || "" }); for (const k of n.kids) w(k, pth === null ? k.name : pth + "/" + k.name); })(md.mu, null);
  const poses = [[]]; for (const c of clips) for (const t of [0, 1, 0.5]) poses.push([{ ...c, t }]);
  if (clips.length > 1) for (const t of [0, 1]) poses.push(clips.map((c) => ({ ...c, t })));
  const turns = [null]; for (const m of mods) if (/ControlSurface|AeroSurface/.test(val(m, "name", ""))) { const r = Number(val(m, "ctrlSurfaceRange", "0")), n = val(m, "transformName", "obj_ctrlSrf"); if (r) turns.push({ name: n, deg: r }, { name: n, deg: -r }); }
  const all = [], names = [...jet].filter(Boolean);
  for (const s of sets) for (const j of names.length ? [false, true] : [false]) for (const a of poses) for (const turn of turns) all.push({ hide: new Set([...s, ...(j ? names : [])]), anims: a, turn });
  return all.slice(0, 160);
}
module.exports = { man, files, read, text, cfg, val, vals, kids, loadPart, states, gather, bounds, shoot };

if (require.main === module) {
  const db = new Map();
  for (const b of text(files.get("gamedata/x") || files.get("userdata/partdatabase.cfg")).split(/^PART\s*$/m).slice(1)) db.set(/url\s*=\s*(\S.*)/.exec(b)[1].trim(), [...b.matchAll(/cube\s*=\s*(.+)/g)].map((q) => { const a = q[1].split(",").map((s) => s.trim()); if (a.length === 24) a.unshift(""); const n = a.slice(1).map(Number); return { name: a[0], v: n.slice(0, 18), c: n.slice(18, 21), s: n.slice(21, 24) }; }));
  const res = {}, stat = { truth: [], matched: 0, loose: 0, miss: [], bad: [] };
  for (const e of man.entries) {
    if (!/^GameData\/Squad\/Parts\/.*\.cfg$/.test(e.p)) continue;
    const p = loadPart(e); if (!p || !db.has(p.url)) continue;
    const cubes = db.get(p.url), good = (c) => c.v.filter((_, i) => i % 3 === 1).some((x) => Math.abs(x - 0.498) > 0.002 && x > 0.3); if (!cubes.length) continue;
    if (!p.models.length || p.models.bad) { stat.bad.push(p.name + ": " + (p.models.bad || "no model")); continue; }
    const st = states(p).map((s) => { const t = gather(p.models, s); return { t, b: t.length ? bounds(t) : null }; }).filter((s) => s.b);
    res[p.url] = cubes.map((c) => {
      let best = null, be = 1e9; const scale = Math.max(...c.s, 0.01);
      for (const s of st) { const er = Math.max(...s.b.size.map((x, i) => Math.abs(x - c.s[i]))) / scale + 0.5 * Math.max(...s.b.center.map((x, i) => Math.abs(x - c.c[i]))) / scale; if (er < be - 1e-6) { be = er; best = s; } }
      if (!best) return { name: c.name, err: 9 };
      const f = best.shots || (best.shots = shoot(best.t, best.b));
      if (good(c)) stat.truth.push({ part: p.name, cube: c.name, err: +be.toFixed(3), area: [0, 2, 4].map((i) => [c.v[i * 3], +f[i][0].toFixed(3)]), cd: [0, 2, 3, 4].map((i) => [c.v[i * 3 + 1], +f[i][1].toFixed(3)]) });
      if (be < 0.03) stat.matched++; else if (be < 0.12) stat.loose++; else stat.miss.push(p.name + "/" + c.name + " " + be.toFixed(2));
      // If no pose matches exactly, stretch the nearest one to the recorded size.
      const fit = f.map(([area, cd], i) => { const ax = i >> 1, u = (ax + 1) % 3, v = (ax + 2) % 3, box = (q) => Math.max(q[u] * q[v], 1e-9); return [be < 0.03 ? area : Math.min(area / box(best.b.size), 1) * box(c.s), cd]; });
      return { name: c.name, err: be, f: fit, keep: good(c) };
    });
  }
  console.log("matched", stat.matched, "loose", stat.loose, "missed", stat.miss.length, "bad", stat.bad); console.log(stat.miss.slice(0, 60).join(" | "));
  for (const t of stat.truth.slice(8, 0)) console.log(t.part, t.cube, "err", t.err, "area[known,mine]", JSON.stringify(t.area), "blunt[known,mine]", JSON.stringify(t.cd));
  const ok = stat.truth.filter((t) => t.err < 0.03), md = (a) => a.sort((x, y) => x - y)[a.length >> 1]; console.log("checked against", ok.length, "known shapes: median area error", (100 * md(ok.flatMap((t) => t.area.map(([k, m]) => Math.abs(m - k) / k)))).toFixed(1) + "%, median bluntness error", (100 * md(ok.flatMap((t) => t.cd.map(([k, m]) => Math.abs(m - k) / k)))).toFixed(1) + "%");
  if (out) fs.writeFileSync(out, JSON.stringify(res));
}
