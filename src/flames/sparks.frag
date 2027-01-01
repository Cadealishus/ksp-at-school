#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray sprites;
in vec3 sprite;
in vec4 tint;
out vec4 outputColor;
void main() {
  vec4 t = texture(sprites, sprite);
  vec3 light = 1.0 - exp(-tint.rgb * t.rgb * t.a);
  outputColor = vec4(light, max(t.a * tint.a, 0.6 * max(light.r, max(light.g, light.b)) * step(tint.a, 0.0)));
}
