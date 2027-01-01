  // The catalog's packs hold their models in a smaller form: positions as 16-bit
  // steps, directions as bytes, triangles as differences. This turns one back into
  // a normal .mu file.
  function unpackModel(bytes) {
    if (bytes.length < 8 || text(bytes.subarray(0, 4)) !== "KWM1") return bytes;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), pieces = []; let p = 8, size = 0;
    while (p < bytes.length) {
      const type = bytes[p], n = view.getUint32(p + 1, true); p += 5;
      if (type === 0) { pieces.push(bytes.subarray(p, p + n)); p += n; size += n; continue; }
      const k = bytes[p++];
      if (type === 3) { // triangles: k bytes per number
        const out = new Int32Array(n);
        for (let i = 0, last = 0; i < n; i++) {
          let z = bytes[p + i] | bytes[p + n + i] << 8;
          if (k === 4) z |= bytes[p + 2 * n + i] << 16 | bytes[p + 3 * n + i] << 24;
          out[i] = last = last + (z >>> 1 ^ -(z & 1)) | 0;
        }
        p += n * k; pieces.push(new Uint8Array(out.buffer)); size += n * 4;
        continue;
      }
      const out = new Float32Array(n * k);
      if (type === 1) {
        const low = [], step = [];
        for (let c = 0; c < k; c++) { low.push(view.getFloat32(p + c * 4, true)); step.push(view.getFloat32(p + (k + c) * 4, true)); }
        p += k * 8;
        for (let c = 0; c < k; c++, p += 2 * n) for (let i = 0, last = 0; i < n; i++) { last = last + (bytes[p + i] | bytes[p + n + i] << 8) & 65535; out[i * k + c] = low[c] + last * step[c]; }
      } else if (type === 2) {
        for (let c = 0; c < k; c++, p += n) for (let i = 0, last = 0; i < n; i++) { last = last + bytes[p + i] & 255; out[i * k + c] = (last << 24 >> 24) / 127; }
      } else throw new Error("this pack needs a newer version of the fixes.");
      pieces.push(new Uint8Array(out.buffer)); size += n * k * 4;
    }
    const whole = new Uint8Array(size); let at = 0;
    for (const piece of pieces) { whole.set(piece, at); at += piece.length; }
    return whole;
  }

  // Pictures come as WebP, which is small to download. The graphics card wants DXT
  // blocks: 4x4 pixels as two colors and a pattern. rgba: one picture, size: w x h.
  function dxtBlocks(rgba, w, h, alpha, out, at) {
    const px = new Uint8Array(64);
    for (let by = 0; by < h; by += 4) for (let bx = 0; bx < w; bx += 4) {
      let r0 = 255, g0 = 255, b0 = 255, a0 = 255, r1 = 0, g1 = 0, b1 = 0, a1 = 0, rs = 0, gs = 0, bs = 0;
      for (let i = 0; i < 16; i++) {
        const x = Math.min(w - 1, bx + (i & 3)), y = Math.min(h - 1, by + (i >> 2)), s = (y * w + x) * 4, d = i * 4;
        const r = px[d] = rgba[s], g = px[d + 1] = rgba[s + 1], b = px[d + 2] = rgba[s + 2], a = px[d + 3] = rgba[s + 3];
        rs += r; gs += g; bs += b;
        if (r < r0) r0 = r; if (r > r1) r1 = r; if (g < g0) g0 = g; if (g > g1) g1 = g; if (b < b0) b0 = b; if (b > b1) b1 = b; if (a < a0) a0 = a; if (a > a1) a1 = a;
      }
      if (alpha) {
        out[at] = a1; out[at + 1] = a0;
        let bits = 0, have = 0, p = at + 2; const wide = a1 - a0 || 1;
        for (let i = 0; i < 16; i++) {
          const step = a1 === a0 ? 0 : Math.round((a1 - px[i * 4 + 3]) * 7 / wide); // 0 is the highest, 7 the lowest
          bits |= (step === 0 ? 0 : step === 7 ? 1 : step + 1) << have; have += 3;
          while (have >= 8) { out[p++] = bits & 255; bits >>>= 8; have -= 8; }
        }
        at += 8;
      }
      // The two colors: corners of the box around all pixels, on the diagonal that fits.
      let rg = 0, bg = 0;
      for (let d = 0; d < 64; d += 4) { const g = px[d + 1] * 16 - gs; rg += (px[d] * 16 - rs) * g; bg += (px[d + 2] * 16 - bs) * g; }
      const ir = (r1 - r0) >> 4, ig = (g1 - g0) >> 4, ib = (b1 - b0) >> 4;
      r1 -= ir; r0 += ir; g1 -= ig; g0 += ig; b1 -= ib; b0 += ib;
      if (rg < 0) { const t = r0; r0 = r1; r1 = t; }
      if (bg < 0) { const t = b0; b0 = b1; b1 = t; }
      let c1 = Math.round(r1 * 31 / 255) << 11 | Math.round(g1 * 63 / 255) << 5 | Math.round(b1 * 31 / 255), c0 = Math.round(r0 * 31 / 255) << 11 | Math.round(g0 * 63 / 255) << 5 | Math.round(b0 * 31 / 255), pattern = 0;
      if (c1 < c0) { const t = c0; c0 = c1; c1 = t; }
      if (c1 !== c0) {
        const R = (c1 >> 11) * 255 / 31, G = (c1 >> 5 & 63) * 255 / 63, B = (c1 & 31) * 255 / 31, dr = (c0 >> 11) * 255 / 31 - R, dg = (c0 >> 5 & 63) * 255 / 63 - G, db = (c0 & 31) * 255 / 31 - B, scale = 3 / (dr * dr + dg * dg + db * db);
        for (let i = 15; i >= 0; i--) {
          const t = ((px[i * 4] - R) * dr + (px[i * 4 + 1] - G) * dg + (px[i * 4 + 2] - B) * db) * scale; // 0: first color, 3: second
          pattern = pattern << 2 | (t < 0.5 ? 0 : t < 1.5 ? 2 : t < 2.5 ? 3 : 1);
        }
      }
      out[at] = c1 & 255; out[at + 1] = c1 >> 8; out[at + 2] = c0 & 255; out[at + 3] = c0 >> 8;
      out[at + 4] = pattern & 255; out[at + 5] = pattern >>> 8 & 255; out[at + 6] = pattern >>> 16 & 255; out[at + 7] = pattern >>> 24;
      at += 8;
    }
    return at;
  }
  function makeDds(rgba, w, h, alpha, normal) {
    const block = alpha ? 16 : 8, sizeOf = (a, b) => ((a + 3) >> 2) * ((b + 3) >> 2) * block; let levels = 1, size = 128 + sizeOf(w, h);
    for (let a = w, b = h; a > 1 || b > 1;) { a = Math.max(1, a >> 1); b = Math.max(1, b >> 1); size += sizeOf(a, b); levels++; }
    const out = new Uint8Array(size), head = new DataView(out.buffer);
    [[0, 0x20534444], [4, 124], [8, 0xa1007], [12, h], [16, w], [20, sizeOf(w, h)], [28, levels], [76, 32], [80, normal ? 0x80000004 : 4], [84, alpha ? 0x35545844 : 0x31545844], [108, 0x401008]].forEach(([at, v]) => head.setUint32(at, v, true));
    for (let level = 0, at = 128; level < levels; level++) {
      at = dxtBlocks(rgba, w, h, alpha, out, at);
      const a = Math.max(1, w >> 1), b = Math.max(1, h >> 1), half = new Uint8Array(a * b * 4), dx = w > 1 ? 4 : 0, dy = h > 1 ? w * 4 : 0;
      for (let y = 0, d = 0; y < b; y++) for (let x = 0, s = y * (h > 1 ? 2 : 1) * w * 4; x < a; x++, s += w > 1 ? 8 : 4) for (let c = 0; c < 4; c++, d++) half[d] = (rgba[s + c] + rgba[s + dx + c] + rgba[s + dy + c] + rgba[s + dx + dy + c] + 2) >> 2;
      rgba = half; w = a; h = b;
    }
    return out;
  }
  async function unpackPicture(bytes) {
    if (bytes.length < 12 || text(bytes.subarray(0, 4)) !== "KWP1") return bytes;
    const view = new DataView(bytes.buffer, bytes.byteOffset), w = view.getUint16(4, true), h = view.getUint16(6, true), kind = view.getUint16(8, true), tall = kind ? h * 2 : h;
    const image = await createImageBitmap(new Blob([bytes.subarray(12)], { type: "image/webp" }), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const pen = new OffscreenCanvas(w, tall).getContext("2d", { willReadFrequently: true });
    pen.drawImage(image, 0, 0);
    image.close();
    // The lower half holds the alpha. A normal map only needs two numbers: x in alpha, y in the rest.
    const all = pen.getImageData(0, 0, w, tall).data, rgba = all.subarray(0, w * h * 4);
    if (kind) for (let i = 0, a = w * h * 4; i < rgba.length; i += 4) { rgba[i + 3] = all[a + i]; if (kind === 2) rgba[i] = rgba[i + 2] = rgba[i + 1]; }
    return makeDds(rgba, w, h, kind > 0, kind === 2);
  }

  // A pack as it is downloaded -> a normal zip, so later starts have nothing left to convert.
  async function unpackPack(blob, progress) {
    const zip = await openZip(blob), pieces = [], list = []; let at = 0, done = 0;
    for (const f of zip.files) {
      let bytes = await zip.get(f);
      bytes = /\.mu$/i.test(f.path) ? unpackModel(bytes) : /\.dds$/i.test(f.path) ? await unpackPicture(bytes) : bytes;
      const name = new TextEncoder().encode("GameData/" + f.path), head = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50], [18, bytes.length], [22, bytes.length]].forEach(([o, v]) => head.setUint32(o, v, true));
      head.setUint16(4, 20, true); head.setUint16(6, 0x800, true); head.setUint16(26, name.length, true);
      const entry = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50], [20, bytes.length], [24, bytes.length], [42, at]].forEach(([o, v]) => entry.setUint32(o, v, true));
      entry.setUint16(8, 0x800, true); entry.setUint16(28, name.length, true);
      pieces.push(new Blob([head, name, bytes])); list.push(entry, name);
      at += 30 + name.length + bytes.length;
      if (++done % 8 === 0) { progress(Math.round(done / zip.files.length * 100)); await new Promise((next) => setTimeout(next)); }
    }
    const end = new DataView(new ArrayBuffer(22)), size = list.reduce((n, x) => n + x.byteLength, 0);
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, zip.files.length, true); end.setUint16(10, zip.files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
    return new Blob([...pieces, ...list, end]);
  }

