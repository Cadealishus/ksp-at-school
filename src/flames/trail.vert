// Firefly's MainPass. One instance is one triangle of the ship. Its first corner at the rim,
// where the wind just passes, sends two strips backwards: the trail itself, and a longer one
// that wraps around it. Only the first: Firefly's shader has room for 12 points per triangle.
in vec3 pos0, normal0, pos1, normal1, pos2, normal2;
in vec2 uv0, uv1, uv2;
uniform vec3 primary, secondary, tertiary, streak, layer, layerStreak;
uniform vec2 streaks;              // probability, threshold
uniform vec4 drift, drift2;        // how far the noise has moved
uniform mat3 unplace;
uniform float wrapFresnel;
out vec4 tint;
out vec3 spot;                     // in the mesh, for the angle around the ship
out vec2 trailPos;
flat out int wrapped;

float noise(vec2 uv, int channel) { return textureLod(noiseMap, uv, 0.0)[channel]; }

void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  tint = vec4(0.0); spot = vec3(0.0); trailPos = vec2(0.0);
  int id = gl_VertexID;
  bool wrap = id > 6;
  wrapped = wrap ? 1 : 0;
  id = wrap ? max(id - 8, 0) : min(id, 5); // 6 and 7 only join the two strips
  if (wrap && fxState < 0.6) return;

  const vec3 ENVELOPE = vec3(1.05, 1.07, 1.05);
  mat3 turn = mat3(place);
  vec3 p[3] = vec3[3](pos0, pos1, pos2), nn[3] = vec3[3](normal0, normal1, normal2);
  vec2 uv[3] = vec2[3](uv0, uv1, uv2);
  vec3 normal, worldA;
  int i = 0;
  for (; i < 3; ++i) {
    normal = normalize(turn * nn[i]);
    if (dot(normal, wind) >= 0.1) continue;
    worldA = (place * vec4(p[i] * ENVELOPE, 1.0)).xyz;
    if (reached(worldA)) break;
  }
  if (i == 3) return;
  int j = (i + 1) % 3, k = (i + 2) % 3;
  vec3 posA = p[i], a = posA * ENVELOPE;
  vec2 uvA = uv[i];

  // The strip goes from this corner to the one of the other two that is more at the rim.
  vec3 b = p[j] * ENVELOPE, c = p[k] * ENVELOPE, worldB = (place * vec4(b, 1.0)).xyz, worldC = (place * vec4(c, 1.0)).xyz;
  vec3 normalJ = normalize(turn * nn[j]), normalK = normalize(turn * nn[k]);
  float edge = (distance(worldA, worldB) + distance(worldA, worldC)) * 0.5;
  bool litB = reached(worldB), litC = reached(worldC);
  vec2 seedJ = b.xy + uv[j], seedI = a.xy + uvA;
  if ((litC && !litB) || dot(normalK, wind) < dot(normalJ, wind)) { worldB = worldC; normalJ = normalK; seedJ = c.xy + uv[k]; }

  float speed = strength / 4000.0 - 0.08 * fxState, L = lengthScale;
  float base = strength * 0.0013, most = 5.2 * 6.0 * L;
  vec2 n = vec2(noise(seedI + drift.xy, 1), noise(seedJ + drift.xy, 1));
  vec2 reach = (base + n * n * base * 5.0) * L, half_ = reach * 0.2;
  float fast = saturate((speed - 0.2) * 4.0);
  float halfOut = 0.23 + mix(0.1 * fxState, 0.0, fast);
  float edgeMul = clamp(edge / 0.05, 0.1, 40.0), sideMul = 1.0 - saturate(edge - 0.1);

  vec3 sideways = cross(wind, normal);
  float flat_ = length(sideways);
  sideways = flat_ > 1e-4 ? sideways / flat_ : vec3(0.0);
  vec3 wide = sideways * 0.6 * sideMul, halfWide = wide * 1.4 * clamp(speed, 0.2, 1.0), endWide = wide * 2.5 * clamp(speed, 0.2, 1.0);
  wide *= 0.3;

  float luck = noise(seedI + drift.zw, 0), luck1 = noise(a.xy + drift2.xy, 1);
  float out_ = 0.8 * pow(L, mix(5.0, 1.0, saturate(L))) + mix(2.0 * L * fxState, 0.0, fast);

  vec3 first = mix(primary, secondary, luck * 0.3), second = mix(first, secondary, 0.5), last = mix(secondary, tertiary, clamp(speed, 0.0, 1.7));
  float alpha = saturate(speed / 0.025) * (0.004 + luck * 0.004);
  float t = saturate(speed / 0.25 - 1.0), colored = saturate(t + fxState);
  first = mix(vec3(1.0), first, colored); second = mix(vec3(1.0), second, colored); last = mix(vec3(1.0), last, colored);
  alpha *= saturate(t + 0.5);

  vec3 toEye = normalize(eye - (place * vec4(posA, 1.0)).xyz);
  alpha *= saturate(fresnel(normal, toEye, 2.0) + 0.5 + luck * 0.3) * edgeMul;

  bool streaky = luck1 > 0.73 - streaks.x && speed > 0.5 + streaks.y;
  if (streaky) { first = second = last = streak; reach *= 2.0; alpha *= 2.0; }

  vec3 shift = vec3(0.0);
  if (!wrap) {
    // A strip that would run straight into another part of the ship isn't drawn.
    vec3 start = worldA - wide, middle_ = worldA - halfWide - wind * half_.x + normal * out_ * speed * halfOut;
    if (!reached(mix(start, middle_, mix(0.5, 0.1, saturate(speed - 0.5))))) return;
  } else {
    speed = clamp(speed, 0.0, 1.0);
    half_ = clamp(half_, 0.0, most * 0.2);
    reach = clamp(reach * 3.4 * clamp(speed, 0.0, 0.6) * fxState, 0.0, most * 1.6);
    out_ = -2.325 * saturate(L * L * L);
    halfOut = 0.05;
    float rim = fresnel(normal, toEye, 1.0);
    alpha *= 0.5 * (rim + (1.0 - rim) * wrapFresnel) * min(speed, 0.7) * fxState;
    first = primary;
    second = streaky ? layerStreak : layer;
    last = streaky ? layerStreak : mix(layer, secondary, 0.5);
    shift = -wind * 0.05 * L;
  }

  int row = id >> 1;
  bool right = (id & 1) == 1;
  vec3 from = right ? worldB : worldA, away = right ? normalJ : normal;
  float back = row == 0 ? 0.0 : row == 1 ? (right ? half_.y : half_.x) : (right ? reach.y : reach.x);
  float spread = row == 0 ? 0.0 : out_ * speed * (row == 1 ? halfOut : 1.0);
  vec3 width = row == 0 ? wide : row == 1 ? halfWide : endWide;
  vec3 world = from + (right ? width : -width) + shift - wind * back + away * spread;

  tint = vec4(row == 0 ? first : row == 1 ? second : last, row == 2 ? 0.0 : alpha);
  trailPos = vec2(right ? 1.0 : 0.0, float(row) * 0.5);
  spot = unplace * (world - place[3].xyz);
  gl_Position = view * vec4(world, 1.0);
}
