// Glowing air around a ship that comes in too fast. The "hull" picture is the ship
// as the wind sees it: how much ship there is, and how far forward it reaches.
// Its blurry versions give the shape of the wake, which spreads out behind.
// Coordinates are in metres with the ship in the middle, flying towards +z.
in vec2 ndc;
layout(location = 0) out vec4 outputColor;
layout(location = 1) out float outputDepth;
uniform vec3 eye, rayX, rayY, rayZ;
uniform float wide, ahead, tail;   // the box that holds all of it
uniform float heat, time, shift, gap;
uniform vec3 hotColor, warmColor, coolColor;
uniform sampler2D hull, shipDepth;
uniform highp sampler3D noise;

float cloudy(vec3 p) { return textureLod(noise, p, 0.0).r * 0.6 + textureLod(noise, p * 2.3 + 0.37, 0.0).r * 0.4; }

void main() {
  outputColor = vec4(0.0);
  outputDepth = 1e6;
  vec3 view = rayX * ndc.x + rayY * ndc.y + rayZ;
  float stretch = length(view);
  vec3 ray = view / stretch;
  vec3 low = vec3(-wide, -wide, -tail), high = vec3(wide, wide, ahead);
  vec3 a = (low - eye) / ray, b = (high - eye) / ray, near = min(a, b), far = max(a, b);
  float from = max(max(near.x, max(near.y, near.z)), 0.05), to = min(far.x, min(far.y, far.z));
  float ship = texture(shipDepth, ndc * 0.5 + 0.5).g * stretch;
  to = min(to, ship);
  if (to <= from) return;

  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + shift);
  float size = (to - from) / float(FLAME_STEPS);
  vec3 light = vec3(0.0);
  float where = 0.0, weight = 0.0;
  for (int i = 0; i < FLAME_STEPS; ++i) {
    float along = from + (float(i) + jitter) * size;
    vec3 p = eye + ray * along;
    vec2 uv = p.xy / wide * 0.5 + 0.5;
    vec2 sharp = textureLod(hull, uv, 1.0).rg, soft = textureLod(hull, uv, 4.0).rg;
    float front = (sharp.g + soft.g * 0.04) / (sharp.r + soft.r * 0.04 + 1e-4); // how far forward the ship is here
    float behind = front - p.z, past = max(behind, 0.0) / tail;
    // The bright sheet of squeezed air just in front of the ship.
    float cap = textureLod(hull, uv, 2.5).r;
    float away = gap * (0.35 + 0.65 * cap);
    float sheet = cap * cap * smoothstep(-away * 1.6, -away * 0.5, behind) * (1.0 - smoothstep(-away * 0.5, away * 1.3, behind));
    // The wake closes in behind the ship and gets torn into streaks by the wind.
    float rush = p.z / wide, slow = cloudy(vec3(p.xy / wide * 1.3, rush * 0.22 + time * 1.3));
    vec2 torn = vec2(slow, cloudy(vec3(p.yx / wide * 1.3 + 0.5, rush * 0.22 + time * 1.3))) - 0.5;
    vec2 inward = (uv - 0.5) * (1.0 + 0.9 * past) + 0.5 + torn * (0.05 + 0.5 * past);
    float body = textureLod(hull, inward, 1.0 + 4.0 * pow(past, 0.6)).r;
    float streaks = cloudy(vec3(p.xy / wide * 7.0 + torn * 0.5, rush * 0.14 + time * 2.1));
    streaks = smoothstep(0.34, 0.72, streaks);
    float skin = body * (1.15 - body) * 2.6;                 // hottest along the edge, where the air rushes past
    float reach = exp(-past * (5.6 - 2.2 * heat)) * smoothstep(-gap * 0.4, gap * 1.2, behind) * smoothstep(1.0, 0.7, past);
    float wake = (0.30 * body + skin * (0.15 + 1.5 * streaks)) * reach;
    float cooling = smoothstep(0.0, 0.30, past + 0.16 * (1.0 - streaks));
    vec3 glow = hotColor * sheet * (0.7 + 0.6 * slow) * 2.6 + mix(warmColor, coolColor, cooling) * wake * 1.6;
    float strength = dot(glow, vec3(0.34));
    light += glow;
    where += along * strength;
    weight += strength;
  }
  light *= size / wide * heat * 2.3;
  if (weight <= 0.0) return;
  outputColor = vec4(light, 1.0);
  outputDepth = where / weight / stretch;
}
