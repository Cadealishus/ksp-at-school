precision highp sampler2DArray;
uniform sampler2DArray sprites;
in vec3 sprite;
in vec4 tint;
in vec3 extra;
out vec4 outputColor;
void main() {
  vec4 t = texture(sprites, sprite);
  float a = t.a * tint.a;
  // Smoke and sparks add their color to the picture, debris multiplies it.
  vec3 color = extra.r > 0.0 ? t.rgb * (extra.r > 1.0 ? extra : vec3(1.0)) + tint.rgb : t.rgb * tint.rgb;
  if (extra.r > 0.0 && extra.r < 1.0) color = min(color, 1.0); // a long trail of smoke shouldn't light up like fire
  outputColor = vec4(color * a, a);
}
