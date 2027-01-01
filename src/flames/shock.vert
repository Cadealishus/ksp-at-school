// Firefly's BowshockPass. One instance is one triangle: the triangle itself, moved ahead
// of the ship, and a strip that runs from one of its corners outwards and back.
in vec3 pos0, normal0, pos1, normal1, pos2, normal2;
in vec2 uv0, uv1, uv2;
uniform vec3 shockwave;
uniform vec4 drift;
out vec4 tint;

float noise(vec2 uv, int channel) { return textureLod(noiseMap, uv, 0.0)[channel]; }

void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  tint = vec4(0.0);
  const vec3 ENVELOPE = vec3(1.05, 1.07, 1.05);
  mat3 turn = mat3(place);
  vec3 p[3] = vec3[3](pos0, pos1, pos2), nn[3] = vec3[3](normal0, normal1, normal2);
  vec2 uv[3] = vec2[3](uv0, uv1, uv2);
  float speed = min(strength / 4000.0, 0.57), scaled = mix(0.0, speed + 0.55, saturate((speed - 0.32) * 2.0));
  vec3 ahead = wind * 0.4 * speed;
  int id = gl_VertexID;
  if (id < 4) { // the bowl, and one corner again to end its strip
    id = min(id, 2);
    if (dot(normalize(turn * normal0), wind) <= 0.2 || !reached((place * vec4(pos0 * ENVELOPE, 1.0)).xyz)) return;
    vec3 normal = normalize(turn * nn[id]);
    float rim = fresnel(normal, normalize(eye - (place * vec4(p[id], 1.0)).xyz), 2.0);
    tint = vec4(shockwave * dot(normal, wind) + rim * 0.6, 0.85 * rim * scaled * (1.0 - rim));
    gl_Position = view * vec4((place * vec4(p[id] * ENVELOPE, 1.0)).xyz + ahead, 1.0);
    return;
  }
  id = max(id - 5, 0); // the strip, with its first point doubled
  vec3 normal, world, toEye;
  float rim;
  int i = 0;
  for (; i < 2; ++i) {
    normal = normalize(turn * nn[i]);
    float facing = dot(normal, wind);
    if (facing <= 0.0 || facing >= 0.4) continue;
    world = (place * vec4(p[i] * ENVELOPE, 1.0)).xyz;
    toEye = normalize(eye - (place * vec4(p[i], 1.0)).xyz);
    float f = fresnel(normal, toEye, 1.0);
    rim = f * fresnel(-normal, toEye, 1.0) - (fresnel(normal, toEye, 3.0) - 0.3) - (0.2 - f);
    if (rim * rim > 0.2 && reached(world)) break;
  }
  if (i == 2) return;
  int j = i + 1, k = (i + 2) % 3;
  vec3 normalTo = normalize(turn * nn[j]);

  vec3 worldTo = (place * vec4(p[j] * ENVELOPE, 1.0)).xyz, worldOther = (place * vec4(p[k] * ENVELOPE, 1.0)).xyz;
  float edgeMul = clamp((distance(world, worldTo) + distance(world, worldOther)) * 0.5 / 0.1, 0.1, 1.0);
  bool right = (id & 1) == 1;
  int row = id >> 1;
  vec2 seed = p[right ? j : i].xy * ENVELOPE.xy + uv[right ? j : i] + drift.xy;
  float base = min(strength, 2300.0) * 0.0005, n = noise(seed, 1) * base * noise(seed, 2) * 10.0;
  float outwards = (base + n * 0.3) * scaled * 1.5, backwards = (3.0 + n) * scaled * 0.9;
  vec3 sideways = -normalize(cross(wind, normal) + 1e-6) * 0.2 * (row == 0 ? 1.0 : 2.0);
  vec3 to = (right ? worldTo + sideways : world - sideways) + ahead * 1.1;
  to += (right ? normalTo : normal) * outwards * (row == 0 ? 0.0 : row == 1 ? 0.54 : 1.0) - wind * backwards * (row == 0 ? 0.0 : row == 1 ? 0.45 : 1.0);
  tint = vec4(shockwave, 0.01 * scaled * saturate(rim * rim * rim) * edgeMul * (row == 0 ? 1.0 : row == 1 ? 0.6 : 0.0));
  gl_Position = view * vec4(to, 1.0);
}
