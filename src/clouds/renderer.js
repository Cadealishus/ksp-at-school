  // ---------------------------------------------------------------------------
  // Volumetric clouds, part 1: the renderer
  //
  // Knows nothing about the game. It draws clouds around a ball into whatever
  // WebGL 2 picture is current. The cloud model is ported from takram's
  // three-clouds, see src/clouds/march.frag and THIRD_PARTY.md. Used under the MIT
  // license, whose text is printed above the planet mover in this script:
  //   Copyright (c) 2024 Shota Matsuda (three-clouds)
  //   Copyright (c) 2017 Sébastien Hillaire (TileableVolumeNoise)
  //   Copyright (c) 2005 - G-Truc Creation (GLM)
  // ---------------------------------------------------------------------------
  const CLOUD_LEVELS = {
    low: { scale: 0.34, defines: { STEPS: 56, SUN_STEPS: 3, OCTAVES: 5, MIN_STEP: "70.0", DETAIL: 1 } },
    medium: { scale: 0.5, defines: { STEPS: 90, SUN_STEPS: 4, OCTAVES: 6, MIN_STEP: "50.0", DETAIL: 1, TURBULENCE: 1 } },
    high: { scale: 0.7, defines: { STEPS: 140, SUN_STEPS: 5, OCTAVES: 8, MIN_STEP: "36.0", DETAIL: 1, TURBULENCE: 1 } },
    ultra: { scale: 1, defines: { STEPS: 220, SUN_STEPS: 6, OCTAVES: 8, MIN_STEP: "28.0", DETAIL: 1, TURBULENCE: 1 } },
  };

  function cloudRenderer(gl, { bakeSize = 128 } = {}) {
    if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("this graphics card can't draw to float textures");
    const { UNIT, program, set, texture, target, freeTarget, triangle, plain, leaveNoTrace } = glTools(gl);

    // --- the noise textures, a few slices per frame so the game keeps running
    const canvas = gl.createFramebuffer();
    const levels = (size) => Math.floor(Math.log2(size)) + 1;
    const noise = {}, FACES = [[0, 0, -1, 0, -1, 0, 1, 0, 0], [0, 0, 1, 0, -1, 0, -1, 0, 0], [1, 0, 0, 0, 0, 1, 0, 1, 0], [1, 0, 0, 0, 0, -1, 0, -1, 0], [1, 0, 0, 0, -1, 0, 0, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, -1]];
    const volume = (format, size) => texture(gl.TEXTURE_3D, format, [size, size, size], { mips: levels(size) });
    const jobs = [
      { name: "shapeTexture", kind: 0, size: bakeSize, slices: bakeSize, make: () => volume(gl.R8, bakeSize) },
      { name: "detailTexture", kind: 1, size: 32, slices: 32, make: () => volume(gl.R8, 32) },
      { name: "weatherTexture", kind: 2, size: bakeSize, slices: bakeSize, make: () => volume(gl.RGBA8, bakeSize) },
      { name: "turbulenceTexture", kind: 3, size: bakeSize, slices: 1, make: () => texture(gl.TEXTURE_2D, gl.RGBA8, [bakeSize, bakeSize], { mips: levels(bakeSize) }) },
      { name: "planetTexture", kind: 4, size: bakeSize * 4, slices: 6, make: () => texture(gl.TEXTURE_CUBE_MAP, gl.RGBA8, [bakeSize * 4, bakeSize * 4], { mips: levels(bakeSize * 4), wrap: gl.CLAMP_TO_EDGE }) },
    ];
    for (const job of jobs) job.program = program("bake.frag", { KIND: job.kind }, ["noise.glsl"]);
    function bake(budget) {
      while (jobs.length && budget > 0) {
        const job = jobs[0];
        if (!job.texture) {
          if (!job.program.ready()) return;
          job.program.check();
          job.texture = job.make(); job.next = 0;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, canvas);
        for (; job.next < job.slices && budget > 0; job.next++) {
          budget -= job.kind === 4 ? 8 : 1;
          if (job.texture.target === gl.TEXTURE_3D) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, job.texture.texture, 0, job.next);
          else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, job.kind === 4 ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + job.next : gl.TEXTURE_2D, job.texture.texture, 0);
          plain(job.size, job.size);
          set(job.program, { layer: (job.next + 0.5) / job.slices, ...(job.kind === 4 && { face: FACES[job.next] }) });
          triangle();
        }
        if (job.next < job.slices) return;
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
        gl.activeTexture(gl.TEXTURE0 + UNIT); gl.bindTexture(job.texture.target, job.texture.texture); gl.generateMipmap(job.texture.target);
        noise[job.name] = job.texture;
        job.program.free();
        jobs.shift();
      }
    }

    // --- drawing
    let march = null, level = null, targets = null, frame = 0, old = null;
    const blend = program("blend.frag"), screen = program("screen.frag");
    function setLevel(name) {
      if (name === level) return;
      if (march) march.free();
      level = name; march = program("march.frag", CLOUD_LEVELS[name].defines);
      freeTargets();
    }
    function freeTargets() {
      if (targets) targets.all.forEach(freeTarget);
      targets = null; old = null;
    }
    function makeTargets(width, height) {
      freeTargets();
      const all = [0, 0, 0].map(() => target(width, height));
      targets = { width, height, all, fresh: all[0], now: all[1], before: all[2] };
    }
    const halton = (i, base) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); } return r; };
    const times = (v, k) => [v[0] * k, v[1] * k, v[2] * k], plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

    // view: eye (metres from the planet's centre), right, up, ahead (unit vectors),
    // zoomX, zoomY (tangent of half the view angle), depthA, depthB (from the
    // projection), sun (direction), radius and the look of the sky.
    function draw(view, keep = 0.88) {
      if (jobs.length || !march || ![march, blend, screen].every((p) => p.ready())) return false;
      for (const p of [march, blend, screen]) if (!p.ok) { p.check(); p.ok = true; }
      return leaveNoTrace((s) => {
        const { scale } = CLOUD_LEVELS[level], width = Math.max(1, Math.round(s.view[2] * scale)), height = Math.max(1, Math.round(s.view[3] * scale));
        if (!targets || targets.width !== width || targets.height !== height) makeTargets(width, height);
        frame++;
        const x = times(view.right, view.zoomX), y = times(view.up, view.zoomY), z = view.ahead, rays = { rayX: x, rayY: y, rayZ: z };
        const shift = plus(times(x, (halton(frame % 16 + 1, 2) - 0.5) * 2 / width), times(y, (halton(frame % 16 + 1, 3) - 0.5) * 2 / height));

        gl.bindFramebuffer(gl.FRAMEBUFFER, targets.fresh.frame);
        plain(width, height);
        set(march, {
          rayX: x, rayY: y, rayZ: plus(z, shift), eye: view.eye, sun: view.sun, radius: view.radius, pixelAngle: 2 * view.zoomY / height, maxDistance: view.maxDistance,
          noiseShift: (frame % 64) * 0.61803398875 % 1, shapeOffset: view.shapeOffset, coverage: view.coverage, ...view.layers, sunColor: view.sunColor, skyColor: view.skyColor, airColor: view.airColor, airHeight: view.airHeight, ...noise,
        });
        triangle();

        gl.bindFramebuffer(gl.FRAMEBUFFER, targets.now.frame);
        const o = old || { eye: view.eye, x: view.right, y: view.up, z };
        set(blend, { ...rays, moved: minus(view.eye, o.eye), oldX: o.x, oldY: o.y, oldZ: o.z, keep: old ? keep : 0, colorTexture: targets.fresh.color, depthTexture: targets.fresh.depth, historyTexture: targets.before.color });
        triangle();
        old = { eye: view.eye, x: times(view.right, 1 / view.zoomX), y: times(view.up, 1 / view.zoomY), z };

        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        gl.viewport(...s.view);
        gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
        set(screen, { projection: [view.depthA, view.depthB, view.zoomX, view.zoomY], exposure: view.exposure, unit: view.unit || 1, lift: view.lift || 0, colorTexture: targets.now.color, depthTexture: targets.now.depth });
        triangle();
        [targets.now, targets.before] = [targets.before, targets.now];
        return true;
      });
    }
    return { setLevel, prepare: (budget) => leaveNoTrace(() => bake(budget)), draw, ready: () => !jobs.length, forget: () => { old = null; }, noise, waiting: () => jobs.reduce((n, j) => n + j.slices - (j.next || 0), 0) };
  }

  // How the sky of a planet looks. Kerbin's numbers, tuned by eye against the game.
  const CLOUD_SKY = { sunColor: [15.0, 14.2, 13.1], skyColor: [3.6, 4.5, 5.8], airColor: [0.055, 0.12, 0.27], airHeight: 5600, exposure: 1.05, coverage: [0.55, 0.60, 0.55, 1 / 85000], maxDistance: 160000,
    layers: { layerFrom: [1700, 1700, 11800, 1e9], layerTo: [4400, 7500, 12700, 1e9 + 1000], cloudsFrom: 1700, cloudsTo: 12700, stormTop: 11500 } };
