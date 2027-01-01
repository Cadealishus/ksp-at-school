#version 300 es
// Draws a part of the ship again with the game's own mesh, seen from somewhere else.
in vec4 in_POSITION0;
uniform vec4 place[4];  // where the part is, as the game just had it
uniform mat4 view;
uniform vec4 measure;   // turns a position into a distance along the wind
out float along;
void main() {
  vec4 world = place[0] * in_POSITION0.x + place[1] * in_POSITION0.y + place[2] * in_POSITION0.z + place[3];
  along = dot(measure, vec4(world.xyz, 1.0));
  gl_Position = view * vec4(world.xyz, 1.0);
}
