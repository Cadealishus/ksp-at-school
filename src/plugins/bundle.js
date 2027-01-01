  // Asset bundles: Unity's own format for windows, effects and shaders. Mods ship them for desktop KSP:
  // packed with LZMA, which the browser version of Unity can't unpack, and stamped with "built for Windows".
  // repack() unpacks one and changes the stamp. What is inside stays as it is.
  const Bundles = (() => {
    const WEBGL = 20, latin = new TextDecoder("latin1");
    const is = (b) => b.length > 40 && latin.decode(b.subarray(0, 8)) === "UnityFS\0";

    // LZMA, after the public description of the format (Igor Pavlov put it in the public domain). props: 5 bytes.
    function unLzma(src, at, size) {
      const d = src[at], lc = d % 9, lp = Math.floor(d / 9) % 5, pb = Math.floor(d / 45), out = new Uint8Array(size);
      const probs = (n) => new Uint16Array(n).fill(1024), lens = () => ({ choice: probs(2), low: probs(16 * 8), mid: probs(16 * 8), high: probs(256) });
      const literal = probs(0x300 << (lc + lp)), isMatch = probs(12 * 16), isRep = probs(12), isRep0 = probs(12), isRep1 = probs(12), isRep2 = probs(12), isRep0Long = probs(12 * 16);
      const slots = probs(4 * 64), special = probs(128), align = probs(16), matchLen = lens(), repLen = lens();
      let p = at + 6, range = 0xFFFFFFFF, code = 0, pos = 0, state = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0;
      for (let i = 0; i < 4; i++) code = ((code << 8) | src[p++]) >>> 0;
      const bit = (t, i) => {
        const v = t[i], bound = (range >>> 11) * v; let b;
        if (code < bound) { range = bound; t[i] = v + ((2048 - v) >> 5); b = 0; } else { range -= bound; code -= bound; t[i] = v - (v >> 5); b = 1; }
        if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | src[p++]) >>> 0; }
        return b;
      };
      const tree = (t, from, bits) => { let m = 1; for (let i = 0; i < bits; i++) m = (m << 1) | bit(t, from + m); return m - (1 << bits); };
      const back = (t, from, bits) => { let m = 1, v = 0; for (let i = 0; i < bits; i++) { const b = bit(t, from + m); m = (m << 1) | b; v |= b << i; } return v; };
      const direct = (bits) => {
        let v = 0;
        for (let i = 0; i < bits; i++) {
          range >>>= 1; const b = code >= range ? 1 : 0; if (b) code -= range; v = (v << 1) | b;
          if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | src[p++]) >>> 0; }
        }
        return v >>> 0;
      };
      const length = (l, ps) => !bit(l.choice, 0) ? tree(l.low, ps << 3, 3) : !bit(l.choice, 1) ? 8 + tree(l.mid, ps << 3, 3) : 16 + tree(l.high, 0, 8);
      while (pos < size) {
        const ps = pos & ((1 << pb) - 1); let len;
        if (!bit(isMatch, (state << 4) + ps)) {
          const before = pos ? out[pos - 1] : 0, t = 0x300 * (((pos & ((1 << lp) - 1)) << lc) + (before >> (8 - lc))); let m = 1;
          if (state >= 7) {
            let like = out[pos - r0 - 1];
            while (m < 256) { const want = (like >> 7) & 1; like <<= 1; const b = bit(literal, t + ((1 + want) << 8) + m); m = (m << 1) | b; if (want !== b) break; }
          }
          while (m < 256) m = (m << 1) | bit(literal, t + m);
          out[pos++] = m; state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6; continue;
        }
        if (bit(isRep, state)) {
          if (!bit(isRep0, state)) {
            if (!bit(isRep0Long, (state << 4) + ps)) { state = state < 7 ? 9 : 11; out[pos] = out[pos - r0 - 1]; pos++; continue; }
          } else {
            let d;
            if (!bit(isRep1, state)) d = r1; else { if (!bit(isRep2, state)) d = r2; else { d = r3; r3 = r2; } r2 = r1; }
            r1 = r0; r0 = d;
          }
          len = length(repLen, ps); state = state < 7 ? 8 : 11;
        } else {
          r3 = r2; r2 = r1; r1 = r0; len = length(matchLen, ps); state = state < 7 ? 7 : 10;
          const slot = tree(slots, Math.min(len, 3) << 6, 6);
          if (slot < 4) r0 = slot; else {
            const bits = (slot >> 1) - 1, base = ((2 | (slot & 1)) << bits) >>> 0;
            r0 = slot < 14 ? base + back(special, base - slot, bits) : (base + direct(bits - 4) * 16 + back(align, 0, 4)) >>> 0;
          }
          if (r0 === 0xFFFFFFFF) break;
        }
        if (r0 >= pos) throw new Error("a broken bundle");
        for (len += 2; len > 0 && pos < size; len--, pos++) out[pos] = out[pos - r0 - 1];
      }
      if (pos < size) throw new Error("a bundle that ends too early");
      return out;
    }

    function unLz4(src, at, end, size) {
      const out = new Uint8Array(size); let pos = 0;
      while (at < end) {
        const token = src[at++]; let n = token >> 4; if (n === 15) { let b; do { b = src[at++]; n += b; } while (b === 255); }
        out.set(src.subarray(at, at + n), pos); at += n; pos += n; if (at >= end) break;
        const back = src[at] | (src[at + 1] << 8); at += 2; n = token & 15; if (n === 15) { let b; do { b = src[at++]; n += b; } while (b === 255); }
        for (n += 4; n > 0; n--, pos++) out[pos] = out[pos - back];
      }
      return out;
    }

    const unpack = (b, at, packed, size, kind) => kind === 0 ? b.subarray(at, at + size) : kind === 1 ? unLzma(b, at, size) : kind < 4 ? unLz4(b, at, at + packed, size) : null;

    // → { files: [{ name, flags, bytes }], version, unity }
    function open(b) {
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength); let at = 8;
      const text = () => { const s = at; while (b[at]) at++; return latin.decode(b.subarray(s, at++)); };
      const version = view.getUint32(at); at += 4; text(); const unity = text();
      at += 8; const packed = view.getUint32(at), size = view.getUint32(at + 4), flags = view.getUint32(at + 8); at += 12;
      if (version >= 7) at = (at + 15) & ~15;
      const info = unpack(b, flags & 0x80 ? b.length - packed : at, packed, size, flags & 63); if (!(flags & 0x80)) at += packed;
      if (flags & 0x200) at = (at + 15) & ~15;
      const iv = new DataView(info.buffer, info.byteOffset, info.byteLength), blocks = []; let i = 16, total = 0;
      for (let n = iv.getUint32(i), k = (i += 4, 0); k < n; k++, i += 10) { const k2 = { size: iv.getUint32(i), packed: iv.getUint32(i + 4), kind: iv.getUint16(i + 8) & 63 }; blocks.push(k2); total += k2.size; }
      const all = new Uint8Array(total); let to = 0;
      for (const k of blocks) { const part = unpack(b, at, k.packed, k.size, k.kind); if (!part) throw new Error("a bundle packed in an unknown way"); all.set(part, to); at += k.packed; to += k.size; }
      const files = []; const count = iv.getUint32(i); i += 4;
      for (let k = 0; k < count; k++) {
        const from = Number(iv.getBigInt64(i)), long = Number(iv.getBigInt64(i + 8)), fl = iv.getUint32(i + 16); i += 20; let e = i; while (info[e]) e++;
        files.push({ name: latin.decode(info.subarray(i, e)), flags: fl, bytes: all.subarray(from, from + long) }); i = e + 1;
      }
      return { files, version, unity };
    }

    // The stamp: which platform is this file for?
    function stamp(bytes) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), version = view.getUint32(8); let at = version >= 22 ? 48 : 20;
      if (version < 9 || version > 40) throw new Error("a bundle of an unknown version");
      while (bytes[at]) at++;
      view.setInt32(at + 1, WEBGL, !bytes[16]);
    }

    // LZ4, the one kind of packing the browser version can undo. Written for speed, in pieces of 128 KB like Unity's own.
    const PIECE = 1 << 17, seen = new Int32Array(1 << 14);
    function lz4(src, from, to, out, at) { // → the end in out, or 0 if it does not get smaller
      const start = at, limit = at + (to - from) - 16; let p = from, kept = from; seen.fill(-1);
      const count = (n) => { for (n -= 15; n >= 255; n -= 255) out[at++] = 255; out[at++] = n; };
      const write = (end, back, long) => {
        const n = end - kept; if (at + n + (n >> 7) + 12 + (long >> 7) > limit) return false;
        out[at++] = (Math.min(n, 15) << 4) | (back ? Math.min(long - 4, 15) : 0); if (n >= 15) count(n);
        for (let k = kept; k < end; k++) out[at++] = src[k];
        if (back) { out[at++] = back; out[at++] = back >> 8; if (long >= 19) count(long - 4); }
        return true;
      };
      for (let step = 64; p < to - 12;) {
        const four = src[p] | (src[p + 1] << 8) | (src[p + 2] << 16) | (src[p + 3] << 24), slot = Math.imul(four, 0x9E3779B1) >>> 18, like = seen[slot]; seen[slot] = p;
        if (like < 0 || p - like > 65535 || src[like] !== src[p] || src[like + 1] !== src[p + 1] || src[like + 2] !== src[p + 2] || src[like + 3] !== src[p + 3]) { p += step++ >> 6; continue; }
        let n = 4; while (p + n < to - 5 && src[p + n] === src[like + n]) n++;
        if (!write(p, p - like, n)) return 0;
        p += n; kept = p; step = 64;
      }
      return write(to, 0, 0) ? at : 0;
    }

    function pack({ files, unity }, mark) {
      const bytesOf = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0)), names = files.map((f) => bytesOf(f.name + "\0")), total = files.reduce((n, f) => n + f.bytes.length, 0);
      const all = new Uint8Array(total); let to = 0; for (const f of files) { all.set(f.bytes, to); to += f.bytes.length; }
      const blocks = Math.ceil(total / PIECE), words = bytesOf("5.x." + mark + "\0" + unity + "\0"), sizes = 12 + words.length, start = (sizes + 20 + 15) & ~15;
      const info = new Uint8Array(24 + 10 * blocks + names.reduce((n, x) => n + 20 + x.length, 0)), iv = new DataView(info.buffer), out = new Uint8Array(start + info.length + total), v = new DataView(out.buffer);
      iv.setUint32(16, blocks); let i = 20, at = start + info.length;
      for (let p = 0; p < total; p += PIECE, i += 10) {
        const end = Math.min(p + PIECE, total), small = lz4(all, p, end, out, at); if (!small) out.set(all.subarray(p, end), at);
        const n = small ? small - at : end - p; iv.setUint32(i, end - p); iv.setUint32(i + 4, n); iv.setUint16(i + 8, small ? 2 : 0); at += n;
      }
      iv.setUint32(i, files.length); i += 4; let from = 0;
      files.forEach((f, k) => { iv.setBigInt64(i, BigInt(from)); iv.setBigInt64(i + 8, BigInt(f.bytes.length)); iv.setUint32(i + 16, f.flags); info.set(names[k], i + 20); i += 20 + names[k].length; from += f.bytes.length; });
      out.set(bytesOf("UnityFS\0")); v.setUint32(8, 7); out.set(words, 12); v.setBigInt64(sizes, BigInt(at)); v.setUint32(sizes + 8, info.length); v.setUint32(sizes + 12, info.length); v.setUint32(sizes + 16, 0x40);
      out.set(info, start); return out.slice(0, at);
    }

    // One piece, for data inside a file. Always works: what does not get smaller is kept as it is.
    function squeeze(b) {
      const room = new Uint8Array(b.length + (b.length >> 7) + 32), end = b.length > 64 && lz4(b, 0, b.length, room, 0); if (end) return room.slice(0, end);
      let at = 0; room[at++] = Math.min(b.length, 15) << 4; if (b.length >= 15) { let n = b.length - 15; for (; n >= 255; n -= 255) room[at++] = 255; room[at++] = n; }
      room.set(b, at); return room.slice(0, at + b.length);
    }

    function repack(b) {
      const bundle = open(b);
      let ready = true; // can a browser use all the shaders in it?
      for (const f of bundle.files) if (f.flags & 4) {
        try { const made = Shaders.convert(f.bytes); f.bytes = made.bytes; if (!made.ready) ready = false; } catch (err) { ready = false; console.warn("[KSPWeb Fixes] shaders:", err); }
        stamp(f.bytes);
      }
      return { bytes: pack(bundle, ready ? "x" : "y"), ready }; // the mark is for Extras.cs
    }
    return { is, open, repack, unLz4, squeeze };
  })();
