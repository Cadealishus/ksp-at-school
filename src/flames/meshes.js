  // ---------------------------------------------------------------------------
  // Reading the game's meshes
  //
  // Firefly grows its flames out of every triangle of the ship with geometry shaders.
  // Browsers don't have those. So every mesh is read back from the graphics card once and
  // written out again with all three corners of a triangle together: then one triangle can be
  // one "instance", and every point of its flames knows the whole triangle.
  // ---------------------------------------------------------------------------
  function meshReader(gl, bindBuffer) {
    const CORNER = 24, PLACES = { pos0: 0, normal0: 1, pos1: 2, normal1: 3, pos2: 4, normal2: 5, uv0: 6, uv1: 7, uv2: 8 };
    const KINDS = { [gl.FLOAT]: [Float32Array, 1], [gl.BYTE]: [Int8Array, 127], [gl.UNSIGNED_BYTE]: [Uint8Array, 255], [gl.SHORT]: [Int16Array, 32767], [gl.UNSIGNED_SHORT]: [Uint16Array, 65535], [gl.HALF_FLOAT]: [Uint16Array, 0] };
    const known = new WeakMap(), numbers = new WeakMap();
    let next = 1;
    const numberOf = (buffer) => { if (!numbers.has(buffer)) numbers.set(buffer, next++); return numbers.get(buffer); };
    const half = (h) => { const e = (h >> 10) & 31, f = h & 1023, s = h & 32768 ? -1 : 1; return e === 0 ? s * f * 2 ** -24 : e === 31 ? 0 : s * (1 + f / 1024) * 2 ** (e - 15); };

    function bytes(buffer, from, length) {
      const out = new Uint8Array(length), before = gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
      bindBuffer(gl.COPY_READ_BUFFER, buffer);
      const room = gl.getBufferParameter(gl.COPY_READ_BUFFER, gl.BUFFER_SIZE), fits = from + length <= room;
      if (fits) gl.getBufferSubData(gl.COPY_READ_BUFFER, from, out);
      bindBuffer(gl.COPY_READ_BUFFER, before);
      return fits ? out : null;
    }
    // One value per corner, as plain numbers: count corners from the first one on.
    function values(plug, width, first, count) {
      const out = new Float32Array(width * count);
      if (!plug || !plug[0]) return out;
      const [buffer, [size, type, normalized, stride, offset]] = plug, [Kind, most] = KINDS[type] || [];
      if (!Kind) return out;
      const each = Kind.BYTES_PER_ELEMENT, step = stride || size * each, raw = bytes(buffer, offset + first * step, (count - 1) * step + size * each);
      if (!raw) return null;
      const look = new DataView(raw.buffer), ask = { Float32Array: "getFloat32", Int8Array: "getInt8", Uint8Array: "getUint8", Int16Array: "getInt16", Uint16Array: "getUint16" }[Kind.name];
      for (let i = 0; i < count; i++) for (let k = 0; k < Math.min(width, size); k++) {
        const v = look[ask](i * step + k * each, true);
        out[i * width + k] = most === 0 ? half(v) : normalized ? Math.max(-1, v / most) : v;
      }
      return out;
    }
    function unfold(indices, count, type, from, corner, normal, uv) {
      const wide = type === gl.UNSIGNED_INT ? 4 : 2, raw = bytes(indices, from, count * wide);
      if (!raw) return null;
      const order = wide === 4 ? new Uint32Array(raw.buffer) : new Uint16Array(raw.buffer);
      let first = Infinity, last = 0;
      for (const v of order) { if (v < first) first = v; if (v > last) last = v; }
      if (last - first > 400000) return null;
      const [P, N, T] = [[corner, 3], [normal, 3], [uv, 2]].map(([plug, width]) => values(plug, width, first, last - first + 1));
      if (!P || !N || !T) return null;
      const faces = count / 3 | 0, out = new ArrayBuffer(faces * 3 * CORNER), f = new Float32Array(out), s = new Int16Array(out), u = new Uint16Array(out);
      const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      for (let i = 0, at = 0; i < faces * 3; i++, at += CORNER) {
        const v = order[i] - first;
        for (let a = 0; a < 3; a++) {
          const p = P[v * 3 + a];
          f[at / 4 + a] = p;
          if (p < low[a]) low[a] = p;
          if (p > high[a]) high[a] = p;
          s[at / 2 + 6 + a] = Math.max(-1, Math.min(1, N[v * 3 + a])) * 32767;
        }
        // Only used to look things up in a picture that repeats, so whole steps don't matter.
        u[at / 2 + 10] = (T[v * 2] - Math.floor(T[v * 2])) * 65535;
        u[at / 2 + 11] = (T[v * 2 + 1] - Math.floor(T[v * 2 + 1])) * 65535;
      }
      return faces && low.every(Number.isFinite) ? { out, faces, low, high } : null;
    }
    function layout(buffer, stride, each, names) {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (const name of names) {
        const place = PLACES[name], from = CORNER * name.slice(-1);
        gl.enableVertexAttribArray(place);
        if (name.startsWith("pos")) gl.vertexAttribPointer(place, 3, gl.FLOAT, false, stride, from);
        else if (name.startsWith("normal")) gl.vertexAttribPointer(place, 3, gl.SHORT, true, stride, from + 12);
        else gl.vertexAttribPointer(place, 2, gl.UNSIGNED_SHORT, true, stride, from + 20);
        gl.vertexAttribDivisor(place, each);
      }
      return array;
    }
    // Call this inside leaveNoTrace.
    function build(wish) {
      const list = known.get(wish.indices);
      if (list.has(wish.key)) return list.get(wish.key).bad ? null : list.get(wish.key);
      const got = unfold(wish.indices, wish.count, wish.type, wish.from, wish.corner, wish.normal, wish.uv);
      if (!got) { list.set(wish.key, { bad: true, key: wish.key }); return null; }
      const before = gl.getParameter(gl.ARRAY_BUFFER_BINDING), buffer = gl.createBuffer();
      bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, got.out, gl.STATIC_DRAW);
      const mesh = { key: wish.key, faces: got.faces, low: got.low, high: got.high, born: performance.now(), solid: layout(buffer, CORNER, 0, ["pos0", "normal0"]), triangles: layout(buffer, CORNER * 3, 1, Object.keys(PLACES)) };
      bindBuffer(gl.ARRAY_BUFFER, before);
      gl.bindVertexArray(null);
      list.set(wish.key, mesh);
      return mesh;
    }
    // What the game is about to draw: the mesh if it was read before, or a wish to read it.
    function find(indices, [, count, type, from], corner, normal, uv) {
      if (!known.has(indices)) known.set(indices, new Map());
      const key = [numberOf(indices), count, from, numberOf(corner[0]), corner[1].join(), normal && numberOf(normal[0])].join("/"), mesh = known.get(indices).get(key);
      return mesh || { key, indices, count, type, from, corner, normal, uv };
    }
    return { PLACES, find, build };
  }

