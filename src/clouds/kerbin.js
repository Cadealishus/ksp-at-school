  // ---------------------------------------------------------------------------
  // Volumetric clouds, part 2: Kerbin
  //
  // The clouds go in right after the land, or after the far away planets in space and
  // on the map. In the main menu they go in right after Kerbin, so they stay behind the
  // text. EVE doesn't have to be on.
  // ---------------------------------------------------------------------------
  const Clouds = (() => {
    const SCENES = [5, 7, 8]; // Space Center, flight, tracking station
    const MENU = "Landscape Camera", MAIN_MENU = 2;
    const FAR = "Camera ScaledSpace", LAND = "Camera 01", SCALED = 6000; // one unit of the far away world is 6000 m
    let level = "off", renderer = null, layers = null, wind = 0, errors = 0, drawn = 0;

    const { cls, at, u32, i32, u8, f32, f64, stringOf, vec, withStack } = Game, { unity } = Frame;
    const floats = (p, n) => Array.from({ length: n }, (_, i) => f32(p + i * 4));
    const where = (transform) => withStack((room) => { const p = room(12); unity("Transform", "get_position")(p, transform); return floats(p, 3); });
    const turn = (transform) => withStack((room) => { const p = room(16); unity("Transform", "get_rotation")(p, transform); return floats(p, 4); });
    const place = (body) => withStack((room) => { const p = room(24); cls("CelestialBody").method("get_position", 0)(p, body); return vec(p); });
    const minus = (a, b) => a.map((v, i) => v - b[i]);
    const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
    // Turns a direction of the world into one of the planet: the opposite of rotation q.
    function unturn([x, y, z, w], v) {
      const c = [v[1] * z - v[2] * y + w * v[0], v[2] * x - v[0] * z + w * v[1], v[0] * y - v[1] * x + w * v[2]];
      return [v[0] + 2 * (c[1] * z - c[2] * y), v[1] + 2 * (c[2] * x - c[0] * z), v[2] + 2 * (c[0] * y - c[1] * x)];
    }

    // The heights and the wind come from the clouds.cfg of EVE, if EVE is on.
    function readSettings() {
      layers = CLOUD_SKY.layers; wind = 30;
      if (cloudConfig) try {
        const objects = cloudConfig.nodes[0].nodes;
        const kerbin = (name) => objects.find((n) => MM.value(n, "name") === name), node = (n, ...path) => path.reduce((x, k) => x.nodes.find((c) => c.name === k), n);
        const types = (n) => node(n, "layerRaymarchedVolumeV5", "cloudTypes").nodes.map((t) => ({ name: MM.value(t, "typeName"), from: +MM.value(t, "minAltitude"), to: +MM.value(t, "maxAltitude") }));
        const base = kerbin("Kerbin-base-layer"), low = types(base).find((t) => t.name === "Cumulus"), tall = types(base).reduce((a, b) => (b.to > a.to ? b : a)), storm = types(kerbin("Kerbin-cumulonimbus-layer")).reduce((a, b) => (b.to > a.to ? b : a));
        wind = +MM.value(base, "speed").split(",")[1];
        const high = storm.to + 350;
        const found = { layerFrom: [low.from, tall.from, high, 1e9], layerTo: [low.to, tall.to, high + 900, 1e9 + 1000], cloudsFrom: low.from, cloudsTo: high + 900, stormTop: storm.to };
        if (![...found.layerFrom, ...found.layerTo, found.stormTop, wind].every(Number.isFinite)) throw new Error("numbers missing");
        layers = found;
      } catch (error) { log("clouds: using my own heights,", error.message); }
    }

    const kerbins = new Map();
    function kerbin() {
      const globals = u32(cls("FlightGlobals").statics() + cls("FlightGlobals").offset("_fetch"));
      if (!globals) return null;
      if (!kerbins.has(globals)) {
        const all = Game.list(u32(at(globals, "bodies"))), named = (n) => all.find((b) => stringOf(u32(at(b, "bodyName"))) === n);
        if (!named("Kerbin") || !named("Sun")) return null;
        kerbins.clear();
        kerbins.set(globals, { body: named("Kerbin"), sun: named("Sun") });
      }
      return kerbins.get(globals);
    }
    // EVE paints its own flat clouds around Kerbin. Two skies at once is one too many.
    let flatHidden = null;
    function hideFlatClouds(hide) {
      const manager = cls("CloudsManager", "Atmosphere"), objects = u32(u32(u32(manager.at + 44) + 92) + manager.offset("ObjectList")); // kept by the class it is made from
      if (!objects) return;
      for (const object of Game.list(objects)) {
        if (stringOf(u32(at(object, "body"))) !== "Kerbin") continue;
        const layer = u32(at(object, "layer2D")), mesh = layer && u32(at(layer, "CloudMesh"));
        if (mesh && u32(mesh + 8) && (hide || flatHidden)) unity("GameObject", "SetActive", 1)(mesh, hide ? 0 : 1);
      }
      flatHidden = hide;
    }

    const landIsDrawn = (body) => { const pqs = u32(at(body, "pqsController")); return pqs ? u8(at(pqs, "isActive")) === 1 : false; };

    function kerbinView(camera, far) {
      const { body, sun } = kerbin(), seen = Frame.viewOf(camera);
      if (!seen) return null;
      const here = place(body), rotation = turn(u32(at(body, "bodyTransform"))), radius = f64(at(body, "Radius"));
      const from = far ? minus(seen.eye, where(unity("GameObject", "get_transform")(u32(at(body, "scaledBody"))))).map((v) => v * SCALED) : minus(seen.eye, here);
      return view({ seen, from, rotation, radius, far, scale: far ? SCALED : 1, time: cls("Planetarium").method("GetUniversalTime", 0)(), light: unit(minus(place(sun), here)) });
    }

    // The main menu has a Kerbin of its own, with its own lamp. Its model is 1000 units
    // wide from the middle, made bigger or smaller by its scale.
    let menu = null;
    const id = (object) => unity("Object", "GetInstanceID")(object), nameOf = (object) => stringOf(unity("Object", "get_name")(object));
    function menuPlanet() {
      if (menu && u32(menu.logic) === cls("MainMenuEnvLogic").at && u32(menu.logic + 8) && id(menu.logic) === menu.id) return menu;
      menu = null;
      const logic = Frame.find("MainMenuEnvLogic");
      const area = logic && Frame.items(u32(at(logic, "areas"))).find((a) => unity("GameObject", "get_activeInHierarchy")(a));
      if (!area) return null;
      const root = unity("GameObject", "get_transform")(area), children = Array.from({ length: unity("Transform", "get_childCount")(root) }, (_, i) => unity("Transform", "GetChild", 1)(root, i));
      const planet = children.find((t) => nameOf(t) === "Kerbin");
      if (!planet) return null;
      const layer = 1 << unity("GameObject", "get_layer")(unity("Component", "get_gameObject")(planet)), power = unity("Light", "get_intensity");
      const lamps = Frame.findAll("Light", "UnityEngine").filter((l) => unity("Light", "get_type")(l) === 1 && unity("Light", "get_cullingMask")(l) & layer).sort((a, b) => power(b) - power(a));
      if (!lamps.length) return null;
      menu = { logic, id: id(logic), planet, where: where(planet), lamps: Frame.findAll("Light", "UnityEngine"), lamp: unity("Component", "get_transform")(lamps[0]) };
      return menu;
    }
    function menuView(camera) {
      const found = menuPlanet(), seen = found && Frame.viewOf(camera);
      if (!seen) return null;
      const three = (transform, name) => withStack((room) => { const p = room(12); unity("Transform", name)(p, transform); return floats(p, 3); });
      const radius = 600000, scale = radius / (1000 * three(found.planet, "get_lossyScale")[0]);
      return view({ seen, from: minus(seen.eye, where(found.planet)).map((v) => v * scale), rotation: turn(found.planet), radius, far: true, scale, time: performance.now() / 1000, light: three(found.lamp, "get_forward").map((v) => -v) });
    }

    function view({ seen, from, rotation, radius, far, scale, time, light }) {
      // The clouds slowly blow around the planet.
      const angle = (time * wind / radius) % (2 * Math.PI), c = Math.cos(angle), s = Math.sin(angle);
      const local = (v) => { const [x, y, z] = unturn(rotation, v); return [x * c + z * s, y, z * c - x * s]; };
      return {
        ...CLOUD_SKY, turn: local, layers, radius, eye: local(from), right: local(seen.right), up: local(seen.up), ahead: local(seen.back.map((v) => -v)), sun: local(light),
        zoomX: seen.zoomX, zoomY: seen.zoomY, depthA: seen.depthA, depthB: seen.depthB, unit: scale, lift: far ? 0.02 : 0,
        shapeOffset: [0, (time * 0.0009) % 1, 0], maxDistance: far ? 260000 : CLOUD_SKY.maxDistance,
      };
    }

    const scene = () => i32(cls("HighLogic").statics() + cls("HighLogic").offset("LoadedScene"));
    let painting = "";
    function getReady(kind, bake) {
      if (!renderer) { readSettings(); renderer = cloudRenderer(Frame.context); }
      renderer.setLevel(level);
      if (painting !== kind) { renderer.forget(); painting = kind; }
      if (!renderer.ready() && bake) renderer.prepare(6);
      return renderer.ready();
    }
    function planetDone(name, camera) {
      if (Space.on || name !== MENU || scene() !== MAIN_MENU || !getReady("menu", true)) return;
      const v = menuView(camera);
      if (v && renderer.draw(v)) errors = 0;
    }
    function cameraDone(name, camera) {
      const far = name === FAR;
      if (!far && name !== LAND) return;
      if (!SCENES.includes(scene()) || !getReady("game", far)) return;
      const world = kerbin();
      if (!world || far === landIsDrawn(world.body)) return; // the clouds belong to the other camera
      const v = kerbinView(camera, far);
      if (!v || !renderer.draw(v)) return;
      errors = 0;
      if (drawn++ % 60 === 0) hideFlatClouds(true);
    }
    function failed(error) {
      if (++errors < 30 && !/float textures|\.frag/.test(error.message)) return; // can happen for a moment while a scene loads
      level = "off";
      console.error("[KSPWeb Fixes] clouds:", error);
      note("The clouds don't work here: " + error.message.slice(0, 160) + ".");
    }
    // For the view from space: bakes the noise if needed, and says whether it is done.
    const prepare = (kind) => { if (level !== "off") return getReady(kind, true); level = "low"; try { return getReady(kind, true); } finally { level = "off"; } };
    return { scene, cameraDone, planetDone, menuPlanet, menuView, prepare, noise: () => renderer && renderer.ready() && renderer.noise, cameraStarts() {}, failed, get on() { return level !== "off"; }, get level() { return level; }, set level(name) { level = name; if (renderer) renderer.forget(); if (name === "off" && flatHidden) hideFlatClouds(false); drawn = 0; }, get drawn() { return drawn; }, get renderer() { return renderer; }, kerbin, get layers() { return layers; } };
  })();
