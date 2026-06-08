/**
 * 3D Heart View Component
 *
 * Slice 6: React Three Fiber canvas with heart.glb + OrbitControls.
 * Slice 5: Simulation engine runs on a separate canvas; heart.glb is voxelized
 *          on load and the mask is uploaded to the GPU — waves stay inside tissue.
 * Slice 7 will add excitation coloring from the simulation volume.
 * Slice 8 will add slicing plane rendering.
 */
import React, { Suspense, useEffect, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SimulationEngine } from '../../simulation/engine';
import { voxelizeGeometry } from '../../simulation/voxelize';
import { useSimulatorStore } from '../../store';

function HeartMesh() {
  const { scene } = useGLTF('/heart.glb');

  // Apply a neutral anatomical material — the generated GLB has no materials
  React.useMemo(() => {
    scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.material = new THREE.MeshStandardMaterial({
          color: '#c0392b',
          roughness: 0.65,
          metalness: 0.05,
          side: THREE.FrontSide,
        });
      }
    });
  }, [scene]);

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

    // Simulation runs at 128×128 (one output pixel per voxel column)
    canvas.width = 128;
    canvas.height = 128;

    const eng = new SimulationEngine({ canvas });
    engineRef.current = eng;
    eng.start();

    // Load heart.glb (served from browser cache after R3F preloads it),
    // voxelize into a 128³ mask, and upload to the GPU.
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
    <div
      style={{
        flex: 1,
        background: '#0a0a1a',
        position: 'relative',
      }}
    >
      {/* Simulation projection overlay — max-intensity projection of the masked AP volume */}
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
        {/* Key light — warm from upper right */}
        <directionalLight position={[4, 8, 6]} intensity={1.2} color="#fff8f0" />
        {/* Fill light — cool blue-purple from lower left */}
        <directionalLight position={[-3, -4, -5]} intensity={0.35} color="#6688cc" />
        {/* Ambient — prevents pitch-black shadows */}
        <ambientLight intensity={0.25} />
        {/* Rim light — subtle pink from behind */}
        <pointLight position={[0, 0, -3]} intensity={0.4} color="#ff6688" />

        <Suspense fallback={null}>
          <HeartMesh />
        </Suspense>

        <OrbitControls
          enablePan
          enableZoom
          enableRotate
          minDistance={0.5}
          maxDistance={8}
        />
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
