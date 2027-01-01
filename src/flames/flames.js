  // ---------------------------------------------------------------------------
  // Re-entry flames
  //
  // The idea comes from Firefly by MirageDev, but none of its code is used: it builds
  // its flames with geometry shaders, which browsers don't have. This remembers how
  // the game drew the ship, draws it again as the wind sees it, and then walks through
  // the glowing air around that shape. Sparks and smoke come on top. Their pictures are
  // made here too, unless the player adds their own Firefly zip: then it uses those.
  // ---------------------------------------------------------------------------
  const FLAME_COLORS = { // sheet in front, wake, end of the wake
    Kerbin: [[2.1, 1.25, 0.80], [2.3, 0.85, 0.22], [1.3, 0.28, 0.13]],
    Laythe: [[1.7, 1.25, 0.95], [1.7, 0.72, 0.30], [0.60, 0.20, 0.45]],
    Eve: [[1.5, 1.0, 1.9], [1.1, 0.45, 1.7], [0.55, 0.14, 0.95]],
    Duna: [[1.2, 1.5, 1.7], [1.5, 0.75, 0.55], [0.45, 0.35, 0.85]],
    Jool: [[1.4, 1.8, 1.1], [0.75, 1.5, 0.45], [0.15, 0.65, 0.45]],
  };

  function flameRenderer(gl) {
    const { program, set, texture, target, freeTarget, triangle, plain, leaveNoTrace } = glTools(gl);
    const HULL = 128, SCALE = 0.5;
    const plasma = program("plasma.frag", { FLAME_STEPS: 36 }), glow = program("glow.frag");
    const sparks = program("sparks.frag", {}, [], { vertex: "sparks.vert", common: false }), sprite = program("sprite.frag", {}, ["noise.glsl"]);
    const SPRITE = 256, COUNTS = [46, 80, 30, 7]; // smoke, sparks, chunks, clusters
    let sprites = null;
    // pictures: a list of four blocks of pixels from Firefly, or nothing for my own.
    function makeSprites(pictures) {
      const size = SPRITE;
      sprites = texture(gl.TEXTURE_2D_ARRAY, gl.RGBA8, [size, size, 4], { mips: 9, wrap: gl.CLAMP_TO_EDGE });
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      for (let i = 0; i < 4; i++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, sprites.texture, 0, i);
        plain(size, size);
        set(sprite, { kind: i });
        triangle();
      }
      gl.deleteFramebuffer(frame);
      gl.activeTexture(gl.TEXTURE0 + 24); gl.bindTexture(sprites.target, sprites.texture);
      if (pictures) upload(() => pictures.forEach((pixels, i) => { if (pixels) gl.texSubImage3D(sprites.target, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels); }));
      gl.generateMipmap(sprites.target);
    }
    // The game may have odd settings for reading pixels from memory.
    function upload(work) {
      const keep = [gl.UNPACK_ALIGNMENT, gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_IMAGE_HEIGHT, gl.UNPACK_SKIP_IMAGES, gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL].map((n) => [n, gl.getParameter(n)]), buffer = gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING);
      for (const [n] of keep) gl.pixelStorei(n, n === gl.UNPACK_ALIGNMENT ? 1 : 0);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      work();
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffer);
      for (const [n, v] of keep) gl.pixelStorei(n, v);
    }
    const hulls = new Map(); // where the game keeps the corner positions -> program
    const hullFor = (place) => { if (!hulls.has(place)) hulls.set(place, program("hull.frag", {}, [], { vertex: "hull.vert", common: false, names: { in_POSITION0: place } })); return hulls.get(place); };

    const mesh = gl.createVertexArray();
    const grain = new Uint8Array(32 ** 3).map(() => Math.random() * 256);
    const noise = texture(gl.TEXTURE_3D, gl.R8, [32, 32, 32]);
    const room = (format, size, mips, filter) => {
      const t = texture(gl.TEXTURE_2D, format, size, { wrap: gl.CLAMP_TO_EDGE, mips, filter }), frame = gl.createFramebuffer(), depth = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, size[0], size[1]);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      return { ...t, frame, depth, size };
    };
    const drop = (r) => { gl.deleteFramebuffer(r.frame); gl.deleteRenderbuffer(r.depth); gl.deleteTexture(r.texture); };
    let hull = null, seen = null, picture = null, frames = 0;
    leaveNoTrace(() => {
      gl.activeTexture(gl.TEXTURE0 + 24); gl.bindTexture(noise.target, noise.texture);
      upload(() => gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, 32, 32, 32, gl.RED, gl.UNSIGNED_BYTE, grain));
      hull = room(gl.RGBA16F, [HULL, HULL], 8);
    });

    function again(parts, room, clear, view, measure) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, room.frame);
      plain(room.size[0], room.size[1]);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
      gl.clearBufferfv(gl.COLOR, 0, clear); gl.clearBufferfv(gl.DEPTH, 0, [1]);
      for (const part of parts) {
        const p = hullFor(part.corner);
        set(p, { view, measure });
        gl.uniform4fv(p.at("place"), part.place);
        gl.bindVertexArray(mesh);
        part.plug();
        part.draw();
      }
    }

    // scene: middle of the ship, wind (the way it flies), side and over (at right angles to
    // it), wide, ahead, tail (sizes), eye, right, up, back (camera), zoomX, zoomY, depthA, depthB.
    function draw(parts, scene) {
      for (const p of [plasma, glow, sparks, sprite, ...parts.map((x) => hullFor(x.corner))]) { if (!p.ready()) return false; if (!p.ok) { p.check(); p.ok = true; } }
      const buffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
      return leaveNoTrace((s) => {
        const size = [Math.max(1, Math.round(s.view[2] * SCALE)), Math.max(1, Math.round(s.view[3] * SCALE))];
        if (!sprites) makeSprites(scene.sprites);
        if (!picture || picture.width !== size[0] || picture.height !== size[1]) {
          if (picture) { freeTarget(picture); drop(seen); }
          picture = target(...size); seen = room(gl.RGBA16F, size, 1, gl.NEAREST);
        }
        const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], { middle, side, over, wind, wide, ahead, tail, eye, right, up, back } = scene;
        // The ship as the wind sees it, from the front.
        const long = ahead + tail;
        const fromFront = [side[0] / wide, over[0] / wide, -2 * wind[0] / long, 0, side[1] / wide, over[1] / wide, -2 * wind[1] / long, 0, side[2] / wide, over[2] / wide, -2 * wind[2] / long, 0, -dot(side, middle) / wide, -dot(over, middle) / wide, 2 * (dot(wind, middle) + (ahead - tail) / 2) / long, 1];
        again(parts, hull, [0, 0, 0, 0], fromFront, [...wind, -dot(wind, middle)]);
        gl.activeTexture(gl.TEXTURE0 + 24); gl.bindTexture(gl.TEXTURE_2D, hull.texture); gl.generateMipmap(gl.TEXTURE_2D);
        // The ship as the camera sees it, so flames behind it stay behind it.
        const near = 0.2, far = 5000, A = -(far + near) / (far - near), B = -2 * far * near / (far - near), zx = 1 / scene.zoomX, zy = 1 / scene.zoomY;
        const fromCamera = [right[0] * zx, up[0] * zy, back[0] * A, -back[0], right[1] * zx, up[1] * zy, back[1] * A, -back[1], right[2] * zx, up[2] * zy, back[2] * A, -back[2], -dot(right, eye) * zx, -dot(up, eye) * zy, -dot(back, eye) * A + B, dot(back, eye)];
        again(parts, seen, [0, 6e4, 0, 0], fromCamera, [...back.map((v) => -v), dot(back, eye)]);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

        const local = (v) => [dot(v, side), dot(v, over), dot(v, wind)];
        gl.bindFramebuffer(gl.FRAMEBUFFER, picture.frame);
        plain(...size);
        set(plasma, {
          eye: local(eye.map((v, i) => v - middle[i])), rayX: local(right.map((v) => v * scene.zoomX)), rayY: local(up.map((v) => v * scene.zoomY)), rayZ: local(back.map((v) => -v)),
          wide, ahead, tail, heat: scene.heat, time: scene.time, shift: (++frames % 64) * 0.618033988 % 1, gap: scene.gap,
          hotColor: scene.colors[0], warmColor: scene.colors[1], coolColor: scene.colors[2], hull, shipDepth: seen, noise,
        });
        triangle();

        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        gl.viewport(...s.view);
        gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
        const shared = { hull, counts: COUNTS, wide, tail, heat: scene.heat, time: scene.time, scale: scene.scale, middle, wind, side, over, eye, right, up, back, hotColor: scene.colors[0], warmColor: scene.colors[1], coolColor: scene.colors[2], projection: [scene.depthA, scene.depthB, scene.zoomX, scene.zoomY], sprites };
        set(glow, { projection: [scene.depthA, scene.depthB], reach: wide * 0.6, colorTexture: picture.color, depthTexture: picture.depth });
        triangle();
        set(sparks, shared);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, COUNTS.reduce((a, b) => a + b));
        return true;
      });
    }
    return { draw };
  }

  const Flames = (() => {
    const { cls, at, u32, f32, f64, stringOf, vec } = Game;
    const NEAR = "Camera 00", MATRIX = /ObjectToWorld(\[0\])?$/, PART = "_TemperatureColor";
    let on = true, gl = null, real = null, renderer = null, parts = null, scene = null, errors = 0, force = 0, drawn = 0;

    // --- remembering where the game puts things
    // The game plugs the buffers of a mesh in again before every draw, so a part is
    // its buffers, how the corner positions lie in them, and where the part is.
    const plugs = []; // place of an input -> [buffer, how to read it]
    let bound = null;
    const places = new WeakMap(), details = new WeakMap(); // matrix slot -> its last value, program -> what it is
    function watch(context) {
      gl = context;
      const { getUniformLocation, uniform4fv, drawElements, bindBuffer, vertexAttribPointer } = gl;
      gl.bindBuffer = function (kind, buffer) {
        if (kind === gl.ARRAY_BUFFER) bound = buffer;
        return bindBuffer.call(gl, kind, buffer);
      };
      gl.vertexAttribPointer = function (place, ...how) {
        plugs[place] = [bound, how];
        return vertexAttribPointer.call(gl, place, ...how);
      };
      gl.getUniformLocation = function (prog, name) {
        const slot = getUniformLocation.call(gl, prog, name);
        if (slot && MATRIX.test(name)) { const d = detail(prog); d.place = d.place || new Float32Array(16); places.set(slot, d.place); }
        return slot;
      };
      gl.uniform4fv = function (slot, data, from = 0, count = 0) {
        const kept = slot && places.get(slot);
        if (kept) { const end = from + Math.min(16, count || data.length - from); for (let i = from, k = 0; i < end; i++, k++) kept[k] = data[i]; }
        return count ? uniform4fv.call(gl, slot, data, from, count) : uniform4fv.call(gl, slot, data);
      };
      gl.drawElements = function (kind, count, type, from) {
        if (parts) try { remember([kind, count, type, from]); } catch (error) { failed(error); }
        return drawElements.call(gl, kind, count, type, from);
      };
      real = { getUniformLocation, drawElements, bindBuffer, vertexAttribPointer };
    }
    function detail(prog) {
      if (!details.has(prog)) details.set(prog, { place: null, corner: -2, part: false });
      return details.get(prog);
    }
    function look(prog, d) {
      d.corner = gl.getAttribLocation(prog, "in_POSITION0");
      d.part = !!real.getUniformLocation.call(gl, prog, PART);
    }
    const middle = [0, 0, 0];
    // Called for everything the near camera draws while the ship is hot.
    function remember(args) {
      const prog = gl.getParameter(gl.CURRENT_PROGRAM), d = detail(prog);
      if (d.corner === -2) look(prog, d);
      if (!d.part || d.corner < 0 || !d.place) return;
      const m = d.place;
      if (Math.hypot(m[12] - scene.middle[0], m[13] - scene.middle[1], m[14] - scene.middle[2]) > 80) return;
      const plug = plugs[d.corner], corners = gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING), key = args.join();
      if (!plug || !plug[0] || !corners || gl.getParameter(gl.VERTEX_ARRAY_BINDING)) return;
      const same = parts.find((p) => p.key === key && p.corners === corners && p.place.every((v, i) => v === m[i]));
      if (same || parts.length > 400) return;
      const [buffer, how] = plug, { corner } = d;
      parts.push({
        key, corners, corner, place: Float32Array.from(m),
        plug() {
          real.bindBuffer.call(gl, gl.ARRAY_BUFFER, buffer);
          real.vertexAttribPointer.call(gl, corner, ...how);
          gl.enableVertexAttribArray(corner);
          real.bindBuffer.call(gl, gl.ELEMENT_ARRAY_BUFFER, corners);
        },
        draw() { real.drawElements.apply(gl, args); gl.disableVertexAttribArray(corner); },
      });
    }

    // --- how hot is it
    const ship = () => {
      const globals = u32(cls("FlightGlobals").statics() + cls("FlightGlobals").offset("_fetch"));
      return globals ? u32(at(globals, "activeVessel")) : 0;
    };
    // Heating grows with the third power of speed, and with the square root of how
    // thick the air is. 1 is a steep return from low Kerbin orbit.
    function heatOf(vessel) {
      const air = f64(at(vessel, "atmDensity")), speed = f64(at(vessel, "srfSpeed"));
      if (!(air > 0) || speed < 700) return 0;
      const heat = Math.sqrt(air / 0.01) * (speed / 2200) ** 3;
      return Math.min(1.25, Math.max(0, heat - 0.08) * 1.15);
    }
    // The game has its own re-entry effect, but its flames need a geometry shader. All
    // that is left of it in a browser is a light that paints the ship flat orange.
    let dimmed = false;
    function gameLight(shine) {
      if (shine && !dimmed) return;
      const logic = Frame.find("AerodynamicsFX"), lamp = logic && u32(at(logic, "fxLight"));
      if (lamp && u32(lamp + 8)) Frame.unity("Light", "set_cullingMask", 1)(lamp, shine ? 1 : 0);
      dimmed = !shine;
    }
    function turn(value) {
      on = value;
      if (!on) try { gameLight(true); } catch (_) { /* the light is a detail */ }
    }
    function cameraStarts(name) {
      if (!on || name !== NEAR) return;
      const vessel = ship();
      if (!vessel || !u32(vessel + 8)) return;
      const heat = Math.max(force, heatOf(vessel));
      if (heat <= 0.01) return;
      const middle = [0, 4, 8].map((i) => f32(at(vessel, "CoM") + i)), speed = vec(at(vessel, "srf_velocity"));
      if (!middle.every(Number.isFinite)) return;
      scene = { heat, middle, speed, planet: stringOf(u32(at(cls("Vessel").method("get_mainBody", 0)(vessel), "bodyName"))) };
      parts = [];
      if (drawn % 30 === 0) try { gameLight(false); } catch (_) { /* the light is a detail */ }
    }

    const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const started = performance.now();
    function cameraDone(name, camera) {
      const found = parts;
      parts = null;
      if (name !== NEAR || !found || !found.length) return;
      renderer = renderer || flameRenderer(gl);
      const view = Frame.viewOf(camera);
      if (!view) return;
      const wind = unit(Math.hypot(...scene.speed) > 1 ? scene.speed : [0, -1, 0]), side = unit(cross(wind, Math.abs(wind[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), over = cross(wind, side);
      // The box around the ship. A part is bigger than its middle, so leave some room.
      const low = [1e9, 1e9, 1e9], high = [-1e9, -1e9, -1e9];
      for (const p of found) [side, over, wind].forEach((axis, i) => { const v = axis[0] * p.place[12] + axis[1] * p.place[13] + axis[2] * p.place[14]; low[i] = Math.min(low[i], v); high[i] = Math.max(high[i], v); });
      const center = [0, 1, 2].map((i) => (low[i] + high[i]) / 2), across = Math.max(high[0] - low[0], high[1] - low[1]) / 2 + 2, length = (high[2] - low[2]) / 2 + 2.5;
      const wide = across * 2.1, tail = length + across * (5 + 9 * Math.min(1, scene.heat)), ahead = length + across * 0.8;
      const origin = [0, 1, 2].map((i) => side[i] * center[0] + over[i] * center[1] + wind[i] * center[2]);
      const time = (performance.now() - started) / 1000;
      if (renderer.draw(found, { ...view, middle: origin, wind, side, over, wide, ahead, tail, gap: across * 0.22, scale: across / 2, sprites: Flames.sprites, heat: scene.heat, time: time % 1000, colors: FLAME_COLORS[scene.planet] || FLAME_COLORS.Kerbin })) { drawn++; errors = 0; }
    }
    function failed(error) {
      parts = null;
      if (++errors < 30 && !/\.frag/.test(error.message)) return;
      turn(false);
      console.error("[KSPWeb Fixes] re-entry flames:", error);
      note("The re-entry flames don't work here: " + error.message.slice(0, 160) + ".");
    }
    return { sprites: null, watch, cameraStarts, cameraDone, failed, get on() { return on; }, set on(v) { turn(v); }, get drawn() { return drawn; }, set force(v) { force = v; }, get parts() { return parts; }, get scene() { return scene; }, heatOf, ship };
  })();
