in vec4 tint;
in vec3 spot;
in vec2 trailPos;
flat in int wrapped;
out vec4 outputColor;
uniform vec4 scroll;               // trail, wrap
uniform vec2 opacity;
void main() {
  float wrap = float(wrapped), speed = strength / 4000.0 - 0.08 * fxState;
  vec2 around = inAirstream((place * vec4(normalize(spot), 1.0)).xyz).xy, to = 1.0 - trailPos;
  float near = to.y * to.y, fade = mix(near, 0.2, wrap);
  vec2 scale = mix(vec2(0.1, 2.0), vec2(mix(1.0, 0.2, near + 0.5), mix(1.0, 0.1, near + 0.5)), wrap);
  vec2 uv = scale * to + vec2(atan(around.y, around.x), 0.0) - (wrapped == 1 ? scroll.zw : scroll.xy);
  vec4 grain = textureLod(noiseMap, uv, 0.0);
  float noise = max(0.0, (wrapped == 1 ? grain.b : grain.a) * saturate(2.5 * speed) * fade);
  float a = wrapped == 1 ? saturate(tint.a - noise * tint.a * 7.0) * (1.0 - near) * opacity.y : saturate(tint.a + noise * 0.05) * (0.1 + (1.0 - fade) * 0.05);
  outputColor = vec4(tint.rgb * saturate(a * opacity.x), 0.0);
}
