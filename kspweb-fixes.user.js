// ==UserScript==
// @name         KSPWeb Fixes
// @namespace    kspweb-fixes
// @version      0.9.0
// @license      GPL-3.0-only
// @description  Bug fixes for KSPWeb: double fuel, missing drag, white VAB, invisible water, right-click menus, F5 quicksave, typing in text boxes, mod toggles, clouds. Also imports KSP mods from their zip.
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
  function note(text, seconds = 6) {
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
      if (seconds) setTimeout(() => el.remove(), seconds * 1000);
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
      if (/^(Tab|F7|F8)$/.test(e.key) && e.target.closest(".kspwebWindow")) return; // these open and close the windows of this script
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
  let gameContext = null;
  let gameModule = null;

  document.addEventListener("load", (e) => {
    if (!/Build\.loader\.js/.test((e.target && e.target.src) || "")) return;
    const create = window.createUnityInstance;
    window.createUnityInstance = (canvasEl, config, onProgress) => {
      config.preRun = [(m) => { gameModule = m; holdForMods(m); }].concat(config.preRun || []);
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

  // ---------------------------------------------------------------------------
  // Fix 9: EVE is on, but there are no clouds
  //
  // Three things stop them. After loading, the port deletes all textures to save
  // memory, but EVE only reads its cloud textures later. The cloud settings also
  // name textures that were never shipped, and use a shadow shader that is not in
  // the build. EVE drops a whole layer for any of these.
  // ---------------------------------------------------------------------------
  const CLOUDS = "/ksp/GameData/StockVolumetricClouds/Clouds/";
  const cloudTextures = [];
  let cloudConfig = null; // the settings as they were, for the volumetric clouds
  function keepClouds() {
    const settings = findFile(CLOUDS + "clouds.cfg");
    if (!settings) return;
    for (const { path, node } of filesIn(CLOUDS + "Textures/")) if (/\.ktex$/.test(path)) cloudTextures.push([path, contentOf(node)]);
    const lost = (v) => /^StockVolumetricClouds\//.test(v) && !findFile(GAMEDATA + v + ".ktex");
    const prune = (n) => {
      n.vals = n.vals.filter(([, v]) => !lost(v));
      n.nodes = n.nodes.filter((c) => c.name !== "shadowMaterial" && !c.vals.some(([k, v]) => k === "value" && lost(v)));
      n.nodes.forEach(prune);
    };
    const doc = MM.parse(text(contentOf(settings)));
    cloudConfig = MM.parse(MM.print(doc));
    for (const list of doc.nodes) for (const layer of list.nodes) {
      if (!layer.nodes.some((c) => c.name === "layer2D")) continue;
      // The volumetric version does nothing in this build, the flat one works.
      layer.nodes = layer.nodes.filter((c) => c.name !== "layerRaymarchedVolumeV5");
      prune(layer);
    }
    setContent(settings, new TextEncoder().encode(MM.print(doc)));
  }
  function restoreClouds() {
    for (const [path, bytes] of cloudTextures) addFile(path, bytes);
    if (cloudTextures.length) log("clouds: kept", cloudTextures.length, "textures for EVE");
    cloudTextures.length = 0;
  }

  // ---------------------------------------------------------------------------
  // Fix 10: broken models and textures once the game uses more than 2 GB
  //
  // Addresses above 2 GB reach JavaScript as negative numbers. The port corrects
  // that in most places, but not where it hands memory to WebGL 2, so the browser
  // refuses the data. Only switched on when the memory gets that big.
  // ---------------------------------------------------------------------------
  function fixBigMemory() {
    const gl = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype;
    if (!gl) return;
    const fix = (name, view, index) => {
      const original = gl[name];
      if (!original) return;
      gl[name] = function (...args) {
        const heap = args[view];
        if (args[index] < 0 && ArrayBuffer.isView(heap)) {
          args[view] = heap.subarray(args[index] + 2 ** 32 / heap.BYTES_PER_ELEMENT);
          args[index] = 0;
        }
        return original.apply(this, args);
      };
    };
    // name, position of the memory, position of the address
    for (const type of ["fv", "iv", "uiv"]) for (const n of [1, 2, 3, 4]) fix("uniform" + n + type, 1, 2);
    for (const name of ["uniformMatrix2fv", "uniformMatrix3fv", "uniformMatrix4fv", "clearBufferfv", "clearBufferiv", "clearBufferuiv", "getBufferSubData", "bufferSubData"]) fix(name, 2, 3);
    fix("bufferData", 1, 3);
    fix("readPixels", 6, 7);
    fix("texImage2D", 8, 9); fix("texSubImage2D", 8, 9); fix("texImage3D", 9, 10); fix("texSubImage3D", 10, 11);
    fix("compressedTexImage2D", 6, 7); fix("compressedTexSubImage2D", 7, 8); fix("compressedTexImage3D", 7, 8); fix("compressedTexSubImage3D", 9, 10);
    log("more than 2 GB of memory in use: fixed how it reaches the graphics card");
  }
  const growMemory = WebAssembly.Memory.prototype.grow;
  WebAssembly.Memory.prototype.grow = function (pages) {
    const before = growMemory.call(this, pages);
    if (this.buffer.byteLength > 2 ** 31) { WebAssembly.Memory.prototype.grow = growMemory; attempt("big memory fix", fixBigMemory); }
    return before;
  };

  // The game's own messages say how far it is.
  const attempt = (name, work) => { try { work(); } catch (err) { console.error("[KSPWeb Fixes] " + name + " failed:", err); } };
  const originalLog = console.log;
  console.log = function (...args) {
    originalLog.apply(console, args);
    const line = typeof args[0] === "string" ? args[0] : "";
    if (line.includes("[KSPWeb] Virtual filesystem ready")) { // unpacked, parts not loaded yet
      attempt("drag fix", fixDrag);
      attempt("cloud fix", keepClouds);
      attempt("mods", addPrepared);
    } else if (line.includes("[KSPWeb] Reclaimed")) { // everything loaded, files deleted
      attempt("cloud fix", restoreClouds);
      attempt("mods", forgetAdded);
    } else if (/Scene Change : From LOADING/.test(line)) { // the main menu opens
      console.log = originalLog;
      attempt("mods", reportLoaded);
      attempt("graphics", startGraphics);
    } else countLoaded(line);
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

  // ---------------------------------------------------------------------------
  // Fix 11: rainbow rings on Kerbin from space
  //
  // The port draws planets without writing their depth. The next thing drawn is
  // the far side of the atmosphere, which then shines through the planet, and
  // there its formula runs into infinity, one color after the other. Moons also
  // show through planets. A planet that is faded out (near the ground, where the
  // real terrain takes over) must stay see-through, so it writes "far away".
  // ---------------------------------------------------------------------------
  const PLANET = /uniform[^;]*\b_rimColorRamp;/;
  function solidPlanet(source) {
    if (!PLANET.test(source) || !/uniform[^;]*\b_Opacity;/.test(source) || source.includes("gl_FragDepth")) return source;
    return source.replace(/(\bSV_Target0\.w = _Opacity;)/i, "$1\n    gl_FragDepth = _Opacity < 0.5 ? 1.0 : gl_FragCoord.z;");
  }

  if (window.WebGL2RenderingContext) {
    const gl = WebGL2RenderingContext.prototype;
    const PLACEHOLDER = /SV_TARGET0 = vec4\(0\.5, 0\.5, 0\.5, 1\.0\);\s*return;/i;
    const placeholders = new WeakSet(), planets = new WeakSet();
    let usingPlaceholder = false, usingPlanet = false;
    const { shaderSource, attachShader, useProgram } = gl;

    gl.shaderSource = function (shader, source) {
      if (!gameContext) { gameContext = this; Flames.watch(this); }
      if (PLACEHOLDER.test(source)) placeholders.add(shader);
      const fixed = solidPlanet(showWater(unswapShader(source)));
      if (fixed.includes("gl_FragDepth = _Opacity")) planets.add(shader);
      return shaderSource.call(this, shader, fixed);
    };
    gl.attachShader = function (program, shader) {
      for (const kind of [placeholders, planets]) if (kind.has(shader)) kind.add(program);
      return attachShader.call(this, program, shader);
    };
    gl.useProgram = function (program) {
      usingPlaceholder = !!program && placeholders.has(program);
      usingPlanet = !!program && planets.has(program);
      return useProgram.call(this, program);
    };
    for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
      const draw = gl[name];
      gl[name] = function (a, b, c, d, e) {
        if (usingPlaceholder && this.isEnabled(this.BLEND) && this.getParameter(this.BLEND_SRC_RGB) === this.ONE &&
            this.getParameter(this.BLEND_DST_RGB) === this.ONE) return;
        if (usingPlanet) {
          const solid = this.getParameter(this.DEPTH_WRITEMASK);
          if (!solid) this.depthMask(true);
          draw.call(this, a, b, c, d, e);
          if (!solid) this.depthMask(false);
          return Frame.planetDone();
        }
        return draw.call(this, a, b, c, d, e);
      };
    }
  }

  // A small ModuleManager: applies KSP mod patches to part configs. Works on plain text in, plain text out.
  const MM = (() => {
    const parse = (text) => {
      const root = { name: "", vals: [], nodes: [] }, stack = [root];
      let last = "";
      for (let line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
        line = line.replace(/\/\/.*$/, "");
        const bits = line.split(/([{}])/); // like the game, braces always count, even in the middle of a line
        for (let bit of bits) {
          if (!(bit = bit.trim())) continue;
          const top = stack[stack.length - 1];
          if (bit === "{") { const n = { name: last, vals: [], nodes: [] }; top.nodes.push(n); stack.push(n); last = ""; }
          else if (bit === "}") { if (stack.length > 1) stack.pop(); last = ""; }
          else if (bit.includes("=")) { const i = bit.indexOf("="); top.vals.push([bit.slice(0, i).trim(), bit.slice(i + 1).trim()]); }
          else last = bit;
        }
      }
      return root;
    };
    const print = (n, pad = "") => n.vals.map(([k, v]) => `${pad}${k} = ${v}\n`).join("") +
      n.nodes.map((c) => `${pad}${c.name}\n${pad}{\n${print(c, pad + "\t")}${pad}}\n`).join("");
    const copy = (n) => ({ name: n.name, vals: n.vals.map((v) => [...v]), nodes: n.nodes.map(copy) });
    const value = (n, k) => { const v = n.vals.find((x) => x[0] === k); return v && v[1]; };
    const wild = (p, s) => p.split("|").some((q) => new RegExp("^" + q.trim().replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$").test(s));
    // Splits on a character, but not inside brackets.
    const split = (s, chars) => { const out = [""]; let d = 0; for (const c of s) { if (c === "[") d++; if (c === "]") d--; if (!d && chars.includes(c)) out.push(""); else out[out.length - 1] += c; } return out; };
    // "@MODULE[ModuleEngines*]:HAS[#a[b]],1" -> its pieces
    const head = (s) => {
      const parts = split(s, ":"), tags = {};
      let first = parts.shift(), index = null;
      const cut = (t) => { const [a, i] = split(t, ","); if (i !== undefined) index = i.trim(); return a; };
      first = cut(first);
      for (const p of parts) { const m = /^(\w+)(?:\[(.*)\])?$/s.exec(cut(p).trim()); if (m) tags[m[1].toUpperCase()] = m[2] || ""; }
      const m = /^([@!\-%&+$|#*]?)([^[]*)(?:\[(.*)\])?$/s.exec(first.trim()) || [];
      return { op: m[1] || "", type: (m[2] || "").trim(), sel: m[3], index, tags };
    };
    const has = (n, rule) => split(rule, ",&").every((r) => {
      r = r.trim(); if (!r) return true;
      const h = /^([@!#~\-])([^[]*)(?:\[(.*?)\])?(:HAS\[(.*)\])?$/s.exec(r); if (!h) return true;
      const [, op, key, arg, , deep] = h;
      if (op === "#" || op === "~") { const hit = n.vals.some(([k, v]) => wild(key, k) && (arg === undefined || arg === "" || wild(arg, v))); return op === "#" ? hit : !hit; }
      const hit = n.nodes.some((c) => c.name === key && (!arg || wild(arg, value(c, "name") || "")) && (!deep || has(c, deep)));
      return op === "@" ? hit : !hit;
    });
    const needs = (rule, mods) => split(rule, ",&").every((g) => g.split("|").some((x) => { x = x.trim(); const no = /^!/.test(x); const on = mods.has(x.replace(/^!/, "").toLowerCase()); return no ? !on : on; }));
    // "key:NEEDS[mod]" on a single value: the bare key, or null if it is not wanted.
    const wantedKey = (key, mods) => { const m = /^(.*?):NEEDS\[([^\]]*)\](.*)$/i.exec(key); return !m ? key : needs(m[2], mods) ? m[1] + m[3] : null; };
    // "#$../MODULE[x]/key$" in a value stands for another value. path: the nodes from the top down to this one.
    const filled = (v, path) => (v[0] !== "#" || !v.includes("$") ? v : v.slice(1).replace(/\$([^$]+)\$/g, (whole, where) => {
      let at = [...path];
      const steps = split(where.trim(), "/"), last = steps.pop();
      if (steps[0] === "") { at = at.slice(0, 1); steps.shift(); }
      for (const s of steps) {
        if (s === "..") { at.pop(); continue; }
        if (s[0] === "@" || !at.length) return whole;
        const h = head(s), hits = at[at.length - 1].nodes.filter((c) => c.name === h.type && (!h.sel || wild(h.sel, value(c, "name") || "")) && (h.tags.HAS === undefined || has(c, h.tags.HAS)));
        const next = hits[+(h.index || 0)]; if (!next) return whole;
        at.push(next);
      }
      const m = /^([^,[]+)(?:,(\d+))?(?:\[(\d+)(?:,(.))?\])?$/.exec(last.trim());
      if (!m || !at.length) return whole;
      const hit = at[at.length - 1].vals.filter((x) => x[0] === m[1].trim())[+(m[2] || 0)];
      return !hit ? whole : m[3] === undefined ? hit[1] : (hit[1].split(m[4] || ",")[+m[3]] || "").trim();
    }));
    const fillAll = (n, path) => { const here = [...path, n]; for (const v of n.vals) v[1] = filled(v[1], here); for (const c of n.nodes) fillAll(c, here); return n; };
    const pick = (list, index) => (index === "*" ? list : list.slice(+(index || 0)).slice(0, 1));
    const clean = (n, mods) => {
      const h = head(n.name);
      return { name: h.type || n.name, vals: n.vals.map(([k, v]) => [wantedKey(k, mods), v]).filter(([k]) => k !== null).map(([k, v]) => [k.replace(/^[%&]/, ""), v]), nodes: n.nodes.filter((c) => { const t = head(c.name).tags.NEEDS; return t === undefined || needs(t, mods); }).filter((c) => !/^[!-]/.test(c.name)).map((c) => clean(c, mods)) };
    };
    const apply = (target, patch, mods, above = []) => {
      const here = [...above, target];
      for (const [key0, v0] of patch.vals) {
        const raw = wantedKey(key0, mods), v = filled(v0, here);
        if (raw === null) continue;
        const m = /^([@!\-%&]?)([^,\s]+?)\s*(?:,\s*([\d*]+))?\s*([+\-*/^!]?)$/.exec(raw);
        if (!m) { target.vals.push([raw, v]); continue; }
        const [, op, key, index, math] = m, hits = pick(target.vals.filter((x) => wild(key, x[0])), index);
        if (op === "!" || op === "-") target.vals = target.vals.filter((x) => !(index === undefined ? wild(key, x[0]) : hits.includes(x)));
        else if (op === "@" || (op === "%" && hits.length)) for (const x of hits) {
          if (math === "^") { const [, a, b] = v.split(v[0]); x[1] = x[1].replace(new RegExp(a, "g"), b); }
          else if (math) { const a = +x[1], b = +v; x[1] = String({ "+": a + b, "-": a - b, "*": a * b, "/": a / b, "!": a ** b }[math]); }
          else x[1] = v;
        }
        else if (op === "&" ? !hits.length : true) target.vals.push([key, v]);
      }
      for (const p of patch.nodes) {
        const h = head(p.name);
        if (h.tags.NEEDS !== undefined && !needs(h.tags.NEEDS, mods)) continue;
        if (!h.op) { const c = clean(p, mods); target.nodes.push(c); fillAll(c, here); continue; }
        const all = target.nodes.filter((c) => c.name === h.type && (!h.sel || wild(h.sel, value(c, "name") || "")) && (h.tags.HAS === undefined || has(c, h.tags.HAS)));
        const hits = pick(all, h.index);
        if (h.op === "!" || h.op === "-") target.nodes = target.nodes.filter((c) => !hits.includes(c));
        else if (h.op === "@" || (h.op === "%" && hits.length)) hits.forEach((c) => apply(c, p, mods, here));
        else if (h.op === "+" || h.op === "$") for (const c of hits) { const d = copy(c); target.nodes.push(d); apply(d, p, mods, here); }
        else if (h.op === "%" || (h.op === "&" && !hits.length)) { const d = { name: h.type, vals: h.sel ? [["name", h.sel]] : [], nodes: [] }; target.nodes.push(d); apply(d, p, mods, here); }
      }
    };
      // Runs all patches over all config nodes, in ModuleManager's order.
    // files: [{ nodes }], patches: [node]. Returns the files that changed.
    const run = (files, patches, mods, skip = () => false) => {
      for (const p of patches) { const f = head(p.name).tags.FOR; if (f) mods.add(f.toLowerCase()); }
      const order = (t) => {
        if ("FIRST" in t) return "0"; if ("LAST" in t) return "8" + t.LAST.toLowerCase(); if ("FINAL" in t) return "9";
        for (const [i, k] of ["BEFORE", "FOR", "AFTER"].entries()) if (k in t) return "2" + t[k].toLowerCase() + "\u0001" + i;
        return "1";
      };
      const list = patches.map((node, i) => ({ node, i, h: head(node.name) }))
        .filter(({ h }) => (h.tags.NEEDS === undefined || needs(h.tags.NEEDS, mods)) && ["BEFORE", "AFTER"].every((k) => !(k in h.tags) || mods.has(h.tags[k].toLowerCase())))
        .map((x) => ({ ...x, key: order(x.h.tags) })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.i - b.i));
      const changed = new Set(), byType = new Map(); let applied = 0;
      const add = (file, node) => { if (!byType.has(node.name)) byType.set(node.name, []); byType.get(node.name).push({ file, node }); };
      for (const file of files) for (const node of file.nodes) add(file, node);
      for (const { node: p, h } of list) {
        let hit = false;
        for (const t of [...(byType.get(h.type) || [])]) {
          if (h.sel !== undefined && !wild(h.sel.replace(/,/g, "|"), value(t.node, "name") || "")) continue;
          if (h.tags.HAS !== undefined && !has(t.node, h.tags.HAS)) continue;
          if (skip(t.node, p)) continue;
          hit = true; changed.add(t.file);
          if (h.op === "!" || h.op === "-") { t.file.nodes = t.file.nodes.filter((n) => n !== t.node); byType.set(h.type, byType.get(h.type).filter((x) => x !== t)); }
          else if (h.op === "+" || h.op === "$") { const c = copy(t.node); c.fresh = true; apply(c, p, mods); t.file.nodes.push(c); add(t.file, c); }
          else { apply(t.node, p, mods); t.node.patched = true; }
        }
        if (hit) applied++;
      }
      return { changed, applied };
    };
    // A config node without its :NEEDS and other tags, or null if it is not wanted.
    const plain = (n, mods) => { const t = head(n.name).tags; return t.NEEDS !== undefined && !needs(t.NEEDS, mods) ? null : clean(n, mods); };
    const isPatch = (n) => /^[@+$%!\-|]/.test(n.name);
    return { parse, print, head, has, needs, wild, value, apply, run, plain, isPatch };
  })();

  // Reads a .mu model: its objects, and which material and textures each of them wears.
  const readModel = (bytes) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), decoder = new TextDecoder();
    let p = 0;
    const int = () => { p += 4; return view.getInt32(p - 4, true); }, float = () => { p += 4; return view.getFloat32(p - 4, true); }, skip = (n) => { p += n; };
    const string = () => { let n = 0, shift = 0, b; do { b = bytes[p++]; n |= (b & 127) << shift; shift += 7; } while (b & 128); p += n; return decoder.decode(bytes.subarray(p - n, p)); };
    const floats = (n) => Array.from({ length: n }, float);
    if (int() !== 76543) throw new Error("not a .mu model");
    const version = int(); string();
    const materials = [], textures = [];
    function mesh() {
      const m = { points: null, faces: [] };
      if (int() !== 13) throw new Error("bad mesh");
      const count = int(); skip(4);
      for (let type; (type = int()) !== 22;) {
        if (type === 14) { m.points = new Float32Array(count * 3); for (let i = 0; i < count * 3; i++) m.points[i] = float(); }
        else if (type === 15 || type === 16) { if (type === 15) m.uvAt = p; skip(count * 8); }
        else if (type === 17) skip(count * 12);
        else if (type === 18) skip(count * 16);
        else if (type === 19) { const n = int(), f = new Uint32Array(n); for (let i = 0; i < n; i++) f[i] = int(); m.faces.push(f); }
        else if (type === 20) skip(count * 32);
        else if (type === 21) skip(int() * 64);
        else if (type === 32) skip(count * 4);
        else throw new Error("unknown mesh part " + type);
      }
      return m;
    }
    const list = () => Array.from({ length: int() }, int);
    function material() {
      const m = { name: string(), textures: {} };
      const texture = (key) => { m.textures[key] = int(); skip(16); };
      if (version >= 4) {
        m.shaderAt = p; m.shader = string(); m.shaderEnd = p;
        for (let n = int(); n > 0; n--) { const key = string(), type = int(); if (type < 2) skip(16); else if (type < 4) skip(4); else texture(key); }
        return m;
      }
      const type = int(), T = "t", C = "c", F = "f";
      const has = { 1: [T], 2: [T, C, F], 3: [T, "b"], 4: [T, "b", C, F], 5: [T, "e", C], 6: [T, C, F, "e", C], 7: [T, "b", C, F, "e", C], 8: [T, F], 9: [T, "b", F], 10: [T], 11: [T, F, C, F], 12: [T, C], 13: [T, C], 14: [T, C, F], 15: [T, C, F] }[type];
      if (!has) throw new Error("unknown material " + type);
      for (const x of has) if (x === F) skip(4); else if (x === C) skip(16); else texture({ t: "_MainTex", b: "_BumpMap", e: "_Emissive" }[x]);
      return m;
    }
    function animation() {
      for (let clips = int(); clips > 0; clips--) {
        string(); skip(12 + 12 + 4);
        for (let curves = int(); curves > 0; curves--) { string(); string(); int(); skip(8); skip(int() * 20); }
      }
      string(); skip(1);
    }
    function object(parent) {
      const o = { name: string(), parent, position: floats(3), turn: floats(4), scale: floats(3), children: [], wears: [], mesh: null };
      if (version < 3) skip(4);
      while (p < bytes.length) {
        const type = int();
        if (type === 1) break;
        if (type === 0) o.children.push(object(o));
        else if (type === 2) animation();
        else if (type === 3) { skip(1); mesh(); }
        else if (type === 4) skip(16);
        else if (type === 5) skip(24);
        else if (type === 6) skip(24);
        else if (type === 7) o.mesh = mesh();
        else if (type === 8) { if (version >= 1) skip(2); o.wears = list(); }
        else if (type === 9) { o.wears = list(); skip(24 + 4 + 1); o.skinned = true; for (let n = int(); n > 0; n--) string(); o.mesh = mesh(); }
        else if (type === 10) for (let n = int(); n > 0; n--) materials.push(material());
        else if (type === 12) for (let n = int(); n > 0; n--) { textures.push(string()); skip(4); }
        else if (type === 23) { skip(32); if (version > 1) skip(4); }
        else if (type === 24) { o.tag = string(); o.layer = int(); }
        else if (type === 25) { skip(2); mesh(); }
        else if (type === 26) skip(17);
        else if (type === 27) skip(25);
        else if (type === 28) skip(25);
        else if (type === 29) skip(76);
        else if (type === 30) skip(41);
        else if (type === 31) { skip(286); o.wears = [int()]; }
        else throw new Error("unknown piece " + type + " in " + o.name);
      }
      return o;
    }
    const root = object(null);
    for (const m of materials) for (const k in m.textures) m.textures[k] = textures[m.textures[k]] || null;
    return { root, materials, textures };
  };

  // ---------------------------------------------------------------------------
  // Drag shapes for the parts of imported mods
  //
  // The game photographs every new part from 6 sides to learn how much air it
  // catches. In this port those pictures come out wrong (see fix 4), so this
  // measures the model instead and writes the result into the part's config.
  // ---------------------------------------------------------------------------
  const multiply = (a, b) => { // 3x4 matrices, row by row
    const m = new Float64Array(12);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) m[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
    return m;
  };
  const placed = ([x, y, z, w], [px, py, pz], [sx, sy, sz]) => new Float64Array([
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y - z * w) * sy, 2 * (x * z + y * w) * sz, px,
    2 * (x * y + z * w) * sx, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z - x * w) * sz, py,
    2 * (x * z - y * w) * sx, 2 * (y * z + x * w) * sy, (1 - 2 * (x * x + y * y)) * sz, pz]);
  function turnOf(degrees) { // the game turns around Z, then X, then Y
    const [a, b, c] = degrees.map((d) => d * Math.PI / 360), [sx, cx, sy, cy, sz, cz] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
    return [cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz, cy * cx * sz - sy * sx * cz, cy * cx * cz + sy * sx * sz];
  }
  // pieces: [{ model, place }], hidden: names of objects that don't show.
  function measureDrag(pieces, hidden, SIZE = 96) {
    const corners = [], low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    const walk = (o, above) => {
      if (hidden.has(o.name) || o.tag === "Icon_Only" || o.tag === "Drag_Hidden") return;
      const m = multiply(above, placed(o.turn, o.position, o.scale)), v = o.wears.length && o.mesh && o.mesh.points;
      if (v && !o.skinned) for (const face of o.mesh.faces) for (const i of face) {
        for (let r = 0; r < 3; r++) {
          const c = m[r * 4] * v[i * 3] + m[r * 4 + 1] * v[i * 3 + 1] + m[r * 4 + 2] * v[i * 3 + 2] + m[r * 4 + 3];
          corners.push(c); if (c < low[r]) low[r] = c; if (c > high[r]) high[r] = c;
        }
      }
      for (const c of o.children) walk(c, m);
    };
    for (const { model, place } of pieces) walk(model.root, place);
    if (!corners.length || corners.length > 4e6) return null;
    const size = low.map((l, i) => Math.max(1e-3, high[i] - l)), sides = [];
    for (const axis of [0, 1, 2]) {
      const a = (axis + 1) % 3, b = (axis + 2) % 3, scaleA = SIZE / size[a], scaleB = SIZE / size[b], pixel = size[a] * size[b] / (SIZE * SIZE);
      // Both directions at once: the nearest surface from the front and from the back.
      const front = new Float32Array(SIZE * SIZE).fill(-Infinity), back = new Float32Array(SIZE * SIZE).fill(Infinity), frontFace = new Float32Array(SIZE * SIZE), backFace = new Float32Array(SIZE * SIZE);
      for (let i = 0; i < corners.length; i += 9) {
        const x0 = (corners[i + a] - low[a]) * scaleA, y0 = (corners[i + b] - low[b]) * scaleB, x1 = (corners[i + 3 + a] - low[a]) * scaleA, y1 = (corners[i + 3 + b] - low[b]) * scaleB, x2 = (corners[i + 6 + a] - low[a]) * scaleA, y2 = (corners[i + 6 + b] - low[b]) * scaleB;
        const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
        if (Math.abs(area) < 1e-9) continue;
        const u = [0, 1, 2].map((k) => corners[i + 3 + k] - corners[i + k]), w = [0, 1, 2].map((k) => corners[i + 6 + k] - corners[i + k]);
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], facing = Math.abs(n[axis]) / Math.hypot(...n);
        const z0 = corners[i + axis], z1 = corners[i + 3 + axis], z2 = corners[i + 6 + axis];
        const fromX = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)), toX = Math.min(SIZE - 1, Math.floor(Math.max(x0, x1, x2) - 0.5)), fromY = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)), toY = Math.min(SIZE - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
        for (let y = fromY; y <= toY; y++) for (let x = fromX; x <= toX; x++) {
          const px = x + 0.5, py = y + 0.5, e1 = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / area, e2 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / area;
          if (e1 < 0 || e2 < 0 || e1 + e2 > 1) continue;
          const z = z0 + e1 * (z1 - z0) + e2 * (z2 - z0), at = y * SIZE + x;
          if (z > front[at]) { front[at] = z; frontFace[at] = facing; }
          if (z < back[at]) { back[at] = z; backFace[at] = facing; }
        }
      }
      let count = 0, blunt = 0, bluntBack = 0, deep = 0, deepBack = 0;
      for (let i = 0; i < front.length; i++) if (front[i] > -Infinity) { count++; blunt += frontFace[i]; bluntBack += backFace[i]; deep = Math.max(deep, high[axis] - front[i]); deepBack = Math.max(deepBack, back[i] - low[axis]); }
      const n = count || 1;
      sides.push({ area: count * pixel, blunt: blunt / n, deep: deep + 0.1 }, { area: count * pixel, blunt: bluntBack / n, deep: deepBack + 0.1 });
    }
    return { sides, middle: low.map((l, i) => (l + high[i]) / 2), size };
  }

  // ---------------------------------------------------------------------------
  // Stand-ins for the plugins most part mods need
  //
  // Plugin code can't run here, but much of what it does can be said with the
  // game's own modules. B9PartSwitch's subtypes become the game's part variants,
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
    if (!modules.length) return null;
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

  // Mod sounds are not imported, and some plume effects belong to a plugin.
  const INTAKE = (part) => part.nodes.some((m) => m.name === "MODULE" && m.nodes.some((p) => p.name === "PROPELLANT" && MM.value(p, "name") === "IntakeAir"));
  const isEngine = (m) => m.name === "MODULE" && /^ModuleEngines/.test(MM.value(m, "name") || "");
  function stockEffects(part) {
    let plume = part.vals.some(([k]) => /^fx_/.test(k));
    const jet = INTAKE(part), big = part.nodes.some((m) => isEngine(m) && number(MM.value(m, "maxThrust")) > 150);
    const visit = (n, event) => {
      if (/^MODEL_MULTI_PARTICLE_PERSIST$/.test(n.name)) n.name = "MODEL_MULTI_PARTICLE";
      if (/PARTICLE/.test(n.name) && !/SHURIKEN/.test(n.name)) plume = true;
      if (/^AUDIO/.test(n.name)) for (const v of n.vals) if (v[0] === "clip" && v[1].includes("/") && !/^squad/i.test(v[1])) {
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
    for (const m of part.nodes) if (m.name === "MODULE") { const name = m.vals.find((v) => v[0] === "name"); if (name && RENAMED[name[1]]) name[1] = RENAMED[name[1]]; }
    const hidden = new Set([...(partVariants(part, world) || []), ...listSwitches(part, world)]);
    part.nodes = part.nodes.filter((m) => m.name !== "MODULE" || !FUEL_SWITCHES.has(MM.value(m, "name")));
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

  // ---------------------------------------------------------------------------
  // My mods: import the normal zip of a desktop KSP mod
  //
  // Works for models, textures and configs. Plugin code (.dll) cannot run,
  // because the port's code is compiled ahead of time. The zip is kept in this
  // browser. Unzipping has to wait for the browser, so prepareMods does it while
  // the game downloads, and the game does not start before it is done. The game
  // looks for mods in the same moment it has unpacked its own files, so then
  // applyMods writes everything without waiting for anything.
  // ---------------------------------------------------------------------------
  const KNOWN_MODULES = new Set("ActionModule AdjusterPartModuleBase AutopilotModule AxisGroupsModule AxisTestModule BackgroundEngine CModuleFuelLine CModuleLinkedMesh CModuleStrut CameraFXModule CompoundPartModule ComputerModule ConstructPartModuleFieldsMethod DMModuleScienceAnimateFields DisplayModule DynamicModule DynamicModuleList FXModuleAnimateRCS FXModuleAnimateThrottle FXModuleConstrainPosition FXModuleLookAtConstraint FXModuleParams FXModuleThrottleEffects FlagDecal FlagDecalBackground FlightEngineerModule IActionModule IAnalyticOverheatModule IAnimatedModule IContractObjectiveModule IModule IModuleInfo IScalarModule ISectionModule ITestModule InternalModule KOSNameTag KSPModule KerbalEVA KerbalSeat LaunchClamp MEGUIParameterAwardModule MEGUIParameterDynamicModule MEGUIParameterDynamicModuleList MEGUI_DynamicModule MEGUI_DynamicModuleList MEScoreModule MechJebAR202 MechJebCore MechJebModuleAscentBaseAutopilot MechJebModuleAscentClassicAutopilot MechJebModuleAscentClassicPathMenu MechJebModuleAscentMenu MechJebModuleAscentPSGAutopilot MechJebModuleAscentPSGSettingsMenu MechJebModuleAscentSettings MechJebModuleAscentSettingsMenu MechJebModuleAttitudeAdjustment MechJebModuleAttitudeController MechJebModuleAutonomousSettings MechJebModuleAutonomousWindow MechJebModuleCustomInfoWindow MechJebModuleCustomWindowEditor MechJebModuleDebugArrows MechJebModuleDeployableAntennaController MechJebModuleDeployableController MechJebModuleDockingAutopilot MechJebModuleDockingGuidance MechJebModuleFlightRecorder MechJebModuleFlightRecorderGraph MechJebModuleGuidanceController MechJebModuleHoverslamAutopilot MechJebModuleHoverslamSimulation MechJebModuleInfoItems MechJebModuleLandingAutopilot MechJebModuleLandingGuidance MechJebModuleLandingPredictions MechJebModuleManeuverPlanner MechJebModuleMenu MechJebModuleNodeEditor MechJebModuleNodeExecutor MechJebModulePSGGlueBall MechJebModuleRCSBalancer MechJebModuleRCSBalancerWindow MechJebModuleRCSController MechJebModuleRendezvousAutopilot MechJebModuleRendezvousAutopilotWindow MechJebModuleRendezvousGuidance MechJebModuleRoverController MechJebModuleRoverWindow MechJebModuleSettings MechJebModuleSmartASS MechJebModuleSmartRcs MechJebModuleSolarPanelController MechJebModuleSpinupController MechJebModuleStageStats MechJebModuleStagingController MechJebModuleTargetController MechJebModuleThrustController MechJebModuleThrustWindow MechJebModuleTranslatron MechJebModuleWarpController MechJebModuleWarpHelper MechJebModuleWaypointHelpWindow MechJebModuleWaypointWindow ModuleAblator ModuleActiveRadiator ModuleAeroSurface ModuleAlternator ModuleAnalysisResource ModuleAnchoredDecoupler ModuleAnimateGeneric ModuleAnimateHeat ModuleAnimationGroup ModuleAnimationSetter ModuleAnimatorLandingGear ModuleAsteroid ModuleAsteroidAnalysis ModuleAsteroidDrill ModuleAsteroidInfo ModuleAsteroidResource ModuleBiomeScanner ModuleCargoBay ModuleCargoPart ModuleColorChanger ModuleComet ModuleCometAnalysis ModuleCometDrill ModuleCometInfo ModuleCometResource ModuleCommand ModuleConductionMultiplier ModuleControlSurface ModuleCoreHeat ModuleDataTransmitter ModuleDecouple ModuleDecouplerBase ModuleDeployableAntenna ModuleDeployablePart ModuleDeployableRadiator ModuleDeployableSolarPanel ModuleDisplaceTweak ModuleDockingNode ModuleDragAreaModifier ModuleDragModifier ModuleDynamicNodes ModuleEffectTest ModuleEngines ModuleEnginesExtensions ModuleEnginesFX ModuleEnviroSensor ModuleEvaChute ModuleEvent ModuleExperienceManagement ModuleFlightDisplay ModuleFuelJettison ModuleGPS ModuleGenerator ModuleGimbal ModuleGrappleNode ModuleGroundCommsPart ModuleGroundExpControl ModuleGroundExperiment ModuleGroundPart ModuleGroundSciencePart ModuleHeatEffects ModuleInfo ModuleInventoryPart ModuleJettison ModuleJointMotor ModuleJointMotorTest ModuleJointPivot ModuleKerbNetAccess ModuleLiftingSurface ModuleLight ModuleMirrorPlacement ModuleOrbitalScanner ModuleOrbitalSurveyor ModuleOverheatDisplay ModuleParachute ModulePartFirework ModulePartVariants ModulePhysicMaterial ModuleProbeControlPoint ModuleProceduralFairing ModuleRCS ModuleRCSExtensions ModuleRCSFX ModuleReactionWheel ModuleRelayEnabler ModuleRemoteController ModuleReplace ModuleResource ModuleResourceAutoShiftState ModuleResourceConverter ModuleResourceDrain ModuleResourceHandler ModuleResourceHarvester ModuleResourceIntake ModuleResourceScanner ModuleRobotArmScanner ModuleRoboticController ModuleRoboticRotationServo ModuleRoboticServoHinge ModuleRoboticServoPiston ModuleRoboticServoRotor ModuleRotatingJoint ModuleSAS ModuleSampleCollector ModuleSampleContainer ModuleScienceContainer ModuleScienceConverter ModuleScienceExperiment ModuleScienceLab ModuleSeeThroughObject ModuleServiceModule ModuleSpaceObjectAnalysis ModuleSpaceObjectInfo ModuleSpaceObjectResource ModuleStatusLight ModuleStructuralNode ModuleStructuralNodeToggle ModuleSurfaceFX ModuleTestSubject ModuleToggleCrossfeed ModuleTripLogger ModuleWheelBase ModuleWheelBogey ModuleWheelBrakes ModuleWheelDamage ModuleWheelDeployment ModuleWheelLock ModuleWheelMotor ModuleWheelMotorSteering ModuleWheelSteering ModuleWheelSubmodule ModuleWheelSuspension MultiModeEngine PartModule PartModuleFXSetter PartModuleFields PartModuleFieldsFactory PartModuleList PartModuleUtil PartStatsUpgradeModule ProtoModuleDecoupler ProtoModuleEngine ProtoPartModuleSnapshot ProtoScenarioModule ReadoutModule ReadoutModuleConfigNode RemoteTechAntennaModuleFields RetractableLadder ScalarModuleSetHandler ScenarioModule ScoreModule ScoreModule_Accuracy ScoreModule_Completion ScoreModule_Modifier ScoreModule_Resource ScoreModule_Time SectionModule SectionModuleTS SentinelModule StandaloneInputModuleCustom TapeDriveAnimator TestModule UpgradeModule VesselModule VesselModuleManager VesselModuleWrapper VesselStatePartModuleExtension kOSLightModule kOSProcessor kOSVesselModule v110_WheelModuleOverhaul v180_ModuleAeroSurface v180_ModuleControlSurface".split(" "));
  const GAMEDATA = "/ksp/GameData/";
  const IMAGE = /\.(dds|png|tga|jpe?g|mbm|truecolor)$/i;
  const text = (bytes) => new TextDecoder().decode(bytes);
  const bare = (path) => path.replace(/\.[^./]+$/, "").toLowerCase();
  const folder = (path) => path.slice(0, path.lastIndexOf("/") + 1);
  const values = (node, out = []) => { for (const [, v] of node.vals) out.push(v); for (const c of node.nodes) values(c, out); return out; };

  // --- storage: settings and zips apart, so a changed setting does not copy the zip
  function store(name, mode, work) {
    return new Promise((done, fail) => {
      const open = indexedDB.open("kspweb-mods", 1);
      open.onupgradeneeded = () => { open.result.createObjectStore("mods", { keyPath: "id" }); open.result.createObjectStore("zips"); };
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const db = open.result, t = db.transaction(name, mode), request = work(t.objectStore(name));
        t.oncomplete = () => { db.close(); done(request.result); };
        t.onerror = t.onabort = () => { db.close(); fail(t.error || new Error("could not save")); };
      };
    });
  }
  const listMods = () => store("mods", "readonly", (s) => s.getAll());
  async function saveMod(mod) {
    await store("mods", "readwrite", (s) => s.put(mod));
    rememberMods();
  }
  // The launch has to know right away whether there is anything to add.
  const rememberMods = async () => localStorage.setItem("kspwebMods", (await listMods()).some((m) => m.on) ? "1" : "0");
  async function removeMod(id) {
    await store("mods", "readwrite", (s) => s.delete(id));
    await store("zips", "readwrite", (s) => s.delete(id));
    rememberMods();
    // A pack that only helped this mod goes with it.
    const rest = await listMods(), spare = rest.find((x) => x.helper && !rest.some((y) => (y.needs || []).includes(x.id.slice(PACK.length))));
    if (spare) await removeMod(spare.id);
  }

  // --- zip files, read piece by piece so a big mod does not fill the memory
  async function openZip(blob) {
    const read = async (at, size) => new DataView(await blob.slice(at, at + size).arrayBuffer());
    const start = Math.max(0, blob.size - 65557), tail = await read(start, 65557);
    let end = tail.byteLength - 22;
    while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("This is not a zip file.");
    const count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), at = tail.getUint32(end + 16, true);
    if (count === 0xffff || at === 0xffffffff) throw new Error("This zip is too big to read (zip64).");
    const dir = await read(at, size), entries = [];
    for (let i = 0, p = 0; i < count; i++) {
      if (dir.getUint32(p, true) !== 0x02014b50) throw new Error("This zip is damaged.");
      const n = dir.getUint16(p + 28, true);
      const name = text(new Uint8Array(dir.buffer, p + 46, n)).replace(/\\/g, "/");
      entries.push({ name, locked: dir.getUint16(p + 8, true) & 1, method: dir.getUint16(p + 10, true), packed: dir.getUint32(p + 20, true), size: dir.getUint32(p + 24, true), at: dir.getUint32(p + 42, true) });
      p += 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    }
    const get = async (e) => {
      if (e.locked) throw new Error("This zip has a password.");
      const h = await read(e.at, 30), from = e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const data = blob.slice(from, from + e.packed);
      if (e.method === 0) return new Uint8Array(await data.arrayBuffer());
      if (e.method !== 8) throw new Error("This zip uses a packing method browsers cannot read.");
      return new Uint8Array(await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    };
    // Paths inside GameData, or everything if the zip has no GameData folder.
    // KSP itself never reads these folders. Mods keep optional patches and old parts in there.
    const good = entries.filter((e) => !e.name.endsWith("/") && !e.name.split("/").includes("..") && !/(^|\/)(PluginData|zDeprecated|__MACOSX)\//i.test(e.name));
    const inside = (e) => /^(?:[^/]+\/)?GameData\/(.+)$/i.exec(e.name);
    const list = good.some(inside) ? good.map((e) => ({ e, m: inside(e) })).filter((x) => x.m).map((x) => ({ ...x.e, path: x.m[1] }))
      : good.filter((e) => e.name.includes("/")).map((e) => ({ ...e, path: e.name }));
    return { files: list, all: good, get };
  }

  // "ReStock/Patches/Engine/x.cfg" -> "Engine". Other files belong to no group.
  const groupOf = (path) => { const m = /^[^/]+\/Patches\/([^/]+)\/[^/]+$/i.exec(path); return m && m[1]; };

  // Changes made for a mod's own plugin, which is missing here.
  function withoutPlugin(node, missing, hidden) {
    const known = [];
    for (const c of node.nodes) {
      const name = /^[%&]?MODULE$/.test(c.name) ? MM.value(c, "name") : null;
      if (!name || KNOWN_MODULES.has(name) || REPLACED.has(name)) { known.push(c); continue; }
      const look = c.nodes.filter((n) => n.name === "LOOKATCONSTRAINT");
      if (name === "ModuleRestockConstraints" && look.length) {
        known.push({ name: "MODULE", vals: [["name", "FXModuleLookAtConstraint"]], nodes: look.map((n) => ({ ...n, name: "CONSTRAINTLOOKFX" })) });
        continue;
      }
      if (name === "ModuleRestockDepthMask") hidden.add(MM.value(c, "maskTransform"));
      missing.add(name);
    }
    node.nodes = known;
    return node;
  }
  // This one moves its parts in another way than the game's own module does.
  const NEEDS_PLUGIN = (n) => n.name === "MODULE" && MM.value(n, "name") === "ModuleRestockLinkedMesh";

  // --- Firefly is a plugin, so it can't run here. Its pictures of sparks and smoke can
  // be used for the re-entry flames though, in this order.
  const FIREFLY = ["ChunkSprite", "ChunkSprite1", "SmokeSprite", "SparkSprite"].map((n) => "firefly/assets/textures/" + n.toLowerCase() + ".png");
  const fireflyFiles = (zip) => FIREFLY.map((path) => zip.files.find((f) => f.path.toLowerCase() === path));
  async function fireflyPictures(zip) {
    const size = 256, canvas = document.createElement("canvas"), pen = canvas.getContext("2d", { willReadFrequently: true });
    canvas.width = canvas.height = size;
    const pictures = [];
    for (const f of fireflyFiles(zip)) {
      if (!f) { pictures.push(null); continue; }
      const image = await createImageBitmap(new Blob([await zip.get(f)], { type: "image/png" }));
      pen.clearRect(0, 0, size, size);
      pen.drawImage(image, 0, 0, size, size);
      pictures.push(new Uint8Array(pen.getImageData(0, 0, size, size).data.buffer));
    }
    return pictures;
  }

  // --- import
  // entry: what the catalog says about one of its own packs
  async function importZip(file, entry) {
    const zip = await openZip(file), count = {};
    if (fireflyFiles(zip).some(Boolean)) {
      const mod = { id: "firefly", name: "Firefly", on: true, shrink: 1, groups: {}, size: file.size, parts: 0, patches: 0, pictures: true, missing: [] };
      await store("zips", "readwrite", (s) => s.put(file, mod.id));
      await saveMod(mod);
      return mod;
    }
    const missing = new Set(), hidden = new Set(), groups = {}; let parts = 0, patches = 0;
    for (const f of zip.files) {
      if (!/\.cfg$/i.test(f.path)) continue;
      for (const n of MM.parse(text(await zip.get(f))).nodes) {
        const patch = MM.isPatch(n);
        if (n.name.startsWith("PART")) parts++; else if (patch) patches++; else continue;
        const top = f.path.split("/")[0];
        count[top] = (count[top] || 0) + (patch ? 1 : 1000);
        if (patch && groupOf(f.path)) groups[groupOf(f.path)] = true;
        const needs = MM.head(n.name).tags.NEEDS;
        if (needs === undefined) withoutPlugin(n, missing, hidden);
      }
    }
    const name = Object.keys(count).sort((a, b) => count[b] - count[a])[0] || (entry && entry.name);
    if (!name) throw new Error(zip.all.some((f) => /\.dll$/i.test(f.name) && !/ModuleManager/i.test(f.name)) ? "this mod is only plugin code, and plugins can't run in this port." : "there are no parts or patches in this zip.");
    const mod = { id: name.toLowerCase(), name, on: true, shrink: 1, groups, size: file.size, parts, patches, missing: [...missing].sort() };
    if (entry) Object.assign(mod, { id: PACK + entry.id, name: entry.name, parts: entry.parts, shrink: 0, memory: entry.memory, provides: entry.provides, needs: entry.needs, helper: !!entry.helper });
    await store("zips", "readwrite", (s) => s.put(file, mod.id));
    await saveMod(mod);
    // A fresh copy gets another chance with parts that stopped the loading before.
    const again = skipped(), still = again.filter((url) => !(url.split("/")[0] in count));
    if (still.length < again.length) localStorage.setItem(SKIP, JSON.stringify(still));
    return mod;
  }

  // --- textures: leave out the biggest versions, which a .dds file stores first
  function shrinkTexture(bytes, times) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (bytes.length < 128 || v.getUint32(0, true) !== 0x20534444) return bytes;
    const block = { 0x31545844: 8, 0x33545844: 16, 0x35545844: 16 }[v.getUint32(84, true)];
    let h = v.getUint32(12, true), w = v.getUint32(16, true), mips = v.getUint32(28, true), skip = 0;
    const size = () => Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * block;
    if (!block) return bytes;
    while (times-- > 0 && mips > 1 && Math.min(w, h) > 128) { skip += size(); w >>= 1; h >>= 1; mips--; }
    if (!skip) return bytes;
    const out = new Uint8Array(bytes.length - skip);
    out.set(bytes.subarray(0, 128));
    out.set(bytes.subarray(128 + skip), 128);
    const o = new DataView(out.buffer);
    o.setUint32(12, h, true); o.setUint32(16, w, true); o.setUint32(20, size(), true); o.setUint32(28, mips, true);
    return out;
  }

  // Makes objects inside a .mu model invisible by setting their scale to zero.
  function hideInModel(bytes, names) {
    for (const name of names) {
      const key = [0, 0, 0, 0, name.length, ...new TextEncoder().encode(name)];
      for (let i = bytes.indexOf(name.length); i >= 0; i = bytes.indexOf(name.length, i + 1)) {
        if (i < 4 || !key.every((b, k) => bytes[i - 4 + k] === b)) continue;
        const scale = i + 1 + name.length + 28; // after position and rotation
        if (scale + 12 <= bytes.length) bytes.fill(0, scale, scale + 12);
      }
    }
  }

  // Some models ask for a shader from a plugin. The game can't load those, so
  // they get the closest one of its own.
  const OWN_SHADER = /^(KSP|Legacy Shaders|Mobile|Unlit|Particles|Standard)\b/;
  function stockShaders(bytes) {
    let model;
    try { model = readModel(bytes); } catch (_) { return bytes; }
    const wrong = model.materials.filter((m) => m.shader && !OWN_SHADER.test(m.shader)).sort((a, b) => b.shaderAt - a.shaderAt);
    for (const m of wrong) {
      const name = new TextEncoder().encode(m.textures._BumpMap !== undefined ? "KSP/Bumped Specular" : "KSP/Diffuse");
      const out = new Uint8Array(bytes.length - (m.shaderEnd - m.shaderAt) + name.length + 1);
      out.set(bytes.subarray(0, m.shaderAt)); out[m.shaderAt] = name.length; out.set(name, m.shaderAt + 1);
      out.set(bytes.subarray(m.shaderEnd), m.shaderAt + 1 + name.length);
      bytes = out;
    }
    return bytes;
  }

  // --- the game's files
  const contentOf = (node) => node.contents.slice(0, node.usedBytes);
  function setContent(node, bytes) { node.contents = bytes; node.usedBytes = bytes.length; }
  function filesIn(path, out = []) {
    const dir = findFile(path);
    for (const [name, node] of Object.entries((dir && dir.contents) || {})) {
      if (ArrayBuffer.isView(node.contents) || typeof node.usedBytes === "number") out.push({ path: path + name, node });
      else if (node.contents) filesIn(path + name + "/", out);
    }
    return out;
  }
  function addFile(path, bytes) {
    gameModule.FS_createPath("/", folder(path).slice(1, -1), true, true);
    if (findFile(path)) return setContent(findFile(path), bytes);
    gameModule.FS_createDataFile(folder(path).slice(0, -1), path.slice(path.lastIndexOf("/") + 1), bytes, true, true, true);
  }

  // --- launch, part 1: unzip everything the mods' configs name
  const added = []; // emptied once the game has loaded them
  let prepared = null;
  const PACK = "pack:";
  function setStockOnly(on) {
    try { localStorage.setItem("kspwebStockOnly", on ? "1" : "0"); } catch (_) { /* a private window forgets it */ }
    const button = document.getElementById("tbStockOnly");
    if (!button) return;
    button.setAttribute("aria-pressed", String(on));
    button.querySelector(".tool-label").textContent = on ? "Parts: stock only" : "Parts: stock + mods";
  }
  const stockOnly = () => { try { return localStorage.getItem("kspwebStockOnly") === "1"; } catch (_) { return false; } };
  // Plugins that change other mods' parts. They can't run, so what they would take over has to stay.
  const ABSENT = new Set(["waterfall", "stockwaterfalleffects", "waterfallrestock", "smokescreen", "realplume", "realplume-stock", "jsi", "realfuels", "ferramaerospaceresearch", "texturesunlimited", "000_texturesunlimited", "kiss", "kerbalism"]);
  async function prepareMods(progress) {
    let mods = (await listMods()).filter((m) => m.on && (m.pictures || !stockOnly()));
    const firefly = mods.find((m) => m.pictures);
    if (firefly) try {
      Flames.sprites = await fireflyPictures(await openZip(await store("zips", "readonly", (s) => s.get(firefly.id))));
    } catch (error) { console.error("[KSPWeb Fixes] Firefly pictures:", error); }
    mods = mods.filter((m) => !m.pictures);
    if (!mods.length) return null;
    progress("Reading mods...");
    const present = new Set(["squad"]), blacklist = [], configs = [], lookup = new Map(), byBare = new Map();
    for (const m of mods) {
      m.zip = await openZip(await store("zips", "readonly", (s) => s.get(m.id)));
      for (const f of m.zip.files) if (f.path.includes("/")) present.add(f.path.split("/")[0].toLowerCase());
      for (const name of m.provides || []) present.add(name.toLowerCase());
    }
    for (const name of ABSENT) present.delete(name);
    const taken = new Set(); // mods often bring along the same helper files
    for (const m of mods) for (const f of m.zip.files) {
      const path = f.path.toLowerCase();
      if (taken.has(path)) continue;
      taken.add(path);
      if (/\.(mu|dds|png|tga|jpe?g|mbm|truecolor)$/.test(path)) {
        lookup.set(path, { f, m });
        if (!byBare.has(bare(path))) byBare.set(bare(path), []);
        byBare.get(bare(path)).push(path);
      }
      if (/\.restockblacklist$/.test(path)) blacklist.push(...text(await m.zip.get(f)).split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
      if (!/\.cfg$/.test(path) || m.groups[groupOf(f.path)] === false) continue;
      const bytes = await m.zip.get(f);
      configs.push({ path: f.path, bytes, nodes: MM.parse(text(bytes)).nodes, ready: m.id.startsWith(PACK) });
    }

    // Read them, several at a time. Models name the textures they use.
    const assets = new Map(), uses = new Map(); let done = 0;
    const load = async (paths) => {
      const queue = [...paths].filter((p) => !assets.has(p));
      await Promise.all(Array.from({ length: 6 }, async () => {
        for (let path; (path = queue.pop());) {
          const { f, m } = lookup.get(path);
          let bytes = await m.zip.get(f);
          if (path.endsWith(".mu")) {
            const inside = new TextDecoder("latin1").decode(bytes).toLowerCase(), here = folder(path);
            uses.set(path, [...lookup.keys()].filter((t) => IMAGE.test(t) && folder(t) === here && inside.includes(bare(t).slice(here.length) + ".")));
          } else bytes = shrinkTexture(bytes, m.shrink);
          assets.set(path, { path: f.path, bytes });
          if (++done % 10 === 0) progress("Reading mods: " + done + " files");
        }
      }));
    };
    const wanted = wantedBy(configs.map((c) => ({ ...c, mod: true })), byBare);
    await load([...wanted].filter((p) => p.endsWith(".mu")));
    for (const list of uses.values()) for (const t of list) wanted.add(t);
    await load([...wanted].filter((p) => !p.endsWith(".mu")));
    return { names: mods.map((m) => m.name), folders: new Set([...taken].map((p) => p.split("/")[0])), present, blacklist, configs, byBare, assets, uses };
  }

  // The models and textures that these configs ask for. The rest stays in the zip.
  function wantedBy(files, byBare) {
    const wanted = new Set(), want = (name) => { for (const path of byBare.get(name) || []) wanted.add(path); };
    const models = new Map();
    for (const list of byBare.values()) for (const path of list) {
      if (/\/flags\//.test(path)) wanted.add(path);
      if (path.endsWith(".mu")) models.set(folder(path), [...(models.get(folder(path)) || []), path]);
    }
    for (const f of files) {
      for (const n of f.nodes) for (const v of values(n)) for (const one of v.split(",")) { const s = one.trim().replace(/\\/g, "/").toLowerCase(); want(s); want(bare(s)); }
      // Without a MODEL node, a part or prop uses the model next to its config.
      if (f.mod && f.nodes.some((n) => /^(PART|PROP|INTERNAL)\b/.test(n.name) && !n.nodes.some((c) => c.name === "MODEL"))) {
        const here = folder(f.path.replace(GAMEDATA, "")).toLowerCase();
        for (const path of models.get(here) || []) wanted.add(path);
        // The oldest parts keep their picture in a folder named "textures".
        for (const n of f.nodes) for (const [k, v] of n.vals) if (k === "texture") want(here + "textures/" + bare(v.trim().toLowerCase()));
      }
    }
    return wanted;
  }

  // --- launch, part 2: patch the game's configs and add the files. The game is
  // waiting inside this call, so nothing in here may be asynchronous.
  function applyMods({ names, folders, present, blacklist, configs, byBare, assets, uses }) {
    const missing = new Set(), hidden = new Set(), patches = [], files = [], raw = [];
    for (const f of Object.keys(findFile(GAMEDATA).contents)) present.add(f.toLowerCase());

    // The game's own configs. Translations are big and are never patched here.
    for (const f of filesIn(GAMEDATA)) {
      if (!/\.cfg$/i.test(f.path) || /\/Localization\//i.test(f.path)) continue;
      const nodes = MM.parse(text(contentOf(f.node))).nodes;
      files.push({ path: f.path, node: f.node, nodes, before: new Map(nodes.map((n) => [n, MM.print({ vals: [], nodes: [n] })])) });
    }

    // The mods' configs.
    const skip = new Set(skipped());
    for (const { path, bytes, nodes, ready } of configs) {
      const normal = nodes.filter((n) => !MM.isPatch(n));
      if (ready) for (const n of nodes) n.ready = true;
      patches.push(...nodes.filter(MM.isPatch));
      if (!normal.length) continue;
      if (/\/Localization\//i.test(path)) raw.push([path, bytes]);
      else files.push({ path: GAMEDATA + path, mod: true, nodes: normal.map((n) => MM.plain(n, present)).filter((n) => n && !skip.has(urlOf(GAMEDATA + path, n))) });
    }

    // Mods from the list leave the stock parts alone: half of their changes would
    // need their plugin, and craft should fly the same with and without them.
    const stock = new Set(files.filter((f) => !f.mod).flatMap((f) => f.nodes.filter((n) => n.name === "PART")));
    const { changed, applied } = MM.run(files, patches, present, (part, patch) => patch.nodes.some(NEEDS_PLUGIN) || (patch.ready && stock.has(part) && !/^[+$]/.test(patch.name)));
    const print = (n) => MM.print({ vals: [], nodes: [n] });
    const world = worldOf(files, configs, assets);
    const absent = new Set(), unknown = new Set(), urls = new Set(); let parts = 0, own = 0, dragged = 0, twice = 0, broken = 0, secrets = 0;
    const partName = (n) => (MM.value(n, "name") || "").replace(/_/g, "."), used = new Set();
    for (const f of files) if (!f.mod) for (const n of f.nodes) if (n.name === "PART" && !n.fresh) used.add(partName(n));
    for (const f of files) {
      if (!f.mod && !changed.has(f)) continue;
      f.nodes = f.nodes.filter((n) => {
        const isNew = f.mod || n.fresh; // a new part, maybe a copy of a stock one
        if (n.name !== "PART" || !(isNew || n.patched)) return true;
        const unseen = useStandIns(n, world);
        withoutPlugin(n, missing, hidden);
        // Some packs build on the models of another mod, like ReStock+ on ReStock.
        // Small extras that are not there, like another mod's lamps, are left off.
        if (isNew) {
          let main = true, from = "";
          n.nodes = n.nodes.filter((c) => {
            if (c.name !== "MODEL") return true;
            const v = c.vals.find(([k]) => k === "model"), url = v && world.exactly(v[1].trim().replace(/\\/g, "/"));
            if (url) v[1] = url; // the game minds big and small letters
            else if (main) from = (v ? v[1] : "").split("/")[0] || "?";
            main = false;
            return !!url;
          });
          if (from) { if (present.has(from.toLowerCase())) broken++; else absent.add(from); return false; }
        }
        // Old parts name no model and use the one next to them.
        if (f.mod && !n.fresh && !n.nodes.some((c) => c.name === "MODEL") && !world.modelIn(folder(f.path).slice(GAMEDATA.length))) { broken++; return false; }
        const fuel = isNew && unknownFuel(n, world);
        if (fuel) { unknown.add(fuel); return false; }
        // Two parts with one name mix up every saved craft. The first one stays.
        if (isNew) { if (used.has(partName(n))) { twice++; return false; } used.add(partName(n)); }
        if (!isNew && print(n) === f.before.get(n)) return true; // the patch only added plugin features
        f.write = true;
        parts++;
        if (isNew) { own++; urls.add(urlOf(f.path, n)); }
        // A few mods forgot some English names. "TG_crew" still beats "#LOC_TG_crew_title".
        if (isNew) for (const v of n.vals) if (/^(title|description|manufacturer)$/.test(v[0]) && /^#(?!autoLOC_\d)\S+$/.test(v[1].trim()) && !world.words.has(v[1].trim()))
          v[1] = v[0] === "title" ? (MM.value(n, "name") || "").replace(/[_.\-]+/g, " ").trim() : "";
        if (isNew) try {
          if (!n.nodes.some((c) => c.name === "MODEL")) n.ownModel = world.modelIn(folder(f.path).slice(GAMEDATA.length));
          if (addDrag(n, unseen, world.modelOf, world.chute)) dragged++;
        } catch (error) { log("mods: no drag shape for", MM.value(n, "name") + ":", error.message); }
        // BDArmory's plugin gives its parts a tab of their own. Without it they
        // would be in no tab. Parts that name no tab are hidden on purpose.
        const tab = n.vals.find(([k]) => k === "category");
        if (tab && /^none$/i.test(tab[1]) && MM.value(n, "bdacategory")) tab[1] = "Payload";
        if (isNew) {
          // The Community Category Kit does the same for greenhouses and others.
          const tags = MM.value(n, "tags") || "", secret = (v) => /^(none|-1)$/i.test(v.trim());
          if (tab && secret(tab[1]) && /\bcck-/i.test(world.words.get(tags.trim()) || tags) && !/^true$/i.test(MM.value(n, "TechHidden") || "")) tab[1] = "Utility";
          readable(n, tab);
          if (!tab || secret(tab[1])) secrets++;
        }
        return true;
      });
      if (f.mod || f.nodes.some((n) => (n.patched || n.fresh) && n.name !== "PART")) f.write = true;
    }
    const out = files.filter((f) => f.write);

    const wanted = wantedBy(out, byBare);
    for (const path of [...wanted]) for (const t of uses.get(path) || []) wanted.add(t);
    let count = 0, size = 0;
    for (const path of wanted) {
      const asset = assets.get(path);
      if (!asset) { log("mods: not unzipped:", path); continue; }
      if (path.endsWith(".mu")) { hideInModel(asset.bytes, hidden); asset.bytes = stockShaders(asset.bytes); }
      raw.push([asset.path, asset.bytes, true]);
      count++; size += asset.bytes.length;
    }

    const freed = dropReplaced(blacklist, files);
    for (const f of out) {
      const bytes = new TextEncoder().encode(f.nodes.map(print).join(""));
      if (f.node) setContent(f.node, bytes); else addFile(f.path, bytes);
    }
    for (const [path, bytes, asset] of raw) { addFile(GAMEDATA + path, bytes); if (asset) added.push(GAMEDATA + path); }
    if (secrets) log("mods:", secrets, "parts are in no tab, like their mods want it");
    if (broken) log("mods:", broken, "parts left out, because their model is missing");
    if (absent.size) log("mods: parts left out, because they are built on", [...absent].join(", "));
    if (twice) log("mods:", twice, "parts left out, because another part has the same name");
    if (unknown.size) log("mods: parts left out, because nothing defines their fuel:", [...unknown].join(", "));
    return { names, folders, urls, parts, own, dragged, applied, files: count, size, freed, missing: [...missing], absent: [...absent] };
  }

  // What the stand-ins need to know: fuels, tank types, English names and models.
  function worldOf(files, configs, assets) {
    const fuels = new Map(), tanks = new Map(), words = new Map(), models = new Map(), chute = [];
    for (const f of files) for (const n of f.nodes) {
      if (n.name === "RESOURCE_DEFINITION") fuels.set(MM.value(n, "name"), number(MM.value(n, "unitCost")));
      if (n.name === "B9_TANK_TYPE") tanks.set(MM.value(n, "name"), n);
    }
    for (const { nodes } of configs) for (const n of nodes) if (n.name === "Localization") for (const c of n.nodes) if (c.name === "en-us") for (const [k, v] of c.vals) words.set(k, v);
    const modelOf = (path) => {
      const id = path.toLowerCase();
      if (!models.has(id)) {
        const mod = assets.get(id + ".mu"), stock = !mod && findFile(GAMEDATA + path + ".mu");
        let model = null;
        try { if (mod || stock) model = readModel(mod ? mod.bytes : contentOf(stock)); } catch (error) { log("mods: can't read", path + ":", error.message); }
        models.set(id, model);
      }
      return models.get(id);
    };
    const modelIn = (dir) => { const at = dir.toLowerCase(); for (const path of assets.keys()) if (path.endsWith(".mu") && folder(path) === at) return path.slice(0, -3); return ""; };
    // Parachutes open up, which a model can't show. Use the shape of the game's own.
    const file = findFile("/ksp/userdata/PartDatabase.cfg"), block = file && text(contentOf(file)).split(/^PART\s*$/m).find((b) => b.includes("parachuteMk16/"));
    for (const m of (block || "").matchAll(/cube\s*=\s*((?:SEMI)?DEPLOYED,.+)/g)) chute.push(m[1].trim());
    const exact = new Map(), remember = (path) => exact.set(path.slice(0, -3).toLowerCase(), path.slice(0, -3));
    for (const f of filesIn(GAMEDATA)) if (/\.mu$/i.test(f.path)) remember(f.path.slice(GAMEDATA.length));
    for (const [id, { path }] of assets) if (id.endsWith(".mu")) remember(path);
    return { fuels, tanks, words, modelOf, modelIn, chute, exactly: (url) => exact.get(url.toLowerCase()) };
  }

  // Stock models that a mod replaces only cost memory. Drop one if the mod lists
  // it and no config uses it any more.
  function dropReplaced(blacklist, files) {
    if (!blacklist.length) return 0;
    const rules = blacklist.map((l) => new RegExp("^" + l.replace(/\.(mu|dds|png|tga|mbm)$/i, "").toLowerCase().replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + (l.endsWith("/") ? "" : "$")));
    const used = new Set();
    for (const f of files) for (const n of f.nodes) {
      for (const v of values(n)) for (const one of v.split(",")) { const s = one.trim().replace(/\\/g, "/").toLowerCase(); used.add(s); used.add(bare(s)); }
      if (n.name === "PART" && !n.nodes.some((c) => c.name === "MODEL")) used.add(folder(f.path).slice(GAMEDATA.length).toLowerCase());
    }
    let freed = 0;
    const stock = filesIn(GAMEDATA + "Squad/").filter((f) => /\.(mu|ktex)$/i.test(f.path)).map((f) => ({ ...f, id: bare(f.path.slice(GAMEDATA.length)) }));
    const kept = new Map(); // what the models that stay say about their textures
    for (const f of stock) if (/\.mu$/i.test(f.path) && (used.has(f.id) || used.has(folder(f.id)) || !rules.some((r) => r.test(f.id)))) {
      kept.set(folder(f.id), (kept.get(folder(f.id)) || "") + new TextDecoder("latin1").decode(contentOf(f.node)).toLowerCase());
      f.keep = true;
    }
    for (const f of stock) {
      if (f.keep || used.has(f.id) || !rules.some((r) => r.test(f.id))) continue;
      if (/\.ktex$/i.test(f.path) && (kept.get(folder(f.id)) || "").includes(f.id.slice(folder(f.id).length) + ".")) continue;
      freed += f.node.usedBytes;
      delete f.node.parent.contents[f.node.name];
    }
    return freed;
  }

  const several = (names) => (names.length > 3 ? names.length + " mods" : names.join(" and "));
  function forgetAdded() {
    for (const path of added) { const node = findFile(path); if (node) setContent(node, new Uint8Array(0)); }
    added.length = 0;
  }

  // Called when the launcher starts the game. "Run dependencies" are Emscripten's
  // own way to hold the start until something has loaded.
  function holdForMods(module) {
    if (localStorage.getItem("kspwebMods") !== "1") return;
    module.addRunDependency("kspweb-mods");
    prepareMods((message) => note(message, 0))
      .then((ready) => { prepared = ready; })
      .catch(modsFailed)
      .finally(() => module.removeRunDependency("kspweb-mods"));
  }
  function modsFailed(error) {
    console.error("[KSPWeb Fixes] mods failed:", error);
    note("The mods could not be added: " + error.message, 15);
  }

  let expected = null; // what the game should load, to check that it really did
  function addPrepared() {
    if (!prepared) return;
    const mods = prepared; prepared = null;
    try {
      const result = expected = applyMods(mods);
      watchLoading();
      log("mods:", (result.names.length > 6 ? result.names.length + " mods" : result.names.join(", ")) + ":", result.applied, "patches,", result.own, "new parts,", result.parts - result.own, "changed parts,", result.dragged, "drag shapes,", result.files, "files,", Math.round(result.size / 1e6), "MB, stock files dropped:", Math.round(result.freed / 1e6), "MB");
      if (result.missing.length) log("mods: plugin features left out:", result.missing.join(", "));
      note("Loading " + several(result.names) + "...", 6);
    } catch (error) { modsFailed(error); }
  }

  // One broken part can stop the whole game from loading. Remember its name when
  // that happens, and leave it out the next time.
  const SKIP = "kspwebSkipParts";
  const skipped = () => { try { return JSON.parse(localStorage.getItem(SKIP)) || []; } catch (e) { return []; } };
  // The game skips a part when it does not know its tab or its kind.
  const TABS = ["none", "Propulsion", "Control", "Structural", "Aero", "Utility", "Science", "Pods", "FuelTank", "Engine", "Communication", "Electrical", "Ground", "Thermal", "Payload", "Coupling", "Cargo", "Robotics"];
  function readable(n, tab) {
    if (tab && !/^-?\d+$/.test(tab[1].trim())) tab[1] = TABS.find((t) => t.toLowerCase() === tab[1].trim().toLowerCase()) || (/deprecated|hidden/i.test(tab[1]) ? "none" : "Utility");
    // So does one with "2010.9" or "10,000" where a plain number has to be.
    n.vals = n.vals.filter((v) => {
      const whole = /^(entryCost|subcategory|CrewCapacity|stageOffset|childStageOffset)$/.test(v[0]);
      if (!whole && !/^(cost|mass|rescaleFactor|maxTemp|skinMaxTemp|crashTolerance|breakingForce|breakingTorque|maximum_drag|minimum_drag|angularDrag)$/.test(v[0])) return true;
      if ((whole ? /^[+-]?\d+$/ : /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i).test(v[1].trim())) return true;
      const x = parseFloat(v[1].replace(/(\d),(?=\d{3}\b)/g, "$1"));
      v[1] = String(whole ? Math.round(x) : x);
      return Number.isFinite(x);
    });
    const kind = n.vals.find(([k]) => k === "module");
    if (!kind || /^(Part|CompoundPart)$/.test(kind[1].trim())) return;
    const lift = MM.value(n, "deflectionLiftCoeff");
    if (kind[1].trim() === "Winglet" && lift) n.nodes.push({ name: "MODULE", vals: [["name", "ModuleLiftingSurface"], ["deflectionLiftCoeff", lift], ["dragAtMaxAoA", "0.5"], ["dragAtMinAoA", "0.0"]], nodes: [] });
    kind[1] = "Part";
  }
  const urlOf = (path, n) => path.slice(GAMEDATA.length).replace(/\.cfg$/i, "") + "/" + (MM.value(n, "name") || "");
  let compiling = "", stuckTimer = 0, originalError = null;
  function watchLoading() {
    if (originalError) return;
    originalError = console.error;
    console.error = function (...args) {
      originalError.apply(console, args);
      if (/^PartCompiler: Cannot compile part/.test(String(args[0])) && expected && expected.urls.has(compiling)) { loaded.parts--; loaded.failed.push(compiling.split("/").pop()); }
      if (!compiling || !/Exception|RuntimeError/.test(String(args[0]))) return;
      const at = compiling;
      clearTimeout(stuckTimer);
      stuckTimer = setTimeout(() => { if (compiling === at) stuckOn(at); }, 15000);
    };
  }
  function stopWatching() {
    clearTimeout(stuckTimer);
    if (originalError) console.error = originalError;
    originalError = null; compiling = "";
  }
  function stuckOn(url) {
    const list = skipped(), name = url.split("/").pop(), fixable = !url.startsWith("Squad") && !list.includes(url);
    if (fixable) localStorage.setItem(SKIP, JSON.stringify([...list, url]));
    log("mods: loading stopped at", url);
    note(fixable ? "The part " + name + " stopped the game from loading. Reload the page and press Play. It will be left out." : "A mod stopped the game from loading. Reload the page and turn on “Stock parts only”, or remove the newest mod.", 0);
  }

  // The game names every model and part it loads.
  const loaded = { models: 0, parts: 0, failed: [] };
  function countLoaded(line) {
    if (!expected) return;
    const now = /^PartLoader: Compiling (?:Part|Internal Prop|Internal Space) '(.+)'/.exec(line), model = /^Load\(Model\): '?([^\/']+)\//.exec(line);
    if (now) { compiling = now[1]; if (expected.urls.has(compiling)) loaded.parts++; }
    else if (model && expected.folders.has(model[1].toLowerCase())) loaded.models++;
  }
  function reportLoaded() {
    stopWatching();
    if (!expected) return;
    const { names, parts, own, absent } = expected;
    log("mods: the game loaded", loaded.models, "models and", loaded.parts, "of", own, "new parts");
    if (loaded.failed.length) log("mods: the game skipped", loaded.failed.join(", "));
    if (!loaded.models) note("The game did not load " + several(names) + ".", 15);
    else note(absent.length ? "Some parts were left out. They also need " + absent.join(" and ") + "." : several(names) + " added: " + parts + " parts.", absent.length ? 12 : 6);
    expected = null;
  }

  // --- the "My mods" window in the launcher
  function el(tag, props = {}, ...children) {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...children);
    return e;
  }
  const megabytes = (n) => Math.max(1, Math.round(n / 1e6)) + " MB";

  // What is switched on needs about this much memory in the game.
  const memoryOf = (mod) => mod.memory || Math.round(mod.size * 1.6 / (mod.shrink ? 2 * mod.shrink : 1));
  const ROOM = 0.9e9; // with 1.2 GB, 2100 parts, the main menu had 0.2 of the 4 GB left
  let modsTab = "installed";

  async function showMods(message = "", tab = modsTab) {
    modsTab = tab;
    const old = document.getElementById("kspwebMods"), mods = await listMods().catch(() => null);
    const status = el("p", { id: "kspwebModsStatus", textContent: message });
    status.setAttribute("role", "status");
    const close = () => win.remove();
    const tabs = el("div", { className: "kw-tabs" }, ...[["installed", "Installed (" + (mods || []).length + ")"], ["catalog", "Get part mods"]].map(([id, label]) => {
      const b = el("button", { textContent: label, onclick: () => showMods("", id) });
      b.setAttribute("aria-pressed", String(id === tab));
      return b;
    }));
    const stock = el("input", { type: "checkbox", checked: stockOnly(), onchange: () => { setStockOnly(stock.checked); meter(); } });
    const room = el("p", { className: "kw-small", id: "kspwebModsRoom" });
    async function meter() {
      const on = (await listMods().catch(() => [])).filter((m) => m.on && !m.pictures), size = on.reduce((n, m) => n + memoryOf(m), 0), count = on.filter((m) => !m.helper).length;
      room.textContent = stockOnly() ? "Stock parts only: the game starts without your part mods." : !count ? "No part mods are switched on." : count + (count === 1 ? " mod" : " mods") + " switched on, " + on.reduce((n, m) => n + m.parts, 0).toLocaleString("en") + " parts, about " + megabytes(size) + " of memory." + (size > ROOM ? " That is a lot. If the game runs out of memory, switch some off." : "");
      room.classList.toggle("kw-warn", size > ROOM && !stockOnly());
    }
    const body = el("div", { className: "kw-body" });
    const win = el("div", { id: "kspwebMods", onclick: (e) => { if (e.target === win) close(); }, onkeydown: (e) => { if (e.key === "Escape") close(); } },
      el("div", { className: "kw-box" + (tab === "catalog" ? " kw-wide" : "") },
        el("h2", { textContent: "My mods" }), tabs,
        el("label", { className: "kw-stock" }, stock, el("span", {}, el("strong", { textContent: "Stock parts only" }), " for the fastest loading. Your mods stay installed.")),
        body, status, room,
        el("div", { className: "kw-row kw-end" },
          el("button", { textContent: "Import ZIP...", disabled: !mods, onclick: () => document.getElementById("zipPicker").click() }),
          el("button", { textContent: "Done", onclick: close }))));
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-label", "My mods");
    if (!mods) body.append(el("p", { textContent: "This browser is blocking storage, so mods can't be saved here." }));
    else if (tab === "catalog") showCatalog(body, status, meter, new Map(mods.map((m) => [m.id, m])));
    else body.append(installedList(mods, meter));
    meter();
    if (old) old.remove();
    document.body.append(win);
    win.querySelector(tab === "catalog" ? ".kw-tabs [aria-pressed=true]" : ".kw-end button:last-child").focus();
  }

  function installedList(mods, changed) {
    const change = async (mod, key, value) => { mod[key] = value; await saveMod(mod); changed(); };
    if (!mods.length) return el("p", {}, "No mods yet. Open ", el("strong", { textContent: "Get part mods" }), " to add some with one click, or import the same zip you would download for desktop KSP. Mods that are mostly plugin code won't work.");
    return el("ul", {}, ...mods.map((mod) => {
      const box = el("input", { type: "checkbox", checked: mod.on, onchange: () => change(mod, "on", box.checked) });
      const size = el("select", { onchange: () => change(mod, "shrink", +size.value) },
        ...[["Full textures (most memory)", 0], ["Half size textures", 1], ["Quarter size textures", 2]].map(([label, value]) => el("option", { value, textContent: label, selected: mod.shrink === value })));
      size.setAttribute("aria-label", "Texture size for " + mod.name);
      const names = Object.keys(mod.groups).sort(), fromCatalog = mod.id.startsWith(PACK);
      return el("li", {},
        el("div", { className: "kw-row" },
          el("label", {}, box, el("strong", { textContent: mod.name })), mod.pictures ? el("span", { textContent: "Sparks and smoke for the flames" }) : fromCatalog ? el("span", { textContent: mod.parts ? mod.parts + " parts, " + megabytes(mod.memory) : "Used by other mods" }) : size,
          el("button", { textContent: "Remove", onclick: async () => { await removeMod(mod.id); showMods(mod.name + " was removed."); } })),
        names.length > 1 ? el("details", {}, el("summary", { textContent: "Choose part types" }),
          el("div", { className: "kw-groups" }, ...names.map((name) => {
            const g = el("input", { type: "checkbox", checked: mod.groups[name], onchange: () => { mod.groups[name] = g.checked; saveMod(mod); } });
            return el("label", {}, g, name.replace(/([a-z])([A-Z])/g, "$1 $2"));
          }))) : "",
        mod.missing.length ? el("details", {}, el("summary", { textContent: "Some features need plugin code and won't work (" + mod.missing.length + ")" }), el("p", { textContent: mod.missing.join(", ") })) : "");
    }));
  }

  // The launcher's own "Import ZIP" only pretends to import. Take over its file picker.
  window.addEventListener("change", async (e) => {
    if (!e.target || e.target.id !== "zipPicker") return;
    e.stopImmediatePropagation();
    const files = [...e.target.files], results = [];
    e.target.value = "";
    for (const file of files) {
      await showMods("Importing " + file.name + " (" + megabytes(file.size) + ")...");
      try {
        const mod = await importZip(file);
        results.push(mod.pictures ? "Firefly was imported. Its sparks and smoke will show up in the re-entry flames." : mod.name + " was imported.");
      } catch (error) {
        results.push(file.name + ": " + error.message);
      }
    }
    if (files.length) showMods(results.join(" "));
  }, true);

  function addModsButton() {
    const after = document.getElementById("tbFwd");
    if (!after || document.getElementById("tbMyMods")) return;
    const button = el("button", { className: "tool", id: "tbMyMods", title: "Import and choose your own mods", onclick: () => showMods() });
    button.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 8l9-5 9 5v9l-9 5-9-5z" fill="#e3b11c" stroke="#333"/><path d="M3 8l9 5 9-5M12 13v9" fill="none" stroke="#333"/></svg><span class="tool-label">My mods</span>';
    after.after(button);
    const stock = el("button", { className: "tool", id: "tbStockOnly", title: "Start without part mods. Your mods stay installed.", onclick: () => { setStockOnly(!stockOnly()); if (document.getElementById("kspwebMods")) showMods(); } });
    stock.innerHTML = '<svg viewBox="0 0 24 24"><path d="M13 2L5 13h6l-1 9 8-12h-6z" fill="#ffd257" stroke="#333"/></svg><span class="tool-label"></span>';
    button.after(stock);
    setStockOnly(stockOnly());
    document.head.append(el("style", { textContent: `
      #kspwebMods { position: fixed; inset: 0; z-index: 3000; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.35); font: 14px/1.45 "Segoe UI", system-ui, sans-serif; color: #222; }
      #kspwebMods .kw-box { display: flex; flex-direction: column; width: min(640px, 92vw); max-height: 90vh; overflow: hidden; box-sizing: border-box; padding: 20px; background: #f0f0f0; border: 1px solid #888; border-radius: 6px; box-shadow: 0 8px 30px rgba(0,0,0,.35); }
      #kspwebMods h2 { margin: 0 0 12px; font-size: 20px; } #kspwebMods p { margin: 8px 0; font-size: 14px; } #kspwebMods .kw-small { font-size: 13px; color: #555; }
      #kspwebMods ul { list-style: none; margin: 0; padding: 0; } #kspwebMods li { padding: 12px; margin-bottom: 8px; background: #fff; border: 1px solid #ccc; border-radius: 4px; }
      #kspwebMods .kw-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; } #kspwebMods .kw-row label { flex: 1 1 160px; }
      #kspwebMods .kw-end { justify-content: flex-end; margin-top: 14px; } #kspwebMods label { display: flex; align-items: center; gap: 7px; font-size: 14px; }
      #kspwebMods label:before, #kspwebMods label:after { content: none; } #kspwebMods input[type=checkbox] { position: static; opacity: 1; appearance: auto; width: 16px; height: 16px; margin: 0; }
      #kspwebMods summary { margin-top: 8px; cursor: pointer; font-size: 13px; } #kspwebMods .kw-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; padding: 8px 0 0; }
      #kspwebMods button, #kspwebMods select { font-size: 14px; min-height: 30px; padding: 2px 12px; } #kspwebModsStatus:empty { display: none; } #kspwebModsStatus { font-weight: 600; }
      #kspwebMods .kw-wide { width: min(1060px, 96vw); height: 90vh; } #kspwebMods .kw-body { flex: 1 1 auto; min-height: 80px; overflow: auto; margin-top: 10px; }
      #kspwebMods .kw-tabs { display: flex; gap: 6px; border-bottom: 1px solid #aaa; margin-bottom: 10px; } #kspwebMods .kw-tabs button { border: 1px solid #aaa; border-bottom: 0; border-radius: 4px 4px 0 0; background: #ddd; color: #222; padding: 6px 14px; margin-bottom: -1px; cursor: pointer; }
      #kspwebMods .kw-tabs [aria-pressed=true] { background: #f0f0f0; font-weight: 600; padding-bottom: 7px; } #kspwebMods .kw-stock { flex: none; } #kspwebMods .kw-warn { color: #9a3b00; font-weight: 600; }
      #kspwebMods .kw-tools { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding-bottom: 10px; background: #f0f0f0; } #kspwebMods .kw-tools input { flex: 1 1 200px; min-height: 32px; box-sizing: border-box; padding: 4px 10px; font-size: 14px; border: 1px solid #999; border-radius: 3px; background: #fff; color: #222; }
      #kspwebMods .kw-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(225px, 1fr)); gap: 10px; } #kspwebMods .kw-card { display: flex; flex-direction: column; background: #fff; border: 1px solid #ccc; border-radius: 4px; overflow: hidden; }
      #kspwebMods .kw-card.kw-have { border-color: #3d8b3d; box-shadow: 0 0 0 1px #3d8b3d; } #kspwebMods .kw-card img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; object-fit: cover; background: #2b3038; }
      #kspwebMods .kw-card div { display: flex; flex-direction: column; flex: 1; gap: 3px; padding: 9px 10px 10px; } #kspwebMods .kw-card strong { font-size: 15px; line-height: 1.25; } #kspwebMods .kw-card p { margin: 0; font-size: 13px; line-height: 1.35; } #kspwebMods .kw-card .kw-about { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; margin: 3px 0; }
      #kspwebMods .kw-card button, #kspwebMods .kw-card .kw-open { margin-top: auto; align-self: flex-start; cursor: pointer; } #kspwebMods a { color: #0b4f8a; } #kspwebMods h3 { margin: 22px 0 4px; font-size: 16px; } #kspwebMods .kw-row { flex: none; } #kspwebMods :focus-visible { outline: 2px solid #0b62b0; outline-offset: 1px; }` }));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addModsButton);
  else addModsButton();

  // The catalog's packs hold their models in a smaller form: positions as 16-bit
  // steps, directions as bytes, triangles as differences. This turns one back into
  // a normal .mu file.
  function unpackModel(bytes) {
    if (bytes.length < 8 || text(bytes.subarray(0, 4)) !== "KWM1") return bytes;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), pieces = []; let p = 8, size = 0;
    while (p < bytes.length) {
      const type = bytes[p], n = view.getUint32(p + 1, true); p += 5;
      if (type === 0) { pieces.push(bytes.subarray(p, p + n)); p += n; size += n; continue; }
      const k = bytes[p++];
      if (type === 3) { // triangles: k bytes per number
        const out = new Int32Array(n);
        for (let i = 0, last = 0; i < n; i++) {
          let z = bytes[p + i] | bytes[p + n + i] << 8;
          if (k === 4) z |= bytes[p + 2 * n + i] << 16 | bytes[p + 3 * n + i] << 24;
          out[i] = last = last + (z >>> 1 ^ -(z & 1)) | 0;
        }
        p += n * k; pieces.push(new Uint8Array(out.buffer)); size += n * 4;
        continue;
      }
      const out = new Float32Array(n * k);
      if (type === 1) {
        const low = [], step = [];
        for (let c = 0; c < k; c++) { low.push(view.getFloat32(p + c * 4, true)); step.push(view.getFloat32(p + (k + c) * 4, true)); }
        p += k * 8;
        for (let c = 0; c < k; c++, p += 2 * n) for (let i = 0, last = 0; i < n; i++) { last = last + (bytes[p + i] | bytes[p + n + i] << 8) & 65535; out[i * k + c] = low[c] + last * step[c]; }
      } else if (type === 2) {
        for (let c = 0; c < k; c++, p += n) for (let i = 0, last = 0; i < n; i++) { last = last + bytes[p + i] & 255; out[i * k + c] = (last << 24 >> 24) / 127; }
      } else throw new Error("this pack needs a newer version of the fixes.");
      pieces.push(new Uint8Array(out.buffer)); size += n * k * 4;
    }
    const whole = new Uint8Array(size); let at = 0;
    for (const piece of pieces) { whole.set(piece, at); at += piece.length; }
    return whole;
  }

  // Pictures come as WebP, which is small to download. The graphics card wants DXT
  // blocks: 4x4 pixels as two colors and a pattern. rgba: one picture, size: w x h.
  function dxtBlocks(rgba, w, h, alpha, out, at) {
    const px = new Uint8Array(64);
    for (let by = 0; by < h; by += 4) for (let bx = 0; bx < w; bx += 4) {
      let r0 = 255, g0 = 255, b0 = 255, a0 = 255, r1 = 0, g1 = 0, b1 = 0, a1 = 0, rs = 0, gs = 0, bs = 0;
      for (let i = 0; i < 16; i++) {
        const x = Math.min(w - 1, bx + (i & 3)), y = Math.min(h - 1, by + (i >> 2)), s = (y * w + x) * 4, d = i * 4;
        const r = px[d] = rgba[s], g = px[d + 1] = rgba[s + 1], b = px[d + 2] = rgba[s + 2], a = px[d + 3] = rgba[s + 3];
        rs += r; gs += g; bs += b;
        if (r < r0) r0 = r; if (r > r1) r1 = r; if (g < g0) g0 = g; if (g > g1) g1 = g; if (b < b0) b0 = b; if (b > b1) b1 = b; if (a < a0) a0 = a; if (a > a1) a1 = a;
      }
      if (alpha) {
        out[at] = a1; out[at + 1] = a0;
        let bits = 0, have = 0, p = at + 2; const wide = a1 - a0 || 1;
        for (let i = 0; i < 16; i++) {
          const step = a1 === a0 ? 0 : Math.round((a1 - px[i * 4 + 3]) * 7 / wide); // 0 is the highest, 7 the lowest
          bits |= (step === 0 ? 0 : step === 7 ? 1 : step + 1) << have; have += 3;
          while (have >= 8) { out[p++] = bits & 255; bits >>>= 8; have -= 8; }
        }
        at += 8;
      }
      // The two colors: corners of the box around all pixels, on the diagonal that fits.
      let rg = 0, bg = 0;
      for (let d = 0; d < 64; d += 4) { const g = px[d + 1] * 16 - gs; rg += (px[d] * 16 - rs) * g; bg += (px[d + 2] * 16 - bs) * g; }
      const ir = (r1 - r0) >> 4, ig = (g1 - g0) >> 4, ib = (b1 - b0) >> 4;
      r1 -= ir; r0 += ir; g1 -= ig; g0 += ig; b1 -= ib; b0 += ib;
      if (rg < 0) { const t = r0; r0 = r1; r1 = t; }
      if (bg < 0) { const t = b0; b0 = b1; b1 = t; }
      let c1 = Math.round(r1 * 31 / 255) << 11 | Math.round(g1 * 63 / 255) << 5 | Math.round(b1 * 31 / 255), c0 = Math.round(r0 * 31 / 255) << 11 | Math.round(g0 * 63 / 255) << 5 | Math.round(b0 * 31 / 255), pattern = 0;
      if (c1 < c0) { const t = c0; c0 = c1; c1 = t; }
      if (c1 !== c0) {
        const R = (c1 >> 11) * 255 / 31, G = (c1 >> 5 & 63) * 255 / 63, B = (c1 & 31) * 255 / 31, dr = (c0 >> 11) * 255 / 31 - R, dg = (c0 >> 5 & 63) * 255 / 63 - G, db = (c0 & 31) * 255 / 31 - B, scale = 3 / (dr * dr + dg * dg + db * db);
        for (let i = 15; i >= 0; i--) {
          const t = ((px[i * 4] - R) * dr + (px[i * 4 + 1] - G) * dg + (px[i * 4 + 2] - B) * db) * scale; // 0: first color, 3: second
          pattern = pattern << 2 | (t < 0.5 ? 0 : t < 1.5 ? 2 : t < 2.5 ? 3 : 1);
        }
      }
      out[at] = c1 & 255; out[at + 1] = c1 >> 8; out[at + 2] = c0 & 255; out[at + 3] = c0 >> 8;
      out[at + 4] = pattern & 255; out[at + 5] = pattern >>> 8 & 255; out[at + 6] = pattern >>> 16 & 255; out[at + 7] = pattern >>> 24;
      at += 8;
    }
    return at;
  }
  function makeDds(rgba, w, h, alpha, normal) {
    const block = alpha ? 16 : 8, sizeOf = (a, b) => ((a + 3) >> 2) * ((b + 3) >> 2) * block; let levels = 1, size = 128 + sizeOf(w, h);
    for (let a = w, b = h; a > 1 || b > 1;) { a = Math.max(1, a >> 1); b = Math.max(1, b >> 1); size += sizeOf(a, b); levels++; }
    const out = new Uint8Array(size), head = new DataView(out.buffer);
    [[0, 0x20534444], [4, 124], [8, 0xa1007], [12, h], [16, w], [20, sizeOf(w, h)], [28, levels], [76, 32], [80, normal ? 0x80000004 : 4], [84, alpha ? 0x35545844 : 0x31545844], [108, 0x401008]].forEach(([at, v]) => head.setUint32(at, v, true));
    for (let level = 0, at = 128; level < levels; level++) {
      at = dxtBlocks(rgba, w, h, alpha, out, at);
      const a = Math.max(1, w >> 1), b = Math.max(1, h >> 1), half = new Uint8Array(a * b * 4), dx = w > 1 ? 4 : 0, dy = h > 1 ? w * 4 : 0;
      for (let y = 0, d = 0; y < b; y++) for (let x = 0, s = y * (h > 1 ? 2 : 1) * w * 4; x < a; x++, s += w > 1 ? 8 : 4) for (let c = 0; c < 4; c++, d++) half[d] = (rgba[s + c] + rgba[s + dx + c] + rgba[s + dy + c] + rgba[s + dx + dy + c] + 2) >> 2;
      rgba = half; w = a; h = b;
    }
    return out;
  }
  async function unpackPicture(bytes) {
    if (bytes.length < 12 || text(bytes.subarray(0, 4)) !== "KWP1") return bytes;
    const view = new DataView(bytes.buffer, bytes.byteOffset), w = view.getUint16(4, true), h = view.getUint16(6, true), kind = view.getUint16(8, true), tall = kind ? h * 2 : h;
    const image = await createImageBitmap(new Blob([bytes.subarray(12)], { type: "image/webp" }), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const pen = new OffscreenCanvas(w, tall).getContext("2d", { willReadFrequently: true });
    pen.drawImage(image, 0, 0);
    image.close();
    // The lower half holds the alpha. A normal map only needs two numbers: x in alpha, y in the rest.
    const all = pen.getImageData(0, 0, w, tall).data, rgba = all.subarray(0, w * h * 4);
    if (kind) for (let i = 0, a = w * h * 4; i < rgba.length; i += 4) { rgba[i + 3] = all[a + i]; if (kind === 2) rgba[i] = rgba[i + 2] = rgba[i + 1]; }
    return makeDds(rgba, w, h, kind > 0, kind === 2);
  }

  // A pack as it is downloaded -> a normal zip, so later starts have nothing left to convert.
  async function unpackPack(blob, progress) {
    const zip = await openZip(blob), pieces = [], list = []; let at = 0, done = 0;
    for (const f of zip.files) {
      let bytes = await zip.get(f);
      bytes = /\.mu$/i.test(f.path) ? unpackModel(bytes) : /\.dds$/i.test(f.path) ? await unpackPicture(bytes) : bytes;
      const name = new TextEncoder().encode("GameData/" + f.path), head = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50], [18, bytes.length], [22, bytes.length]].forEach(([o, v]) => head.setUint32(o, v, true));
      head.setUint16(4, 20, true); head.setUint16(6, 0x800, true); head.setUint16(26, name.length, true);
      const entry = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50], [20, bytes.length], [24, bytes.length], [42, at]].forEach(([o, v]) => entry.setUint32(o, v, true));
      entry.setUint16(8, 0x800, true); entry.setUint16(28, name.length, true);
      pieces.push(new Blob([head, name, bytes])); list.push(entry, name);
      at += 30 + name.length + bytes.length;
      if (++done % 8 === 0) { progress(Math.round(done / zip.files.length * 100)); await new Promise((next) => setTimeout(next)); }
    }
    const end = new DataView(new ArrayBuffer(22)), size = list.reduce((n, x) => n + x.byteLength, 0);
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, zip.files.length, true); end.setUint16(10, zip.files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
    return new Blob([...pieces, ...list, end]);
  }



  // ---------------------------------------------------------------------------
  // Part mods to add with one click
  //
  // The packs on this project's own page are smaller copies of mods whose license
  // allows that. mods/catalog.json lists them, together with mods that may not be
  // copied. Those only get a link.
  // ---------------------------------------------------------------------------
  const SHOP = "https://cadealishus.github.io/ksp-at-school/mods/";
  const KINDS = { all: "All kinds", rockets: "Rockets and engines", planes: "Planes", crew: "Crew and pods", stations: "Stations and bases", rovers: "Rovers and wheels", science: "Science and probes", structure: "Structures and decoration" };
  const ORDERS = { popular: ["Most popular", (a, b) => b.popular - a.popular], parts: ["Most parts", (a, b) => b.parts - a.parts], small: ["Smallest first", (a, b) => a.size - b.size], name: ["A to Z", (a, b) => a.name.localeCompare(b.name)] };
  const shopView = { find: "", kind: "all", order: "popular", top: 0 };
  let shop = null, queue = Promise.resolve();
  const working = new Map(); // id -> what its button says
  const loadShop = () => (shop ||= fetch(SHOP + "catalog.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("error " + r.status); return r.json(); }).catch((error) => { shop = null; throw error; }));

  async function download(entry, progress) {
    const response = await fetch(SHOP + entry.file);
    if (!response.ok) throw new Error("error " + response.status);
    const pieces = [], reader = response.body.getReader(); let have = 0;
    for (let r; !(r = await reader.read()).done;) { pieces.push(r.value); have += r.value.length; progress(Math.min(99, Math.round(have / entry.size * 100))); }
    return new Blob(pieces);
  }
  // One after another, so the browser only holds one pack at a time.
  function addFromShop(entry, all, tell) {
    const say = (words) => { working.set(entry.id, words); tell(entry.id); };
    say("Waiting...");
    return queue = queue.then(async () => {
      try {
        const have = new Set((await listMods()).map((m) => m.id));
        for (const e of [...(entry.needs || []).map((id) => all.find((x) => x.id === id)), entry]) {
          if (!e || have.has(PACK + e.id)) continue;
          const blob = await download(e, (percent) => say("Downloading " + percent + "%"));
          await importZip(await unpackPack(blob, (percent) => say("Unpacking " + percent + "%")), e);
        }
      } catch (error) { working.delete(entry.id); tell(entry.id, entry.name + " could not be added: " + error.message); return; }
      working.delete(entry.id);
      tell(entry.id, entry.name + " was added.");
    });
  }

  async function showCatalog(body, status, changed, installed) {
    body.append(el("p", { textContent: "Loading the list..." }));
    let list;
    try { list = await loadShop(); } catch (error) { body.replaceChildren(el("p", { textContent: "The list could not be loaded (" + error.message + "). Check your connection and open this tab again." })); return; }
    const packs = list.mods.filter((m) => !m.helper), cards = new Map();
    const count = el("span"), grid = el("div", { className: "kw-cards" }), links = el("div", { className: "kw-cards" });
    const everything = el("button", {});
    const find = el("input", { type: "search", placeholder: "Search " + packs.length + " mods", value: shopView.find, oninput: () => { shopView.find = find.value; show(); } });
    find.setAttribute("aria-label", "Search mods");
    const select = (key, options, label) => {
      const s = el("select", { onchange: () => { shopView[key] = s.value; show(); } }, ...Object.entries(options).map(([value, x]) => el("option", { value, textContent: Array.isArray(x) ? x[0] : x, selected: shopView[key] === value })));
      s.setAttribute("aria-label", label);
      return s;
    };
    const tell = async (id, message) => { // also runs when this window was closed in between
      if (message) { installed = new Map((await listMods()).map((m) => [m.id, m])); status.textContent = message; changed(); }
      if (cards.has(id)) cards.get(id).update();
      if (message) show();
    };
    function card(m) {
      const have = () => installed.has(PACK + m.id);
      const button = el("button", { onclick: async () => {
        if (!have()) return addFromShop(m, list.mods, tell);
        await removeMod(PACK + m.id);
        tell(m.id, m.name + " was removed.");
      } });
      const box = el("article", { className: "kw-card" }, m.picture ? el("img", { src: SHOP + m.picture, loading: "lazy", alt: "", width: 480, height: 270 }) : "",
        el("div", {}, el("strong", { textContent: m.name }), el("p", { className: "kw-small", textContent: "by " + m.author }), el("p", { className: "kw-about", textContent: m.about, title: m.about }),
          el("p", { textContent: m.parts + (m.parts === 1 ? " part, " : " parts, ") + megabytes(m.size) + " download, " + megabytes(m.memory) + " in the game" }),
          el("p", { className: "kw-small" }, el("a", { href: m.page, target: "_blank", rel: "noopener", textContent: "Mod page" }), " · License: " + m.license), button));
      const update = () => {
        const busy = working.get(m.id);
        button.disabled = !!busy;
        button.textContent = busy || (have() ? "Remove" : "Add");
        button.setAttribute("aria-label", button.textContent + " " + m.name);
        box.classList.toggle("kw-have", have());
      };
      update();
      return { box, update };
    }
    function show() {
      const words = shopView.find.toLowerCase().split(/\s+/).filter(Boolean), fits = (m) => words.every((w) => (m.name + " " + m.author + " " + m.about + " " + (m.id || "")).toLowerCase().includes(w));
      const hits = packs.filter((m) => fits(m) && (shopView.kind === "all" || m.kinds.includes(shopView.kind))).sort(ORDERS[shopView.order][1]);
      for (const m of hits) if (!cards.has(m.id)) cards.set(m.id, card(m));
      grid.replaceChildren(...hits.map((m) => cards.get(m.id).box));
      const fresh = hits.filter((m) => !installed.has(PACK + m.id) && !working.has(m.id)), on = [...installed.values()].filter((m) => m.on).reduce((n, m) => n + memoryOf(m), 0);
      const size = fresh.reduce((n, m) => n + m.size, 0), fitsIn = on + fresh.reduce((n, m) => n + m.memory, 0) <= ROOM;
      count.textContent = hits.length + (hits.length === 1 ? " mod" : " mods");
      everything.hidden = fresh.length < 2;
      everything.disabled = !fitsIn;
      everything.textContent = fitsIn ? "Add all " + fresh.length + " (" + megabytes(size) + ")" : "Too many to add at once";
      everything.onclick = () => { for (const m of fresh) addFromShop(m, list.mods, tell); show(); };
      const out = shopView.kind === "all" ? list.links.filter(fits) : [];
      links.replaceChildren(...out.map((m) => el("article", { className: "kw-card" }, el("div", {}, el("strong", { textContent: m.name }), el("p", { className: "kw-small", textContent: "by " + m.author }), el("p", { className: "kw-about", textContent: m.about, title: m.about }),
        m.parts ? el("p", { className: "kw-small", textContent: m.parts + " parts" }) : "", el("a", { className: "kw-open", href: m.page, target: "_blank", rel: "noopener", textContent: "Open mod page" })))));
      more.hidden = !out.length;
      if (!hits.length && !out.length) grid.append(el("p", { textContent: "No mod fits that." }));
    }
    const more = el("section", {}, el("h3", { textContent: "From their own pages" }), el("p", { textContent: "These may not be copied here. Download the zip from the mod's page, then press Import ZIP." }), links);
    body.replaceChildren(el("div", { className: "kw-tools" }, find, select("kind", KINDS, "Kind of mod"), select("order", ORDERS, "Order"), count, everything), grid, more);
    body.onscroll = () => { shopView.top = body.scrollTop; };
    show();
    body.scrollTop = shopView.top;
  }

  // ---------------------------------------------------------------------------
  // Talking to the game's own code
  //
  // The game was C# before it was compiled, and it still carries a table with the
  // names of its classes, fields and functions. With that table a script can read
  // a field or call a function by its C# name, for example
  //   Game.cls("Orbit").method("SetOrbit", 8)
  // If a name is not there (a new version of the port), it fails with an error
  // instead of writing to the wrong place.
  // ---------------------------------------------------------------------------
  const Game = (() => {
    const u32 = (at) => gameModule.HEAPU32[at >>> 2], i32 = (at) => gameModule.HEAP32[at >>> 2];
    const f32 = (at) => gameModule.HEAPF32[at >>> 2], f64 = (at) => gameModule.HEAPF64[at >>> 3], u8 = (at) => gameModule.HEAPU8[at >>> 0];
    const setU32 = (at, v) => { gameModule.HEAPU32[at >>> 2] = v; }, setF64 = (at, v) => { gameModule.HEAPF64[at >>> 3] = v; }, setF32 = (at, v) => { gameModule.HEAPF32[at >>> 2] = v; };
    const cstr = (at) => { const h = gameModule.HEAPU8, end = h.indexOf(0, at); return text(h.slice(at, Math.min(end, at + 200))); };
    // Places in the engine's own records (Il2CppClass, FieldInfo, MethodInfo).
    const CLASS = { name: 8, space: 12, parent: 44, self: 60, fields: 64, methods: 76, statics: 92 };
    const METHOD = { code: 0, name: 12, owner: 16, params: 46 };
    let names = null; const classes = new Map();

    function findNames() {
      const h = gameModule.HEAPU32;
      for (let i = h.indexOf(0xfab11baf); i >= 0; i = h.indexOf(0xfab11baf, i + 1)) {
        if (h[i + 1] < 27 || h[i + 1] > 40 || h[i + 2] > 4096) continue;
        return { from: i * 4 + h[i + 6], to: i * 4 + h[i + 6] + h[i + 7] };
      }
      throw new Error("the game's name table was not found");
    }
    function namePlace(name) {
      names = names || findNames();
      const h = gameModule.HEAPU8, want = [0, ...new TextEncoder().encode(name), 0];
      for (let i = h.indexOf(want[1], names.from); i >= 0 && i < names.to; i = h.indexOf(want[1], i + 1)) {
        if (want.every((b, k) => h[i - 1 + k] === b)) return i;
      }
      return 0;
    }

    function cls(name, space = "") {
      const key = space + "." + name;
      if (classes.has(key)) return classes.get(key);
      const at = namePlace(name), h = gameModule.HEAPU32;
      for (let i = at ? h.indexOf(at) : -1; i >= 0; i = h.indexOf(at, i + 1)) {
        const c = i * 4 - CLASS.name;
        if (u32(c + CLASS.self) === c && u32(c + CLASS.space) && cstr(u32(c + CLASS.space)) === space) {
          const found = wrap(c, name);
          classes.set(key, found);
          return found;
        }
      }
      throw new Error("the game has no " + name + " yet");
    }

    function wrap(at, name) {
      const fields = new Map();
      for (let c = at; c; c = u32(c + CLASS.parent)) {
        for (let f = u32(c + CLASS.fields); f && u32(f + 8) === c; f += 20) { const n = cstr(u32(f)); if (!fields.has(n)) fields.set(n, u32(f + 12)); }
      }
      const offset = (field) => { if (!fields.has(field)) throw new Error("no " + name + "." + field); return fields.get(field); };
      const methods = new Map();
      const method = (wanted, params) => {
        const key = wanted + "/" + params;
        if (methods.has(key)) return methods.get(key);
        for (let c = at; c; c = u32(c + CLASS.parent)) {
          for (let m = u32(c + CLASS.methods), info; m && (info = u32(m)) && u32(info + METHOD.owner) === c; m += 4) {
            if (u8(info + METHOD.params) !== params || cstr(u32(info + METHOD.name)) !== wanted) continue;
            const code = gameModule.asm.__indirect_function_table.get(u32(info + METHOD.code));
            const call = (...args) => code(...args, info);
            methods.set(key, call);
            return call;
          }
        }
        throw new Error("no " + name + "." + wanted + " with " + params + " values");
      };
      return { at, name, fields, offset, method, statics: () => u32(at + CLASS.statics), isOf: (object) => { for (let c = object ? u32(object) : 0; c; c = u32(c + CLASS.parent)) if (c === at) return true; return false; } };
    }
    const classOf = (object) => { const c = u32(object); if (!classes.has(c)) classes.set(c, wrap(c, cstr(u32(c + CLASS.name)))); return classes.get(c); };
    const at = (object, field) => object + classOf(object).offset(field);
    const stringOf = (s) => (s ? String.fromCharCode(...gameModule.HEAPU16.subarray((s + 12) >>> 1, ((s + 12) >>> 1) + i32(s + 8))) : "");
    const list = (l) => { const size = i32(at(l, "_size")), items = u32(at(l, "_items")); return Array.from({ length: size }, (_, i) => u32(items + 16 + i * 4)); };
    const vec = (p) => [f64(p), f64(p + 8), f64(p + 16)];
    // Values that are bigger than one number travel through the game's stack.
    function withStack(work) {
      const top = gameModule.stackSave();
      try { return work((bytes) => (gameModule.stackAlloc(bytes + 8) + 7) & ~7); } finally { gameModule.stackRestore(top); }
    }
    return { cls, classOf, at, u32, i32, u8, f32, f64, setU32, setF32, setF64, stringOf, list, vec, withStack, cstr };
  })();

  // ---------------------------------------------------------------------------
  // Planet mover (F8 in the game)
  //
  // Land on a planet or moon, aim an engine at the ground and push the whole world.
  // The rules for thrust and crashes are ported from Celestial Body Mover by Clayel
  // (MIT license, https://github.com/Clayell/CelestialBodyMover). The original is a
  // C# plugin, which cannot run in this port, so this calls the same functions of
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

  // ---------------------------------------------------------------------------
  // What it looks like when a planet or moon hits something
  //
  // The moon is replaced by pieces of itself: real objects in the game's far-away
  // space, with the moon's own surface on them. The flash, the fireball and the
  // shock wave are drawn on a see-through picture on top of the game.
  // ---------------------------------------------------------------------------
  const Boom = (() => {
    const { cls, at, u32, u8, f32, setU32, setF32, withStack } = Game, E = "UnityEngine";
    const GO = (m, n) => cls("GameObject", E).method(m, n), TR = (m, n) => cls("Transform", E).method(m, n), RE = (m, n) => cls("Renderer", E).method(m, n);
    const SCALE = 6000; // metres in one unit of far-away space
    const put3 = (p, v) => { v.forEach((n, i) => setF32(p + i * 4, n)); return p; };
    const get3 = (work) => withStack((room) => { const out = room(12); work(out); return [f32(out), f32(out + 4), f32(out + 8)]; });
    const placeOf = (transform) => get3((out) => TR("get_position", 0)(out, transform));
    const transformOf = (object) => GO("get_transform", 0)(object);
    const keep = (object) => { cls("GCHandle", "System.Runtime.InteropServices").method("Alloc", 1)(object); return object; }; // or the game throws it away
    function string(s) {
      const made = cls("String", "System").method("FastAllocateString", 1)(s.length);
      for (let i = 0; i < s.length; i++) gameModule.HEAPU16[((made + 12) >>> 1) + i] = s.charCodeAt(i);
      return made;
    }
    const part = (object, type) => GO("GetComponentByName", 1)(object, string(type));
    const random = (a, b) => a + Math.random() * (b - a);
    const direction = () => { const z = random(-1, 1), a = random(0, 2 * Math.PI), r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; };

    function makePieces(scaledBody, radius, count) {
      const skin = part(scaledBody, "MeshRenderer"), fader = part(scaledBody, "ScaledSpaceFader"), layer = 10, pieces = [];
      let material = 0;
      for (let i = 0; i < count; i++) {
        const object = keep(GO("CreatePrimitive", 1)(0)), transform = keep(transformOf(object)), look = part(object, "MeshRenderer");
        GO("set_layer", 1)(object, layer);
        if (!material && skin) {
          RE("set_sharedMaterial", 1)(look, RE("get_sharedMaterial", 0)(skin));
          material = keep(RE("get_material", 0)(look)); // a copy, because the game fades the original when you are close
          if (fader) cls("Material", E).method("SetFloat", 2)(material, u32(at(fader, "floatName")), 1);
        } else if (material) RE("set_sharedMaterial", 1)(look, material);
        const big = i < 5 ? random(0.5, 0.8) : random(0.08, 0.35), size = [1, random(0.55, 0.95), random(0.6, 1)].map((k) => (k * big * radius) / SCALE);
        withStack((room) => {
          TR("set_localScale", 1)(transform, put3(room(12), size));
          const q = room(16), d = direction(), a = random(0, Math.PI);
          put3(q, d.map((v) => v * Math.sin(a))); setF32(q + 12, Math.cos(a));
          TR("set_rotation", 1)(transform, q);
        });
        pieces.push({ object, transform, size });
      }
      return pieces;
    }

    function camera() {
      const cam = cls("PlanetariumCamera").method("get_Camera", 0)();
      return cam && {
        see: (v) => withStack((room) => { const out = room(12); cls("Camera", E).method("WorldToScreenPoint", 1)(out, cam, put3(room(12), v)); return [f32(out), f32(out + 4), f32(out + 8)]; }),
        angle: cls("Camera", E).method("get_fieldOfView", 0)(cam),
      };
    }

    function rumble() {
      try {
        const audio = new AudioContext(), length = 6 * audio.sampleRate, buffer = audio.createBuffer(1, length, audio.sampleRate), data = buffer.getChannelData(0);
        let low = 0;
        for (let i = 0; i < length; i++) { low += (Math.random() * 2 - 1 - low) * 0.02; data[i] = low * 6 * Math.exp((-3.2 * i) / length) * Math.min(1, i / 800); }
        const source = audio.createBufferSource(), loud = audio.createGain();
        source.buffer = buffer; loud.gain.value = 0.5;
        source.connect(loud).connect(audio.destination);
        source.start(); source.onended = () => audio.close();
      } catch (_) { /* no sound is fine */ }
    }

    // from: direction from the other planet to the one that hits it, in the game's world directions.
    function start({ scaledBody, radius, into, intoRadius, from }) {
      const pieces = makePieces(scaledBody, radius, 46), host = transformOf(u32(at(into, "scaledBody")));
      const touch = from.map((v) => (v * intoRadius) / SCALE), size = radius / SCALE;
      for (const p of pieces) {
        const d = direction(), out = d[0] * from[0] + d[1] * from[1] + d[2] * from[2];
        if (out < 0) d.forEach((_, i) => { d[i] -= 2 * out * from[i]; }); // everything flies away from the ground
        p.at = touch.map((v, i) => v + from[i] * size * 0.6 + d[i] * size * random(0.1, 0.7));
        p.speed = d.map((v, i) => (v * 0.8 + from[i] * 0.5) * size * random(0.25, 1.1));
      }
      const canvas = document.querySelector("canvas"), sky = document.createElement("canvas"), draw = sky.getContext("2d");
      sky.id = "kspwebBoom";
      sky.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:2500;pointer-events:none;mix-blend-mode:screen";
      document.body.append(sky);
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!calm && canvas.animate) canvas.animate(Array.from({ length: 24 }, (_, i) => ({ transform: `translate(${random(-1, 1) * (24 - i) * 0.7}px,${random(-1, 1) * (24 - i) * 0.7}px)` })), { duration: 2200 });
      rumble();
      const begun = performance.now(), LONG = 40;
      let before = begun;
      (function frame() {
        const now = performance.now(), t = (now - begun) / 1000, dt = Math.min(0.2, (now - before) / 1000);
        before = now;
        try {
          const home = placeOf(host);
          for (const p of pieces) {
            p.at = p.at.map((v, i) => v + p.speed[i] * dt);
            const shrink = t > LONG - 8 ? Math.max(0.001, (LONG - t) / 8) : 1;
            withStack((room) => {
              TR("set_position", 1)(p.transform, put3(room(12), p.at.map((v, i) => v + home[i])));
              if (shrink < 1) TR("set_localScale", 1)(p.transform, put3(room(12), p.size.map((v) => v * shrink)));
            });
          }
          paint(t, home);
        } catch (error) { console.error("[KSPWeb Fixes] explosion:", error); return end(); }
        if (t < LONG) requestAnimationFrame(frame); else end();
      })();
      function end() {
        sky.remove();
        for (const p of pieces) try { cls("Object", E).method("Destroy", 1)(p.object); } catch (_) { /* already gone */ }
      }
      function paint(t, home) {
        const w = (sky.width = innerWidth), h = (sky.height = innerHeight), box = canvas.getBoundingClientRect(), scale = box.width / canvas.width, cam = camera();
        const flash = calm ? 0 : Math.max(0, 1 - t / 1.4) ** 2;
        if (flash > 0) { draw.fillStyle = `rgba(255,246,225,${flash})`; draw.fillRect(0, 0, w, h); }
        if (!cam) return;
        const spot = cam.see(touch.map((v, i) => v + home[i]));
        if (spot[2] <= 0) return;
        const x = box.left + spot[0] * scale, y = box.bottom - spot[1] * scale;
        const pixels = box.height / (2 * spot[2] * Math.tan((cam.angle * Math.PI) / 360)); // for one unit at that distance
        const ball = Math.max(14, size * pixels) * (1.2 + 2.6 * (1 - Math.exp(-t / 3))), heat = Math.max(0, 1 - t / 18);
        if (heat > 0) {
          const g = draw.createRadialGradient(x, y, 0, x, y, ball * 1.6);
          g.addColorStop(0, `rgba(255,250,230,${heat})`); g.addColorStop(0.25, `rgba(255,205,110,${0.9 * heat})`);
          g.addColorStop(0.55, `rgba(255,110,30,${0.55 * heat})`); g.addColorStop(1, "rgba(120,20,0,0)");
          draw.fillStyle = g; draw.beginPath(); draw.arc(x, y, ball * 1.6, 0, 7); draw.fill();
        }
        const ring = Math.max(14, size * pixels) * (1 + t * 1.5), thin = Math.max(0, 1 - t / 7);
        if (thin > 0) for (const [wide, light] of [[14, 0.18], [5, 0.45], [1.5, 0.9]]) {
          draw.strokeStyle = `rgba(170,215,255,${light * thin})`; draw.lineWidth = wide * (0.5 + thin);
          draw.beginPath(); draw.ellipse(x, y, ring, ring * 0.42, -0.35, 0, 7); draw.stroke();
        }
      }
    }
    return { start };
  })();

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

  // ---------------------------------------------------------------------------
  // Shared tools for painting into the game's picture
  // ---------------------------------------------------------------------------
  const SHADERS = {"bake.frag":"in vec2 ndc;\nuniform float layer;\nuniform mat3 face;\nlayout(location = 0) out vec4 outputColor;\nfloat worleyFbm(vec3 point, float cells) {\nvec4 n = vec4(\n1.0 - getWorleyNoise(point, cells), 1.0 - getWorleyNoise(point, cells * 2.0),\n1.0 - getWorleyNoise(point, cells * 4.0), 1.0 - getWorleyNoise(point, cells * 8.0));\nreturn dot(vec3(dot(n.xyz, vec3(0.625, 0.25, 0.125)), dot(n.yzw, vec3(0.625, 0.25, 0.125)), dot(n.zw, vec2(0.75, 0.25))), vec3(0.625, 0.25, 0.125));\n}\nvec4 bakeShape(vec3 point) {\nfloat perlin = saturate(getPerlinNoise(point, 8.0, 3));\nvec3 n = vec3(1.0 - getWorleyNoise(point, 8.0), 1.0 - getWorleyNoise(point, 32.0), 1.0 - getWorleyNoise(point, 56.0));\nfloat perlinWorley = remap(perlin, 0.0, 1.0, dot(n, vec3(0.625, 0.25, 0.125)), 1.0);\nreturn vec4(remap(perlinWorley, worleyFbm(point, 8.0) - 1.0, 1.0, 0.0, 1.0));\n}\nfloat weatherFbm(vec3 point, float frequency) {\nfloat sum = 0.0, amplitude = 0.4;\nfor (int i = 0; i < 4; ++i) { sum += amplitude * (1.0 - getWorleyNoise(point, frequency)); frequency *= 2.0; amplitude *= 0.95; }\nreturn sum;\n}\nvec4 bakeWeather(vec3 point) {\nfloat mid = smoothstep(1.0, 1.4, weatherFbm(point + 0.5, 4.0));\nfloat low = saturate(smoothstep(0.8, 1.4, weatherFbm(point, 8.0)) - mid);\nfloat high = smoothstep(-0.5, 0.5, getPerlinNoise(point, vec3(3.0, 9.0, 3.0), 5));\nreturn vec4(low, mid, high, 1.0);\n}\nvec3 perlin3d(vec3 p) {\nreturn vec3(getPerlinNoise(p, 12.0, 3), getPerlinNoise(p.yzx + vec3(-19.1, 33.4, 47.2), 12.0, 3), getPerlinNoise(p.zxy + vec3(74.2, -124.5, 99.4), 12.0, 3));\n}\nvec4 bakeTurbulence(vec3 p) {\nvec2 d = vec2(0.1, 0.0);\nvec3 x0 = perlin3d(p - d.xyy), x1 = perlin3d(p + d.xyy), y0 = perlin3d(p - d.yxy), y1 = perlin3d(p + d.yxy), z0 = perlin3d(p - d.yyx), z1 = perlin3d(p + d.yyx);\nvec3 curl = vec3(y1.z - y0.z - z1.y + z0.y, z1.x - z0.x - x1.z + x0.z, x1.y - x0.y - y1.x + y0.x);\nreturn vec4(0.5 * normalize(curl) + 0.5, 1.0);\n}\nfloat valueFbm(vec3 p, int octaves) {\nfloat sum = 0.0, weight = 0.5, total = 0.0;\nfor (int i = 0; i < octaves; ++i) { sum += weight * noise(p); total += weight; weight *= 0.55; p = p.yzx * 2.03 + 17.7; }\nreturn sum / total;\n}\nvec3 swirl(vec3 n, vec3 centre, float size, float turns, inout float eye) {\ncentre = normalize(centre);\nfloat d = distance(n, centre) / size, a = turns * exp(-d * d * 1.5), s = sin(a), c = cos(a);\nfloat ring = exp(-d * d * 1.2) * smoothstep(0.03, 0.12, d);\neye = max(eye, ring);\nreturn n * c + cross(centre, n) * s + centre * dot(centre, n) * (1.0 - c);\n}\nvec4 bakePlanet(vec3 n) {\nfloat storm = 0.0, unused = 0.0;\nvec3 q = swirl(n, vec3(0.62, 0.42, 0.66), 0.20, 7.0, storm);\nq = swirl(q, vec3(-0.75, -0.38, 0.52), 0.24, -6.5, storm);\nq = swirl(q, vec3(-0.15, 0.62, -0.75), 0.30, 5.0, storm);\nq = swirl(q, vec3(0.45, -0.66, -0.60), 0.34, -5.0, storm);\nq = swirl(q, vec3(0.90, -0.28, -0.35), 0.16, -6.0, storm);\nq = swirl(q, vec3(-0.92, 0.24, -0.30), 0.18, 6.0, storm);\nq = swirl(q, vec3(0.05, 0.93, 0.35), 0.40, 3.5, unused);\nq = swirl(q, vec3(0.10, -0.95, 0.30), 0.42, -3.5, unused);\nvec3 warp = vec3(valueFbm(q * 3.1 + 4.0, 4), valueFbm(q * 3.1 + 21.0, 4), valueFbm(q * 3.1 + 43.0, 4)) - 0.5;\nvec3 w = q + warp * 0.55;\nfloat broad = valueFbm(w * vec3(3.2, 5.6, 3.2) + 8.0, 6);\nfloat fine = valueFbm(w * vec3(11.0, 17.0, 11.0) + 3.0, 5);\nfloat front = pow(1.0 - abs(2.0 * valueFbm(w * vec3(3.0, 5.0, 3.0) + 31.0, 5) - 1.0), 5.0);\nfloat lat = abs(n.y);\nfloat belt = 0.10 * exp(-pow(lat / 0.12, 2.0)) - 0.12 * exp(-pow((lat - 0.36) / 0.13, 2.0)) + 0.08 * exp(-pow((lat - 0.70) / 0.17, 2.0));\nfloat wet = broad + 0.35 * (fine - 0.5) + belt + 0.30 * storm;\nfloat low = smoothstep(0.40, 0.72, wet);\nfloat mid = saturate(smoothstep(0.52, 0.80, wet) + 0.7 * front * smoothstep(0.42, 0.62, wet));\nfloat high = smoothstep(0.45, 0.75, valueFbm(w * vec3(4.0, 8.0, 4.0) + 61.0, 5) + 0.25 * storm + 0.15 * front);\nreturn vec4(low, mid, high, storm);\n}\nvoid main() {\nvec2 uv = ndc * 0.5 + 0.5;\n#if KIND == 0\noutputColor = bakeShape(vec3(uv, layer));\n#elif KIND == 1\noutputColor = vec4(worleyFbm(vec3(uv, layer), 2.0));\n#elif KIND == 2\noutputColor = bakeWeather(vec3(uv, layer));\n#elif KIND == 3\noutputColor = bakeTurbulence(vec3(uv, 0.0));\n#else\noutputColor = bakePlanet(normalize(face * vec3(ndc, 1.0)));\n#endif\n}\n","blend.frag":"in vec2 ndc;\nlayout(location = 0) out vec4 outputColor;\nlayout(location = 1) out float outputDepth;\nuniform sampler2D colorTexture, depthTexture, historyTexture;\nuniform vec3 rayX, rayY, rayZ, moved;\nuniform vec3 oldX, oldY, oldZ;\nuniform vec2 jitter;\nuniform float keep;\nvec4 history(vec2 uv) { return texture(historyTexture, uv); }\nvoid main() {\nivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(colorTexture, 0) - 1;\nvec4 now = texelFetch(colorTexture, at, 0), low = now, high = now, sum = now, squares = now * now;\nfloat depth = texelFetch(depthTexture, at, 0).r;\nfor (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) {\nif (x == 0 && y == 0) continue;\nivec2 q = clamp(at + ivec2(x, y), ivec2(0), last);\nvec4 c = texelFetch(colorTexture, q, 0);\nsum += c; squares += c * c;\ndepth = min(depth, texelFetch(depthTexture, q, 0).r);\n}\nvec3 ray = normalize(rayX * ndc.x + rayY * ndc.y + rayZ);\nvec3 seen = moved + ray * min(depth, 5e5);\nvec3 before = vec3(dot(seen, oldX), dot(seen, oldY), dot(seen, oldZ));\nvec2 uv = before.xy / before.z * 0.5 + 0.5;\noutputDepth = depth;\noutputColor = now;\nif (keep <= 0.0 || before.z <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return;\nvec4 mean = sum / 9.0, spread = sqrt(max(squares / 9.0 - mean * mean, 0.0)) * 1.6 + 1e-4;\noutputColor = mix(now, clamp(history(uv), mean - spread, mean + spread), keep);\n}\n","common.glsl":"#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler3D;\nprecision highp samplerCube;\n#define saturate(x) clamp(x, 0.0, 1.0)\nconst float PI = 3.14159265359;\nconst float RECIPROCAL_PI4 = 0.07957747154;\nfloat remap(float x, float a, float b, float c, float d) { return c + (x - a) / (b - a) * (d - c); }\nfloat remapClamped(float x, float a, float b) { return saturate((x - a) / (b - a)); }\nvec4 remapClamped(vec4 x, vec4 a, vec4 b) { return saturate((x - a) / (b - a)); }\n","march.frag":"in vec2 ndc;\nlayout(location = 0) out vec4 outputColor;\nlayout(location = 1) out float outputDepth;\nuniform vec3 eye, rayX, rayY, rayZ, sun;\nuniform float radius, pixelAngle, maxDistance, noiseShift;\nuniform vec3 shapeOffset;\nuniform vec4 coverage;\nuniform vec3 sunColor, skyColor, airColor;\nuniform float airHeight;\nuniform samplerCube planetTexture;\nuniform sampler3D weatherTexture, shapeTexture, detailTexture;\nuniform sampler2D turbulenceTexture;\nuniform vec4 layerFrom, layerTo;\nuniform float cloudsFrom, cloudsTo, stormTop;\nconst vec4 DENSITY = vec4(0.14, 0.14, 0.0035, 0.0);\nconst vec4 SHAPE_AMOUNT = vec4(1.0, 1.0, 0.4, 0.0), DETAIL_AMOUNT = vec4(1.0, 1.0, 0.0, 0.0);\nconst vec4 FILTER = vec4(0.6, 0.6, 0.5, 0.5);\nconst float WEATHER_SIZE = 42000.0, SHAPE_REPEAT = 0.0003, DETAIL_REPEAT = 0.006;\nstruct Weather { vec4 height; vec4 density; };\nWeather sampleWeather(vec3 position, vec3 up, float height, float lod) {\nWeather w;\nvec4 region = textureLod(planetTexture, up, max(0.0, lod - 7.0));\nw.height = remapClamped(vec4(height), layerFrom, vec4(layerTo.x, mix(layerTo.y, stormTop, region.a), layerTo.zw));\nvec4 local = textureLod(weatherTexture, up * (radius / WEATHER_SIZE), max(0.0, lod - 3.5));\nvec4 amount = vec4(region.xyz * coverage.xyz, 0.0);\nvec4 x = clamp(pow(w.height, vec4(0.35)) * 2.0 - 1.0, -1.0, 1.0);\nvec4 factor = 1.0 - amount * (1.0 - x * x);\nw.density = remapClamped(mix(vec4(local.xyz, 0.0), vec4(1.0), FILTER), factor, factor + FILTER) * step(1e-4, amount);\nreturn w;\n}\nfloat sampleExtinction(Weather w, vec3 position, vec3 up, float lod) {\nvec4 density = w.density;\nvec3 turbulence = vec3(0.0);\n#ifdef TURBULENCE\nif (lod < 2.0) turbulence = 260.0 * (texture(turbulenceTexture, (position.xz + position.y) * 0.00045).rgb * 2.0 - 1.0) * dot(density, remapClamped(w.height, vec4(0.3), vec4(0.0)));\n#endif\nfloat shape = textureLod(shapeTexture, (position + turbulence) * SHAPE_REPEAT + shapeOffset, lod).r;\ndensity = remapClamped(density, vec4(1.0 - shape) * SHAPE_AMOUNT, vec4(1.0));\n#ifdef DETAIL\nif (lod < 2.5) {\nfloat detail = textureLod(detailTexture, (position + turbulence) * DETAIL_REPEAT, lod).r;\nvec4 modifier = mix(vec4(pow(detail, 6.0)), vec4(1.0 - detail), remapClamped(w.height, vec4(0.2), vec4(0.4)));\nmodifier *= DETAIL_AMOUNT * (1.0 - smoothstep(1.5, 2.5, lod));\ndensity = remapClamped(density * 2.0, modifier * 0.5, vec4(1.0));\n} else\n#endif\ndensity = saturate(density * 2.0);\ndensity = saturate(density * DENSITY * (0.75 * w.height + 0.25));\nreturn density.x + density.y + density.z;\n}\nfloat sunDepth(vec3 position, float lod, float jitter) {\nfloat size = 90.0, along = size * jitter, depth = 0.0;\nfor (int i = 0; i < SUN_STEPS; ++i) {\nvec3 p = position + sun * along;\nfloat r = length(p); vec3 up = p / r; float height = r - radius;\nif (height > cloudsTo) break;\nWeather w = sampleWeather(p, up, height, lod);\nif (any(greaterThan(w.density, vec4(1e-5)))) depth += sampleExtinction(w, p, up, lod + 0.5 * float(i)) * size;\nalong += size;\nsize *= 2.0;\n}\nreturn depth;\n}\nvec2 henyeyGreenstein(vec2 g, float cosTheta) {\nvec2 g2 = g * g;\nreturn RECIPROCAL_PI4 * ((1.0 - g2) / max(vec2(1e-7), pow(1.0 + g2 - 2.0 * g * cosTheta, vec2(1.5))));\n}\nfloat multipleScattering(float depth, float cosTheta) {\nfloat sum = 0.0, scale = 1.0;\nfor (int i = 0; i < OCTAVES; ++i) {\nsum += scale * exp(-depth * scale) * dot(henyeyGreenstein(vec2(0.7, -0.2) * scale, cosTheta), vec2(0.5));\nscale *= 0.5;\n}\nreturn sum;\n}\nvec3 sunlightAt(float mu, float height) {\nfloat dip = sqrt(max(0.0, 2.0 * height / radius));\nfloat air = exp(-max(height, 0.0) / airHeight) / (max(mu, 0.0) + 0.15 * pow(max(93.885 - degrees(acos(clamp(mu, 0.0, 1.0))), 1.0), -1.253));\nreturn sunColor * exp(-airColor * min(air, 38.0)) * smoothstep(-dip - 0.03, -dip + 0.03, mu);\n}\nvec3 skylightAt(float mu) {\nvec3 day = skyColor * smoothstep(-0.12, 0.35, mu);\nvec3 dusk = vec3(0.30, 0.16, 0.12) * exp(-pow((mu + 0.02) / 0.11, 2.0)) * 0.6;\nreturn day + dusk + vec3(0.006, 0.009, 0.018);\n}\nvec2 hitSphere(float r, vec3 origin, vec3 ray, float size) {\nfloat b = dot(origin, ray), c = (r - size) * (r + size), d = b * b - c;\nif (d < 0.0) return vec2(-1.0);\nd = sqrt(d);\nreturn vec2(-b - d, -b + d);\n}\nvoid main() {\noutputColor = vec4(0.0);\noutputDepth = 1e7;\nvec3 view = rayX * ndc.x + rayY * ndc.y + rayZ;\nvec3 ray = normalize(view);\nfloat eyeRadius = length(eye), eyeHeight = eyeRadius - radius;\nvec2 ground = hitSphere(eyeRadius, eye, ray, radius), inner = hitSphere(eyeRadius, eye, ray, radius + cloudsFrom), outer = hitSphere(eyeRadius, eye, ray, radius + cloudsTo);\nif (outer.y < 0.0) return;\nfloat from = max(outer.x, 0.0), to = outer.y;\nif (eyeHeight < cloudsFrom) { if (ground.x > 0.0) return; from = max(from, inner.y); }\nelse if (inner.x > 0.0) to = inner.x;\nto = min(to, from + maxDistance);\nif (to <= from) return;\nfloat jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + noiseShift);\nfloat cosTheta = dot(ray, sun);\nfloat footprint = pixelAngle * from;\nfloat size = max(MIN_STEP + 0.006 * from, (to - from) / float(STEPS) * 0.6);\nsize = min(size, 900.0);\nfloat along = from + size * jitter;\nvec3 light = vec3(0.0);\nfloat clear = 1.0, depthSum = 0.0, depthWeight = 0.0;\nfor (int i = 0; i < STEPS; ++i) {\nif (along > to || clear < 0.012) break;\nvec3 position = eye + ray * along;\nfloat r = length(position), height = r - radius;\nvec3 up = position / r;\nfloat lod = max(0.0, log2(pixelAngle * along / 60.0));\nWeather w = sampleWeather(position, up, height, lod);\nif (!any(greaterThan(w.density, vec4(1e-5)))) { along += size * 1.6; size *= 1.012; continue; }\nfloat extinction = sampleExtinction(w, position, up, lod);\nif (extinction > 1e-5) {\nfloat mu = dot(up, sun);\nvec3 sunlight = sunlightAt(mu, height);\nvec3 radiance = skylightAt(mu) * RECIPROCAL_PI4 * (0.5 + 0.5 * saturate(height / layerTo.y)) * 2.0;\nradiance += 0.05 * sunlight * saturate(mu) * RECIPROCAL_PI4 * (1.0 - 0.7 * saturate(height / layerTo.y));\nif (max(sunlight.r, sunlight.b) > 1e-3) radiance += sunlight * multipleScattering(sunDepth(position, lod, jitter), cosTheta);\nradiance *= extinction;\nradiance *= 1.0 - 0.8 * exp(-extinction * 150.0);\nfloat through = exp(-extinction * size);\nlight += clear * (radiance - radiance * through) / max(extinction, 1e-7);\nclear *= through;\ndepthSum += along * clear * (1.0 - through + 1e-3);\ndepthWeight += clear * (1.0 - through + 1e-3);\n}\nsize *= 1.012;\nalong += size;\n}\nfloat alpha = saturate((1.0 - clear) / 0.988);\nif (alpha <= 0.0) return;\nfloat front = depthSum / depthWeight;\nvec2 airShell = hitSphere(eyeRadius, eye, ray, radius + 22000.0);\nfloat airFrom = max(airShell.x, 0.0), airPath = max(front - airFrom, 0.0);\nfloat a = exp(-max(length(eye + ray * airFrom) - radius, 0.0) / airHeight), b = exp(-max(length(eye + ray * front) - radius, 0.0) / airHeight);\nfloat haze = exp(-airPath * mix(a, b, 0.5) * coverage.w);\noutputColor = vec4(light, alpha) * haze;\noutputDepth = front;\n}\n","noise.glsl":"vec4 mod289(const vec4 x) {\nreturn x - floor(x * (1.0 / 289.0)) * 289.0;\n}\nvec4 permute(const vec4 v) {\nreturn mod289((v * 34.0 + 1.0) * v);\n}\nvec4 taylorInvSqrt(const vec4 r) {\nreturn 1.79284291400159 - 0.85373472095314 * r;\n}\nvec4 fade(const vec4 v) {\nreturn v * v * v * (v * (v * 6.0 - 15.0) + 10.0);\n}\nfloat perlin(const vec4 position, const vec4 rep) {\nvec4 Pi0 = mod(floor(position), rep);\nvec4 Pi1 = mod(Pi0 + 1.0, rep);\nvec4 Pf0 = fract(position);\nvec4 Pf1 = Pf0 - 1.0;\nvec4 ix = vec4(Pi0.x, Pi1.x, Pi0.x, Pi1.x);\nvec4 iy = vec4(Pi0.y, Pi0.y, Pi1.y, Pi1.y);\nvec4 iz0 = vec4(Pi0.z);\nvec4 iz1 = vec4(Pi1.z);\nvec4 iw0 = vec4(Pi0.w);\nvec4 iw1 = vec4(Pi1.w);\nvec4 ixy = permute(permute(ix) + iy);\nvec4 ixy0 = permute(ixy + iz0);\nvec4 ixy1 = permute(ixy + iz1);\nvec4 ixy00 = permute(ixy0 + iw0);\nvec4 ixy01 = permute(ixy0 + iw1);\nvec4 ixy10 = permute(ixy1 + iw0);\nvec4 ixy11 = permute(ixy1 + iw1);\nvec4 gx00 = ixy00 / 7.0;\nvec4 gy00 = floor(gx00) / 7.0;\nvec4 gz00 = floor(gy00) / 6.0;\ngx00 = fract(gx00) - 0.5;\ngy00 = fract(gy00) - 0.5;\ngz00 = fract(gz00) - 0.5;\nvec4 gw00 = vec4(0.75) - abs(gx00) - abs(gy00) - abs(gz00);\nvec4 sw00 = step(gw00, vec4(0));\ngx00 -= sw00 * (step(0.0, gx00) - 0.5);\ngy00 -= sw00 * (step(0.0, gy00) - 0.5);\nvec4 gx01 = ixy01 / 7.0;\nvec4 gy01 = floor(gx01) / 7.0;\nvec4 gz01 = floor(gy01) / 6.0;\ngx01 = fract(gx01) - 0.5;\ngy01 = fract(gy01) - 0.5;\ngz01 = fract(gz01) - 0.5;\nvec4 gw01 = vec4(0.75) - abs(gx01) - abs(gy01) - abs(gz01);\nvec4 sw01 = step(gw01, vec4(0.0));\ngx01 -= sw01 * (step(0.0, gx01) - 0.5);\ngy01 -= sw01 * (step(0.0, gy01) - 0.5);\nvec4 gx10 = ixy10 / 7.0;\nvec4 gy10 = floor(gx10) / 7.0;\nvec4 gz10 = floor(gy10) / 6.0;\ngx10 = fract(gx10) - 0.5;\ngy10 = fract(gy10) - 0.5;\ngz10 = fract(gz10) - 0.5;\nvec4 gw10 = vec4(0.75) - abs(gx10) - abs(gy10) - abs(gz10);\nvec4 sw10 = step(gw10, vec4(0.0));\ngx10 -= sw10 * (step(0.0, gx10) - 0.5);\ngy10 -= sw10 * (step(0.0, gy10) - 0.5);\nvec4 gx11 = ixy11 / 7.0;\nvec4 gy11 = floor(gx11) / 7.0;\nvec4 gz11 = floor(gy11) / 6.0;\ngx11 = fract(gx11) - 0.5;\ngy11 = fract(gy11) - 0.5;\ngz11 = fract(gz11) - 0.5;\nvec4 gw11 = vec4(0.75) - abs(gx11) - abs(gy11) - abs(gz11);\nvec4 sw11 = step(gw11, vec4(0.0));\ngx11 -= sw11 * (step(0.0, gx11) - 0.5);\ngy11 -= sw11 * (step(0.0, gy11) - 0.5);\nvec4 g0000 = vec4(gx00.x, gy00.x, gz00.x, gw00.x);\nvec4 g1000 = vec4(gx00.y, gy00.y, gz00.y, gw00.y);\nvec4 g0100 = vec4(gx00.z, gy00.z, gz00.z, gw00.z);\nvec4 g1100 = vec4(gx00.w, gy00.w, gz00.w, gw00.w);\nvec4 g0010 = vec4(gx10.x, gy10.x, gz10.x, gw10.x);\nvec4 g1010 = vec4(gx10.y, gy10.y, gz10.y, gw10.y);\nvec4 g0110 = vec4(gx10.z, gy10.z, gz10.z, gw10.z);\nvec4 g1110 = vec4(gx10.w, gy10.w, gz10.w, gw10.w);\nvec4 g0001 = vec4(gx01.x, gy01.x, gz01.x, gw01.x);\nvec4 g1001 = vec4(gx01.y, gy01.y, gz01.y, gw01.y);\nvec4 g0101 = vec4(gx01.z, gy01.z, gz01.z, gw01.z);\nvec4 g1101 = vec4(gx01.w, gy01.w, gz01.w, gw01.w);\nvec4 g0011 = vec4(gx11.x, gy11.x, gz11.x, gw11.x);\nvec4 g1011 = vec4(gx11.y, gy11.y, gz11.y, gw11.y);\nvec4 g0111 = vec4(gx11.z, gy11.z, gz11.z, gw11.z);\nvec4 g1111 = vec4(gx11.w, gy11.w, gz11.w, gw11.w);\nvec4 norm00 = taylorInvSqrt(\nvec4(dot(g0000, g0000), dot(g0100, g0100), dot(g1000, g1000), dot(g1100, g1100))\n);\ng0000 *= norm00.x;\ng0100 *= norm00.y;\ng1000 *= norm00.z;\ng1100 *= norm00.w;\nvec4 norm01 = taylorInvSqrt(\nvec4(dot(g0001, g0001), dot(g0101, g0101), dot(g1001, g1001), dot(g1101, g1101))\n);\ng0001 *= norm01.x;\ng0101 *= norm01.y;\ng1001 *= norm01.z;\ng1101 *= norm01.w;\nvec4 norm10 = taylorInvSqrt(\nvec4(dot(g0010, g0010), dot(g0110, g0110), dot(g1010, g1010), dot(g1110, g1110))\n);\ng0010 *= norm10.x;\ng0110 *= norm10.y;\ng1010 *= norm10.z;\ng1110 *= norm10.w;\nvec4 norm11 = taylorInvSqrt(\nvec4(dot(g0011, g0011), dot(g0111, g0111), dot(g1011, g1011), dot(g1111, g1111))\n);\ng0011 *= norm11.x;\ng0111 *= norm11.y;\ng1011 *= norm11.z;\ng1111 *= norm11.w;\nfloat n0000 = dot(g0000, Pf0);\nfloat n1000 = dot(g1000, vec4(Pf1.x, Pf0.y, Pf0.z, Pf0.w));\nfloat n0100 = dot(g0100, vec4(Pf0.x, Pf1.y, Pf0.z, Pf0.w));\nfloat n1100 = dot(g1100, vec4(Pf1.x, Pf1.y, Pf0.z, Pf0.w));\nfloat n0010 = dot(g0010, vec4(Pf0.x, Pf0.y, Pf1.z, Pf0.w));\nfloat n1010 = dot(g1010, vec4(Pf1.x, Pf0.y, Pf1.z, Pf0.w));\nfloat n0110 = dot(g0110, vec4(Pf0.x, Pf1.y, Pf1.z, Pf0.w));\nfloat n1110 = dot(g1110, vec4(Pf1.x, Pf1.y, Pf1.z, Pf0.w));\nfloat n0001 = dot(g0001, vec4(Pf0.x, Pf0.y, Pf0.z, Pf1.w));\nfloat n1001 = dot(g1001, vec4(Pf1.x, Pf0.y, Pf0.z, Pf1.w));\nfloat n0101 = dot(g0101, vec4(Pf0.x, Pf1.y, Pf0.z, Pf1.w));\nfloat n1101 = dot(g1101, vec4(Pf1.x, Pf1.y, Pf0.z, Pf1.w));\nfloat n0011 = dot(g0011, vec4(Pf0.x, Pf0.y, Pf1.z, Pf1.w));\nfloat n1011 = dot(g1011, vec4(Pf1.x, Pf0.y, Pf1.z, Pf1.w));\nfloat n0111 = dot(g0111, vec4(Pf0.x, Pf1.y, Pf1.z, Pf1.w));\nfloat n1111 = dot(g1111, Pf1);\nvec4 fade_xyzw = fade(Pf0);\nvec4 n_0w = mix(vec4(n0000, n1000, n0100, n1100), vec4(n0001, n1001, n0101, n1101), fade_xyzw.w);\nvec4 n_1w = mix(vec4(n0010, n1010, n0110, n1110), vec4(n0011, n1011, n0111, n1111), fade_xyzw.w);\nvec4 n_zw = mix(n_0w, n_1w, fade_xyzw.z);\nvec2 n_yzw = mix(n_zw.xy, n_zw.zw, fade_xyzw.y);\nfloat n_xyzw = mix(n_yzw.x, n_yzw.y, fade_xyzw.x);\nreturn 2.2 * n_xyzw;\n}\nfloat hash(const float n) {\nreturn fract(sin(n + 1.951) * 43758.5453);\n}\nfloat noise(const vec3 x) {\nvec3 p = floor(x);\nvec3 f = fract(x);\nf = f * f * (3.0 - 2.0 * f);\nfloat n = p.x + p.y * 57.0 + 113.0 * p.z;\nreturn mix(\nmix(mix(hash(n + 0.0), hash(n + 1.0), f.x), mix(hash(n + 57.0), hash(n + 58.0), f.x), f.y),\nmix(\nmix(hash(n + 113.0), hash(n + 114.0), f.x),\nmix(hash(n + 170.0), hash(n + 171.0), f.x),\nf.y\n),\nf.z\n);\n}\nfloat getWorleyNoise(const vec3 p, const float cellCount) {\nvec3 cell = p * cellCount;\nfloat d = 1.0e10;\nfor (int x = -1; x <= 1; ++x) {\nfor (int y = -1; y <= 1; ++y) {\nfor (int z = -1; z <= 1; ++z) {\nvec3 tp = floor(cell) + vec3(x, y, z);\ntp = cell - tp - noise(mod(tp, cellCount / 1.0));\nd = min(d, dot(tp, tp));\n}\n}\n}\nreturn clamp(d, 0.0, 1.0);\n}\nfloat getPerlinNoise(const vec3 point, const vec3 frequency, const int octaveCount) {\nconst float octaveFrequencyFactor = 2.0;\nfloat sum = 0.0;\nfloat roughness = 0.5;\nfloat weightSum = 0.0;\nfloat weight = 1.0;\nvec3 nextFrequency = frequency;\nfor (int i = 0; i < octaveCount; ++i) {\nvec4 p = vec4(point.x, point.y, point.z, 0.0) * vec4(nextFrequency, 1.0);\nfloat value = perlin(p, vec4(nextFrequency, 1.0));\nsum += value * weight;\nweightSum += weight;\nweight *= roughness;\nnextFrequency *= octaveFrequencyFactor;\n}\nreturn sum / weightSum;\n}\nfloat getPerlinNoise(const vec3 point, const float frequency, const int octaveCount) {\nreturn getPerlinNoise(point, vec3(frequency), octaveCount);\n}\n","screen.frag":"in vec2 ndc;\nout vec4 outputColor;\nuniform sampler2D colorTexture, depthTexture;\nuniform vec4 projection;\nuniform vec3 rayX, rayY, rayZ;\nuniform float exposure, unit, lift;\nvoid main() {\nvec2 uv = ndc * 0.5 + 0.5;\nvec4 c = texture(colorTexture, uv);\nif (c.a < 0.002) discard;\nvec3 color = 1.0 - exp(-c.rgb / c.a * exposure);\noutputColor = vec4(pow(color, vec3(1.0 / 2.2)), 1.0) * c.a;\nfloat along = texture(depthTexture, uv).r;\nalong = max(along * (1.0 - lift), 1.0) / length(vec3(ndc.x * projection.z, ndc.y * projection.w, 1.0)) / unit;\nfloat z = (projection.x * -along + projection.y) / along;\ngl_FragDepth = clamp(z * 0.5 + 0.5, 0.0, 0.99999);\n}\n","screen.vert":"#version 300 es\nout vec2 ndc;\nvoid main() {\nndc = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);\ngl_Position = vec4(ndc, 0.0, 1.0);\n}\n","blocked.frag":"in vec2 ndc;\nout vec4 outputColor;\nuniform sampler2D source;\nvoid main() {\nivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(source, 0) - 1;\nvec3 top = vec3(-10.0);\nfor (int y = -2; y <= 2; ++y) for (int x = -2; x <= 2; ++x) {\nfloat v = texelFetch(source, clamp(at + ivec2(x, y), ivec2(0), last), 0).r;\nif (v > top.x) top = vec3(v, top.xy); else if (v > top.y) top = vec3(top.x, v, top.y); else if (v > top.z) top.z = v;\n}\noutputColor = vec4(texelFetch(source, at, 0).r, top.z, 0.0, 1.0);\n}\n","debris.frag":"precision highp sampler2DArray;\nuniform sampler2DArray sprites;\nin vec3 sprite;\nin vec4 tint;\nin vec3 extra;\nout vec4 outputColor;\nvoid main() {\nvec4 t = texture(sprites, sprite);\nfloat a = t.a * tint.a;\nvec3 color = extra.r > 0.0 ? t.rgb * (extra.r > 1.0 ? extra : vec3(1.0)) + tint.rgb : t.rgb * tint.rgb;\nif (extra.r > 0.0 && extra.r < 1.0) color = min(color, 1.0);\noutputColor = vec4(color * a, a);\n}\n","debris.vert":"uniform vec4 counts;\nuniform vec3 boxX, boxY, boxZ;\nuniform vec3 right, up, back;\nuniform float time, rate, zoomY;\nout vec3 sprite;\nout vec4 tint;\nout vec3 extra;\nfloat random(float a, float b) {\nuvec2 q = uvec2(uint(a) + 17u, uint(b) + 91u) * uvec2(1597334673u, 3812015801u);\nreturn float(((q.x ^ q.y) * 1597334673u) >> 8) / 16777216.0;\n}\nfloat ramp(float x, vec4 at, vec4 v) { return x < at.y ? mix(v.x, v.y, saturate((x - at.x) / (at.y - at.x))) : x < at.z ? mix(v.y, v.z, (x - at.y) / (at.z - at.y)) : mix(v.z, v.w, saturate((x - at.z) / (at.w - at.z))); }\nvec3 burnt(float x, vec3 at, vec3 end) {\nconst vec3 VIOLET = vec3(0.797, 0.546, 1.0), ORANGE = vec3(1.0, 0.279, 0.0), GRAY = vec3(0.575);\nreturn x < at.x ? mix(vec3(1.0), VIOLET, x / at.x) : x < at.y ? mix(VIOLET, ORANGE, (x - at.x) / (at.y - at.x)) : x < at.z ? mix(ORANGE, GRAY, (x - at.y) / (at.z - at.y)) : mix(GRAY, end, (x - at.z) / (1.0 - at.z));\n}\nvoid main() {\ngl_Position = vec4(2.0, 2.0, 2.0, 1.0);\nsprite = vec3(0.0); tint = vec4(0.0); extra = vec3(0.0);\nfloat id = float(gl_InstanceID), n = id;\nint kind = 0;\nfor (int i = 0; i < 3; ++i) if (kind == i && n >= counts[i]) { n -= counts[i]; kind++; }\nfloat luck = random(id, 7.0);\nfloat life = kind == 0 ? mix(0.07, 0.7, luck) : kind == 1 ? mix(0.25, 1.23, luck) : kind == 2 ? mix(0.3, 1.0, luck) : mix(8.0, 10.0, luck);\nfloat turn = time / life + random(id, 3.0), age = fract(turn), seed = id + mod(floor(turn), 4096.0) * 2111.0;\nif (random(seed, 5.0) > rate * (kind == 2 ? 0.65 : 1.0)) return;\nfloat speed = kind == 3 ? 400.0 : mix(kind == 2 ? 15.0 : 30.0, kind == 2 ? 20.0 : 70.0, random(seed, 8.0));\nfloat offset = kind == 0 ? 0.5 * lengthScale : kind == 1 ? 1.24 * lengthScale : kind == 2 ? 1.62 * lengthScale : 2.0 * max(lengthScale * 0.5, 1.0);\nvec3 from = boxX * (random(seed, 11.0) * 2.0 - 1.0) + boxY * (random(seed, 12.0) * 2.0 - 1.0) + boxZ * (random(seed, 13.0) * 2.0 - 1.0);\nfloat gone = age * life;\nvec3 world = middle - wind * (offset + speed * gone) + from + normalize(from + 1e-4) * gone;\nvec3 look = normalize(world - eye), along = wind - look * dot(wind, look), across;\nvec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) - 0.5, size;\nfloat alpha, away = -dot(world - eye, back);\nif (kind == 3) {\nfloat a = mix(0.471, 4.712, random(seed, 61.0));\nalong = right * cos(a) + up * sin(a); across = up * cos(a) - right * sin(a);\nsize = vec2(mix(30.0, 60.0, random(seed, 62.0)) * (age < 0.635 ? mix(0.18, 0.635, age / 0.635) : mix(0.635, 1.0, (age - 0.635) / 0.365)));\nalpha = ramp(age, vec4(0.0, 0.2735, 0.847, 1.0), vec4(0.0, 0.69, 0.2745, 0.0)) * 0.18 * mix(reached(world) ? 0.0 : 1.0, 1.0, age);\ntint = vec4(burnt(age, vec3(0.082, 0.303, 0.768), vec3(1.0)), alpha);\nextra = vec3(0.047);\nsprite.z = 2.0;\n} else {\nfloat flat_ = length(along);\nalong = flat_ > 0.02 ? along / flat_ : up;\nacross = cross(along, look);\nfloat a = random(seed, 62.0), b = random(seed, 63.0);\nsize = (kind == 0 ? vec2(mix(1.0, 1.2, a), mix(0.05, 0.1, b)) : kind == 1 ? vec2(mix(1.5, 1.9, a), mix(0.4, 0.8, b)) : vec2(mix(3.0, 4.0, a), mix(1.0, 2.0, b))) * vec2(max(flat_, 0.1), 1.0);\nsize *= kind == 2 ? (age < 0.915 ? mix(1.0, 0.539, age / 0.915) : mix(0.539, 0.0, (age - 0.915) / 0.085)) : 1.0 - age;\nif (kind == 0) { alpha = ramp(age, vec4(0.0, 0.25, 0.576, 1.0), vec4(0.0, 0.784, 0.863, 0.0)); tint = vec4(vec3(1.0), alpha); extra = vec3(11.43, 9.57, 8.34); }\nelse if (kind == 1) { alpha = age < 0.126 ? mix(0.655, 0.376, age / 0.126) : ramp(age, vec4(0.126, 0.732, 0.847, 1.0), vec4(0.376, 0.655, 0.655, 0.0)); tint = vec4(burnt(age, vec3(0.121, 0.303, 0.609), vec3(0.651)) + 1.13, alpha); }\nelse { alpha = ramp(age, vec4(0.0, 0.212, 0.591, 1.0), vec4(0.0, 0.431, 0.416, 0.0)); tint = vec4(vec3(0.858), alpha); sprite.z = 1.0; }\n}\nsize = min(size, vec2(away * zoomY));\nsprite.xy = corner + 0.5;\ngl_Position = view * vec4(world + along * corner.x * size.x + across * corner.y * size.y, 1.0);\n}\n","entry.glsl":"#version 300 es\nprecision highp float;\nprecision highp int;\n#define saturate(x) clamp(x, 0.0, 1.0)\nuniform sampler2D airstream;\nuniform sampler2D noiseMap;\nuniform mat4 place, view;\nuniform vec3 middle, wind, side, over, eye;\nuniform float radius;\nuniform float strength;\nuniform float fxState;\nuniform float lengthScale;\nvec3 inAirstream(vec3 world) { vec3 d = world - middle; return vec3(dot(d, side), dot(d, over), dot(d, wind)) / radius; }\nbool reached(vec3 world) {\nvec3 p = inAirstream(world);\nif (max(abs(p.x), abs(p.y)) > 1.0) return true;\nreturn textureLod(airstream, p.xy * 0.5 + 0.5, 0.0).g <= p.z + 0.006;\n}\nfloat fresnel(vec3 normal, vec3 toEye, float power) { return pow(1.0 - saturate(dot(normal, toEye)), power); }\n","finish.frag":"in vec2 ndc;\nout vec4 outputColor;\nuniform sampler2D fire, glow;\nuniform float bloom;\nvoid main() {\nvec2 uv = ndc * 0.5 + 0.5;\nvec4 c = texture(fire, uv);\nc.rgb += texture(glow, uv).rgb * bloom;\nif (max(max(c.r, c.g), max(c.b, c.a)) < 0.001) discard;\noutputColor = vec4(c.rgb, saturate(c.a));\n}\n","grain.frag":"in vec2 ndc;\nout vec4 outputColor;\nfloat even(float x) { return 0.494 + x; }\nvoid main() {\nvec2 uv = ndc * 0.5 + 0.5;\noutputColor = vec4(\neven(getPerlinNoise(vec3(uv, 0.37), vec3(11.0, 11.0, 1.0), 6) * 0.60),\neven(getPerlinNoise(vec3(uv, 0.71), vec3(9.0, 9.0, 1.0), 6) * 0.60),\neven(getPerlinNoise(vec3(uv, 0.13), vec3(4.0, 4.0, 1.0), 2) * 0.48),\neven(getPerlinNoise(vec3(uv, 0.59), vec3(22.0, 2.0, 1.0), 3) * 0.52));\n}\n","halo.frag":"in vec2 ndc;\nout vec4 outputColor;\nuniform sampler2D source;\nuniform vec2 texel;\nuniform float strength;\nvoid main() {\nvec2 uv = ndc * 0.5 + 0.5;\nvec3 c = vec3(0.0);\n#if KIND == 2\nfor (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) c += texture(source, uv + vec2(x, y) * texel).rgb * float((2 - abs(x)) * (2 - abs(y)));\noutputColor = vec4(c / 16.0 * strength, 1.0);\n#else\nfor (int y = 0; y < 2; ++y) for (int x = 0; x < 2; ++x) {\nvec3 s = texture(source, uv + (vec2(x, y) - 0.5) * 2.0 * texel).rgb;\n#if KIND == 0\nfloat top = max(s.r, max(s.g, s.b));\ns *= max(min(top, 8.0) - 0.9, 0.0) / max(top, 1e-4);\n#endif\nc += s;\n}\noutputColor = vec4(c * 0.25, 1.0);\n#endif\n}\n","heat.frag":"in vec3 normal, world;\nout vec4 outputColor;\nuniform vec3 glowColor, hotColor;\nuniform float glowMultiplier;\nfloat shade(vec3 p) {\nif (max(abs(p.x), abs(p.y)) > 1.0) return 1.0;\nvec2 size = vec2(textureSize(airstream, 0)), at = (p.xy * 0.5 + 0.5) * size - 0.5, rest = fract(at);\nivec2 corner = ivec2(floor(at)) - 2, last = ivec2(size) - 1;\nfloat sum = 0.0;\nfor (int y = 0; y < 6; ++y) for (int x = 0; x < 6; ++x) {\nfloat weight = (x == 0 ? 1.0 - rest.x : x == 5 ? rest.x : 1.0) * (y == 0 ? 1.0 - rest.y : y == 5 ? rest.y : 1.0);\nsum += weight * smoothstep(-0.012, 0.004, p.z + 0.006 - texelFetch(airstream, clamp(corner + ivec2(x, y), ivec2(0), last), 0).r);\n}\nreturn sum / 25.0;\n}\nvoid main() {\nfloat shadow = shade(inAirstream(world));\nif (shadow <= 0.0) discard;\nfloat speed = saturate(strength / 4000.0), white = saturate(speed / 0.42), faint = saturate(speed / 0.5) / 2.0;\nfloat facing = saturate(saturate(dot(normal, wind)) + 0.2);\nfloat alpha = saturate(shadow * white * glowMultiplier * facing * fxState);\nvec3 color = mix(glowColor, hotColor, speed);\nfloat ratio = speed / 0.25;\nif (ratio < 2.0) color = mix(vec3(1.0), color, saturate(ratio - 1.0) + fxState);\noutputColor = vec4(color * shadow * facing * 4.0 * faint * alpha, alpha);\n}\n","heat.vert":"in vec3 pos0, normal0;\nout vec3 normal, world;\nvoid main() {\nnormal = normalize(mat3(place) * normal0);\nworld = (place * vec4(pos0, 1.0)).xyz;\ngl_Position = view * (place * vec4(pos0 * vec3(1.05, 1.07, 1.05), 1.0));\n}\n","hull.frag":"in float along;\nout vec4 outputColor;\nvoid main() { outputColor = vec4(along, 0.0, 0.0, 1.0); }\n","hull.vert":"in vec3 pos0;\nout float along;\nvoid main() {\nvec3 world = (place * vec4(pos0, 1.0)).xyz;\nalong = inAirstream(world).z;\ngl_Position = view * vec4(world, 1.0);\n}\n","scorch.frag":"in vec3 normal;\nin vec2 grainAt;\nout vec4 outputColor;\nuniform vec3 burnt;\nuniform float dose;\nconst float FULL = 0.454, SHOULDER = 0.122, WAKE = -0.643;\nvoid main() {\nfloat facing = dot(normalize(normal), burnt), haze = dose * 0.1;\nfloat much = facing > SHOULDER ? mix(haze, dose, smoothstep(SHOULDER, FULL, facing)) : haze * smoothstep(WAKE, SHOULDER, facing);\nmuch = min(0.94, much * (0.55 + 0.9 * textureLod(noiseMap, grainAt, 0.0).g));\noutputColor = vec4(mix(vec3(1.0), vec3(0.24, 0.175, 0.145), much), 1.0);\n}\n","scorch.vert":"in vec3 pos0, normal0;\nout vec3 normal;\nout vec2 grainAt;\nvoid main() {\nnormal = mat3(place) * normal0;\ngrainAt = pos0.xy * 0.31 + pos0.zz * vec2(0.17, 0.29);\ngl_Position = view * (place * vec4(pos0, 1.0));\n}\n","shock.frag":"in vec4 tint;\nout vec4 outputColor;\nvoid main() { outputColor = vec4(tint.rgb * max(tint.a, 0.0), 0.0); }\n","shock.vert":"in vec3 pos0, normal0, pos1, normal1, pos2, normal2;\nin vec2 uv0, uv1, uv2;\nuniform vec3 shockwave;\nuniform vec4 drift;\nout vec4 tint;\nfloat noise(vec2 uv, int channel) { return textureLod(noiseMap, uv, 0.0)[channel]; }\nvoid main() {\ngl_Position = vec4(2.0, 2.0, 2.0, 1.0);\ntint = vec4(0.0);\nconst vec3 ENVELOPE = vec3(1.05, 1.07, 1.05);\nmat3 turn = mat3(place);\nvec3 p[3] = vec3[3](pos0, pos1, pos2), nn[3] = vec3[3](normal0, normal1, normal2);\nvec2 uv[3] = vec2[3](uv0, uv1, uv2);\nfloat speed = min(strength / 4000.0, 0.57), scaled = mix(0.0, speed + 0.55, saturate((speed - 0.32) * 2.0));\nvec3 ahead = wind * 0.4 * speed;\nint id = gl_VertexID;\nif (id < 4) {\nid = min(id, 2);\nif (dot(normalize(turn * normal0), wind) <= 0.2 || !reached((place * vec4(pos0 * ENVELOPE, 1.0)).xyz)) return;\nvec3 normal = normalize(turn * nn[id]);\nfloat rim = fresnel(normal, normalize(eye - (place * vec4(p[id], 1.0)).xyz), 2.0);\ntint = vec4(shockwave * dot(normal, wind) + rim * 0.6, 0.85 * rim * scaled * (1.0 - rim));\ngl_Position = view * vec4((place * vec4(p[id] * ENVELOPE, 1.0)).xyz + ahead, 1.0);\nreturn;\n}\nid = max(id - 5, 0);\nvec3 normal, world, toEye;\nfloat rim;\nint i = 0;\nfor (; i < 2; ++i) {\nnormal = normalize(turn * nn[i]);\nfloat facing = dot(normal, wind);\nif (facing <= 0.0 || facing >= 0.4) continue;\nworld = (place * vec4(p[i] * ENVELOPE, 1.0)).xyz;\ntoEye = normalize(eye - (place * vec4(p[i], 1.0)).xyz);\nfloat f = fresnel(normal, toEye, 1.0);\nrim = f * fresnel(-normal, toEye, 1.0) - (fresnel(normal, toEye, 3.0) - 0.3) - (0.2 - f);\nif (rim * rim > 0.2 && reached(world)) break;\n}\nif (i == 2) return;\nint j = i + 1, k = (i + 2) % 3;\nvec3 normalTo = normalize(turn * nn[j]);\nvec3 worldTo = (place * vec4(p[j] * ENVELOPE, 1.0)).xyz, worldOther = (place * vec4(p[k] * ENVELOPE, 1.0)).xyz;\nfloat edgeMul = clamp((distance(world, worldTo) + distance(world, worldOther)) * 0.5 / 0.1, 0.1, 1.0);\nbool right = (id & 1) == 1;\nint row = id >> 1;\nvec2 seed = p[right ? j : i].xy * ENVELOPE.xy + uv[right ? j : i] + drift.xy;\nfloat base = min(strength, 2300.0) * 0.0005, n = noise(seed, 1) * base * noise(seed, 2) * 10.0;\nfloat outwards = (base + n * 0.3) * scaled * 1.5, backwards = (3.0 + n) * scaled * 0.9;\nvec3 sideways = -normalize(cross(wind, normal) + 1e-6) * 0.2 * (row == 0 ? 1.0 : 2.0);\nvec3 to = (right ? worldTo + sideways : world - sideways) + ahead * 1.1;\nto += (right ? normalTo : normal) * outwards * (row == 0 ? 0.0 : row == 1 ? 0.54 : 1.0) - wind * backwards * (row == 0 ? 0.0 : row == 1 ? 0.45 : 1.0);\ntint = vec4(shockwave, 0.01 * scaled * saturate(rim * rim * rim) * edgeMul * (row == 0 ? 1.0 : row == 1 ? 0.6 : 0.0));\ngl_Position = view * vec4(to, 1.0);\n}\n","sprite.frag":"in vec2 ndc;\nout vec4 outputColor;\nuniform float kind;\nfloat comet(vec2 p, vec2 head, float size) {\nvec2 d = (p - head) / size;\nfloat behind = max(-d.x, 0.0), width = 0.10 + 0.34 * sqrt(behind);\nfloat veil = exp(-d.y * d.y / (width * width)) * exp(-behind * 1.9) * smoothstep(0.13, -0.05, d.x) * 0.55;\nreturn veil + exp(-dot(d, d) * 260.0) * 2.0 + exp(-dot(d, d) * 40.0) * 0.35;\n}\nfloat fbm(vec3 p) { float s = 0.0, w = 0.5; for (int i = 0; i < 6; ++i) { s += w * noise(p); w *= 0.55; p = p * 2.03 + 7.1; } return s / 1.08; }\nvoid main() {\nvec2 uv = ndc * 0.5 + 0.5;\nfloat a = 0.0, white = 1.0;\nif (kind < 0.5) a = comet(uv, vec2(0.85, 0.5), 0.8);\nelse if (kind < 1.5) {\na = 0.30 * comet(uv, vec2(0.88, 0.5), 0.9);\nfor (int i = 0; i < 22; ++i) {\nvec3 r = fract(sin(float(i + 1) * vec3(12.9898, 78.233, 37.719)) * 43758.5453);\na += comet(uv, vec2(0.34 + 0.54 * r.x, 0.5 + (r.y - 0.5) * (1.0 - 0.55 * r.x) * 0.75), 0.07 + 0.20 * r.z * r.z) * (0.20 + 0.45 * r.z);\n}\n} else if (kind < 2.5) {\nvec2 p = ndc;\nfloat lumps = fbm(vec3(p * 2.6, 1.0) + fbm(vec3(p * 2.0, 5.0)) * 1.4);\na = smoothstep(0.95, 0.30, length(p) + (lumps - 0.5) * 0.75) * smoothstep(0.18, 0.72, lumps + 0.12) * 0.75;\nwhite = 0.55 + 0.75 * fbm(vec3(p * 4.0, 9.0));\n} else {\nvec2 d = vec2(0.88 - uv.x, (uv.y - 0.5) * 2.0);\nfloat edge = 0.62 * pow(clamp(d.x * 1.6, 0.0, 1.0), 0.45);\na = smoothstep(edge + 0.10, edge - 0.15, abs(d.y)) * smoothstep(0.0, 0.06, d.x + 0.02) * smoothstep(0.90, 0.10, d.x);\na *= mix(1.0, smoothstep(0.15, 0.75, noise(vec3(d.y * 7.0, d.x * 1.5, 2.0)) + 0.1), smoothstep(0.1, 0.5, d.x));\n}\nif (kind < 1.5) a *= smoothstep(0.0, 0.45, uv.x);\na *= smoothstep(1.0, 0.80, abs(ndc.y)) * smoothstep(1.0, 0.90, abs(ndc.x));\noutputColor = vec4(vec3(clamp(white, 0.0, 1.0)), clamp(a, 0.0, 1.0));\n}\n","trail.frag":"in vec4 tint;\nin vec3 spot;\nin vec2 trailPos;\nflat in int wrapped;\nout vec4 outputColor;\nuniform vec4 scroll;\nuniform vec2 opacity;\nvoid main() {\nfloat wrap = float(wrapped), speed = strength / 4000.0 - 0.08 * fxState;\nvec2 around = inAirstream((place * vec4(normalize(spot), 1.0)).xyz).xy, to = 1.0 - trailPos;\nfloat near = to.y * to.y, fade = mix(near, 0.2, wrap);\nvec2 scale = mix(vec2(0.1, 2.0), vec2(mix(1.0, 0.2, near + 0.5), mix(1.0, 0.1, near + 0.5)), wrap);\nvec2 uv = scale * to + vec2(atan(around.y, around.x), 0.0) - (wrapped == 1 ? scroll.zw : scroll.xy);\nvec4 grain = textureLod(noiseMap, uv, 0.0);\nfloat noise = max(0.0, (wrapped == 1 ? grain.b : grain.a) * saturate(2.5 * speed) * fade);\nfloat a = wrapped == 1 ? saturate(tint.a - noise * tint.a * 7.0) * (1.0 - near) * opacity.y : saturate(tint.a + noise * 0.05) * (0.1 + (1.0 - fade) * 0.05);\noutputColor = vec4(tint.rgb * saturate(a * opacity.x), 0.0);\n}\n","trail.vert":"in vec3 pos0, normal0, pos1, normal1, pos2, normal2;\nin vec2 uv0, uv1, uv2;\nuniform vec3 primary, secondary, tertiary, streak, layer, layerStreak;\nuniform vec2 streaks;\nuniform vec4 drift, drift2;\nuniform mat3 unplace;\nuniform float wrapFresnel;\nout vec4 tint;\nout vec3 spot;\nout vec2 trailPos;\nflat out int wrapped;\nfloat noise(vec2 uv, int channel) { return textureLod(noiseMap, uv, 0.0)[channel]; }\nvoid main() {\ngl_Position = vec4(2.0, 2.0, 2.0, 1.0);\ntint = vec4(0.0); spot = vec3(0.0); trailPos = vec2(0.0);\nint id = gl_VertexID;\nbool wrap = id > 6;\nwrapped = wrap ? 1 : 0;\nid = wrap ? max(id - 8, 0) : min(id, 5);\nif (wrap && fxState < 0.6) return;\nconst vec3 ENVELOPE = vec3(1.05, 1.07, 1.05);\nmat3 turn = mat3(place);\nvec3 p[3] = vec3[3](pos0, pos1, pos2), nn[3] = vec3[3](normal0, normal1, normal2);\nvec2 uv[3] = vec2[3](uv0, uv1, uv2);\nvec3 normal, worldA;\nint i = 0;\nfor (; i < 3; ++i) {\nnormal = normalize(turn * nn[i]);\nif (dot(normal, wind) >= 0.1) continue;\nworldA = (place * vec4(p[i] * ENVELOPE, 1.0)).xyz;\nif (reached(worldA)) break;\n}\nif (i == 3) return;\nint j = (i + 1) % 3, k = (i + 2) % 3;\nvec3 posA = p[i], a = posA * ENVELOPE;\nvec2 uvA = uv[i];\nvec3 b = p[j] * ENVELOPE, c = p[k] * ENVELOPE, worldB = (place * vec4(b, 1.0)).xyz, worldC = (place * vec4(c, 1.0)).xyz;\nvec3 normalJ = normalize(turn * nn[j]), normalK = normalize(turn * nn[k]);\nfloat edge = (distance(worldA, worldB) + distance(worldA, worldC)) * 0.5;\nbool litB = reached(worldB), litC = reached(worldC);\nvec2 seedJ = b.xy + uv[j], seedI = a.xy + uvA;\nif ((litC && !litB) || dot(normalK, wind) < dot(normalJ, wind)) { worldB = worldC; normalJ = normalK; seedJ = c.xy + uv[k]; }\nfloat speed = strength / 4000.0 - 0.08 * fxState, L = lengthScale;\nfloat base = strength * 0.0013, most = 5.2 * 6.0 * L;\nvec2 n = vec2(noise(seedI + drift.xy, 1), noise(seedJ + drift.xy, 1));\nvec2 reach = (base + n * n * base * 5.0) * L, half_ = reach * 0.2;\nfloat fast = saturate((speed - 0.2) * 4.0);\nfloat halfOut = 0.23 + mix(0.1 * fxState, 0.0, fast);\nfloat edgeMul = clamp(edge / 0.05, 0.1, 40.0), sideMul = 1.0 - saturate(edge - 0.1);\nvec3 sideways = cross(wind, normal);\nfloat flat_ = length(sideways);\nsideways = flat_ > 1e-4 ? sideways / flat_ : vec3(0.0);\nvec3 wide = sideways * 0.6 * sideMul, halfWide = wide * 1.4 * clamp(speed, 0.2, 1.0), endWide = wide * 2.5 * clamp(speed, 0.2, 1.0);\nwide *= 0.3;\nfloat luck = noise(seedI + drift.zw, 0), luck1 = noise(a.xy + drift2.xy, 1);\nfloat out_ = 0.8 * pow(L, mix(5.0, 1.0, saturate(L))) + mix(2.0 * L * fxState, 0.0, fast);\nvec3 first = mix(primary, secondary, luck * 0.3), second = mix(first, secondary, 0.5), last = mix(secondary, tertiary, clamp(speed, 0.0, 1.7));\nfloat alpha = saturate(speed / 0.025) * (0.004 + luck * 0.004);\nfloat t = saturate(speed / 0.25 - 1.0), colored = saturate(t + fxState);\nfirst = mix(vec3(1.0), first, colored); second = mix(vec3(1.0), second, colored); last = mix(vec3(1.0), last, colored);\nalpha *= saturate(t + 0.5);\nvec3 toEye = normalize(eye - (place * vec4(posA, 1.0)).xyz);\nalpha *= saturate(fresnel(normal, toEye, 2.0) + 0.5 + luck * 0.3) * edgeMul;\nbool streaky = luck1 > 0.73 - streaks.x && speed > 0.5 + streaks.y;\nif (streaky) { first = second = last = streak; reach *= 2.0; alpha *= 2.0; }\nvec3 shift = vec3(0.0);\nif (!wrap) {\nvec3 start = worldA - wide, middle_ = worldA - halfWide - wind * half_.x + normal * out_ * speed * halfOut;\nif (!reached(mix(start, middle_, mix(0.5, 0.1, saturate(speed - 0.5))))) return;\n} else {\nspeed = clamp(speed, 0.0, 1.0);\nhalf_ = clamp(half_, 0.0, most * 0.2);\nreach = clamp(reach * 3.4 * clamp(speed, 0.0, 0.6) * fxState, 0.0, most * 1.6);\nout_ = -2.325 * saturate(L * L * L);\nhalfOut = 0.05;\nfloat rim = fresnel(normal, toEye, 1.0);\nalpha *= 0.5 * (rim + (1.0 - rim) * wrapFresnel) * min(speed, 0.7) * fxState;\nfirst = primary;\nsecond = streaky ? layerStreak : layer;\nlast = streaky ? layerStreak : mix(layer, secondary, 0.5);\nshift = -wind * 0.05 * L;\n}\nint row = id >> 1;\nbool right = (id & 1) == 1;\nvec3 from = right ? worldB : worldA, away = right ? normalJ : normal;\nfloat back = row == 0 ? 0.0 : row == 1 ? (right ? half_.y : half_.x) : (right ? reach.y : reach.x);\nfloat spread = row == 0 ? 0.0 : out_ * speed * (row == 1 ? halfOut : 1.0);\nvec3 width = row == 0 ? wide : row == 1 ? halfWide : endWide;\nvec3 world = from + (right ? width : -width) + shift - wind * back + away * spread;\ntint = vec4(row == 0 ? first : row == 1 ? second : last, row == 2 ? 0.0 : alpha);\ntrailPos = vec2(right ? 1.0 : 0.0, float(row) * 0.5);\nspot = unplace * (world - place[3].xyz);\ngl_Position = view * vec4(world, 1.0);\n}\n","bloom.frag":"in vec2 ndc;\nout vec4 outputColor;\nuniform sampler2D source;\nuniform vec2 texel;\nuniform float strength;\nvoid main() {\nvec2 uv = ndc * 0.5 + 0.5;\n#if KIND == 2\nvec3 c = vec3(0.0);\nfor (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) c += texture(source, uv + vec2(x, y) * texel).rgb * float((2 - abs(x)) * (2 - abs(y)));\noutputColor = vec4(c / 16.0 * strength, 1.0);\n#else\nvec3 c = vec3(0.0);\nfor (int y = 0; y < 2; ++y) for (int x = 0; x < 2; ++x) {\nvec3 s = texture(source, uv + (vec2(x, y) - 0.5) * 2.0 * texel).rgb;\n#if KIND == 0\ns *= s;\nfloat top = max(s.r, max(s.g, s.b));\ns *= smoothstep(0.35, 1.0, top);\n#endif\nc += s;\n}\noutputColor = vec4(c * 0.25, 1.0);\n#endif\n}\n","nebula.frag":"in vec2 ndc;\nout vec4 outputColor;\nuniform mat3 face;\nuniform vec3 band;\nuniform vec3 rayX, rayY, rayZ;\nuniform samplerCube gas;\nuniform float pixelAngle;\n#ifdef BAKE\nfloat fbm(vec3 p, int octaves) {\nfloat sum = 0.0, weight = 0.5, total = 0.0;\nfor (int i = 0; i < octaves; ++i) { sum += weight * noise(p); total += weight; weight *= 0.56; p = p.yzx * 2.07 + 13.1; }\nreturn sum / total;\n}\nvoid main() {\nvec3 n = normalize(face * vec3(ndc, 1.0));\nvec3 warp = vec3(fbm(n * 2.2 + 3.0, 5), fbm(n * 2.2 + 17.0, 5), fbm(n * 2.2 + 31.0, 5)) - 0.5;\nvec3 q = n + warp * 0.9;\nfloat where = smoothstep(0.56, 0.80, fbm(n * 1.5 + 5.0, 3) + 0.22 * fbm(q * 3.0, 4) - 0.10 + 0.20 * exp(-pow(dot(n + warp * 0.5, band) / 0.20, 2.0)));\nfloat wisp = pow(1.0 - abs(2.0 * fbm(q * 3.4 + 9.0, 7) - 1.0), 6.0), veil = pow(fbm(q * 2.1 + 23.0, 6), 2.5);\nfloat warm = smoothstep(0.50, 0.75, fbm(n * 1.9 + 41.0, 4)) * fbm(q * 4.0 + 2.0, 6);\nvec3 c = vec3(0.0014, 0.0010, 0.0019);\nc += where * (wisp * vec3(0.0025, 0.026, 0.056) + veil * vec3(0.001, 0.003, 0.011));\nc += (1.0 - where) * warm * vec3(0.009, 0.0025, 0.004) + veil * vec3(0.0007, 0.0008, 0.0026);\noutputColor = vec4(sqrt(c), 1.0);\n}\n#else\nvec3 hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }\nvec3 stars(vec3 n, float cells, float chance, float small, float big) {\nvec3 p = n * cells, cell = floor(p), r = hash3(cell + cells);\nif (r.x > chance) return vec3(0.0);\nvec3 s = hash3(cell * 1.7 + 11.0), middle = cell + 0.25 + 0.5 * s;\nfloat away = length(p - middle) / cells, size = max(mix(small, big, pow(s.x, 8.0)), pixelAngle * 0.75);\nfloat bright = mix(0.05, 1.0, pow(r.y, 5.0));\nvec3 tint = mix(vec3(1.0, 0.72, 0.55), vec3(0.62, 0.74, 1.0), r.z);\nreturn mix(vec3(1.0), tint, 0.55) * bright * smoothstep(size * 1.25, size * 0.35, away);\n}\nvoid main() {\nvec3 n = normalize(rayX * ndc.x + rayY * ndc.y + rayZ);\nvec3 c = texture(gas, n).rgb; c *= c;\nc += 0.35 * stars(n, 60.0, 0.10, 0.0009, 0.0030) + 0.30 * stars(n.zxy, 110.0, 0.09, 0.0007, 0.0016) + 0.16 * stars(n.yzx, 190.0, 0.07, 0.0006, 0.0010);\nvec3 p = n * 9.0, cell = floor(p), r = hash3(cell + 5.0);\nif (r.x < 0.045) { float away = length(p - cell - 0.3 - 0.4 * hash3(cell + 77.0)) / 9.0; c += mix(vec3(0.35, 0.45, 1.0), vec3(1.0, 0.45, 0.35), step(0.6, r.y)) * (exp(-away * 420.0) * 1.1 + exp(-away * 90.0) * 0.045); }\noutputColor = vec4(pow(c, vec3(1.0 / 2.2)) + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, 1.0);\n}\n#endif\n","space.frag":"in vec2 ndc;\nout vec4 outputColor;\nuniform vec3 eye, rayX, rayY, rayZ, sun, pole;\nuniform float radius, pixelAngle, time, unit, clouds, aurora, auroraByDay, shade;\nuniform vec4 projection;\nuniform sampler2D picture;\nuniform samplerCube planetTexture;\nuniform sampler3D weatherTexture, shapeTexture;\nconst float AIR_TOP = 46000.0, AIR_HEIGHT = 4900.0, DUST_HEIGHT = 1800.0, CLOUD_HEIGHT = 5200.0;\nconst vec3 AIR = vec3(5.4e-6, 15.0e-6, 43.0e-6);\nconst float DUST = 5.0e-6, SUN = 12.0, EXPOSURE = 1.0;\nconst float RING = 0.46;\nconst float LIGHTS_FROM = 46000.0, LIGHTS_TO = 116000.0;\nvec2 hitSphere(vec3 ray, float size) {\nfloat r = length(eye), b = dot(eye, ray), d = b * b - (r - size) * (r + size);\nif (d < 0.0) return vec2(-1.0);\nd = sqrt(d);\nreturn vec2(-b - d, -b + d);\n}\nfloat chapman(float X, float h, float c) {\nfloat s = sqrt(X + h);\nif (c >= 0.0) return s / (s * c + 1.0) * exp(-h);\nfloat x0 = sqrt(1.0 - c * c) * (X + h);\nreturn 2.0 * sqrt(x0) * exp(min(X - x0, 30.0)) - s / (1.0 - s * c) * exp(-h);\n}\nvec3 sunThrough(float height, float mu) {\nfloat air = chapman(radius / AIR_HEIGHT, height / AIR_HEIGHT, mu) * AIR_HEIGHT, dust = chapman(radius / DUST_HEIGHT, height / DUST_HEIGHT, mu) * DUST_HEIGHT;\nreturn exp(-min(AIR * air + DUST * 1.1 * dust, vec3(60.0)));\n}\nfloat cloudField(vec3 up, float lod) {\nvec3 metres = up * radius;\nconst mat3 TURN = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);\nvec3 p = TURN * metres, q = TURN * p;\nvec3 bend = textureLod(weatherTexture, metres / 830000.0, 0.0).xyz - 0.5;\nvec4 region = textureLod(planetTexture, normalize(up + bend * 0.05), max(lod - 5.0, 0.0));\nfloat big = textureLod(shapeTexture, metres / 720000.0 + bend * 0.06 + 0.3, max(lod - 5.0, 0.0)).r;\nfloat middle = textureLod(shapeTexture, p / 213000.0 + bend * 0.10, max(lod - 3.3, 0.0)).r;\nfloat small = textureLod(shapeTexture, q / 61000.0, max(lod - 1.5, 0.0)).r;\nfloat wet = region.x * 0.42 + region.y * 0.55 + region.a * 0.25;\nreturn wet * 0.62 + (big - 0.5) * 1.0 + (middle - 0.5) * 1.05 + (small - 0.5) * 0.60;\n}\nconst float EDGE = 0.90;\nfloat cover(float field) { return smoothstep(EDGE, EDGE + 0.16, field); }\nvec3 cloudLight(vec3 up, float field, float lod) {\nfloat mu = dot(up, sun);\nvec3 aside = normalize(sun - up * mu + 1e-5);\nfloat reach = clamp(1.0 / max(mu, 0.10), 1.0, 7.0), shade = 0.0;\nfor (int i = 1; i <= 3; ++i) shade += max(0.0, cloudField(normalize(up + aside * float(i * i) * 0.0022 * (0.6 + 0.25 * reach)), lod) - field) * (1.25 - 0.25 * float(i));\nfloat lit = exp(-shade * 5.5) * (0.35 + 0.65 * smoothstep(EDGE, EDGE + 0.45, field));\nvec3 direct = SUN * pow(sunThrough(CLOUD_HEIGHT, mu), vec3(1.5)) * (0.45 + 0.55 * clamp(mu, 0.0, 1.0)) * smoothstep(-0.08, 0.10, mu);\nvec3 sky = vec3(0.35, 0.60, 1.0) * 1.1 * smoothstep(-0.15, 0.5, mu) + vec3(0.0018, 0.0022, 0.0034) * 4.0;\nreturn (direct * lit * 0.115 + sky * 0.22);\n}\nfloat around(float turn, float count) {\nfloat x = (turn / 6.2831853 + 0.5) * count, i = floor(x), f = x - i;\nvec2 r = fract(sin(mod(vec2(i, i + 1.0), count) * 127.1 + count) * 43758.5453);\nreturn mix(r.x, r.y, f * f * (3.0 - 2.0 * f));\n}\nvec3 curtain(vec3 ray, float from, float limit, float root) {\nvec3 side = normalize(cross(pole, vec3(0.31, 0.2, 0.93))), other = cross(pole, side);\nfloat angle = RING, t = -1.0, turn = 0.0;\nfor (int i = 0; i < 3; ++i) {\nfloat k = cos(angle) * cos(angle), A = dot(ray, pole), B = dot(eye, pole), a = A * A - k, b = A * B - k * dot(eye, ray), c = B * B - k * dot(eye, eye), d = b * b - a * c;\nif (d < 0.0) return vec3(0.0);\nt = (-b + root * sqrt(d)) / a;\nvec3 p = eye + ray * t;\nif (dot(p, pole) < 0.0) return vec3(0.0);\nturn = atan(dot(p, other), dot(p, side));\nangle = RING + 0.030 * sin(turn * 3.0 + time * 0.011) + 0.014 * sin(turn * 11.0 - time * 0.023) + 0.006 * sin(turn * 29.0 + time * 0.05);\n}\nif (t < from || t > limit) return vec3(0.0);\nvec3 p = eye + ray * t;\nfloat r = length(p), h = (r - radius - LIGHTS_FROM) / (LIGHTS_TO - LIGHTS_FROM);\nif (h < 0.0 || h > 1.0) return vec3(0.0);\nfloat drift = turn + 0.02 * sin(time * 0.05 + turn * 5.0), rays = around(drift, 62.0), thin = around(drift + time * 0.0006, 260.0);\nfloat bright = (0.16 + smoothstep(0.25, 0.90, around(turn - time * 0.001, 17.0) * 0.45 + rays * 0.70)) * (0.35 + 0.65 * thin) * (0.65 + 0.35 * around(drift, 900.0));\nfloat tall = mix(0.45, 1.3, smoothstep(0.2, 0.9, rays));\nfloat green = smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(0.22 * tall, 0.55 * tall, h)), red = smoothstep(0.35, 0.60, h) * (1.0 - smoothstep(0.65, 1.0, h)) * smoothstep(0.62, 0.95, around(drift + 0.4, 47.0)) * thin;\nbright *= smoothstep(0.02, 0.30, abs(dot(ray, normalize(pole * dot(p, pole) - cos(angle) * cos(angle) * p))));\nfloat night = mix(auroraByDay, 1.0, smoothstep(0.32, -0.12, dot(p / r, sun)));\nreturn (vec3(0.10, 0.62, 0.06) * green + vec3(0.60, 0.03, 0.13) * red * 0.6) * bright * night;\n}\nfloat toDepth(float along) {\nfloat z = max(along, 1.0) / length(vec3(ndc.x * projection.z, ndc.y * projection.w, 1.0)) / unit;\nreturn clamp((projection.x * -z + projection.y) / z * 0.5 + 0.5, 0.0, 1.0);\n}\nvoid main() {\nvec3 ray = normalize(rayX * ndc.x + rayY * ndc.y + rayZ);\nvec2 shell = hitSphere(ray, radius + LIGHTS_TO), ground = hitSphere(ray, radius), deck = hitSphere(ray, radius + CLOUD_HEIGHT), air = hitSphere(ray, radius + AIR_TOP);\nif (shell.y < 0.0) discard;\ngl_FragDepth = toDepth(max(shell.x, 1.0) * 0.999);\nvec3 before = texelFetch(picture, ivec2(gl_FragCoord.xy), 0).rgb, linear = pow(before, vec3(2.2));\nbool planet = ground.x > 0.0;\nvec3 light = planet ? -log(1.0 - min(linear, 0.985)) / EXPOSURE : vec3(0.0);\nfloat end = planet ? ground.x : shell.y, clouded = 0.0;\nif (planet) {\nvec3 up = (eye + ray * ground.x) / radius;\nfloat mu = dot(up, sun);\nlight *= mix(0.15, 1.0, smoothstep(0.02, 0.40, -dot(up, ray)));\nlight *= 0.58 * sunThrough(0.0, mu) / max(sunThrough(0.0, 1.0).g, 0.1) + 0.010;\nif (clouds > 0.0) {\nfloat lod = max(0.0, log2(pixelAngle * ground.x / 150.0));\nvec3 above = normalize(up + (sun - up * mu) * CLOUD_HEIGHT / radius / max(mu, 0.16));\nlight *= 1.0 - 0.62 * clouds * cover(cloudField(above, lod + 0.7)) * smoothstep(-0.05, 0.15, mu);\n}\n}\nif (clouds > 0.0 && deck.x > 0.0) {\nvec3 up = normalize(eye + ray * deck.x);\nfloat slant = max(-dot(up, ray), 0.04), lod = max(0.0, log2(pixelAngle * deck.x / 150.0) + 0.5);\nfloat field = cloudField(up, lod), alpha = 1.0 - pow(1.0 - 0.96 * cover(field), clamp(0.45 / slant, 1.0, 3.0));\nalpha *= clouds * smoothstep(0.03, 0.13, slant);\nif (alpha > 0.003) {\nlight = mix(light, cloudLight(up, field, lod), alpha);\nclouded = alpha;\nend = mix(end, deck.x, alpha);\n}\n}\nfloat from = max(air.x, 0.0), to = planet ? end : (air.y > 0.0 ? air.y : 0.0);\nvec3 through = vec3(1.0), glow = vec3(0.0);\nif (to > from) {\nconst int STEPS = 16;\nfloat size = (to - from) / float(STEPS), c = dot(ray, sun), g = 0.78;\nfloat phaseAir = 0.0596831 * (1.0 + c * c), phaseDust = 0.1193662 * (1.0 - g * g) * (1.0 + c * c) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));\nvec3 depth = vec3(0.0);\nfor (int i = 0; i < STEPS; ++i) {\nvec3 p = eye + ray * (from + (float(i) + 0.5) * size);\nfloat r = length(p), h = r - radius, mu = dot(p / r, sun), thick = exp(-h / AIR_HEIGHT) * size, dusty = exp(-h / DUST_HEIGHT) * size;\nvec3 step_ = AIR * thick + DUST * 1.1 * dusty;\nvec3 sunny = sunThrough(max(h, 0.0), mu) * exp(-(depth + 0.5 * step_));\nfloat again = 0.025 * smoothstep(-0.12, 0.5, mu);\nglow += sunny * (AIR * thick * phaseAir + DUST * dusty * phaseDust) + AIR * thick * again * exp(-(depth + 0.5 * step_)) * 0.6;\ndepth += step_;\n}\nthrough = exp(-depth);\nglow *= SUN;\n}\nlight = light * through + glow;\nif (aurora > 0.0) {\nfloat limit = planet ? ground.x : 1e9;\nlight += aurora * (curtain(ray, shell.x, limit, 1.0) + curtain(ray, shell.x, limit, -1.0)) * 0.9;\n}\nfloat luma = dot(light, vec3(0.25, 0.55, 0.20));\nlight *= (luma + 0.004) / (luma + 0.055);\nlight = max(mix(vec3(dot(light, vec3(0.25, 0.55, 0.20))), light, 1.18), 0.0);\nvec3 color = pow(1.0 - exp(-light * EXPOSURE * 1.12), vec3(1.0 / 2.2));\nfloat beside = (ndc.x * projection.z / projection.w + 0.46) / 0.80;\ncolor *= 1.0 - shade * exp(-beside * beside * beside * beside);\nif (!planet) color = 1.0 - (1.0 - color) * (1.0 - before * through * (1.0 - clouded));\noutputColor = vec4(color + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, 1.0);\n}\n"};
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

  // ---------------------------------------------------------------------------
  // The main menu: air, sharp clouds, northern lights, a darker sky and glow
  //
  // From far away nobody can see that clouds are thick, so there is no need to walk
  // through them. One pass paints the whole planet again over what the game drew.
  // ---------------------------------------------------------------------------
  const Space = (() => {
    const { at, i32, stringOf, withStack, setF32, cls, f32 } = Game, { unity } = Frame;
    const MAIN_MENU = 2, MENU = "Landscape Camera", MENU_SKY = "SkySphere Cam", INTERFACE = "UIMainCamera";
    let on = true, errors = 0, tools = null, gl = null, parts = null, copy = null, chain = null, drawn = 0;
    const started = performance.now();
    const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const mix = (...pairs) => unit([0, 1, 2].map((i) => pairs.reduce((sum, [v, k]) => sum + v[i] * k, 0)));

    function getReady() {
      if (!tools) {
        gl = Frame.context; tools = glTools(gl);
        const { program } = tools;
        parts = { space: program("space.frag"), bake: program("nebula.frag", { BAKE: 1 }, ["noise.glsl"]), sky: program("nebula.frag"), bright: program("bloom.frag", { KIND: 0 }), smaller: program("bloom.frag", { KIND: 1 }), larger: program("bloom.frag", { KIND: 2 }) };
      }
      const all = Object.values(parts);
      if (!all.every((p) => p.ready())) return false;
      for (const p of all) if (!p.ok) { p.check(); p.ok = true; }
      return true;
    }
    // What is on the screen right now, as a picture to read from.
    function takeCopy(s) {
      const [, , width, height] = s.view;
      if (!copy || copy.width !== width || copy.height !== height) {
        if (copy) gl.deleteTexture(copy.texture);
        copy = { ...tools.texture(gl.TEXTURE_2D, gl.RGBA8, [width, height], { wrap: gl.CLAMP_TO_EDGE }), width, height };
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.draw);
      gl.activeTexture(gl.TEXTURE0 + tools.UNIT); gl.bindTexture(gl.TEXTURE_2D, copy.texture);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, s.view[0], s.view[1], width, height);
      return copy;
    }
    const times = (v, k) => v.map((x) => x * k);

    function paintPlanet(v, pole, aurora, auroraByDay, shade) {
      const noise = Clouds.noise();
      if (!v || !noise) return false;
      return tools.leaveNoTrace((s) => {
        const picture = takeCopy(s);
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        tools.plain(s.view[2], s.view[3]);
        gl.viewport(...s.view);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
        tools.set(parts.space, {
          eye: v.eye, rayX: times(v.right, v.zoomX), rayY: times(v.up, v.zoomY), rayZ: v.ahead, sun: v.sun, pole, radius: v.radius, pixelAngle: 2 * v.zoomY / s.view[3], time: ((performance.now() - started) / 1000) % 5000,
          unit: v.unit, clouds: Clouds.on ? 1 : 0, aurora, auroraByDay, shade, projection: [v.depthA, v.depthB, v.zoomX, v.zoomY], picture, planetTexture: noise.planetTexture, weatherTexture: noise.weatherTexture, shapeTexture: noise.shapeTexture,
        });
        tools.triangle();
        return true;
      });
    }

    // --- the sky behind the menu
    const FACES = [[0, 0, -1, 0, -1, 0, 1, 0, 0], [0, 0, 1, 0, -1, 0, -1, 0, 0], [1, 0, 0, 0, 0, 1, 0, 1, 0], [1, 0, 0, 0, 0, -1, 0, -1, 0], [1, 0, 0, 0, -1, 0, 0, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, -1]];
    let gas = null, baked = 0, band = null;
    function bakeGas(v) {
      // From the top left, behind the logo, down to the planet.
      const towards = (x, y) => unit([0, 1, 2].map((i) => v.right[i] * v.zoomX * x + v.up[i] * v.zoomY * y - v.back[i]));
      band = band || unit(cross(towards(-0.55, 0.9), towards(0.02, -0.15)));
      const SIZE = 512;
      tools.leaveNoTrace(() => {
        gas = gas || { ...tools.texture(gl.TEXTURE_CUBE_MAP, gl.RGBA8, [SIZE, SIZE], { wrap: gl.CLAMP_TO_EDGE }), frame: gl.createFramebuffer() };
        gl.bindFramebuffer(gl.FRAMEBUFFER, gas.frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + baked, gas.texture, 0);
        tools.plain(SIZE, SIZE);
        tools.set(parts.bake, { face: FACES[baked++], band });
        tools.triangle();
      });
    }
    function paintSky(camera) {
      const v = Frame.viewOf(camera);
      if (!v) return;
      if (baked < 6) return bakeGas(v);
      tools.leaveNoTrace((s) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        tools.plain(s.view[2], s.view[3]);
        gl.viewport(...s.view);
        gl.depthMask(false);
        tools.set(parts.sky, { rayX: times(v.right, v.zoomX), rayY: times(v.up, v.zoomY), rayZ: times(v.back, -1), gas, pixelAngle: 2 * v.zoomY / s.view[3] });
        tools.triangle();
      });
    }

    // --- glow around bright things, before the buttons are drawn
    function paintGlow() {
      tools.leaveNoTrace((s) => {
        const picture = takeCopy(s), { width, height } = picture;
        if (!chain || chain.width !== width || chain.height !== height) {
          if (chain) chain.levels.forEach((l) => { gl.deleteFramebuffer(l.frame); gl.deleteTexture(l.texture); });
          chain = { width, height, levels: [] };
          for (let i = 1, w = width, h = height; i <= 6; i++) {
            w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
            const t = { ...tools.texture(gl.TEXTURE_2D, gl.RGBA16F, [w, h], { wrap: gl.CLAMP_TO_EDGE }), frame: gl.createFramebuffer(), w, h };
            gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
            chain.levels.push(t);
          }
        }
        const to = (l) => { gl.bindFramebuffer(gl.FRAMEBUFFER, l.frame); tools.plain(l.w, l.h); };
        chain.levels.forEach((l, i) => {
          const from = i ? chain.levels[i - 1] : { ...picture, w: width, h: height };
          to(l);
          tools.set(i ? parts.smaller : parts.bright, { source: from, texel: [0.5 / from.w * 1.5, 0.5 / from.h * 1.5] });
          tools.triangle();
        });
        for (let i = chain.levels.length - 1; i > 0; i--) {
          to(chain.levels[i - 1]);
          gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE);
          tools.set(parts.larger, { source: chain.levels[i], texel: [1 / chain.levels[i].w, 1 / chain.levels[i].h], strength: 0.85 });
          tools.triangle();
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        tools.plain(width, height);
        gl.viewport(...s.view);
        gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ZERO, gl.ONE);
        tools.set(parts.larger, { source: chain.levels[0], texel: [1 / chain.levels[0].w, 1 / chain.levels[0].h], strength: 0.34 });
        tools.triangle();
      });
    }

    // --- the lamps of the menu
    let shade = 0;
    const SUN = [-0.80, 0.44, 0.80];
    let lit = null; // the menu whose lamps were moved, and how they were
    function setLamp(lamp, forward, power) {
      const was = { lamp, power: unity("Light", "get_intensity")(lamp) };
      const transform = unity("Component", "get_transform")(lamp);
      withStack((room) => {
        const p = room(12);
        unity("Transform", "get_forward")(p, transform);
        was.forward = [0, 1, 2].map((i) => f32(p + i * 4));
        forward.forEach((v, i) => setF32(p + i * 4, v));
        unity("Transform", "set_forward", 1)(transform, p);
      });
      unity("Light", "set_intensity", 1)(lamp, power);
      return was;
    }
    function moveLamps(menu) {
      if (lit && lit.id === menu.id) return;
      const ahead = unit(SUN).map((v) => -v);
      const plan = { PlanetLight: [ahead, 1.5], KeyLight: [unit([0.85, -0.42, 0.30]), 0.95], FillLight: [null, 0.16], BackLight: [null, 0.45] };
      lit = { id: menu.id, lamps: [] };
      for (const lamp of menu.lamps) {
        const wish = plan[stringOf(unity("Object", "get_name")(lamp))];
        if (!wish) continue;
        const transform = unity("Component", "get_transform")(lamp);
        const now = withStack((room) => { const p = room(12); unity("Transform", "get_forward")(p, transform); return [0, 1, 2].map((i) => f32(p + i * 4)); });
        lit.lamps.push(setLamp(lamp, wish[0] || now, wish[1]));
      }
    }
    function resetLamps() {
      const menu = lit && Clouds.menuPlanet();
      if (menu && menu.id === lit.id) for (const l of lit.lamps) setLamp(l.lamp, l.forward, l.power);
      lit = null;
    }

    // --- when to do what
    function planetDone(name, camera) {
      if (name !== MENU || !Clouds.prepare("space") || !getReady()) return;
      const menu = Clouds.menuPlanet();
      if (!menu) return;
      moveLamps(menu);
      const v = Clouds.menuView(camera);
      if (!v) return;
      // Every menu but the first one has its text in front of the planet.
      shade += ((i32(at(menu.logic, "currentStage")) ? 0.66 : 0) - shade) * 0.08;
      // The lights stand just behind the top right edge of the planet.
      const away = unit(menu.where), right = unit([away[2], 0, -away[0]]), up = cross(away, right), edge = mix([right, Math.cos(1.32)], [up, Math.sin(1.32)]);
      if (paintPlanet(v, v.turn(mix([edge, Math.cos(0.20)], [away, Math.sin(0.20)])), 2.2, 1, shade)) { drawn++; errors = 0; }
    }
    function cameraDone(name, camera) {
      if (name === MENU_SKY && getReady()) paintSky(camera);
    }
    function cameraStarts(name) {
      if (name === INTERFACE && Clouds.scene() === MAIN_MENU && getReady()) paintGlow();
    }
    function failed(error) {
      if (++errors < 30 && !/\.frag/.test(error.message)) return;
      on = false;
      console.error("[KSPWeb Fixes] main menu:", error);
      note("The new main menu doesn't work here: " + error.message.slice(0, 160) + ".");
    }
    return { planetDone, cameraDone, cameraStarts, failed, get on() { return on; }, set on(v) { on = v; if (!v) try { resetLamps(); } catch (_) { /* only the menu has lamps */ } }, get drawn() { return drawn; } };
  })();

  // ---------------------------------------------------------------------------
  // Reading the game's meshes
  //
  // Firefly grows its flames out of every triangle of the ship with geometry shaders.
  // Browsers don't have those. So every mesh is read back from the graphics card once and
  // written out again with all three corners of a triangle together: then one triangle can be
  // one "instance", and every point of its flames knows the whole triangle.
  // ---------------------------------------------------------------------------
  function meshReader(gl, bindBuffer) {
    const CORNER = 24, PLACES = { pos0: 0, normal0: 1, pos1: 2, normal1: 3, pos2: 4, normal2: 5, uv0: 6, uv1: 7, uv2: 8 };
    const KINDS = { [gl.FLOAT]: [Float32Array, 1], [gl.BYTE]: [Int8Array, 127], [gl.UNSIGNED_BYTE]: [Uint8Array, 255], [gl.SHORT]: [Int16Array, 32767], [gl.UNSIGNED_SHORT]: [Uint16Array, 65535], [gl.HALF_FLOAT]: [Uint16Array, 0] };
    const known = new WeakMap(), numbers = new WeakMap();
    let next = 1;
    const numberOf = (buffer) => { if (!numbers.has(buffer)) numbers.set(buffer, next++); return numbers.get(buffer); };
    const half = (h) => { const e = (h >> 10) & 31, f = h & 1023, s = h & 32768 ? -1 : 1; return e === 0 ? s * f * 2 ** -24 : e === 31 ? 0 : s * (1 + f / 1024) * 2 ** (e - 15); };

    function bytes(buffer, from, length) {
      const out = new Uint8Array(length), before = gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
      bindBuffer(gl.COPY_READ_BUFFER, buffer);
      const room = gl.getBufferParameter(gl.COPY_READ_BUFFER, gl.BUFFER_SIZE), fits = from + length <= room;
      if (fits) gl.getBufferSubData(gl.COPY_READ_BUFFER, from, out);
      bindBuffer(gl.COPY_READ_BUFFER, before);
      return fits ? out : null;
    }
    // One value per corner, as plain numbers: count corners from the first one on.
    function values(plug, width, first, count) {
      const out = new Float32Array(width * count);
      if (!plug || !plug[0]) return out;
      const [buffer, [size, type, normalized, stride, offset]] = plug, [Kind, most] = KINDS[type] || [];
      if (!Kind) return out;
      const each = Kind.BYTES_PER_ELEMENT, step = stride || size * each, raw = bytes(buffer, offset + first * step, (count - 1) * step + size * each);
      if (!raw) return null;
      const look = new DataView(raw.buffer), ask = { Float32Array: "getFloat32", Int8Array: "getInt8", Uint8Array: "getUint8", Int16Array: "getInt16", Uint16Array: "getUint16" }[Kind.name];
      for (let i = 0; i < count; i++) for (let k = 0; k < Math.min(width, size); k++) {
        const v = look[ask](i * step + k * each, true);
        out[i * width + k] = most === 0 ? half(v) : normalized ? Math.max(-1, v / most) : v;
      }
      return out;
    }
    function unfold(indices, count, type, from, corner, normal, uv) {
      const wide = type === gl.UNSIGNED_INT ? 4 : 2, raw = bytes(indices, from, count * wide);
      if (!raw) return null;
      const order = wide === 4 ? new Uint32Array(raw.buffer) : new Uint16Array(raw.buffer);
      let first = Infinity, last = 0;
      for (const v of order) { if (v < first) first = v; if (v > last) last = v; }
      if (last - first > 400000) return null;
      const [P, N, T] = [[corner, 3], [normal, 3], [uv, 2]].map(([plug, width]) => values(plug, width, first, last - first + 1));
      if (!P || !N || !T) return null;
      const faces = count / 3 | 0, out = new ArrayBuffer(faces * 3 * CORNER), f = new Float32Array(out), s = new Int16Array(out), u = new Uint16Array(out);
      const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      for (let i = 0, at = 0; i < faces * 3; i++, at += CORNER) {
        const v = order[i] - first;
        for (let a = 0; a < 3; a++) {
          const p = P[v * 3 + a];
          f[at / 4 + a] = p;
          if (p < low[a]) low[a] = p;
          if (p > high[a]) high[a] = p;
          s[at / 2 + 6 + a] = Math.max(-1, Math.min(1, N[v * 3 + a])) * 32767;
        }
        // Only used to look things up in a picture that repeats, so whole steps don't matter.
        u[at / 2 + 10] = (T[v * 2] - Math.floor(T[v * 2])) * 65535;
        u[at / 2 + 11] = (T[v * 2 + 1] - Math.floor(T[v * 2 + 1])) * 65535;
      }
      return faces && low.every(Number.isFinite) ? { out, faces, low, high } : null;
    }
    function layout(buffer, stride, each, names) {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (const name of names) {
        const place = PLACES[name], from = CORNER * name.slice(-1);
        gl.enableVertexAttribArray(place);
        if (name.startsWith("pos")) gl.vertexAttribPointer(place, 3, gl.FLOAT, false, stride, from);
        else if (name.startsWith("normal")) gl.vertexAttribPointer(place, 3, gl.SHORT, true, stride, from + 12);
        else gl.vertexAttribPointer(place, 2, gl.UNSIGNED_SHORT, true, stride, from + 20);
        gl.vertexAttribDivisor(place, each);
      }
      return array;
    }
    // Call this inside leaveNoTrace.
    function build(wish) {
      const list = known.get(wish.indices);
      if (list.has(wish.key)) return list.get(wish.key).bad ? null : list.get(wish.key);
      const got = unfold(wish.indices, wish.count, wish.type, wish.from, wish.corner, wish.normal, wish.uv);
      if (!got) { list.set(wish.key, { bad: true, key: wish.key }); return null; }
      const before = gl.getParameter(gl.ARRAY_BUFFER_BINDING), buffer = gl.createBuffer();
      bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, got.out, gl.STATIC_DRAW);
      const mesh = { key: wish.key, faces: got.faces, low: got.low, high: got.high, born: performance.now(), solid: layout(buffer, CORNER, 0, ["pos0", "normal0"]), triangles: layout(buffer, CORNER * 3, 1, Object.keys(PLACES)) };
      bindBuffer(gl.ARRAY_BUFFER, before);
      gl.bindVertexArray(null);
      list.set(wish.key, mesh);
      return mesh;
    }
    // What the game is about to draw: the mesh if it was read before, or a wish to read it.
    function find(indices, [, count, type, from], corner, normal, uv) {
      if (!known.has(indices)) known.set(indices, new Map());
      const key = [numberOf(indices), count, from, numberOf(corner[0]), corner[1].join(), normal && numberOf(normal[0])].join("/"), mesh = known.get(indices).get(key);
      return mesh || { key, indices, count, type, from, corner, normal, uv };
    }
    return { PLACES, find, build };
  }


  // ---------------------------------------------------------------------------
  // Re-entry effects
  //
  // A port of Firefly by MirageDev (GPL-3.0) to the browser: the same hull glow, the same
  // two layers of trail, the same bow shock, and the same numbers for particles, planets
  // and strength. None of Firefly's pictures are in here, because those are not free: the
  // noise and the sprites are made on the spot, and a player's own Firefly zip replaces
  // the sprites. The soft glow is mine. In the desktop game another mod does that part.
  // ---------------------------------------------------------------------------
  // From Firefly's planet configs. A color is red, green, blue, and how many times to double it.
  const FIREFLY_WORLDS = (() => {
    const world = (glow, hot, primary, secondary, tertiary, streak, layer, layerStreak, shockwave, more = {}) => ({
      colors: Object.fromEntries(Object.entries({ glowColor: glow, hotColor: hot, primary, secondary, tertiary, streak, layer, layerStreak, shockwave }).map(([name, [r, g, b, twice]]) => [name, [r, g, b].map((v) => v / 255 * 2 ** twice)])),
      strength: 1, length: 1, wrapFresnel: 0, particles: 1800, streaks: [0, 0], ...more,
    });
    const glow = [191, 80, 50, 1.4], hot = [191, 90, 65, 2.5];
    return {
      Kerbin: world(glow, hot, [191, 99, 72, 3], [191, 70, 42, 1.5], [74, 80, 191, 2], [74, 80, 191, 2], [69, 69, 191, 2], [191, 99, 72, 3], [74, 90, 191, 3]),
      Duna: world(glow, hot, [76, 116, 191, 2.5], [151, 130, 191, 1.8], [191, 124, 73, 2], [191, 124, 73, 2], [191, 124, 73, 2], [76, 116, 191, 2.5], [34, 41, 191, 3], { strength: 0.5, particles: 1350, streaks: [0.07, -0.5] }),
      Eve: world(glow, hot, [83, 92, 191, 2], [52, 102, 191, 2], [122, 191, 170, 2], [122, 191, 170, 2], [125, 185, 191, 2], [70, 95, 191, 1.5], [96, 191, 159, 3], { length: 0.8, wrapFresnel: 1, particles: 1500, streaks: [0.07, -0.2] }),
      Jool: world(glow, hot, [32, 20, 191, 1.4], [191, 6, 6, 3], [191, 191, 88, 1.7], [191, 191, 88, 1.7], [69, 69, 191, 2], [32, 20, 191, 1.4], [140, 191, 161, 1], { wrapFresnel: 1, streaks: [0.07, 0] }),
    };
  })();
  const FIREFLY_MOST = 2800; // the strength of a full re-entry

  function flameRenderer(gl, reader) {
    const { program, set, texture, triangle, plain, leaveNoTrace } = glTools(gl);
    const MAP = 512, GRAIN = 512, SPRITE = 256, BLOOM = 0.42, HALOS = 5;
    const on = { shared: "entry.glsl", names: reader.PLACES };
    const hull = program("hull.frag", {}, [], { ...on, vertex: "hull.vert" }), heat = program("heat.frag", {}, [], { ...on, vertex: "heat.vert" });
    const trail = program("trail.frag", {}, [], { ...on, vertex: "trail.vert" }), shock = program("shock.frag", {}, [], { ...on, vertex: "shock.vert" }), debris = program("debris.frag", {}, [], { ...on, vertex: "debris.vert" });
    const scorch = program("scorch.frag", {}, [], { ...on, vertex: "scorch.vert" }), blocked = program("blocked.frag"), grain = program("grain.frag", {}, ["noise.glsl"]), sprite = program("sprite.frag", {}, ["noise.glsl"]), finish = program("finish.frag");
    const halo = [0, 1, 2].map((KIND) => program("halo.frag", { KIND }));
    const all = [hull, scorch, heat, trail, shock, debris, blocked, grain, sprite, finish, ...halo];
    const COUNTS = [18, 15, 1, 2070], LESS = [18, 15, 1, 690]; // sparks, debris, clusters, smoke
    let sprites = null, noiseMap = null, shape = null, airstream = null, fire = null, halos = [];
    // pictures: a list of four blocks of pixels from Firefly, or nothing for my own.
    function makeSprites(pictures) {
      const size = SPRITE;
      sprites = texture(gl.TEXTURE_2D_ARRAY, gl.RGBA8, [size, size, 4], { mips: 9, wrap: gl.CLAMP_TO_EDGE });
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      for (let i = 0; i < 4; i++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, sprites.texture, 0, i);
        plain(size, size);
        set(sprite, { kind: i });
        triangle();
      }
      gl.deleteFramebuffer(frame);
      gl.activeTexture(gl.TEXTURE0 + 24); gl.bindTexture(sprites.target, sprites.texture);
      if (pictures) upload(() => pictures.forEach((pixels, i) => { if (pixels) gl.texSubImage3D(sprites.target, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels); }));
      gl.generateMipmap(sprites.target);
    }
    // The game may have odd settings for reading pixels from memory.
    function upload(work) {
      const keep = [gl.UNPACK_ALIGNMENT, gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_IMAGE_HEIGHT, gl.UNPACK_SKIP_IMAGES, gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL].map((n) => [n, gl.getParameter(n)]), buffer = gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING);
      for (const [n] of keep) gl.pixelStorei(n, n === gl.UNPACK_ALIGNMENT ? 1 : 0);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      work();
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffer);
      for (const [n, v] of keep) gl.pixelStorei(n, v);
    }
    // A picture to draw into, with or without room for depth.
    const room = (format, size, depth, filter) => {
      const t = { ...texture(gl.TEXTURE_2D, format, size, { wrap: gl.CLAMP_TO_EDGE, filter }), frame: gl.createFramebuffer(), depth: depth && gl.createRenderbuffer(), size };
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
      if (!depth) return t;
      gl.bindRenderbuffer(gl.RENDERBUFFER, t.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, size[0], size[1]);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.depth);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      return t;
    };
    const drop = (r) => { gl.deleteFramebuffer(r.frame); if (r.depth) gl.deleteRenderbuffer(r.depth); gl.deleteTexture(r.texture); };
    const into = (r) => { gl.bindFramebuffer(gl.FRAMEBUFFER, r.frame); plain(...r.size); };
    function makeNoise() {
      if (!noiseMap) {
        noiseMap = texture(gl.TEXTURE_2D, gl.RGBA8, [GRAIN, GRAIN]);
        const frame = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, noiseMap.texture, 0);
        plain(GRAIN, GRAIN);
        set(grain, {}); triangle();
        gl.deleteFramebuffer(frame);
        shape = room(gl.RGBA16F, [MAP, MAP], true, gl.NEAREST);
        airstream = room(gl.RGBA16F, [MAP, MAP], false, gl.NEAREST);
      }
    }
    function makeRooms(size) {
      if (fire && fire.size[0] === size[0] && fire.size[1] === size[1]) return;
      if (fire) [fire, ...halos].forEach(drop);
      fire = room(gl.RGBA16F, size, true);
      halos = Array.from({ length: HALOS }, (_, i) => room(gl.RGBA16F, size.map((v) => Math.max(2, v >> (i + 1))), false));
    }

    // Every part of the ship with one program.
    function each(parts, prog, values, array, draw) {
      set(prog, values);
      const place = prog.at("place"), unplace = prog.at("unplace");
      for (const { mesh, place: m } of parts) {
        gl.uniformMatrix4fv(place, false, m);
        if (unplace) gl.uniformMatrix3fv(unplace, false, inverse(m));
        gl.bindVertexArray(mesh[array]);
        draw(mesh);
      }
    }
    const solid = (mesh) => gl.drawArrays(gl.TRIANGLES, 0, mesh.faces * 3);
    function inverse(m) {
      const [a, b, c, , d, e, f, , g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C || 1;
      return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / D);
    }

    // groups: ships, each with parts (mesh, place), middle, radius, box (three half sides)
    //   and lengthScale.
    // scene: wind (the way they fly), side and over (at right angles to it), strength, state,
    //   time, world (one of FIREFLY_WORLDS), eye, right, up, back (camera), zoomX, zoomY,
    //   depthA, depthB, sprites, light (fewer pixels and less smoke) and marks (the
    //   scorching: burnt is where the heat came from, dose how much there was) and marked
    //   (the groups that have it).
    let clock = { time: 0, trail: 0, wrap: 0 };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], part = (v) => v - Math.floor(v);
    function draw(groups, scene) {
      for (const p of all) { if (!p.ready()) return false; if (!p.ok) { p.check(); p.ok = true; } }
      return leaveNoTrace((s) => {
        makeNoise();
        const { wind, side, over, eye, right, up, back, strength, state, world, time } = scene, speed = strength / 4000 - 0.08 * state;
        const passed = Math.min(0.25, Math.max(0, time - clock.time));
        clock = { time, trail: part(clock.trail - passed * 8 * (speed + 0.5)), wrap: part(clock.wrap - passed * 0.2 * (speed + 0.5)) };
        const zx = 1 / scene.zoomX, zy = 1 / scene.zoomY;
        const look = (A, B) => [right[0] * zx, up[0] * zy, back[0] * A, -back[0], right[1] * zx, up[1] * zy, back[1] * A, -back[1], right[2] * zx, up[2] * zy, back[2] * A, -back[2], -dot(right, eye) * zx, -dot(up, eye) * zy, -dot(back, eye) * A + B, dot(back, eye)];
        if (scene.marks) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
          plain(...s.view.slice(2)); gl.viewport(...s.view);
          gl.colorMask(true, true, true, false);
          gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
          gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -4);
          gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.DST_COLOR, gl.ZERO);
          for (const g of scene.marked || groups) each(g.parts, scorch, { view: look(scene.depthA, scene.depthB), ...scene.marks, noiseMap }, "solid", solid);
          gl.polygonOffset(0, 0);
        }
        if (strength < 20) return true;
        makeRooms([2, 3].map((i) => Math.max(2, s.view[i] >> (scene.light ? 1 : 0))));
        if (!sprites) makeSprites(scene.sprites);
        const near = 0.2, far = 6000, fromCamera = look(-(far + near) / (far - near), -2 * far * near / (far - near)), pieces = scene.light ? LESS : COUNTS;
        const shared = { view: fromCamera, wind, side, over, eye, strength, fxState: state, noiseMap };

        // The ships as the camera sees them, so fire behind them stays behind them.
        into(fire);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
        gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
        gl.colorMask(false, false, false, false);
        for (const g of groups) each(g.parts, hull, { view: fromCamera, middle: g.middle, wind, side, over, radius: g.radius }, "solid", solid);

        for (const g of groups) {
          const { middle, radius, parts } = g, r = radius;
          // The ship as the wind sees it.
          into(shape);
          gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
          gl.clearBufferfv(gl.COLOR, 0, [-10, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
          const fromFront = [side[0] / r, over[0] / r, -wind[0] / r, 0, side[1] / r, over[1] / r, -wind[1] / r, 0, side[2] / r, over[2] / r, -wind[2] / r, 0, -dot(side, middle) / r, -dot(over, middle) / r, dot(wind, middle) / r, 1];
          each(parts, hull, { view: fromFront, middle, wind, side, over, radius }, "solid", solid);
          into(airstream);
          set(blocked, { source: shape }); triangle();

          into(fire);
          gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
          gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          const here = { ...shared, airstream, middle, radius, lengthScale: g.lengthScale * world.length };
          const rate = Math.min(1, (strength - world.particles) / 600);
          if (rate > 0) {
            set(debris, { ...here, counts: pieces, boxX: g.box[0], boxY: g.box[1], boxZ: g.box[2], right, up, back, time: time % 3600, rate, zoomY: scene.zoomY, sprites });
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, pieces.reduce((a, b) => a + b));
          }
          each(parts, heat, { ...here, glowColor: world.colors.glowColor, hotColor: world.colors.hotColor, glowMultiplier: 1 }, "solid", solid);
          if (strength < 50) continue;
          gl.blendFunc(gl.ONE, gl.ONE);
          const { primary, secondary, tertiary, streak, layer, layerStreak, shockwave } = world.colors;
          const drift = [0.7, 0.35, 0.75, 0.4].map((v) => part(v * time));
          each(parts, trail, { ...here, primary, secondary, tertiary, streak, layer, layerStreak, streaks: world.streaks, wrapFresnel: world.wrapFresnel, drift, drift2: [part(-0.3 * time), part(-0.65 * time), 0, 0], scroll: [part(0.6 * time), clock.trail, part(0.1 * time), clock.wrap], opacity: [1, 1] }, "triangles", (mesh) => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, state < 0.6 ? 6 : 14, mesh.faces));
          if (strength >= 1000) each(parts, shock, { ...here, shockwave, drift }, "triangles", (mesh) => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 11, mesh.faces));
        }

        // The soft glow.
        let from = fire;
        halos.forEach((to, i) => { into(to); set(halo[i ? 1 : 0], { source: from, texel: [1 / from.size[0], 1 / from.size[1]], strength: 1 }); triangle(); from = to; });
        for (let i = HALOS - 2; i >= 0; i--) {
          into(halos[i]);
          gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE);
          set(halo[2], { source: from, texel: [1 / from.size[0], 1 / from.size[1]], strength: 1 }); triangle(); from = halos[i];
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, s.draw);
        plain(...s.view.slice(2)); gl.viewport(...s.view);
        gl.colorMask(true, true, true, false);
        gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        set(finish, { fire, glow: halos[0], bloom: BLOOM / HALOS });
        triangle();
        return true;
      });
    }
    return { draw };
  }

  const Flames = (() => {
    const { cls, at, u32, i32, f32, f64, stringOf, vec } = Game;
    const NEAR = "Camera 00", MATRIX = /ObjectToWorld(\[0\])?$/, PART = "_TemperatureColor";
    let fire = "on", scorch = true, gl = null, real = null, reader = null, renderer = null, parts = null, scene = null, errors = 0, force = 0, drawn = 0;

    // --- remembering where the game puts things
    // The game plugs the buffers of a mesh in again before every draw, so a part is
    // its buffers, how the corners lie in them, and where the part is.
    const plugs = []; // place of an input -> [buffer, how to read it]
    let bound = null;
    const places = new WeakMap(), details = new WeakMap(); // matrix slot -> its last value, program -> what it is
    function watch(context) {
      gl = context;
      const { getUniformLocation, drawElements, bindBuffer, vertexAttribPointer } = gl;
      gl.bindBuffer = function (kind, buffer) {
        if (kind === gl.ARRAY_BUFFER) bound = buffer;
        return bindBuffer.call(gl, kind, buffer);
      };
      gl.vertexAttribPointer = function (place, ...how) {
        plugs[place] = [bound, how];
        return vertexAttribPointer.call(gl, place, ...how);
      };
      gl.getUniformLocation = function (prog, name) {
        const slot = getUniformLocation.call(gl, prog, name);
        if (slot && MATRIX.test(name)) { const d = detail(prog); d.place = d.place || new Float32Array(16); places.set(slot, d.place); }
        return slot;
      };
      gl.uniform4fv = function (slot, data, from = 0, count = 0) {
        if (from < 0) from += 2 ** 30; // the game's memory above 2 GB, see "Fix 10"
        const kept = slot && places.get(slot);
        if (kept) { const end = from + Math.min(16, count || data.length - from); for (let i = from, k = 0; i < end; i++, k++) kept[k] = data[i]; }
        const { uniform4fv } = WebGL2RenderingContext.prototype;
        return count ? uniform4fv.call(gl, slot, data, from, count) : uniform4fv.call(gl, slot, data);
      };
      gl.drawElements = function (kind, count, type, from) {
        if (parts) try { remember([kind, count, type, from]); } catch (error) { failed(error); }
        return drawElements.call(gl, kind, count, type, from);
      };
      real = { getUniformLocation };
      reader = meshReader(gl, (kind, buffer) => bindBuffer.call(gl, kind, buffer));
    }
    function detail(prog) {
      if (!details.has(prog)) details.set(prog, { place: null, corner: -2, normal: -1, uv: -1, part: false });
      return details.get(prog);
    }
    function look(prog, d) {
      [d.corner, d.normal, d.uv] = ["in_POSITION0", "in_NORMAL0", "in_TEXCOORD0"].map((n) => gl.getAttribLocation(prog, n));
      d.part = !!real.getUniformLocation.call(gl, prog, PART);
    }
    // Called for everything the near camera draws while the ship is hot.
    function remember(args) {
      const prog = gl.getParameter(gl.CURRENT_PROGRAM), d = detail(prog);
      if (d.corner === -2) look(prog, d);
      if (!d.part || d.corner < 0 || !d.place) return;
      const m = d.place;
      if (Math.hypot(m[12] - scene.middle[0], m[13] - scene.middle[1], m[14] - scene.middle[2]) > 80) return;
      const indices = gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING), corner = plugs[d.corner];
      if (args[0] !== gl.TRIANGLES || !corner || !corner[0] || !indices || gl.getParameter(gl.VERTEX_ARRAY_BINDING) || parts.length > 600) return;
      const mesh = reader.find(indices, args, corner, plugs[d.normal], plugs[d.uv]);
      if (mesh.bad || parts.some((p) => p.mesh.key === mesh.key && p.place.every((v, i) => v === m[i]))) return;
      parts.push({ mesh, place: Float32Array.from(m) });
    }

    // --- how hot is it
    const ship = () => {
      const globals = u32(cls("FlightGlobals").statics() + cls("FlightGlobals").offset("_fetch"));
      return globals ? u32(at(globals, "activeVessel")) : 0;
    };
    // Firefly asks the game how strong its own effect is and makes that 0 to 2800.
    let logic = 0, asked = -1e9, last = { strength: 0, time: 0 };
    function strengthOf(vessel, world) {
      const now = performance.now();
      if (now - asked > 2000 || (logic && !u32(logic + 8))) { asked = now; logic = Frame.find("AerodynamicsFX"); }
      if (force) return { strength: force * FIREFLY_MOST, state: 1 };
      if (!logic || !u32(logic + 8)) return { strength: 0, state: 0 };
      const state = Math.min(1, Math.max(0, f32(at(logic, "state")))), pressure = f64(at(vessel, "dynamicPressurekPa"));
      let much = Math.max(0, f32(at(logic, "FxScalar"))) * (0.13 + 0.87 * state);
      much = Math.min(1, much + Math.min(pressure * 10, 0.2) * state) * FIREFLY_MOST;
      if (!Number.isFinite(much)) return { strength: 0, state: 0 };
      // Changes come in softly.
      const passed = Math.min(1, (now - last.time) / 1000), far = Math.abs(much - last.strength) / FIREFLY_MOST;
      last = { time: now, strength: last.strength + (much - last.strength) * Math.min(1, passed * (1 + far * 2)) };
      return { strength: last.strength * world.strength, state };
    }
    // The game has its own re-entry effect, but its flames need a geometry shader. All
    // that is left of it in a browser is a light that paints the ship flat orange.
    let dimmed = false;
    function gameLight(shine) {
      if (shine && !dimmed) return;
      const lamp = logic && u32(logic + 8) && u32(at(logic, "fxLight"));
      if (lamp && u32(lamp + 8)) Frame.unity("Light", "set_cullingMask", 1)(lamp, shine ? 1 : 0);
      dimmed = !shine;
    }
    function turn(value) {
      fire = value;
      if (fire === "off") try { gameLight(true); } catch (_) { /* the light is a detail */ }
    }
    // --- scorching, with the numbers from BurnMarks
    const burnt = new Map(); // number of a ship -> how much heat it took, and from where
    const turned = (q, v, way) => { // a direction turned by a rotation, or back
      const [x, y, z] = [q[0] * way, q[1] * way, q[2] * way], t = cross([x, y, z], v).map((c) => c * 2), u = cross([x, y, z], t);
      return v.map((c, i) => c + q[3] * t[i] + u[i]);
    };
    function marksOf(vessel, wind) {
      const number = u32(at(vessel, "persistentId")), clock = f64(at(vessel, "missionTime"));
      let m = burnt.get(number);
      if (!m || clock < m.clock - 1) burnt.set(number, m = { dose: 0, from: [0, 0, 0], clock }); // new, or the player went back in time
      const passed = clock - m.clock, hot = passed > 0.5 && f64(at(vessel, "atmDensity")) > 0 && f64(at(vessel, "srfSpeed")) > 250;
      if (m.dose < 0.01 && !hot) { if (passed > 0.5) m.clock = clock; return null; }
      const transform = Frame.unity("Component", "get_transform")(vessel), q = Game.withStack((room) => { const p = room(16); Frame.unity("Transform", "get_rotation")(p, transform); return [0, 4, 8, 12].map((i) => f32(p + i)); });
      if (hot) {
        let heat = 0;
        for (const part of Game.list(u32(at(vessel, "parts")))) { const most = f64(at(part, "skinMaxTemp")); if (most > 700) heat = Math.max(heat, Math.min(1, (f64(at(part, "skinTemperature")) - 700) / (most - 700))); }
        const more = heat > 0.001 ? 0.22 * heat ** 1.7 * Math.min(passed, 5) : 0, from = turned(q, wind, -1);
        m.dose = Math.min(0.94, m.dose + more); m.from = m.from.map((v, i) => v + from[i] * more); m.clock = clock;
      }
      return m.dose < 0.01 ? null : { dose: m.dose, burnt: unit(turned(q, unit(m.from), 1)) };
    }
    function cameraStarts(name) {
      if (name !== NEAR) return;
      const vessel = ship();
      if (!vessel || !u32(vessel + 8)) return;
      const planet = stringOf(u32(at(cls("Vessel").method("get_mainBody", 0)(vessel), "bodyName"))), world = FIREFLY_WORLDS[planet] || FIREFLY_WORLDS.Kerbin;
      const { strength, state } = fire === "off" ? { strength: 0, state: 0 } : strengthOf(vessel, world);
      const middle = [0, 4, 8].map((i) => f32(at(vessel, "CoM") + i)), speed = vec(at(vessel, "srf_velocity"));
      if (!middle.every(Number.isFinite)) return;
      const marks = scorch ? marksOf(vessel, unit(speed)) : null;
      if (strength < 20 && !marks) return;
      scene = { strength, state, world, middle, speed, planet, vessel, marks };
      parts = [];
      if (drawn % 30 === 0) try { gameLight(false); } catch (_) { /* the light is a detail */ }
    }

    const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const started = performance.now();
    // Parts that touch belong together. What was just dropped gets its own fire.
    function shipsOf(found) {
      const balls = found.map(({ mesh, place: m }) => {
        const c = [0, 1, 2].map((a) => (mesh.low[a] + mesh.high[a]) / 2), h = [0, 1, 2].map((a) => (mesh.high[a] - mesh.low[a]) / 2);
        const middle = [0, 1, 2].map((r) => m[r] * c[0] + m[r + 4] * c[1] + m[r + 8] * c[2] + m[r + 12]);
        return { middle, radius: Math.hypot(...[0, 1, 2].map((a) => h[a] * Math.hypot(m[a * 4], m[a * 4 + 1], m[a * 4 + 2]))) };
      });
      const group = new Array(found.length).fill(-1), groups = [];
      for (let i = 0; i < found.length; i++) {
        if (group[i] >= 0) continue;
        const list = [i];
        group[i] = groups.length;
        for (let k = 0; k < list.length; k++) for (let n = 0; n < found.length; n++) {
          if (group[n] >= 0) continue;
          const a = balls[list[k]], b = balls[n];
          if (Math.hypot(a.middle[0] - b.middle[0], a.middle[1] - b.middle[1], a.middle[2] - b.middle[2]) < a.radius + b.radius + 0.4) { group[n] = groups.length; list.push(n); }
        }
        groups.push(list.map((n) => found[n]));
      }
      return groups.sort((a, b) => b.length - a.length).slice(0, 3);
    }
    // The box around a ship, along the sides of its biggest part.
    function boxOf(list) {
      const size = ({ mesh, place: m }) => [0, 1, 2].reduce((v, a) => v * ((mesh.high[a] - mesh.low[a]) * Math.hypot(m[a * 4], m[a * 4 + 1], m[a * 4 + 2]) + 0.01), 1);
      const big = list.reduce((a, b) => (size(b) > size(a) ? b : a)).place, x = unit([big[0], big[1], big[2]]), y0 = [big[4], big[5], big[6]], z = unit(cross(x, y0)), axes = [x, cross(z, x), z];
      const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      for (const { mesh, place: m } of list) for (let corner = 0; corner < 8; corner++) {
        const [a, b, c] = [0, 1, 2].map((i) => (corner >> i & 1 ? mesh.high[i] : mesh.low[i])), p = [0, 1, 2].map((r) => m[r] * a + m[r + 4] * b + m[r + 8] * c + m[r + 12]);
        axes.forEach((axis, i) => { const v = dot(axis, p); low[i] = Math.min(low[i], v); high[i] = Math.max(high[i], v); });
      }
      const middle = [0, 1, 2].map((r) => axes.reduce((sum, axis, i) => sum + axis[r] * (low[i] + high[i]) / 2, 0)), half = [0, 1, 2].map((i) => (high[i] - low[i]) / 2);
      return { parts: list, middle, radius: Math.min(2000, Math.max(0.3, Math.hypot(...half) * 1.02)), box: axes.map((axis, i) => axis.map((v) => v * half[i])) };
    }
    // Parts outside of the picture aren't drawn by the game, so a ship looks smaller when
    // the camera is close. Its flames shouldn't.
    let biggest = { ship: 0, parts: 0, radius: 0 };
    function cameraDone(name, camera) {
      let found = parts;
      parts = null;
      if (name !== NEAR || !found || !found.length) return;
      renderer = renderer || flameRenderer(gl, reader);
      const view = Frame.viewOf(camera);
      if (!view) return;
      // New meshes are read a few at a time.
      const fresh = found.filter((p) => !p.mesh.faces);
      if (fresh.length) glTools(gl).leaveNoTrace(() => { for (const p of fresh.slice(0, 24)) p.mesh = reader.build(p.mesh) || p.mesh; });
      found = found.filter((p) => p.mesh.faces);
      if (!found.length) return;
      const wind = unit(Math.hypot(...scene.speed) > 1 ? scene.speed : [0, -1, 0]), side = unit(cross(wind, Math.abs(wind[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), over = cross(wind, side);
      const groups = shipsOf(found).map(boxOf), count = i32(u32(at(scene.vessel, "parts")) + 12);
      if (biggest.ship !== scene.vessel || biggest.parts !== count) biggest = { ship: scene.vessel, parts: count, radius: 0 };
      groups.forEach((g, i) => {
        if (i === 0) biggest.radius = Math.max(biggest.radius, g.radius);
        g.lengthScale = 1 + ((i === 0 ? biggest.radius : g.radius) / 2 - 1) * 0.3;
      });
      const away = (g) => Math.hypot(...g.middle.map((v, i) => v - scene.middle[i])), own = groups.reduce((a, b) => (away(b) < away(a) ? b : a));
      if (renderer.draw(groups, { ...view, wind, side, over, strength: scene.strength, state: scene.state, world: scene.world, marks: scene.marks, marked: [own], light: fire === "low", sprites: Flames.sprites, time: (performance.now() - started) / 1000 })) { drawn++; errors = 0; }
      scene.groups = groups;
    }
    function failed(error) {
      parts = null;
      if (++errors < 30 && !/\.frag/.test(error.message)) return;
      turn("off");
      scorch = false;
      console.error("[KSPWeb Fixes] re-entry flames:", error);
      note("The re-entry flames don't work here: " + error.message.slice(0, 160) + ".");
    }
    return { sprites: null, watch, cameraStarts, cameraDone, failed, get on() { return fire !== "off" || scorch; }, get level() { return fire; }, set level(v) { turn(v); }, get scorch() { return scorch; }, set scorch(v) { scorch = v; }, burnt, get drawn() { return drawn; }, set force(v) { force = v; }, get parts() { return parts; }, get scene() { return scene; }, get logic() { return logic; }, strengthOf, boxOf, ship };
  })();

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
    attempt("menu button", menuButton);
    try {
      if (localStorage.getItem("kspwebGraphicsHint") === "4") return;
      localStorage.setItem("kspwebGraphicsHint", "4");
      note("New: hundreds of part mods! You find them in the launcher, under “My mods”. Press Tab for graphics and the stock parts switch.", 15);
    } catch (_) { /* a private window can't remember it, so don't nag */ }
  }

  // A button in the corner of the main menu, for everyone who doesn't know Tab.
  function menuButton() {
    const button = el("button", { id: "kspwebMenuButton", hidden: true, textContent: "Graphics and mods (Tab)", onclick: () => { button.blur(); if (!graphicsWindow) toggleGraphics(); } });
    button.style.cssText = "position:fixed;top:16px;right:16px;z-index:2999;min-height:38px;padding:6px 14px;border:1px solid #6c6c78;border-radius:4px;background:rgba(38,38,44,.9);color:#ececec;font:14px system-ui,sans-serif;cursor:pointer";
    button.append(el("style", { textContent: "#kspwebMenuButton[hidden] { display: none } #kspwebMenuButton:hover { border-color: #ffb400 !important }" }));
    for (const type of ["mousedown", "mouseup", "click", "keydown", "keyup"]) button.addEventListener(type, (e) => { if (e.key !== "Tab" && e.key !== "F7") e.stopPropagation(); });
    document.body.append(button);
    setInterval(() => {
      let menu = false;
      try { menu = Clouds.scene() === 2; } catch (_) { /* between two scenes */ }
      button.hidden = !menu || !!graphicsWindow;
    }, 500);
  }

  // Parts are loaded before the menu shows up, so this needs a fresh start.
  function stockChoice() {
    const before = stockOnly(), box = el("input", { type: "checkbox", checked: before, onchange: () => { setStockOnly(box.checked); again.hidden = !gameModule || box.checked === before; } });
    const again = el("div", { hidden: true }, el("p", { className: "kw-small", textContent: "This counts from the next start. Save your flight first." }),
      el("div", { className: "kw-buttons" }, el("button", { textContent: "Restart the game", onclick: () => location.reload() })));
    return el("div", {}, el("label", { className: "kw-check" }, box, "Stock parts only (loads faster)"), again);
  }

  let graphicsWindow = null, openedWithTab = false;
  function toggleGraphics() {
    if (graphicsWindow) { graphicsWindow.remove(); graphicsWindow = null; return; }
    const choice = (name, options) => {
      const select = el("select", { onchange: () => setGraphics(name, select.value) }, ...options.map(([value, label]) => el("option", { value, textContent: label, selected: GRAPHICS[name] === value })));
      return select;
    };
    const speed = el("p", { className: "kw-status" });
    const win = el("div", { id: "kspwebGraphics" }, el("h2", { textContent: "Graphics and mods" }),
      el("label", {}, "3D clouds on Kerbin", choice("clouds", [["off", "Off"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["ultra", "Ultra"]])),
      el("label", {}, "Re-entry effects (Firefly)", choice("flames", [["off", "Off"], ["low", "Low"], ["on", "High"]])),
      el("label", {}, "Scorch marks after re-entry", choice("scorch", [["on", "On"], ["off", "Off"]])),
      el("label", {}, "Main menu with air, aurora and glow", choice("menu", [["on", "On"], ["off", "Off"]])),
      gameModule ? speed : "",
      stockChoice(),
      el("p", { className: "kw-small", textContent: gameModule ? "Pick the highest setting that still feels smooth. Changes work right away." : "In the game, press Tab to open this again." }),
      el("div", { className: "kw-buttons" }, el("button", { textContent: gameModule ? "Close (Tab)" : "Close", onclick: toggleGraphics })));
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-label", "Graphics and mods");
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

  log("loaded");
})();
