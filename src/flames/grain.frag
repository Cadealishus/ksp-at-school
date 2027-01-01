// Four kinds of noise, made to behave like the picture Firefly reads its noise from: two
// fine ones, a very soft one, and one that is drawn out into long streaks.
in vec2 ndc;
out vec4 outputColor;
float even(float x) { return 0.494 + x; }
void main() {
  vec2 uv = ndc * 0.5 + 0.5;
  outputColor = vec4(
    even(getPerlinNoise(vec3(uv, 0.37), vec3(11.0, 11.0, 1.0), 6) * 0.60),
    even(getPerlinNoise(vec3(uv, 0.71), vec3(9.0, 9.0, 1.0), 6) * 0.60),
    even(getPerlinNoise(vec3(uv, 0.13), vec3(4.0, 4.0, 1.0), 2) * 0.48),
    even(getPerlinNoise(vec3(uv, 0.59), vec3(22.0, 2.0, 1.0), 3) * 0.52));
}
