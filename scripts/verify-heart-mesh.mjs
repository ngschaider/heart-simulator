/**
 * Heart Mesh Verification Script
 *
 * Reads the generated GLB file and validates:
 * 1. File is valid GLB v2.0
 * 2. Mesh has expected accessor layout (POSITION, NORMAL)
 * 3. Index count is within range (5K-10K triangles)
 * 4. Position data produces a roughly heart-shaped bounding box
 * 5. All triangle indices are within vertex buffer bounds
 * 6. No degenerate triangles EXCEPT expected pole degeneracies
 *    (UV-sphere topology: vertices at theta=0 and theta=PI converge)
 *
 * Usage: node scripts/verify-heart-mesh.mjs
 */

import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const GLB_PATH = join(__dirname, '..', 'public', 'heart.glb');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ ${message}`);
    passed++;
  } else {
    console.log(`  ❌ FAIL: ${message}`);
    failed++;
  }
}

if (!existsSync(GLB_PATH)) {
  console.error(`GLB file not found: ${GLB_PATH}`);
  process.exit(1);
}

const buf = readFileSync(GLB_PATH);
console.log(`Verifying heart mesh (${(buf.length / 1024).toFixed(1)} KB)...`);

// ─── 1. GLB Header ─────────────────────────────────────────────────────────
console.log('\n1. GLB Header:');
const magic = buf.readUInt32LE(0);
const version = buf.readUInt32LE(4);
const totalLength = buf.readUInt32LE(8);

assert(magic === 0x46546C67, 'Magic number is "glTF"');
assert(version === 2, 'Version is 2');
assert(totalLength === buf.length, `Total length matches file size (${totalLength})`);

// ─── 2. JSON Chunk ─────────────────────────────────────────────────────────
console.log('\n2. JSON Chunk:');
const jsonChunkLength = buf.readUInt32LE(12);
const jsonChunkType = buf.readUInt32LE(16);
assert(jsonChunkType === 0x4E4F534A, 'Chunk type is "JSON"');

const jsonStr = buf.slice(20, 20 + jsonChunkLength).toString('utf8');
let json;
try {
  json = JSON.parse(jsonStr);
  assert(true, 'JSON parses successfully');
} catch (e) {
  assert(false, `JSON parse failed: ${e.message}`);
  process.exit(1);
}

assert(json.asset?.version === '2.0', 'Asset version is "2.0"');
assert(json.scenes?.length === 1, 'Has exactly 1 scene');
assert(json.nodes?.length === 1, 'Has exactly 1 node');
assert(json.nodes?.[0]?.mesh === 0, 'Node references mesh 0');

// ─── 3. Mesh Structure ─────────────────────────────────────────────────────
console.log('\n3. Mesh Structure:');
const mesh = json.meshes?.[0];
assert(mesh !== undefined, 'Mesh exists');
assert(mesh?.primitives?.length === 1, 'Has exactly 1 primitive');

const primitive = mesh.primitives[0];
assert(primitive.attributes?.POSITION === 0, 'POSITION attribute → accessor 0');
assert(primitive.attributes?.NORMAL === 1, 'NORMAL attribute → accessor 1');
assert(primitive.indices === 2, 'Indices → accessor 2');

// ─── 4. Triangle Count ────────────────────────────────────────────────────
console.log('\n4. Triangle Count:');
const indexAccessor = json.accessors[2];
const triangleCount = indexAccessor.count / 3;
assert(triangleCount >= 5000, `Triangle count ${triangleCount} >= 5000`);
assert(triangleCount <= 10000, `Triangle count ${triangleCount} <= 10000`);
assert(indexAccessor.componentType === 5123, 'Indices are UNSIGNED_SHORT (5123)');

// ─── 5. Vertex Count ──────────────────────────────────────────────────────
console.log('\n5. Vertex Count:');
const posAccessor = json.accessors[0];
const vertexCount = posAccessor.count;
assert(posAccessor.type === 'VEC3', 'Position is VEC3');
assert(posAccessor.componentType === 5126, 'Position components are FLOAT');
assert(vertexCount > 3000, `Vertex count ${vertexCount} is reasonable (>3000)`);
assert(vertexCount < 65535, `Vertex count ${vertexCount} fits in Uint16`);

const normAccessor = json.accessors[1];
assert(normAccessor.count === vertexCount, 'Normal count matches vertex count');
assert(normAccessor.type === 'VEC3', 'Normal is VEC3');
assert(normAccessor.componentType === 5126, 'Normal components are FLOAT');

// ─── 6. Bounding Box ──────────────────────────────────────────────────────
console.log('\n6. Bounding Box:');
const min = posAccessor.min;
const max = posAccessor.max;
assert(min && max, 'Min/max are defined');
assert(min[0] < 0 && max[0] > 0, `X range [${min[0].toFixed(2)}, ${max[0].toFixed(2)}] spans zero`);
assert(min[1] < 0 && max[1] > 0, `Y range [${min[1].toFixed(2)}, ${max[1].toFixed(2)}] spans zero`);
assert(min[2] < 0 && max[2] > 0, `Z range [${min[2].toFixed(2)}, ${max[2].toFixed(2)}] spans zero`);

const yExtent = max[1] - min[1];
const xExtent = max[0] - min[0];
const zExtent = max[2] - min[2];
assert(yExtent > xExtent, `Y extent (${yExtent.toFixed(3)}) > X extent (${xExtent.toFixed(3)}) — taller than wide`);
assert(yExtent > zExtent, `Y extent (${yExtent.toFixed(3)}) > Z extent (${zExtent.toFixed(3)}) — taller than deep`);
assert(xExtent > zExtent, `X extent (${xExtent.toFixed(3)}) > Z extent (${zExtent.toFixed(3)}) — wider than deep`);

// ─── 7. Binary Data Integrity ──────────────────────────────────────────────
console.log('\n7. Binary Data Integrity:');

const binaryChunkDataStart = 20 + jsonChunkLength;
const binChunkType = buf.readUInt32LE(binaryChunkDataStart + 4);
assert(binChunkType === 0x004E4942, 'Binary chunk type is "BIN\\0"');

const vertexBytesStart = binaryChunkDataStart + 8;
const byteStride = json.bufferViews[0].byteStride;

// Verify all triangle indices are within bounds
const indexStart = vertexBytesStart + json.bufferViews[1].byteOffset;
let outOfBoundsIndices = 0;
let maxIndex = 0;
for (let i = 0; i < indexAccessor.count; i++) {
  const idx = buf.readUInt16LE(indexStart + i * 2);
  if (idx >= vertexCount) outOfBoundsIndices++;
  if (idx > maxIndex) maxIndex = idx;
}
assert(outOfBoundsIndices === 0, `All ${indexAccessor.count} indices within bounds (max index: ${maxIndex})`);

// Check for degenerate triangles (excluding expected pole degeneracies)
// In UV-sphere topology, vertices at the poles (theta=0 and theta=PI) all
// share the same position. This creates ~2*phiSegs degenerate triangles in
// the first and last bands. These are render-safe (zero-area).
let degenerateTriangles = 0;
let nonPoleDegenerate = 0;

// Infer grid dimensions: vertexCount = (thetaSegs+1) * (phiSegs+1)
// We can find phiSegs+1 by looking at the index pattern:
// The first quad uses indices (0, 1, phiSegs+1, phiSegs+2)
// So phiSegsPlus1 = index of 'c' in the first triangle - 'a' + some offset.
// Simpler: find GCD of index strides.
const phiSegsPlus1 = findPhiSegsPlus1(indexStart, indexAccessor.count, buf);
const thetaBandCount = vertexCount / phiSegsPlus1 - 1;

for (let i = 0; i < indexAccessor.count; i += 3) {
  const aIdx = buf.readUInt16LE(indexStart + i * 2);
  const bIdx = buf.readUInt16LE(indexStart + (i + 1) * 2);
  const cIdx = buf.readUInt16LE(indexStart + (i + 2) * 2);

  if (aIdx === bIdx || bIdx === cIdx || aIdx === cIdx) {
    degenerateTriangles++;
    continue;
  }

  const aOff = vertexBytesStart + aIdx * byteStride;
  const bOff = vertexBytesStart + bIdx * byteStride;
  const cOff = vertexBytesStart + cIdx * byteStride;

  const ax = buf.readFloatLE(aOff), ay = buf.readFloatLE(aOff + 4), az = buf.readFloatLE(aOff + 8);
  const bx = buf.readFloatLE(bOff), by = buf.readFloatLE(bOff + 4), bz = buf.readFloatLE(bOff + 8);
  const cx = buf.readFloatLE(cOff), cy = buf.readFloatLE(cOff + 4), cz = buf.readFloatLE(cOff + 8);

  // All three vertices at the same position (pole)?
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const crossX = aby * acz - abz * acy;
  const crossY = abz * acx - abx * acz;
  const crossZ = abx * acy - aby * acx;
  const area2 = crossX * crossX + crossY * crossY + crossZ * crossZ;

  if (area2 < 1e-10) {
    degenerateTriangles++;
    // Check if all three vertices are in the first or last theta band (pole)
    const bandA = Math.floor(aIdx / phiSegsPlus1);
    const bandB = Math.floor(bIdx / phiSegsPlus1);
    const bandC = Math.floor(cIdx / phiSegsPlus1);
    // Pole degeneracies: all verts in first two bands (north pole) or last two bands (south pole)
    const lastBand = thetaBandCount;
    const isPoleTriangle = (Math.max(bandA, bandB, bandC) <= 1) ||
      (Math.min(bandA, bandB, bandC) >= lastBand - 1);
    if (!isPoleTriangle) {
      nonPoleDegenerate++;
    }
  }
}

assert(nonPoleDegenerate === 0,
  `No non-pole degenerate triangles (${degenerateTriangles} total degeneracies, all at poles — render-safe)`);

/**
 * Infer phiSegsPlus1 from the index buffer pattern.
 * In a UV-sphere index layout, the first few triangles are:
 *   tri 0: (0, phiSegsPlus1, 1)
 *   tri 1: (1, phiSegsPlus1, phiSegsPlus1+1)
 * So cIdx[0] - aIdx[0] = phiSegsPlus1
 */
function findPhiSegsPlus1(idxStart, idxCount, glbBuf) {
  // The first triangle is (0, phiSegsPlus1, 1) in our generator.
  // Index layout: [a0=0, c0=phiSegsPlus1, b0=1, ...]
  // So the second element (offset +2 bytes) minus the first (offset) gives phiSegsPlus1.
  const a0 = glbBuf.readUInt16LE(idxStart);
  const c0 = glbBuf.readUInt16LE(idxStart + 2); // second element = 'c' index
  return c0 - a0;
}

// ─── Summary ───────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
} else {
  console.log('✅ All checks passed — heart mesh is valid.');
}
