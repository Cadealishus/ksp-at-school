// Deep space for the main menu: dark, with thin blue clouds of gas and soft stars.
// BAKE fills a cube with the gas once. After that each frame only looks it up.
in vec2 ndc;
out vec4 outputColor;
uniform mat3 face;
uniform vec3 band;   // the gas is thickest along the circle around this
uniform vec3 rayX, rayY, rayZ;
uniform samplerCube gas;
uniform float pixelAngle;

#ifdef BAKE
float fbm(vec3 p, int octaves) {
  float sum = 0.0, weight = 0.5, total = 0.0;
  for (int i = 0; i < octaves; ++i) { sum += weight * noise(p); total += weight; weight *= 0.56; p = p.yzx * 2.07 + 13.1; }
  return sum / total;
}
void main() {
  vec3 n = normalize(face * vec3(ndc, 1.0));
  vec3 warp = vec3(fbm(n * 2.2 + 3.0, 5), fbm(n * 2.2 + 17.0, 5), fbm(n * 2.2 + 31.0, 5)) - 0.5;
  vec3 q = n + warp * 0.9;
  float where = smoothstep(0.56, 0.80, fbm(n * 1.5 + 5.0, 3) + 0.22 * fbm(q * 3.0, 4) - 0.10 + 0.20 * exp(-pow(dot(n + warp * 0.5, band) / 0.20, 2.0)));
  float wisp = pow(1.0 - abs(2.0 * fbm(q * 3.4 + 9.0, 7) - 1.0), 6.0), veil = pow(fbm(q * 2.1 + 23.0, 6), 2.5);
  float warm = smoothstep(0.50, 0.75, fbm(n * 1.9 + 41.0, 4)) * fbm(q * 4.0 + 2.0, 6);
  vec3 c = vec3(0.0014, 0.0010, 0.0019);
  c += where * (wisp * vec3(0.0025, 0.026, 0.056) + veil * vec3(0.001, 0.003, 0.011));
  c += (1.0 - where) * warm * vec3(0.009, 0.0025, 0.004) + veil * vec3(0.0007, 0.0008, 0.0026);
  outputColor = vec4(sqrt(c), 1.0);
}
#else
vec3 hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
vec3 stars(vec3 n, float cells, float chance, float small, float big) {
  vec3 p = n * cells, cell = floor(p), r = hash3(cell + cells);
  if (r.x > chance) return vec3(0.0);
  vec3 s = hash3(cell * 1.7 + 11.0), middle = cell + 0.25 + 0.5 * s;
  float away = length(p - middle) / cells, size = max(mix(small, big, pow(s.x, 8.0)), pixelAngle * 0.75);
  float bright = mix(0.05, 1.0, pow(r.y, 5.0));
  vec3 tint = mix(vec3(1.0, 0.72, 0.55), vec3(0.62, 0.74, 1.0), r.z);
  return mix(vec3(1.0), tint, 0.55) * bright * smoothstep(size * 1.25, size * 0.35, away);
}
void main() {
  vec3 n = normalize(rayX * ndc.x + rayY * ndc.y + rayZ);
  vec3 c = texture(gas, n).rgb; c *= c;
  c += 0.35 * stars(n, 60.0, 0.10, 0.0009, 0.0030) + 0.30 * stars(n.zxy, 110.0, 0.09, 0.0007, 0.0016) + 0.16 * stars(n.yzx, 190.0, 0.07, 0.0006, 0.0010);
  // A few bright ones with a glow.
  vec3 p = n * 9.0, cell = floor(p), r = hash3(cell + 5.0);
  if (r.x < 0.045) { float away = length(p - cell - 0.3 - 0.4 * hash3(cell + 77.0)) / 9.0; c += mix(vec3(0.35, 0.45, 1.0), vec3(1.0, 0.45, 0.35), step(0.6, r.y)) * (exp(-away * 420.0) * 1.1 + exp(-away * 90.0) * 0.045); }
  outputColor = vec4(pow(c, vec3(1.0 / 2.2)) + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, 1.0);
}
#endif
