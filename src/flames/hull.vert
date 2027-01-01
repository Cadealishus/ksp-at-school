// The ship again, from the front or from the camera.
in vec3 pos0;
out float along;
void main() {
  vec3 world = (place * vec4(pos0, 1.0)).xyz;
  along = inAirstream(world).z;
  gl_Position = view * vec4(world, 1.0);
}
