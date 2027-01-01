// Firefly's four particle systems, with the numbers from its prefabs: comets, glowing
// debris, big clusters and the smoke trail. Nothing is remembered between frames: where
// a piece is follows from its number and the time.
uniform vec4 counts;               // sparks, debris, clusters, smoke
uniform vec3 boxX, boxY, boxZ;     // half of the box around the ship
uniform vec3 right, up, back;
uniform float time, rate, zoomY;
out vec3 sprite;
out vec4 tint;
out vec3 extra;

float random(float a, float b) {
  uvec2 q = uvec2(uint(a) + 17u, uint(b) + 91u) * uvec2(1597334673u, 3812015801u);
  return float(((q.x ^ q.y) * 1597334673u) >> 8) / 16777216.0;
}
float ramp(float x, vec4 at, vec4 v) { return x < at.y ? mix(v.x, v.y, saturate((x - at.x) / (at.y - at.x))) : x < at.z ? mix(v.y, v.z, (x - at.y) / (at.z - at.y)) : mix(v.z, v.w, saturate((x - at.z) / (at.w - at.z))); }
// White, then violet, orange, and in the end gray.
vec3 burnt(float x, vec3 at, vec3 end) {
  const vec3 VIOLET = vec3(0.797, 0.546, 1.0), ORANGE = vec3(1.0, 0.279, 0.0), GRAY = vec3(0.575);
  return x < at.x ? mix(vec3(1.0), VIOLET, x / at.x) : x < at.y ? mix(VIOLET, ORANGE, (x - at.x) / (at.y - at.x)) : x < at.z ? mix(ORANGE, GRAY, (x - at.y) / (at.z - at.y)) : mix(GRAY, end, (x - at.z) / (1.0 - at.z));
}

void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  sprite = vec3(0.0); tint = vec4(0.0); extra = vec3(0.0);
  float id = float(gl_InstanceID), n = id;
  int kind = 0;
  for (int i = 0; i < 3; ++i) if (kind == i && n >= counts[i]) { n -= counts[i]; kind++; }
  float luck = random(id, 7.0);
  float life = kind == 0 ? mix(0.07, 0.7, luck) : kind == 1 ? mix(0.25, 1.23, luck) : kind == 2 ? mix(0.3, 1.0, luck) : mix(8.0, 10.0, luck);
  float turn = time / life + random(id, 3.0), age = fract(turn), seed = id + mod(floor(turn), 4096.0) * 2111.0;
  if (random(seed, 5.0) > rate * (kind == 2 ? 0.65 : 1.0)) return;

  float speed = kind == 3 ? 400.0 : mix(kind == 2 ? 15.0 : 30.0, kind == 2 ? 20.0 : 70.0, random(seed, 8.0));
  float offset = kind == 0 ? 0.5 * lengthScale : kind == 1 ? 1.24 * lengthScale : kind == 2 ? 1.62 * lengthScale : 2.0 * max(lengthScale * 0.5, 1.0);
  vec3 from = boxX * (random(seed, 11.0) * 2.0 - 1.0) + boxY * (random(seed, 12.0) * 2.0 - 1.0) + boxZ * (random(seed, 13.0) * 2.0 - 1.0);
  float gone = age * life;
  vec3 world = middle - wind * (offset + speed * gone) + from + normalize(from + 1e-4) * gone;

  vec3 look = normalize(world - eye), along = wind - look * dot(wind, look), across;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) - 0.5, size;
  float alpha, away = -dot(world - eye, back);
  if (kind == 3) {
    float a = mix(0.471, 4.712, random(seed, 61.0));
    along = right * cos(a) + up * sin(a); across = up * cos(a) - right * sin(a);
    size = vec2(mix(30.0, 60.0, random(seed, 62.0)) * (age < 0.635 ? mix(0.18, 0.635, age / 0.635) : mix(0.635, 1.0, (age - 0.635) / 0.365)));
    alpha = ramp(age, vec4(0.0, 0.2735, 0.847, 1.0), vec4(0.0, 0.69, 0.2745, 0.0)) * 0.18 * mix(reached(world) ? 0.0 : 1.0, 1.0, age);
    tint = vec4(burnt(age, vec3(0.082, 0.303, 0.768), vec3(1.0)), alpha);
    extra = vec3(0.047);
    sprite.z = 2.0;
  } else {
    float flat_ = length(along);
    along = flat_ > 0.02 ? along / flat_ : up;
    across = cross(along, look);
    float a = random(seed, 62.0), b = random(seed, 63.0);
    // A stretched particle looks shorter when it flies towards the camera.
    size = (kind == 0 ? vec2(mix(1.0, 1.2, a), mix(0.05, 0.1, b)) : kind == 1 ? vec2(mix(1.5, 1.9, a), mix(0.4, 0.8, b)) : vec2(mix(3.0, 4.0, a), mix(1.0, 2.0, b))) * vec2(max(flat_, 0.1), 1.0);
    size *= kind == 2 ? (age < 0.915 ? mix(1.0, 0.539, age / 0.915) : mix(0.539, 0.0, (age - 0.915) / 0.085)) : 1.0 - age;
    if (kind == 0) { alpha = ramp(age, vec4(0.0, 0.25, 0.576, 1.0), vec4(0.0, 0.784, 0.863, 0.0)); tint = vec4(vec3(1.0), alpha); extra = vec3(11.43, 9.57, 8.34); }
    else if (kind == 1) { alpha = age < 0.126 ? mix(0.655, 0.376, age / 0.126) : ramp(age, vec4(0.126, 0.732, 0.847, 1.0), vec4(0.376, 0.655, 0.655, 0.0)); tint = vec4(burnt(age, vec3(0.121, 0.303, 0.609), vec3(0.651)) + 1.13, alpha); }
    else { alpha = ramp(age, vec4(0.0, 0.212, 0.591, 1.0), vec4(0.0, 0.431, 0.416, 0.0)); tint = vec4(vec3(0.858), alpha); sprite.z = 1.0; }
  }
  size = min(size, vec2(away * zoomY)); // never more than half of the screen
  sprite.xy = corner + 0.5;
  gl_Position = view * vec4(world + along * corner.x * size.x + across * corner.y * size.y, 1.0);
}
