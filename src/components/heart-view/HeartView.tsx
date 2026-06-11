/**
 * 3D Heart View Component
 *
 * Slice 6: React Three Fiber canvas with heart.glb + OrbitControls.
 * Slice 5: Simulation engine runs on a separate canvas; heart.glb is voxelized
 *          on load and the mask is uploaded to the GPU — waves stay inside tissue.
 * Slice 7: Excitation coloring — vertex colors driven by the simulation projection.
 * Slice 8: Semi-transparent slicing plane with live excitation cross-section texture.
 * Slice 9: Drag-to-translate on the slicing plane; OrbitControls disabled during drag.
 */
import React, { Suspense, useCallback, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SimulationEngine } from '../../simulation/engine';
import { voxelizeGeometry } from '../../simulation/voxelize';
import { useSimulatorStore } from '../../store';

type BboxInfo = { min: THREE.Vector3; range: THREE.Vector3 };

const GRID_SIZE = 128;
const PADDING = 8;
const ACTIVE_SIZE = GRID_SIZE - 2 * PADDING; // 112

// Conduction structures in voxel space — same coordinate system as PREDEFINED_BLOCK_REGIONS.
// SA node position matches the shader's hardcoded stimulation site.
const CONDUCTION_STRUCTURES = [
  { id: 'sa-node',      voxel: [64, 80, 64] as [number, number, number], color: '#ffdd00', emissive: '#ffaa00', size: 0.028, label: 'SA' },
  { id: 'av-node',      voxel: [64, 58, 64] as [number, number, number], color: '#ff8800', emissive: '#ff4400', size: 0.024, label: 'AV' },
  { id: 'left-bundle',  voxel: [48, 44, 58] as [number, number, number], color: '#00ccff', emissive: '#0088ff', size: 0.020, label: 'LBB' },
  { id: 'right-bundle', voxel: [76, 44, 68] as [number, number, number], color: '#00ffcc', emissive: '#00bbaa', size: 0.020, label: 'RBB' },
] as const;

/**
 * Heart mesh with live excitation coloring.
 *
 * Each frame (every 4 R3F frames ≈ 15 fps) reads the 128×128 max-intensity
 * Z-projection from the simulation canvas (65 KB, RGBA8) and maps each mesh
 * vertex's (x, y) voxel column to the projection pixel color.
 */
function HeartMesh({
  engineRef,
  bboxRef,
}: {
  engineRef: React.RefObject<SimulationEngine | null>;
  bboxRef: React.RefObject<BboxInfo | null>;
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

    // Publish bbox so SlicingPlane can convert world→voxel coords
    bboxRef.current = {
      min: bbox.min.clone(),
      range: new THREE.Vector3(rangeX, rangeY, bbox.max.z - bbox.min.z),
    };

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

    // Initialize vertex colors to resting-state crimson (matches projection shader)
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = 0.45;
      colors[i * 3 + 1] = 0.05;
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

/**
 * Slicing plane with a live excitation cross-section texture.
 *
 * Every 4 R3F frames: calls engine.renderSlice() to run the GPU slice shader,
 * reads back the 128×128 RGBA result, flips Y for canvas convention, and
 * uploads to a CanvasTexture displayed on a semi-transparent PlaneGeometry.
 * The same canvas is exposed via sliceCanvasRef so SliceView can mirror it.
 */
function SlicingPlane({
  engineRef,
  bboxRef,
  sliceCanvasRef,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  orbitRef,
}: {
  engineRef: React.RefObject<SimulationEngine | null>;
  bboxRef: React.RefObject<BboxInfo | null>;
  sliceCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  orbitRef?: React.RefObject<any>;
}) {
  const slicingPlane = useSimulatorStore((s) => s.slicingPlane);
  const setSlicingPlane = useSimulatorStore((s) => s.setSlicingPlane);
  const { camera, gl } = useThree();

  const sliceBuffer = useRef(new Uint8Array(128 * 128 * 4));
  const frameRef = useRef(0);

  // Keep a ref to the latest slicingPlane so drag callbacks don't go stale
  const slicingPlaneRef = useRef(slicingPlane);
  useEffect(() => { slicingPlaneRef.current = slicingPlane; }, [slicingPlane]);

  const isDraggingRef = useRef(false);
  const dragStartWorldRef = useRef(new THREE.Vector3());
  const planeStartPointRef = useRef<[number, number, number]>([0, 0, 0]);
  const helperPlaneRef = useRef(new THREE.Plane());

  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    return c;
  }, []);

  // Expose the slice canvas to the sibling SliceView
  if (sliceCanvasRef) sliceCanvasRef.current = canvas;

  const texture = useMemo(() => new THREE.CanvasTexture(canvas), [canvas]);

  // Quaternion that rotates the default Z-facing plane to match the slice normal
  const quaternion = useMemo(() => {
    const n = new THREE.Vector3(...slicingPlane.normal);
    if (n.lengthSq() < 0.001) return new THREE.Quaternion();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.normalize());
  }, [slicingPlane.normal]);

  useFrame(() => {
    frameRef.current++;
    if (frameRef.current % 4 !== 0) return;

    const eng = engineRef.current;
    const bbox = bboxRef.current;
    if (!eng || !bbox) return;

    const { point, normal } = slicingPlane;
    eng.renderSlice(
      point,
      normal,
      [bbox.min.x, bbox.min.y, bbox.min.z],
      [bbox.range.x, bbox.range.y, bbox.range.z],
    );
    eng.readSliceInto(sliceBuffer.current);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const imageData = ctx.createImageData(128, 128);
    // Flip Y: WebGL y=0 is bottom, canvas y=0 is top
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const src = ((127 - y) * 128 + x) * 4;
        const dst = (y * 128 + x) * 4;
        imageData.data[dst] = sliceBuffer.current[src];
        imageData.data[dst + 1] = sliceBuffer.current[src + 1];
        imageData.data[dst + 2] = sliceBuffer.current[src + 2];
        imageData.data[dst + 3] = sliceBuffer.current[src + 3];
      }
    }
    ctx.putImageData(imageData, 0, 0);
    texture.needsUpdate = true;
  });

  // Right-click drag-to-translate: move the plane along its normal when the user right-drags it.
  // Left-click falls through to OrbitControls so the user can still orbit the heart.
  // A camera-facing helper plane converts screen-space mouse movement to 3D world displacement,
  // projected onto the slice normal.
  const handlePointerDown = useCallback((e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 2) return; // Only right mouse button
    e.stopPropagation();
    isDraggingRef.current = true;
    dragStartWorldRef.current.copy(e.point);
    planeStartPointRef.current = [...slicingPlaneRef.current.point] as [number, number, number];

    // Camera-facing helper plane anchored at the pick point
    const camDir = camera.getWorldDirection(new THREE.Vector3());
    helperPlaneRef.current.setFromNormalAndCoplanarPoint(camDir, e.point);

    gl.domElement.style.cursor = 'grabbing';
    if (orbitRef?.current) orbitRef.current.enabled = false;

    const raycaster = new THREE.Raycaster();

    const onMove = (ev: PointerEvent) => {
      const rect = gl.domElement.getBoundingClientRect();
      const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(new THREE.Vector2(nx, ny), camera);

      const hit = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(helperPlaneRef.current, hit)) {
        const delta = hit.clone().sub(dragStartWorldRef.current);
        const n = new THREE.Vector3(...slicingPlaneRef.current.normal);
        const dist = delta.dot(n);
        setSlicingPlane({
          point: [
            planeStartPointRef.current[0] + dist * n.x,
            planeStartPointRef.current[1] + dist * n.y,
            planeStartPointRef.current[2] + dist * n.z,
          ],
        });
      }
    };

    const onUp = () => {
      isDraggingRef.current = false;
      gl.domElement.style.cursor = '';
      if (orbitRef?.current) orbitRef.current.enabled = true;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [camera, gl, setSlicingPlane, orbitRef]);

  const handlePointerEnter = useCallback(() => {
    if (!isDraggingRef.current) gl.domElement.style.cursor = 'grab';
  }, [gl]);

  const handlePointerLeave = useCallback(() => {
    if (!isDraggingRef.current) gl.domElement.style.cursor = '';
  }, [gl]);

  const handleContextMenu = useCallback((e: ThreeEvent<MouseEvent>) => {
    e.nativeEvent.preventDefault();
  }, []);

  return (
    <mesh
      position={slicingPlane.point}
      quaternion={quaternion}
      onPointerDown={handlePointerDown}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onContextMenu={handleContextMenu}
    >
      <planeGeometry args={[2.0, 2.0]} />
      <meshBasicMaterial
        map={texture}
        transparent
        side={THREE.DoubleSide}
        depthWrite={false}
      />
    </mesh>
  );
}

/**
 * Renders small colored sphere markers for SA node, AV node, and bundle branches.
 * Positions are computed from voxel coords using the same bbox as HeartMesh.
 */
function ConductionStructures({ bboxRef }: { bboxRef: React.RefObject<BboxInfo | null> }) {
  const meshRefs = useRef<(THREE.Mesh | null)[]>(new Array(CONDUCTION_STRUCTURES.length).fill(null));

  useFrame(() => {
    const bbox = bboxRef.current;
    if (!bbox) return;
    CONDUCTION_STRUCTURES.forEach(({ voxel }, i) => {
      const mesh = meshRefs.current[i];
      if (!mesh) return;
      mesh.position.set(
        bbox.min.x + ((voxel[0] - PADDING) / ACTIVE_SIZE) * bbox.range.x,
        bbox.min.y + ((voxel[1] - PADDING) / ACTIVE_SIZE) * bbox.range.y,
        bbox.min.z + ((voxel[2] - PADDING) / ACTIVE_SIZE) * bbox.range.z,
      );
      mesh.visible = true;
    });
  });

  return (
    <>
      {CONDUCTION_STRUCTURES.map(({ id, color, emissive, size }, i) => (
        <mesh key={id} ref={(el) => { meshRefs.current[i] = el; }} visible={false}>
          <sphereGeometry args={[size, 12, 8]} />
          <meshStandardMaterial color={color} emissive={emissive} emissiveIntensity={0.7} roughness={0.3} metalness={0.1} />
        </mesh>
      ))}
    </>
  );
}

export const HeartView: React.FC<{ sliceCanvasRef?: React.RefObject<HTMLCanvasElement | null> }> = ({
  sliceCanvasRef,
}) => {
  const simCanvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<SimulationEngine | null>(null);
  const bboxRef = useRef<BboxInfo | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const orbitRef = useRef<any>(null);

  const conductionVelocity = useSimulatorStore((s) => s.simulationParams.conductionVelocity);
  const refractoryPeriod = useSimulatorStore((s) => s.simulationParams.refractoryPeriod);
  const heartRate = useSimulatorStore((s) => s.simulationParams.heartRate);
  const isRunning = useSimulatorStore((s) => s.isRunning);
  const blockRegions = useSimulatorStore((s) => s.blockRegions);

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

  // Forward block region changes to the simulation engine
  useEffect(() => {
    engineRef.current?.setBlockRegions(blockRegions);
  }, [blockRegions]);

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
        <directionalLight position={[4, 8, 6]} intensity={2.2} color="#fff8f0" />
        <directionalLight position={[-3, -4, -5]} intensity={0.7} color="#aabbee" />
        <ambientLight intensity={0.55} />
        <pointLight position={[0, 0, -3]} intensity={0.6} color="#ff6688" />

        <Suspense fallback={null}>
          <HeartMesh engineRef={engineRef} bboxRef={bboxRef} />
          <ConductionStructures bboxRef={bboxRef} />
          <SlicingPlane engineRef={engineRef} bboxRef={bboxRef} sliceCanvasRef={sliceCanvasRef} orbitRef={orbitRef} />
        </Suspense>

        <OrbitControls ref={orbitRef} enablePan enableZoom enableRotate minDistance={0.5} maxDistance={8} />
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
        3D Heart View — drag heart to rotate · right-drag plane to slice · scroll to zoom
      </div>
    </div>
  );
};
