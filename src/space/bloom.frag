// Soft glow around everything bright. KIND 0 keeps the bright parts at a smaller size,
// 1 makes that smaller and softer again and again, 2 puts the sizes back together.
in vec2 ndc;
out vec4 outputColor;
uniform sampler2D source;
uniform vec2 texel;
uniform float strength;
void main() {
  vec2 uv = ndc * 0.5 + 0.5;
  #if KIND == 2
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) c += texture(source, uv + vec2(x, y) * texel).rgb * float((2 - abs(x)) * (2 - abs(y)));
  outputColor = vec4(c / 16.0 * strength, 1.0);
  #else
  vec3 c = vec3(0.0);
  for (int y = 0; y < 2; ++y) for (int x = 0; x < 2; ++x) {
    vec3 s = texture(source, uv + (vec2(x, y) - 0.5) * 2.0 * texel).rgb;
    #if KIND == 0
    s *= s;
    float top = max(s.r, max(s.g, s.b));
    s *= smoothstep(0.35, 1.0, top);
    #endif
    c += s;
  }
  outputColor = vec4(c * 0.25, 1.0);
  #endif
}
