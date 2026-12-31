// ==UserScript==
// @name         KSPWeb Fixes
// @namespace    kspweb-fixes
// @version      0.4.0
// @description  Bug fixes for KSPWeb: double fuel, missing drag, white VAB, invisible water, right-click menus, F5 quicksave, typing in text boxes, mod toggles.
// @match        https://ksp.ishotupa.school/*
// @run-at       document-start
// @inject-into  page
// @noframes
// @grant        none
// ==/UserScript==

(function () {
  "use strict";

  const log = (...a) => console.log("[KSPWeb Fixes]", ...a);
  const canvas = () => document.getElementById("unityCanvas");
  const gameRunning = () => {
    const box = document.getElementById("unityContainer");
    return !!box && box.style.display === "block";
  };

  // A short note on the page, so you can tell whether the fixes are on.
  function note(text) {
    const show = () => {
      const old = document.getElementById("kspwebFixesNote");
      if (old) old.remove();
      const el = document.createElement("div");
      el.id = "kspwebFixesNote";
      el.setAttribute("role", "status");
      el.textContent = text;
      el.style.cssText = "position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:2147483647;" +
        "max-width:90vw;padding:12px 18px;border-radius:4px;background:#e3b11c;color:#202326;" +
        "font:600 16px/1.35 system-ui,sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.4);pointer-events:none";
      document.body.append(el);
      setTimeout(() => el.remove(), 6000);
    };
    if (document.body) show();
    else document.addEventListener("DOMContentLoaded", show);
  }

  // This can start from Tampermonkey, from the bookmark, or from both. It must
  // only run once, and it must be here before the game starts loading.
  if (window.__kspwebFixes) return note("The fixes are already on.");
  if (window.createUnityInstance) return note("Too late for this run. Reload, then click the bookmark before you press Play.");
  window.__kspwebFixes = true;
  note("Fixes are on. Press Play.");

  // ---------------------------------------------------------------------------
  // Fix 1: mod toggles do nothing (every mod is always loaded)
  //
  // The launcher declares its own `var history = []`, which shadows
  // window.history. Its history.replaceState("?mods=...") call then throws, a
  // try/catch hides it, and the game never sees the mod list. That variable is
  // private, but it is an array, so giving arrays a replaceState that forwards
  // to the real one repairs the call.
  //
  // kOS always stays on: without it the game throws an error while loading the
  // main menu and none of the menu buttons work.
  // ---------------------------------------------------------------------------
  Object.defineProperty(Array.prototype, "replaceState", {
    configurable: true,
    enumerable: false,
    writable: true,
    value: function (state, title, url) {
      const target = new URL(url, location.href);
      const mods = (target.searchParams.get("mods") || "").split(",").filter((m) => m && m !== "none");
      if (!mods.includes("kos")) mods.push("kos");
      target.searchParams.set("mods", mods.join(","));
      window.history.replaceState(state, title, target.pathname + target.search);
      log("mod list passed to the game:", new URLSearchParams(location.search).get("mods"));
    },
  });

  // ---------------------------------------------------------------------------
  // Fix 2: browser shortcuts firing instead of game keys (F5 reloads the page)
  //
  // Only the browser's default action is cancelled. The event still reaches the
  // game. F11, F12 and copy/paste are left alone on purpose.
  // ---------------------------------------------------------------------------
  const GAME_KEYS = new Set([
    "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10",
    "Tab", "Space", "Backspace", "Slash", "Quote",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  ]);
  // Ctrl is throttle-down, so Ctrl + a flight key is easy to hit by accident.
  const CTRL_KEYS = new Set([
    "KeyS", "KeyD", "KeyA", "KeyE", "KeyR", "KeyF", "KeyG", "KeyH", "KeyJ",
    "KeyK", "KeyL", "KeyO", "KeyP", "KeyU", "KeyB", "KeyM", "KeyZ", "KeyY",
  ]);
  const isTextInput = (el) => !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

  window.addEventListener("keydown", (e) => {
    if (!gameRunning() || isTextInput(e.target)) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl ? !e.shiftKey && CTRL_KEYS.has(e.code) : GAME_KEYS.has(e.code)) e.preventDefault();
  }, true);

  // Browsers do not let a page block Ctrl+W, so ask before the tab closes.
  window.addEventListener("beforeunload", (e) => {
    if (!gameRunning()) return;
    e.preventDefault();
    e.returnValue = "";
  });

  // ---------------------------------------------------------------------------
  // Fix 3: cannot type in text boxes
  //
  // Clicking a text box makes the game ask for a keyboard, but it only opens at
  // the next touch, which a mouse never sends. Ctrl+click (Cmd+click on a Mac)
  // does the normal click and then taps the same spot, which opens a typing bar
  // at the bottom of the screen. Press Enter to confirm.
  // ---------------------------------------------------------------------------
  function sendTouch(type, x, y) {
    const target = canvas();
    const touch = {
      identifier: 1, target,
      clientX: x, clientY: y, pageX: x, pageY: y,
      screenX: x, screenY: y, force: 1, radiusX: 1, radiusY: 1, rotationAngle: 0,
    };
    const active = type === "touchend" ? [] : [touch];
    // A plain Event, because the Touch constructor is missing on some desktops.
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(e, {
      touches: { value: active },
      targetTouches: { value: active },
      changedTouches: { value: [touch] },
      ctrlKey: { value: false }, shiftKey: { value: false },
      altKey: { value: false }, metaKey: { value: false },
    });
    target.dispatchEvent(e);
  }

  // One tap is not always enough, so repeat until the typing bar shows up.
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const typingBarOpen = () => isTextInput(document.activeElement);
  let tapping = false;
  async function tap(x, y) {
    if (tapping) return;
    tapping = true;
    try {
      await wait(500); // let the game handle the click first
      for (let tries = 0; tries < 3 && !typingBarOpen(); tries++) {
        sendTouch("touchstart", x, y);
        await wait(300); // long enough to be seen at a low frame rate
        sendTouch("touchend", x, y);
        for (let i = 0; i < 10 && !typingBarOpen(); i++) await wait(100);
      }
    } finally {
      tapping = false;
    }
  }

  window.addEventListener("mouseup", (e) => {
    if (!gameRunning() || e.target !== canvas() || e.button !== 0) return;
    if (e.ctrlKey || e.metaKey) tap(e.clientX, e.clientY);
  }, true);

  // The game listens for keys on the whole window, so letters typed in the bar
  // would also steer menus. This runs before the game's own listener. Typing
  // still works, but Enter has to be handled here.
  const isTypingBar = (el) => isTextInput(el) && !el.closest("#ckan, #modalBg");
  for (const type of ["keydown", "keypress", "keyup"]) {
    window.addEventListener(type, (e) => {
      if (!gameRunning() || !isTypingBar(e.target)) return;
      e.stopImmediatePropagation();
      if (type === "keydown" && e.key === "Enter" && e.target.tagName === "INPUT") e.target.blur();
    }, true);
  }

  // When the typing bar closes, focus is left on the page and the game stops
  // hearing the keyboard. Hand it back.
  window.addEventListener("focusout", (e) => {
    if (!gameRunning() || !isTextInput(e.target)) return;
    setTimeout(() => {
      if (document.activeElement === document.body) canvas().focus();
    }, 350);
  }, true);

  // ---------------------------------------------------------------------------
  // Fix 5: right-clicking a part does not open its menu
  //
  // KSP ignores a right-click if the button seems to be held too long. At a low
  // frame rate a normal click already looks too long. So the press is held back
  // and delivered together with the release. If the mouse moves or the button
  // stays down, it is a camera drag and the press is delivered right away.
  // ---------------------------------------------------------------------------
  const RIGHT = 2, CLICK_MS = 400, DRAG_PX = 6;
  let press = null;
  function releasePress() {
    if (!press) return;
    const { event, timer } = press;
    press = null;
    clearTimeout(timer);
    const copy = new MouseEvent("mousedown", event);
    copy.fromPatch = true;
    canvas().dispatchEvent(copy);
  }
  window.addEventListener("mousedown", (e) => {
    if (e.fromPatch || e.button !== RIGHT || !gameRunning() || e.target !== canvas()) return;
    e.stopImmediatePropagation();
    press = { event: e, timer: setTimeout(releasePress, CLICK_MS) };
  }, true);
  window.addEventListener("mousemove", (e) => {
    if (press && Math.hypot(e.clientX - press.event.clientX, e.clientY - press.event.clientY) > DRAG_PX) releasePress();
  }, true);
  window.addEventListener("mouseup", (e) => { if (e.button === RIGHT) releasePress(); }, true);

  // ---------------------------------------------------------------------------
  // Fix 4: almost no atmospheric drag
  //
  // PartDatabase.cfg stores each part's drag shape: for 6 sides, the area, how
  // blunt it is, and its depth. The copy shipped with the port was generated by
  // a broken renderer: bluntness is 0.498 (mid-gray) everywhere and the areas
  // are wrong. DRAG_DATA holds area and bluntness measured from the part models.
  // Only shapes that still show the 0.498 signature are replaced, so this does
  // nothing once the port ships good data.
  // ---------------------------------------------------------------------------
  const DRAG_DATA = {"Aero/HeatShield/HeatShield0/HeatShield0":[[0.05868,0.4887,0.05868,0.4887,0.3827,0.9536,0.3827,0.9493,0.05868,0.4886,0.05868,0.4886]],"Aero/HeatShield/HeatShield1/HeatShield1":[[0.3244,0.4601,0.3244,0.4601,1.434,0.9565,1.434,0.9534,0.3244,0.4601,0.3244,0.4601],[0.183,0.4601,0.183,0.4601,1.269,0.9565,1.269,0.9534,0.183,0.4601,0.183,0.4601]],"Aero/HeatShield/HeatShield2/HeatShield2":[[1.187,0.474,1.187,0.474,5.317,0.9577,5.317,0.9551,1.187,0.474,1.187,0.474],[0.684,0.474,0.684,0.474,4.98,0.9577,4.98,0.9551,0.684,0.474,0.684,0.474]],"Aero/HeatShield/HeatShield3/HeatShield3":[[2.761,0.474,2.761,0.474,12.43,0.9577,12.43,0.9551,2.761,0.474,2.761,0.474],[1.508,0.474,1.508,0.474,10.98,0.9577,10.98,0.9551,1.508,0.474,1.508,0.474]],"Aero/InflatableHeatShield/HeatShield/InflatableHeatShield":[[17.17,0.4721,17.17,0.4721,60.31,0.7664,60.31,0.8611,16.14,0.4721,16.14,0.4721],[14.66,0.4813,14.66,0.4831,31.24,0.773,31.24,0.8877,18.29,0.4548,18.29,0.4537]],"Aero/aerodynamicNoseCone/aerodynamicNoseCone/noseCone":[[0.5569,0.6456,0.5569,0.6456,1.213,0.6169,1.213,0.9256,0.5568,0.6457,0.5568,0.6457]],"Aero/airIntakeRadialXM-G50/airIntakeRadialXM-G50/airScoop":[[1.098,0.7475,1.098,0.7475,2.087,0.9182,2.087,0.8308,0.7276,0.4347,0.7276,0.3785]],"Aero/airbrake/Airbrake/airbrake1":[[0.3796,0.5273,0.3796,0.5273,0.1069,0.3241,0.1069,0.4618,1.451,0.9117,1.451,0.9166],[0.5556,0.5951,0.5556,0.5951,1.351,0.8336,1.351,0.8578,0.7372,0.4518,0.7372,0.6309],[0.5603,0.586,0.5603,0.586,1.361,0.8259,1.361,0.8749,0.7346,0.5713,0.7346,0.4897]],"Aero/airlinerWings/ControlSurface/airlinerCtrlSrf":[[0.09252,0.7692,0.09252,0.7692,0.6225,0.6837,0.6225,0.1007,3.419,0.977,3.419,0.977],[0.1624,0.7694,0.1624,0.7694,1.899,0.4892,1.899,0.3465,3.4,0.9265,3.4,0.9625],[0.1624,0.7694,0.1624,0.7694,1.899,0.4892,1.899,0.3465,3.4,0.9625,3.4,0.9265]],"Aero/airlinerWings/MainWing/airlinerMainWing":[[4.026,0.7902,4.026,0.2768,4.728,0.5004,4.728,0.2802,28.96,0.9637,28.96,0.9637]],"Aero/airlinerWings/TailFin/airlinerTailFin":[[1.179,0.638,1.179,0.3825,1.633,0.4226,1.633,0.09413,15.66,0.975,15.66,0.975],[2.209,0.638,2.209,0.3825,3.078,0.4226,3.078,0.09413,15.56,0.975,15.56,0.975],[2.209,0.638,2.209,0.3825,3.078,0.4226,3.078,0.09413,15.56,0.975,15.56,0.975]],"Aero/airplaneFins/advancedCanard/AdvancedCanard":[[0.1685,0.7132,0.1685,0.3412,0.2153,0.2196,0.2153,0.1957,2.881,0.9642,2.881,0.9533],[0.5806,0.7132,0.5806,0.3412,0.742,0.2196,0.742,0.1957,2.872,0.9642,2.872,0.9533],[0.5806,0.7132,0.5806,0.3412,0.742,0.2196,0.742,0.1957,2.872,0.9642,2.872,0.9533]],"Aero/airplaneFins/standardCanard/CanardController":[[0.2808,0.7266,0.2808,0.2437,0.147,0.1879,0.147,0.1027,2.277,0.9734,2.277,0.9734],[0.6846,0.805,0.6846,0.503,0.8408,0.2769,0.8408,0.2761,2.185,0.9478,2.185,0.9496],[0.6846,0.805,0.6846,0.503,0.8409,0.2768,0.8409,0.2761,2.185,0.9497,2.185,0.9477]],"Aero/airplaneFins/sweptWing/sweptWing":[[0.8708,0.2822,0.8708,0.5698,0.8931,0.2525,0.8931,0.4574,5.634,0.9538,5.634,0.9538]],"Aero/airplaneFins/tailfin/tailfin":[[0.2792,0.2475,0.2792,0.8177,0.1789,0.2609,0.1789,0.16,2.779,0.9808,2.779,0.9808],[0.6854,0.5389,0.6854,0.8839,1.494,0.4284,1.494,0.4309,2.491,0.9127,2.491,0.9135],[0.6854,0.5389,0.6854,0.8839,1.494,0.4284,1.494,0.4309,2.491,0.9135,2.491,0.9128]],"Aero/basicFin/basicFin/basicFin":[[0.04619,0.9798,0.04619,0.3014,0.02625,0.2313,0.02625,0.286,0.5027,0.9875,0.5027,0.9875]],"Aero/cones/ConeA/pointyNoseConeA":[[1.3,0.7347,1.3,0.7347,1.213,0.3346,1.213,0.9052,1.3,0.7347,1.3,0.7347]],"Aero/cones/ConeB/pointyNoseConeB":[[1.303,0.7282,1.303,0.7282,1.213,0.4444,1.213,0.9052,1.3,0.6712,1.3,0.7667]],"Aero/cones/avionicsNoseCone/avionicsNoseCone":[[0.297,0.734,0.297,0.7339,0.3033,0.3908,0.3033,0.9387,0.2767,0.7309,0.2767,0.7134]],"Aero/cones/noseConeAdapter/noseConeAdapter":[[1.974,0.7659,1.974,0.7659,1.213,0.3766,1.213,0.9712,1.974,0.7659,1.974,0.7659]],"Aero/cones/protectiveRocketNoseMk7_v2/rocketNoseCone_v2":[[4.141,0.7133,4.141,0.7133,4.853,0.4755,4.853,0.9012,4.141,0.7133,4.141,0.7133]],"Aero/cones/protectiveRocketNoseMk7_v3/rocketNoseCone_v3":[[4.141,0.7133,4.141,0.7133,4.853,0.4755,4.853,0.9012,4.141,0.7133,4.141,0.7133]],"Aero/cones/rocketNoseCone_size3/rocketNoseConeSize3":[[9.317,0.7133,9.317,0.7133,10.92,0.4755,10.92,0.9012,9.317,0.7133,9.317,0.7133]],"Aero/cones/smallNoseCone/standardNoseCone":[[0.262,0.7103,0.262,0.7103,0.3033,0.3819,0.3033,0.9387,0.262,0.7103,0.262,0.7103]],"Aero/cones/tailConnectorA/airplaneTail":[[3.451,0.7726,3.451,0.7726,1.213,0.905,1.213,0.1279,3.451,0.7726,3.451,0.7726]],"Aero/cones/tailConnectorB/airplaneTailB":[[3.427,0.776,3.427,0.776,1.213,0.905,1.213,0.1813,3.451,0.7611,3.451,0.7774]],"Aero/fairings/fairingSize1/fairingSize1":[[0.455,0.7606,0.455,0.7606,1.339,0.3997,1.339,0.9541,0.455,0.7606,0.455,0.7606]],"Aero/fairings/fairingSize2/fairingSize2":[[0.8956,0.7264,0.8956,0.7264,5.1,0.6186,5.1,0.9681,0.8956,0.7264,0.8956,0.7264]],"Aero/fairings/fairingSize3/fairingSize3":[[1.345,0.692,1.345,0.692,11.29,0.7642,11.29,0.9745,1.346,0.6919,1.346,0.6919]],"Aero/intakeRadialLong/intakeRadialLong/IntakeRadialLong":[[1.037,0.9501,1.037,0.9507,1.007,0.9309,1.007,0.909,0.1206,0.3671,0.1206,0.3444]],"Aero/shuttleWings/delta/wingShuttleDelta":[[3.415,0.9673,3.415,0.3224,2.216,0.4028,2.216,0.5619,17.68,0.9661,17.68,0.9661]],"Aero/shuttleWings/elevon1/wingShuttleElevon1":[[0.2278,0.9321,0.2278,0.4523,0.4115,0.7887,0.4115,0.2856,2.32,0.9745,2.32,0.9745],[0.3408,0.9321,0.3408,0.4515,1.744,0.5115,1.744,0.5127,2.097,0.863,2.097,0.9071],[0.3408,0.9321,0.3408,0.4514,1.744,0.5115,1.744,0.5127,2.097,0.9071,2.097,0.863]],"Aero/shuttleWings/elevon2/wingShuttleElevon2":[[0.5126,0.9321,0.5126,0.4523,0.9258,0.7887,0.9258,0.2856,5.22,0.9745,5.22,0.9745],[0.7668,0.9321,0.7668,0.4515,3.923,0.5115,3.923,0.5127,4.719,0.863,4.719,0.9071],[0.7668,0.9321,0.7668,0.4514,3.923,0.5115,3.923,0.5127,4.719,0.9071,4.719,0.863]],"Aero/shuttleWings/rudder/wingShuttleRudder":[[2.295,0.6083,2.295,0.4457,2,0.3855,2,0.3623,13.64,0.9731,13.64,0.9731],[4.079,0.6145,4.079,0.4102,3.886,0.352,3.886,0.4543,13.2,0.9389,13.2,0.9545],[4.079,0.6145,4.079,0.4102,3.886,0.352,3.886,0.4543,13.2,0.9545,13.2,0.939]],"Aero/shuttleWings/strake/wingShuttleStrake":[[2.277,0.9497,2.277,0.4289,0.5358,0.09114,0.5358,0.6346,4.657,0.9356,4.657,0.9356]],"Aero/wingletAV-R8/wingletAV-R8/R8winglet":[[0.1275,0.4286,0.1275,0.2231,0.1242,0.2705,0.1242,0.05679,2.034,0.99,2.034,0.99],[1.011,0.4286,1.011,0.2231,1.01,0.2705,1.01,0.05679,1.984,0.99,1.984,0.99],[1.011,0.4286,1.011,0.2231,1.01,0.2705,1.01,0.05679,1.984,0.99,1.984,0.99]],"Aero/wingletAV-T1/wingletAV-T1/winglet":[[0.1316,1,0.1316,0.1251,0.08589,0.1204,0.08589,0.03699,1.653,0.9955,1.653,0.9955]],"Aero/wingletDeltaDeluxe/wingletDeltaDeluxe/winglet3":[[0.1917,1,0.1917,0.7009,0.1039,0.3483,0.1039,0.2177,2.702,0.9912,2.702,0.9912],[0.2904,1,0.2904,0.7319,0.3329,0.3493,0.3329,0.4795,2.681,0.9791,2.681,0.9879],[0.2904,1,0.2904,0.7319,0.3329,0.3493,0.3329,0.4795,2.681,0.9879,2.681,0.9791]],"Aero/wings/connector1/wingConnector":[[0.7866,0.8342,0.7866,0.8342,0.3741,0.5419,0.3741,0.5419,8.215,0.9709,8.215,0.9709]],"Aero/wings/connector2/wingConnector2":[[0.3826,0.8455,0.3826,0.8455,0.7104,0.5453,0.7104,0.5453,8.684,0.9711,8.684,0.9711]],"Aero/wings/connector3/wingConnector3":[[0.3826,0.8455,0.3826,0.8455,0.3741,0.5419,0.3741,0.5419,4.476,0.9599,4.476,0.9599]],"Aero/wings/connector4/wingConnector4":[[0.3826,0.8455,0.3826,0.8455,0.1903,0.5373,0.1903,0.5373,2.351,0.9454,2.351,0.9454]],"Aero/wings/connector5/wingConnector5":[[0.2232,0.8371,0.2232,0.8371,0.3741,0.5419,0.3741,0.5419,2.584,0.9528,2.584,0.9528]],"Aero/wings/delta/deltaWing":[[0.7866,0.8342,0.7866,0.4959,0.6899,0.4611,0.6899,0.5488,8.667,0.9669,8.667,0.9669]],"Aero/wings/delta_small/delta_small":[[0.3826,0.8455,0.3826,0.5388,0.3545,0.4592,0.3545,0.5459,2.582,0.9438,2.582,0.9437]],"Aero/wings/elevon1/StandardCtrlSrf":[[0.06486,1,0.06486,1,0.3437,0.7576,0.3437,0.3263,0.9518,0.9411,0.9518,0.9411],[0.1184,1,0.1184,1,0.7512,0.6444,0.7512,0.5622,0.982,0.8629,0.982,0.9376],[0.1184,1,0.1184,1,0.7512,0.6444,0.7512,0.5622,0.982,0.9376,0.982,0.8629]],"Aero/wings/elevon2/elevon2":[[0.09478,1,0.09478,0.6989,0.3437,0.7576,0.3437,0.2969,1.145,0.9612,1.145,0.9612],[0.1599,1,0.1599,0.6986,0.865,0.5777,0.865,0.5149,1.145,0.8701,1.145,0.9362],[0.1599,1,0.1599,0.6986,0.865,0.5777,0.865,0.5149,1.145,0.9362,1.145,0.8701]],"Aero/wings/elevon3/elevon3":[[0.1237,1,0.1237,0.7827,0.3437,0.7576,0.3437,0.2534,1.57,0.9743,1.57,0.9743],[0.1994,1,0.1994,0.782,1.07,0.5227,1.07,0.4768,1.517,0.8905,1.517,0.9392],[0.1994,1,0.1994,0.782,1.07,0.5227,1.07,0.4768,1.517,0.9392,1.517,0.8905]],"Aero/wings/elevon4/smallCtrlSrf":[[0.09478,1,0.09478,1,0.1688,0.7653,0.1688,0.2643,0.6627,0.9629,0.6627,0.9629],[0.1599,1,0.1599,1,0.4755,0.5443,0.4755,0.4966,0.6573,0.881,0.6573,0.9386],[0.1599,1,0.1599,1,0.4755,0.5443,0.4755,0.4966,0.6573,0.9386,0.6573,0.881]],"Aero/wings/elevon5/elevon5":[[0.09478,0.9077,0.09478,0.8801,0.4289,0.7539,0.4289,0.3293,1.486,0.9696,1.486,0.9696],[0.1599,0.9076,0.1599,0.8802,1.124,0.5492,1.124,0.4938,1.525,0.8701,1.525,0.9171],[0.1599,0.9076,0.1599,0.8802,1.124,0.5492,1.124,0.4938,1.525,0.9171,1.525,0.8701]],"Aero/wings/strake/wingStrake":[[0.6548,0.7702,0.6548,0.8229,0.1555,0.2126,0.1555,0.4788,2.321,0.9373,2.321,0.9373]],"Aero/wings/structural1/structuralWing":[[0.7866,0.8342,0.7866,0.7086,0.3545,0.3434,0.3545,0.5459,4.446,0.9507,4.446,0.9507]],"Aero/wings/structural2/structuralWing2":[[0.3826,0.8455,0.3826,0.3585,0.6899,0.5216,0.6899,0.5488,5.038,0.957,5.038,0.957]],"Aero/wings/structural3/structuralWing3":[[0.2232,0.8371,0.2232,0.3179,0.6899,0.5415,0.6899,0.5488,3.207,0.9412,3.207,0.9412]],"Aero/wings/structural4/structuralWing4":[[0.3826,0.8455,0.3826,0.7387,0.1867,0.3425,0.1867,0.5413,1.36,0.9107,1.36,0.9107]],"Aero/wings/swept1/sweptWing1":[[0.7866,0.5664,0.7866,0.4959,0.6899,0.4611,0.6899,0.5216,5.063,0.9453,5.063,0.9453]],"Aero/wings/swept2/sweptWing2":[[0.7866,0.5664,0.7866,0.5664,0.7104,0.5184,0.7104,0.5184,8.708,0.9668,8.708,0.9668]],"Cargo/CargoContainers/cargoContainer/cargoContainer":[[0.778,0.7467,0.778,0.7467,1.213,0.9573,1.213,0.9573,0.7923,0.7521,0.7923,0.7521]],"Cargo/CargoContainers/smallCargoContainer/smallCargoContainer":[[0.3635,0.9126,0.3635,0.9126,0.2779,0.8924,0.2779,0.993,0.3635,0.9126,0.3635,0.9126]],"Cargo/Cylinder/Cylinder/evaCylinder":[[0.006392,0.7898,0.006392,0.7967,0.009392,0.7476,0.009392,0.7861,0.01951,0.7778,0.01951,0.7779]],"Cargo/GroundAnchor/groundAnchor/groundAnchor":[[0.1212,0.729,0.1212,0.7293,0.3752,0.9641,0.3752,1,0.1211,0.7297,0.1211,0.7297],[0.1212,0.729,0.1212,0.7293,0.3752,0.9641,0.3752,1,0.1211,0.7297,0.1211,0.7297]],"Cargo/Jetpack/Jetpack/evaJetpack":[[0.03478,0.8266,0.03478,0.825,0.0395,0.8666,0.0395,0.8062,0.05763,0.8146,0.05763,0.8032]],"Cargo/Parachute/Parachute/evaChute":[[0.01467,0.7597,0.01467,0.7572,0.01867,0.7929,0.01867,0.8005,0.04128,0.971,0.04129,0.8731]],"Cargo/RepairKit/RepairKit/evaRepairKit":[[0.008702,0.9315,0.008702,0.9315,0.01098,0.9541,0.01098,0.9003,0.03505,0.9991,0.03505,0.9993]],"Cargo/ScienceKit/evaScienceKit/evaScienceKit":[[0.0242,0.9505,0.0242,0.9505,0.04035,0.9439,0.04035,0.9563,0.09107,0.9842,0.09107,0.9829]],"Cargo/StorageUnits/CargoStorageUnit/CargoStorageUnit":[[1.735,0.7052,1.735,0.7052,4.866,0.9576,4.866,0.9576,1.735,0.7052,1.735,0.7052]],"Cargo/StorageUnits/ConformalStorageUnit/ConformalStorageUnit":[[0.1558,0.6979,0.1558,0.6979,0.1136,0.5225,0.1136,0.3761,0.5931,0.9734,0.5931,0.8476]],"Command/Mk1-3Pod/mk1-3/mk1-3pod":[[3.371,0.7289,3.371,0.7289,4.645,0.5466,4.645,0.94,3.328,0.729,3.328,0.7265]],"Command/MpoProbe/MpoProbe/MpoProbe":[[1.261,0.8737,1.261,0.8877,1.968,0.916,1.968,0.9769,2.044,0.9965,2.044,0.8848]],"Command/MtmStage/MTM_Stage/MtmStage":[[1.341,0.8407,1.341,0.8406,1.822,0.9985,1.822,0.9411,1.877,0.7558,1.877,0.956]],"Command/cupola/cupola/cupola":[[2.821,0.7654,2.821,0.7654,5.507,0.8424,5.507,0.9739,2.939,0.7451,2.939,0.7431]],"Command/externalCommandSeat/externalCommandSeat/seatExternalCmd":[[0.05526,0.9064,0.05526,0.9044,0.07315,0.7985,0.07315,0.7921,0.08198,0.8418,0.08198,0.8397]],"Command/hitchhikerStorageContainer/hitchikerStorageContainer/crewCabin":[[4.745,0.7789,4.745,0.7795,4.98,0.9501,4.98,0.9502,4.759,0.7794,4.759,0.773]],"Command/inlineAdvancedStabilizer/inlineAdvancedStabilizer/advSasModule":[[0.5337,0.7859,0.5337,0.7859,1.281,0.9927,1.281,0.9927,0.5337,0.7859,0.5337,0.7859]],"Command/inlineReactionWheel/inlineReactionWheel/sasModule":[[0.1152,0.7749,0.1152,0.7749,0.3063,0.9254,0.3063,0.9254,0.1152,0.7749,0.1152,0.7749]],"Command/mk1Cockpits/mk1Cockpit/Mark1Cockpit":[[2.679,0.763,2.679,0.7628,1.214,0.2261,1.214,0.9704,2.772,0.7874,2.772,0.7472]],"Command/mk1Cockpits/mk1CrewCabin/MK1CrewCabin":[[2.412,0.7732,2.412,0.7732,1.217,0.9685,1.217,0.9685,2.412,0.7742,2.412,0.7759]],"Command/mk1Cockpits/mk1InlineCockpit/Mark2Cockpit":[[2.831,0.8005,2.831,0.8005,1.425,0.8774,1.425,0.8689,2.412,0.7735,2.412,0.6438]],"Command/mk1LanderCan/mk1LanderCan/landerCabinSmall":[[2.011,0.8132,2.011,0.8132,2.205,0.9486,2.205,0.9438,1.971,0.803,1.971,0.7921]],"Command/mk1pod_v2/mk1Pod_v2/mk1pod_v2":[[1.056,0.7196,1.056,0.7196,1.213,0.4617,1.213,0.9822,1.06,0.7165,1.06,0.7124]],"Command/mk2CockpitInline/mk2CockpitInline/mk2Cockpit_Inline":[[4.355,0.6226,4.355,0.6226,2.823,0.8986,2.823,0.888,6.201,0.8946,6.201,0.8154]],"Command/mk2CockpitStandard/mk2CockpitStandard/mk2Cockpit_Standard":[[4.511,0.5694,4.511,0.5694,2.511,0.2031,2.511,0.9643,7.543,0.8748,7.543,0.8554]],"Command/mk2LanderCan/mk2LanderCan/mk2LanderCabin":[[2.869,0.7588,2.869,0.7588,4.909,0.9398,4.909,0.9876,2.717,0.7352,2.717,0.7358]],"Command/mk2LanderCan_v2/mk2LanderCan_v2/mk2LanderCabin_v2":[[3.249,0.8091,3.249,0.8091,5.162,0.9674,5.162,0.9549,3.018,0.7312,3.018,0.7419]],"Command/mk3CockpitShuttle/mk3CockpitShuttle/mk3Cockpit_Shuttle":[[12.39,0.764,12.39,0.764,10.34,0.4223,10.34,1,11.71,0.8167,11.71,0.7648]],"Command/probeCoreHex/probeCoreHex/probeCoreHex":[[0.303,0.7352,0.303,0.7352,0.4036,0.9945,0.4036,0.9945,0.2603,0.8497,0.2603,0.8497]],"Command/probeCoreHex_v2/probeCoreHex_v2/probeCoreHex_v2":[[0.2552,0.846,0.2552,0.846,0.4067,1,0.4067,1,0.2862,0.7519,0.2862,0.7519]],"Command/probeCoreOcto2_v2/probeCoreOcto2_v2/probeCoreOcto2_v2":[[0.06989,0.7771,0.06989,0.7771,0.2798,0.9793,0.2798,0.9793,0.06989,0.7776,0.06989,0.7766]],"Command/probeCoreOcto_v2/probeCoreOcto_v2/probeCoreOcto_v2":[[0.2617,0.8069,0.2617,0.8055,0.3927,0.9791,0.3927,0.9791,0.2617,0.8062,0.2617,0.8062]],"Command/probeRoverBody/probeRoverBody/roverBody":[[0.6619,0.9943,0.6619,0.9943,1.521,0.9844,1.521,0.9857,0.4545,0.9104,0.4545,0.9104]],"Command/probeRoverBody_v2/probeRoverBody_v2/roverBody_v2":[[0.6615,0.9732,0.6615,0.9732,0.4542,0.8929,0.4542,0.8929,1.52,0.9701,1.52,0.9853],[0.6615,0.9732,0.6615,0.9732,0.4542,0.8929,0.4542,0.8929,1.52,0.9701,1.52,0.9853],[0.6615,0.9732,0.6615,0.9732,0.4542,0.8929,0.4542,0.8929,1.52,0.9701,1.52,0.9853]],"Command/probeStackLarge/probeStackLarge/probeStackLarge":[[0.9881,0.7411,0.9881,0.7411,5.263,0.9806,5.263,0.9801,0.9652,0.7381,0.9652,0.7381]],"Command/probeStackSmall/probeStackSmall/probeStackSmall":[[0.2849,0.6997,0.2849,0.6997,1.396,0.9702,1.396,0.9733,0.2896,0.6763,0.2896,0.6763]],"CompoundParts/FuelLine/fuelLine/fuelLine":[[0.1014,0.5274,0.1014,0.5026,0.1906,0.7341,0.1906,0.6994,0.2348,0.8369,0.2348,0.8369]],"CompoundParts/strutConnector/strutConnector/strutConnector":[[0.0509,0.584,0.0509,0.6005,0.06687,0.7445,0.06687,0.6754,0.0885,0.8912,0.0885,0.8907]],"Electrical/10CSolarPanels/OX-10C/solarPanelOX10C":[[0.3792,0.9604,0.3792,0.9878,0.1442,0.8656,0.1442,0.5919,0.255,0.8659,0.255,0.8659],[0.1386,0.9717,0.1386,0.8606,4.065,0.994,4.065,0.9921,0.2014,0.8132,0.2014,0.8132],[0.1386,0.9717,0.1386,0.8606,0.7145,0.994,0.7145,0.9921,1.146,0.8132,1.146,0.8132]],"Electrical/10CSolarPanels/SP-10C/solarPanelSP10C":[[1.141,1,1.141,0.9684,0.4657,0.9509,0.4657,0.9509,0.8274,0.9594,0.8274,0.9594],[1.825,0.9481,1.825,0.9118,4.326,0.9932,4.326,0.9891,0.9674,0.8236,0.9674,0.8236],[1.825,0.9481,1.825,0.9118,4.326,0.9932,4.326,0.9891,0.9674,0.8236,0.9674,0.8236]],"Electrical/10LSolarPanels/OX-10L/solarPanelOX10L":[[0.8944,0.9824,0.8944,0.9947,0.1918,0.7151,0.1918,0.7166,0.17,0.9052,0.17,0.9052],[0.154,0.8813,0.154,0.7511,4.394,0.9901,4.394,0.9897,0.1785,0.8729,0.1785,0.8729],[0.154,0.8813,0.154,0.7511,4.394,0.9901,4.394,0.9897,0.1785,0.8729,0.1785,0.8729]],"Electrical/10LSolarPanels/SP-10L/solarPanelSP10L":[[1.161,1,1.161,0.9696,0.7207,0.9567,0.7207,0.9567,0.8908,0.9655,0.8908,0.9655],[1.964,0.9755,1.964,0.9523,5.089,0.9723,5.089,0.9723,0.7868,0.9679,0.7868,0.9679],[1.964,0.9755,1.964,0.9523,5.089,0.9723,5.089,0.9723,0.7868,0.9679,0.7868,0.9679]],"Electrical/1x6ShroudSolarPanels/1x6ShroudSolarPanels/solarPanels2":[[0.2974,0.9327,0.2974,0.9223,0.1073,0.893,0.1073,0.9088,0.1099,0.8984,0.1099,0.8982],[0.4557,0.9252,0.4557,0.8786,1.088,0.9793,1.088,0.9477,0.1324,0.914,0.1324,0.9139],[0.5164,0.9252,0.5164,0.8786,1.088,0.9793,1.088,0.9477,0.1501,0.914,0.1501,0.9139]],"Electrical/1x6SolarPanels/1x6SolarPanels/solarPanels4":[[0.1328,0.9972,0.1328,0.9521,0.03913,0.9212,0.03913,0.9088,0.04653,0.96,0.04653,0.9599],[0.05928,0.9707,0.05928,0.7436,0.6291,0.9944,0.6291,0.9947,0.05083,0.9617,0.05083,0.9617],[0.04716,0.9707,0.04716,0.7436,0.4223,0.9944,0.4223,0.9947,0.06024,0.9617,0.06024,0.9617]],"Electrical/3x2ShroudSolarPanels/3x2ShroudSolarPanels/solarPanels1":[[0.2974,0.9327,0.2974,0.9223,0.1073,0.893,0.1073,0.9088,0.1099,0.8984,0.1099,0.8982],[0.4674,0.9201,0.4674,0.936,1.087,0.9774,1.087,0.9511,0.1331,0.8894,0.1331,0.8847],[0.7139,0.9167,0.7139,0.8977,0.461,0.9457,0.461,0.8788,0.2081,0.8931,0.2081,0.89]],"Electrical/3x2SolarPanels/3x2SolarPanels/solarPanels3":[[0.1285,0.9942,0.1285,0.9497,0.03996,0.9405,0.03996,0.933,0.04823,0.9269,0.04823,0.9187],[0.06659,0.9997,0.06659,0.8262,0.5929,0.9942,0.5929,0.9945,0.04785,0.9279,0.04785,0.9133],[0.136,0.9998,0.136,0.8259,0.1499,0.968,0.1499,0.9841,0.2586,0.7061,0.2586,0.7151]],"Electrical/RTG/RTG/rtg":[[0.2353,0.8378,0.2353,0.8378,0.01858,0.909,0.01858,0.909,0.2051,0.8535,0.2051,0.8535]],"Electrical/gigantorXlSolarArray/gigantorXlSolarArray/largeSolarPanel":[[0.4352,0.9898,0.4352,0.7478,0.1044,0.8287,0.1044,0.8287,0.4549,0.9472,0.4549,0.9472],[0.4352,0.9898,0.4352,0.6133,0.4068,0.9579,0.4068,0.9579,13.22,0.9667,13.22,0.9667],[0.4352,0.9898,0.4352,0.6133,1.779,0.9579,1.779,0.9579,3.022,0.9667,3.022,0.9667]],"Electrical/radialFlatSolarPanel/radialFlatSolarPanel/solarPanels5":[[0.01088,0.896,0.01088,0.896,0.00566,0.7472,0.00566,0.781,0.1645,1,0.1645,0.9767]],"Electrical/z-100Battery/z-100Battery/batteryPack":[[0.08859,0.9147,0.08859,0.9147,0.06218,0.8667,0.06218,0.9855,0.08921,0.9896,0.08921,0.8378]],"Electrical/z-1kBattery/z-1kBattery/batteryBank":[[0.2729,0.7863,0.2729,0.7863,1.213,0.9748,1.213,0.9748,0.2729,0.7863,0.2729,0.7863]],"Electrical/z-200Battery/z-200Battery/batteryBankMini":[[0.1302,0.7863,0.1302,0.7863,0.3033,0.9764,0.3033,0.9807,0.1302,0.7863,0.1302,0.7863]],"Electrical/z-400Battery/z-400Battery/ksp_r_largeBatteryPack":[[0.2015,0.9817,0.2015,0.9817,0.1636,0.9787,0.1636,0.9679,0.3194,1,0.3194,0.9637]],"Electrical/z-4kBattery/z-4kBattery/batteryBankLarge":[[0.6386,0.79,0.6386,0.79,4.874,0.9804,4.874,0.9804,0.6313,0.783,0.6313,0.7788]],"Engine/MassiveSRB/part/MassiveBooster":[[17.7,0.7949,17.7,0.7949,1.801,0.8076,1.801,0.7025,17.74,0.7936,17.74,0.7936]],"Engine/OMSEngine/omsEngine/omsEngine":[[0.3911,0.7407,0.3911,0.7407,0.2283,0.4654,0.2283,0.397,0.3717,0.7561,0.3717,0.7126]],"Engine/Size1_SRBs/solidBoosterRT-10_v2/solidBooster_v2":[[3.308,0.7606,3.308,0.7606,1.246,0.9421,1.246,0.6996,3.308,0.7606,3.308,0.7606],[3.308,0.7606,3.308,0.7606,1.246,0.9421,1.246,0.6996,3.308,0.7606,3.308,0.7606]],"Engine/Size1_SRBs/solidBoosterRT-5_v2/solidBooster_sm_v2":[[1.948,0.7528,1.948,0.7528,1.246,0.9421,1.246,0.6996,1.948,0.7528,1.948,0.7528],[1.948,0.7528,1.948,0.7528,1.246,0.9421,1.246,0.6996,1.948,0.7528,1.948,0.7528]],"Engine/Size2LFB/part/Size2LFB":[[23.97,0.7929,23.97,0.7928,6.841,0.7172,6.839,0.8614,20.29,0.7499,20.29,0.7502]],"Engine/Size2LFB_v2/part/Size2LFB_v2":[[23.99,0.793,23.99,0.7929,6.841,0.7172,6.839,0.8612,20.31,0.7493,20.31,0.7496]],"Engine/Size3AdvancedEngine/part/Size3AdvancedEngine":[[8.72,0.7036,8.72,0.6992,11.03,0.9667,11.03,0.6086,8.696,0.7002,8.696,0.7123],[8.72,0.7036,8.72,0.6992,11.03,0.9667,11.03,0.6086,8.696,0.7002,8.696,0.7123]],"Engine/Size3EngineCluster/part/Size3EngineCluster":[[13.73,0.8151,13.73,0.8151,12.47,0.8854,12.47,0.7376,12.68,0.7714,12.68,0.7714]],"Engine/SolidBoostersF/SolidBoosterF3S0/Shrimp":[[2.422,0.7642,2.422,0.7642,0.3033,0.944,0.3033,0.4504,2.422,0.7642,2.422,0.7642]],"Engine/SolidBoostersF/SolidBoosterFM1/Mite":[[1.009,0.7595,1.009,0.7595,0.3033,0.944,0.3033,0.5237,1.009,0.7595,1.009,0.7595]],"Engine/ionEngine/ionEngine/ionEngine":[[0.1744,0.7182,0.1744,0.7181,0.3033,1,0.3033,0.8145,0.173,0.7158,0.173,0.7131]],"Engine/jetEngines/jetEngineAfterburning/turboJet":[[1.65,0.7823,1.65,0.7823,1.214,0.9526,1.214,0.4357,1.65,0.7823,1.65,0.7823]],"Engine/jetEngines/jetEngineBasic/JetEngine":[[1.112,0.7613,1.112,0.7613,1.214,0.9526,1.213,0.3525,1.112,0.7613,1.112,0.7613],[1.112,0.7613,1.112,0.7613,1.214,0.9526,1.213,0.3525,1.112,0.7613,1.112,0.7613]],"Engine/jetEngines/jetEngineBig/turboFanSize2":[[12.1,0.8058,12.1,0.8058,4.461,0.3935,4.461,0.1799,9.873,0.7333,9.873,0.7744],[12.1,0.8058,12.1,0.8058,4.461,0.3935,4.461,0.1799,9.873,0.7333,9.873,0.7744]],"Engine/jetEngines/jetEngineTurbo/turboFanEngine":[[2.557,0.7845,2.557,0.7845,1.219,0.9484,1.219,0.6319,2.557,0.7844,2.557,0.7844]],"Engine/liquidEngine24-77/liquidEngine24-77/smallRadialEngine":[[0.1129,0.8172,0.1129,0.8172,0.04724,0.587,0.04724,0.7096,0.09603,0.7467,0.09603,0.778]],"Engine/liquidEngine24-77_v2/liquidEngine24-77_v2/smallRadialEngine_v2":[[0.1327,0.8142,0.1327,0.8142,0.07683,0.895,0.07683,0.6647,0.1176,0.8204,0.1176,0.7443]],"Engine/liquidEngineAerospike/liquidEngineAerospike/toroidalAerospike":[[0.7694,0.697,0.7694,0.697,1.213,0.9417,1.213,0.6981,0.7694,0.697,0.7694,0.697],[0.6548,0.697,0.6548,0.697,1.095,0.9417,1.095,0.6981,0.6548,0.697,0.6548,0.697]],"Engine/liquidEngineLV-1_v2/liquidEngineLV-1R _v2/radialEngineMini_v2":[[0.05199,0.8566,0.05199,0.8566,0.02502,0.8523,0.02502,0.7599,0.05464,0.9361,0.05464,0.6433],[0.03657,0.8131,0.03657,0.8283,0.01705,0.792,0.01705,0.6956,0.03562,0.8902,0.03562,0.8212]],"Engine/liquidEngineLV-1_v2/liquidEngineLV-1_v2/microEngine_v2":[[0.04338,0.9038,0.04338,0.9038,0.06794,1,0.06794,0.7416,0.05205,0.9123,0.05205,0.9123],[0.02357,0.7303,0.02357,0.7312,0.03842,1,0.03842,0.8642,0.02785,0.7431,0.02785,0.744]],"Engine/liquidEngineLV-909_v2/liquidEngineLV-909_v2/liquidEngine3_v2":[[0.7633,0.7171,0.7633,0.7171,1.25,0.8696,1.25,0.7152,0.7682,0.719,0.7682,0.7201],[0.7132,0.7171,0.7132,0.7171,1.25,0.8696,1.25,0.7152,0.7178,0.719,0.7178,0.7201],[0.7633,0.7171,0.7633,0.7171,1.25,0.8696,1.25,0.7152,0.7682,0.719,0.7682,0.7201],[0.7132,0.7171,0.7132,0.7171,1.25,0.8696,1.25,0.7152,0.7178,0.719,0.7178,0.7201],[0.7132,0.7171,0.7132,0.7171,1.25,0.8696,1.25,0.7152,0.7178,0.719,0.7178,0.7201]],"Engine/liquidEngineLV-T30/liquidEngineLV-T30/liquidEngine":[[1.151,0.7193,1.151,0.7231,1.225,0.9351,1.225,0.7039,1.366,0.7396,1.366,0.7396],[1.138,0.7193,1.138,0.7231,1.213,0.9351,1.213,0.7039,1.35,0.7396,1.35,0.7396]],"Engine/liquidEngineLV-T45/liquidEngineLV-T45/liquidEngine2":[[0.9637,0.7163,0.9637,0.7218,1.225,0.9351,1.225,0.7855,1.178,0.7427,1.178,0.7427],[0.9273,0.7163,0.9273,0.7218,1.213,0.9351,1.213,0.7855,1.133,0.7427,1.133,0.7427]],"Engine/liquidEngineMainsail_v2/liquidEngineMainsail_v2/liquidEngineMainsail_v2":[[5.335,0.7179,5.335,0.7179,4.853,0.9597,4.853,0.5703,4.787,0.6823,4.787,0.6823],[5.335,0.7179,5.335,0.7179,4.853,0.9597,4.853,0.5703,4.787,0.6823,4.787,0.6823],[6.232,0.7805,6.232,0.7805,3.121,0.7677,3.121,0.5678,6.232,0.7805,6.232,0.7805],[5.335,0.7179,5.335,0.7179,4.853,0.9597,4.853,0.5703,4.787,0.6823,4.787,0.6823],[5.335,0.7179,5.335,0.7179,4.853,0.9597,4.853,0.5703,4.787,0.6823,4.787,0.6823]],"Engine/liquidEngineMk55/liquidEngineMk55/radialLiquidEngine1-2":[[0.9252,0.7086,0.9252,0.7086,0.5932,0.3509,0.5932,0.8677,1.176,0.7434,1.176,0.872]],"Engine/liquidEngineSSME/SSME/SSME":[[2.073,0.7133,2.073,0.7305,1.288,0.6602,1.288,0.4172,2.088,0.705,2.088,0.7292],[1.885,0.7133,1.885,0.7305,1.123,0.6602,1.123,0.4172,1.916,0.705,1.916,0.7292]],"Engine/liquidEngineSkipper_v2/skipperLiquidEngine_v2/engineLargeSkipper_v2":[[3.419,0.6534,3.419,0.6624,4.853,0.9555,4.853,0.6733,3.507,0.6711,3.507,0.6711],[3.419,0.6534,3.419,0.6624,4.853,0.9555,4.853,0.6733,3.507,0.6711,3.507,0.6711],[3.419,0.6534,3.419,0.6624,4.853,0.9555,4.853,0.6733,3.507,0.6711,3.507,0.6711],[2.567,0.71,2.567,0.7175,2.508,0.8713,2.508,0.6316,2.5,0.7125,2.5,0.712],[2.103,0.71,2.103,0.7175,2.511,0.8713,2.511,0.6316,2.05,0.7125,2.05,0.712]],"Engine/miniJet/SmallJetEngine/miniJetEngine":[[0.2747,0.7431,0.2747,0.7431,0.3033,0.9387,0.3033,0.3979,0.2795,0.7454,0.2795,0.7454]],"Engine/rapierEngine/rapierEngine/RAPIER":[[1.494,0.7819,1.494,0.7819,1.3,0.9363,1.3,0.7128,1.487,0.7813,1.487,0.7813]],"Engine/solidBoosterBACC/solidBoosterBACC/solidBooster1-1":[[9.805,0.7409,9.805,0.7409,1.433,0.868,1.433,0.6302,10.23,0.7506,10.23,0.7506]],"Engine/solidBoosterS2-17/solidBoosterS2-17/Thoroughbred":[[29.24,0.7592,29.24,0.7589,5.184,0.9107,5.184,0.6256,31.4,0.7748,31.4,0.7751]],"Engine/solidBoosterS2-33/solidBoosterS2-33/Clydesdale":[[56.01,0.7802,56.01,0.7802,9.686,0.6721,9.686,0.7574,59.32,0.7913,59.32,0.7913]],"Engine/solidBoosterSep/solidBoosterSep/sepMotor1":[[0.07738,0.7685,0.07738,0.7685,0.02301,0.9243,0.02301,0.9944,0.07019,0.7566,0.06948,0.7504]],"FuelTank/FoilTanks/RadialTank_Capsule/externalTankCapsule":[[0.7131,0.7455,0.7131,0.7455,0.3191,0.6816,0.3191,0.6816,0.7131,0.7455,0.7131,0.7455]],"FuelTank/FoilTanks/RadialTank_Round/externalTankRound":[[0.3157,0.6873,0.3157,0.6873,0.3016,0.6622,0.3016,0.6622,0.3157,0.6873,0.3157,0.6873]],"FuelTank/FoilTanks/ToroidTank/externalTankToroid":[[0.3777,0.6313,0.3777,0.6313,0.9252,0.7818,0.9252,0.7818,0.3647,0.6395,0.3647,0.6395]],"FuelTank/RCSFuelTankR1/RCSFuelTankR1/RCSTank1-2":[[2.772,0.7596,2.772,0.7596,4.137,0.7707,4.137,0.7707,2.772,0.7596,2.772,0.7596]],"FuelTank/RCSFuelTankR10/RCSFuelTankR10/rcsTankMini":[[0.2323,0.7711,0.2323,0.7711,0.3033,0.9334,0.3033,0.9334,0.2323,0.7711,0.2323,0.7711]],"FuelTank/RCSFuelTankR25/RCSFuelTankR25/RCSFuelTank":[[0.7562,0.7738,0.7562,0.7738,1.213,0.9279,1.213,0.929,0.7562,0.7738,0.7562,0.7738]],"FuelTank/RCSTankRadial/radialRCSTank/radialRCSTank":[[0.2813,0.7259,0.2813,0.7259,0.409,0.8485,0.409,0.8482,0.2626,0.7268,0.2626,0.6848]],"FuelTank/RCStankRadialLong/RCSTankRadialLong/rcsTankRadialLong":[[0.7898,0.7792,0.7898,0.7792,0.4063,0.8382,0.4063,0.8382,0.7543,0.7863,0.7543,0.7488]],"FuelTank/RockomaxTanks/Rockomax16/Rockomax16_BW":[[4.757,0.7665,4.757,0.7665,4.853,0.9309,4.853,0.9321,4.757,0.7665,4.757,0.7665]],"FuelTank/RockomaxTanks/Rockomax32/Rockomax32_BW":[[9.493,0.7725,9.493,0.7726,4.853,0.9319,4.853,0.933,9.493,0.7726,9.493,0.7726],[9.493,0.7725,9.493,0.7726,4.853,0.9319,4.853,0.933,9.493,0.7726,9.493,0.7726],[9.493,0.7725,9.493,0.7726,4.853,0.9319,4.853,0.933,9.493,0.7726,9.493,0.7726]],"FuelTank/RockomaxTanks/Rockomax64/Rockomax64_BW":[[18.99,0.7716,18.99,0.7716,4.853,0.9289,4.853,0.93,18.99,0.7717,18.99,0.7716],[19.85,0.791,19.85,0.7907,4.932,0.9211,4.932,0.9211,18.99,0.7632,18.99,0.7632]],"FuelTank/RockomaxTanks/Rockomax8/Rockomax8BW":[[2.473,0.7486,2.473,0.7486,4.853,0.93,4.853,0.9318,2.473,0.7487,2.473,0.7486],[2.473,0.7485,2.473,0.7485,4.853,0.9307,4.853,0.9319,2.473,0.7485,2.473,0.7485]],"FuelTank/Size1_Tanks/fuelTankT100/fuelTankSmallFlat":[[0.8413,0.7574,0.8413,0.7574,1.213,0.9097,1.213,0.9097,0.8413,0.7574,0.8413,0.7574]],"FuelTank/Size1_Tanks/fuelTankT200/fuelTankSmall":[[1.449,0.7665,1.449,0.7665,1.213,0.9097,1.213,0.9097,1.449,0.7665,1.449,0.7665]],"FuelTank/Size1_Tanks/fuelTankT400/fuelTank":[[2.411,0.7797,2.411,0.7797,1.213,0.9097,1.213,0.9097,2.411,0.7797,2.411,0.7797]],"FuelTank/Size1_Tanks/fuelTankT800/fuelTank_long":[[4.742,0.7877,4.742,0.7877,1.213,0.9097,1.213,0.9097,4.742,0.7877,4.742,0.7877]],"FuelTank/Size3Tanks/large/Size3LargeTank":[[27.98,0.7634,27.98,0.7634,11,0.8532,11,0.8532,29.67,0.7838,29.67,0.7838]],"FuelTank/Size3Tanks/medium/Size3MediumTank":[[14.69,0.7789,14.69,0.7789,10.92,0.8531,10.92,0.8531,14.69,0.7789,14.69,0.7789]],"FuelTank/Size3Tanks/small/Size3SmallTank":[[7.401,0.7659,7.401,0.7658,10.92,0.8531,10.92,0.8531,7.392,0.766,7.392,0.7655]],"FuelTank/adapterTanks/Mk3-Mk2/adapterMk3-Mk2":[[13.3,0.7201,13.3,0.7201,10.34,0.4448,10.34,1,14.94,0.8627,14.94,0.8262]],"FuelTank/adapterTanks/Mk3-ShuttleAdapter/adapterEngines":[[4.589,0.8381,4.589,0.8381,10.36,0.9987,10.36,0.9428,5.004,0.8397,5.004,0.8276]],"FuelTank/adapterTanks/Mk3-Size2/adapterMk3-Size2":[[12.09,0.7792,12.09,0.7792,10.34,0.5179,10.34,1,11.55,0.7937,11.55,0.7937]],"FuelTank/adapterTanks/Mk3-Size2Slant/adapterMk3-Size2Slant":[[12.07,0.7783,12.07,0.7783,10.34,0.5637,10.34,1,11.55,0.7687,11.55,0.8041]],"FuelTank/adapterTanks/Size2-Mk2/adapterSize2-Mk2":[[7.55,0.6972,7.55,0.6972,4.862,0.5544,4.862,0.9048,9.419,0.8239,9.419,0.8239]],"FuelTank/adapterTanks/Size2-Size1/adapterSize2-Size1":[[4.781,0.7558,4.781,0.7558,4.853,0.4229,4.853,0.9065,4.781,0.7558,4.781,0.7558]],"FuelTank/adapterTanks/Size2-Size1Slant/adapterSize2-Size1Slant":[[4.768,0.753,4.768,0.753,4.853,0.5009,4.853,0.9065,4.781,0.708,4.781,0.7771]],"FuelTank/adapterTanks/Size3-Mk3/adapterSize3-Mk3":[[7.143,0.7866,7.143,0.7866,10.92,0.956,10.92,0.9332,6.803,0.8072,6.803,0.8072]],"FuelTank/drainTankFTE-1/ReleaseValve/ReleaseValve":[[0.01653,0.9112,0.01653,0.9119,0.009249,0.7251,0.009249,0.7285,0.01993,0.8311,0.01993,0.7449]],"FuelTank/fuelTankOscarB/fuelTankOscarB/miniFuelTank":[[0.2229,0.7746,0.2229,0.7746,0.3033,0.9662,0.3033,0.9662,0.2229,0.7746,0.2229,0.7746]],"FuelTank/miniFuselage/miniFuselage/miniFuselage":[[0.6178,0.7735,0.6178,0.7735,0.3033,0.9387,0.3033,0.9387,0.6178,0.7735,0.6178,0.7735]],"FuelTank/mk2Adapters/bicoupler/mk2_1m_Bicoupler":[[2.452,0.6733,2.452,0.6733,2.917,0.843,2.917,0.8569,4.76,0.8598,4.76,0.8598]],"FuelTank/mk2Adapters/long/mk2_1m_AdapterLong":[[5.283,0.6423,5.283,0.6423,2.492,0.5293,2.492,0.9717,7.441,0.859,7.441,0.859]],"FuelTank/mk2Adapters/standard/mk2SpacePlaneAdapter":[[2.654,0.6289,2.654,0.6289,2.492,0.5823,2.492,0.9717,3.774,0.8525,3.774,0.8526]],"FuelTank/mk2FuselageLong/LFO_long/mk2FuselageLongLFO":[[5.581,0.5799,5.581,0.5799,2.492,0.9717,2.492,0.9717,9.376,0.8944,9.376,0.8944]],"FuelTank/mk2FuselageLong/L_long/mk2Fuselage":[[5.581,0.5799,5.581,0.5799,2.492,0.9717,2.492,0.9717,9.376,0.8944,9.376,0.8944]],"FuelTank/mk2FuselageShort/LFO_short/mk2FuselageShortLFO":[[2.791,0.5799,2.791,0.5799,2.492,0.9717,2.492,0.9717,4.663,0.8946,4.663,0.8946]],"FuelTank/mk2FuselageShort/L_short/mk2FuselageShortLiquid":[[2.791,0.5799,2.791,0.5799,2.492,0.9717,2.492,0.9717,4.663,0.8946,4.663,0.8946]],"FuelTank/mk2FuselageShort/Mono_short/mk2FuselageShortMono":[[2.791,0.5799,2.791,0.5799,2.492,0.9717,2.492,0.9717,4.663,0.8946,4.663,0.8946]],"FuelTank/mk3Fuselage/CREW/mk3CrewCabin":[[14.03,0.8045,14.03,0.8045,10.37,0.9995,10.37,0.9995,12.17,0.8527,12.17,0.8527]],"FuelTank/mk3Fuselage/LFO_100/mk3FuselageLFO_100":[[37.31,0.8043,37.31,0.8043,10.34,1,10.34,1,32.54,0.8535,32.54,0.8535]],"FuelTank/mk3Fuselage/LFO_25/mk3FuselageLFO_25":[[9.376,0.8073,9.376,0.8073,10.34,1,10.34,1,8.121,0.8551,8.121,0.8551]],"FuelTank/mk3Fuselage/LFO_50/mk3FuselageLFO_50":[[18.65,0.8067,18.65,0.8067,10.34,1,10.34,1,16.27,0.8542,16.27,0.8542]],"FuelTank/mk3Fuselage/LF_100/mk3FuselageLF_100":[[37.31,0.8043,37.31,0.8043,10.34,1,10.34,1,32.54,0.8535,32.54,0.8535]],"FuelTank/mk3Fuselage/LF_25/mk3FuselageLF_25":[[9.376,0.8073,9.376,0.8073,10.34,1,10.34,1,8.121,0.8551,8.121,0.8551]],"FuelTank/mk3Fuselage/LF_50/mk3FuselageLF_50":[[18.65,0.8067,18.65,0.8067,10.34,1,10.34,1,16.27,0.8542,16.27,0.8542]],"FuelTank/mk3Fuselage/MONO/mk3FuselageMONO":[[4.688,0.8073,4.688,0.8073,10.34,1,10.34,1,4.018,0.8551,4.018,0.8551]],"FuelTank/xenonTank/xenonTank/xenonTank":[[0.1635,0.7674,0.1635,0.7674,0.3033,1,0.3033,1,0.1717,0.7491,0.1717,0.7491]],"FuelTank/xenonTankLarge/xenonTankLarge/xenonTankLarge":[[0.8376,0.7256,0.8376,0.7256,1.222,0.9512,1.222,0.9512,0.8376,0.7256,0.8376,0.7256]],"FuelTank/xenonTankRadial/xenonTankRadial/xenonTankRadial":[[0.168,0.7633,0.168,0.7633,0.1359,0.9152,0.1359,0.918,0.1598,0.7658,0.1598,0.7388]],"Misc/AsteroidDay/CamSat/InfraredTelescope":[[2.145,0.8199,2.145,0.8196,2.064,0.9087,2.064,0.9743,2.519,0.6881,2.519,0.776]],"Misc/AsteroidDay/HECS2/HECS2_ProbeCore":[[1.424,0.8237,1.424,0.8236,1.823,0.9729,1.823,0.9729,1.548,0.7522,1.548,0.7522]],"Misc/AsteroidDay/HighGainAntenna/HighGainAntenna":[[0.8447,0.6693,0.8447,0.6693,1.466,0.8512,1.466,0.8283,0.7999,0.6179,0.7999,0.6547],[0.4922,0.6724,0.4922,0.6724,1.872,0.8276,1.872,0.8511,0.4979,0.6581,0.4979,0.616]],"Misc/AsteroidDay/LgRadialSolar/LgRadialSolarPanel":[[0.05113,1,0.05113,1,0.0269,0.7664,0.0269,0.7664,1.28,1,1.28,0.9892]],"Resources/FuelCell/FuelCell/FuelCell":[[0.1596,1,0.1596,0.9885,0.07785,0.972,0.07785,0.972,0.08966,0.9844,0.08966,0.9844]],"Resources/FuelCell/FuelCellArray/FuelCellArray":[[1.357,0.8881,1.357,0.9885,0.3563,0.91,0.3563,0.9097,0.675,0.8974,0.675,0.897]],"Resources/ISRU/ISRU/ISRU":[[6.306,0.7351,6.306,0.7351,4.919,0.9618,4.919,0.9614,6.836,0.7066,6.836,0.7301],[6.306,0.7351,6.306,0.7351,4.919,0.9618,4.919,0.9614,6.836,0.7066,6.836,0.7301]],"Resources/LargeTank/LargeTank/LargeTank":[[4.713,0.7423,4.713,0.7423,5.029,0.9411,5.029,0.9411,4.682,0.7449,4.682,0.745]],"Resources/MiniISRU/MiniISRU/MiniISRU":[[2.339,0.7179,2.339,0.7611,1.243,0.9398,1.243,0.9344,2.16,0.7639,2.16,0.7638]],"Resources/OrbitalScanner/OrbitalScanner/OrbitalScanner":[[0.4252,0.7975,0.4252,0.7975,0.4339,0.7652,0.4339,0.7856,0.819,0.93,0.819,0.93],[0.4252,0.7975,0.4252,0.7975,0.4339,0.7652,0.4339,0.7856,0.819,0.93,0.819,0.93]],"Resources/RadialTank/RadialTank/RadialOreTank":[[0.5932,0.7562,0.5932,0.7562,0.2188,0.8665,0.2188,0.8665,0.5804,0.7505,0.5804,0.7515]],"Resources/SmallTank/SmallTank/SmallTank":[[2.339,0.747,2.339,0.747,1.299,0.8901,1.299,0.8901,2.339,0.747,2.339,0.747]],"Resources/SurfaceScanner/SurfaceScanner/SurfaceScanner":[[0.1856,0.9283,0.1856,0.9283,0.09648,0.9773,0.09648,0.9621,0.1703,0.9297,0.1703,0.9159]],"Resources/SurveyScanner/SurveyScanner/SurveyScanner":[[2.995,0.6878,2.995,0.7071,1.129,0.5907,1.129,0.8985,2.705,0.6878,2.705,0.7078],[2.995,0.6878,2.995,0.7071,1.129,0.5907,1.129,0.8985,2.705,0.6878,2.705,0.7078]],"Science/AtmosphereSensor/sensorAtmosphere/sensorAtmosphere":[[0.2704,0.8359,0.2704,0.8359,0.1489,0.6126,0.1489,0.7302,0.4773,0.8727,0.4773,0.7918]],"Science/GooExperiment/gooExperiment/GooExperiment":[[0.1617,0.7825,0.1617,0.7803,0.0784,0.7923,0.0784,0.7923,0.1614,0.7887,0.1614,0.7777],[0.1617,0.7825,0.1617,0.7803,0.0784,0.7923,0.0784,0.7923,0.1614,0.7887,0.1614,0.7777]],"Science/LargeCrewedLab/largeCrewedLab/Large_Crewed_Lab":[[9.226,0.7909,9.226,0.7909,5.202,0.9513,5.202,0.9504,8.576,0.8353,8.576,0.8353]],"Science/Magnetometer/Magnetometer/Magnetometer":[[0.0805,0.7821,0.0805,0.7821,0.07583,1,0.07583,1,0.0805,0.7821,0.0805,0.782],[0.3725,0.8583,0.3725,0.8561,0.07583,1,0.07583,1,0.129,0.7991,0.129,0.7911]],"Science/MaterialBay/materialBay/science_module":[[1.48,0.8592,1.48,0.8611,1.412,0.9573,1.412,0.9573,1.599,0.785,1.599,0.744],[1.403,0.7845,1.403,0.7845,1.214,0.9567,1.213,0.9567,1.407,0.785,1.407,0.785]],"Science/ScienceBox/ScienceBox/ScienceBox":[[0.4374,0.8473,0.4374,0.8473,0.3175,0.9283,0.3175,0.9283,0.4374,0.8473,0.4374,0.8473]],"Science/sensorAccelerometer/sensorAccelerometer/sensorAccelerometer":[[0.03255,0.8417,0.03255,0.8417,0.0191,0.9305,0.0191,1,0.02864,0.7887,0.02864,0.7731]],"Science/sensorBarometer/sensorBarometer/sensorBarometer":[[0.02775,0.9991,0.02775,0.9991,0.0194,0.9963,0.0194,0.9955,0.04344,1,0.04344,0.8312]],"Science/sensorGravimeter/sensorGravimeter/sensorGravimeter":[[0.03224,1,0.03224,1,0.02187,0.9966,0.02187,1,0.02837,1,0.02837,1]],"Science/sensorThermometer/sensorThermometer/sensorThermometer":[[0.00838,0.8711,0.00838,0.8711,0.00262,0.8848,0.00262,0.8426,0.02453,0.9619,0.02453,0.9623]],"Structural/FLAdapters/adapterSmallMiniShort/adapterSmallMiniShort":[[0.1802,0.5561,0.1802,0.5561,1.213,0.9201,1.213,0.9867,0.1802,0.5561,0.1802,0.5561]],"Structural/FLAdapters/adapterSmallMiniTall/adapterSmallMiniTall":[[0.6568,0.7046,0.6568,0.7046,1.213,0.6394,1.213,0.9506,0.6568,0.7046,0.6568,0.7046]],"Structural/mk1Parts/engineBodyRadial/radialEngineBody":[[2.471,0.7735,2.471,0.7735,1.213,0.8855,1.213,0.8855,2.471,0.7735,2.471,0.7735]],"Structural/mk1Parts/engineNacelle/nacelleBody":[[2.497,0.7804,2.497,0.7804,1.495,0.8059,1.495,0.8059,2.497,0.7804,2.497,0.7804]],"Structural/mk1Parts/mk1Fuselage/MK1Fuselage":[[2.412,0.7735,2.412,0.7735,1.213,0.9712,1.213,0.9712,2.412,0.7735,2.412,0.7735]],"Structural/mk1Parts/mk1FuselageIntake/MK1IntakeFuselage":[[2.781,0.7893,2.781,0.7893,1.72,0.7812,1.72,0.6298,2.545,0.7816,2.545,0.7616]],"Structural/stackAdapters/adapterLargeSmallBi/adapterLargeSmallBi":[[1.885,0.6985,1.885,0.6985,4.853,0.9891,4.853,0.8639,1.34,0.7634,1.34,0.7634]],"Structural/stackAdapters/adapterLargeSmallQuad/adapterLargeSmallQuad":[[1.885,0.8074,1.885,0.8074,5.875,0.9006,5.875,0.9546,1.885,0.8074,1.885,0.8074]],"Structural/stackAdapters/adapterLargeSmallTri/adapterLargeSmallTri":[[1.792,0.7756,1.792,0.7748,5.05,0.9589,5.05,0.8837,1.891,0.7061,1.891,0.8048]],"Structural/stationHub/stationHub/stationHub":[[2.998,0.8544,2.998,0.8544,3.004,0.8532,3.004,0.8532,3.001,0.8538,3.001,0.8538]],"Structural/structuralIBeam200/structuralIBeam200/structuralIBeam2":[[0.7374,1,0.7374,1,0.02062,1,0.02062,1,0.8193,1,0.8193,1]],"Structural/structuralIBeam200Pocket/structuralIBeam200Pocket/structuralIBeam3":[[0.3482,1,0.3482,1,0.02062,1,0.02062,1,0.3892,1,0.3892,1]],"Structural/structuralIBeam650/structuralIBeam650/structuralIBeam1":[[0.04859,1,0.04859,1,0.1201,1,0.1201,1,0.5683,1,0.5683,1]],"Structural/structuralMicronode/structuralMicronode/structuralMiniNode":[[0.1284,0.9632,0.1284,0.9632,0.1284,0.9632,0.1284,0.9632,0.1284,0.9632,0.1284,0.9632]],"Structural/structuralPanel1x1/structuralPanel1x1/structuralPanel1":[[0.0555,0.9132,0.0555,0.9132,0.9922,0.9838,0.9922,0.9838,0.0555,0.9132,0.0555,0.9132]],"Structural/structuralPanel2x2/structuralPanel2x2/structuralPanel2":[[0.09525,1,0.09525,1,3.969,0.9838,3.969,0.9838,0.09525,1,0.09525,1]],"Structural/structuralPylons/smallHardpoint/smallHardpoint":[[0.1837,0.7421,0.1837,0.593,0.05976,0.3487,0.05976,0.1359,0.3518,0.8928,0.3518,0.8928]],"Structural/structuralPylons/structuralPylon/structuralPylon":[[0.7347,0.7421,0.7347,0.593,0.239,0.3487,0.239,0.1359,1.407,0.8928,1.407,0.8928]],"Structural/strutCubicOcto/strutCubicOcto/strutCube":[[0.0238,0.8203,0.0238,0.8203,0.01986,0.8203,0.01986,0.8203,0.02147,0.9954,0.02147,0.9928]],"Structural/strutOcto/strutOcto/strutOcto":[[0.06816,0.7561,0.06816,0.7561,0.08719,0.8984,0.08719,0.8992,0.06816,0.7561,0.06816,0.7561]],"Structural/trussGirderAdapter/trussGirderAdapter/trussAdapter":[[0.3745,0.8111,0.3745,0.8021,1.213,0.8129,1.213,1,0.3745,0.8066,0.3745,0.8066]],"Structural/trussGirderL/trussGirderL/trussPiece1x":[[0.2363,0.962,0.2363,0.962,0.1505,0.8247,0.1505,0.8247,0.2363,0.962,0.2363,0.962]],"Structural/trussGirderXL/trussGirderXL/trussPiece3x":[[0.4454,0.9604,0.4454,0.9604,0.1505,0.8247,0.1505,0.8247,0.4454,0.9604,0.4454,0.9604]],"Thermal/RadiatorPanels/radPanelEdge/radPanelEdge":[[1.644,1,1.644,1,0.04888,1,0.04888,1,0.08381,1,0.08381,1]],"Thermal/RadiatorPanels/radPanelLg/radPanelLg":[[0.4475,0.6192,0.4475,0.6192,0.1239,0.9564,0.1239,0.9564,2.291,0.9688,2.291,0.9813]],"Thermal/RadiatorPanels/radPanelSm/radPanelSm":[[0.1213,0.6149,0.1213,0.6149,0.06073,0.9564,0.06073,0.9564,0.6429,0.9747,0.6429,0.9814]],"Utility/DirectAntennas/C16S/SurfAntenna":[[0.01314,0.993,0.01314,0.993,0.06254,0.9171,0.06254,0.9171,0.06072,0.8418,0.06072,0.8418]],"Utility/DirectAntennas/HG-5/HighGainAntenna5":[[0.1258,0.7052,0.1258,0.5834,0.2439,0.8781,0.2439,0.8726,0.2725,0.7398,0.2725,0.7398],[0.2474,0.8849,0.2474,0.8577,0.07541,0.6204,0.07541,0.7312,0.1573,0.7547,0.1573,0.7547]],"Utility/DirectAntennas/HG-5_v2/HighGainAntenna5_v2":[[0.1102,0.7381,0.1102,0.7381,0.2353,0.8765,0.2353,0.8721,0.05257,0.5838,0.05257,0.6788],[0.1154,0.7505,0.1154,0.7505,0.05462,0.6104,0.05462,0.7249,0.2386,0.8593,0.2386,0.8848]],"Utility/Fireworks/fireworksLauncherBig/fireworksLauncherBig":[[0.3997,0.7552,0.3997,0.7543,1.145,0.9581,1.145,0.9859,0.4069,0.7364,0.4069,0.7364]],"Utility/Fireworks/fireworksLauncherSmall/fireworksLauncherSmall":[[0.1808,0.7645,0.1808,0.7645,0.2876,0.9596,0.2876,0.9724,0.1857,0.7426,0.1857,0.7426]],"Utility/GrapplingDevice/part/GrapplingDevice":[[1.255,0.6525,1.255,0.6535,1.438,0.7297,1.438,0.9008,1.267,0.6531,1.267,0.6542],[1.626,0.7364,1.626,0.7364,1.374,0.7978,1.374,0.9073,1.626,0.7364,1.626,0.7364]],"Utility/Lights/domeLight1/domeLight1":[[0.008405,0.5154,0.008405,0.5154,0.008405,0.5154,0.008405,0.5154,0.03906,1,0.03906,0.8481]],"Utility/Lights/groundLight1/groundLight1":[[0.03447,0.9249,0.03447,0.9249,0.04822,0.8863,0.04822,0.9083,0.06575,0.8289,0.06575,0.9312]],"Utility/Lights/groundLight2/groundLight2":[[0.06205,0.826,0.06205,0.826,0.04403,0.7983,0.04403,0.7532,0.09609,0.752,0.09609,0.8362]],"Utility/Lights/navLight1/navLight1":[[0.01375,0.7794,0.01375,0.7794,0.009991,0.6699,0.009991,0.4428,0.03063,1,0.03063,0.7606]],"Utility/Lights/spotLight1/spotLight3":[[0.02231,0.723,0.02231,0.723,0.02231,0.7229,0.02231,0.7229,0.03906,1,0.03906,0.8904]],"Utility/Lights/stripLight1/stripLight1":[[0.002307,1,0.002307,1,0.031,0.8858,0.031,0.8858,0.07061,0.9898,0.07061,1]],"Utility/RelayAntennas/RA-100/RelayAntenna100":[[2.036,0.5418,2.036,0.5418,6.991,0.8459,6.991,0.8647,1.964,0.5433,1.964,0.5431]],"Utility/RelayAntennas/RA-5/RelayAntenna5":[[0.2338,0.5886,0.2338,0.5886,0.7753,0.8631,0.7753,0.8591,0.2541,0.6383,0.2541,0.6401]],"Utility/RelayAntennas/RA-50/RelayAntenna50":[[0.8693,0.5448,0.8693,0.5448,3.108,0.8364,3.108,0.8515,0.9225,0.5773,0.9225,0.5529]],"Utility/ServiceBay_v2/ServiceBay_125_v2/ServiceBay_125_v2":[[0.4426,0.6367,0.4426,0.6367,1.327,0.9431,1.327,0.9721,0.7986,0.781,0.7986,0.781],[0.8438,0.7375,0.8438,0.7375,1.246,0.9391,1.246,0.9701,0.8438,0.7317,0.8438,0.7317]],"Utility/ServiceBay_v2/ServiceBay_250_v2/ServiceBay_250_v2":[[1.908,0.7117,1.908,0.7117,5.306,0.9431,5.306,0.9431,3.327,0.8153,3.327,0.8153],[3.506,0.772,3.506,0.772,4.983,0.9391,4.983,0.9391,3.506,0.7665,3.506,0.7665]],"Utility/commDish88-88/commDish88-88/commDish":[[0.1573,0.7706,0.1573,0.7706,0.07995,0.9589,0.07995,0.9581,0.1573,0.7706,0.1573,0.7706],[0.8597,0.5264,0.8597,0.5264,3.889,0.8653,3.889,0.8624,0.8597,0.5264,0.8597,0.5264]],"Utility/commsAntennaDTS-M1/commsAntennaDTS-M1/mediumDishAntenna":[[0.06109,0.8225,0.06109,0.822,0.2172,0.8344,0.2172,1,0.01469,0.6532,0.01469,0.634],[0.1893,0.5634,0.1893,0.5573,0.2931,0.5829,0.2931,0.7837,0.7146,0.9145,0.7146,0.9133]],"Utility/commsDish16/commsAntenna16/longAntenna":[[0.01596,0.8422,0.01596,0.8422,0.003959,0.926,0.003959,0.6213,0.01878,0.7288,0.01878,0.7288],[0.03642,0.8551,0.03642,0.8551,0.003959,0.926,0.003959,0.6213,0.04122,0.725,0.04122,0.725]],"Utility/decouplerRadialHDM/decouplerRadialHDM/radialDecoupler1-2":[[0.8304,0.9203,0.8304,1,0.1048,0.9837,0.1048,0.9837,0.2822,0.8729,0.2822,0.8729]],"Utility/decouplerRadialTT-38K/decouplerRadialTT-38K/radialDecoupler":[[0.4391,0.9004,0.4391,0.8961,0.05056,0.99,0.05056,0.99,0.2162,0.9131,0.2162,0.9131]],"Utility/decouplerRadialTT-70/decouplerRadialTT-70/radialDecoupler2":[[0.625,0.8944,0.625,0.8626,0.1405,0.8247,0.1405,0.9499,0.3642,0.9332,0.3642,0.9329]],"Utility/dockingPort/dockingPort/dockingPort2":[[0.5435,0.7364,0.5435,0.7364,1.029,0.9584,1.029,0.9846,0.5446,0.7366,0.5446,0.7366]],"Utility/dockingPortInline/dockingPortInline/dockingPortLateral":[[1.465,0.7589,1.465,0.7589,1.343,0.9835,1.343,0.9835,2.825,0.8175,2.825,0.8778],[1.477,0.7869,1.477,0.7869,1.234,1,1.234,1,1.462,0.7863,1.462,0.7823]],"Utility/dockingPortJr/dockingPortJr/dockingPort3":[[0.186,0.7485,0.186,0.7485,0.3234,0.9811,0.3234,0.9829,0.186,0.7486,0.186,0.7485]],"Utility/dockingPortShielded/dockingPortShielded/dockingPort1":[[0.5798,0.6225,0.5798,0.6222,2.931,0.8644,2.931,0.9599,0.7584,0.5613,0.7584,0.629],[0.4959,0.6166,0.4959,0.6166,1.779,0.8222,1.779,0.9139,0.592,0.5735,0.592,0.6233]],"Utility/dockingPortSr/dockingPortSr/dockingPortLarge":[[0.9756,0.7233,0.9756,0.7234,4.932,0.9658,4.932,0.9621,0.9833,0.7262,0.9833,0.7312]],"Utility/ladderRadial/ladderRadial/ladder1":[[0.02366,0.5845,0.02597,0.5789,0.02301,0.7311,0.02301,0.733,0.02288,0.6682,0.02288,0.6682]],"Utility/ladderTelescopic/ladderTelescopic/telescopicLadder":[[0.1263,0.7307,0.1263,0.8647,0.3435,0.9787,0.3435,0.9766,0.1102,0.876,0.1102,0.876],[0.3204,0.8234,0.3204,0.9425,0.3432,0.9865,0.3432,0.9776,0.2058,0.8334,0.2058,0.8414]],"Utility/ladderTelescopicBay/ladderTelescopicBay/telescopicLadderBay":[[0.1031,0.6044,0.1031,0.8428,0.5001,0.9159,0.5001,0.9164,0.1925,0.8677,0.1925,0.8679],[0.4288,0.7617,0.4288,0.8719,0.5121,0.9243,0.5121,0.9146,0.2978,0.8261,0.2978,0.8263]],"Utility/landingLegLT-1/landingLegLT-1/landingLeg1":[[0.3587,0.7896,0.3587,0.7896,0.1483,0.6535,0.1483,0.6784,0.3548,0.8035,0.3548,0.8089],[0.315,0.8026,0.315,0.8026,0.1581,0.5474,0.1581,0.4445,0.3122,0.7885,0.3122,0.8685]],"Utility/landingLegLT-2/landingLegLT-2/landingLeg1-2":[[0.6476,0.8116,0.6476,0.8115,0.2863,0.5983,0.2863,0.714,0.8358,0.7644,0.8358,0.7574],[0.4859,0.8255,0.4859,0.8255,0.4371,0.5791,0.4371,0.5834,0.5476,0.6915,0.5476,0.765]],"Utility/landingLegLT-5/landingLegLT-5/miniLandingLeg":[[0.1072,0.7834,0.1073,0.7693,0.1237,0.8449,0.1237,0.8722,0.1586,0.807,0.1586,0.8067],[0.09281,0.7835,0.093,0.7472,0.09161,0.9319,0.09161,0.9018,0.1215,0.8166,0.1215,0.8166]],"Utility/launchClamp1/launchClamp1/launchClamp1":[[5.088,0.9783,5.088,0.9786,1.766,0.9009,1.182,0.8143,4.975,0.99,4.975,0.9852]],"Utility/launchEscapeSystem/part/LaunchEscapeSystem":[[1.551,0.7281,1.551,0.7253,1.037,0.5183,1.037,0.9567,1.562,0.7288,1.562,0.7285]],"Utility/linearVernorRCS/linearRCS/linearRcs":[[0.04051,0.6523,0.04051,0.6523,0.04581,0.681,0.04581,0.7079,0.03998,0.6503,0.03998,0.6503]],"Utility/linearVernorRCS/vernorEngine/vernierEngine":[[0.1282,0.8792,0.1282,0.7471,0.03562,0.5235,0.03562,0.372,0.07271,0.8298,0.07271,0.8298]],"Utility/mk2CrewCabin/mk2CrewCabin/mk2CrewCabin":[[2.791,0.5815,2.791,0.5815,2.492,0.9717,2.492,0.9717,4.663,0.8946,4.663,0.8938]],"Utility/parachuteMk1/parachuteMk1/parachuteSingle":[[0.157,0.6736,0.157,0.6736,0.2767,0.621,0.2767,0.8641,0.1609,0.6791,0.1609,0.6807],0,0],"Utility/parachuteMk12-R/parachuteMk12-R/radialDrogue":[[0.03597,0.8377,0.03597,0.8377,0.02111,0.6713,0.02111,0.7759,0.1018,0.9746,0.1018,0.749],0,0],"Utility/parachuteMk16-XL/parachuteMk16-XL/parachuteLarge":[[0.1915,0.6545,0.1915,0.6545,1.037,0.4288,1.037,0.8395,0.2271,0.8065,0.2271,0.8065],0,0],"Utility/parachuteMk2-R/parachuteMk2-R/parachuteRadial":[[0.1439,0.8377,0.1439,0.8377,0.08443,0.6713,0.08443,0.7759,0.4072,0.9746,0.4072,0.749],[4.279,0.7523,4.279,0.7523,2.626,0.4516,2.626,0.4319,4.53,0.7694,4.53,0.7514],0],"Utility/parachuteMk25/parachuteMk25/parachuteDrogue":[[0.1064,0.6499,0.1064,0.6499,1.186,0.7622,1.186,0.7402,0.1064,0.6499,0.1064,0.6499],0,0],"Utility/radialAttachmentPoint/radialAttachmentPoint/stackPoint1":[[0.5444,0.7682,0.5444,0.7682,1.165,0.9934,1.165,0.93,0.5444,0.7682,0.5444,0.7682]],"Utility/rcsBlockRV-105_v2/RCSblock_01_small/RCSblock_01_small":[[0.02092,0.8569,0.02092,0.6675,0.01509,0.8141,0.01509,0.8158,0.01514,0.7819,0.01514,0.7813],[0.02014,0.8945,0.02014,0.7005,0.0182,0.8263,0.0182,0.8265,0.01448,0.7887,0.01448,0.7887],[0.02014,0.8945,0.02014,0.7445,0.01607,0.8368,0.01607,0.8371,0.01232,0.7963,0.01232,0.7963],[0.01601,0.934,0.01601,0.678,0.01383,0.8509,0.01383,0.851,0.01448,0.8487,0.01448,0.8486],[0.01601,0.934,0.01601,0.678,0.00926,0.8509,0.00926,0.851,0.009694,0.8487,0.009694,0.8486]],"Utility/rcsBlockRV-105_v2/rcsBlockRV-105/RCSBlock_v2":[[0.07211,0.8945,0.07211,0.7005,0.05319,0.8263,0.05319,0.8265,0.04969,0.7887,0.04969,0.7887],[0.08054,0.8945,0.08054,0.7005,0.0728,0.8263,0.0728,0.8265,0.0579,0.7887,0.0579,0.7887],[0.08054,0.8945,0.08054,0.7005,0.04876,0.8263,0.04876,0.8265,0.03879,0.7887,0.03879,0.7887],[0.04653,0.8945,0.04653,0.7005,0.04205,0.8263,0.04205,0.8265,0.0579,0.7887,0.0579,0.7887],[0.04653,0.8945,0.04653,0.7005,0.02817,0.8263,0.02817,0.8265,0.03879,0.7887,0.03879,0.7887]],"Utility/rcsSmallLinear/RCSLinearSmall/RCSLinearSmall":[[0.006059,0.7533,0.006059,0.6914,0.006131,0.6779,0.006131,0.6779,0.006688,0.7103,0.006688,0.7103],[0.006233,0.6986,0.006233,0.6762,0.00664,0.6887,0.00664,0.6887,0.007195,0.7196,0.007195,0.7197]],"Utility/rockomaxAdapters/largeAdapter/largeAdapter":[[2.902,0.7236,2.902,0.7235,4.853,0.5246,4.853,0.9646,2.902,0.7236,2.902,0.7235]],"Utility/rockomaxAdapters/largeAdapterShort/largeAdapter2":[[0.6848,0.5207,0.6848,0.5207,4.853,0.9728,4.853,0.9258,0.6848,0.5207,0.6848,0.5207]],"Utility/smallClaw/smallClaw/smallClaw":[[0.3081,0.6554,0.3081,0.6548,0.3643,0.736,0.3643,0.9028,0.3233,0.6535,0.3233,0.6463],[0.4066,0.7364,0.4066,0.7362,0.3436,0.7978,0.3436,0.9073,0.4066,0.7363,0.4066,0.7364]],"Utility/spotLightMk1/spotLightMk1/spotLight1":[[0.1147,0.7936,0.1147,0.7936,0.1243,0.6257,0.1243,0.8696,0.1173,0.7105,0.1173,0.5947]],"Utility/spotLightMk1_v2/spotLightMk1_v2/spotLight1_v2":[[0.1074,0.7616,0.1074,0.7616,0.1402,0.6166,0.1402,0.8502,0.1242,0.7032,0.1242,0.5938]],"Utility/spotLightMk2/spotLightMk2/spotLight2":[[0.085,0.9811,0.08499,0.9811,0.1751,0.7467,0.1751,0.898,0.1376,0.7768,0.1376,0.7965]],"Utility/spotLightMk2_v2/spotLightMk2_v2/spotLight2_v2":[[0.07846,0.9426,0.07846,0.9426,0.1604,0.684,0.1604,0.872,0.1209,0.7671,0.1209,0.7414]],"Utility/stackCouplers/stackBiCoupler_v2/stackBiCoupler_v2":[[0.864,0.5931,0.864,0.5931,3.028,0.8729,3.028,0.984,1.302,0.7849,1.302,0.7849]],"Utility/stackCouplers/stackQuadCoupler/stackQuadCoupler":[[1.915,0.659,1.915,0.6591,6.156,0.7912,6.156,0.9902,1.915,0.6591,1.915,0.6592]],"Utility/stackCouplers/stackTriCoupler_v2/stackTriCoupler_v2":[[1.79,0.6908,1.79,0.6908,4.418,0.73,4.418,0.9897,1.873,0.7341,1.873,0.597]],"Wheel/LandingGear/GearExtraLarge/GearLarge":[0,[6.437,0.8028,6.437,0.8028,6.217,0.8392,6.217,0.7781,3.826,0.5217,3.826,0.2146]],"Wheel/LandingGear/GearFixed/GearFixed":[[0.2525,0.7527,0.2525,0.7873,0.2068,0.6605,0.2068,0.6289,0.1477,0.669,0.1478,0.4398]],"Wheel/LandingGear/GearFree/GearFree":[[0.2477,0.8262,0.2477,0.8262,0.1275,0.6541,0.1275,0.6155,0.1265,0.6763,0.1265,0.5067]],"Wheel/LandingGear/GearLarge/GearMedium":[0,[3.507,0.7909,3.507,0.7909,3.237,0.8277,3.237,0.7882,2.323,0.5762,2.323,0.2778]],"Wheel/LandingGear/GearMedium/GearSmall":[0,[1.732,0.8289,1.732,0.8289,2.118,0.8382,2.118,0.8009,1.737,0.5151,1.737,0.2675]],"Wheel/LandingGear/GearSmall/SmallGearBay":[0,[0.9115,0.8208,0.9115,0.8208,0.9794,0.7394,0.9794,0.776,0.7625,0.4792,0.7625,0.2887]],"Wheel/roverWheelM1/roverWheelM1/roverWheel1":[[0.7018,0.8288,0.7018,0.826,0.4151,0.701,0.4151,0.695,0.43,0.7384,0.43,0.7384]],"Wheel/roverWheelS2/roverWheelS2/roverWheel2":[[0.1221,0.8178,0.1221,0.8018,0.1034,0.8129,0.1034,0.8169,0.1207,0.8326,0.1207,0.8326]],"Wheel/roverWheelTR-2L/roverWheelTR-2L/wheelMed":[[1.05,0.8455,1.05,0.8258,0.7832,0.8234,0.7832,0.8145,0.8284,0.8065,0.8284,0.8065]],"Wheel/roverWheelXL3/roverWheelXL3/roverWheel3":[[5.852,0.8845,5.852,0.8716,3.957,0.8335,3.957,0.7912,4.802,0.8567,4.802,0.8567]],"Utility/flags/flagFlat/flagFlat/flagPartFlat":[[0.127,1,0.127,1,0.2438,1,0.2438,1,6.34,1,6.34,1]],"Utility/flags/flagSize0/flagSize0/flagPartSize0":[[0.1755,0.6089,0.1755,0.6089,0.01313,1,0.01313,1,0.5614,0.8517,0.5614,0.8571]],"Utility/flags/flagSize1/flagSize1/flagPartSize1":[[0.3383,0.5077,0.3383,0.5077,0.03049,1,0.03049,1,1.413,0.8973,1.413,0.91]],"Utility/flags/flagSize2/flagSize2/flagPartSize2":[[1.333,0.5077,1.333,0.5077,0.1196,1,0.1196,1,5.566,0.8954,5.566,0.91]],"Utility/flags/flagSize3/flagSize3/flagPartSize3":[[2.997,0.5077,2.997,0.5077,0.2683,1,0.2683,1,12.52,0.8954,12.52,0.91]]};
  let gameModule = null;

  document.addEventListener("load", (e) => {
    if (!/Build\.loader\.js/.test((e.target && e.target.src) || "")) return;
    const create = window.createUnityInstance;
    window.createUnityInstance = (canvasEl, config, onProgress) => {
      config.preRun = [(m) => { gameModule = m; }].concat(config.preRun || []);
      return create(canvasEl, config, onProgress);
    };
  }, true);

  // The game's file system is private, but creating a file returns its node, and
  // from there the whole tree is reachable.
  let fsRoot = null;
  function findFile(path) {
    if (!fsRoot) {
      fsRoot = gameModule.FS_createDataFile("/tmp", "kspweb-fixes-probe", "x", true, true, true);
      while (fsRoot.parent !== fsRoot) fsRoot = fsRoot.parent;
    }
    let node = fsRoot;
    for (const part of path.split("/").filter(Boolean)) {
      node = node && node.contents && node.contents[part];
      if (node && node.mounted) node = node.mounted.root;
    }
    return node || null;
  }

  function fixDragText(text) {
    let fixed = 0;
    const out = text.split(/^(?=PART\s*$)/m).map((block) => {
      const url = /url\s*=\s*(\S.*)/.exec(block);
      const shapes = url && DRAG_DATA[url[1].trim().replace("Squad/Parts/", "")];
      if (!shapes) return block;
      let i = 0;
      return block.replace(/(cube\s*=\s*)(.+)/g, (line, head, body) => {
        const good = shapes[i++];
        const v = body.split(",").map((s) => s.trim());
        const at = v.length - 24; // values start after the optional name
        if (!good || at < 0) return line;
        for (let f = 0; f < 6; f++) {
          const blunt = Number(v[at + f * 3 + 1]);
          if (blunt !== 0 && Math.abs(blunt - 0.498) > 0.002) return line;
        }
        for (let f = 0; f < 6; f++) {
          v[at + f * 3] = good[f * 2];
          v[at + f * 3 + 1] = good[f * 2 + 1];
        }
        fixed++;
        return head + v.join(", ");
      });
    }).join("");
    return { out, fixed };
  }

  function fixDrag() {
    const file = findFile("/ksp/userdata/PartDatabase.cfg");
    if (!file) return log("drag: PartDatabase.cfg not found, skipped");
    const text = new TextDecoder().decode(Uint8Array.from(file.contents.subarray(0, file.usedBytes)));
    const { out, fixed } = fixDragText(text);
    if (fixed) {
      file.contents = new TextEncoder().encode(out);
      file.usedBytes = file.contents.length;
    }
    log("drag: corrected", fixed, "part shapes");
  }

  // Unpacking finishes with this message, before the parts are loaded.
  const originalLog = console.log;
  console.log = function (...args) {
    originalLog.apply(console, args);
    if (typeof args[0] === "string" && args[0].includes("[KSPWeb] Virtual filesystem ready")) {
      console.log = originalLog;
      try { fixDrag(); } catch (err) { console.error("[KSPWeb Fixes] drag fix failed:", err); }
    }
  };

  // ---------------------------------------------------------------------------
  // Fix 6: every part has its fuel (and all other resources) twice
  //
  // A new part should copy its resource list from the part template. The port
  // runs on a newer Unity, which already copies half of that list by itself, so
  // the game thinks the list is ready. Loading the ship then does not find the
  // fuel in it and adds it again. The check is inside Part.SetupResources in the
  // compiled game, so it is replaced while the game downloads: always rebuild
  // the list, and drop the second copy used for delta-v so it is rebuilt too.
  //
  // Code is found by pattern ("??" = any byte), not by position. If a future
  // version of the port changes this code, nothing is touched.
  // ---------------------------------------------------------------------------
  const CODE_PATCHES = [{
    name: "double fuel",
    //     block block | this.resources != null      | && IsValid -> skip   | end
    find: "02 40 02 40 20 00 28 02 a8 0b 22 01 04 40 20 01 41 00 10 ?? ?? 0d 01 0b 41 00 21 01 02 40 20 00 28 02 40 22 02 45 0d 00",
    //                 this.simulationResources = null, then do nothing
    put:  "02 40 02 40 20 00 41 00 36 02 ac 0b 01 01 01 01 01 01 01 01 01 01 01 01",
  }].map((p) => ({
    name: p.name, hits: 0,
    find: p.find.split(" ").map((h) => (h === "??" ? -1 : parseInt(h, 16))),
    put: p.put.split(" ").map((h) => parseInt(h, 16)),
  }));
  const LONGEST = Math.max(...CODE_PATCHES.map((p) => p.find.length));

  function patchCode(bytes) {
    for (const p of CODE_PATCHES) {
      const { find, put } = p, n = find.length, last = bytes.length - n;
      for (let i = bytes.indexOf(find[0]); i >= 0 && i <= last; i = bytes.indexOf(find[0], i + 1)) {
        let k = 1;
        while (k < n && (find[k] < 0 || bytes[i + k] === find[k])) k++;
        if (k === n) { bytes.set(put, i); p.hits++; }
      }
    }
  }

  const instantiateStreaming = WebAssembly.instantiateStreaming;
  if (instantiateStreaming) {
    WebAssembly.instantiateStreaming = async function (source, imports) {
      const response = await source;
      if (!/Build\.wasm/.test(response.url) || !response.body) return instantiateStreaming.call(WebAssembly, response, imports);
      // Work on the stream, so the browser can still compile while downloading.
      // The end of each piece is kept back in case a pattern crosses the edge.
      let kept = new Uint8Array(0);
      const patched = response.body.pipeThrough(new TransformStream({
        transform(piece, out) {
          const bytes = new Uint8Array(kept.length + piece.length);
          bytes.set(kept);
          bytes.set(piece, kept.length);
          patchCode(bytes);
          const ready = Math.max(0, bytes.length - LONGEST);
          kept = bytes.slice(ready);
          if (ready) out.enqueue(bytes.subarray(0, ready));
        },
        flush(out) {
          out.enqueue(kept);
          for (const p of CODE_PATCHES) log(p.name + ":", p.hits === 1 ? "game code patched" : "not patched, found " + p.hits + " matches");
        },
      }));
      return instantiateStreaming.call(WebAssembly, new Response(patched, { headers: { "Content-Type": "application/wasm" } }), imports);
    };
  }

  // ---------------------------------------------------------------------------
  // Fix 7: the inside of the VAB and SPH is solid white
  //
  // Two mistakes in the port's converted shaders:
  //
  // a) Swapped values. Several values travel from vertex to fragment shader
  //    packed in one vec4, and the first and last component got swapped. The fog
  //    amount then holds a piece of the surface direction, so walls and floors
  //    disappear in fog. The shader text is repaired before it is compiled.
  //
  // b) Placeholder shaders. The pass that adds extra lights is missing for some
  //    materials and draws flat gray instead. It is added once per light, which
  //    ends in pure white. Those draws are skipped.
  // ---------------------------------------------------------------------------
  function unswapShader(source) {
    if (!source.includes("phase0_Output")) return source;
    const packed = {};
    const entry = (name) => packed[name] || (packed[name] = { writes: [], reads: [] });
    for (const m of source.matchAll(/\b(phase0_Output\d+_\d+)\.([xyzw]+) = /g)) entry(m[1]).writes.push(m[2]);
    for (const m of source.matchAll(/^\s*vs_\w+ = (phase0_Output\d+_\d+)\.([xyzw]+);/gm)) entry(m[1]).reads.push(m[2]);
    for (const [name, { writes, reads }] of Object.entries(packed)) {
      if (reads.length < 2) continue;
      const first = reads[0], last = reads[reads.length - 1];
      if (!/^x[yz]+$/.test(first) || last.length !== 1) continue;
      // Proof of the swap: x is written alone, and the last component is written
      // together with components of the first value.
      const mixed = writes.some((w) => w.includes(last) && !w.includes("x") && [...w].some((c) => c !== last && first.includes(c)));
      if (!writes.includes("x") || !mixed) continue;
      const swap = (mask) => mask.replace(/./g, (c) => (c === "x" ? last : c === last ? "x" : c));
      source = source.replace(new RegExp("^(\\s*vs_\\w+ = " + name + "\\.)([xyzw]+);", "gm"), (_, head, mask) => head + swap(mask) + ";");
    }
    return source;
  }

  // ---------------------------------------------------------------------------
  // Fix 8: the water surface is invisible
  //
  // _PlanetOpacity is how solid the distant planet model is: 0 near the ground,
  // 1 from space. The terrain fades with (1 - _PlanetOpacity), but the port's
  // ocean shader multiplies with it directly. Near the ground that is 0, so you
  // only see the sea floor.
  // ---------------------------------------------------------------------------
  function showWater(source) {
    if (!/uniform[^;]*\b_oceanOpacity;/.test(source)) return source;
    return source.replace(/(= )_PlanetOpacity;/g, "$11.0 - _PlanetOpacity;");
  }

  if (window.WebGL2RenderingContext) {
    const gl = WebGL2RenderingContext.prototype;
    const PLACEHOLDER = /SV_TARGET0 = vec4\(0\.5, 0\.5, 0\.5, 1\.0\);\s*return;/i;
    const placeholders = new WeakSet();
    let usingPlaceholder = false;
    const { shaderSource, attachShader, useProgram } = gl;

    gl.shaderSource = function (shader, source) {
      if (PLACEHOLDER.test(source)) placeholders.add(shader);
      return shaderSource.call(this, shader, showWater(unswapShader(source)));
    };
    gl.attachShader = function (program, shader) {
      if (placeholders.has(shader)) placeholders.add(program);
      return attachShader.call(this, program, shader);
    };
    gl.useProgram = function (program) {
      usingPlaceholder = !!program && placeholders.has(program);
      return useProgram.call(this, program);
    };
    for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
      const draw = gl[name];
      gl[name] = function (a, b, c, d, e) {
        if (usingPlaceholder && this.isEnabled(this.BLEND) && this.getParameter(this.BLEND_SRC_RGB) === this.ONE &&
            this.getParameter(this.BLEND_DST_RGB) === this.ONE) return;
        return draw.call(this, a, b, c, d, e);
      };
    }
  }

  log("loaded");
})();
