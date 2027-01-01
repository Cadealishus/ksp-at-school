in vec3 normal, world;
out vec4 outputColor;
uniform vec3 glowColor, hotColor;
uniform float glowMultiplier;
float shade(vec3 p) {
  if (max(abs(p.x), abs(p.y)) > 1.0) return 1.0;
  // 25 questions like Firefly, but the outer ones count for as much as they are really
  // covered. That hides the dots on sides that lie along the wind.
  vec2 size = vec2(textureSize(airstream, 0)), at = (p.xy * 0.5 + 0.5) * size - 0.5, rest = fract(at);
  ivec2 corner = ivec2(floor(at)) - 2, last = ivec2(size) - 1;
  float sum = 0.0;
  for (int y = 0; y < 6; ++y) for (int x = 0; x < 6; ++x) {
    float weight = (x == 0 ? 1.0 - rest.x : x == 5 ? rest.x : 1.0) * (y == 0 ? 1.0 - rest.y : y == 5 ? rest.y : 1.0);
    sum += weight * smoothstep(-0.012, 0.004, p.z + 0.006 - texelFetch(airstream, clamp(corner + ivec2(x, y), ivec2(0), last), 0).r);
  }
  return sum / 25.0;
}
void main() {
  float shadow = shade(inAirstream(world));
  if (shadow <= 0.0) discard;
  float speed = saturate(strength / 4000.0), white = saturate(speed / 0.42), faint = saturate(speed / 0.5) / 2.0;
  float facing = saturate(saturate(dot(normal, wind)) + 0.2);
  float alpha = saturate(shadow * white * glowMultiplier * facing * fxState);
  vec3 color = mix(glowColor, hotColor, speed);
  float ratio = speed / 0.25;
  if (ratio < 2.0) color = mix(vec3(1.0), color, saturate(ratio - 1.0) + fxState);
  outputColor = vec4(color * shadow * facing * 4.0 * faint * alpha, alpha);
}
