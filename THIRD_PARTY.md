# Third-party work

## Celestial Body Mover

The thrust rules in `src/planets.js` are ported from [Celestial Body Mover](https://github.com/Clayell/CelestialBodyMover) by Clayel, used under this license:

```
MIT License

Copyright (c) 2023, Martin Reverda (Nazfib) for TWP2 Renderer

Copyright (c) 2026 Clayel

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 3D clouds

The cloud shapes, layers and lighting in `src/clouds/` are ported from [three-clouds](https://github.com/takram-design-engineering/three-geospatial/tree/main/packages/clouds) by Shota Matsuda. Its noise comes from [TileableVolumeNoise](https://github.com/sebh/TileableVolumeNoise) by Sébastien Hillaire and from [GLM](https://github.com/g-truc/glm). All three are used under this license:

```
MIT License

Copyright (c) 2024 Shota Matsuda (three-clouds)

Copyright (c) 2017 Sébastien Hillaire (TileableVolumeNoise)

Copyright (c) 2005 - G-Truc Creation (GLM)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

No code or art from blackrack's volumetric clouds or EVE is in this repository. The script reads cloud heights and wind speed from the `clouds.cfg` that is already part of the game.

## Mods you import

This repository contains no mod files. ReStock, BDArmory and other mods have their own licenses. You download them from their own pages, and they stay in your browser.

## Firefly

The re-entry effects are a port of [Firefly](https://github.com/M1rageDev/Firefly) by MirageDev, licensed under the [GNU General Public License, version 3](LICENSE). Because of that, this whole project is under the same license.

Firefly's core shader follows [Atmospheric Entry](https://leah-lindner.com/blog/atmospheric-entry/) by Leah Lindner.

Ported: the glow, trail and bow shock shaders, the particle settings, the planet colors, and how the strength of the effect is worked out. Changed in January 2027 for browsers: instances take the place of geometry shaders, everything is worked out in world space, and the shadow test uses a map made beforehand. The soft glow around the fire is not from Firefly.

Firefly's pictures and models are All Rights Reserved and are not in this repository. The noise and the sprites are made by shaders in `src/flames/`. If you import your own Firefly zip, your browser reads the pictures of sparks and smoke from it and shows those instead. They stay in your browser.

## BurnMarks

The shape, color and speed of the scorch marks come from [BurnMarks](https://github.com/CritZitGaming/KSP-BurnMarks) by CritZitGaming:

```
MIT License

Copyright (c) 2026 CritZitGaming

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
