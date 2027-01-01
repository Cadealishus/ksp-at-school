  // ---------------------------------------------------------------------------
  // Drag shapes for the parts of imported mods
  //
  // The game photographs every new part from 6 sides to learn how much air it
  // catches. In this port those pictures come out wrong (see fix 4), so this
  // measures the model instead and writes the result into the part's config.
  // ---------------------------------------------------------------------------
  const multiply = (a, b) => { // 3x4 matrices, row by row
    const m = new Float64Array(12);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) m[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
    return m;
  };
  const placed = ([x, y, z, w], [px, py, pz], [sx, sy, sz]) => new Float64Array([
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y - z * w) * sy, 2 * (x * z + y * w) * sz, px,
    2 * (x * y + z * w) * sx, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z - x * w) * sz, py,
    2 * (x * z - y * w) * sx, 2 * (y * z + x * w) * sy, (1 - 2 * (x * x + y * y)) * sz, pz]);
  function turnOf(degrees) { // the game turns around Z, then X, then Y
    const [a, b, c] = degrees.map((d) => d * Math.PI / 360), [sx, cx, sy, cy, sz, cz] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
    return [cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz, cy * cx * sz - sy * sx * cz, cy * cx * cz + sy * sx * sz];
  }
  // pieces: [{ model, place }], hidden: names of objects that don't show.
  function measureDrag(pieces, hidden, SIZE = 96) {
    const corners = [], low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    const walk = (o, above) => {
      if (hidden.has(o.name) || o.tag === "Icon_Only" || o.tag === "Drag_Hidden") return;
      const m = multiply(above, placed(o.turn, o.position, o.scale)), v = o.wears.length && o.mesh && o.mesh.points;
      if (v && !o.skinned) for (const face of o.mesh.faces) for (const i of face) {
        for (let r = 0; r < 3; r++) {
          const c = m[r * 4] * v[i * 3] + m[r * 4 + 1] * v[i * 3 + 1] + m[r * 4 + 2] * v[i * 3 + 2] + m[r * 4 + 3];
          corners.push(c); if (c < low[r]) low[r] = c; if (c > high[r]) high[r] = c;
        }
      }
      for (const c of o.children) walk(c, m);
    };
    for (const { model, place } of pieces) walk(model.root, place);
    if (!corners.length || corners.length > 4e6) return null;
    const size = low.map((l, i) => Math.max(1e-3, high[i] - l)), sides = [];
    for (const axis of [0, 1, 2]) {
      const a = (axis + 1) % 3, b = (axis + 2) % 3, scaleA = SIZE / size[a], scaleB = SIZE / size[b], pixel = size[a] * size[b] / (SIZE * SIZE);
      // Both directions at once: the nearest surface from the front and from the back.
      const front = new Float32Array(SIZE * SIZE).fill(-Infinity), back = new Float32Array(SIZE * SIZE).fill(Infinity), frontFace = new Float32Array(SIZE * SIZE), backFace = new Float32Array(SIZE * SIZE);
      for (let i = 0; i < corners.length; i += 9) {
        const x0 = (corners[i + a] - low[a]) * scaleA, y0 = (corners[i + b] - low[b]) * scaleB, x1 = (corners[i + 3 + a] - low[a]) * scaleA, y1 = (corners[i + 3 + b] - low[b]) * scaleB, x2 = (corners[i + 6 + a] - low[a]) * scaleA, y2 = (corners[i + 6 + b] - low[b]) * scaleB;
        const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
        if (Math.abs(area) < 1e-9) continue;
        const u = [0, 1, 2].map((k) => corners[i + 3 + k] - corners[i + k]), w = [0, 1, 2].map((k) => corners[i + 6 + k] - corners[i + k]);
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], facing = Math.abs(n[axis]) / Math.hypot(...n);
        const z0 = corners[i + axis], z1 = corners[i + 3 + axis], z2 = corners[i + 6 + axis];
        const fromX = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)), toX = Math.min(SIZE - 1, Math.floor(Math.max(x0, x1, x2) - 0.5)), fromY = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)), toY = Math.min(SIZE - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
        for (let y = fromY; y <= toY; y++) for (let x = fromX; x <= toX; x++) {
          const px = x + 0.5, py = y + 0.5, e1 = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / area, e2 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / area;
          if (e1 < 0 || e2 < 0 || e1 + e2 > 1) continue;
          const z = z0 + e1 * (z1 - z0) + e2 * (z2 - z0), at = y * SIZE + x;
          if (z > front[at]) { front[at] = z; frontFace[at] = facing; }
          if (z < back[at]) { back[at] = z; backFace[at] = facing; }
        }
      }
      let count = 0, blunt = 0, bluntBack = 0, deep = 0, deepBack = 0;
      for (let i = 0; i < front.length; i++) if (front[i] > -Infinity) { count++; blunt += frontFace[i]; bluntBack += backFace[i]; deep = Math.max(deep, high[axis] - front[i]); deepBack = Math.max(deepBack, back[i] - low[axis]); }
      const n = count || 1;
      sides.push({ area: count * pixel, blunt: blunt / n, deep: deep + 0.1 }, { area: count * pixel, blunt: bluntBack / n, deep: deepBack + 0.1 });
    }
    return { sides, middle: low.map((l, i) => (l + high[i]) / 2), size };
  }
