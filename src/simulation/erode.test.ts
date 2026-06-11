import { describe, it, expect } from 'vitest';
import { erode3D } from './erode';

// ── helpers ──────────────────────────────────────────────────────────────────

function makeVolume(g: number, fill: (x: number, y: number, z: number) => boolean): Uint8Array {
  const v = new Uint8Array(g * g * g);
  for (let z = 0; z < g; z++)
    for (let y = 0; y < g; y++)
      for (let x = 0; x < g; x++)
        if (fill(x, y, z)) v[x + y * g + z * g * g] = 1;
  return v;
}

function countSet(v: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < v.length; i++) if (v[i]) n++;
  return n;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('erode3D', () => {
  it('depth 0 returns a copy of the input, unchanged', () => {
    const g = 8;
    const vol = makeVolume(g, (x, y) => x < 4 && y < 4);
    const out = erode3D(vol, g, 0);
    expect(out).not.toBe(vol);
    expect(out).toEqual(vol);
  });

  it('eroding a full grid by 1 zeroes the border voxels only', () => {
    const g = 10;
    const full = new Uint8Array(g * g * g).fill(1);
    const out = erode3D(full, g, 1);
    // Interior voxels (1..g-2 in each axis) must survive
    for (let z = 1; z < g - 1; z++)
      for (let y = 1; y < g - 1; y++)
        for (let x = 1; x < g - 1; x++)
          expect(out[x + y * g + z * g * g]).toBe(1);
    // Border voxels must be zeroed
    for (let z = 0; z < g; z++)
      for (let y = 0; y < g; y++) {
        expect(out[0 + y * g + z * g * g]).toBe(0);
        expect(out[(g - 1) + y * g + z * g * g]).toBe(0);
      }
  });

  it('axis-aligned box eroded by d produces a smaller box with faces inset by d', () => {
    const g = 32;
    // Box from (4,4,4) to (27,27,27)
    const lo = 4, hi = 27;
    const vol = makeVolume(g, (x, y, z) => x >= lo && x <= hi && y >= lo && y <= hi && z >= lo && z <= hi);
    const d = 3;
    const out = erode3D(vol, g, d);
    // Expected inner box: (lo+d, hi-d)
    for (let z = 0; z < g; z++) {
      for (let y = 0; y < g; y++) {
        for (let x = 0; x < g; x++) {
          const inside = x >= lo + d && x <= hi - d && y >= lo + d && y <= hi - d && z >= lo + d && z <= hi - d;
          expect(out[x + y * g + z * g * g]).toBe(inside ? 1 : 0);
        }
      }
    }
  });

  it('volume thinner than depth in one axis erodes completely to zero', () => {
    const g = 16;
    // Thin slab: full in X and Z, only 3 voxels thick in Y (y=6,7,8)
    const vol = makeVolume(g, (_x, y, _z) => y >= 6 && y <= 8);
    const d = 4; // depth > half-thickness (1.5 voxels from center)
    const out = erode3D(vol, g, d);
    expect(countSet(out)).toBe(0);
  });

  it('eroding a single filled voxel gives zero', () => {
    const g = 8;
    const vol = new Uint8Array(g * g * g);
    vol[3 + 3 * g + 3 * g * g] = 1;
    const out = erode3D(vol, g, 1);
    expect(countSet(out)).toBe(0);
  });

  it('empty volume stays empty regardless of depth', () => {
    const g = 8;
    const vol = new Uint8Array(g * g * g);
    const out = erode3D(vol, g, 5);
    expect(countSet(out)).toBe(0);
  });
});
