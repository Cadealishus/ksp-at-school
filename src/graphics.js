  // ---------------------------------------------------------------------------
  // Graphics settings (F7 in the game)
  // ---------------------------------------------------------------------------
  const GRAPHICS = { clouds: "low", flames: "on", scorch: "on", menu: "on" };
  try { Object.assign(GRAPHICS, JSON.parse(localStorage.getItem("kspwebGraphics") || "{}")); } catch (_) { /* unreadable settings: use the normal ones */ }
  if (GRAPHICS.clouds !== "off" && !CLOUD_LEVELS[GRAPHICS.clouds]) GRAPHICS.clouds = "low";
  function setGraphics(name, value) {
    GRAPHICS[name] = value;
    try { localStorage.setItem("kspwebGraphics", JSON.stringify(GRAPHICS)); } catch (_) { /* works until the page is reloaded */ }
    if (name === "clouds") Clouds.level = value;
    if (name === "flames") Flames.level = value;
    if (name === "scorch") Flames.scorch = value === "on";
    if (name === "menu") Space.on = value === "on";
  }
  function startGraphics() {
    Clouds.level = GRAPHICS.clouds;
    Flames.level = GRAPHICS.flames;
    Flames.scorch = GRAPHICS.scorch === "on";
    Space.on = GRAPHICS.menu === "on";
    Frame.add(Clouds, Space, Flames);
    Frame.start(gameContext);
    try {
      if (localStorage.getItem("kspwebGraphicsHint") === "2") return;
      localStorage.setItem("kspwebGraphicsHint", "2");
      note("New: 3D clouds, re-entry flames and a main menu with real air and northern lights! If the game feels slow, press F7 to turn them down.", 15);
    } catch (_) { /* a private window can't remember it, so don't nag */ }
  }

  let graphicsWindow = null;
  function toggleGraphics() {
    if (graphicsWindow) { graphicsWindow.remove(); graphicsWindow = null; return; }
    const choice = (name, options) => {
      const select = el("select", { onchange: () => setGraphics(name, select.value) }, ...options.map(([value, label]) => el("option", { value, textContent: label, selected: GRAPHICS[name] === value })));
      return select;
    };
    const speed = el("p", { className: "kw-status" });
    const win = el("div", { id: "kspwebGraphics" }, el("h2", { textContent: "Graphics" }),
      el("label", {}, "3D clouds on Kerbin", choice("clouds", [["off", "Off"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["ultra", "Ultra"]])),
      el("label", {}, "Re-entry effects (Firefly)", choice("flames", [["off", "Off"], ["low", "Low"], ["on", "High"]])),
      el("label", {}, "Scorch marks after re-entry", choice("scorch", [["on", "On"], ["off", "Off"]])),
      el("label", {}, "Main menu with air, aurora and glow", choice("menu", [["on", "On"], ["off", "Off"]])),
      speed,
      el("p", { className: "kw-small", textContent: "Pick the highest setting that still feels smooth. Changes work right away." }),
      el("div", { className: "kw-buttons" }, el("button", { textContent: "Close (F7)", onclick: toggleGraphics })));
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-label", "Graphics");
    dressWindow(win, "F7");
    document.body.append(win);
    graphicsWindow = win;
    win.querySelector("select").focus();
    let frames = 0, since = performance.now();
    const count = (now) => {
      if (graphicsWindow !== win) return;
      frames++;
      if (now - since > 1000) { speed.textContent = Math.round(frames * 1000 / (now - since)) + " fps"; frames = 0; since = now; }
      requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
  }
  window.addEventListener("keydown", (e) => {
    if (e.key !== "F7" || !gameModule || e.repeat) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toggleGraphics();
  }, true);
