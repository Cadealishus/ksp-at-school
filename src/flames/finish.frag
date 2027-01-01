// Puts the fire into the game's picture, with the soft glow around it.
in vec2 ndc;
out vec4 outputColor;
uniform sampler2D fire, glow;
uniform float bloom;
void main() {
  vec2 uv = ndc * 0.5 + 0.5;
  vec4 c = texture(fire, uv);
  c.rgb += texture(glow, uv).rgb * bloom;
  if (max(max(c.r, c.g), max(c.b, c.a)) < 0.001) discard;
  outputColor = vec4(c.rgb, saturate(c.a));
}
