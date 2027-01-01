// Mixes this frame's grainy picture with the previous ones. Where the camera moved,
// it first works out where each cloud was on the screen before.
in vec2 ndc;
layout(location = 0) out vec4 outputColor;
layout(location = 1) out float outputDepth;
uniform sampler2D colorTexture, depthTexture, historyTexture;
uniform vec3 rayX, rayY, rayZ, moved;  // moved: this eye minus the previous eye
uniform vec3 oldX, oldY, oldZ;         // the previous camera: right and up scaled by its zoom
uniform vec2 jitter;
uniform float keep;                    // how much of the old picture stays

vec4 history(vec2 uv) { return texture(historyTexture, uv); }

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(colorTexture, 0) - 1;
  vec4 now = texelFetch(colorTexture, at, 0), low = now, high = now, sum = now, squares = now * now;
  float depth = texelFetch(depthTexture, at, 0).r;
  for (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) {
    if (x == 0 && y == 0) continue;
    ivec2 q = clamp(at + ivec2(x, y), ivec2(0), last);
    vec4 c = texelFetch(colorTexture, q, 0);
    sum += c; squares += c * c;
    depth = min(depth, texelFetch(depthTexture, q, 0).r);
  }
  vec3 ray = normalize(rayX * ndc.x + rayY * ndc.y + rayZ);
  vec3 seen = moved + ray * min(depth, 5e5);
  vec3 before = vec3(dot(seen, oldX), dot(seen, oldY), dot(seen, oldZ));
  vec2 uv = before.xy / before.z * 0.5 + 0.5;
  outputDepth = depth;
  outputColor = now;
  if (keep <= 0.0 || before.z <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return;
  vec4 mean = sum / 9.0, spread = sqrt(max(squares / 9.0 - mean * mean, 0.0)) * 1.6 + 1e-4;
  outputColor = mix(now, clamp(history(uv), mean - spread, mean + spread), keep);
}
