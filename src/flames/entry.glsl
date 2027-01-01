#version 300 es
// Shared by the re-entry shaders. All of them are ported from Firefly by MirageDev
// (GPL-3.0, github.com/M1rageDev/Firefly), whose core follows Leah Lindner's
// "Atmospheric Entry". Changed here: browsers have no geometry shaders, so the strips
// are made with instances; everything is in world space; and the "is this spot hidden
// from the wind" question is answered by a map that is worked out beforehand.
precision highp float;
precision highp int;
#define saturate(x) clamp(x, 0.0, 1.0)
uniform sampler2D airstream;       // the ship from the front: r nearest, g third nearest of the 5x5 around a spot
uniform sampler2D noiseMap;
uniform mat4 place, view;          // mesh to world, world to screen
uniform vec3 middle, wind, side, over, eye; // wind is the way the ship flies
uniform float radius;              // half of what the airstream picture shows
uniform float strength;            // 0 to 2800, Firefly's _EntryStrength
uniform float fxState;             // 0 is the mach effect, 1 is re-entry
uniform float lengthScale;

vec3 inAirstream(vec3 world) { vec3 d = world - middle; return vec3(dot(d, side), dot(d, over), dot(d, wind)) / radius; }
// 1 when the wind reaches this spot: at most two of the 25 samples may be in the way.
bool reached(vec3 world) {
  vec3 p = inAirstream(world);
  if (max(abs(p.x), abs(p.y)) > 1.0) return true;
  return textureLod(airstream, p.xy * 0.5 + 0.5, 0.0).g <= p.z + 0.006;
}
float fresnel(vec3 normal, vec3 toEye, float power) { return pow(1.0 - saturate(dot(normal, toEye)), power); }
