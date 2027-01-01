  // ---------------------------------------------------------------------------
  // The main menu: air, sharp clouds, northern lights, a darker sky and glow
  //
  // From far away nobody can see that clouds are thick, so there is no need to walk
  // through them. One pass paints the whole planet again over what the game drew.
  // ---------------------------------------------------------------------------
  const Space = (() => {
    const { at, i32, stringOf, withStack, setF32, cls, f32 } = Game, { unity } = Frame;
    const MAIN_MENU = 2, MENU = "Landscape Camera", MENU_SKY = "SkySphere Cam", INTERFACE = "UIMainCamera";
    let on = true, errors = 0, tools = null, gl = null, parts = null, copy = null, chain = null, drawn = 0;
    const started = performance.now();
    const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const mix = (...pairs) => unit([0, 1, 2].map((i) => pairs.reduce((sum, [v, k]) => sum + v[i] * k, 0)));

    function getReady() {
      if (!tools) {
        gl = Frame.context; tools = glTools(gl);
        const { program } = tools;
        parts = { space: program("space.frag"), bake: program("nebula.frag", { BAKE: 1 }, ["noise.glsl"]), sky: program("nebula.frag"), bright: program("bloom.frag", { KIND: 0 }), smaller: program("bloom.frag", { KIND: 1 }), larger: program("bloom.frag", { KIND: 2 }) };
      }
      const all = Object.values(parts);
      if (!all.every((p) => p.ready())) return false;
      for (const p of all) if (!p.ok) { p.check(); p.ok = true; }
      return true;
    }
    // What is on the screen right now, as a picture to read from.
    function takeCopy(s) {
      const [, , width, height] = s.view;
      if (!copy || copy.width !== width || copy.height !== height) {
        if (copy) gl.deleteTexture(copy.texture);
        copy = { ...tools.texture(gl.TEXTURE_2D, gl.RGBA8, [width, height], { wrap: gl.CLAMP_TO_EDGE }), width, height };
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.draw);
      gl.activeTexture(gl.TEXTURE0 + tools.UNIT); gl.bindTexture(gl.TEXTURE_2D, copy.texture);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, s.view[0], s.view[1], width, height);
      return copy;
    }
    const times = (v, k) => v.map((x) => x * k);

    function paintPlanet(v, pole, aurora, auroraByDay, shade) {
      const noise = Clouds.noise();
      if (!v || !noise) return false;
      return tools.leaveNoTrace((s) => {
        const picture = takeCopy(s);
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        tools.plain(s.view[2], s.view[3]);
        gl.viewport(...s.view);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
        tools.set(parts.space, {
          eye: v.eye, rayX: times(v.right, v.zoomX), rayY: times(v.up, v.zoomY), rayZ: v.ahead, sun: v.sun, pole, radius: v.radius, pixelAngle: 2 * v.zoomY / s.view[3], time: ((performance.now() - started) / 1000) % 5000,
          unit: v.unit, clouds: Clouds.on ? 1 : 0, aurora, auroraByDay, shade, projection: [v.depthA, v.depthB, v.zoomX, v.zoomY], picture, planetTexture: noise.planetTexture, weatherTexture: noise.weatherTexture, shapeTexture: noise.shapeTexture,
        });
        tools.triangle();
        return true;
      });
    }

    // --- the sky behind the menu
    const FACES = [[0, 0, -1, 0, -1, 0, 1, 0, 0], [0, 0, 1, 0, -1, 0, -1, 0, 0], [1, 0, 0, 0, 0, 1, 0, 1, 0], [1, 0, 0, 0, 0, -1, 0, -1, 0], [1, 0, 0, 0, -1, 0, 0, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, -1]];
    let gas = null, baked = 0, band = null;
    function bakeGas(v) {
      // From the top left, behind the logo, down to the planet.
      const towards = (x, y) => unit([0, 1, 2].map((i) => v.right[i] * v.zoomX * x + v.up[i] * v.zoomY * y - v.back[i]));
      band = band || unit(cross(towards(-0.55, 0.9), towards(0.02, -0.15)));
      const SIZE = 512;
      tools.leaveNoTrace(() => {
        gas = gas || { ...tools.texture(gl.TEXTURE_CUBE_MAP, gl.RGBA8, [SIZE, SIZE], { wrap: gl.CLAMP_TO_EDGE }), frame: gl.createFramebuffer() };
        gl.bindFramebuffer(gl.FRAMEBUFFER, gas.frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + baked, gas.texture, 0);
        tools.plain(SIZE, SIZE);
        tools.set(parts.bake, { face: FACES[baked++], band });
        tools.triangle();
      });
    }
    function paintSky(camera) {
      const v = Frame.viewOf(camera);
      if (!v) return;
      if (baked < 6) return bakeGas(v);
      tools.leaveNoTrace((s) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        tools.plain(s.view[2], s.view[3]);
        gl.viewport(...s.view);
        gl.depthMask(false);
        tools.set(parts.sky, { rayX: times(v.right, v.zoomX), rayY: times(v.up, v.zoomY), rayZ: times(v.back, -1), gas, pixelAngle: 2 * v.zoomY / s.view[3] });
        tools.triangle();
      });
    }

    // --- glow around bright things, before the buttons are drawn
    function paintGlow() {
      tools.leaveNoTrace((s) => {
        const picture = takeCopy(s), { width, height } = picture;
        if (!chain || chain.width !== width || chain.height !== height) {
          if (chain) chain.levels.forEach((l) => { gl.deleteFramebuffer(l.frame); gl.deleteTexture(l.texture); });
          chain = { width, height, levels: [] };
          for (let i = 1, w = width, h = height; i <= 6; i++) {
            w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
            const t = { ...tools.texture(gl.TEXTURE_2D, gl.RGBA16F, [w, h], { wrap: gl.CLAMP_TO_EDGE }), frame: gl.createFramebuffer(), w, h };
            gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
            chain.levels.push(t);
          }
        }
        const to = (l) => { gl.bindFramebuffer(gl.FRAMEBUFFER, l.frame); tools.plain(l.w, l.h); };
        chain.levels.forEach((l, i) => {
          const from = i ? chain.levels[i - 1] : { ...picture, w: width, h: height };
          to(l);
          tools.set(i ? parts.smaller : parts.bright, { source: from, texel: [0.5 / from.w * 1.5, 0.5 / from.h * 1.5] });
          tools.triangle();
        });
        for (let i = chain.levels.length - 1; i > 0; i--) {
          to(chain.levels[i - 1]);
          gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE);
          tools.set(parts.larger, { source: chain.levels[i], texel: [1 / chain.levels[i].w, 1 / chain.levels[i].h], strength: 0.85 });
          tools.triangle();
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        tools.plain(width, height);
        gl.viewport(...s.view);
        gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ZERO, gl.ONE);
        tools.set(parts.larger, { source: chain.levels[0], texel: [1 / chain.levels[0].w, 1 / chain.levels[0].h], strength: 0.34 });
        tools.triangle();
      });
    }

    // --- the lamps of the menu
    let shade = 0;
    const SUN = [-0.80, 0.44, 0.80];
    let lit = null; // the menu whose lamps were moved, and how they were
    function setLamp(lamp, forward, power) {
      const was = { lamp, power: unity("Light", "get_intensity")(lamp) };
      const transform = unity("Component", "get_transform")(lamp);
      withStack((room) => {
        const p = room(12);
        unity("Transform", "get_forward")(p, transform);
        was.forward = [0, 1, 2].map((i) => f32(p + i * 4));
        forward.forEach((v, i) => setF32(p + i * 4, v));
        unity("Transform", "set_forward", 1)(transform, p);
      });
      unity("Light", "set_intensity", 1)(lamp, power);
      return was;
    }
    function moveLamps(menu) {
      if (lit && lit.id === menu.id) return;
      const ahead = unit(SUN).map((v) => -v);
      const plan = { PlanetLight: [ahead, 1.5], KeyLight: [unit([0.85, -0.42, 0.30]), 0.95], FillLight: [null, 0.16], BackLight: [null, 0.45] };
      lit = { id: menu.id, lamps: [] };
      for (const lamp of menu.lamps) {
        const wish = plan[stringOf(unity("Object", "get_name")(lamp))];
        if (!wish) continue;
        const transform = unity("Component", "get_transform")(lamp);
        const now = withStack((room) => { const p = room(12); unity("Transform", "get_forward")(p, transform); return [0, 1, 2].map((i) => f32(p + i * 4)); });
        lit.lamps.push(setLamp(lamp, wish[0] || now, wish[1]));
      }
    }
    function resetLamps() {
      const menu = lit && Clouds.menuPlanet();
      if (menu && menu.id === lit.id) for (const l of lit.lamps) setLamp(l.lamp, l.forward, l.power);
      lit = null;
    }

    // --- when to do what
    function planetDone(name, camera) {
      if (name !== MENU || !Clouds.prepare("space") || !getReady()) return;
      const menu = Clouds.menuPlanet();
      if (!menu) return;
      moveLamps(menu);
      const v = Clouds.menuView(camera);
      if (!v) return;
      // Every menu but the first one has its text in front of the planet.
      shade += ((i32(at(menu.logic, "currentStage")) ? 0.66 : 0) - shade) * 0.08;
      // The lights stand just behind the top right edge of the planet.
      const away = unit(menu.where), right = unit([away[2], 0, -away[0]]), up = cross(away, right), edge = mix([right, Math.cos(1.32)], [up, Math.sin(1.32)]);
      if (paintPlanet(v, v.turn(mix([edge, Math.cos(0.20)], [away, Math.sin(0.20)])), 2.2, 1, shade)) { drawn++; errors = 0; }
    }
    function cameraDone(name, camera) {
      if (name === MENU_SKY && getReady()) paintSky(camera);
    }
    function cameraStarts(name) {
      if (name === INTERFACE && Clouds.scene() === MAIN_MENU && getReady()) paintGlow();
    }
    function failed(error) {
      if (++errors < 30 && !/\.frag/.test(error.message)) return;
      on = false;
      console.error("[KSPWeb Fixes] main menu:", error);
      note("The new main menu doesn't work here: " + error.message.slice(0, 160) + ".");
    }
    return { planetDone, cameraDone, cameraStarts, failed, get on() { return on; }, set on(v) { on = v; if (!v) try { resetLamps(); } catch (_) { /* only the menu has lamps */ } }, get drawn() { return drawn; } };
  })();
