/**
 * Heart Volume Builder
 *
 * Voxelises the 5 relevant sub-meshes of VH_M_Heart.glb (LV, RV, LA, RA, IVS) into a
 * shared 128³ grid, derives cavity regions by morphological erosion, merges into a
 * 9-label Uint8Array, and writes it to public/heart-volume.bin.
 *
 * Usage: node scripts/build-heart-volume.mjs
 *
 * ADRs: 002, 003, 004
 */

import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GLB_PATH = join(__dirname, '..', 'public', 'VH_M_Heart.glb');
const OUTPUT_PATH = join(__dirname, '..', 'public', 'heart-volume.bin');

// Grid dimensions — keep in sync with src/constants/grid.ts (Node.js can't import TS directly)
const GRID_SIZE = 256;
const PADDING = 16;
const ACTIVE_SIZE = GRID_SIZE - 2 * PADDING;

// Erosion depths per chamber (tunable constants, not magic numbers)
const EROSION_DEPTH_LV = 20; // LV wall is the thickest — deepest cavity
const EROSION_DEPTH_RV = 16; // RV has thinner walls
const EROSION_DEPTH_LA = 10; // Atria have thin walls
const EROSION_DEPTH_RA = 10;

// Label scheme (odd = wall/active tissue, even non-zero = cavity, 0 = outside)
const LABEL_LV_WALL    = 1;
const LABEL_LV_CAVITY  = 2;
const LABEL_RV_WALL    = 3;
const LABEL_RV_CAVITY  = 4;
const LABEL_LA_WALL    = 5;
const LABEL_LA_CAVITY  = 6;
const LABEL_RA_WALL    = 7;
const LABEL_RA_CAVITY  = 8;
const LABEL_IVS        = 9;

// Mesh names as they appear in VH_M_Heart.glb
const MESH_LV  = 'VH_M_heart_left_ventricle';
const MESH_RV  = 'VH_M_heart_right_ventricle';
const MESH_LA  = 'VH_M_left_cardiac_atrium';
const MESH_RA  = 'VH_M_right_cardiac_atrium';
const MESH_IVS = 'VH_M_interventricular_septum';

// ── GLB parsing ───────────────────────────────────────────────────────────────

function parseGLB(filePath) {
  const data = readFileSync(filePath);
  const magic = data.readUInt32LE(0);
  if (magic !== 0x46546C67) throw new Error(`Not a GLB file: ${filePath}`);

  const jsonChunkLength = data.readUInt32LE(12);
  const jsonData = data.slice(20, 20 + jsonChunkLength).toString('utf8');
  const json = JSON.parse(jsonData);

  // Binary chunk starts after: 12-byte GLB header + 8-byte JSON chunk header + JSON data
  const binDataOffset = 12 + 8 + jsonChunkLength + 8;
  return { json, data, binDataOffset };
}

function findMeshIndex(json, meshName) {
  const idx = json.meshes.findIndex(m => m.name === meshName);
  if (idx === -1) throw new Error(`Mesh not found: ${meshName}`);
  return idx;
}

/**
 * Read vertex positions and triangle indices for a mesh primitive from the GLB binary chunk.
 * Gracefully skips degenerate triangles (handles non-manifold RA mesh edges).
 */
function readMeshGeometry(json, data, binDataOffset, meshIndex) {
  const prim = json.meshes[meshIndex].primitives[0];

  // Indices (Uint16)
  const idxAcc = json.accessors[prim.indices];
  const idxView = json.bufferViews[idxAcc.bufferView];
  const idxBase = binDataOffset + (idxView.byteOffset ?? 0) + (idxAcc.byteOffset ?? 0);
  const indexCount = idxAcc.count;
  const indices = new Uint16Array(indexCount);
  for (let i = 0; i < indexCount; i++) {
    indices[i] = data.readUInt16LE(idxBase + i * 2);
  }

  // Positions (Float32 VEC3)
  const posAcc = json.accessors[prim.attributes.POSITION];
  const posView = json.bufferViews[posAcc.bufferView];
  const posBase = binDataOffset + (posView.byteOffset ?? 0) + (posAcc.byteOffset ?? 0);
  const stride = posView.byteStride ?? 12; // VEC3 float32 = 12 bytes
  const vertexCount = posAcc.count;
  const positions = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    positions[i * 3]     = data.readFloatLE(posBase + i * stride);
    positions[i * 3 + 1] = data.readFloatLE(posBase + i * stride + 4);
    positions[i * 3 + 2] = data.readFloatLE(posBase + i * stride + 8);
  }

  return { positions, indices, vertexCount };
}

// ── Voxelisation (Z-ray casting, even-odd fill) ────────────────────────────────

/**
 * Voxelise a triangle mesh into a 128³ binary volume.
 *
 * Uses convex-hull (min-to-max) Z fill per (ix, iy) column rather than even-odd fill.
 * The VH chamber meshes are open epicardial shells (no endocardial surface), so even-odd
 * fill produces only thin outer walls; min-to-max fill robustly fills the chamber interior
 * by treating any column that intersects the mesh as filled from its first to last Z hit.
 * Any small over-fill at chamber boundaries is resolved by the label merge priority.
 *
 * Degenerate triangles (zero-area barycentric denominator) are skipped gracefully.
 *
 * Returns mask[x + y*g + z*g²] = 1 for voxels inside the mesh, 0 outside.
 */
function voxelizeMesh(positions, indices, bboxMin, bboxRange, g, padding) {
  const activeSize = g - 2 * padding;
  const toVX = x => padding + ((x - bboxMin.x) / bboxRange.x) * activeSize;
  const toVY = y => padding + ((y - bboxMin.y) / bboxRange.y) * activeSize;
  const toVZ = z => padding + ((z - bboxMin.z) / bboxRange.z) * activeSize;

  const triCount = indices.length / 3;
  // Per (ix,iy) column: track the min and max Z intersection
  const colMin = new Float32Array(g * g).fill(Infinity);
  const colMax = new Float32Array(g * g).fill(-Infinity);

  for (let tri = 0; tri < triCount; tri++) {
    const i0 = indices[tri * 3], i1 = indices[tri * 3 + 1], i2 = indices[tri * 3 + 2];

    const vAx = toVX(positions[i0 * 3]),     vAy = toVY(positions[i0 * 3 + 1]), vAz = toVZ(positions[i0 * 3 + 2]);
    const vBx = toVX(positions[i1 * 3]),     vBy = toVY(positions[i1 * 3 + 1]), vBz = toVZ(positions[i1 * 3 + 2]);
    const vCx = toVX(positions[i2 * 3]),     vCy = toVY(positions[i2 * 3 + 1]), vCz = toVZ(positions[i2 * 3 + 2]);

    const minIx = Math.max(0, Math.floor(Math.min(vAx, vBx, vCx)));
    const maxIx = Math.min(g - 1, Math.ceil(Math.max(vAx, vBx, vCx)));
    const minIy = Math.max(0, Math.floor(Math.min(vAy, vBy, vCy)));
    const maxIy = Math.min(g - 1, Math.ceil(Math.max(vAy, vBy, vCy)));

    for (let iy = minIy; iy <= maxIy; iy++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        const px = ix + 0.5, py = iy + 0.5;
        const d = (vBy - vCy) * (vAx - vCx) + (vCx - vBx) * (vAy - vCy);
        if (Math.abs(d) < 1e-10) continue; // degenerate / non-manifold edge — skip

        const w1 = ((vBy - vCy) * (px - vCx) + (vCx - vBx) * (py - vCy)) / d;
        const w2 = ((vCy - vAy) * (px - vCx) + (vAx - vCx) * (py - vCy)) / d;
        const w3 = 1 - w1 - w2;

        if (w1 >= -1e-6 && w2 >= -1e-6 && w3 >= -1e-6) {
          const iz = w1 * vAz + w2 * vBz + w3 * vCz;
          const key = ix + iy * g;
          if (iz < colMin[key]) colMin[key] = iz;
          if (iz > colMax[key]) colMax[key] = iz;
        }
      }
    }
  }

  const mask = new Uint8Array(g * g * g);

  for (let iy = 0; iy < g; iy++) {
    for (let ix = 0; ix < g; ix++) {
      const key = ix + iy * g;
      if (colMin[key] === Infinity) continue;
      const izStart = Math.max(0, Math.ceil(colMin[key]));
      const izEnd   = Math.min(g - 1, Math.floor(colMax[key]));
      for (let iz = izStart; iz <= izEnd; iz++) {
        mask[ix + iy * g + iz * g * g] = 1;
      }
    }
  }

  return mask;
}

// ── Morphological erosion (pure function, cubic structuring element) ───────────

/**
 * Erode a binary 3D volume by `depth` voxels using a cubic structuring element.
 * Implemented as three separable 1D min-filter passes (X → Y → Z).
 * Returns a new Uint8Array; input is not modified.
 *
 * This is a pure function with no I/O or side effects — extracted for testability.
 */
export function erode3D(volume, gridSize, depth) {
  if (depth <= 0) return new Uint8Array(volume);
  const g = gridSize;
  let buf = new Uint8Array(volume);

  // Erode along X
  {
    const next = new Uint8Array(g * g * g);
    for (let z = 0; z < g; z++) {
      for (let y = 0; y < g; y++) {
        for (let x = 0; x < g; x++) {
          let keep = 1;
          for (let d = -depth; d <= depth && keep; d++) {
            const nx = x + d;
            if (nx < 0 || nx >= g || !buf[nx + y * g + z * g * g]) keep = 0;
          }
          next[x + y * g + z * g * g] = keep;
        }
      }
    }
    buf = next;
  }

  // Erode along Y
  {
    const next = new Uint8Array(g * g * g);
    for (let z = 0; z < g; z++) {
      for (let y = 0; y < g; y++) {
        for (let x = 0; x < g; x++) {
          let keep = 1;
          for (let d = -depth; d <= depth && keep; d++) {
            const ny = y + d;
            if (ny < 0 || ny >= g || !buf[x + ny * g + z * g * g]) keep = 0;
          }
          next[x + y * g + z * g * g] = keep;
        }
      }
    }
    buf = next;
  }

  // Erode along Z
  {
    const next = new Uint8Array(g * g * g);
    for (let z = 0; z < g; z++) {
      for (let y = 0; y < g; y++) {
        for (let x = 0; x < g; x++) {
          let keep = 1;
          for (let d = -depth; d <= depth && keep; d++) {
            const nz = z + d;
            if (nz < 0 || nz >= g || !buf[x + y * g + nz * g * g]) keep = 0;
          }
          next[x + y * g + z * g * g] = keep;
        }
      }
    }
    buf = next;
  }

  return buf;
}

// ── Main ──────────────────────────────────────────────────────────────────────

function main() {
  console.log('Heart Volume Builder — reading VH_M_Heart.glb...');
  const { json, data, binDataOffset } = parseGLB(GLB_PATH);

  const meshIndices = {
    lv:  findMeshIndex(json, MESH_LV),
    rv:  findMeshIndex(json, MESH_RV),
    la:  findMeshIndex(json, MESH_LA),
    ra:  findMeshIndex(json, MESH_RA),
    ivs: findMeshIndex(json, MESH_IVS),
  };

  // Load all 5 relevant meshes
  console.log('Loading meshes...');
  const meshes = {};
  for (const [key, idx] of Object.entries(meshIndices)) {
    meshes[key] = readMeshGeometry(json, data, binDataOffset, idx);
    console.log(`  ${key}: ${meshes[key].vertexCount} vertices, ${meshes[key].indices.length / 3} triangles`);
  }

  // Combined bounding box across all 5 meshes (shared coordinate system for voxelisation)
  const bboxMin = { x: Infinity, y: Infinity, z: Infinity };
  const bboxMax = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const { positions, vertexCount } of Object.values(meshes)) {
    for (let i = 0; i < vertexCount * 3; i += 3) {
      if (positions[i]     < bboxMin.x) bboxMin.x = positions[i];
      if (positions[i + 1] < bboxMin.y) bboxMin.y = positions[i + 1];
      if (positions[i + 2] < bboxMin.z) bboxMin.z = positions[i + 2];
      if (positions[i]     > bboxMax.x) bboxMax.x = positions[i];
      if (positions[i + 1] > bboxMax.y) bboxMax.y = positions[i + 1];
      if (positions[i + 2] > bboxMax.z) bboxMax.z = positions[i + 2];
    }
  }
  const bboxRange = {
    x: (bboxMax.x - bboxMin.x) || 1,
    y: (bboxMax.y - bboxMin.y) || 1,
    z: (bboxMax.z - bboxMin.z) || 1,
  };
  console.log(`Bounding box: x [${bboxMin.x.toFixed(4)}, ${bboxMax.x.toFixed(4)}]  y [${bboxMin.y.toFixed(4)}, ${bboxMax.y.toFixed(4)}]  z [${bboxMin.z.toFixed(4)}, ${bboxMax.z.toFixed(4)}]`);

  // Voxelise each mesh into the shared 128³ grid
  console.log('\nVoxelising...');
  const volumes = {};
  for (const [key, { positions, indices }] of Object.entries(meshes)) {
    process.stdout.write(`  ${key}... `);
    volumes[key] = voxelizeMesh(positions, indices, bboxMin, bboxRange, GRID_SIZE, PADDING);
    const filled = volumes[key].reduce((n, v) => n + v, 0);
    console.log(`${filled} filled voxels`);
  }

  // Erode each chamber volume to derive its cavity region
  // Priority merge: IVS > LV > RV > LA > RA (for overlapping voxels)
  console.log('\nEroding chambers...');
  const cavities = {
    lv: erode3D(volumes.lv, GRID_SIZE, EROSION_DEPTH_LV),
    rv: erode3D(volumes.rv, GRID_SIZE, EROSION_DEPTH_RV),
    la: erode3D(volumes.la, GRID_SIZE, EROSION_DEPTH_LA),
    ra: erode3D(volumes.ra, GRID_SIZE, EROSION_DEPTH_RA),
  };
  for (const [key, cav] of Object.entries(cavities)) {
    const cavVoxels = cav.reduce((n, v) => n + v, 0);
    console.log(`  ${key} cavity: ${cavVoxels} voxels`);
  }

  // Merge into 9-label volume
  // Priority: IVS > LV > RV > LA > RA (last writer loses for overlapping walls)
  console.log('\nMerging labels...');
  const labels = new Uint8Array(GRID_SIZE * GRID_SIZE * GRID_SIZE);
  for (let i = 0; i < labels.length; i++) {
    if (volumes.ivs[i]) {
      labels[i] = LABEL_IVS;
    } else if (volumes.lv[i]) {
      labels[i] = cavities.lv[i] ? LABEL_LV_CAVITY : LABEL_LV_WALL;
    } else if (volumes.rv[i]) {
      labels[i] = cavities.rv[i] ? LABEL_RV_CAVITY : LABEL_RV_WALL;
    } else if (volumes.la[i]) {
      labels[i] = cavities.la[i] ? LABEL_LA_CAVITY : LABEL_LA_WALL;
    } else if (volumes.ra[i]) {
      labels[i] = cavities.ra[i] ? LABEL_RA_CAVITY : LABEL_RA_WALL;
    }
    // else: 0 (outside)
  }

  // Stats
  const counts = new Array(10).fill(0);
  for (const l of labels) counts[l]++;
  console.log('Label distribution:');
  const labelNames = ['outside', 'LV wall', 'LV cavity', 'RV wall', 'RV cavity', 'LA wall', 'LA cavity', 'RA wall', 'RA cavity', 'IVS'];
  for (let i = 0; i < 10; i++) {
    if (counts[i]) console.log(`  ${i} (${labelNames[i]}): ${counts[i]}`);
  }

  writeFileSync(OUTPUT_PATH, labels);
  console.log(`\nWritten ${labels.length} bytes to ${OUTPUT_PATH}`);
  if (labels.length !== GRID_SIZE ** 3) {
    throw new Error(`Unexpected size: ${labels.length} (expected ${GRID_SIZE ** 3})`);
  }
  console.log('Done.');
}

main();
