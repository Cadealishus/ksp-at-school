// The side that met the air stays dark. How far that reaches around a part is from
// BurnMarks by CritZitGaming (MIT), CharShape.cs: full in front, a shoulder, then a faint
// haze that ends in the wake. More heat makes it darker, never wider.
in vec3 normal;
in vec2 grainAt;
out vec4 outputColor;
uniform vec3 burnt;                // where the heat came from
uniform float dose;
const float FULL = 0.454, SHOULDER = 0.122, WAKE = -0.643; // the cosines of 63, 83 and 130 degrees
void main() {
  float facing = dot(normalize(normal), burnt), haze = dose * 0.1;
  float much = facing > SHOULDER ? mix(haze, dose, smoothstep(SHOULDER, FULL, facing)) : haze * smoothstep(WAKE, SHOULDER, facing);
  much = min(0.94, much * (0.55 + 0.9 * textureLod(noiseMap, grainAt, 0.0).g));
  outputColor = vec4(mix(vec3(1.0), vec3(0.24, 0.175, 0.145), much), 1.0);
}
