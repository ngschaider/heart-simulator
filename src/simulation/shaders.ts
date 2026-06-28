	// Shader source strings for the simulation pipeline.
	// Slice 2: Full-screen quad vertex shader + animated test fragment shader.
	// Slice 3: Aliev-Panfilov excitable media model on 3D voxel grid.

	import { ATLAS_SIZE, ATLAS_TILES, GRID_RESOLUTION } from '../constants/grid';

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
	 * Vertex shader for simulation/projection passes.
	 * Passes through position and emits texture coordinates.
	 */
	export const VERTEX_SHADER_WITH_TEXCOORD = `#version 300 es
	precision highp float;

	in vec4 a_position;
	out vec2 v_texcoord;

	void main() {
	  gl_Position = a_position;
	  // Map from [-1,1] to [0,1]
	  v_texcoord = a_position.xy * 0.5 + 0.5;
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

	// ═══════════════════════════════════════════════════════════════════
	// Slice 3: Aliev-Panfilov Excitable Media Model
	// ═══════════════════════════════════════════════════════════════════

	/**
	 * Aliev-Panfilov simulation fragment shader.
	 *
	 * Each voxel stores two state variables in a 3D floating-point texture:
	 *   R channel: excitation (u) — 0 = resting, 1 = fully depolarized
	 *   G channel: recovery (v) — slow variable for refractoriness
	 *
	 * The shader renders one z-slice at a time (gl_FragCoord.z is not available
	 * in standard fragment shaders), so we iterate over all z layers by
	 * rendering multiple passes or encode the 3D volume across a 2D texture atlas.
	 *
	 * The 3D voxel grid (256^3) is encoded as a 2D texture atlas:
	 *   16 tiles wide × 16 tiles tall = 256 z-layers, each 256×256 pixels
	 *   Total texture size: 4096 × 4096
	 *
	 * voxel(x, y, z) → texel(x + (z % 16)*256, y + floor(z/16)*256)
	 */

	/**
	 * Aliev-Panfilov simulation step shader.
	 *
	 * Uniforms:
	 *   u_state     — simulation state atlas (RGBA32F, ATLAS_SIZE × ATLAS_SIZE)
	 *   u_mask      — tissue mask (R8, same layout)
	 *   u_dt        — simulation time step
	 *   u_cv        — conduction velocity (controls diffusion rate)
	 *   u_rp        — refractory period (controls recovery rate)
	 *   u_time      — current time in seconds
	 *   u_hr        — heart rate in BPM (for SA node stimulation)
	 *   u_gridSize  — grid resolution (GRID_RESOLUTION)
	 */
	export const FRAGMENT_SHADER_ALIEV_PANFILOV = `#version 300 es
	precision highp float;

	uniform sampler2D u_state;
	uniform sampler2D u_mask;
	uniform float u_dt;
	uniform float u_cv;
	uniform float u_rp;
	uniform float u_time;
	uniform float u_hr;
	uniform float u_gridSize;

	in vec2 v_texcoord;
	out vec4 fragColor;

	// Atlas layout constants — derived from src/constants/grid.ts at build time
	const float TILES_X = ${ATLAS_TILES}.0;
	const float TILES_Y = ${ATLAS_TILES}.0;
	const float TEX_WIDTH = ${ATLAS_SIZE}.0;
	const float TEX_HEIGHT = ${ATLAS_SIZE}.0;

	// Convert 3D voxel coordinates to 2D texture coordinates
	vec2 voxelToUV(int x, int y, int z) {
	  float tileX = float(z % ${ATLAS_TILES});
	  float tileY = float(z / ${ATLAS_TILES});
	  float pixX = float(x) + tileX * u_gridSize + 0.5;
	  float pixY = float(y) + tileY * u_gridSize + 0.5;
	  return vec2(pixX / TEX_WIDTH, pixY / TEX_HEIGHT);
	}

	// Read a voxel's (u, v) state from the 3D texture atlas
	vec2 readVoxel(int x, int y, int z) {
	  // Clamp to grid boundaries
	  x = clamp(x, 0, int(u_gridSize) - 1);
	  y = clamp(y, 0, int(u_gridSize) - 1);
	  z = clamp(z, 0, int(u_gridSize) - 1);
	  vec2 uv = voxelToUV(x, y, z);
	  vec4 tex = texture(u_state, uv);
	  return tex.rg; // r = excitation (u), g = recovery (v)
	}

	void main() {
	  // Determine which voxel this fragment corresponds to
	  // We render the full atlas, so gl_FragCoord tells us the pixel
	  float gridSize = u_gridSize;

	  // Which tile are we in?
	  int tileX = int(gl_FragCoord.x - 0.5) / int(gridSize);
	  int tileY = int(gl_FragCoord.y - 0.5) / int(gridSize);
	  int z = tileX + tileY * ${ATLAS_TILES};

	  // Position within the tile
	  int x = int(gl_FragCoord.x - 0.5) - tileX * int(gridSize);
	  int y = int(gl_FragCoord.y - 0.5) - tileY * int(gridSize);

	  // Bounds check
	  if (z >= int(gridSize) || x >= int(gridSize) || y >= int(gridSize)) {
	    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
	    return;
	  }

	  // Mask check: voxels outside heart tissue revert to resting state
	  if (texture(u_mask, voxelToUV(x, y, z)).r < 0.5) {
	    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
	    return;
	  }

	  // Read current state
	  vec2 state = readVoxel(x, y, z);
	  float u = state.r;
	  float v = state.g;

	  // ── Diffusion term (6-neighbor Laplacian) ──
	  float diffusion = 0.0;
	  vec2 neighbor;

	  neighbor = readVoxel(x + 1, y, z); diffusion += neighbor.r - u;
	  neighbor = readVoxel(x - 1, y, z); diffusion += neighbor.r - u;
	  neighbor = readVoxel(x, y + 1, z); diffusion += neighbor.r - u;
	  neighbor = readVoxel(x, y - 1, z); diffusion += neighbor.r - u;
	  neighbor = readVoxel(x, y, z + 1); diffusion += neighbor.r - u;
	  neighbor = readVoxel(x, y, z - 1); diffusion += neighbor.r - u;

	  // Diffusion coefficient. Factor 4.0 calibrated so cv=700 gives a wave that
	  // crosses the 112-voxel active region in ~1 beat period. Clamped at 30.0 to
	  // keep FTCS Courant number D*dt <= 1/6 stable across the full cv slider range.
	  float D = clamp(u_cv * u_dt * 4.0, 0.0, 30.0);

	  // ── Aliev-Panfilov reaction terms ──
	  // Parameters (tuned for cardiac tissue)
	  float a = 0.1;    // threshold for excitation
	  float k = 8.0;    // recovery rate scaling
	  float eps0 = 0.01; // base time scale of recovery
	  float mu1 = 0.2;  // recovery kinetics
	  float mu2 = 0.3;  // recovery kinetics

	  // Time scale factor: refractory period controls recovery speed
	  // Normal RP ~ 250ms, we scale relative to that
	  float eps = eps0 + mu1 * v / (mu2 + u);
	  float rpScale = 250.0 / max(u_rp, 50.0); // normalize around 250ms

	  // Reaction: du/dt = -k*u*(u-a)*(u-1.0) - u*v + D*laplacian(u)
	  float reaction_u = -k * u * (u - a) * (u - 1.0) - u * v;

	  // Reaction: dv/dt = eps * (-v - k*u*(u - a - 1.0))
	  float reaction_v = eps * rpScale * (-v - k * u * (u - a - 1.0));

	  // ── Time integration (forward Euler) ──
	  float newU = u + u_dt * (D * diffusion + reaction_u);
	  float newV = v + u_dt * reaction_v;

	  // Clamp to valid range
	  newU = clamp(newU, 0.0, 1.0);
	  newV = clamp(newV, 0.0, 1.0);

	  // ── SA Node stimulation ──
	  // SA node at VH frac [0.223, 0.946, 0.366], superior right atrium near SVC junction.
	  // Position derived from fractions so it stays correct at any grid resolution.
	  float _pad = u_gridSize / 16.0;
	  float _act = u_gridSize - 2.0 * _pad;
	  int saX = int(round(_pad + 0.223 * _act));
	  int saY = int(round(_pad + 0.946 * _act));
	  int saZ = int(round(_pad + 0.366 * _act));
	  float saRadius = u_gridSize / ${GRID_RESOLUTION}.0 * 6.0; // 6 voxels at nominal resolution
	  float distToSA = distance(vec3(float(x), float(y), float(z)),
	                             vec3(float(saX), float(saY), float(saZ)));

	  if (distToSA < saRadius) {
	    // SA node fires periodically based on heart rate
	    float beatInterval = 60.0 / max(u_hr, 1.0); // seconds per beat
	    float phase = mod(u_time, beatInterval);

	    // Stimulation pulse: ~50ms duration at the start of each beat
	    if (phase < 0.05) {
	      newU = 1.0; // Force excitation
	    }
	  }

	  fragColor = vec4(newU, newV, 0.0, 1.0);
	}
	`;

	/**
	 * Slicing plane cross-section shader.
	 *
	 * For each pixel in the 128×128 output, builds a world-space position on the
	 * cutting plane using the tangent frame derived from the plane normal, converts
	 * that position to voxel coordinates, and samples the state atlas.
	 *
	 * Uniforms:
	 *   u_state      — simulation state atlas (RGBA32F, 2048×1024)
	 *   u_planePoint — plane origin in world space
	 *   u_planeNormal — plane normal in world space (need not be unit-length)
	 *   u_bboxMin    — heart mesh bounding-box minimum in world space
	 *   u_bboxRange  — heart mesh bounding-box extent (max − min)
	 *   u_padding    — voxel padding around the mesh boundary (8)
	 *   u_activeSize — voxel grid size inside padding (112 = 128 − 2×8)
	 *   u_gridSize   — full grid resolution (128)
	 *   u_halfSize   — half-width of the slice plane in world units (1.0)
	 */
	export const FRAGMENT_SHADER_SLICE = `#version 300 es
	precision highp float;

	uniform sampler2D u_state;
	uniform sampler2D u_label;
	uniform vec3 u_planePoint;
	uniform vec3 u_planeNormal;
	uniform vec3 u_bboxMin;
	uniform vec3 u_bboxRange;
	uniform float u_padding;
	uniform float u_activeSize;
	uniform float u_gridSize;
	uniform float u_halfSize;

	in vec2 v_texcoord;
	out vec4 fragColor;

	const float TEX_WIDTH = ${ATLAS_SIZE}.0;
	const float TEX_HEIGHT = ${ATLAS_SIZE}.0;

	const vec3 LV_TINT  = vec3(0.55, 0.02, 0.06);
	const vec3 RV_TINT  = vec3(0.50, 0.15, 0.05);
	const vec3 LA_TINT  = vec3(0.65, 0.12, 0.30);
	const vec3 RA_TINT  = vec3(0.70, 0.28, 0.20);
	const vec3 IVS_TINT = vec3(0.45, 0.38, 0.35);
	const vec3 CAVITY_COLOR = vec3(0.03, 0.01, 0.01);

	void buildTangents(vec3 n, out vec3 t1, out vec3 t2) {
	  vec3 ref = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
	  t1 = normalize(cross(ref, n));
	  t2 = cross(n, t1);
	}

	// Map integer voxel position to atlas UV (center of texel)
	vec2 voxelToUV(int ix, int iy, int iz) {
	  float tileX = mod(float(iz), ${ATLAS_TILES}.0);
	  float tileY = floor(float(iz) / ${ATLAS_TILES}.0);
	  float px = float(ix) + tileX * u_gridSize + 0.5;
	  float py = float(iy) + tileY * u_gridSize + 0.5;
	  return vec2(px / TEX_WIDTH, py / TEX_HEIGHT);
	}

	// Sample state at a clamped integer voxel position
	vec4 sampleStateAt(int ix, int iy, int iz) {
	  ix = clamp(ix, 0, int(u_gridSize) - 1);
	  iy = clamp(iy, 0, int(u_gridSize) - 1);
	  iz = clamp(iz, 0, int(u_gridSize) - 1);
	  return texture(u_state, voxelToUV(ix, iy, iz));
	}

	// Sample label at a clamped integer voxel position
	int sampleLabelAt(int ix, int iy, int iz) {
	  ix = clamp(ix, 0, int(u_gridSize) - 1);
	  iy = clamp(iy, 0, int(u_gridSize) - 1);
	  iz = clamp(iz, 0, int(u_gridSize) - 1);
	  return int(round(texture(u_label, voxelToUV(ix, iy, iz)).r * 255.0));
	}

	// Trilinear interpolation of simulation state across the 8 surrounding voxels
	vec4 sampleStateTrilinear(vec3 vf) {
	  int x0 = int(floor(vf.x)), y0 = int(floor(vf.y)), z0 = int(floor(vf.z));
	  float wx = vf.x - float(x0), wy = vf.y - float(y0), wz = vf.z - float(z0);
	  return mix(
	    mix(mix(sampleStateAt(x0,   y0,   z0), sampleStateAt(x0+1, y0,   z0), wx),
	        mix(sampleStateAt(x0,   y0+1, z0), sampleStateAt(x0+1, y0+1, z0), wx), wy),
	    mix(mix(sampleStateAt(x0,   y0,   z0+1), sampleStateAt(x0+1, y0,   z0+1), wx),
	        mix(sampleStateAt(x0,   y0+1, z0+1), sampleStateAt(x0+1, y0+1, z0+1), wx), wy),
	    wz
	  );
	}

	// Chamber tint for a wall label (odd, non-zero)
	vec3 tintOf(int label) {
	  if (label == 1) return LV_TINT;
	  if (label == 3) return RV_TINT;
	  if (label == 5) return LA_TINT;
	  if (label == 7) return RA_TINT;
	  return IVS_TINT;
	}

	void main() {
	  vec3 n = normalize(u_planeNormal);
	  vec3 t1, t2;
	  buildTangents(n, t1, t2);

	  vec3 worldPos = u_planePoint
	    + (v_texcoord.x - 0.5) * 2.0 * u_halfSize * t1
	    + (v_texcoord.y - 0.5) * 2.0 * u_halfSize * t2;

	  vec3 vf = u_padding + (worldPos - u_bboxMin) / max(u_bboxRange, vec3(0.001)) * u_activeSize;

	  if (any(lessThan(vf, vec3(0.5))) || any(greaterThanEqual(vf, vec3(u_gridSize - 0.5)))) {
	    fragColor = vec4(0.0, 0.0, 0.0, 0.0);
	    return;
	  }

	  // Sample the 8 surrounding voxel labels for trilinear soft blending
	  int x0 = int(floor(vf.x)), y0 = int(floor(vf.y)), z0 = int(floor(vf.z));
	  float wx = vf.x - float(x0), wy = vf.y - float(y0), wz = vf.z - float(z0);

	  int l000 = sampleLabelAt(x0,   y0,   z0);
	  int l100 = sampleLabelAt(x0+1, y0,   z0);
	  int l010 = sampleLabelAt(x0,   y0+1, z0);
	  int l110 = sampleLabelAt(x0+1, y0+1, z0);
	  int l001 = sampleLabelAt(x0,   y0,   z0+1);
	  int l101 = sampleLabelAt(x0+1, y0,   z0+1);
	  int l011 = sampleLabelAt(x0,   y0+1, z0+1);
	  int l111 = sampleLabelAt(x0+1, y0+1, z0+1);

	  // Trilinear corner weights
	  float w000 = (1.0-wx)*(1.0-wy)*(1.0-wz);
	  float w100 = wx*(1.0-wy)*(1.0-wz);
	  float w010 = (1.0-wx)*wy*(1.0-wz);
	  float w110 = wx*wy*(1.0-wz);
	  float w001 = (1.0-wx)*(1.0-wy)*wz;
	  float w101 = wx*(1.0-wy)*wz;
	  float w011 = (1.0-wx)*wy*wz;
	  float w111 = wx*wy*wz;

	  // Soft inside fraction — fades alpha at the outer heart boundary
	  float inside =
	    (l000 != 0 ? w000 : 0.0) + (l100 != 0 ? w100 : 0.0) +
	    (l010 != 0 ? w010 : 0.0) + (l110 != 0 ? w110 : 0.0) +
	    (l001 != 0 ? w001 : 0.0) + (l101 != 0 ? w101 : 0.0) +
	    (l011 != 0 ? w011 : 0.0) + (l111 != 0 ? w111 : 0.0);

	  if (inside < 0.001) {
	    fragColor = vec4(0.0, 0.0, 0.0, 0.0);
	    return;
	  }

	  // Soft cavity fraction — fades color at the wall/cavity boundary
	  float cavityFrac =
	    ((l000 != 0 && l000 % 2 == 0) ? w000 : 0.0) +
	    ((l100 != 0 && l100 % 2 == 0) ? w100 : 0.0) +
	    ((l010 != 0 && l010 % 2 == 0) ? w010 : 0.0) +
	    ((l110 != 0 && l110 % 2 == 0) ? w110 : 0.0) +
	    ((l001 != 0 && l001 % 2 == 0) ? w001 : 0.0) +
	    ((l101 != 0 && l101 % 2 == 0) ? w101 : 0.0) +
	    ((l011 != 0 && l011 % 2 == 0) ? w011 : 0.0) +
	    ((l111 != 0 && l111 % 2 == 0) ? w111 : 0.0);
	  float wallFrac = inside - cavityFrac;

	  // Weighted tint from all wall-label corners
	  vec3 tintSum = vec3(0.0);
	  float tintWeight = 0.0;
	  if (l000 != 0 && l000 % 2 != 0) { tintSum += w000 * tintOf(l000); tintWeight += w000; }
	  if (l100 != 0 && l100 % 2 != 0) { tintSum += w100 * tintOf(l100); tintWeight += w100; }
	  if (l010 != 0 && l010 % 2 != 0) { tintSum += w010 * tintOf(l010); tintWeight += w010; }
	  if (l110 != 0 && l110 % 2 != 0) { tintSum += w110 * tintOf(l110); tintWeight += w110; }
	  if (l001 != 0 && l001 % 2 != 0) { tintSum += w001 * tintOf(l001); tintWeight += w001; }
	  if (l101 != 0 && l101 % 2 != 0) { tintSum += w101 * tintOf(l101); tintWeight += w101; }
	  if (l011 != 0 && l011 % 2 != 0) { tintSum += w011 * tintOf(l011); tintWeight += w011; }
	  if (l111 != 0 && l111 % 2 != 0) { tintSum += w111 * tintOf(l111); tintWeight += w111; }
	  vec3 tint = tintWeight > 0.0 ? tintSum / tintWeight : IVS_TINT;

	  // Excitation state: trilinear interpolation for smooth wavefronts
	  vec4 s = sampleStateTrilinear(vf);
	  float exc = s.r;
	  float rec = s.g;

	  vec3 wallColor;
	  if (exc < 0.05) {
	    wallColor = tint;
	  } else if (exc > 0.5) {
	    float t = (exc - 0.5) * 2.0;
	    wallColor = mix(vec3(0.8, 0.1, 0.0), vec3(1.0, 0.9, 0.3), t);
	  } else {
	    float t = exc * 2.0;
	    wallColor = mix(tint * 0.25, vec3(0.8, 0.1, 0.0), t);
	  }
	  wallColor += vec3(0.05, 0.0, 0.1) * rec;

	  // Blend wall excitation color and cavity color, normalized by inside fraction
	  vec3 color = (wallFrac * wallColor + cavityFrac * CAVITY_COLOR) / inside;

	  // Alpha: soft at outer boundary, full opacity inside
	  float alpha = inside * 0.85;
	  fragColor = vec4(color, alpha);
	}
	`;

	/**
	 * Vertex color lookup shader.
	 *
	 * The 512×512 position texture stores one vertex per texel: (vx, vy, vz, unused)
	 * as RGBA8 values 0–255. For each texel the shader samples the simulation atlas
	 * at that voxel position and outputs the excitation color for that vertex.
	 * The result is read back to CPU and applied to Three.js vertex color attributes.
	 */
	export const FRAGMENT_SHADER_VERTEX_COLORS = `#version 300 es
	precision highp float;

	uniform sampler2D u_positions;
	uniform sampler2D u_state;
	uniform float u_gridSize;

	in vec2 v_texcoord;
	out vec4 fragColor;

	const float TEX_WIDTH = ${ATLAS_SIZE}.0;
	const float TEX_HEIGHT = ${ATLAS_SIZE}.0;

	void main() {
	  vec4 p = texture(u_positions, v_texcoord);
	  int vx = int(p.r * 255.0 + 0.5);
	  int vy = int(p.g * 255.0 + 0.5);
	  int vz = int(p.b * 255.0 + 0.5);

	  float tileX = mod(float(vz), ${ATLAS_TILES}.0);
	  float tileY = floor(float(vz) / ${ATLAS_TILES}.0);
	  float px = float(vx) + tileX * u_gridSize + 0.5;
	  float py = float(vy) + tileY * u_gridSize + 0.5;
	  vec4 s = texture(u_state, vec2(px / TEX_WIDTH, py / TEX_HEIGHT));
	  float exc = s.r;
	  float rec = s.g;

	  vec3 rest = vec3(0.45, 0.05, 0.08);
	  vec3 color;
	  if (exc < 0.05) {
	    color = rest;
	  } else if (exc > 0.5) {
	    float t = (exc - 0.5) * 2.0;
	    color = mix(vec3(0.8, 0.1, 0.0), vec3(1.0, 0.9, 0.3), t);
	  } else {
	    float t = exc * 2.0;
	    color = mix(rest * 0.25, vec3(0.8, 0.1, 0.0), t);
	  }
	  color += vec3(0.05, 0.0, 0.1) * rec;

	  fragColor = vec4(color, 1.0);
	}
	`;
