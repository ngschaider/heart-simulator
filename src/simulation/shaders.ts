// Shader source strings for the simulation pipeline.
// Slice 2: Full-screen quad vertex shader + animated test fragment shader.
// Slice 3 will add Aliev-Panfilov model shaders.

/**
 * Full-screen quad vertex shader.
 * Passes through positions for a screen-covering triangle strip.
 */
export const VERTEX_SHADER = `#version 300 es
precision highp float;

in vec4 a_position;

void main() {
  gl_Position = a_position;
}
`;

/**
 * Slice 2 test fragment shader — animated circular wave pattern.
 * Verifies that: ping-pong works, textures can be read/written,
 * uniforms update each frame, and the loop runs without corruption.
 *
 * u_time: elapsed seconds since engine start
 * u_resolution: viewport size in pixels
 * u_texture: previous frame state (for ping-pong feedback test)
 * u_state: which ping-pong texture to read (0 or 1)
 */
export const FRAGMENT_SHADER_TEST = `#version 300 es
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform sampler2D u_texture;
uniform float u_state;

out vec4 fragColor;

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;

  // Animated concentric circles from center
  vec2 center = vec2(0.5, 0.5);
  float dist = distance(uv, center);
  float wave = sin(dist * 30.0 - u_time * 4.0) * 0.5 + 0.5;

  // Color based on wave + time
  vec3 col = vec3(
    wave * 0.8 + 0.2,
    wave * 0.3 + 0.1,
    0.2 + 0.3 * sin(u_time * 0.5)
  );

  // Subtle feedback from previous frame (proves ping-pong works)
  vec4 prev = texture(u_texture, uv);
  col = mix(col, prev.rgb, 0.05);

  fragColor = vec4(col, 1.0);
}
`;

/**
 * Simple copy fragment shader for ping-pong blit pass.
 */
export const FRAGMENT_SHADER_COPY = `#version 300 es
precision highp float;

uniform sampler2D u_texture;

out vec4 fragColor;

void main() {
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(u_texture, 0));
  fragColor = texture(u_texture, uv);
}
`;
