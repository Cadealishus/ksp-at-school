// Fills the noise textures once, on the graphics card. KIND picks which one.
in vec2 ndc;
uniform float layer;       // depth of this slice of a 3D texture, 0 to 1
uniform mat3 face;         // the cube face for the planet map
layout(location = 0) out vec4 outputColor;

// Shape, detail, weather and turbulence are the generators of three-clouds.
float worleyFbm(vec3 point, float cells) {
  vec4 n = vec4(
    1.0 - getWorleyNoise(point, cells), 1.0 - getWorleyNoise(point, cells * 2.0),
    1.0 - getWorleyNoise(point, cells * 4.0), 1.0 - getWorleyNoise(point, cells * 8.0));
  return dot(vec3(dot(n.xyz, vec3(0.625, 0.25, 0.125)), dot(n.yzw, vec3(0.625, 0.25, 0.125)), dot(n.zw, vec2(0.75, 0.25))), vec3(0.625, 0.25, 0.125));
}

vec4 bakeShape(vec3 point) {
  float perlin = saturate(getPerlinNoise(point, 8.0, 3));
  vec3 n = vec3(1.0 - getWorleyNoise(point, 8.0), 1.0 - getWorleyNoise(point, 32.0), 1.0 - getWorleyNoise(point, 56.0));
  float perlinWorley = remap(perlin, 0.0, 1.0, dot(n, vec3(0.625, 0.25, 0.125)), 1.0);
  return vec4(remap(perlinWorley, worleyFbm(point, 8.0) - 1.0, 1.0, 0.0, 1.0));
}

float weatherFbm(vec3 point, float frequency) {
  float sum = 0.0, amplitude = 0.4;
  for (int i = 0; i < 4; ++i) { sum += amplitude * (1.0 - getWorleyNoise(point, frequency)); frequency *= 2.0; amplitude *= 0.95; }
  return sum;
}

// In three-clouds this is a flat texture. Here it is a volume that the planet's
// surface cuts through, so there are no seams anywhere on the globe.
vec4 bakeWeather(vec3 point) {
  float mid = smoothstep(1.0, 1.4, weatherFbm(point + 0.5, 4.0));
  float low = saturate(smoothstep(0.8, 1.4, weatherFbm(point, 8.0)) - mid);
  float high = smoothstep(-0.5, 0.5, getPerlinNoise(point, vec3(3.0, 9.0, 3.0), 5));
  return vec4(low, mid, high, 1.0);
}

vec3 perlin3d(vec3 p) {
  return vec3(getPerlinNoise(p, 12.0, 3), getPerlinNoise(p.yzx + vec3(-19.1, 33.4, 47.2), 12.0, 3), getPerlinNoise(p.zxy + vec3(74.2, -124.5, 99.4), 12.0, 3));
}
vec4 bakeTurbulence(vec3 p) {
  vec2 d = vec2(0.1, 0.0);
  vec3 x0 = perlin3d(p - d.xyy), x1 = perlin3d(p + d.xyy), y0 = perlin3d(p - d.yxy), y1 = perlin3d(p + d.yxy), z0 = perlin3d(p - d.yyx), z1 = perlin3d(p + d.yyx);
  vec3 curl = vec3(y1.z - y0.z - z1.y + z0.y, z1.x - z0.x - x1.z + x0.z, x1.y - x0.y - y1.x + y0.x);
  return vec4(0.5 * normalize(curl) + 0.5, 1.0);
}

// How cloudy each region of the planet is: storms, fronts, wet and dry belts.
// This one is not from three-clouds.
float valueFbm(vec3 p, int octaves) {
  float sum = 0.0, weight = 0.5, total = 0.0;
  for (int i = 0; i < octaves; ++i) { sum += weight * noise(p); total += weight; weight *= 0.55; p = p.yzx * 2.03 + 17.7; }
  return sum / total;
}
vec3 swirl(vec3 n, vec3 centre, float size, float turns, inout float eye) {
  centre = normalize(centre);
  float d = distance(n, centre) / size, a = turns * exp(-d * d * 1.5), s = sin(a), c = cos(a);
  float ring = exp(-d * d * 1.2) * smoothstep(0.03, 0.12, d);
  eye = max(eye, ring);
  return n * c + cross(centre, n) * s + centre * dot(centre, n) * (1.0 - c);
}
vec4 bakePlanet(vec3 n) {
  float storm = 0.0, unused = 0.0;
  vec3 q = swirl(n, vec3(0.62, 0.42, 0.66), 0.20, 7.0, storm);
  q = swirl(q, vec3(-0.75, -0.38, 0.52), 0.24, -6.5, storm);
  q = swirl(q, vec3(-0.15, 0.62, -0.75), 0.30, 5.0, storm);
  q = swirl(q, vec3(0.45, -0.66, -0.60), 0.34, -5.0, storm);
  q = swirl(q, vec3(0.90, -0.28, -0.35), 0.16, -6.0, storm);
  q = swirl(q, vec3(-0.92, 0.24, -0.30), 0.18, 6.0, storm);
  q = swirl(q, vec3(0.05, 0.93, 0.35), 0.40, 3.5, unused);
  q = swirl(q, vec3(0.10, -0.95, 0.30), 0.42, -3.5, unused);
  vec3 warp = vec3(valueFbm(q * 3.1 + 4.0, 4), valueFbm(q * 3.1 + 21.0, 4), valueFbm(q * 3.1 + 43.0, 4)) - 0.5;
  vec3 w = q + warp * 0.55;
  float broad = valueFbm(w * vec3(3.2, 5.6, 3.2) + 8.0, 6);
  float fine = valueFbm(w * vec3(11.0, 17.0, 11.0) + 3.0, 5);
  float front = pow(1.0 - abs(2.0 * valueFbm(w * vec3(3.0, 5.0, 3.0) + 31.0, 5) - 1.0), 5.0);
  float lat = abs(n.y);
  float belt = 0.10 * exp(-pow(lat / 0.12, 2.0)) - 0.12 * exp(-pow((lat - 0.36) / 0.13, 2.0)) + 0.08 * exp(-pow((lat - 0.70) / 0.17, 2.0));
  float wet = broad + 0.35 * (fine - 0.5) + belt + 0.30 * storm;
  float low = smoothstep(0.40, 0.72, wet);
  float mid = saturate(smoothstep(0.52, 0.80, wet) + 0.7 * front * smoothstep(0.42, 0.62, wet));
  float high = smoothstep(0.45, 0.75, valueFbm(w * vec3(4.0, 8.0, 4.0) + 61.0, 5) + 0.25 * storm + 0.15 * front);
  return vec4(low, mid, high, storm);
}

void main() {
  vec2 uv = ndc * 0.5 + 0.5;
  #if KIND == 0
  outputColor = bakeShape(vec3(uv, layer));
  #elif KIND == 1
  outputColor = vec4(worleyFbm(vec3(uv, layer), 2.0));
  #elif KIND == 2
  outputColor = bakeWeather(vec3(uv, layer));
  #elif KIND == 3
  outputColor = bakeTurbulence(vec3(uv, 0.0));
  #else
  outputColor = bakePlanet(normalize(face * vec3(ndc, 1.0)));
  #endif
}
