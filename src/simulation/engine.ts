/**
 * Simulation Engine — WebGL 2.0 GPU Foundation (Slice 2)
 *
 * Manages:
 * - WebGL 2.0 context lifecycle
 * - Ping-pong texture/framebuffer pairs for iterative GPU computation
 * - Shader compilation with clear error reporting
 * - Uniform management pipeline
 * - Frame loop with requestAnimationFrame
 *
 * Slice 3 (Aliev-Panfilov) will extend this with the excitable media model.
 */

import {
  VERTEX_SHADER,
  FRAGMENT_SHADER_TEST,
  FRAGMENT_SHADER_COPY,
} from './shaders';

// Full-screen quad: two triangles forming a screen-covering quad
const QUAD_VERTICES = new Float32Array([
  -1, -1,
   1, -1,
  -1,  1,
   1,  1,
]);

export interface EngineOptions {
  /** Canvas element to render to. */
  canvas: HTMLCanvasElement;
  /** Grid resolution (width = height). Default 128. */
  resolution?: number;
  /** Called each frame with the frame number. Optional. */
  onFrame?: (frame: number) => void;
}

export class SimulationEngine {
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private resolution: number;

  // Ping-pong state
  private pingPongTextures: [WebGLTexture, WebGLTexture] | null = null;
  private pingPongFramebuffers: [WebGLFramebuffer, WebGLFramebuffer] | null = null;
  private currentIndex: 0 | 1 = 0;

  // Shader programs
  private testProgram: WebGLProgram | null = null;
  private copyProgram: WebGLProgram | null = null;

  // Uniform locations (test program)
  private uTime: WebGLUniformLocation | null = null;
  private uResolution: WebGLUniformLocation | null = null;
  private uTexture: WebGLUniformLocation | null = null;
  private uState: WebGLUniformLocation | null = null;

  // Geometry
  private quadVao: WebGLVertexArrayObject | null = null;

  // Frame loop
  private animFrameId: number | null = null;
  private frameCount: number = 0;
  private startTime: number = 0;
  private onFrame: ((frame: number) => void) | undefined;

  constructor(options: EngineOptions) {
    this.canvas = options.canvas;
    this.resolution = options.resolution ?? 128;
    this.onFrame = options.onFrame;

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

    // Check for required extension (3D textures will be needed in Slice 3)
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
    this.createShaderPrograms();
    this.createGeometry();
  }

  /**
   * Create the ping-pong texture pair and their framebuffers.
   * Each texture holds one slice of the 3D state (RGBA8 per voxel layer).
   * For Slice 2 we use them as 2D surfaces; Slice 3 will use 3D textures.
   */
  private createPingPongBuffers(): void {
    const gl = this.gl;
    const res = this.resolution;

    const createTexture = (): WebGLTexture => {
      const tex = gl.createTexture();
      if (!tex) throw new Error('Failed to create WebGL texture');

      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D, 0, gl.RGBA,
        res, res, 0,
        gl.RGBA, gl.UNSIGNED_BYTE, null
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
    // Test program (animated pattern)
    this.testProgram = this.createProgram(VERTEX_SHADER, FRAGMENT_SHADER_TEST);
    if (this.testProgram) {
      this.uTime = this.gl.getUniformLocation(this.testProgram, 'u_time');
      this.uResolution = this.gl.getUniformLocation(this.testProgram, 'u_resolution');
      this.uTexture = this.gl.getUniformLocation(this.testProgram, 'u_texture');
      this.uState = this.gl.getUniformLocation(this.testProgram, 'u_state');
    }

    // Copy program (blit to screen)
    this.copyProgram = this.createProgram(VERTEX_SHADER, FRAGMENT_SHADER_COPY);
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
   * 1. Run the test shader into the write framebuffer (ping-pong)
   * 2. Blit the result to the screen
   * 3. Swap ping-pong buffers
   */
  step(): void {
    const gl = this.gl;
    const { read } = this.currentTextures;
    const writeFb = this.currentFramebuffer;

    // ── Pass 1: Test shader → ping-pong write target ──
    gl.bindFramebuffer(gl.FRAMEBUFFER, writeFb);
    gl.viewport(0, 0, this.resolution, this.resolution);

    if (this.testProgram) {
      gl.useProgram(this.testProgram);

      const elapsed = (performance.now() - this.startTime) / 1000;
      gl.uniform1f(this.uTime, elapsed);
      gl.uniform2f(this.uResolution, this.resolution, this.resolution);
      gl.uniform1f(this.uState, this.currentIndex);

      // Bind previous state texture
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, read);
      gl.uniform1i(this.uTexture, 0);

      gl.bindVertexArray(this.quadVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // ── Pass 2: Blit to screen ──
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

    // Swap for next frame
    this.swap();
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

    if (this.quadVao) {
      gl.deleteVertexArray(this.quadVao);
      this.quadVao = null;
    }
  }
}
