  // ---------------------------------------------------------------------------
  // Following the game while it paints
  //
  // The game paints every picture camera by camera: stars, planets from far away,
  // land, then everything close by. It wipes the depth of the picture at the start
  // of each camera, so that is the moment to add something to the one that just
  // finished, with the same view.
  // ---------------------------------------------------------------------------
  const Frame = (() => {
    const { cls, f32, i32, u32, stringOf, withStack } = Game;
    const unity = (name, method, params = 0) => cls(name, "UnityEngine").method(method, params);
    const matrix = (camera, method) => withStack((room) => { const p = room(64); unity("Camera", method)(p, camera); return Array.from({ length: 16 }, (_, i) => f32(p + i * 4)); });
    const painters = [];
    let gl = null, last = null, screen = null;

    // Where a camera is and what it sees. Nothing for flat cameras.
    function viewOf(camera) {
      const m = matrix(camera, "get_worldToCameraMatrix"), p = matrix(camera, "get_projectionMatrix");
      if (p[11] !== -1) return null;
      const [right, up, back] = [0, 1, 2].map((r) => [m[r], m[r + 4], m[r + 8]]);
      const eye = [0, 1, 2].map((i) => -(right[i] * m[12] + up[i] * m[13] + back[i] * m[14]));
      return { eye, right, up, back, zoomX: 1 / p[0], zoomY: 1 / p[5], depthA: p[10], depthB: p[14] };
    }

    function nextCamera() {
      const camera = unity("Camera", "get_current")(), name = camera ? stringOf(cls("Object", "UnityEngine").method("get_name", 0)(camera)) : "";
      const target = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
      if (name === "GalaxyCamera") screen = target; // the stars are always first
      if (target !== screen || (last && last.camera === camera)) return; // some cameras also paint a small picture on the side
      const before = last;
      last = { camera, name };
      for (const painter of painters) {
        if (!painter.on) continue;
        try {
          if (before) painter.cameraDone(before.name, before.camera);
          painter.cameraStarts(name, camera);
        } catch (error) { painter.failed(error); }
      }
    }

    // Called after every planet that is drawn. In the main menu the clouds have to go in
    // here, because the same camera draws the menu's text over the planet after this.
    function planetDone() {
      for (const painter of painters) {
        if (!last || !painter.on || !painter.planetDone) continue;
        try { painter.planetDone(last.name, last.camera); } catch (error) { painter.failed(error); }
      }
    }

    // The first object of a class that is in the scene right now, or 0.
    const typeOf = (name, space) => cls("Type", "System").method("GetTypeFromHandle", 1)(cls(name, space).at + 16);
    const find = (name, space) => unity("Object", "FindObjectOfType", 2)(typeOf(name, space), 0);
    const items = (array) => (array ? Array.from({ length: i32(array + 12) }, (_, i) => u32(array + 16 + i * 4)) : []);
    const findAll = (name, space) => items(unity("Object", "FindObjectsOfType", 2)(typeOf(name, space), 0));

    function start(context) {
      if (gl || !context) return;
      gl = context;
      const clear = gl.clear;
      gl.clear = function (what) {
        if (what & gl.DEPTH_BUFFER_BIT && painters.some((p) => p.on)) try { nextCamera(); } catch (_) { /* between two scenes there is no camera to ask */ }
        return clear.call(gl, what);
      };
    }
    return { start, viewOf, unity, planetDone, find, findAll, items, add: (...list) => painters.push(...list), get context() { return gl; } };
  })();
