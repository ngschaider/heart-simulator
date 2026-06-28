/**
 * 3D Heart View Component
 *
 * Slice 6: React Three Fiber canvas with VH_M_Heart.glb + OrbitControls.
 * Slice 5: Simulation engine runs on a separate canvas; heart-volume.bin is fetched
 *          on load and the label volume is uploaded to the GPU — waves stay inside tissue.
 * Slice 7: Excitation coloring — vertex colors driven by the simulation projection.
 * Slice 8: Semi-transparent slicing plane with live excitation cross-section texture.
 * Slice 9: Drag-to-translate on the slicing plane; OrbitControls disabled during drag.
 */
import React, { Suspense, useCallback, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { SimulationEngine } from '../../simulation/engine';
import { meshCutModeToClippingPlane } from '../../simulation/mesh-cut';
import { useSimulatorStore } from '../../store';
import { GRID_RESOLUTION, PADDING, ACTIVE_SIZE } from '../../constants/grid';

type BboxInfo = { min: THREE.Vector3; range: THREE.Vector3 };

// Valve and papillary muscle meshes keep a static resting-state color and are excluded
// from the per-frame excitation update to avoid updating geometry that never depolarizes.
function isStaticMesh(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.name.includes('heart_valve') || cur.name.includes('papillary_muscle')) return true;
    cur = cur.parent;
  }
  return false;
}

const SLICE_SIZE = 512;


const VERTEX_LOOKUP_SIZE = 512; // must match engine constant

/**
 * Heart mesh with live excitation coloring.
 *
 * Each frame (every 4 R3F frames ≈ 15 fps) runs a GPU lookup pass in the engine:
 * each mesh vertex's (vx, vy, vz) voxel position is sampled from the simulation
 * atlas and the resulting color is read back and applied to the vertex color attribute.
 * This gives true 3D surface coloring rather than a Z-projection.
 */
function HeartMesh({
  engineRef,
  bboxRef,
}: {
  engineRef: React.RefObject<SimulationEngine | null>;
  bboxRef: React.RefObject<BboxInfo | null>;
}) {
  const { scene } = useGLTF('/VH_M_Heart.glb');

  // Pre-allocated readback buffer — one RGBA8 color per vertex slot
  const vertexColorBuffer = useRef(new Uint8Array(VERTEX_LOOKUP_SIZE * VERTEX_LOOKUP_SIZE * 4));

  // Per-mesh: color attribute + vertex count + offset into the flat lookup buffer
  const meshDataRef = useRef<Array<{ colorAttr: THREE.BufferAttribute; vertexCount: number; offset: number }>>([]);
  // Flat vertex position buffer uploaded to engine once after mesh loads
  const allPositionsRef = useRef<Uint8Array | null>(null);
  const positionsUploadedRef = useRef(false);
  const readFrameRef = useRef(0);

  // Clipping plane — wired to store so the heart mesh is cut in real time
  const meshCutMode = useSimulatorStore((s) => s.meshCutMode);
  const slicingPlane = useSimulatorStore((s) => s.slicingPlane);
  const meshCutModeRef = useRef(meshCutMode);
  const slicingPlaneRef = useRef(slicingPlane);
  useEffect(() => { meshCutModeRef.current = meshCutMode; }, [meshCutMode]);
  useEffect(() => { slicingPlaneRef.current = slicingPlane; }, [slicingPlane]);
  const clippingPlaneRef = useRef(new THREE.Plane());
  const materialsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  React.useMemo(() => {
    const allMeshes: THREE.Mesh[] = [];
    scene.traverse((child) => {
      if (child instanceof THREE.Mesh) allMeshes.push(child);
    });
    if (allMeshes.length === 0) return;

    const combinedBox = new THREE.Box3();
    for (const mesh of allMeshes) {
      mesh.geometry.computeBoundingBox();
      combinedBox.union(mesh.geometry.boundingBox!);
    }
    const rangeX = combinedBox.max.x - combinedBox.min.x || 1;
    const rangeY = combinedBox.max.y - combinedBox.min.y || 1;
    const rangeZ = combinedBox.max.z - combinedBox.min.z || 1;

    bboxRef.current = {
      min: combinedBox.min.clone(),
      range: new THREE.Vector3(rangeX, rangeY, rangeZ),
    };

    // Flat RGBA8 position texture: (vx, vy, vz, 0) per vertex slot
    const allPositions = new Uint8Array(VERTEX_LOOKUP_SIZE * VERTEX_LOOKUP_SIZE * 4);
    const meshDataArray: Array<{ colorAttr: THREE.BufferAttribute; vertexCount: number; offset: number }> = [];
    const allMaterials: THREE.MeshStandardMaterial[] = [];
    let globalOffset = 0;

    for (const mesh of allMeshes) {
      const geo = mesh.geometry;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const count = pos.count;

      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        colors[i * 3] = 0.45; colors[i * 3 + 1] = 0.05; colors[i * 3 + 2] = 0.08;
      }
      const colorAttr = new THREE.BufferAttribute(colors, 3);
      geo.setAttribute('color', colorAttr);
      mesh.material = new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.65, metalness: 0.05, side: THREE.FrontSide,
      });
      allMaterials.push(mesh.material as THREE.MeshStandardMaterial);

      if (isStaticMesh(mesh)) continue;

      const offset = globalOffset;
      for (let i = 0; i < count; i++) {
        const vx = Math.max(0, Math.min(255, Math.round(PADDING + ((pos.getX(i) - combinedBox.min.x) / rangeX) * ACTIVE_SIZE)));
        const vy = Math.max(0, Math.min(255, Math.round(PADDING + ((pos.getY(i) - combinedBox.min.y) / rangeY) * ACTIVE_SIZE)));
        const vz = Math.max(0, Math.min(255, Math.round(PADDING + ((pos.getZ(i) - combinedBox.min.z) / rangeZ) * ACTIVE_SIZE)));
        const slot = (globalOffset + i) * 4;
        allPositions[slot] = vx; allPositions[slot + 1] = vy; allPositions[slot + 2] = vz;
      }
      meshDataArray.push({ colorAttr, vertexCount: count, offset });
      globalOffset += count;
    }

    allPositionsRef.current = allPositions;
    positionsUploadedRef.current = false;
    meshDataRef.current = meshDataArray;
    materialsRef.current = allMaterials;
  }, [scene]);

  // Every 4 R3F frames: run GPU vertex color lookup, apply results to vertex attributes
  useFrame(() => {
    // Clipping plane — every frame so drags feel immediate
    const sp = slicingPlaneRef.current;
    const mats = materialsRef.current;
    if (mats.length > 0) {
      const derived = meshCutModeToClippingPlane(sp.point, sp.normal, meshCutModeRef.current);
      if (derived !== null) clippingPlaneRef.current.copy(derived);
      for (const mat of mats) {
        const hasClip = mat.clippingPlanes !== null && mat.clippingPlanes.length > 0;
        if (derived !== null && !hasClip) mat.clippingPlanes = [clippingPlaneRef.current];
        else if (derived === null && hasClip) mat.clippingPlanes = [];
      }
    }

    readFrameRef.current++;
    if (readFrameRef.current % 4 !== 0) return;

    const eng = engineRef.current;
    const meshData = meshDataRef.current;
    if (!eng || meshData.length === 0) return;
    if (!eng.isRunning) return;

    // Upload vertex positions once after both engine and mesh are ready
    if (!positionsUploadedRef.current && allPositionsRef.current) {
      eng.setVertexPositions(allPositionsRef.current);
      positionsUploadedRef.current = true;
    }

    eng.renderVertexColorsInto(vertexColorBuffer.current);
    const buf = vertexColorBuffer.current;

    for (const { colorAttr, vertexCount, offset } of meshData) {
      for (let i = 0; i < vertexCount; i++) {
        const idx = (offset + i) * 4;
        colorAttr.setXYZ(i, buf[idx] / 255, buf[idx + 1] / 255, buf[idx + 2] / 255);
      }
      colorAttr.needsUpdate = true;
    }
  });

  return <primitive object={scene} />;
}

// Compute the intersection of all mesh triangles with the given slice plane.
// Returns canvas-pixel [x1,y1,x2,y2] line segments matching the GPU slice orientation:
// x = t1 axis (left→right), y = t2 axis flipped (top→bottom) to match canvas coords.
// Geometry positions are used directly as world positions (no matrixWorld applied)
// to match the same convention used by HeartMesh for bbox/voxel mapping.
function computeMeshSliceLines(
  scene: THREE.Object3D,
  point: [number, number, number],
  normal: [number, number, number],
  halfSize: number,
  canvasSize: number,
): Array<[number, number, number, number]> {
  const n = new THREE.Vector3(...normal).normalize();
  // Match shader buildTangents: t1 = cross(ref, n), t2 = cross(n, t1)
  const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const t1 = new THREE.Vector3().crossVectors(ref, n).normalize();
  const t2 = new THREE.Vector3().crossVectors(n, t1);

  const ppx = point[0], ppy = point[1], ppz = point[2];
  const t1x = t1.x, t1y = t1.y, t1z = t1.z;
  const t2x = t2.x, t2y = t2.y, t2z = t2.z;
  // Plane: n·(p - planePoint) = 0 → n·p = d
  const planeD = n.x * ppx + n.y * ppy + n.z * ppz;
  const nx = n.x, ny = n.y, nz = n.z;

  const lines: Array<[number, number, number, number]> = [];
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const ip = new THREE.Vector3();

  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const geo = child.geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const idx = geo.index;
    const count = idx ? idx.count : pos.count;

    for (let i = 0; i < count; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;

      va.fromBufferAttribute(pos, i0);
      vb.fromBufferAttribute(pos, i1);
      vc.fromBufferAttribute(pos, i2);

      const da = nx * va.x + ny * va.y + nz * va.z - planeD;
      const db = nx * vb.x + ny * vb.y + nz * vb.z - planeD;
      const dc = nx * vc.x + ny * vc.y + nz * vc.z - planeD;
      const sa = da >= 0, sb = db >= 0, sc = dc >= 0;
      if (sa === sb && sb === sc) continue;

      let p0x = 0, p0y = 0, p1x = 0, p1y = 0, found = 0;

      if (sa !== sb) {
        const t = da / (da - db);
        ip.lerpVectors(va, vb, t);
        const dx = ip.x - ppx, dy = ip.y - ppy, dz = ip.z - ppz;
        const cx = (dx * t1x + dy * t1y + dz * t1z) / halfSize;
        const cy = (dx * t2x + dy * t2y + dz * t2z) / halfSize;
        const px = (cx + 1) * 0.5 * canvasSize;
        const py = (1 - cy) * 0.5 * canvasSize;
        if (found++ === 0) { p0x = px; p0y = py; } else { p1x = px; p1y = py; }
      }
      if (sb !== sc) {
        const t = db / (db - dc);
        ip.lerpVectors(vb, vc, t);
        const dx = ip.x - ppx, dy = ip.y - ppy, dz = ip.z - ppz;
        const cx = (dx * t1x + dy * t1y + dz * t1z) / halfSize;
        const cy = (dx * t2x + dy * t2y + dz * t2z) / halfSize;
        const px = (cx + 1) * 0.5 * canvasSize;
        const py = (1 - cy) * 0.5 * canvasSize;
        if (found++ === 0) { p0x = px; p0y = py; } else { p1x = px; p1y = py; }
      }
      if (sa !== sc && found < 2) {
        const t = da / (da - dc);
        ip.lerpVectors(va, vc, t);
        const dx = ip.x - ppx, dy = ip.y - ppy, dz = ip.z - ppz;
        const cx = (dx * t1x + dy * t1y + dz * t1z) / halfSize;
        const cy = (dx * t2x + dy * t2y + dz * t2z) / halfSize;
        const px = (cx + 1) * 0.5 * canvasSize;
        const py = (1 - cy) * 0.5 * canvasSize;
        if (found++ === 0) { p0x = px; p0y = py; } else { p1x = px; p1y = py; }
      }

      if (found >= 2) lines.push([p0x, p0y, p1x, p1y]);
    }
  });

  return lines;
}

const SLICE_HALF_SIZE = 1.0; // matches renderSlice() default halfSize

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
  const { scene: meshScene } = useGLTF('/VH_M_Heart.glb');
  const slicingPlane = useSimulatorStore((s) => s.slicingPlane);
  const setSlicingPlane = useSimulatorStore((s) => s.setSlicingPlane);
  const { camera, gl } = useThree();

  const sliceBuffer = useRef(new Uint8Array(SLICE_SIZE * SLICE_SIZE * 4));
  const frameRef = useRef(0);
  const meshLinesRef = useRef<Array<[number, number, number, number]>>([]);
  const lastSlicePlaneRef = useRef<{ point: [number, number, number]; normal: [number, number, number] } | null>(null);

  // Keep a ref to the latest slicingPlane so drag callbacks don't go stale
  const slicingPlaneRef = useRef(slicingPlane);
  useEffect(() => { slicingPlaneRef.current = slicingPlane; }, [slicingPlane]);

  const isDraggingRef = useRef(false);
  const dragStartWorldRef = useRef(new THREE.Vector3());
  const planeStartPointRef = useRef<[number, number, number]>([0, 0, 0]);
  const helperPlaneRef = useRef(new THREE.Plane());

  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = SLICE_SIZE;
    c.height = SLICE_SIZE;
    return c;
  }, []);

  // Separate canvas for SliceView — never touched by WebGL so drawImage always
  // reads the latest putImageData pixels (some GPU paths discard the CPU-side
  // buffer of the texture-source canvas after texImage2D upload).
  const displayCanvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = SLICE_SIZE;
    c.height = SLICE_SIZE;
    return c;
  }, []);

  // Expose the display canvas (not the texture canvas) to the sibling SliceView
  if (sliceCanvasRef) sliceCanvasRef.current = displayCanvas;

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
    const imageData = ctx.createImageData(SLICE_SIZE, SLICE_SIZE);
    // Flip Y: WebGL y=0 is bottom, canvas y=0 is top
    for (let y = 0; y < SLICE_SIZE; y++) {
      for (let x = 0; x < SLICE_SIZE; x++) {
        const src = ((SLICE_SIZE - 1 - y) * SLICE_SIZE + x) * 4;
        const dst = (y * SLICE_SIZE + x) * 4;
        imageData.data[dst] = sliceBuffer.current[src];
        imageData.data[dst + 1] = sliceBuffer.current[src + 1];
        imageData.data[dst + 2] = sliceBuffer.current[src + 2];
        imageData.data[dst + 3] = sliceBuffer.current[src + 3];
      }
    }
    ctx.putImageData(imageData, 0, 0);

    // Recompute mesh outline only when the slice plane moves
    const lp = lastSlicePlaneRef.current;
    const planeChanged = !lp ||
      lp.point[0] !== slicingPlane.point[0] || lp.point[1] !== slicingPlane.point[1] || lp.point[2] !== slicingPlane.point[2] ||
      lp.normal[0] !== slicingPlane.normal[0] || lp.normal[1] !== slicingPlane.normal[1] || lp.normal[2] !== slicingPlane.normal[2];

    if (planeChanged) {
      meshLinesRef.current = computeMeshSliceLines(meshScene, slicingPlane.point, slicingPlane.normal, SLICE_HALF_SIZE, SLICE_SIZE);
      lastSlicePlaneRef.current = { point: [...slicingPlane.point] as [number, number, number], normal: [...slicingPlane.normal] as [number, number, number] };
    }

    // Draw mesh slice outlines over the voxel-based chamber coloring
    if (meshLinesRef.current.length > 0) {
      ctx.strokeStyle = 'rgba(255, 220, 180, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of meshLinesRef.current) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
    }

    texture.needsUpdate = true;

    // Mirror the composited frame to the display canvas (SliceView reads from
    // this canvas). Written via putImageData so it's never a WebGL texture
    // source and the CPU pixel buffer is always current for drawImage reads.
    const displayCtx = displayCanvas.getContext('2d');
    if (displayCtx) {
      displayCtx.putImageData(imageData, 0, 0);
      if (meshLinesRef.current.length > 0) {
        displayCtx.strokeStyle = 'rgba(255, 220, 180, 0.75)';
        displayCtx.lineWidth = 1.5;
        displayCtx.beginPath();
        for (const [x1, y1, x2, y2] of meshLinesRef.current) {
          displayCtx.moveTo(x1, y1);
          displayCtx.lineTo(x2, y2);
        }
        displayCtx.stroke();
      }
    }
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
 * Centers the OrbitControls target and camera on the mesh bounding box once on load.
 * Runs each frame until both bbox and controls are ready, then sets up once and stops.
 */
function CameraRig({
  bboxRef,
  orbitRef,
}: {
  bboxRef: React.RefObject<BboxInfo | null>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  orbitRef: React.RefObject<any>;
}) {
  const { camera } = useThree();
  const doneRef = useRef(false);

  useFrame(() => {
    if (doneRef.current) return;
    const bbox = bboxRef.current;
    const controls = orbitRef.current;
    if (!bbox || !controls) return;

    const cx = bbox.min.x + bbox.range.x / 2;
    const cy = bbox.min.y + bbox.range.y / 2;
    const cz = bbox.min.z + bbox.range.z / 2;

    controls.target.set(cx, cy, cz);
    camera.position.set(cx, cy, cz + 2.2);
    controls.update();

    doneRef.current = true;
  });

  return null;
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

  // Initialize simulation engine + fetch precomputed label volume
  useEffect(() => {
    const canvas = simCanvasRef.current;
    if (!canvas) return;

    canvas.width = GRID_RESOLUTION;
    canvas.height = GRID_RESOLUTION;

    const eng = new SimulationEngine({ canvas, resolution: GRID_RESOLUTION });
    engineRef.current = eng;
    eng.start();

    fetch('/heart-volume.bin')
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        if (engineRef.current) engineRef.current.setLabelVolume(new Uint8Array(buf));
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
      {/* Hidden WebGL canvas — engine render target, not displayed */}
      <canvas ref={simCanvasRef} style={{ display: 'none' }} />

      <Canvas
        camera={{ position: [0, 0, 2.2], fov: 50, near: 0.01, far: 100 }}
        gl={{ antialias: true }}
        style={{ width: '100%', height: '100%' }}
        onCreated={({ gl }) => { gl.localClippingEnabled = true; }}
      >
        <directionalLight position={[4, 8, 6]} intensity={2.2} color="#fff8f0" />
        <directionalLight position={[-3, -4, -5]} intensity={0.7} color="#aabbee" />
        <ambientLight intensity={0.55} />
        <pointLight position={[0, 0, -3]} intensity={0.6} color="#ff6688" />

        <Suspense fallback={null}>
          <HeartMesh engineRef={engineRef} bboxRef={bboxRef} />
          <SlicingPlane engineRef={engineRef} bboxRef={bboxRef} sliceCanvasRef={sliceCanvasRef} orbitRef={orbitRef} />
        </Suspense>

        <CameraRig bboxRef={bboxRef} orbitRef={orbitRef} />
        <OrbitControls ref={orbitRef} enablePan={false} enableZoom enableRotate minDistance={0.5} maxDistance={8} />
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
        3D Heart View — drag to rotate · right-drag plane to slice · scroll to zoom
      </div>
    </div>
  );
};
