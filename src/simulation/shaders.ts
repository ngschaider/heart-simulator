// Placeholder shader source strings
// Slice 2 will add full-screen quad and test shaders.
// Slice 3 will add Aliev-Panfilov model shaders.

export const VERTEX_SHADER = `#version 300 es
in vec4 a_position;
void main() {
  gl_Position = a_position;
}
`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
out vec4 fragColor;
void main() {
  fragColor = vec4(0.0, 0.0, 0.0, 1.0);
}
`;
