// Firefly's GlowPass: the skin of the ship glows where the wind hits it.
in vec3 pos0, normal0;
out vec3 normal, world;
void main() {
  normal = normalize(mat3(place) * normal0);
  world = (place * vec4(pos0, 1.0)).xyz;
  gl_Position = view * (place * vec4(pos0 * vec3(1.05, 1.07, 1.05), 1.0));
}
