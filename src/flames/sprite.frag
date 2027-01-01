// Draws the pictures for the sparks: 0 a glowing chunk, 1 many of them, 2 smoke,
// 3 a spark. Comets fly to the right. A player's own Firefly pictures replace these.
in vec2 ndc;
out vec4 outputColor;
uniform float kind;

float comet(vec2 p, vec2 head, float size) {
  vec2 d = (p - head) / size;
  float behind = max(-d.x, 0.0), width = 0.10 + 0.34 * sqrt(behind);
  float veil = exp(-d.y * d.y / (width * width)) * exp(-behind * 1.9) * smoothstep(0.13, -0.05, d.x) * 0.55;
  return veil + exp(-dot(d, d) * 260.0) * 2.0 + exp(-dot(d, d) * 40.0) * 0.35;
}
float fbm(vec3 p) { float s = 0.0, w = 0.5; for (int i = 0; i < 6; ++i) { s += w * noise(p); w *= 0.55; p = p * 2.03 + 7.1; } return s / 1.08; }

void main() {
  vec2 uv = ndc * 0.5 + 0.5;
  float a = 0.0, white = 1.0;
  if (kind < 0.5) a = comet(uv, vec2(0.85, 0.5), 0.8);
  else if (kind < 1.5) {
    a = 0.30 * comet(uv, vec2(0.88, 0.5), 0.9);
    for (int i = 0; i < 22; ++i) {
      vec3 r = fract(sin(float(i + 1) * vec3(12.9898, 78.233, 37.719)) * 43758.5453);
      a += comet(uv, vec2(0.34 + 0.54 * r.x, 0.5 + (r.y - 0.5) * (1.0 - 0.55 * r.x) * 0.75), 0.07 + 0.20 * r.z * r.z) * (0.20 + 0.45 * r.z);
    }
  } else if (kind < 2.5) {
    vec2 p = ndc;
    float lumps = fbm(vec3(p * 2.6, 1.0) + fbm(vec3(p * 2.0, 5.0)) * 1.4);
    a = smoothstep(0.95, 0.30, length(p) + (lumps - 0.5) * 0.75) * smoothstep(0.18, 0.72, lumps + 0.12) * 0.75;
    white = 0.55 + 0.75 * fbm(vec3(p * 4.0, 9.0));
  } else {
    vec2 d = vec2(0.88 - uv.x, (uv.y - 0.5) * 2.0);
    float edge = 0.62 * pow(clamp(d.x * 1.6, 0.0, 1.0), 0.45);
    a = smoothstep(edge + 0.10, edge - 0.15, abs(d.y)) * smoothstep(0.0, 0.06, d.x + 0.02) * smoothstep(0.90, 0.10, d.x);
    a *= mix(1.0, smoothstep(0.15, 0.75, noise(vec3(d.y * 7.0, d.x * 1.5, 2.0)) + 0.1), smoothstep(0.1, 0.5, d.x));
  }
  if (kind < 1.5) a *= smoothstep(0.0, 0.45, uv.x); // tails fade out before the picture ends
  a *= smoothstep(1.0, 0.80, abs(ndc.y)) * smoothstep(1.0, 0.90, abs(ndc.x));
  outputColor = vec4(vec3(clamp(white, 0.0, 1.0)), clamp(a, 0.0, 1.0));
}
