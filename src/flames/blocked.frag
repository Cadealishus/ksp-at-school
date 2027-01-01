// For every spot of the airstream picture: what is the nearest thing in the way, and
// the third nearest within two pixels? The second one answers Firefly's 25 questions at once.
in vec2 ndc;
out vec4 outputColor;
uniform sampler2D source;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(source, 0) - 1;
  vec3 top = vec3(-10.0);
  for (int y = -2; y <= 2; ++y) for (int x = -2; x <= 2; ++x) {
    float v = texelFetch(source, clamp(at + ivec2(x, y), ivec2(0), last), 0).r;
    if (v > top.x) top = vec3(v, top.xy); else if (v > top.y) top = vec3(top.x, v, top.y); else if (v > top.z) top.z = v;
  }
  outputColor = vec4(texelFetch(source, at, 0).r, top.z, 0.0, 1.0);
}
