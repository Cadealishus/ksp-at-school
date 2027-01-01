# KSPWeb Fixes

A userscript that fixes bugs in the browser port of Kerbal Space Program at `ksp.ishotupa.school`: white VAB, invisible water, rainbow rings on Kerbin, double fuel, missing drag, right-click menus, F5, text boxes, mod toggles and clouds.

It also adds:

- **3D clouds (Tab or F7):** real volumetric clouds on Kerbin, with four quality levels. The cloud model is ported from [three-clouds](https://github.com/takram-design-engineering/three-geospatial) by Shota Matsuda.
- **Firefly re-entry effects (Tab or F7):** a port of [Firefly](https://github.com/M1rageDev/Firefly) by MirageDev. The heat shield glows, and the plasma trail grows out of the real shape of your ship. Import your own Firefly zip under "My mods" to use its sparks and smoke too. Scorch marks stay on the side that took the heat, after [BurnMarks](https://github.com/CritZitGaming/KSP-BurnMarks) by CritZitGaming.
- **New main menu:** Kerbin with real air, sharp clouds, a night side and northern lights, in front of a nebula. Tab or F7 opens the settings to turn it off.
- **Part mods:** a list of several hundred part mods under "My mods". One click adds one. You can also import a mod's normal zip, such as ReStock. Models, textures and configs always work.
- **Plugins (experimental):** runs the real C# code (`.dll`) of mods, such as BDArmory's guns. Off by default, because it makes the start slower. Turn on "Plugins" in the launcher, then import the mod's full zip. Mods from the one-click list come without their plugin for now. Plugins that use Harmony or native desktop code don't work, and neither do desktop asset bundles.
- **Stock parts only:** a switch in the launcher and in the Tab window that starts the game without part mods, so it loads faster.
- **Planet mover (F8):** push planets and moons with your engines, and crash them into each other. Based on [Celestial Body Mover](https://github.com/Clayell/CelestialBodyMover) by Clayel.

Install it from https://cadealishus.github.io/ksp-at-school/. Use the bookmark, or [Tampermonkey](https://www.tampermonkey.net/) to have the fixes always on.

This is an unofficial fan project. It contains no game files. The mods in the list belong to their authors, see [mods/CREDITS.md](mods/CREDITS.md).

## Files

| Path | What it is |
|---|---|
| `index.html` | The website |
| `launcher.html` | A small launcher in one file. Also works pasted into JSFiddle |
| `kspweb-fixes.user.js` | The built script. Don't edit it, it gets overwritten |
| `src/fixes.src.js` | The code of every fix. Edit this one |
| `src/modulemanager.js`, `src/mods.js` | The mod importer: applies ModuleManager patches and adds a mod's files |
| `src/standins.js` | Replaces common mod plugins with parts of the stock game, for example tank switching |
| `src/plugins/` | Runs C# plugins: translates a mod's `.dll` to WebAssembly and links it into the running game. `start.js` is the part in the browser, `dll.js` reads the file, `world.js` knows the game's own classes, `classes.js`, `compile.js` and `link.js` do the translating |
| `src/plugins/extras/` | Functions of Unity and C# that the browser version of the game left out, written again for plugins. `build.sh` compiles them |
| `src/plugins/test/` | Small plugins to test with |
| `src/drag.js` | Measures the drag of a mod's parts from their models |
| `src/catalog.js`, `src/models.js` | The list of part mods, and how its small downloads are turned back into models and textures |
| `mods/` | The part mods in the list, with pictures. See `mods/CREDITS.md` |
| `src/known-modules.txt` | The part modules that are compiled into the port |
| `src/game.js` | Reads the game's fields and calls its functions by their C# name |
| `src/planets.js`, `src/planetwindow.js`, `src/boom.js` | The planet mover, its window and the explosions |
| `src/clouds/`, `src/flames/`, `src/space/` | The 3D clouds, the re-entry flames and the main menu: shaders and the code that runs them |
| `src/frame.js`, `src/gltools.js`, `src/graphics.js` | Painting into the game's picture, and the graphics window |
| `src/bookmark.js` | The code inside the bookmark |
| `src/drag-measurements.json` | Part shapes measured from the part models |
| `src/make.js` | Builds the script and puts the version and bookmark on the pages |
| `src/build.js`, `src/mu.js` | Measure the part shapes again. Needs the game's files |
| `src/test.js` | Checks the drag fix. Needs the game's files |
| `src/test-mods.js` | Checks the mod importer with a real mod zip. Needs the game's files |
| `THIRD_PARTY.md` | Work by others, and its licenses |
| `LICENSE` | The license of this project: GPL-3.0 |

## Making a change

1. Edit the files in `src` and raise `@version` in `src/fixes.src.js`. Tampermonkey only updates when the version goes up.
2. Build it:

```bash
node src/make.js
```

3. Commit and push. GitHub Pages updates by itself.
