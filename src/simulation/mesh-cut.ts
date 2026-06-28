import * as THREE from 'three';
import type { MeshCutMode } from '../types';

/**
 * Derives a THREE.Plane from the slicing plane geometry and the current cut mode.
 *
 * THREE.js clips (removes) geometry where plane.distanceToPoint(v) < 0,
 * i.e. where clipNormal·v + constant < 0.
 *
 * 'front' removes the normal-facing side: clip where n·v > n·p0
 *   → clipNormal = -n, constant = n·p0
 * 'back' removes the opposite side: clip where n·v < n·p0
 *   → clipNormal = n, constant = -n·p0
 */
export function meshCutModeToClippingPlane(
  point: [number, number, number],
  normal: [number, number, number],
  mode: MeshCutMode,
): THREE.Plane | null {
  if (mode === 'none') return null;
  const n = new THREE.Vector3(...normal).normalize();
  const d = n.dot(new THREE.Vector3(...point));
  if (mode === 'front') {
    return new THREE.Plane(n.clone().negate(), d);
  }
  return new THREE.Plane(n.clone(), -d);
}
