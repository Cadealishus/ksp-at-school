#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
precision highp samplerCube;

#define saturate(x) clamp(x, 0.0, 1.0)
const float PI = 3.14159265359;
const float RECIPROCAL_PI4 = 0.07957747154;

float remap(float x, float a, float b, float c, float d) { return c + (x - a) / (b - a) * (d - c); }
float remapClamped(float x, float a, float b) { return saturate((x - a) / (b - a)); }
vec4 remapClamped(vec4 x, vec4 a, vec4 b) { return saturate((x - a) / (b - a)); }
