// Puts the clouds into the game's picture, behind anything that is closer.
in vec2 ndc;
out vec4 outputColor;
uniform sampler2D colorTexture, depthTexture;
uniform vec4 projection;               // how this camera turns distance into depth
uniform vec3 rayX, rayY, rayZ;
uniform float exposure, unit, lift; // unit: metres per unit of this camera, lift: how far to pull clouds forward
void main() {
  vec2 uv = ndc * 0.5 + 0.5;
  vec4 c = texture(colorTexture, uv);
  if (c.a < 0.002) discard;
  vec3 color = 1.0 - exp(-c.rgb / c.a * exposure);
  outputColor = vec4(pow(color, vec3(1.0 / 2.2)), 1.0) * c.a;
  float along = texture(depthTexture, uv).r;
  along = max(along * (1.0 - lift), 1.0) / length(vec3(ndc.x * projection.z, ndc.y * projection.w, 1.0)) / unit;
  float z = (projection.x * -along + projection.y) / along; // clip z / clip w
  gl_FragDepth = clamp(z * 0.5 + 0.5, 0.0, 0.99999);
}
