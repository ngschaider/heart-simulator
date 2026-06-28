	/**
	 * Simulation Engine — WebGL 2.0 GPU Foundation (Slice 2) + Aliev-Panfilov Model (Slice 3)
	 *
	 * Manages:
	 * - WebGL 2.0 context lifecycle
	 * - Ping-pong 3D texture atlas (2D encoding) for iterative GPU computation
	 * - Shader compilation with clear error reporting
	 * - Uniform management pipeline
	 * - Frame loop with requestAnimationFrame
	 * - Aliev-Panfilov excitable media simulation
	 *
	 * The 3D voxel grid (256^3) is encoded as a 2D texture atlas:
	 *   16 tiles wide x 16 tiles tall = 256 z-layers, each 256x256 pixels
	 *   Total texture size: 4096 x 4096
	 *
	 * Each voxel stores (excitation_u, recovery_v, 0, 1) in RGBA32F.
	 */

	import {
	  VERTEX_SHADER,
	  VERTEX_SHADER_WITH_TEXCOORD,
	  FRAGMENT_SHADER_TEST,
	  FRAGMENT_SHADER_COPY,
	  FRAGMENT_SHADER_ALIEV_PANFILOV,
	  FRAGMENT_SHADER_VERTEX_COLORS,
	  FRAGMENT_SHADER_SLICE,
	} from './shaders';
	import { ATLAS_TILES, GRID_RESOLUTION } from '../constants/grid';

	/**
	 * Derives a binary simulation mask from a per-voxel label array.
	 * Labels 1,3,5,7,9 (wall + IVS) map to 255 (active tissue).
	 * Labels 0,2,4,6,8 (outside + cavities) map to 0 (inactive).
	 */
	export function labelsToMask(labels: Uint8Array): Uint8Array {
	  const mask = new Uint8Array(labels.length);
	  for (let i = 0; i < labels.length; i++) {
	    const l = labels[i];
	    mask[i] = (l !== 0 && (l & 1) !== 0) ? 255 : 0;
	  }
	  return mask;
	}

	// Full-screen quad: two triangles forming a screen-covering quad
	const QUAD_VERTICES = new Float32Array([
	  -1, -1,
	   1, -1,
	  -1,  1,
	   1,  1,
	]);

	// Simulation parameters passed to the engine
	export interface SimulationUniforms {
	  /** Conduction velocity (mm/s). Typical: 500-1000. */
	  conductionVelocity: number;
	  /** Refractory period (ms). Typical: 200-300. */
	  refractoryPeriod: number;
	  /** Heart rate (BPM). Typical: 60-100. */
	  heartRate: number;
	}

	export interface EngineOptions {
	  /** Canvas element to render to. */
	  canvas: HTMLCanvasElement;
	  /** Grid resolution (width = height = depth). Defaults to GRID_RESOLUTION (256). */
	  resolution?: number;
	  /** Called each frame with the frame number. Optional. */
	  onFrame?: (frame: number) => void;
	  /** Initial simulation uniforms. */
	  uniforms?: Partial<SimulationUniforms>;
	}

	// Atlas layout: ATLAS_TILES × ATLAS_TILES tiles of gridResolution × gridResolution each

	// Vertex color lookup texture size: 512×512 = 262144 slots, one per mesh vertex
	const VERTEX_LOOKUP_SIZE = 512;

	export class SimulationEngine {
	  private gl: WebGL2RenderingContext;
	  private canvas: HTMLCanvasElement;
	  private gridResolution: number;

	  // Atlas dimensions
	  private atlasWidth: number;
	  private atlasHeight: number;

	  // Ping-pong state (3D volume encoded as 2D atlas)
	  private pingPongTextures: [WebGLTexture, WebGLTexture] | null = null;
	  private pingPongFramebuffers: [WebGLFramebuffer, WebGLFramebuffer] | null = null;
	  private currentIndex: 0 | 1 = 0;

	  // Voxel mask — 1 = inside heart tissue, 0 = outside (same atlas layout as state)
	  private maskTexture: WebGLTexture | null = null;

	  // Per-voxel label atlas (R8, same layout as mask) for per-chamber slice coloring
	  private labelTexture: WebGLTexture | null = null;

	  // Base mask from voxelization (0/1 per voxel, flat 3D layout)
	  private baseMask: Uint8Array | null = null;


	  // Block regions currently applied on top of the base mask
	  private storedBlocks: Array<{ position: [number, number, number]; radius: number; conductivity: number }> = [];

	  // Shader programs
	  private testProgram: WebGLProgram | null = null;
	  private copyProgram: WebGLProgram | null = null;
	  private alievPanfilovProgram: WebGLProgram | null = null;
	  private vertexColorProgram: WebGLProgram | null = null;

	  // Uniform locations (Aliev-Panfilov program)
	  private uAPState: WebGLUniformLocation | null = null;
	  private uAPDt: WebGLUniformLocation | null = null;
	  private uAPCv: WebGLUniformLocation | null = null;
	  private uAPRp: WebGLUniformLocation | null = null;
	  private uAPTime: WebGLUniformLocation | null = null;
	  private uAPHr: WebGLUniformLocation | null = null;
	  private uAPGridSize: WebGLUniformLocation | null = null;
	  private uAPMask: WebGLUniformLocation | null = null;

	  // Vertex color lookup resources
	  private vertexPositionTexture: WebGLTexture | null = null;
	  private vertexColorTexture: WebGLTexture | null = null;
	  private vertexColorFramebuffer: WebGLFramebuffer | null = null;
	  private uVCPositions: WebGLUniformLocation | null = null;
	  private uVCState: WebGLUniformLocation | null = null;
	  private uVCGridSize: WebGLUniformLocation | null = null;

	  // Slice cross-section rendering (Slice 8)
	  private sliceTexture: WebGLTexture | null = null;
	  private sliceFramebuffer: WebGLFramebuffer | null = null;
	  private sliceProgram: WebGLProgram | null = null;
	  private uSliceState: WebGLUniformLocation | null = null;
	  private uSlicePlanePoint: WebGLUniformLocation | null = null;
	  private uSlicePlaneNormal: WebGLUniformLocation | null = null;
	  private uSliceBboxMin: WebGLUniformLocation | null = null;
	  private uSliceBboxRange: WebGLUniformLocation | null = null;
	  private uSlicePadding: WebGLUniformLocation | null = null;
	  private uSliceActiveSize: WebGLUniformLocation | null = null;
	  private uSliceGridSize: WebGLUniformLocation | null = null;
	  private uSliceHalfSize: WebGLUniformLocation | null = null;
	  private uSliceLabel: WebGLUniformLocation | null = null;

	  // Uniform locations (test program)
	  private uTestTime: WebGLUniformLocation | null = null;
	  private uTestResolution: WebGLUniformLocation | null = null;
	  private uTestTexture: WebGLUniformLocation | null = null;
	  private uTestState: WebGLUniformLocation | null = null;

	  // Geometry
	  private quadVao: WebGLVertexArrayObject | null = null;

	  // Frame loop
	  private animFrameId: number | null = null;
	  private frameCount: number = 0;
	  private startTime: number = 0;
	  private onFrame: ((frame: number) => void) | undefined;

	  // Simulation uniforms
	  private uniforms: SimulationUniforms;

	  /** Whether the Aliev-Panfilov model is active (Slice 3). */
	  private useAlievPanfilov: boolean = true;

	  constructor(options: EngineOptions) {
	    this.canvas = options.canvas;
	    this.gridResolution = options.resolution ?? GRID_RESOLUTION;
	    this.atlasWidth = this.gridResolution * ATLAS_TILES;
	    this.atlasHeight = this.gridResolution * ATLAS_TILES;
	    this.onFrame = options.onFrame;

	    this.uniforms = {
	      conductionVelocity: options.uniforms?.conductionVelocity ?? 700,
	      refractoryPeriod: options.uniforms?.refractoryPeriod ?? 250,
	      heartRate: options.uniforms?.heartRate ?? 72,
	    };

	    // Initialize WebGL 2.0 context
	    const gl = this.canvas.getContext('webgl2', {
	      antialias: false,
	      alpha: false,
	      premultipliedAlpha: false,
	      preserveDrawingBuffer: false,
	    });

	    if (!gl) {
	      throw new Error(
	        'WebGL 2.0 is not supported in this browser. ' +
	        'The heart simulator requires WebGL 2.0 for volumetric simulation.'
	      );
	    }

	    this.gl = gl;

	    // Check for required extension (floating-point textures)
	    const floatTex = gl.getExtension('EXT_color_buffer_float');
	    if (!floatTex) {
	      console.warn(
	        'EXT_color_buffer_float not available. ' +
	        'Floating-point textures may be limited. Simulation will use fallback.'
	      );
	    }

	    this.initResources();
	  }

	  // ─── Resource Initialization ───────────────────────────────────────

	  private initResources(): void {
	    this.createPingPongBuffers();
	    this.createDefaultMask();
	    this.createShaderPrograms();
	    this.createGeometry();
	    this.createSliceResources();
	    this.createDefaultLabelTexture();
	    this.createVertexColorResources();
	  }

	  /**
	   * Create an all-ones mask texture (all voxels active) as the default.
	   * Replaced when setMask() is called with the actual heart geometry mask.
	   */
	  private createDefaultMask(): void {
	    const gl = this.gl;
	    const allOnes = new Uint8Array(this.atlasWidth * this.atlasHeight).fill(255);
	    this.maskTexture = gl.createTexture();
	    if (!this.maskTexture) throw new Error('Failed to create mask texture');
	    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
	    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.atlasWidth, this.atlasHeight, 0, gl.RED, gl.UNSIGNED_BYTE, allOnes);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	  }

	  /**
	   * Create the 512×512 slice framebuffer + shader used by renderSlice().
	   */
	  private createSliceResources(): void {
	    const gl = this.gl;
	    const SIZE = 512;

	    this.sliceTexture = gl.createTexture();
	    if (!this.sliceTexture) throw new Error('Failed to create slice texture');
	    gl.bindTexture(gl.TEXTURE_2D, this.sliceTexture);
	    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, SIZE, SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

	    this.sliceFramebuffer = gl.createFramebuffer();
	    if (!this.sliceFramebuffer) throw new Error('Failed to create slice framebuffer');
	    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sliceFramebuffer);
	    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sliceTexture, 0);
	    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
	    if (status !== gl.FRAMEBUFFER_COMPLETE) {
	      throw new Error(`Slice framebuffer incomplete: ${status}`);
	    }
	    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

	    this.sliceProgram = this.createProgram(VERTEX_SHADER_WITH_TEXCOORD, FRAGMENT_SHADER_SLICE);
	    if (this.sliceProgram) {
	      this.uSliceState = gl.getUniformLocation(this.sliceProgram, 'u_state');
	      this.uSlicePlanePoint = gl.getUniformLocation(this.sliceProgram, 'u_planePoint');
	      this.uSlicePlaneNormal = gl.getUniformLocation(this.sliceProgram, 'u_planeNormal');
	      this.uSliceBboxMin = gl.getUniformLocation(this.sliceProgram, 'u_bboxMin');
	      this.uSliceBboxRange = gl.getUniformLocation(this.sliceProgram, 'u_bboxRange');
	      this.uSlicePadding = gl.getUniformLocation(this.sliceProgram, 'u_padding');
	      this.uSliceActiveSize = gl.getUniformLocation(this.sliceProgram, 'u_activeSize');
	      this.uSliceGridSize = gl.getUniformLocation(this.sliceProgram, 'u_gridSize');
	      this.uSliceHalfSize = gl.getUniformLocation(this.sliceProgram, 'u_halfSize');
			this.uSliceLabel = gl.getUniformLocation(this.sliceProgram, 'u_label');
	    }
	  }

	  /**
	   * Create the 512×512 vertex position + color lookup textures and framebuffer.
	   * The position texture stores (vx, vy, vz, unused) per vertex as RGBA8.
	   * The color texture receives one output color per vertex per lookup pass.
	   */
	  private createVertexColorResources(): void {
	    const gl = this.gl;
	    const SIZE = VERTEX_LOOKUP_SIZE;

	    const makeTexture = (data: Uint8Array | null): WebGLTexture => {
	      const tex = gl.createTexture();
	      if (!tex) throw new Error('Failed to create vertex color texture');
	      gl.bindTexture(gl.TEXTURE_2D, tex);
	      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SIZE, SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
	      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	      return tex;
	    };

	    this.vertexPositionTexture = makeTexture(new Uint8Array(SIZE * SIZE * 4));
	    this.vertexColorTexture = makeTexture(null);

	    this.vertexColorFramebuffer = gl.createFramebuffer();
	    if (!this.vertexColorFramebuffer) throw new Error('Failed to create vertex color framebuffer');
	    gl.bindFramebuffer(gl.FRAMEBUFFER, this.vertexColorFramebuffer);
	    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.vertexColorTexture, 0);
	    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
	    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`Vertex color framebuffer incomplete: ${status}`);
	    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	  }

	  /**
	   * Create the ping-pong texture pair and their framebuffers.
	   * Each texture is a 2D atlas encoding the full 3D voxel grid.
	   * Uses RGBA32F for accurate excitation/recovery state.
	   */
	  private createPingPongBuffers(): void {
	    const gl = this.gl;
	    const w = this.atlasWidth;
	    const h = this.atlasHeight;

	    const createTexture = (): WebGLTexture => {
	      const tex = gl.createTexture();
	      if (!tex) throw new Error('Failed to create WebGL texture');

	      gl.bindTexture(gl.TEXTURE_2D, tex);
	      gl.texImage2D(
	        gl.TEXTURE_2D, 0, gl.RGBA32F,
	        w, h, 0,
	        gl.RGBA, gl.FLOAT, null
	      );
	      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

	      return tex;
	    };

	    const createFramebuffer = (tex: WebGLTexture): WebGLFramebuffer => {
	      const fb = gl.createFramebuffer();
	      if (!fb) throw new Error('Failed to create WebGL framebuffer');

	      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
	      gl.framebufferTexture2D(
	        gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
	        gl.TEXTURE_2D, tex, 0
	      );

	      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
	      if (status !== gl.FRAMEBUFFER_COMPLETE) {
	        throw new Error(`Framebuffer incomplete: ${status}`);
	      }

	      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	      return fb;
	    };

	    const tex0 = createTexture();
	    const tex1 = createTexture();
	    const fb0 = createFramebuffer(tex0);
	    const fb1 = createFramebuffer(tex1);

	    this.pingPongTextures = [tex0, tex1];
	    this.pingPongFramebuffers = [fb0, fb1];
	  }

	  /**
	   * Compile shader programs and cache uniform locations.
	   */
	  private createShaderPrograms(): void {
	    const gl = this.gl;

	    // Test program (animated pattern — Slice 2 fallback)
	    this.testProgram = this.createProgram(VERTEX_SHADER, FRAGMENT_SHADER_TEST);
	    if (this.testProgram) {
	      this.uTestTime = gl.getUniformLocation(this.testProgram, 'u_time');
	      this.uTestResolution = gl.getUniformLocation(this.testProgram, 'u_resolution');
	      this.uTestTexture = gl.getUniformLocation(this.testProgram, 'u_texture');
	      this.uTestState = gl.getUniformLocation(this.testProgram, 'u_state');
	    }

	    // Copy program (blit to screen)
	    this.copyProgram = this.createProgram(VERTEX_SHADER, FRAGMENT_SHADER_COPY);

	    // Aliev-Panfilov simulation step program
	    this.alievPanfilovProgram = this.createProgram(
	      VERTEX_SHADER_WITH_TEXCOORD, FRAGMENT_SHADER_ALIEV_PANFILOV
	    );
	    if (this.alievPanfilovProgram) {
	      this.uAPState = gl.getUniformLocation(this.alievPanfilovProgram, 'u_state');
	      this.uAPDt = gl.getUniformLocation(this.alievPanfilovProgram, 'u_dt');
	      this.uAPCv = gl.getUniformLocation(this.alievPanfilovProgram, 'u_cv');
	      this.uAPRp = gl.getUniformLocation(this.alievPanfilovProgram, 'u_rp');
	      this.uAPTime = gl.getUniformLocation(this.alievPanfilovProgram, 'u_time');
	      this.uAPHr = gl.getUniformLocation(this.alievPanfilovProgram, 'u_hr');
	      this.uAPGridSize = gl.getUniformLocation(this.alievPanfilovProgram, 'u_gridSize');
	      this.uAPMask = gl.getUniformLocation(this.alievPanfilovProgram, 'u_mask');
	    }

	    // Vertex color lookup program
	    this.vertexColorProgram = this.createProgram(
	      VERTEX_SHADER_WITH_TEXCOORD, FRAGMENT_SHADER_VERTEX_COLORS
	    );
	    if (this.vertexColorProgram) {
	      this.uVCPositions = gl.getUniformLocation(this.vertexColorProgram, 'u_positions');
	      this.uVCState = gl.getUniformLocation(this.vertexColorProgram, 'u_state');
	      this.uVCGridSize = gl.getUniformLocation(this.vertexColorProgram, 'u_gridSize');
	    }
	  }

	  /**
	   * Create the full-screen quad geometry as a VAO.
	   */
	  private createGeometry(): void {
	    const gl = this.gl;

	    this.quadVao = gl.createVertexArray();
	    gl.bindVertexArray(this.quadVao);

	    const buf = gl.createBuffer();
	    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
	    gl.bufferData(gl.ARRAY_BUFFER, QUAD_VERTICES, gl.STATIC_DRAW);

	    // Bind to location 0 (a_position in vertex shader)
	    gl.enableVertexAttribArray(0);
	    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

	    gl.bindVertexArray(null);
	  }

	  // ─── Shader Compilation ────────────────────────────────────────────

	  /**
	   * Compile a vertex + fragment shader pair into a program.
	   * Logs detailed errors to console on failure.
	   */
	  private createProgram(vertSrc: string, fragSrc: string): WebGLProgram | null {
	    const gl = this.gl;

	    const vert = gl.createShader(gl.VERTEX_SHADER);
	    if (!vert) throw new Error('Failed to create vertex shader');
	    gl.shaderSource(vert, vertSrc);
	    gl.compileShader(vert);
	    if (!gl.getShaderParameter(vert, gl.COMPILE_STATUS)) {
	      const info = gl.getShaderInfoLog(vert);
	      console.error('Vertex shader compilation error:', info);
	      gl.deleteShader(vert);
	      return null;
	    }

	    const frag = gl.createShader(gl.FRAGMENT_SHADER);
	    if (!frag) throw new Error('Failed to create fragment shader');
	    gl.shaderSource(frag, fragSrc);
	    gl.compileShader(frag);
	    if (!gl.getShaderParameter(frag, gl.COMPILE_STATUS)) {
	      const info = gl.getShaderInfoLog(frag);
	      console.error('Fragment shader compilation error:', info);
	      gl.deleteShader(vert);
	      gl.deleteShader(frag);
	      return null;
	    }

	    const program = gl.createProgram();
	    if (!program) throw new Error('Failed to create shader program');
	    gl.attachShader(program, vert);
	    gl.attachShader(program, frag);
	    gl.linkProgram(program);

	    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
	      const info = gl.getProgramInfoLog(program);
	      console.error('Program link error:', info);
	      gl.deleteProgram(program);
	      gl.deleteShader(vert);
	      gl.deleteShader(frag);
	      return null;
	    }

	    // Shaders are linked; can be detached and deleted
	    gl.deleteShader(vert);
	    gl.deleteShader(frag);

	    return program;
	  }

	  // ─── Ping-Pong Swap ────────────────────────────────────────────────

	  /**
	   * Get the current (read) and next (write) textures.
	   */
	  get currentTextures(): { read: WebGLTexture; write: WebGLTexture } {
	    if (!this.pingPongTextures) throw new Error('Textures not initialized');
	    const read = this.pingPongTextures[this.currentIndex];
	    const write = this.pingPongTextures[1 - this.currentIndex as 0 | 1];
	    return { read, write };
	  }

	  /**
	   * Get the framebuffer for the current write target.
	   */
	  get currentFramebuffer(): WebGLFramebuffer {
	    if (!this.pingPongFramebuffers) throw new Error('Framebuffers not initialized');
	    return this.pingPongFramebuffers[1 - this.currentIndex as 0 | 1];
	  }

	  /**
	   * Swap ping-pong buffers. Call after rendering a simulation step.
	   */
	  swap(): void {
	    this.currentIndex = this.currentIndex === 0 ? 1 : 0;
	  }

	  // ─── Simulation Parameters ─────────────────────────────────────────

	  /**
	   * Update simulation uniforms (e.g., from Zustand store).
	   */
	  setUniforms(uniforms: Partial<SimulationUniforms>): void {
	    this.uniforms = { ...this.uniforms, ...uniforms };
	  }

	  /**
	   * Upload a voxel mask from voxelization. mask[x + y*g + z*g²] = 1 means inside tissue.
	   * Stores the base mask and recomputes the combined GPU mask (base + current block regions).
	   */
	  setMask(mask: Uint8Array): void {
	    this.baseMask = new Uint8Array(mask);
	    this.uploadCombinedMask();
	  }

	  /**
	   * Upload a per-voxel label array from the precomputed heart-volume.bin.
	   * Derives the binary simulation mask using labelsToMask() — cavity and outside
	   * labels are excluded from the active tissue domain.
	   */
	  setLabelVolume(labels: Uint8Array): void {
	    this.baseMask = labelsToMask(labels);
	    this.uploadCombinedMask();
	    this.uploadLabelAtlas(labels);
	  }

	  /**
	   * Update which block regions suppress conduction. Each region's voxels within its sphere
	   * are zeroed in the mask so the AP shader treats them as non-conducting tissue.
	   */
	  setBlockRegions(regions: Array<{ position: [number, number, number]; radius: number; conductivity: number }>): void {
	    this.storedBlocks = regions;
	    if (this.baseMask) this.uploadCombinedMask();
	  }

	  private createDefaultLabelTexture(): void {
	    const gl = this.gl;
	    const allZero = new Uint8Array(this.atlasWidth * this.atlasHeight);
	    this.labelTexture = gl.createTexture();
	    if (!this.labelTexture) throw new Error('Failed to create label texture');
	    gl.bindTexture(gl.TEXTURE_2D, this.labelTexture);
	    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.atlasWidth, this.atlasHeight, 0, gl.RED, gl.UNSIGNED_BYTE, allZero);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	  }

	  private uploadLabelAtlas(labels: Uint8Array): void {
	    const gl = this.gl;
	    const g = this.gridResolution;
	    const w = this.atlasWidth;
	    const h = this.atlasHeight;
	    const atlasData = new Uint8Array(w * h);
	    for (let z = 0; z < g; z++) {
	      const tileX = z % ATLAS_TILES;
	      const tileY = (z / ATLAS_TILES) | 0;
	      for (let y = 0; y < g; y++) {
	        for (let x = 0; x < g; x++) {
	          const pixX = x + tileX * g;
	          const pixY = y + tileY * g;
	          atlasData[pixX + pixY * w] = labels[x + y * g + z * g * g];
	        }
	      }
	    }
	    if (this.labelTexture) {
	      gl.bindTexture(gl.TEXTURE_2D, this.labelTexture);
	      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, atlasData);
	    }
	  }

	  /**
	   * Combine the base tissue mask with active block regions and upload to GPU.
	   */
	  private uploadCombinedMask(): void {
	    const gl = this.gl;
	    const g = this.gridResolution;
	    const w = this.atlasWidth;
	    const h = this.atlasHeight;

	    const base = this.baseMask ?? new Uint8Array(g * g * g).fill(1);
	    const combined = new Uint8Array(base.length);
	    combined.set(base);

	    for (const region of this.storedBlocks) {
	      if (region.conductivity >= 1) continue;
	      const [cx, cy, cz] = region.position;
	      const r2 = region.radius * region.radius;
	      for (let z = 0; z < g; z++) {
	        for (let y = 0; y < g; y++) {
	          for (let x = 0; x < g; x++) {
	            const dx = x - cx, dy = y - cy, dz = z - cz;
	            if (dx * dx + dy * dy + dz * dz <= r2) {
	              combined[x + y * g + z * g * g] = 0;
	            }
	          }
	        }
	      }
	    }

	    const atlasData = new Uint8Array(w * h);
	    for (let z = 0; z < g; z++) {
	      const tileX = z % ATLAS_TILES;
	      const tileY = (z / ATLAS_TILES) | 0;
	      for (let y = 0; y < g; y++) {
	        for (let x = 0; x < g; x++) {
	          const pixX = x + tileX * g;
	          const pixY = y + tileY * g;
	          atlasData[pixX + pixY * w] = combined[x + y * g + z * g * g] ? 255 : 0;
	        }
	      }
	    }

	    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
	    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, atlasData);
	  }

	  // ─── Frame Loop ────────────────────────────────────────────────────

	  /**
	   * Start the simulation frame loop.
	   */
	  start(): void {
	    if (this.animFrameId !== null) return; // Already running
	    this.startTime = performance.now();
	    this.frameCount = 0;
	    this.frameLoop();
	  }

	  /**
	   * Stop the simulation frame loop.
	   */
	  stop(): void {
	    if (this.animFrameId !== null) {
	      cancelAnimationFrame(this.animFrameId);
	      this.animFrameId = null;
	    }
	  }

	  /**
	   * Whether the engine is currently running.
	   */
	  get isRunning(): boolean {
	    return this.animFrameId !== null;
	  }

	  /**
	   * Current frame number.
	   */
	  get frame(): number {
	    return this.frameCount;
	  }

	  private frameLoop = (): void => {
	    this.animFrameId = requestAnimationFrame(this.frameLoop);
	    this.step();
	    this.frameCount++;
	    this.onFrame?.(this.frameCount);
	  };

	  /**
	   * Execute one simulation step:
	   * If useAlievPanfilov:
	   *   1. Run Aliev-Panfilov shader over the full atlas
	   *   2. Render 2D projection to screen
	   *   3. Swap ping-pong buffers
	   * Else (Slice 2 fallback):
	   *   1. Run test shader into ping-pong write target
	   *   2. Blit result to screen
	   *   3. Swap ping-pong buffers
	   */
	  step(): void {
	    if (this.useAlievPanfilov) {
	      this.stepAlievPanfilov();
	    } else {
	      this.stepTestPattern();
	    }
	  }

	  /**
	   * Aliev-Panfilov simulation step — runs the AP shader over the full atlas and swaps.
	   */
	  private stepAlievPanfilov(): void {
	    const gl = this.gl;
	    const { read } = this.currentTextures;
	    const writeFb = this.currentFramebuffer;
	    const elapsed = (performance.now() - this.startTime) / 1000;

	    gl.bindFramebuffer(gl.FRAMEBUFFER, writeFb);
	    gl.viewport(0, 0, this.atlasWidth, this.atlasHeight);

	    if (this.alievPanfilovProgram) {
	      gl.useProgram(this.alievPanfilovProgram);
	      gl.uniform1f(this.uAPDt, 0.005);
	      gl.uniform1f(this.uAPCv, this.uniforms.conductionVelocity);
	      gl.uniform1f(this.uAPRp, this.uniforms.refractoryPeriod);
	      gl.uniform1f(this.uAPTime, elapsed);
	      gl.uniform1f(this.uAPHr, this.uniforms.heartRate);
	      gl.uniform1f(this.uAPGridSize, this.gridResolution);
	      gl.activeTexture(gl.TEXTURE0);
	      gl.bindTexture(gl.TEXTURE_2D, read);
	      gl.uniform1i(this.uAPState, 0);
	      gl.activeTexture(gl.TEXTURE1);
	      gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
	      gl.uniform1i(this.uAPMask, 1);
	      gl.bindVertexArray(this.quadVao);
	      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	    }

	    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	    this.swap();
	  }

	  /**
	   * Slice 2 test pattern step (kept for reference / fallback).
	   */
	  private stepTestPattern(): void {
	    const gl = this.gl;
	    const { read } = this.currentTextures;
	    const writeFb = this.currentFramebuffer;

	    // Pass 1: Test shader → ping-pong write target
	    gl.bindFramebuffer(gl.FRAMEBUFFER, writeFb);
	    gl.viewport(0, 0, this.atlasWidth, this.atlasHeight);

	    if (this.testProgram) {
	      gl.useProgram(this.testProgram);

	      const elapsed = (performance.now() - this.startTime) / 1000;
	      gl.uniform1f(this.uTestTime, elapsed);
	      gl.uniform2f(this.uTestResolution, this.atlasWidth, this.atlasHeight);
	      gl.uniform1f(this.uTestState, this.currentIndex);

	      gl.activeTexture(gl.TEXTURE0);
	      gl.bindTexture(gl.TEXTURE_2D, read);
	      gl.uniform1i(this.uTestTexture, 0);

	      gl.bindVertexArray(this.quadVao);
	      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	    }

	    // Pass 2: Blit to screen
	    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

	    if (this.copyProgram) {
	      gl.useProgram(this.copyProgram);

	      gl.activeTexture(gl.TEXTURE0);
	      gl.bindTexture(gl.TEXTURE_2D, read);

	      const uTex = gl.getUniformLocation(this.copyProgram, 'u_texture');
	      gl.uniform1i(uTex, 0);

	      gl.bindVertexArray(this.quadVao);
	      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	    }

	    this.swap();
	  }

	  // ─── Excitation Readback ───────────────────────────────────────────

  /**
   * Upload vertex voxel positions for the lookup pass.
   * positions is a flat RGBA8 array of VERTEX_LOOKUP_SIZE×VERTEX_LOOKUP_SIZE×4 bytes.
   * Each texel stores (vx, vy, vz, unused) for one vertex. Vertex i occupies texel i.
   * Call once after the mesh loads; re-call only if vertex layout changes.
   */
  setVertexPositions(positions: Uint8Array): void {
    const gl = this.gl;
    if (!this.vertexPositionTexture) return;
    gl.bindTexture(gl.TEXTURE_2D, this.vertexPositionTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, VERTEX_LOOKUP_SIZE, VERTEX_LOOKUP_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, positions);
  }

  /**
   * Run the vertex color lookup pass and read back the result.
   * buffer must be VERTEX_LOOKUP_SIZE×VERTEX_LOOKUP_SIZE×4 bytes.
   * After return, buffer[i*4..i*4+3] is the RGBA8 color for vertex i.
   */
  renderVertexColorsInto(buffer: Uint8Array): void {
    const gl = this.gl;
    if (!this.vertexColorProgram || !this.vertexColorFramebuffer || !this.pingPongTextures) return;

    const stateTexture = this.pingPongTextures[this.currentIndex];
    const SIZE = VERTEX_LOOKUP_SIZE;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.vertexColorFramebuffer);
    gl.viewport(0, 0, SIZE, SIZE);
    gl.useProgram(this.vertexColorProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.vertexPositionTexture);
    gl.uniform1i(this.uVCPositions, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, stateTexture);
    gl.uniform1i(this.uVCState, 1);

    gl.uniform1f(this.uVCGridSize, this.gridResolution);

    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, buffer);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  // ─── Slice Cross-Section ──────────────────────────────────────────

  /**
   * Render a cross-sectional slice of the simulation volume to the internal
   * 128×128 slice framebuffer. Call readSliceInto() afterwards to retrieve
   * the pixel data.
   *
   * @param planePoint  - plane origin in heart-mesh world coordinates
   * @param planeNormal - plane normal in heart-mesh world coordinates
   * @param bboxMin     - heart mesh bounding-box minimum (world)
   * @param bboxRange   - heart mesh bounding-box extent, max − min (world)
   * @param halfSize    - half-width of the rendered slice in world units (default 1.0)
   */
  public renderSlice(
    planePoint: [number, number, number],
    planeNormal: [number, number, number],
    bboxMin: [number, number, number],
    bboxRange: [number, number, number],
    halfSize: number = 1.0,
  ): void {
    const gl = this.gl;
    if (!this.sliceProgram || !this.sliceFramebuffer || !this.pingPongTextures) return;

    const stateTexture = this.pingPongTextures[this.currentIndex];

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sliceFramebuffer);
    gl.viewport(0, 0, 512, 512);
    gl.useProgram(this.sliceProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, stateTexture);
    gl.uniform1i(this.uSliceState, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.labelTexture);
    gl.uniform1i(this.uSliceLabel, 1);

    gl.uniform3f(this.uSlicePlanePoint, planePoint[0], planePoint[1], planePoint[2]);
    gl.uniform3f(this.uSlicePlaneNormal, planeNormal[0], planeNormal[1], planeNormal[2]);
    gl.uniform3f(this.uSliceBboxMin, bboxMin[0], bboxMin[1], bboxMin[2]);
    gl.uniform3f(this.uSliceBboxRange, bboxRange[0], bboxRange[1], bboxRange[2]);
    const padding = this.gridResolution / 16;
    gl.uniform1f(this.uSlicePadding, padding);
    gl.uniform1f(this.uSliceActiveSize, this.gridResolution - 2 * padding);
    gl.uniform1f(this.uSliceGridSize, this.gridResolution);
    gl.uniform1f(this.uSliceHalfSize, halfSize);

    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Restore default framebuffer and viewport
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Read the last renderSlice() output into a pre-allocated RGBA8 buffer.
   * Buffer must be 512×512×4 = 1048576 bytes. Y=0 is the bottom row (WebGL convention).
   */
  public readSliceInto(buffer: Uint8Array): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sliceFramebuffer);
    gl.readPixels(0, 0, 512, 512, gl.RGBA, gl.UNSIGNED_BYTE, buffer);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ─── Cleanup ───────────────────────────────────────────────────────

	  /**
	   * Release all GPU resources. Call when the engine is no longer needed.
	   */
	  dispose(): void {
	    this.stop();

	    const gl = this.gl;

	    if (this.pingPongTextures) {
	      gl.deleteTexture(this.pingPongTextures[0]);
	      gl.deleteTexture(this.pingPongTextures[1]);
	      this.pingPongTextures = null;
	    }

	    if (this.maskTexture) {
	      gl.deleteTexture(this.maskTexture);
	      this.maskTexture = null;
	    }

	    if (this.labelTexture) {
	      gl.deleteTexture(this.labelTexture);
	      this.labelTexture = null;
	    }

	    if (this.pingPongFramebuffers) {
	      gl.deleteFramebuffer(this.pingPongFramebuffers[0]);
	      gl.deleteFramebuffer(this.pingPongFramebuffers[1]);
	      this.pingPongFramebuffers = null;
	    }

	    if (this.testProgram) {
	      gl.deleteProgram(this.testProgram);
	      this.testProgram = null;
	    }

	    if (this.copyProgram) {
	      gl.deleteProgram(this.copyProgram);
	      this.copyProgram = null;
	    }

	    if (this.alievPanfilovProgram) {
	      gl.deleteProgram(this.alievPanfilovProgram);
	      this.alievPanfilovProgram = null;
	    }

	    if (this.vertexColorProgram) {
	      gl.deleteProgram(this.vertexColorProgram);
	      this.vertexColorProgram = null;
	    }

	    if (this.quadVao) {
	      gl.deleteVertexArray(this.quadVao);
	      this.quadVao = null;
	    }

	    if (this.sliceTexture) {
	      gl.deleteTexture(this.sliceTexture);
	      this.sliceTexture = null;
	    }
	    if (this.sliceFramebuffer) {
	      gl.deleteFramebuffer(this.sliceFramebuffer);
	      this.sliceFramebuffer = null;
	    }
	    if (this.sliceProgram) {
	      gl.deleteProgram(this.sliceProgram);
	      this.sliceProgram = null;
	    }

	    if (this.vertexPositionTexture) {
	      gl.deleteTexture(this.vertexPositionTexture);
	      this.vertexPositionTexture = null;
	    }
	    if (this.vertexColorTexture) {
	      gl.deleteTexture(this.vertexColorTexture);
	      this.vertexColorTexture = null;
	    }
	    if (this.vertexColorFramebuffer) {
	      gl.deleteFramebuffer(this.vertexColorFramebuffer);
	      this.vertexColorFramebuffer = null;
	    }
	  }
	}
