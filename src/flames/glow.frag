// Adds the flames to the game's picture.
in vec2 ndc;
out vec4 outputColor;
uniform sampler2D colorTexture, depthTexture;
uniform vec2 projection;
uniform float reach;
void main() {
  vec2 uv = ndc * 0.5 + 0.5, texel = 1.0 / vec2(textureSize(colorTexture, 0));
  vec3 c = texture(colorTexture, uv).rgb * 0.4;
  c += (texture(colorTexture, uv + texel * vec2(0.9, 0.4)).rgb + texture(colorTexture, uv + texel * vec2(-0.4, 0.9)).rgb + texture(colorTexture, uv - texel * vec2(0.9, 0.4)).rgb + texture(colorTexture, uv - texel * vec2(-0.4, 0.9)).rgb) * 0.15;
  if (max(c.r, max(c.g, c.b)) < 0.002) discard;
  vec3 shine = 1.0 - exp(-c);
  outputColor = vec4(shine, 0.92 * max(shine.r, max(shine.g, shine.b))); // covers a bit too, or it turns pink in front of clouds
  float along = max(texture(depthTexture, uv).r - reach, 0.3);
  gl_FragDepth = clamp((projection.x * -along + projection.y) / along * 0.5 + 0.5, 0.0, 0.99999);
}
