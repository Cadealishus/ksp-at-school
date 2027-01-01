in vec3 pos0, normal0;
out vec3 normal;
out vec2 grainAt;
void main() {
  normal = mat3(place) * normal0;
  grainAt = pos0.xy * 0.31 + pos0.zz * vec2(0.17, 0.29);
  gl_Position = view * (place * vec4(pos0, 1.0));
}
