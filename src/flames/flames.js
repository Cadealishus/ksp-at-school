  // ---------------------------------------------------------------------------
  // Re-entry effects
  //
  // A port of Firefly by MirageDev (GPL-3.0) to the browser: the same hull glow, the same
  // two layers of trail, the same bow shock, and the same numbers for particles, planets
  // and strength. None of Firefly's pictures are in here, because those are not free: the
  // noise and the sprites are made on the spot, and a player's own Firefly zip replaces
  // the sprites. The soft glow is mine. In the desktop game another mod does that part.
  // ---------------------------------------------------------------------------
  // From Firefly's planet configs. A color is red, green, blue, and how many times to double it.
  const FIREFLY_WORLDS = (() => {
    const world = (glow, hot, primary, secondary, tertiary, streak, layer, layerStreak, shockwave, more = {}) => ({
      colors: Object.fromEntries(Object.entries({ glowColor: glow, hotColor: hot, primary, secondary, tertiary, streak, layer, layerStreak, shockwave }).map(([name, [r, g, b, twice]]) => [name, [r, g, b].map((v) => v / 255 * 2 ** twice)])),
      strength: 1, length: 1, wrapFresnel: 0, particles: 1800, streaks: [0, 0], ...more,
    });
    const glow = [191, 80, 50, 1.4], hot = [191, 90, 65, 2.5];
    return {
      Kerbin: world(glow, hot, [191, 99, 72, 3], [191, 70, 42, 1.5], [74, 80, 191, 2], [74, 80, 191, 2], [69, 69, 191, 2], [191, 99, 72, 3], [74, 90, 191, 3]),
      Duna: world(glow, hot, [76, 116, 191, 2.5], [151, 130, 191, 1.8], [191, 124, 73, 2], [191, 124, 73, 2], [191, 124, 73, 2], [76, 116, 191, 2.5], [34, 41, 191, 3], { strength: 0.5, particles: 1350, streaks: [0.07, -0.5] }),
      Eve: world(glow, hot, [83, 92, 191, 2], [52, 102, 191, 2], [122, 191, 170, 2], [122, 191, 170, 2], [125, 185, 191, 2], [70, 95, 191, 1.5], [96, 191, 159, 3], { length: 0.8, wrapFresnel: 1, particles: 1500, streaks: [0.07, -0.2] }),
      Jool: world(glow, hot, [32, 20, 191, 1.4], [191, 6, 6, 3], [191, 191, 88, 1.7], [191, 191, 88, 1.7], [69, 69, 191, 2], [32, 20, 191, 1.4], [140, 191, 161, 1], { wrapFresnel: 1, streaks: [0.07, 0] }),
    };
  })();
  const FIREFLY_MOST = 2800; // the strength of a full re-entry

  function flameRenderer(gl, reader) {
    const { program, set, texture, triangle, plain, leaveNoTrace } = glTools(gl);
    const MAP = 512, GRAIN = 512, SPRITE = 256, BLOOM = 0.42, HALOS = 5;
    const on = { shared: "entry.glsl", names: reader.PLACES };
    const hull = program("hull.frag", {}, [], { ...on, vertex: "hull.vert" }), heat = program("heat.frag", {}, [], { ...on, vertex: "heat.vert" });
    const trail = program("trail.frag", {}, [], { ...on, vertex: "trail.vert" }), shock = program("shock.frag", {}, [], { ...on, vertex: "shock.vert" }), debris = program("debris.frag", {}, [], { ...on, vertex: "debris.vert" });
    const scorch = program("scorch.frag", {}, [], { ...on, vertex: "scorch.vert" }), blocked = program("blocked.frag"), grain = program("grain.frag", {}, ["noise.glsl"]), sprite = program("sprite.frag", {}, ["noise.glsl"]), finish = program("finish.frag");
    const halo = [0, 1, 2].map((KIND) => program("halo.frag", { KIND }));
    const all = [hull, scorch, heat, trail, shock, debris, blocked, grain, sprite, finish, ...halo];
    const COUNTS = [18, 15, 1, 2070], LESS = [18, 15, 1, 690]; // sparks, debris, clusters, smoke
    let sprites = null, noiseMap = null, shape = null, airstream = null, fire = null, halos = [];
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
    // A picture to draw into, with or without room for depth.
    const room = (format, size, depth, filter) => {
      const t = { ...texture(gl.TEXTURE_2D, format, size, { wrap: gl.CLAMP_TO_EDGE, filter }), frame: gl.createFramebuffer(), depth: depth && gl.createRenderbuffer(), size };
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
      if (!depth) return t;
      gl.bindRenderbuffer(gl.RENDERBUFFER, t.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, size[0], size[1]);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.depth);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      return t;
    };
    const drop = (r) => { gl.deleteFramebuffer(r.frame); if (r.depth) gl.deleteRenderbuffer(r.depth); gl.deleteTexture(r.texture); };
    const into = (r) => { gl.bindFramebuffer(gl.FRAMEBUFFER, r.frame); plain(...r.size); };
    function makeNoise() {
      if (!noiseMap) {
        noiseMap = texture(gl.TEXTURE_2D, gl.RGBA8, [GRAIN, GRAIN]);
        const frame = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, noiseMap.texture, 0);
        plain(GRAIN, GRAIN);
        set(grain, {}); triangle();
        gl.deleteFramebuffer(frame);
        shape = room(gl.RGBA16F, [MAP, MAP], true, gl.NEAREST);
        airstream = room(gl.RGBA16F, [MAP, MAP], false, gl.NEAREST);
      }
    }
    function makeRooms(size) {
      if (fire && fire.size[0] === size[0] && fire.size[1] === size[1]) return;
      if (fire) [fire, ...halos].forEach(drop);
      fire = room(gl.RGBA16F, size, true);
      halos = Array.from({ length: HALOS }, (_, i) => room(gl.RGBA16F, size.map((v) => Math.max(2, v >> (i + 1))), false));
    }

    // Every part of the ship with one program.
    function each(parts, prog, values, array, draw) {
      set(prog, values);
      const place = prog.at("place"), unplace = prog.at("unplace");
      for (const { mesh, place: m } of parts) {
        gl.uniformMatrix4fv(place, false, m);
        if (unplace) gl.uniformMatrix3fv(unplace, false, inverse(m));
        gl.bindVertexArray(mesh[array]);
        draw(mesh);
      }
    }
    const solid = (mesh) => gl.drawArrays(gl.TRIANGLES, 0, mesh.faces * 3);
    function inverse(m) {
      const [a, b, c, , d, e, f, , g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C || 1;
      return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / D);
    }

    // groups: ships, each with parts (mesh, place), middle, radius, box (three half sides)
    //   and lengthScale.
    // scene: wind (the way they fly), side and over (at right angles to it), strength, state,
    //   time, world (one of FIREFLY_WORLDS), eye, right, up, back (camera), zoomX, zoomY,
    //   depthA, depthB, sprites, light (fewer pixels and less smoke) and marks (the
    //   scorching: burnt is where the heat came from, dose how much there was) and marked
    //   (the groups that have it).
    let clock = { time: 0, trail: 0, wrap: 0 };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], part = (v) => v - Math.floor(v);
    function draw(groups, scene) {
      for (const p of all) { if (!p.ready()) return false; if (!p.ok) { p.check(); p.ok = true; } }
      return leaveNoTrace((s) => {
        makeNoise();
        const { wind, side, over, eye, right, up, back, strength, state, world, time } = scene, speed = strength / 4000 - 0.08 * state;
        const passed = Math.min(0.25, Math.max(0, time - clock.time));
        clock = { time, trail: part(clock.trail - passed * 8 * (speed + 0.5)), wrap: part(clock.wrap - passed * 0.2 * (speed + 0.5)) };
        const zx = 1 / scene.zoomX, zy = 1 / scene.zoomY;
        const look = (A, B) => [right[0] * zx, up[0] * zy, back[0] * A, -back[0], right[1] * zx, up[1] * zy, back[1] * A, -back[1], right[2] * zx, up[2] * zy, back[2] * A, -back[2], -dot(right, eye) * zx, -dot(up, eye) * zy, -dot(back, eye) * A + B, dot(back, eye)];
        if (scene.marks) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
          plain(...s.view.slice(2)); gl.viewport(...s.view);
          gl.colorMask(true, true, true, false);
          gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
          gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -4);
          gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.DST_COLOR, gl.ZERO);
          for (const g of scene.marked || groups) each(g.parts, scorch, { view: look(scene.depthA, scene.depthB), ...scene.marks, noiseMap }, "solid", solid);
          gl.polygonOffset(0, 0);
        }
        if (strength < 20) return true;
        makeRooms([2, 3].map((i) => Math.max(2, s.view[i] >> (scene.light ? 1 : 0))));
        if (!sprites) makeSprites(scene.sprites);
        const near = 0.2, far = 6000, fromCamera = look(-(far + near) / (far - near), -2 * far * near / (far - near)), pieces = scene.light ? LESS : COUNTS;
        const shared = { view: fromCamera, wind, side, over, eye, strength, fxState: state, noiseMap };

        // The ships as the camera sees them, so fire behind them stays behind them.
        into(fire);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
        gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
        gl.colorMask(false, false, false, false);
        for (const g of groups) each(g.parts, hull, { view: fromCamera, middle: g.middle, wind, side, over, radius: g.radius }, "solid", solid);

        for (const g of groups) {
          const { middle, radius, parts } = g, r = radius;
          // The ship as the wind sees it.
          into(shape);
          gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
          gl.clearBufferfv(gl.COLOR, 0, [-10, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
          const fromFront = [side[0] / r, over[0] / r, -wind[0] / r, 0, side[1] / r, over[1] / r, -wind[1] / r, 0, side[2] / r, over[2] / r, -wind[2] / r, 0, -dot(side, middle) / r, -dot(over, middle) / r, dot(wind, middle) / r, 1];
          each(parts, hull, { view: fromFront, middle, wind, side, over, radius }, "solid", solid);
          into(airstream);
          set(blocked, { source: shape }); triangle();

          into(fire);
          gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
          gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          const here = { ...shared, airstream, middle, radius, lengthScale: g.lengthScale * world.length };
          const rate = Math.min(1, (strength - world.particles) / 600);
          if (rate > 0) {
            set(debris, { ...here, counts: pieces, boxX: g.box[0], boxY: g.box[1], boxZ: g.box[2], right, up, back, time: time % 3600, rate, zoomY: scene.zoomY, sprites });
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, pieces.reduce((a, b) => a + b));
          }
          each(parts, heat, { ...here, glowColor: world.colors.glowColor, hotColor: world.colors.hotColor, glowMultiplier: 1 }, "solid", solid);
          if (strength < 50) continue;
          gl.blendFunc(gl.ONE, gl.ONE);
          const { primary, secondary, tertiary, streak, layer, layerStreak, shockwave } = world.colors;
          const drift = [0.7, 0.35, 0.75, 0.4].map((v) => part(v * time));
          each(parts, trail, { ...here, primary, secondary, tertiary, streak, layer, layerStreak, streaks: world.streaks, wrapFresnel: world.wrapFresnel, drift, drift2: [part(-0.3 * time), part(-0.65 * time), 0, 0], scroll: [part(0.6 * time), clock.trail, part(0.1 * time), clock.wrap], opacity: [1, 1] }, "triangles", (mesh) => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, state < 0.6 ? 6 : 14, mesh.faces));
          if (strength >= 1000) each(parts, shock, { ...here, shockwave, drift }, "triangles", (mesh) => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 11, mesh.faces));
        }

        // The soft glow.
        let from = fire;
        halos.forEach((to, i) => { into(to); set(halo[i ? 1 : 0], { source: from, texel: [1 / from.size[0], 1 / from.size[1]], strength: 1 }); triangle(); from = to; });
        for (let i = HALOS - 2; i >= 0; i--) {
          into(halos[i]);
          gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE);
          set(halo[2], { source: from, texel: [1 / from.size[0], 1 / from.size[1]], strength: 1 }); triangle(); from = halos[i];
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        plain(...s.view.slice(2)); gl.viewport(...s.view);
        gl.colorMask(true, true, true, false);
        gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        set(finish, { fire, glow: halos[0], bloom: BLOOM / HALOS });
        triangle();
        return true;
      });
    }
    return { draw };
  }

  const Flames = (() => {
    const { cls, at, u32, i32, f32, f64, stringOf, vec } = Game;
    const NEAR = "Camera 00", MATRIX = /ObjectToWorld(\[0\])?$/, PART = "_TemperatureColor";
    let fire = "on", scorch = true, gl = null, real = null, reader = null, renderer = null, parts = null, scene = null, errors = 0, force = 0, drawn = 0;

    // --- remembering where the game puts things
    // The game plugs the buffers of a mesh in again before every draw, so a part is
    // its buffers, how the corners lie in them, and where the part is.
    const plugs = []; // place of an input -> [buffer, how to read it]
    let bound = null;
    const places = new WeakMap(), details = new WeakMap(); // matrix slot -> its last value, program -> what it is
    function watch(context) {
      gl = context;
      const { getUniformLocation, drawElements, bindBuffer, vertexAttribPointer } = gl;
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
        if (from < 0) from += 2 ** 30; // the game's memory above 2 GB, see "Fix 10"
        const kept = slot && places.get(slot);
        if (kept) { const end = from + Math.min(16, count || data.length - from); for (let i = from, k = 0; i < end; i++, k++) kept[k] = data[i]; }
        const { uniform4fv } = WebGL2RenderingContext.prototype;
        return count ? uniform4fv.call(gl, slot, data, from, count) : uniform4fv.call(gl, slot, data);
      };
      gl.drawElements = function (kind, count, type, from) {
        if (parts) try { remember([kind, count, type, from]); } catch (error) { failed(error); }
        return drawElements.call(gl, kind, count, type, from);
      };
      real = { getUniformLocation };
      reader = meshReader(gl, (kind, buffer) => bindBuffer.call(gl, kind, buffer));
    }
    function detail(prog) {
      if (!details.has(prog)) details.set(prog, { place: null, corner: -2, normal: -1, uv: -1, part: false });
      return details.get(prog);
    }
    function look(prog, d) {
      [d.corner, d.normal, d.uv] = ["in_POSITION0", "in_NORMAL0", "in_TEXCOORD0"].map((n) => gl.getAttribLocation(prog, n));
      d.part = !!real.getUniformLocation.call(gl, prog, PART);
    }
    // Called for everything the near camera draws while the ship is hot.
    function remember(args) {
      const prog = gl.getParameter(gl.CURRENT_PROGRAM), d = detail(prog);
      if (d.corner === -2) look(prog, d);
      if (!d.part || d.corner < 0 || !d.place) return;
      const m = d.place;
      if (Math.hypot(m[12] - scene.middle[0], m[13] - scene.middle[1], m[14] - scene.middle[2]) > 80) return;
      const indices = gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING), corner = plugs[d.corner];
      if (args[0] !== gl.TRIANGLES || !corner || !corner[0] || !indices || gl.getParameter(gl.VERTEX_ARRAY_BINDING) || parts.length > 600) return;
      const mesh = reader.find(indices, args, corner, plugs[d.normal], plugs[d.uv]);
      if (mesh.bad || parts.some((p) => p.mesh.key === mesh.key && p.place.every((v, i) => v === m[i]))) return;
      parts.push({ mesh, place: Float32Array.from(m) });
    }

    // --- how hot is it
    const ship = () => {
      const globals = u32(cls("FlightGlobals").statics() + cls("FlightGlobals").offset("_fetch"));
      return globals ? u32(at(globals, "activeVessel")) : 0;
    };
    // Firefly asks the game how strong its own effect is and makes that 0 to 2800.
    let logic = 0, asked = -1e9, last = { strength: 0, time: 0 };
    function strengthOf(vessel, world) {
      const now = performance.now();
      if (now - asked > 2000 || (logic && !u32(logic + 8))) { asked = now; logic = Frame.find("AerodynamicsFX"); }
      if (force) return { strength: force * FIREFLY_MOST, state: 1 };
      if (!logic || !u32(logic + 8)) return { strength: 0, state: 0 };
      const state = Math.min(1, Math.max(0, f32(at(logic, "state")))), pressure = f64(at(vessel, "dynamicPressurekPa"));
      let much = Math.max(0, f32(at(logic, "FxScalar"))) * (0.13 + 0.87 * state);
      much = Math.min(1, much + Math.min(pressure * 10, 0.2) * state) * FIREFLY_MOST;
      if (!Number.isFinite(much)) return { strength: 0, state: 0 };
      // Changes come in softly.
      const passed = Math.min(1, (now - last.time) / 1000), far = Math.abs(much - last.strength) / FIREFLY_MOST;
      last = { time: now, strength: last.strength + (much - last.strength) * Math.min(1, passed * (1 + far * 2)) };
      return { strength: last.strength * world.strength, state };
    }
    // The game has its own re-entry effect, but its flames need a geometry shader. All
    // that is left of it in a browser is a light that paints the ship flat orange.
    let dimmed = false;
    function gameLight(shine) {
      if (shine && !dimmed) return;
      const lamp = logic && u32(logic + 8) && u32(at(logic, "fxLight"));
      if (lamp && u32(lamp + 8)) Frame.unity("Light", "set_cullingMask", 1)(lamp, shine ? 1 : 0);
      dimmed = !shine;
    }
    function turn(value) {
      fire = value;
      if (fire === "off") try { gameLight(true); } catch (_) { /* the light is a detail */ }
    }
    // --- scorching, with the numbers from BurnMarks
    const burnt = new Map(); // number of a ship -> how much heat it took, and from where
    const turned = (q, v, way) => { // a direction turned by a rotation, or back
      const [x, y, z] = [q[0] * way, q[1] * way, q[2] * way], t = cross([x, y, z], v).map((c) => c * 2), u = cross([x, y, z], t);
      return v.map((c, i) => c + q[3] * t[i] + u[i]);
    };
    function marksOf(vessel, wind) {
      const number = u32(at(vessel, "persistentId")), clock = f64(at(vessel, "missionTime"));
      let m = burnt.get(number);
      if (!m || clock < m.clock - 1) burnt.set(number, m = { dose: 0, from: [0, 0, 0], clock }); // new, or the player went back in time
      const passed = clock - m.clock, hot = passed > 0.5 && f64(at(vessel, "atmDensity")) > 0 && f64(at(vessel, "srfSpeed")) > 250;
      if (m.dose < 0.01 && !hot) { if (passed > 0.5) m.clock = clock; return null; }
      const transform = Frame.unity("Component", "get_transform")(vessel), q = Game.withStack((room) => { const p = room(16); Frame.unity("Transform", "get_rotation")(p, transform); return [0, 4, 8, 12].map((i) => f32(p + i)); });
      if (hot) {
        let heat = 0;
        for (const part of Game.list(u32(at(vessel, "parts")))) { const most = f64(at(part, "skinMaxTemp")); if (most > 700) heat = Math.max(heat, Math.min(1, (f64(at(part, "skinTemperature")) - 700) / (most - 700))); }
        const more = heat > 0.001 ? 0.22 * heat ** 1.7 * Math.min(passed, 5) : 0, from = turned(q, wind, -1);
        m.dose = Math.min(0.94, m.dose + more); m.from = m.from.map((v, i) => v + from[i] * more); m.clock = clock;
      }
      return m.dose < 0.01 ? null : { dose: m.dose, burnt: unit(turned(q, unit(m.from), 1)) };
    }
    function cameraStarts(name) {
      if (name !== NEAR) return;
      const vessel = ship();
      if (!vessel || !u32(vessel + 8)) return;
      const planet = stringOf(u32(at(cls("Vessel").method("get_mainBody", 0)(vessel), "bodyName"))), world = FIREFLY_WORLDS[planet] || FIREFLY_WORLDS.Kerbin;
      const { strength, state } = fire === "off" ? { strength: 0, state: 0 } : strengthOf(vessel, world);
      const middle = [0, 4, 8].map((i) => f32(at(vessel, "CoM") + i)), speed = vec(at(vessel, "srf_velocity"));
      if (!middle.every(Number.isFinite)) return;
      const marks = scorch ? marksOf(vessel, unit(speed)) : null;
      if (strength < 20 && !marks) return;
      scene = { strength, state, world, middle, speed, planet, vessel, marks };
      parts = [];
      if (drawn % 30 === 0) try { gameLight(false); } catch (_) { /* the light is a detail */ }
    }

    const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const started = performance.now();
    // Parts that touch belong together. What was just dropped gets its own fire.
    function shipsOf(found) {
      const balls = found.map(({ mesh, place: m }) => {
        const c = [0, 1, 2].map((a) => (mesh.low[a] + mesh.high[a]) / 2), h = [0, 1, 2].map((a) => (mesh.high[a] - mesh.low[a]) / 2);
        const middle = [0, 1, 2].map((r) => m[r] * c[0] + m[r + 4] * c[1] + m[r + 8] * c[2] + m[r + 12]);
        return { middle, radius: Math.hypot(...[0, 1, 2].map((a) => h[a] * Math.hypot(m[a * 4], m[a * 4 + 1], m[a * 4 + 2]))) };
      });
      const group = new Array(found.length).fill(-1), groups = [];
      for (let i = 0; i < found.length; i++) {
        if (group[i] >= 0) continue;
        const list = [i];
        group[i] = groups.length;
        for (let k = 0; k < list.length; k++) for (let n = 0; n < found.length; n++) {
          if (group[n] >= 0) continue;
          const a = balls[list[k]], b = balls[n];
          if (Math.hypot(a.middle[0] - b.middle[0], a.middle[1] - b.middle[1], a.middle[2] - b.middle[2]) < a.radius + b.radius + 0.4) { group[n] = groups.length; list.push(n); }
        }
        groups.push(list.map((n) => found[n]));
      }
      return groups.sort((a, b) => b.length - a.length).slice(0, 3);
    }
    // The box around a ship, along the sides of its biggest part.
    function boxOf(list) {
      const size = ({ mesh, place: m }) => [0, 1, 2].reduce((v, a) => v * ((mesh.high[a] - mesh.low[a]) * Math.hypot(m[a * 4], m[a * 4 + 1], m[a * 4 + 2]) + 0.01), 1);
      const big = list.reduce((a, b) => (size(b) > size(a) ? b : a)).place, x = unit([big[0], big[1], big[2]]), y0 = [big[4], big[5], big[6]], z = unit(cross(x, y0)), axes = [x, cross(z, x), z];
      const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      for (const { mesh, place: m } of list) for (let corner = 0; corner < 8; corner++) {
        const [a, b, c] = [0, 1, 2].map((i) => (corner >> i & 1 ? mesh.high[i] : mesh.low[i])), p = [0, 1, 2].map((r) => m[r] * a + m[r + 4] * b + m[r + 8] * c + m[r + 12]);
        axes.forEach((axis, i) => { const v = dot(axis, p); low[i] = Math.min(low[i], v); high[i] = Math.max(high[i], v); });
      }
      const middle = [0, 1, 2].map((r) => axes.reduce((sum, axis, i) => sum + axis[r] * (low[i] + high[i]) / 2, 0)), half = [0, 1, 2].map((i) => (high[i] - low[i]) / 2);
      return { parts: list, middle, radius: Math.min(2000, Math.max(0.3, Math.hypot(...half) * 1.02)), box: axes.map((axis, i) => axis.map((v) => v * half[i])) };
    }
    // Parts outside of the picture aren't drawn by the game, so a ship looks smaller when
    // the camera is close. Its flames shouldn't.
    let biggest = { ship: 0, parts: 0, radius: 0 };
    function cameraDone(name, camera) {
      let found = parts;
      parts = null;
      if (name !== NEAR || !found || !found.length) return;
      renderer = renderer || flameRenderer(gl, reader);
      const view = Frame.viewOf(camera);
      if (!view) return;
      // New meshes are read a few at a time.
      const fresh = found.filter((p) => !p.mesh.faces);
      if (fresh.length) glTools(gl).leaveNoTrace(() => { for (const p of fresh.slice(0, 24)) p.mesh = reader.build(p.mesh) || p.mesh; });
      found = found.filter((p) => p.mesh.faces);
      if (!found.length) return;
      const wind = unit(Math.hypot(...scene.speed) > 1 ? scene.speed : [0, -1, 0]), side = unit(cross(wind, Math.abs(wind[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), over = cross(wind, side);
      const groups = shipsOf(found).map(boxOf), count = i32(u32(at(scene.vessel, "parts")) + 12);
      if (biggest.ship !== scene.vessel || biggest.parts !== count) biggest = { ship: scene.vessel, parts: count, radius: 0 };
      groups.forEach((g, i) => {
        if (i === 0) biggest.radius = Math.max(biggest.radius, g.radius);
        g.lengthScale = 1 + ((i === 0 ? biggest.radius : g.radius) / 2 - 1) * 0.3;
      });
      const away = (g) => Math.hypot(...g.middle.map((v, i) => v - scene.middle[i])), own = groups.reduce((a, b) => (away(b) < away(a) ? b : a));
      if (renderer.draw(groups, { ...view, wind, side, over, strength: scene.strength, state: scene.state, world: scene.world, marks: scene.marks, marked: [own], light: fire === "low", sprites: Flames.sprites, time: (performance.now() - started) / 1000 })) { drawn++; errors = 0; }
      scene.groups = groups;
    }
    function failed(error) {
      parts = null;
      if (++errors < 30 && !/\.frag/.test(error.message)) return;
      turn("off");
      scorch = false;
      console.error("[KSPWeb Fixes] re-entry flames:", error);
      note("The re-entry flames don't work here: " + error.message.slice(0, 160) + ".");
    }
    return { sprites: null, watch, cameraStarts, cameraDone, failed, get on() { return fire !== "off" || scorch; }, get level() { return fire; }, set level(v) { turn(v); }, get scorch() { return scorch; }, set scorch(v) { scorch = v; }, burnt, get drawn() { return drawn; }, set force(v) { force = v; }, get parts() { return parts; }, get scene() { return scene; }, get logic() { return logic; }, strengthOf, boxOf, ship };
  })();
