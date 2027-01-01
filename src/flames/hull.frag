#version 300 es
precision highp float;
in float along;
out vec4 result;
void main() { result = vec4(1.0, along, 0.0, 1.0); }
