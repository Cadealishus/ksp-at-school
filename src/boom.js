  // ---------------------------------------------------------------------------
  // What it looks like when a planet or moon hits something
  //
  // The moon is replaced by pieces of itself: real objects in the game's far-away
  // space, with the moon's own surface on them. The flash, the fireball and the
  // shock wave are drawn on a see-through picture on top of the game.
  // ---------------------------------------------------------------------------
  const Boom = (() => {
    const { cls, at, u32, u8, f32, setU32, setF32, withStack } = Game, E = "UnityEngine";
    const GO = (m, n) => cls("GameObject", E).method(m, n), TR = (m, n) => cls("Transform", E).method(m, n), RE = (m, n) => cls("Renderer", E).method(m, n);
    const SCALE = 6000; // metres in one unit of far-away space
    const put3 = (p, v) => { v.forEach((n, i) => setF32(p + i * 4, n)); return p; };
    const get3 = (work) => withStack((room) => { const out = room(12); work(out); return [f32(out), f32(out + 4), f32(out + 8)]; });
    const placeOf = (transform) => get3((out) => TR("get_position", 0)(out, transform));
    const transformOf = (object) => GO("get_transform", 0)(object);
    const keep = (object) => { cls("GCHandle", "System.Runtime.InteropServices").method("Alloc", 1)(object); return object; }; // or the game throws it away
    function string(s) {
      const made = cls("String", "System").method("FastAllocateString", 1)(s.length);
      for (let i = 0; i < s.length; i++) gameModule.HEAPU16[((made + 12) >>> 1) + i] = s.charCodeAt(i);
      return made;
    }
    const part = (object, type) => GO("GetComponentByName", 1)(object, string(type));
    const random = (a, b) => a + Math.random() * (b - a);
    const direction = () => { const z = random(-1, 1), a = random(0, 2 * Math.PI), r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; };

    function makePieces(scaledBody, radius, count) {
      const skin = part(scaledBody, "MeshRenderer"), fader = part(scaledBody, "ScaledSpaceFader"), layer = 10, pieces = [];
      let material = 0;
      for (let i = 0; i < count; i++) {
        const object = keep(GO("CreatePrimitive", 1)(0)), transform = keep(transformOf(object)), look = part(object, "MeshRenderer");
        GO("set_layer", 1)(object, layer);
        if (!material && skin) {
          RE("set_sharedMaterial", 1)(look, RE("get_sharedMaterial", 0)(skin));
          material = keep(RE("get_material", 0)(look)); // a copy, because the game fades the original when you are close
          if (fader) cls("Material", E).method("SetFloat", 2)(material, u32(at(fader, "floatName")), 1);
        } else if (material) RE("set_sharedMaterial", 1)(look, material);
        const big = i < 5 ? random(0.5, 0.8) : random(0.08, 0.35), size = [1, random(0.55, 0.95), random(0.6, 1)].map((k) => (k * big * radius) / SCALE);
        withStack((room) => {
          TR("set_localScale", 1)(transform, put3(room(12), size));
          const q = room(16), d = direction(), a = random(0, Math.PI);
          put3(q, d.map((v) => v * Math.sin(a))); setF32(q + 12, Math.cos(a));
          TR("set_rotation", 1)(transform, q);
        });
        pieces.push({ object, transform, size });
      }
      return pieces;
    }

    function camera() {
      const cam = cls("PlanetariumCamera").method("get_Camera", 0)();
      return cam && {
        see: (v) => withStack((room) => { const out = room(12); cls("Camera", E).method("WorldToScreenPoint", 1)(out, cam, put3(room(12), v)); return [f32(out), f32(out + 4), f32(out + 8)]; }),
        angle: cls("Camera", E).method("get_fieldOfView", 0)(cam),
      };
    }

    function rumble() {
      try {
        const audio = new AudioContext(), length = 6 * audio.sampleRate, buffer = audio.createBuffer(1, length, audio.sampleRate), data = buffer.getChannelData(0);
        let low = 0;
        for (let i = 0; i < length; i++) { low += (Math.random() * 2 - 1 - low) * 0.02; data[i] = low * 6 * Math.exp((-3.2 * i) / length) * Math.min(1, i / 800); }
        const source = audio.createBufferSource(), loud = audio.createGain();
        source.buffer = buffer; loud.gain.value = 0.5;
        source.connect(loud).connect(audio.destination);
        source.start(); source.onended = () => audio.close();
      } catch (_) { /* no sound is fine */ }
    }

    // from: direction from the other planet to the one that hits it, in the game's world directions.
    function start({ scaledBody, radius, into, intoRadius, from }) {
      const pieces = makePieces(scaledBody, radius, 46), host = transformOf(u32(at(into, "scaledBody")));
      const touch = from.map((v) => (v * intoRadius) / SCALE), size = radius / SCALE;
      for (const p of pieces) {
        const d = direction(), out = d[0] * from[0] + d[1] * from[1] + d[2] * from[2];
        if (out < 0) d.forEach((_, i) => { d[i] -= 2 * out * from[i]; }); // everything flies away from the ground
        p.at = touch.map((v, i) => v + from[i] * size * 0.6 + d[i] * size * random(0.1, 0.7));
        p.speed = d.map((v, i) => (v * 0.8 + from[i] * 0.5) * size * random(0.25, 1.1));
      }
      const canvas = document.querySelector("canvas"), sky = document.createElement("canvas"), draw = sky.getContext("2d");
      sky.id = "kspwebBoom";
      sky.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:2500;pointer-events:none;mix-blend-mode:screen";
      document.body.append(sky);
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!calm && canvas.animate) canvas.animate(Array.from({ length: 24 }, (_, i) => ({ transform: `translate(${random(-1, 1) * (24 - i) * 0.7}px,${random(-1, 1) * (24 - i) * 0.7}px)` })), { duration: 2200 });
      rumble();
      const begun = performance.now(), LONG = 40;
      let before = begun;
      (function frame() {
        const now = performance.now(), t = (now - begun) / 1000, dt = Math.min(0.2, (now - before) / 1000);
        before = now;
        try {
          const home = placeOf(host);
          for (const p of pieces) {
            p.at = p.at.map((v, i) => v + p.speed[i] * dt);
            const shrink = t > LONG - 8 ? Math.max(0.001, (LONG - t) / 8) : 1;
            withStack((room) => {
              TR("set_position", 1)(p.transform, put3(room(12), p.at.map((v, i) => v + home[i])));
              if (shrink < 1) TR("set_localScale", 1)(p.transform, put3(room(12), p.size.map((v) => v * shrink)));
            });
          }
          paint(t, home);
        } catch (error) { console.error("[KSPWeb Fixes] explosion:", error); return end(); }
        if (t < LONG) requestAnimationFrame(frame); else end();
      })();
      function end() {
        sky.remove();
        for (const p of pieces) try { cls("Object", E).method("Destroy", 1)(p.object); } catch (_) { /* already gone */ }
      }
      function paint(t, home) {
        const w = (sky.width = innerWidth), h = (sky.height = innerHeight), box = canvas.getBoundingClientRect(), scale = box.width / canvas.width, cam = camera();
        const flash = calm ? 0 : Math.max(0, 1 - t / 1.4) ** 2;
        if (flash > 0) { draw.fillStyle = `rgba(255,246,225,${flash})`; draw.fillRect(0, 0, w, h); }
        if (!cam) return;
        const spot = cam.see(touch.map((v, i) => v + home[i]));
        if (spot[2] <= 0) return;
        const x = box.left + spot[0] * scale, y = box.bottom - spot[1] * scale;
        const pixels = box.height / (2 * spot[2] * Math.tan((cam.angle * Math.PI) / 360)); // for one unit at that distance
        const ball = Math.max(14, size * pixels) * (1.2 + 2.6 * (1 - Math.exp(-t / 3))), heat = Math.max(0, 1 - t / 18);
        if (heat > 0) {
          const g = draw.createRadialGradient(x, y, 0, x, y, ball * 1.6);
          g.addColorStop(0, `rgba(255,250,230,${heat})`); g.addColorStop(0.25, `rgba(255,205,110,${0.9 * heat})`);
          g.addColorStop(0.55, `rgba(255,110,30,${0.55 * heat})`); g.addColorStop(1, "rgba(120,20,0,0)");
          draw.fillStyle = g; draw.beginPath(); draw.arc(x, y, ball * 1.6, 0, 7); draw.fill();
        }
        const ring = Math.max(14, size * pixels) * (1 + t * 1.5), thin = Math.max(0, 1 - t / 7);
        if (thin > 0) for (const [wide, light] of [[14, 0.18], [5, 0.45], [1.5, 0.9]]) {
          draw.strokeStyle = `rgba(170,215,255,${light * thin})`; draw.lineWidth = wide * (0.5 + thin);
          draw.beginPath(); draw.ellipse(x, y, ring, ring * 0.42, -0.35, 0, 7); draw.stroke();
        }
      }
    }
    return { start };
  })();
