/**
 * Voxelize a THREE.BufferGeometry into a 3D binary occupancy mask.
 *
 * Algorithm: Z-ray casting. For each (x, y) column in the voxel grid, find
 * all triangle intersections along the Z axis, sort them, and fill voxels
 * between consecutive pairs (even-odd rule). This handles closed meshes
 * correctly and runs in O(triangles × average_footprint) time.
 *
 * Returns a flat Uint8Array indexed as: mask[x + y*gridSize + z*gridSize²]
 * where 1 = inside heart tissue, 0 = outside.
 */
import * as THREE from 'three';

export function voxelizeGeometry(
  geometry: THREE.BufferGeometry,
  gridSize: number = 128,
): Uint8Array {
  geometry.computeBoundingBox();
  const bbox = geometry.boundingBox!;

  // Leave padding voxels on each side so the mesh never touches the grid edge.
  const padding = 8;
  const activeSize = gridSize - 2 * padding;

  const rangeX = bbox.max.x - bbox.min.x || 1;
  const rangeY = bbox.max.y - bbox.min.y || 1;
  const rangeZ = bbox.max.z - bbox.min.z || 1;

  const toVX = (mx: number) => padding + ((mx - bbox.min.x) / rangeX) * activeSize;
  const toVY = (my: number) => padding + ((my - bbox.min.y) / rangeY) * activeSize;
  const toVZ = (mz: number) => padding + ((mz - bbox.min.z) / rangeZ) * activeSize;

  const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
  const index = geometry.index;
  const triCount = index ? index.count / 3 : positions.count / 3;

  // intersections[ix + iy*gridSize] = sorted list of Z voxel intersections
  const intersections: number[][] = new Array(gridSize * gridSize);

  for (let tri = 0; tri < triCount; tri++) {
    const i0 = index ? index.getX(tri * 3 + 0) : tri * 3 + 0;
    const i1 = index ? index.getX(tri * 3 + 1) : tri * 3 + 1;
    const i2 = index ? index.getX(tri * 3 + 2) : tri * 3 + 2;

    const vAx = toVX(positions.getX(i0));
    const vAy = toVY(positions.getY(i0));
    const vAz = toVZ(positions.getZ(i0));
    const vBx = toVX(positions.getX(i1));
    const vBy = toVY(positions.getY(i1));
    const vBz = toVZ(positions.getZ(i1));
    const vCx = toVX(positions.getX(i2));
    const vCy = toVY(positions.getY(i2));
    const vCz = toVZ(positions.getZ(i2));

    const minIx = Math.max(0, Math.floor(Math.min(vAx, vBx, vCx)));
    const maxIx = Math.min(gridSize - 1, Math.ceil(Math.max(vAx, vBx, vCx)));
    const minIy = Math.max(0, Math.floor(Math.min(vAy, vBy, vCy)));
    const maxIy = Math.min(gridSize - 1, Math.ceil(Math.max(vAy, vBy, vCy)));

    for (let iy = minIy; iy <= maxIy; iy++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        // Barycentric point-in-triangle test for pixel center (ix+0.5, iy+0.5)
        const px = ix + 0.5;
        const py = iy + 0.5;

        const d = (vBy - vCy) * (vAx - vCx) + (vCx - vBx) * (vAy - vCy);
        if (Math.abs(d) < 1e-10) continue; // degenerate triangle

        const w1 = ((vBy - vCy) * (px - vCx) + (vCx - vBx) * (py - vCy)) / d;
        const w2 = ((vCy - vAy) * (px - vCx) + (vAx - vCx) * (py - vCy)) / d;
        const w3 = 1.0 - w1 - w2;

        if (w1 >= -1e-6 && w2 >= -1e-6 && w3 >= -1e-6) {
          const iz = w1 * vAz + w2 * vBz + w3 * vCz;
          const key = ix + iy * gridSize;
          if (!intersections[key]) intersections[key] = [];
          intersections[key].push(iz);
        }
      }
    }
  }

  const mask = new Uint8Array(gridSize * gridSize * gridSize);

  for (let iy = 0; iy < gridSize; iy++) {
    for (let ix = 0; ix < gridSize; ix++) {
      const zList = intersections[ix + iy * gridSize];
      if (!zList || zList.length < 2) continue;

      zList.sort((a, b) => a - b);

      // Deduplicate intersections within half a voxel (handles shared edges)
      const deduped: number[] = [zList[0]];
      for (let j = 1; j < zList.length; j++) {
        if (zList[j] - deduped[deduped.length - 1] > 0.5) {
          deduped.push(zList[j]);
        }
      }

      // Even-odd fill: pairs of intersections define inside spans
      for (let i = 0; i + 1 < deduped.length; i += 2) {
        const izStart = Math.max(0, Math.ceil(deduped[i]));
        const izEnd = Math.min(gridSize - 1, Math.floor(deduped[i + 1]));
        for (let iz = izStart; iz <= izEnd; iz++) {
          mask[ix + iy * gridSize + iz * gridSize * gridSize] = 1;
        }
      }
    }
  }

  return mask;
}
