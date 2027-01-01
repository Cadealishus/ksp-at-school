  // ---------------------------------------------------------------------------
  // Stand-ins for the plugins most part mods need
  //
  // With "Plugins" switched off no mod code runs, but much of what it does can be
  // said with the game's own modules. B9PartSwitch's subtypes become the game's part variants,
  // and every tank gets the fuel its default subtype would have.
  // ---------------------------------------------------------------------------
  const RENAMED = {
    ModuleAnimateGenericExtra: "ModuleAnimateGeneric", FSanimateGeneric: "ModuleAnimateGeneric", ModuleStagedAnimation: "ModuleAnimateGeneric",
    ModuleAnimatedDecoupler: "ModuleDecouple", ModuleAnimatedAnchoredDecoupler: "ModuleAnchoredDecoupler", ModuleRestockLaunchClamp: "LaunchClamp",
    DMModuleScienceAnimate: "ModuleScienceExperiment", DMModuleScienceAnimateGeneric: "ModuleScienceExperiment",
  };
  const FUEL_SWITCHES = new Set(["InterstellarFuelSwitch", "FSfuelSwitch", "ModuleB9PartSwitch", "InterstellarMeshSwitch", "FSmeshSwitch", "FStextureSwitch2", "FStextureSwitch", "InterstellarTextureSwitch2", "InterstellarTextureSwitch", "ModuleB9PartInfo", "ModuleB9DisableTransform", "ModuleB9PropagateCopyEvents", "ModuleB9AssignUiGroups"]);
  const REPLACED = new Set([...Object.keys(RENAMED), ...FUEL_SWITCHES]);
  const isModule = (n, name) => n.name === "MODULE" && MM.value(n, "name") === name;
  const all = (n, key) => n.vals.filter((v) => v[0] === key).map((v) => v[1]);
  const number = (s, other = 0) => { const n = parseFloat(s); return Number.isFinite(n) ? n : other; };
  const round = (n) => String(+n.toPrecision(7));
  const setValue = (n, key, value) => { const v = n.vals.find((x) => x[0] === key); if (v) v[1] = value; else n.vals.push([key, value]); };
  const COLORS = { white: "#ffffff", black: "#222222", red: "#c0392b", orange: "#f49841", yellow: "#f1c40f", green: "#3fa34d", blue: "#2e6fbf", gray: "#8a8a8a", grey: "#8a8a8a", brown: "#7a4b2a", gold: "#d4af37", silver: "#c0c0c0", purple: "#7d4bb5", pink: "#e58fb1", tan: "#c8b58a" };
  function colorOf(text, other) {
    const hex = /^#?([0-9a-f]{6})/i.exec(text || "");
    if (hex) return "#" + hex[1].toLowerCase();
    const name = Object.keys(COLORS).find((c) => (text || "").toLowerCase().includes(c));
    return name ? COLORS[name] : other;
  }

  // About a part's models: the materials that use a picture, or that an object wears.
  function wardrobe(part, modelOf) {
    const models = part.nodes.filter((c) => c.name === "MODEL").map((c) => (MM.value(c, "model") || "").replace(/\\/g, "/")).map((path) => ({ path, model: modelOf(path) })).filter((m) => m.model);
    const url = (path, file) => path.slice(0, path.lastIndexOf("/") + 1) + file.replace(/\.[^.]*$/, "");
    const wear = new Map(); // material name -> { _MainTex: url, ... }
    for (const { path, model } of models) for (const m of model.materials) if (!wear.has(m.name)) wear.set(m.name, Object.fromEntries(Object.entries(m.textures).filter(([, t]) => t).map(([k, t]) => [k, url(path, t)])));
    const below = (o, deep, out) => { for (const i of o.wears) out.add(i); if (deep) for (const c of o.children) below(c, deep, out); return out; };
    const objects = (o, name, out = []) => { if (o.name === name) out.push(o); for (const c of o.children) objects(c, name, out); return out; };
    return {
      wear, known: models.length > 0,
      using: (file) => [...wear].filter(([, t]) => Object.values(t).some((u) => u.slice(u.lastIndexOf("/") + 1).toLowerCase() === file.toLowerCase())).map(([name]) => name),
      on: (name, deep) => models.flatMap(({ model }) => objects(model.root, name).flatMap((o) => [...below(o, deep, new Set())].map((i) => model.materials[i] && model.materials[i].name)).filter(Boolean)),
      has: (name) => models.some(({ model }) => objects(model.root, name).length > 0),
    };
  }

  function addFuel(part, name, amount, maxAmount, world) {
    if (!(maxAmount > 0) || (world.fuels.size && !world.fuels.has(name)) || part.nodes.some((c) => c.name === "RESOURCE" && MM.value(c, "name") === name)) return;
    part.nodes.push({ name: "RESOURCE", vals: [["name", name], ["amount", round(amount)], ["maxAmount", round(maxAmount)]], nodes: [] });
    part.extraCost = (part.extraCost || 0) + maxAmount * (world.fuels.get(name) || 0);
  }
  function applyData(part, change) { // what a subtype changes in the part's other modules
    const who = change.nodes.find((c) => c.name === "IDENTIFIER"), data = change.nodes.find((c) => c.name === "DATA");
    if (!who) return;
    const is = (m) => m.name === "MODULE" && who.vals.every(([k, v]) => MM.value(m, k) === v);
    if (/^false$/i.test(MM.value(change, "moduleActive") || "")) { part.nodes = part.nodes.filter((m) => !is(m)); return; }
    const target = data && part.nodes.find(is);
    if (!target) return;
    for (const [k, v] of data.vals) setValue(target, k, v);
    const names = new Set(data.nodes.map((c) => c.name));
    target.nodes = target.nodes.filter((c) => !names.has(c.name)).concat(data.nodes);
  }

  // B9PartSwitch -> ModulePartVariants
  function partVariants(part, world) {
    const modules = part.nodes.filter((m) => isModule(m, "ModuleB9PartSwitch"));
    if (!modules.length || pluginClasses.has("ModuleB9PartSwitch")) return null;
    const clothes = wardrobe(part, world.modelOf), moved = (s) => s.nodes.some((c) => c.name === "TRANSFORM" && c.vals.some(([k, v]) => /Offset$/.test(k) && v.split(",").some((x) => number(x) !== (k === "scaleOffset" ? 1 : 0))));
    const switches = modules.map((m) => {
      const subs = m.nodes.filter((c) => c.name === "SUBTYPE");
      const first = subs.reduce((a, b) => (number(MM.value(b, "defaultSubtypePriority")) > number(MM.value(a, "defaultSubtypePriority")) ? b : a), subs[0]);
      return { m, subs, first, managed: new Set(subs.flatMap((s) => all(s, "transform"))) };
    }).filter((s) => s.first);
    part.nodes = part.nodes.filter((m) => !modules.includes(m));
    let mass = 0, cost = 0;
    for (const s of switches) {
      // The tank
      const kids = switches.filter((k) => MM.value(k.m, "parentID") && MM.value(k.m, "parentID") === MM.value(s.m, "moduleID"));
      const volume = number(MM.value(s.m, "baseVolume")) * number(MM.value(s.first, "volumeMultiplier"), 1) + number(MM.value(s.first, "volumeAdded")) + kids.reduce((n, k) => n + number(MM.value(k.first, "volumeAddedToParent")), 0);
      const tank = world.tanks.get(MM.value(s.first, "tankType") || ""), fuels = new Map();
      for (const r of [...(tank ? tank.nodes : []), ...s.first.nodes]) if (r.name === "RESOURCE") fuels.set(MM.value(r, "name"), { ...fuels.get(MM.value(r, "name")), ...Object.fromEntries(r.vals) });
      for (const [name, r] of fuels) {
        const most = volume * number(r.unitsPerVolume) + number(r.unitsAdded), full = [MM.value(s.first, "percentFilled"), MM.value(s.m, "percentFilled"), r.percentFilled].find((x) => x !== undefined);
        addFuel(part, name, most * number(full, 100) / 100, most, world);
      }
      if (tank) { mass += volume * number(MM.value(tank, "tankMass")); cost += volume * number(MM.value(tank, "tankCost")); }
      mass += s.subs.length < 2 ? number(MM.value(s.first, "addedMass")) : 0; cost += s.subs.length < 2 ? number(MM.value(s.first, "addedCost")) : 0;
      for (const c of s.first.nodes) if (c.name === "MODULE") applyData(part, c);
      // Subtypes that look different. One that moves pieces around can't be copied.
      const look = (sub) => JSON.stringify([all(sub, "transform").sort(), sub.nodes.filter((c) => c.name === "TEXTURE" || c.name === "NODE")]);
      const seen = new Set();
      s.looks = [s.first, ...s.subs.filter((x) => x !== s.first && !moved(x))].filter((x) => { const k = look(x); return !seen.has(k) && seen.add(k); });
    }
    let sets = [[]];
    for (const s of switches) {
      const options = s.looks.length > 1 && sets.length * s.looks.length <= 24 ? s.looks : [s.first];
      s.options = options;
      sets = sets.flatMap((set) => options.map((o) => [...set, o]));
    }
    const shown = (set) => { // object name -> visible?
      const out = new Map();
      switches.forEach((s, i) => { const on = new Set(all(set[i], "transform")); for (const t of s.managed) out.set(t, (out.has(t) ? out.get(t) : true) && on.has(t)); });
      return out;
    };
    const hidden = new Set([...shown(sets[0])].filter(([, on]) => !on).map(([t]) => t));
    const pictures = (set) => { // material -> { _MainTex: url }
      const out = new Map();
      for (const sub of set) for (const t of sub.nodes) {
        const to = t.name === "TEXTURE" && MM.value(t, "texture");
        if (!to) continue;
        const key = MM.value(t, "shaderProperty") || (MM.value(t, "isNormalMap") === "true" ? "_BumpMap" : "_MainTex"), now = MM.value(t, "currentTexture");
        let on = [...all(t, "transform").flatMap((n) => clothes.on(n, false)), ...all(t, "baseTransform").flatMap((n) => clothes.on(n, true))];
        if (!on.length) on = now ? clothes.using(now) : [...clothes.wear.keys()];
        else if (now && clothes.using(now).some((n) => on.includes(n))) on = on.filter((n) => clothes.using(now).includes(n));
        for (const name of new Set(on)) out.set(name, { ...out.get(name), [key]: to });
      }
      return out;
    };
    const english = (text, other) => (world.words.get(text) || (/^#/.test(text || "") ? other : text || other) || "").replace(/<[^>]*>/g, "");
    const existing = part.nodes.find((m) => isModule(m, "ModulePartVariants"));
    const objectsNode = (map) => ({ name: "GAMEOBJECTS", vals: [...map].map(([t, on]) => [t, String(on)]), nodes: [] });
    if (existing) {
      const map = shown(sets[0]);
      if (map.size) for (const v of existing.nodes.filter((c) => c.name === "VARIANT")) { const o = v.nodes.find((c) => c.name === "GAMEOBJECTS"); if (o) for (const [t, on] of map) { if (MM.value(o, t) === undefined) o.vals.push([t, String(on)]); } else v.nodes.push(objectsNode(map)); }
    } else if (sets.length > 1 || hidden.size) {
      const dressed = sets.map(pictures), touched = new Map();
      for (const d of dressed) for (const [name, t] of d) touched.set(name, new Set([...(touched.get(name) || []), ...Object.keys(t)]));
      const nodes = new Set(sets.flat().flatMap((s) => s.nodes.filter((c) => c.name === "NODE" && MM.value(c, "position")).map((c) => MM.value(c, "name"))));
      const names = new Set();
      const variants = sets.map((set, i) => {
        const chosen = set.filter((_, k) => switches[k].options.length > 1), words = chosen.map((s) => english(MM.value(s, "title"), MM.value(s, "name")));
        let name = chosen.map((s) => MM.value(s, "name")).join(" ").replace(/[^\w .\-]/g, "") || "Basic";
        while (names.has(name)) name += " 2";
        names.add(name);
        const first = [...chosen].reverse().map((s) => MM.value(s, "primaryColor")).find(Boolean), second = [...chosen].reverse().map((s) => MM.value(s, "secondaryColor")).find(Boolean), one = colorOf(first, ["#ffffff", "#8a8a8a", "#f49841", "#2e6fbf", "#3fa34d", "#c0392b"][i % 6]);
        const v = { name: "VARIANT", vals: [["name", name], ["displayName", words.join(", ") || "Basic"], ["themeName", name], ["primaryColor", one], ["secondaryColor", colorOf(second, one)]], nodes: [] };
        // The mass and cost are on top of the part's own.
        const plus = (key) => set.reduce((n, s, k) => n + (switches[k].subs.length > 1 ? number(MM.value(s, key)) : 0), 0);
        if (plus("addedMass")) v.vals.push(["mass", round(plus("addedMass"))]);
        if (plus("addedCost")) v.vals.push(["cost", round(plus("addedCost"))]);
        const map = shown(set);
        if (map.size) v.nodes.push(objectsNode(map));
        // A variant has to name the normal picture too, or the last choice stays on.
        for (const [material, keys] of touched) {
          const t = {}; for (const k of keys) { const u = (dressed[i].get(material) || {})[k] || (clothes.wear.get(material) || {})[k]; if (u) t[k] = u; }
          if (Object.keys(t).length) v.nodes.push({ name: "TEXTURE", vals: [["materialName", material], ...Object.entries(t).map(([k, u]) => [k === "_MainTex" ? "mainTextureURL" : k, u])], nodes: [] });
        }
        const places = [];
        for (const id of nodes) {
          const key = "node_stack_" + id, normal = MM.value(part, key), own = set.flatMap((s) => s.nodes).find((c) => c.name === "NODE" && MM.value(c, "name") === id && MM.value(c, "position"));
          if (!normal) continue;
          const p = normal.split(",").map((x) => x.trim());
          if (own) p.splice(0, 3, ...MM.value(own, "position").split(",").map((x) => x.trim()));
          places.push([key, p.slice(0, 7).join(", ")]);
        }
        if (places.length) v.nodes.push({ name: "NODES", vals: places, nodes: [] });
        return v;
      });
      part.nodes.push({ name: "MODULE", vals: [["name", "ModulePartVariants"], ["baseVariant", variants[0].vals[0][1]], ["useMultipleDragCubes", "false"]], nodes: variants });
    }
    if (mass) setValue(part, "mass", round(Math.max(1e-5, number(MM.value(part, "mass")) + mass)));
    if (cost) part.extraCost = (part.extraCost || 0) + cost;
    return hidden;
  }

  // Firespitter's and Interstellar's switches keep their options in lists: "a,b;c".
  function listSwitches(part, world) {
    for (const m of part.nodes.filter((c) => c.name === "MODULE" && /^(Interstellar|FS)fuelSwitch$/i.test(MM.value(c, "name") || ""))) {
      const at = (key) => (MM.value(m, key) || "").split(";").map((s) => s.trim());
      const names = at("resourceNames")[0].split(",").map((s) => s.trim()), most = at("resourceAmounts")[0].split(",").map((s) => number(s)), now = (at("initialResourceAmounts")[0] || "").split(",");
      names.forEach((name, i) => { if (name && name !== "Structural") addFuel(part, name, number(now[i], most[i]), most[i], world); });
      const mass = number(MM.value(m, "basePartMass")) + number(at("tankMass")[0]);
      if (mass > 0) setValue(part, "mass", round(mass));
      if (/^true$/i.test(MM.value(m, "displayCurrentTankCost") || "") || at("tankCost")[0]) part.extraCost = (part.extraCost || 0) + number(at("tankCost")[0]);
    }
    const mesh = part.nodes.find((c) => c.name === "MODULE" && /^(Interstellar|FS)meshSwitch$/i.test(MM.value(c, "name") || "")), hidden = new Set();
    if (mesh && !part.nodes.some((c) => isModule(c, "ModulePartVariants"))) {
      const sets = (MM.value(mesh, "objects") || "").split(";").map((s) => s.split(",").map((x) => x.trim()).filter(Boolean)), names = (MM.value(mesh, "objectDisplayNames") || "").split(";").map((s) => s.trim()), every = [...new Set(sets.flat())];
      if (every.length && sets.length <= 24) {
        for (const t of every) if (!sets[0].includes(t)) hidden.add(t);
        part.nodes.push({ name: "MODULE", vals: [["name", "ModulePartVariants"], ["baseVariant", "1"], ["useMultipleDragCubes", "false"]], nodes: sets.map((set, i) => ({
          name: "VARIANT", vals: [["name", String(i + 1)], ["displayName", (names[i] || set.join(", ") || "None").replace(/[<>]/g, "")], ["themeName", String(i + 1)], ["primaryColor", ["#ffffff", "#8a8a8a", "#f49841", "#2e6fbf", "#3fa34d", "#c0392b"][i % 6]], ["secondaryColor", "#ffffff"]],
          nodes: [{ name: "GAMEOBJECTS", vals: every.map((t) => [t, String(set.includes(t))]), nodes: [] }] })) });
      }
    }
    return hidden;
  }

  // Mod sounds are only there for mods whose plugin runs, and some plume effects belong to a plugin.
  const INTAKE = (part) => part.nodes.some((m) => m.name === "MODULE" && m.nodes.some((p) => p.name === "PROPELLANT" && MM.value(p, "name") === "IntakeAir"));
  const isEngine = (m) => m.name === "MODULE" && /^ModuleEngines/.test(MM.value(m, "name") || "");
  function stockEffects(part) {
    let plume = part.vals.some(([k]) => /^fx_/.test(k));
    const jet = INTAKE(part), big = part.nodes.some((m) => isEngine(m) && number(MM.value(m, "maxThrust")) > 150);
    const visit = (n, event) => {
      if (/^MODEL_MULTI_PARTICLE_PERSIST$/.test(n.name)) n.name = "MODEL_MULTI_PARTICLE";
      if (/PARTICLE/.test(n.name) && !/SHURIKEN/.test(n.name)) plume = true;
      if (/^AUDIO/.test(n.name)) for (const v of n.vals) if (v[0] === "clip" && v[1].includes("/") && !/^squad/i.test(v[1]) && !ownSounds.has(v[1].trim().toLowerCase())) {
        v[1] = /flameout|disengage|shutdown|fail/i.test(event) ? "sound_explosion_low" : /engage|ignit|start/i.test(event) ? "sound_vent_medium" : jet ? "sound_jet_deep" : /rcs/i.test(event) || !part.nodes.some(isEngine) ? "sound_rocket_mini" : big ? "sound_rocket_hard" : "sound_rocket_spurts";
      }
      for (const c of n.nodes) visit(c, /^(AUDIO|PREFAB_|MODEL_)/.test(c.name) ? event : c.name);
    };
    for (const n of part.nodes) if (n.name === "EFFECTS") visit(n, "");
    if (plume) return;
    // An engine whose flame was drawn by a plugin gets the game's own.
    const engine = part.nodes.find(isEngine);
    if (!engine || (jet && !big)) return;
    const name = "kspwebPlume", solid = engine.nodes.some((p) => p.name === "PROPELLANT" && MM.value(p, "name") === "SolidFuel");
    let effects = part.nodes.find((n) => n.name === "EFFECTS");
    if (!effects) part.nodes.push(effects = { name: "EFFECTS", vals: [], nodes: [] });
    const running = MM.value(engine, "runningEffectName"), at = MM.value(engine, "thrustVectorTransformName") || "thrustTransform";
    const flame = { name: "PREFAB_PARTICLE", vals: [["prefabName", solid ? "fx_exhaustFlame_yellow" : big ? "fx_exhaustFlame_blue" : "fx_exhaustFlame_blue_small"], ["transformName", at], ["emission", "0.0 0.0"], ["emission", "0.05 0.0"], ["emission", "0.075 0.25"], ["emission", "1.0 1.25"], ["speed", "0.0 0.25"], ["speed", "1.0 1.0"], ["localOffset", "0, 0, 1"], ["localRotation", "1, 0, 0, -90"]], nodes: [] };
    const group = effects.nodes.find((n) => n.name === (running || name));
    if (group) group.nodes.push(flame);
    else {
      effects.nodes.push({ name: running || name, vals: [], nodes: [{ name: "AUDIO", vals: [["channel", "Ship"], ["clip", big ? "sound_rocket_hard" : "sound_rocket_spurts"], ["volume", "0.0 0.0"], ["volume", "1.0 1.0"], ["pitch", "0.0 0.2"], ["pitch", "1.0 1.0"], ["loop", "true"]], nodes: [] }, flame] });
      if (!running) engine.vals.push(["runningEffectName", name]);
    }
    setValue(engine, "name", "ModuleEnginesFX");
  }
  // Fuels nobody defines. An engine that burns one stops the game from loading.
  const unknownFuel = (part, world) => part.nodes.filter((m) => m.name === "MODULE" && /^Module(Engines|RCS)/.test(MM.value(m, "name") || "")).flatMap((m) => [MM.value(m, "resourceName"), ...m.nodes.filter((p) => p.name === "PROPELLANT").map((p) => MM.value(p, "name"))]).find((name) => name && !world.fuels.has(name));

  // An intake or a converter for something nobody defines stops the loading too.
  function knownFuels(part, world) {
    const named = (n) => n.vals.find(([k]) => /^(resourceName|ablativeResource)$/i.test(k)) || (/RESOURCE$/.test(n.name) && n.vals.find(([k]) => k === "name"));
    const known = (n) => {
      const v = named(n);
      if (!v || !v[1] || world.fuels.has(v[1])) return true;
      const right = [...world.fuels.keys()].find((f) => f.toLowerCase() === v[1].toLowerCase());
      if (right) v[1] = right;
      return !!right;
    };
    part.nodes = part.nodes.filter((m) => {
      const name = m.name === "MODULE" ? MM.value(m, "name") || "" : "";
      if (!/^Module/.test(name) || /^Module(Engines|RCS)/.test(name)) return true;
      const before = m.nodes.length;
      m.nodes = m.nodes.filter(known);
      return known(m) && (m.nodes.length === before || !/Converter|Generator/.test(name));
    });
  }

  const ENGINE_TYPES = /^(Generic|SolidBooster|LiquidFuel|Piston|Turbine|ScramJet|Electric|Nuclear|MonoProp)$/;
  // Returns the names of the pieces that the part's normal look leaves out.
  function useStandIns(part, world) {
    stockEffects(part);
    knownFuels(part, world);
    // An engine with a made-up type never finishes loading, so it would not start.
    for (const m of part.nodes) if (isEngine(m)) for (const v of m.vals) if (v[0] === "EngineType" && !ENGINE_TYPES.test(v[1].trim()))
      v[1] = /^mono/i.test(v[1]) ? "MonoProp" : /^elec/i.test(v[1]) ? "Electric" : /^solid/i.test(v[1]) ? "SolidBooster" : "Generic";
    part.nodes = part.nodes.filter((r) => r.name !== "RESOURCE" || world.fuels.has(MM.value(r, "name")));
    for (const m of part.nodes) if (m.name === "MODULE") { const name = m.vals.find((v) => v[0] === "name"); if (name && RENAMED[name[1]] && !pluginClasses.has(name[1])) name[1] = RENAMED[name[1]]; }
    const hidden = new Set([...(partVariants(part, world) || []), ...listSwitches(part, world)]);
    part.nodes = part.nodes.filter((m) => m.name !== "MODULE" || !FUEL_SWITCHES.has(MM.value(m, "name")) || pluginClasses.has(MM.value(m, "name")));
    if (part.extraCost) setValue(part, "cost", round(number(MM.value(part, "cost")) + part.extraCost));
    delete part.extraCost;
    return hidden;
  }

  // The part's drag shape, for the game to use as it is.
  function addDrag(part, hidden, modelOf, chute) {
    // Some mods bring drag shapes of their own. The game skips broken ones.
    part.nodes = part.nodes.filter((c) => c.name !== "DRAG_CUBE" || c.vals.every(([k, v]) => k !== "cube" || (v.split(",").length === 25 && v.split(",").slice(1).every((x) => Number.isFinite(parseFloat(x))))));
    if (part.nodes.some((c) => c.name === "DRAG_CUBE")) return false;
    const scale = number(MM.value(part, "rescaleFactor"), 1.25), list = (c, key, other) => { const v = (MM.value(c, key) || "").split(",").map(parseFloat); return v.length >= 3 && v.every(Number.isFinite) ? v.slice(0, 3) : other; };
    const pieces = [];
    for (const c of part.nodes.filter((c) => c.name === "MODEL")) {
      const model = modelOf((MM.value(c, "model") || "").replace(/\\/g, "/"));
      if (!model) return false;
      pieces.push({ model, place: placed(turnOf(list(c, "rotation", [0, 0, 0])), list(c, "position", [0, 0, 0]).map((x) => x * scale), list(c, "scale", [1, 1, 1]).map((x) => x * scale)) });
    }
    if (!pieces.length && part.ownModel) { const model = modelOf(part.ownModel), s = scale * number(MM.value(part, "scale"), 1); if (model) pieces.push({ model, place: placed([0, 0, 0, 1], [0, 0, 0], [s, s, s]) }); }
    const shape = pieces.length && measureDrag(pieces, hidden);
    if (!shape) return false;
    const n = (x) => String(+x.toPrecision(4)), cube = (name) => `${name}, ` + [...shape.sides.map((s) => [s.area, s.blunt, s.deep].map(n).join(",")), shape.middle.map(n).join(","), shape.size.map(n).join(",")].join(", ");
    const packed = part.nodes.some((c) => isModule(c, "ModuleParachute"));
    part.nodes.push({ name: "DRAG_CUBE", vals: packed ? [["cube", cube("PACKED")], ...chute.map((line) => ["cube", line])] : [["cube", cube("Default")]], nodes: [] });
    return true;
  }
