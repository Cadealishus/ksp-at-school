#version 300 es
// Sparks, glowing chunks and smoke that the wind tears off the ship. Nothing is
// remembered between frames: where a piece is follows from its number and the time.
precision highp float;
uniform sampler2D hull;
uniform vec4 counts;                 // smoke, sparks, chunks, clusters
uniform float wide, tail, heat, time, scale;
uniform vec3 middle, wind, side, over, eye, right, up, back, hotColor, warmColor, coolColor;
uniform vec4 projection;             // depthA, depthB, zoomX, zoomY
out vec3 sprite;
out vec4 tint;

float random(float a, float b) {
  uvec2 q = uvec2(uint(a) + 17u, uint(b) + 91u) * uvec2(1597334673u, 3812015801u);
  return float(((q.x ^ q.y) * 1597334673u) >> 8) / 16777216.0;
}

void main() {
  float id = float(gl_InstanceID), n = id;
  int kind = 0;
  for (int i = 0; i < 3; ++i) if (kind == i && n >= counts[i]) { n -= counts[i]; kind++; }
  float luck = random(id, 7.0);
  float life = kind == 0 ? mix(1.3, 2.0, luck) : kind == 1 ? mix(0.10, 0.55, luck) : kind == 2 ? mix(0.25, 1.0, luck) : mix(0.4, 0.9, luck);
  float turn = time / life + random(id, 3.0), round_ = mod(floor(turn), 4096.0), age = fract(turn), seed = id + round_ * 211.0;

  // Starts somewhere on the ship, as the wind sees it.
  vec2 uv = vec2(0.5), found = vec2(0.0);
  for (int i = 0; i < 5; ++i) {
    uv = 0.5 + (vec2(random(seed, 11.0 + float(i)), random(seed, 31.0 + float(i))) - 0.5) * 0.56;
    found = textureLod(hull, uv, 0.0).rg;
    if (found.r > 0.5) break;
  }
  float alive = step(0.5, found.r) * step(random(id, 5.0), 0.15 + heat);
  vec2 from = (uv - 0.5) * 2.0 * wide, wild = vec2(random(seed, 51.0), random(seed, 52.0)) - 0.5;
  float speed = scale * (kind == 0 ? 1.15 * tail / scale : kind == 3 ? mix(15.0, 24.0, luck) : mix(28.0, 62.0, luck));
  float gone = speed * life * age * (0.35 + 0.65 * age);
  vec2 aside = normalize(from + wild * 0.3 * scale + 1e-4);
  vec3 p = vec3(from + aside * (0.35 * scale * sqrt(age) + gone * (kind == 0 ? 0.03 : 0.07)) + wild * gone * 0.10, found.g - gone + 0.2 * scale);
  vec3 world = middle + side * p.x + over * p.y + wind * p.z;

  // Faces the camera. Comets point where the ship flies, smoke just turns.
  vec3 look = normalize(world - eye), along = wind - look * dot(wind, look);
  float flat_ = length(along);
  along = flat_ > 0.05 ? along / flat_ : up;
  vec3 across = cross(along, look);
  vec2 size;
  if (kind == 0) {
    float a = (random(seed, 61.0) + 0.1 * age) * 6.2831853;
    vec3 x = right * cos(a) + up * sin(a), y = up * cos(a) - right * sin(a);
    along = x; across = y;
    size = vec2(scale * mix(0.7, 3.4, pow(age, 0.7)) * mix(0.8, 1.3, luck));
  } else {
    float big = mix(0.5, 1.0, random(seed, 62.0)) * (1.0 - 0.45 * age);
    size = scale * big * (kind == 1 ? vec2(1.15, 0.13) : kind == 2 ? vec2(1.35, 0.55) : vec2(2.3, 1.5)) * vec2(mix(0.45, 1.0, flat_), 1.0);
  }
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  // The head of a comet is on the right side of its picture.
  world += along * (corner.x - (kind == 0 ? 0.5 : 0.85)) * 2.0 * size.x + across * (corner.y - 0.5) * 2.0 * size.y;

  float fade = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.55, 1.0, age)), strong = smoothstep(0.05, 0.55, heat);
  sprite = vec3(corner, kind == 0 ? 2.0 : kind == 1 ? 3.0 : kind == 2 ? 0.0 : 1.0);
  if (kind == 0) {
    float hot = exp(-age * 7.0);
    tint = vec4(mix(vec3(0.42, 0.38, 0.36), coolColor * 0.9 + warmColor * 0.5, hot) * 0.30, 0.24) * fade * strong;
  } else tint = vec4(mix(hotColor, warmColor, smoothstep(0.0, 0.5, age)) * (kind == 1 ? 2.6 : kind == 2 ? 1.5 : 1.1) * fade * strong, 0.0);

  vec3 d = world - eye;
  float away = -dot(d, back);
  gl_Position = vec4(dot(d, right) / projection.z, dot(d, up) / projection.w, projection.x * -away + projection.y, away);
  if (alive < 0.5 || tint.r + tint.g + tint.b < 1e-4) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
