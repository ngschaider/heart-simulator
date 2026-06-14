	// Shader source strings for the simulation pipeline.
	// Slice 2: Full-screen quad vertex shader + animated test fragment shader.
	// Slice 3: Aliev-Panfilov excitable media model on 3D voxel grid.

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
	 * For 128^3 voxels we use a 2D texture of size (128*128) x 128 = 16384 x 128,
	 * where each column is a z-layer and each group of 128 columns is a row of xy slices.
	 * Actually, simpler: use a 2D texture of 128 x 128 where each "pixel" stores
	 * one z-column compactly. But that's 128 z-layers per pixel which doesn't fit in RGBA.
	 *
	 * Instead, we use a 2D texture atlas: 128 columns (x) x 16384 rows (y*128+z).
	 * That's too large. Better approach: 1024 x 1024 texture, each 4x4 block = one z-layer.
	 *
	 * Simplest approach for Slice 3: render each z-slice as a separate pass,
	 * using gl_Layer in a geometry shader — but WebGL2 doesn't have geometry shaders.
	 *
	 * Final approach: Use a 2D texture of size (128 * 16) x (128 * 8) = 2048 x 1024.
	 * Each 128x128 tile is one z-layer. We render one tile per draw call, setting
	 * u_zLayer to select which z-slice to compute. The fragment shader reads the
	 * entire 2D atlas and computes the 3D neighborhood.
	 *
	 * Actually, the simplest viable approach: store the 3D grid in a 2D texture
	 * of size 128 x (128 * 128) = 128 x 16384 — but that exceeds most GPU max texture sizes.
	 *
	 * PRAGMATIC APPROACH: Use a 2D texture of 1024 x 1024 where each 8x8 block of pixels
	 * represents one xy-slice, and we have 16 such blocks per row (16*8=128 columns).
	 * With 128 rows of blocks (128*8=1024 rows), we get 128 z-layers.
	 * Each pixel stores one voxel. So the texture is 1024 x 1024 = 1M pixels = 128^3 voxels.
	 *
	 * Mapping: voxel(x, y, z) → pixel(x + (z % 16) * 128, y + floor(z / 16) * 128)
	 * Wait, that's 1024 x 1024 which is fine.
	 *
	 * Simpler: just use a flat 2D texture of 1024 x 1024.
	 * voxel(x, y, z) → texel(x + (z % 16) * 128, y + floor(z / 16) * 128)
	 * where z_layer = z, tile_x = z % 16, tile_y = floor(z / 16)
	 * pixel_x = x + tile_x * 128
	 * pixel_y = y + tile_y * 128
	 *
	 * This gives us a 1024 x 1024 texture holding all 128^3 = 2,097,152 voxels.
	 */

	/**
	 * Aliev-Panfilov simulation step shader.
	 *
	 * Uniforms:
	 *   u_state: 3D simulation state texture (2D atlas encoding)
	 *   u_dt: simulation time step
	 *   u_cv: conduction velocity (controls diffusion rate)
	 *   u_rp: refractory period (controls recovery rate)
	 *   u_time: current time in seconds
	 *   u_hr: heart rate in BPM (for SA node stimulation)
	 *   u_gridSize: grid resolution (128)
	 *
	 * The shader computes one z-layer per invocation. We render to a tile
	 * in the output atlas corresponding to the current z-layer.
	 *
	 * For Slice 3, we simplify: the entire simulation runs in a single draw call
	 * per z-layer, iterating over all 128 layers. Each layer is a 128x128 region.
	 *
	 * We use a 2D texture atlas layout:
	 *   - 16 tiles wide (16 * 128 = 2048)
	 *   - 8 tiles tall (8 * 128 = 1024)
	 *   - Total: 16 * 8 = 128 z-layers
	 *   - Texture size: 2048 x 1024
	 *
	 * Voxel(x, y, z):
	 *   tileX = z % 16;
	 *   tileY = z / 16;
	 *   pixX = x + tileX * 128;
	 *   pixY = y + tileY * 128;
	 *   u = pixX / 2048.0;
	 *   v = pixY / 1024.0;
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

	// Atlas layout constants
	const float TILES_X = 16.0;
	const float TILES_Y = 8.0;
	const float TEX_WIDTH = 2048.0;
	const float TEX_HEIGHT = 1024.0;

	// Convert 3D voxel coordinates to 2D texture coordinates
	vec2 voxelToUV(int x, int y, int z) {
	  float tileX = float(z % 16);
	  float tileY = float(z / 16);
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
	  int z = tileX + tileY * 16;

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
	  // SA node: VH frac [0.223, 0.946, 0.366] → voxel (33, 114, 49)
	  // Superior right atrium near SVC junction (PADDING=8, ACTIVE_SIZE=112).
	  // Verified against heart-volume.bin: label 7 (RA wall) at this voxel.
	  int saX = 33, saY = 114, saZ = 49;
	  float saRadius = 3.0;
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

	const float TEX_WIDTH = 2048.0;
	const float TEX_HEIGHT = 1024.0;

	// Per-chamber wall tint colors (resting-state base, tunable)
	const vec3 LV_TINT  = vec3(0.55, 0.02, 0.06); // deep crimson
	const vec3 RV_TINT  = vec3(0.50, 0.15, 0.05); // brick red
	const vec3 LA_TINT  = vec3(0.65, 0.12, 0.30); // rose
	const vec3 RA_TINT  = vec3(0.70, 0.28, 0.20); // salmon
	const vec3 IVS_TINT = vec3(0.45, 0.38, 0.35); // warm grey
	const vec3 CAVITY_COLOR = vec3(0.03, 0.01, 0.01);

	void buildTangents(vec3 n, out vec3 t1, out vec3 t2) {
	  vec3 ref = abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
	  t1 = normalize(cross(ref, n));
	  t2 = cross(n, t1);
	}

	vec2 voxelToUV(float vx, float vy, float vz) {
	  float z = floor(vz + 0.5);
	  float tileX = mod(z, 16.0);
	  float tileY = floor(z / 16.0);
	  float px = floor(vx + 0.5) + tileX * u_gridSize + 0.5;
	  float py = floor(vy + 0.5) + tileY * u_gridSize + 0.5;
	  return vec2(px / TEX_WIDTH, py / TEX_HEIGHT);
	}

	void main() {
	  vec3 n = normalize(u_planeNormal);
	  vec3 t1, t2;
	  buildTangents(n, t1, t2);

	  // UV [0,1] to world position on the cutting plane
	  vec3 worldPos = u_planePoint
	    + (v_texcoord.x - 0.5) * 2.0 * u_halfSize * t1
	    + (v_texcoord.y - 0.5) * 2.0 * u_halfSize * t2;

	  // World to voxel coordinates
	  vec3 vf = u_padding + (worldPos - u_bboxMin) / max(u_bboxRange, vec3(0.001)) * u_activeSize;

	  if (any(lessThan(vf, vec3(0.5))) || any(greaterThanEqual(vf, vec3(u_gridSize - 0.5)))) {
	    fragColor = vec4(0.0, 0.0, 0.0, 0.0);
	    return;
	  }

	  vec2 uv = voxelToUV(vf.x, vf.y, vf.z);

	  // Decode label: R8 byte to integer (0-9)
	  int label = int(round(texture(u_label, uv).r * 255.0));

	  // Outside (label 0) renders as transparent background
	  if (label == 0) {
	    fragColor = vec4(0.0, 0.0, 0.0, 0.0);
	    return;
	  }

	  // Even non-zero (2,4,6,8) are cavity voxels - render near-black hollow
	  if (label % 2 == 0) {
	    fragColor = vec4(CAVITY_COLOR, 0.95);
	    return;
	  }

	  // Odd (1,3,5,7,9) are wall/IVS - render with per-chamber tint + excitation
	  vec3 tint;
	  if (label == 1)      tint = LV_TINT;
	  else if (label == 3) tint = RV_TINT;
	  else if (label == 5) tint = LA_TINT;
	  else if (label == 7) tint = RA_TINT;
	  else                 tint = IVS_TINT;

	  vec4 s = texture(u_state, uv);
	  float exc = s.r;
	  float rec = s.g;

	  vec3 color;
	  if (exc < 0.05) {
	    color = tint;
	  } else if (exc > 0.5) {
	    float t = (exc - 0.5) * 2.0;
	    color = mix(vec3(0.8, 0.1, 0.0), vec3(1.0, 0.9, 0.3), t);
	  } else {
	    float t = exc * 2.0;
	    color = mix(tint * 0.25, vec3(0.8, 0.1, 0.0), t);
	  }
	  color += vec3(0.05, 0.0, 0.1) * rec;

	  fragColor = vec4(color, 0.85);
	}
	`;

	/**
	 * 2D projection shader — renders the 3D simulation volume as a flat 2D image.
	 *
	 * Takes the 3D state texture and produces a max-intensity projection
	 * along the Z axis, mapping excitation to a color gradient.
	 *
	 * Color mapping:
	 *   Resting (u ≈ 0) → dark blue/black
	 *   Depolarized (u ≈ 1) → bright red/yellow
	 *   Repolarizing (u decreasing, v high) → purple/magenta
	 */
	export const FRAGMENT_SHADER_PROJECTION = `#version 300 es
	precision highp float;

	uniform sampler2D u_state;
	uniform float u_gridSize;

	in vec2 v_texcoord;
	out vec4 fragColor;

	const float TILES_X = 16.0;
	const float TILES_Y = 8.0;
	const float TEX_WIDTH = 2048.0;
	const float TEX_HEIGHT = 1024.0;

	vec2 voxelToUV(int x, int y, int z) {
	  float tileX = float(z % 16);
	  float tileY = float(z / 16);
	  float pixX = float(x) + tileX * u_gridSize + 0.5;
	  float pixY = float(y) + tileY * u_gridSize + 0.5;
	  return vec2(pixX / TEX_WIDTH, pixY / TEX_HEIGHT);
	}

	void main() {
	  // Map fragment to xy position in the grid
	  int x = int(gl_FragCoord.x / u_gridSize * u_gridSize);
	  int y = int(gl_FragCoord.y / u_gridSize * u_gridSize);

	  // Max-intensity projection along Z
	  float maxU = 0.0;
	  float maxV = 0.0;

	  for (int z = 0; z < 128; z++) {
	    vec2 uv = voxelToUV(x, y, z);
	    vec4 tex = texture(u_state, uv);
	    if (tex.r > maxU) {
	      maxU = tex.r;
	      maxV = tex.g;
	    }
	  }

	  // Color mapping
	  vec3 color;

	  if (maxU < 0.05) {
	    // Resting state — dark background
	    color = vec3(0.45, 0.05, 0.08);
	  } else if (maxU > 0.5) {
	    // Fully depolarized — bright red/yellow
	    float t = (maxU - 0.5) * 2.0;
	    color = mix(vec3(0.8, 0.1, 0.0), vec3(1.0, 0.9, 0.3), t);
	  } else {
	    // Partially excited — gradient from dark to red
	    float t = maxU * 2.0;
	    color = mix(vec3(0.1, 0.0, 0.2), vec3(0.8, 0.1, 0.0), t);
	  }

	  // Add subtle recovery glow
	  color += vec3(0.05, 0.0, 0.1) * maxV;

	  fragColor = vec4(color, 1.0);
	}
	`;
