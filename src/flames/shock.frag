in vec4 tint;
out vec4 outputColor;
void main() { outputColor = vec4(tint.rgb * max(tint.a, 0.0), 0.0); }
