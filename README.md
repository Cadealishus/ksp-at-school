# KSPWeb Fixes

A userscript that fixes bugs in the browser port of Kerbal Space Program at `ksp.ishotupa.school`: white VAB, invisible water, double fuel, missing drag, right-click menus, F5, text boxes and mod toggles.

Install it from https://cadealishus.github.io/ksp-at-school/. You need [Tampermonkey](https://www.tampermonkey.net/).

This is an unofficial fan project. It contains no game files.

## Files

| Path | What it is |
|---|---|
| `index.html` | The install page |
| `kspweb-fixes.user.js` | The built script. Don't edit it, it gets overwritten |
| `src/fixes.src.js` | The code of every fix. Edit this one |
| `src/drag-measurements.json` | Part shapes measured from the part models |
| `src/make.js` | Builds the script and puts its version on the page |
| `src/build.js`, `src/mu.js` | Measure the part shapes again. Needs the game's files |
| `src/test.js` | Checks the drag fix. Needs the game's files |

## Making a change

1. Edit `src/fixes.src.js` and raise `@version`. Tampermonkey only updates when the version goes up.
2. Build it:

```bash
node src/make.js
```

3. Commit and push. GitHub Pages updates by itself.
