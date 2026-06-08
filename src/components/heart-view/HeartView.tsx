/**
 * 3D Heart View Component
 *
 * Slice 6: React Three Fiber canvas with heart.glb + OrbitControls.
 * Slice 7 will add excitation coloring from the simulation volume.
 * Slice 8 will add slicing plane rendering.
 */
import React, { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';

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
  return (
    <div
      style={{
        flex: 1,
        background: '#0a0a1a',
        position: 'relative',
      }}
    >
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
