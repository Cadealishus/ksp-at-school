  // --- the F8 window
  const POWERS = [["Real life (good luck)", 1], ["Strong", 1e14], ["Silly", 1e15], ["Ludicrous", 1e16]];
  const distanceText = (m) => (Math.abs(m) >= 1e9 ? (m / 1e9).toFixed(2) + " million km" : Math.round(m / 1000).toLocaleString("en") + " km");
  const speedText = (v) => (v >= 1 ? v.toFixed(1) + " m/s" : v >= 0.001 ? (v * 1000).toFixed(1) + " mm/s" : v > 0 ? v.toExponential(1) + " m/s" : "0 m/s");
  function timeText(s) {
    const days = s / 21600; // Kerbin days
    return days >= 852 ? (days / 426).toFixed(1) + " years" : days >= 2 ? days.toFixed(1) + " days" : s >= 5400 ? (s / 3600).toFixed(1) + " hours" : Math.max(1, Math.round(s / 60)) + " min";
  }

  // The look of the windows in the game. They keep clicks and keys away from it.
  function dressWindow(win, key) {
    win.classList.add("kspwebWindow");
    for (const type of ["mousedown", "mouseup", "click", "wheel", "keydown", "keyup", "keypress"]) win.addEventListener(type, (e) => { if (e.key !== key) e.stopPropagation(); });
    win.append(el("style", { textContent: `
      .kspwebWindow { position: fixed; top: 60px; left: 60px; z-index: 3000; width: 310px; max-width: calc(100vw - 32px); max-height: calc(100vh - 80px); overflow: auto; box-sizing: border-box; padding: 16px; background: rgba(38,38,44,.96); color: #ececec; border: 1px solid #55555f; border-radius: 6px; font: 14px/1.4 "Segoe UI", system-ui, sans-serif; }
      .kspwebWindow h2 { margin: 0 0 6px; font-size: 18px; color: #ffb400; } .kspwebWindow p { margin: 0 0 10px; font-size: 14px; } .kspwebWindow label { display: block; margin: 10px 0; }
      .kspwebWindow select, .kspwebWindow input[type=range] { display: block; width: 100%; margin: 4px 0 0; accent-color: #ffb400; } .kspwebWindow select { padding: 6px; font-size: 14px; background: #1c1c21; color: #fff; border: 1px solid #55555f; border-radius: 4px; }
      .kspwebWindow .kw-check { display: flex; align-items: center; gap: 8px; } .kspwebWindow input[type=checkbox] { width: 16px; height: 16px; margin: 0; accent-color: #ffb400; }
      .kspwebWindow dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; margin: 10px 0; } .kspwebWindow dt { color: #b9b9c2; } .kspwebWindow dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
      .kspwebWindow button { min-height: 34px; padding: 4px 12px; font-size: 14px; background: #3d3d47; color: #fff; border: 1px solid #6c6c78; border-radius: 4px; cursor: pointer; } .kspwebWindow .kw-main { width: 100%; background: #ffb400; border-color: #ffb400; color: #1c1c21; font-weight: 600; } .kspwebWindow .kw-main[aria-pressed=true] { background: #e5532d; border-color: #e5532d; color: #fff; }
      .kspwebWindow button:disabled { opacity: .5; } .kspwebWindow .kw-buttons { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; } .kspwebWindow summary { cursor: pointer; }
      .kspwebWindow .kw-small { font-size: 13px; color: #b9b9c2; margin: 0; } .kspwebWindow .kw-status { margin: 8px 0; color: #ffd257; } .kspwebWindow .kw-status:empty { display: none; }` }));
  }

  let planetWindow = null, planetLoop = 0;
  function crashNow(hit) {
    const { b } = hit, ship = PlanetMover.ship(), onIt = ship && ship.body === b.body && (ship.landed || ship.height < 50000);
    try { cls3("TimeWarp", "SetRate")(0, 1, 0); } catch (_) { /* no time warp to stop */ }
    PlanetMover.setPushing(false);
    Boom.start({ scaledBody: Game.u32(Game.at(b.body, "scaledBody")), radius: b.radius, into: hit.into, intoRadius: hit.intoRadius, from: PlanetMover.vec.swap(hit.from) });
    if (onIt) PlanetMover.blowUpShip(ship.vessel);
    PlanetMover.show(b, false);
    log(b.name, "hit", hit.intoName);
    note(b.name + " hit " + hit.intoName + "!" + (onIt ? " Your ship was on it." : "") + " Press F8 to bring it back.", 12);
    if (planetWindow) planetWindow.refresh();
  }
  const cls3 = (name, method) => Game.cls(name).method(method, 3);

  // Pushing and crashes work with the window closed too, once something has moved.
  function runPlanets() {
    if (planetLoop) return;
    let count = 0, errors = 0;
    planetLoop = setInterval(() => {
      try {
        if (PlanetMover.pushing) { PlanetMover.step(); PlanetMover.holdShip(); }
        const hit = PlanetMover.findCrash();
        if (hit) crashNow(hit);
        if (planetWindow && ++count % 6 === 0) planetWindow.refresh();
        errors = 0;
      } catch (error) {
        if (++errors < 20) return; // happens for a moment while a scene loads
        clearInterval(planetLoop);
        planetLoop = 0;
        console.error("[KSPWeb Fixes] planet mover:", error);
        note("The planet mover stopped: " + error.message + ".");
      }
    }, 50);
  }

  function togglePlanets() {
    if (planetWindow) { planetWindow.remove(); planetWindow = null; return; }
    let all;
    try { all = PlanetMover.bodies(); } catch (error) { console.error("[KSPWeb Fixes] planet mover:", error); return note("The planet mover doesn't work here: " + error.message + "."); }
    if (!all.length) return note("Load a save first, then press F8.");
    const ship = PlanetMover.ship(), under = ship && all.find((b) => b.body === ship.body);
    let name = under ? under.name : "Mun";
    const pick = () => PlanetMover.bodies().find((b) => b.name === name);
    const say = (words) => { status.textContent = words; };
    const guard = (work) => () => { try { work(); refresh(); } catch (error) { say("That did not work: " + error.message + "."); } };

    const status = el("p", { className: "kw-status" }), facts = el("dl"), pushed = el("p", { className: "kw-status" });
    status.setAttribute("role", "status");
    const select = el("select", { onchange: guard(() => { name = select.value; say(""); }) }, ...all.map((b) => el("option", { value: b.name, textContent: b.name, selected: b.name === name })));
    const power = el("select", { onchange: () => { PlanetMover.power = +power.value; } }, ...POWERS.map(([label, value]) => el("option", { value, textContent: label, selected: PlanetMover.power === value })));
    const hold = el("input", { type: "checkbox", checked: PlanetMover.hold, onchange: () => { PlanetMover.hold = hold.checked; } });
    const push = el("button", { className: "kw-main", onclick: guard(() => {
      PlanetMover.setPushing(!PlanetMover.pushing);
      const s = PlanetMover.ship(), b = s && PlanetMover.bodies().find((x) => x.body === s.body);
      if (b) select.value = name = b.name;
    }) });
    const size = el("input", { type: "range", min: -3, max: 1.5, step: 0.01 }), shape = el("input", { type: "range", min: 0, max: 0.95, step: 0.01 });
    size.oninput = shape.oninput = guard(() => { const b = pick(); PlanetMover.reshape(b, b.start.semiMajorAxis * 2 ** size.value, +shape.value); });
    const drop = el("button", { onclick: guard(() => {
      const b = pick(), e = PlanetMover.elements(b.orbit), far = e.semiMajorAxis * (1 + e.eccentricity), low = b.parentRadius * 0.3;
      PlanetMover.reshape(b, (far + low) / 2, (far - low) / (far + low));
      say(b.name + " is falling. Speed up time to watch it arrive.");
    }) });
    const back = el("button", { onclick: guard(() => { const b = pick(); if (PlanetMover.gone.has(b.body)) PlanetMover.show(b, true); else PlanetMover.back(b); say(b.name + " is back where it belongs."); }) });

    function refresh() {
      const b = pick(), lost = PlanetMover.gone.has(b.body), e = PlanetMover.elements(b.orbit), last = PlanetMover.last;
      const near = e.semiMajorAxis * (1 - e.eccentricity) - b.parentRadius - b.radius, far = e.semiMajorAxis * (1 + e.eccentricity) - b.parentRadius - b.radius;
      const hits = !lost && near < 0 ? PlanetMover.crashIn(b) : null, period = Game.f64(Game.at(b.orbit, "period"));
      const rows = lost ? [["Status", "in pieces"]] : [["Closest to " + b.parentName, near > 0 ? distanceText(near) : "hits it"], ["Farthest", e.eccentricity < 1 ? distanceText(far) : "leaves"], hits ? ["Crash in", timeText(hits)] : ["One orbit takes", Number.isFinite(period) && period > 0 ? timeText(period) : "no way back"]];
      if (PlanetMover.pushing) rows.push(["Engine force", Math.round(last.force / 1000).toLocaleString("en") + " kN"], ["Pushed so far", speedText(last.change)]);
      facts.replaceChildren(...rows.flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", { textContent: v })]));
      push.textContent = PlanetMover.pushing ? "Stop pushing" : "Push with my engines";
      push.setAttribute("aria-pressed", PlanetMover.pushing);
      pushed.textContent = PlanetMover.pushing ? last.why || "" : "";
      for (const x of [size, shape, drop]) x.disabled = lost;
      if (document.activeElement !== size) size.value = Math.log2(Math.abs(e.semiMajorAxis) / b.start.semiMajorAxis);
      if (document.activeElement !== shape) shape.value = e.eccentricity;
      drop.textContent = "Drop it on " + b.parentName;
      back.textContent = lost ? "Rebuild " + b.name : "Put it back";
    }

    const win = el("div", { id: "kspwebPlanets" }, el("h2", { textContent: "Planet mover" }),
      el("p", { textContent: "Land on a planet or moon, point an engine at the ground, and fire." }),
      push, pushed,
      el("label", {}, "Engine power", power), el("label", { className: "kw-check" }, hold, "Hold my ship still"),
      el("label", {}, "Planet or moon", select), facts, status,
      el("details", {}, el("summary", { textContent: "Move it without engines" }), el("label", {}, "Distance", size), el("label", {}, "Squash the orbit", shape), el("div", { className: "kw-buttons" }, drop)),
      el("div", { className: "kw-buttons" }, back, el("button", { textContent: "Close (F8)", onclick: togglePlanets })),
      el("p", { className: "kw-small", textContent: "Everything is back to normal after you reload the page. Save before you break things. Based on Celestial Body Mover by Clayel." }));
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-label", "Planet mover");
    dressWindow(win, "F8");
    win.refresh = refresh;
    document.body.append(win);
    planetWindow = win;
    guard(() => {})();
    push.focus();
    runPlanets();
  }
  window.addEventListener("keydown", (e) => {
    if (e.key !== "F8" || !gameModule || e.repeat) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    togglePlanets();
  }, true);
