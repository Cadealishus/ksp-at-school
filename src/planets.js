  // ---------------------------------------------------------------------------
  // Planet mover (F8 in the game)
  //
  // Land on a planet or moon, aim an engine at the ground and push the whole world.
  // The rules for thrust and crashes are ported from Celestial Body Mover by Clayel
  // (MIT license, https://github.com/Clayell/CelestialBodyMover). The original is a
  // C# plugin. This works with plugins switched off, and calls the same functions of
  // the game from JavaScript. The original license:
  //
  // MIT License
  //
  // Copyright (c) 2023, Martin Reverda (Nazfib) for TWP2 Renderer
  //
  // Copyright (c) 2026 Clayel
  //
  // Permission is hereby granted, free of charge, to any person obtaining a copy
  // of this software and associated documentation files (the "Software"), to deal
  // in the Software without restriction, including without limitation the rights
  // to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  // copies of the Software, and to permit persons to whom the Software is
  // furnished to do so, subject to the following conditions:
  //
  // The above copyright notice and this permission notice shall be included in all
  // copies or substantial portions of the Software.
  //
  // THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  // IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  // FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  // AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  // LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  // OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  // SOFTWARE.
  // ---------------------------------------------------------------------------
  const PlanetMover = (() => {
    const { cls, at, u32, i32, u8, f32, f64, setU32, setF32, setF64, stringOf, list, vec, withStack } = Game;
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.sqrt(dot(a, a));
    const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), times = (a, k) => a.map((v) => v * k);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const swap = ([x, y, z]) => [x, z, y]; // orbits are kept with y and z the other way round
    const putVec = (p, v) => v.forEach((n, i) => setF64(p + i * 8, n));
    const time = () => cls("Planetarium").method("GetUniversalTime", 0)();
    const flight = () => u32(cls("FlightGlobals").statics() + cls("FlightGlobals").offset("_fetch"));

    const start = new Map(); // body -> its normal orbit and reach
    let power = 1e15, pushing = false, last = { force: 0, change: 0 };

    // Every planet and moon that has an orbit.
    function bodies() {
      const globals = flight();
      if (!globals) return [];
      return list(u32(at(globals, "bodies"))).map((body) => {
        const driver = u32(at(body, "orbitDriver")), orbit = driver && u32(at(driver, "orbit"));
        return { body, orbit, name: stringOf(u32(at(body, "bodyName"))), radius: f64(at(body, "Radius")), mass: f64(at(body, "Mass")) };
      }).filter((b) => b.orbit && u32(at(b.orbit, "referenceBody"))).map((b) => {
        b.parent = u32(at(b.orbit, "referenceBody"));
        b.parentName = stringOf(u32(at(b.parent, "bodyName")));
        b.parentRadius = f64(at(b.parent, "Radius"));
        if (!start.has(b.body)) start.set(b.body, { ...elements(b.orbit), reach: f64(at(b.body, "sphereOfInfluence")), parent: b.parent });
        b.start = start.get(b.body);
        return b;
      });
    }
    const PARTS = ["inclination", "eccentricity", "semiMajorAxis", "LAN", "argumentOfPeriapsis", "meanAnomalyAtEpoch", "epoch"];
    const elements = (orbit) => Object.fromEntries(PARTS.map((k) => [k, f64(at(orbit, k))]));

    function setOrbit(b, e) {
      if (!PARTS.every((k) => Number.isFinite(e[k]))) throw new Error("that orbit is impossible");
      cls("Orbit").method("SetOrbit", 8)(b.orbit, ...PARTS.map((k) => e[k]), b.parent);
      fitReach(b);
    }
    // Changes size and shape but leaves the planet where it is along its orbit.
    function reshape(b, sma, ecc) {
      const now = time(), old = elements(b.orbit), mu = f64(at(b.parent, "gravParameter")), rate = (a) => Math.sqrt(mu / a ** 3);
      const angle = old.meanAnomalyAtEpoch + rate(old.semiMajorAxis) * (now - old.epoch);
      setOrbit(b, { ...old, semiMajorAxis: sma, eccentricity: ecc, meanAnomalyAtEpoch: angle % (2 * Math.PI), epoch: now });
      moved.add(b.body);
    }
    // A moon that comes close must not pull ships off the launch pad, so its gravity
    // reaches less far. This is the same rule the game uses.
    function fitReach(b) {
      const e = elements(b.orbit), closest = Math.max(0, e.semiMajorAxis * (1 - e.eccentricity));
      setF64(at(b.body, "sphereOfInfluence"), Math.max(Math.min(1, closest / b.start.semiMajorAxis) * b.start.reach, b.radius * 1.1));
    }
    const back = (b) => { setOrbit(b, b.start); moved.delete(b.body); };

    // Where the body is and how fast it goes, seen from its parent.
    const motion = (b, now) => withStack((room) => {
      const read = (name) => { const out = room(24); cls("Orbit").method(name, 1)(out, b.orbit, now); return vec(out); };
      return { pos: read("getRelativePositionAtUT"), vel: read("getOrbitalVelocityAtUT") };
    });
    function push(b, change) {
      const now = time(), { pos, vel } = motion(b, now);
      withStack((room) => {
        const p = room(24), v = room(24);
        putVec(p, pos); putVec(v, add(vel, change));
        cls("Orbit").method("UpdateFromStateVectors", 4)(b.orbit, p, v, b.parent, now);
      });
      fitReach(b);
    }

    // The ship you fly: total thrust in newtons, and whether it can push.
    function ship() {
      const globals = flight(), vessel = globals && u32(at(globals, "activeVessel"));
      if (!vessel || !u32(vessel + 8)) return null;
      const driver = u32(at(vessel, "orbitDriver")), orbit = driver && u32(at(driver, "orbit")), body = orbit && u32(at(orbit, "referenceBody"));
      if (!body) return null;
      return { vessel, body, landed: !!(u8(at(vessel, "Landed")) || u8(at(vessel, "Splashed"))), height: f32(at(vessel, "heightFromTerrain")), up: null };
    }
    function thrustOf(vessel) {
      let total = [0, 0, 0];
      const engine = cls("ModuleEngines"), transform = cls("Transform", "UnityEngine");
      withStack((room) => {
        const out = room(12);
        for (const part of list(u32(at(vessel, "parts")))) for (const module of list(u32(at(u32(at(part, "modules")), "modules")))) {
          if (!engine.isOf(module)) continue;
          const force = f32(at(module, "finalThrust"));
          if (!(force > 0)) continue;
          const nozzles = list(u32(at(module, "thrustTransforms"))), shares = u32(at(module, "thrustTransformMultipliers"));
          nozzles.forEach((nozzle, i) => {
            transform.method("get_forward", 0)(out, nozzle); // points where the exhaust goes
            const share = shares && i < i32(at(shares, "_size")) ? f32(u32(at(shares, "_items")) + 16 + i * 4) : 1 / nozzles.length;
            total = add(total, [f32(out), f32(out + 4), f32(out + 8)], -force * share * 1000);
          });
        }
      });
      return total;
    }

    // Runs many times a second while pushing is on.
    let clock = 0;
    function step() {
      const now = time(), dt = now - clock;
      clock = now;
      last = { force: 0, change: last.change, why: "" };
      if (!(dt > 0) || dt > 5) return;
      const s = ship();
      if (!s) { last.why = "Fly a ship to push with."; return; }
      const b = bodies().find((x) => x.body === s.body);
      if (!b) { last.why = "The Sun can't be moved."; return; }
      if (!s.landed && s.height > 200) { last.why = "Land on " + b.name + " first, or hover close to the ground."; return; }
      const thrust = thrustOf(s.vessel), force = len(thrust);
      if (force < 1) { last.why = "Now fire an engine that points at the ground."; return; }
      const fromShip = sub(vec(at(b.body, "_position")), vec(at(s.vessel, "CoMD"))), away = times(fromShip, 1 / len(fromShip));
      // Either the exhaust hits the ground, or the ship leans on it nose down. Both push the planet away from the ship.
      let line = times(thrust, 1 / force), aim = dot(line, away);
      if (aim < 0) { line = times(line, -1); aim = -aim; }
      if (aim < 0.1) { last.why = "Tilt your engine more towards the ground."; return; }
      const change = times(line, ((force * aim) / b.mass) * power * dt);
      push(b, swap(change));
      moved.add(b.body);
      last = { force: force * aim, change: last.change + len(change), body: b, why: "" };
    }
    function setPushing(on) { pushing = on; clock = time(); held = null; last = { force: 0, change: 0, why: "" }; }

    // Keeps the ship where it is on the ground, or a strong engine would just fly off.
    let hold = true, held = null;
    function holdShip() {
      const s = pushing && hold && ship();
      if (!s || (!s.landed && s.height > 200) || u8(at(s.vessel, "packed"))) { held = null; return; }
      if (!held || held.vessel !== s.vessel || held.body !== s.body) {
        held = { vessel: s.vessel, body: s.body, place: ["latitude", "longitude", "altitude"].map((k) => f64(at(s.vessel, k))) };
      }
      withStack((room) => {
        const spot = room(24), still = room(24);
        cls("CelestialBody").method("GetWorldSurfacePosition", 3)(spot, s.body, ...held.place);
        putVec(still, [0, 0, 0]);
        cls("Vessel").method("SetWorldVelocity", 1)(s.vessel, still);
        cls("Vessel").method("SetPosition", 2)(s.vessel, spot, 1);
      });
    }

    // Planets that were moved can hit something. Looks back over the time that
    // passed, because with time warp a lot can happen between two looks.
    const moved = new Set(), gone = new Set();
    let looked = 0;
    function findCrash() {
      const now = time(), from = looked;
      looked = now;
      if (!moved.size || !(now > from)) return null;
      const all = bodies().filter((b) => !gone.has(b.body));
      for (const b of all) {
        if (!moved.has(b.body)) continue;
        const e = elements(b.orbit), low = Math.abs(e.semiMajorAxis) * Math.abs(1 - e.eccentricity);
        const others = all.filter((o) => o !== b && o.parent === b.parent && (moved.has(o.body) ? o.body < b.body : true));
        const steps = Math.min(400, Math.max(1, Math.ceil((now - from) / 5)));
        for (let i = 1; i <= steps; i++) {
          const t = from + ((now - from) * i) / steps, pos = motion(b, t).pos;
          if (low < b.radius + b.parentRadius && len(pos) < b.radius + b.parentRadius) return { b, time: t, into: b.parent, intoName: b.parentName, intoRadius: b.parentRadius, from: times(pos, 1 / len(pos)) };
          for (const o of others) {
            const gap = sub(pos, motion(o, t).pos), d = len(gap);
            if (d < b.radius + o.radius) return { b, time: t, into: o.body, intoName: o.name, intoRadius: o.radius, from: times(gap, 1 / d), other: o };
          }
        }
      }
      return null;
    }
    // Seconds until it hits its parent, or null.
    function crashIn(b) {
      const e = elements(b.orbit), reach = b.radius + b.parentRadius, now = time(), period = f64(at(b.orbit, "period"));
      if (e.semiMajorAxis * (1 - e.eccentricity) > reach || !(period > 0) || !Number.isFinite(period)) return null;
      for (let i = 1; i <= 2000; i++) if (len(motion(b, now + (period * i) / 2000).pos) < reach) return (period * i) / 2000;
      return null;
    }

    // Takes a planet out of the game (or back in): its picture, its orbit line and its gravity.
    function show(b, visible) {
      const driver = u32(at(b.body, "orbitDriver")), line = u32(at(driver, "Renderer")), saved = b.start;
      cls("GameObject", "UnityEngine").method("SetActive", 1)(u32(at(b.body, "scaledBody")), visible ? 1 : 0);
      if (line) for (const k of ["drawMode", "drawIcons"]) {
        if (saved[k] === undefined) saved[k] = u32(at(line, k));
        setU32(at(line, k), visible ? saved[k] : 0);
      }
      if (visible) { gone.delete(b.body); back(b); }
      else { gone.add(b.body); back(b); setF64(at(b.body, "sphereOfInfluence"), 1); }
      moved.delete(b.body);
    }
    function blowUpShip(vessel) {
      cls("Vessel").method("MurderCrew", 0)(vessel);
      for (const part of list(u32(at(vessel, "parts"))).reverse()) cls("Part").method("explode", 0)(part);
    }

    return { bodies, elements, reshape, back, push, motion, ship, thrustOf, step, setPushing, holdShip, findCrash, crashIn, show, blowUpShip, gone, moved, time, vec: { dot, len, sub, add, times, cross, swap },
      get hold() { return hold; }, set hold(v) { hold = v; held = null; },
      get pushing() { return pushing; }, get power() { return power; }, set power(v) { power = v; }, get last() { return last; } };
  })();
