/**
 * 3D Heart View Component
 *
 * Slice 6: React Three Fiber canvas with heart.glb + OrbitControls.
 * Slice 5: Simulation engine runs on a separate canvas; heart.glb is voxelized
 *          on load and the mask is uploaded to the GPU — waves stay inside tissue.
 * Slice 7: Excitation coloring — vertex colors driven by the simulation projection.
 * Slice 8 will add slicing plane rendering.
 */
import React, { Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SimulationEngine } from '../../simulation/engine';
import { voxelizeGeometry } from '../../simulation/voxelize';
import { useSimulatorStore } from '../../store';

const GRID_SIZE = 128;
const PADDING = 8;
const ACTIVE_SIZE = GRID_SIZE - 2 * PADDING; // 112

/**
 * Heart mesh with live excitation coloring.
 *
 * Each frame (every 4 R3F frames ≈ 15 fps) reads the 128×128 max-intensity
 * Z-projection from the simulation canvas (65 KB, RGBA8) and maps each mesh
 * vertex's (x, y) voxel column to the projection pixel color.
 */
function HeartMesh({
  engineRef,
}: {
  engineRef: React.RefObject<SimulationEngine | null>;
}) {
  const { scene } = useGLTF('/heart.glb');

  // Pre-allocated readback buffer — 128×128×4 bytes, reused every frame
  const projBuffer = useRef(new Uint8Array(GRID_SIZE * GRID_SIZE * 4));

  // Flat [vx, vy] pairs per vertex (Uint8 is enough: values in [0, 127])
  const vertexCoordsRef = useRef<Uint8Array | null>(null);
  const colorAttrRef = useRef<THREE.BufferAttribute | null>(null);
  const readFrameRef = useRef(0);

  // Prepare geometry: compute per-vertex voxel XY coords, add color attribute
  React.useMemo(() => {
    let firstMesh: THREE.Mesh | null = null;
    scene.traverse((child) => {
      if (!firstMesh && child instanceof THREE.Mesh) firstMesh = child;
    });
    if (!firstMesh) return;

    const mesh = firstMesh as THREE.Mesh;
    const geo = mesh.geometry;
    geo.computeBoundingBox();
    const bbox = geo.boundingBox!;
    const rangeX = bbox.max.x - bbox.min.x || 1;
    const rangeY = bbox.max.y - bbox.min.y || 1;

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const count = pos.count;

    // Map each vertex to its projection pixel (x=vx, y=vy in voxel space)
    const coords = new Uint8Array(count * 2);
    for (let i = 0; i < count; i++) {
      const vx = Math.round(PADDING + ((pos.getX(i) - bbox.min.x) / rangeX) * ACTIVE_SIZE);
      const vy = Math.round(PADDING + ((pos.getY(i) - bbox.min.y) / rangeY) * ACTIVE_SIZE);
      coords[i * 2] = Math.max(0, Math.min(GRID_SIZE - 1, vx));
      coords[i * 2 + 1] = Math.max(0, Math.min(GRID_SIZE - 1, vy));
    }
    vertexCoordsRef.current = coords;

    // Initialize vertex colors to resting-state blue
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = 0.02;
      colors[i * 3 + 1] = 0.02;
      colors[i * 3 + 2] = 0.08;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    colorAttrRef.current = geo.attributes.color as THREE.BufferAttribute;

    mesh.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.65,
      metalness: 0.05,
      side: THREE.FrontSide,
    });
  }, [scene]);

  // Every 4 R3F frames: read projection, update vertex colors
  useFrame(() => {
    readFrameRef.current++;
    if (readFrameRef.current % 4 !== 0) return;

    const eng = engineRef.current;
    const coords = vertexCoordsRef.current;
    const colorAttr = colorAttrRef.current;
    if (!eng || !coords || !colorAttr) return;

    eng.readProjectionInto(projBuffer.current);
    const proj = projBuffer.current;
    const n = coords.length / 2;

    for (let i = 0; i < n; i++) {
      const idx = (coords[i * 2 + 1] * GRID_SIZE + coords[i * 2]) * 4;
      colorAttr.setXYZ(i, proj[idx] / 255, proj[idx + 1] / 255, proj[idx + 2] / 255);
    }
    colorAttr.needsUpdate = true;
  });

  return <primitive object={scene} />;
}

export const HeartView: React.FC = () => {
  const simCanvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<SimulationEngine | null>(null);

  const conductionVelocity = useSimulatorStore((s) => s.simulationParams.conductionVelocity);
  const refractoryPeriod = useSimulatorStore((s) => s.simulationParams.refractoryPeriod);
  const heartRate = useSimulatorStore((s) => s.simulationParams.heartRate);
  const isRunning = useSimulatorStore((s) => s.isRunning);

  // Initialize simulation engine + voxelize heart mesh
  useEffect(() => {
    const canvas = simCanvasRef.current;
    if (!canvas) return;

    canvas.width = 128;
    canvas.height = 128;

    const eng = new SimulationEngine({ canvas });
    engineRef.current = eng;
    eng.start();

    const loader = new GLTFLoader();
    loader.load('/heart.glb', (gltf) => {
      let geo: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((child) => {
        if (!geo && child instanceof THREE.Mesh) geo = child.geometry;
      });
      if (geo && engineRef.current) {
        engineRef.current.setMask(voxelizeGeometry(geo));
      }
    });

    return () => {
      eng.dispose();
      engineRef.current = null;
    };
  }, []);

  // Forward control panel parameter changes to the simulation engine
  useEffect(() => {
    engineRef.current?.setUniforms({ conductionVelocity, refractoryPeriod, heartRate });
  }, [conductionVelocity, refractoryPeriod, heartRate]);

  // Pause / resume in sync with the store's isRunning flag
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (isRunning && !eng.isRunning) eng.start();
    else if (!isRunning && eng.isRunning) eng.stop();
  }, [isRunning]);

  return (
    <div style={{ flex: 1, background: '#0a0a1a', position: 'relative' }}>
      {/* Simulation projection overlay — max-intensity Z-projection debug view */}
      <canvas
        ref={simCanvasRef}
        style={{
          position: 'absolute',
          bottom: 8,
          right: 8,
          width: 200,
          height: 200,
          zIndex: 10,
          border: '1px solid #2a2a4a',
          imageRendering: 'pixelated',
          opacity: 0.92,
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: 212,
          right: 8,
          fontSize: '0.6rem',
          color: '#444',
          fontFamily: 'monospace',
          pointerEvents: 'none',
          userSelect: 'none',
          zIndex: 10,
        }}
      >
        simulation projection
      </div>

      <Canvas
        camera={{ position: [0, 0, 2.2], fov: 50, near: 0.01, far: 100 }}
        gl={{ antialias: true }}
        style={{ width: '100%', height: '100%' }}
      >
        <directionalLight position={[4, 8, 6]} intensity={1.2} color="#fff8f0" />
        <directionalLight position={[-3, -4, -5]} intensity={0.35} color="#6688cc" />
        <ambientLight intensity={0.25} />
        <pointLight position={[0, 0, -3]} intensity={0.4} color="#ff6688" />

        <Suspense fallback={null}>
          <HeartMesh engineRef={engineRef} />
        </Suspense>

        <OrbitControls enablePan enableZoom enableRotate minDistance={0.5} maxDistance={8} />
      </Canvas>

      <div
        style={{
          position: 'absolute',
          top: 8,
          left: 8,
          fontSize: '0.7rem',
          color: '#555',
          fontFamily: 'monospace',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      >
        3D Heart View — drag to rotate · scroll to zoom
      </div>
    </div>
  );
};
