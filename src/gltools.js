  // ---------------------------------------------------------------------------
  // Shared tools for painting into the game's picture
  // ---------------------------------------------------------------------------
  const SHADERS = /*SHADERS*/{};
  const toolsOf = new WeakMap();
  function glTools(gl) {
    if (toolsOf.has(gl)) return toolsOf.get(gl);
    const UNIT = 24; // the game never uses texture places this high
    gl.getExtension("EXT_color_buffer_float");
    gl.getExtension("OES_texture_float_linear");
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    const empty = gl.createVertexArray();

    // --- small WebGL helpers
    // "shared" is code that goes in front of both halves of the program.
    function program(fragment, defines = {}, parts = [], { vertex = "screen.vert", common = true, shared = "", names = {} } = {}) {
      const head = Object.entries(defines).map(([k, v]) => "#define " + k + " " + v + "\n").join("");
      const p = gl.createProgram();
      const shaders = [[gl.VERTEX_SHADER, (shared && SHADERS[shared]) + SHADERS[vertex]], [gl.FRAGMENT_SHADER, (shared ? SHADERS[shared] : common ? SHADERS["common.glsl"] + head : "") + parts.map((n) => SHADERS[n]).join("\n") + SHADERS[fragment]]].map(([type, code]) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(p, s);
        return s;
      });
      for (const [name, place] of Object.entries(names)) gl.bindAttribLocation(p, place, name);
      gl.linkProgram(p);
      const places = new Map();
      return {
        p,
        ready: () => !parallel || gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR),
        check() {
          if (gl.getProgramParameter(p, gl.LINK_STATUS)) return;
          throw new Error(fragment + ": " + shaders.map((s) => gl.getShaderInfoLog(s)).join(" ") + gl.getProgramInfoLog(p));
        },
        at(name) { if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name)); return places.get(name); },
        free() { gl.deleteProgram(p); shaders.forEach((s) => gl.deleteShader(s)); },
      };
    }
    function set(prog, values) {
      gl.useProgram(prog.p);
      let unit = UNIT;
      for (const [name, v] of Object.entries(values)) {
        const at = prog.at(name);
        if (v && v.texture) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(v.target, v.texture); gl.uniform1i(at, unit++); }
        else if (typeof v === "number") gl.uniform1f(at, v);
        else if (v.length === 9) gl.uniformMatrix3fv(at, false, v);
        else if (v.length === 16) gl.uniformMatrix4fv(at, false, v);
        else gl["uniform" + v.length + "fv"](at, v);
      }
    }
    function texture(target, format, size, { mips = 1, wrap = gl.REPEAT, filter = gl.LINEAR } = {}) {
      const t = { target, texture: gl.createTexture() };
      gl.activeTexture(gl.TEXTURE0 + UNIT); gl.bindTexture(target, t.texture);
      if (target === gl.TEXTURE_3D || target === gl.TEXTURE_2D_ARRAY) gl.texStorage3D(target, mips, format, size[0], size[1], size[2]); else gl.texStorage2D(target, mips, format, size[0], size[1]);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, mips > 1 ? gl.LINEAR_MIPMAP_LINEAR : filter);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
      for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(target, side, wrap);
      return t;
    }
    // Something to draw into: a color with room for bright light, and a distance.
    function target(width, height) {
      const edge = { wrap: gl.CLAMP_TO_EDGE };
      const t = { width, height, frame: gl.createFramebuffer(), color: texture(gl.TEXTURE_2D, gl.RGBA16F, [width, height], edge), depth: texture(gl.TEXTURE_2D, gl.R32F, [width, height], { ...edge, filter: gl.NEAREST }) };
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.color.texture, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t.depth.texture, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      return t;
    }
    function freeTarget(t) { gl.deleteFramebuffer(t.frame); gl.deleteTexture(t.color.texture); gl.deleteTexture(t.depth.texture); }
    const triangle = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
    function plain(width, height) {
      gl.bindVertexArray(empty);
      for (const what of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE]) gl.disable(what);
      gl.colorMask(true, true, true, true);
      gl.viewport(0, 0, width, height);
    }

    // The game remembers which settings it made, so all of them must be put back.
    // Asking the graphics card for them every frame is slow, so this asks once and
    // then listens to what the game sets.
    const SWITCHES = [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE];
    const get = (name) => gl.getParameter(name);
    const kept = {
      viewport: [...get(gl.VIEWPORT)], colorMask: [...get(gl.COLOR_WRITEMASK)], depthMask: [get(gl.DEPTH_WRITEMASK)], depthFunc: [get(gl.DEPTH_FUNC)],
      blendFuncSeparate: [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map(get), blendEquationSeparate: [gl.BLEND_EQUATION_RGB, gl.BLEND_EQUATION_ALPHA].map(get),
    };
    const on = new Map(SWITCHES.map((s) => [s, gl.isEnabled(s)]));
    const listen = (name, change) => { const real = gl[name]; gl[name] = function (...values) { change(values); return real.apply(gl, values); }; };
    for (const name of Object.keys(kept)) listen(name, (v) => { kept[name] = v; });
    listen("blendFunc", ([a, b]) => { kept.blendFuncSeparate = [a, b, a, b]; });
    listen("blendEquation", ([a]) => { kept.blendEquationSeparate = [a, a]; });
    listen("enable", ([what]) => { if (on.has(what)) on.set(what, true); });
    listen("disable", ([what]) => { if (on.has(what)) on.set(what, false); });
    function leaveNoTrace(work) {
      const before = { ...kept }, switches = [...on];
      const s = { draw: get(gl.DRAW_FRAMEBUFFER_BINDING), read: get(gl.READ_FRAMEBUFFER_BINDING), program: get(gl.CURRENT_PROGRAM), array: get(gl.VERTEX_ARRAY_BINDING), unit: get(gl.ACTIVE_TEXTURE), view: kept.viewport };
      try { return work(s); } finally {
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.draw); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.read);
        gl.useProgram(s.program); gl.bindVertexArray(s.array); gl.activeTexture(s.unit);
        for (const [name, values] of Object.entries(before)) gl[name](...values);
        for (const [what, was] of switches) if (was) gl.enable(what); else gl.disable(what);
      }
    }

    const tools = { UNIT, program, set, texture, target, freeTarget, triangle, plain, leaveNoTrace };
    toolsOf.set(gl, tools);
    return tools;
  }
