// The glow around bright fire. KIND 0 keeps what is brighter than the screen can show, 1
// makes it smaller and softer step by step, 2 puts the sizes back together.
in vec2 ndc;
out vec4 outputColor;
uniform sampler2D source;
uniform vec2 texel;
uniform float strength;
void main() {
  vec2 uv = ndc * 0.5 + 0.5;
  vec3 c = vec3(0.0);
  #if KIND == 2
  for (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) c += texture(source, uv + vec2(x, y) * texel).rgb * float((2 - abs(x)) * (2 - abs(y)));
  outputColor = vec4(c / 16.0 * strength, 1.0);
  #else
  for (int y = 0; y < 2; ++y) for (int x = 0; x < 2; ++x) {
    vec3 s = texture(source, uv + (vec2(x, y) - 0.5) * 2.0 * texel).rgb;
    #if KIND == 0
    float top = max(s.r, max(s.g, s.b));
    s *= max(min(top, 8.0) - 0.9, 0.0) / max(top, 1e-4);
    #endif
    c += s;
  }
  outputColor = vec4(c * 0.25, 1.0);
  #endif
}
