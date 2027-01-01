  // ---------------------------------------------------------------------------
  // Graphics settings (Tab or F7 in the game, or the button in the launcher)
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
    if (graphicsWindow) toggleGraphics(); // left open in the launcher
    Clouds.level = GRAPHICS.clouds;
    Flames.level = GRAPHICS.flames;
    Flames.scorch = GRAPHICS.scorch === "on";
    Space.on = GRAPHICS.menu === "on";
    Frame.add(Clouds, Space, Flames);
    Frame.start(gameContext);
    try {
      if (localStorage.getItem("kspwebGraphicsHint") === "3") return;
      localStorage.setItem("kspwebGraphicsHint", "3");
      note("New: 3D clouds, re-entry flames and a main menu with real air and northern lights! Press Tab to turn them up or down.", 15);
    } catch (_) { /* a private window can't remember it, so don't nag */ }
  }

  let graphicsWindow = null, openedWithTab = false;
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
      gameModule ? speed : "",
      el("p", { className: "kw-small", textContent: gameModule ? "Pick the highest setting that still feels smooth. Changes work right away." : "In the game, press Tab to open this again." }),
      el("div", { className: "kw-buttons" }, el("button", { textContent: gameModule ? "Close (Tab)" : "Close", onclick: toggleGraphics })));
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
  // The game uses Tab itself on the map and in the tracking station, to go to the next planet.
  function mapIsOpen() {
    try {
      const logic = Game.cls("HighLogic");
      return Game.i32(logic.statics() + logic.offset("LoadedScene")) === 8 || !!(Game.cls("MapView").method("get_MapIsEnabled", 0)() & 255);
    } catch (_) { return false; } // still loading
  }
  window.addEventListener("keydown", (e) => {
    if (!gameModule || (e.key !== "F7" && e.key !== "Tab")) return;
    if (e.key === "Tab") {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      // Opened with F7, Tab goes from one setting to the next, as in any window.
      if (graphicsWindow && !openedWithTab && graphicsWindow.contains(e.target)) e.stopImmediatePropagation();
      if (graphicsWindow ? !openedWithTab : isTextInput(e.target) || e.target.closest?.(".kspwebWindow, #kspwebMods") || mapIsOpen()) return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    openedWithTab = e.key === "Tab";
    toggleGraphics();
  }, true);

  function addGraphicsButton() {
    const after = document.getElementById("tbMyMods") || document.getElementById("tbFwd");
    if (!after || document.getElementById("tbGraphics")) return;
    const button = el("button", { className: "tool", id: "tbGraphics", title: "Clouds, re-entry effects and the main menu", onclick: toggleGraphics });
    button.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.5 8.5z" fill="#8ec5ee" stroke="#333"/></svg><span class="tool-label">Graphics</span>';
    after.after(button);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addGraphicsButton);
  else addGraphicsButton();
