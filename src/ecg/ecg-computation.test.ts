// ECG Computation Unit Tests (Slice 11)
// Tests for cardiac dipole computation and lead projection.
// Run: npx vitest

import { describe, it, expect } from 'vitest';
import {
  computeCardiacDipole,
  projectDipoleToLead,
  computeECGSignal,
} from './ecg-computation';
import type { VoxelState } from './ecg-computation';
import { LEAD_VECTORS } from './lead-vectors';
import type { Lead } from '../types';

// ═══════════════════════════════════════════════════════════════════
// Synthetic test data
// ═══════════════════════════════════════════════════════════════════

/**
 * Create a 4x4x4 grid of voxels with a known excitation gradient.
 * The gradient is linear along X: u increases from 0 to 1.
 * Expected dipole: positive X component, zero Y and Z.
 */
function createLinearGradientGrid(): VoxelState[] {
  const voxels: VoxelState[] = [];
  for (let x = 0; x < 4; x++) {
    for (let y = 0; y < 4; y++) {
      for (let z = 0; z < 4; z++) {
        voxels.push({ x, y, z, u: x / 3, v: 0 });
      }
    }
  }
  return voxels;
}

/**
 * Create a grid where all voxels are at rest (u = 0).
 * Expected dipole: [0, 0, 0].
 */
function createRestingGrid(): VoxelState[] {
  const voxels: VoxelState[] = [];
  for (let x = 0; x < 4; x++) {
    for (let y = 0; y < 4; y++) {
      for (let z = 0; z < 4; z++) {
        voxels.push({ x, y, z, u: 0, v: 0 });
      }
    }
  }
  return voxels;
}

/**
 * Create a grid where all voxels are uniformly excited (u = 1.0).
 * With a uniform field, the gradient is zero everywhere.
 * Expected dipole: [0, 0, 0].
 */
function createUniformExcitationGrid(): VoxelState[] {
  const voxels: VoxelState[] = [];
  for (let x = 0; x < 4; x++) {
    for (let y = 0; y < 4; y++) {
      for (let z = 0; z < 4; z++) {
        voxels.push({ x, y, z, u: 1.0, v: 0 });
      }
    }
  }
  return voxels;
}

/**
 * Create a 2-voxel pulse: two adjacent excited voxels.
 * The gradient is non-zero at the boundary between them,
 * producing a net dipole.
 */
function createSinglePulseGrid(): VoxelState[] {
  const voxels: VoxelState[] = [];
  for (let x = 0; x < 4; x++) {
    for (let y = 0; y < 4; y++) {
      for (let z = 0; z < 4; z++) {
        const isPulse = (x === 2 && y === 2 && z === 2) ||
                         (x === 3 && y === 2 && z === 2);
        voxels.push({ x, y, z, u: isPulse ? 1.0 : 0.0, v: 0 });
      }
    }
  }
  return voxels;
}

// ═══════════════════════════════════════════════════════════════════
// Tests: computeCardiacDipole
// ═══════════════════════════════════════════════════════════════════

describe('computeCardiacDipole', () => {
  it('returns zero dipole for resting tissue (all u = 0)', () => {
    const voxels = createRestingGrid();
    const dipole = computeCardiacDipole(voxels);
    expect(dipole[0]).toBeCloseTo(0, 10);
    expect(dipole[1]).toBeCloseTo(0, 10);
    expect(dipole[2]).toBeCloseTo(0, 10);
  });

  it('returns zero dipole for uniform excitation (no gradient)', () => {
    const voxels = createUniformExcitationGrid();
    const dipole = computeCardiacDipole(voxels);
    expect(dipole[0]).toBeCloseTo(0, 10);
    expect(dipole[1]).toBeCloseTo(0, 10);
    expect(dipole[2]).toBeCloseTo(0, 10);
  });

  it('produces a positive X dipole for a linear X gradient', () => {
    const voxels = createLinearGradientGrid();
    const dipole = computeCardiacDipole(voxels);
    // Gradient is along +X, so Dx should be positive
    expect(dipole[0]).toBeGreaterThan(0);
    // Y and Z gradients are zero (uniform in those directions)
    expect(dipole[1]).toBeCloseTo(0, 10);
    expect(dipole[2]).toBeCloseTo(0, 10);
  });

  it('respects the excitation threshold', () => {
    // All voxels at u = 0.05, threshold = 0.1 → none included
    const voxels: VoxelState[] = [];
    for (let x = 0; x < 4; x++) {
      for (let y = 0; y < 4; y++) {
        for (let z = 0; z < 4; z++) {
          voxels.push({ x, y, z, u: 0.05, v: 0 });
        }
      }
    }
    const dipole = computeCardiacDipole(voxels, 0.1);
    expect(dipole[0]).toBeCloseTo(0, 10);
    expect(dipole[1]).toBeCloseTo(0, 10);
    expect(dipole[2]).toBeCloseTo(0, 10);
  });

  it('handles a single excited voxel (pulse)', () => {
    const voxels = createSinglePulseGrid();
    const dipole = computeCardiacDipole(voxels);
    // The dipole should be non-zero (gradient at the pulse boundary)
    const magnitude = Math.sqrt(
      dipole[0] ** 2 + dipole[1] ** 2 + dipole[2] ** 2
    );
    expect(magnitude).toBeGreaterThan(0);
  });

  it('returns a 3-element tuple', () => {
    const voxels = createLinearGradientGrid();
    const dipole = computeCardiacDipole(voxels);
    expect(dipole).toHaveLength(3);
  });
});

// ═══════════════════════════════════════════════════════════════════
// Tests: projectDipoleToLead
// ═══════════════════════════════════════════════════════════════════

describe('projectDipoleToLead', () => {
  it('computes correct dot product for lead I (1, 0, 0)', () => {
    const dipole: [number, number, number] = [3, 4, 5];
    const signal = projectDipoleToLead(dipole, 'I');
    // Lead I = [1, 0, 0], so signal = 3*1 + 4*0 + 5*0 = 3
    expect(signal).toBeCloseTo(3, 10);
  });

  it('computes correct dot product for lead aVF (0, 1, 0)', () => {
    const dipole: [number, number, number] = [3, 4, 5];
    const signal = projectDipoleToLead(dipole, 'aVF');
    // Lead aVF = [0, 1, 0], so signal = 3*0 + 4*1 + 5*0 = 4
    expect(signal).toBeCloseTo(4, 10);
  });

  it('returns 0 for a dipole orthogonal to the lead vector', () => {
    // Lead I = [1, 0, 0], dipole = [0, 5, 0] → dot = 0
    const dipole: [number, number, number] = [0, 5, 0];
    const signal = projectDipoleToLead(dipole, 'I');
    expect(signal).toBeCloseTo(0, 10);
  });

  it('returns negative signal when dipole opposes lead direction', () => {
    const dipole: [number, number, number] = [-2, 0, 0];
    const signal = projectDipoleToLead(dipole, 'I');
    expect(signal).toBeCloseTo(-2, 10);
  });

  it('works for all 12 standard leads', () => {
    const dipole: [number, number, number] = [1, 2, 3];
    const leads: Lead[] = [
      'I', 'II', 'III', 'aVR', 'aVL', 'aVF',
      'V1', 'V2', 'V3', 'V4', 'V5', 'V6',
    ];
    for (const lead of leads) {
      const signal = projectDipoleToLead(dipole, lead);
      const expected =
        dipole[0] * LEAD_VECTORS[lead][0] +
        dipole[1] * LEAD_VECTORS[lead][1] +
        dipole[2] * LEAD_VECTORS[lead][2];
      expect(signal).toBeCloseTo(expected, 10);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════
// Tests: computeECGSignal (combined)
// ═══════════════════════════════════════════════════════════════════

describe('computeECGSignal', () => {
  it('returns 0 for resting tissue on any lead', () => {
    const voxels = createRestingGrid();
    const signal = computeECGSignal(voxels, 'II');
    expect(signal).toBeCloseTo(0, 10);
  });

  it('produces a non-zero signal for a gradient on lead I', () => {
    const voxels = createLinearGradientGrid();
    const signal = computeECGSignal(voxels, 'I');
    expect(signal).not.toBeCloseTo(0, 10);
  });

  it('is consistent with separate dipole + projection calls', () => {
    const voxels = createLinearGradientGrid();
    const combined = computeECGSignal(voxels, 'II');
    const dipole = computeCardiacDipole(voxels);
    const separate = projectDipoleToLead(dipole, 'II');
    expect(combined).toBeCloseTo(separate, 10);
  });
});

// ═══════════════════════════════════════════════════════════════════
// Tests: Lead vectors sanity checks
// ═══════════════════════════════════════════════════════════════════

describe('LEAD_VECTORS', () => {
  it('contains all 12 standard leads', () => {
    const expected: Lead[] = [
      'I', 'II', 'III', 'aVR', 'aVL', 'aVF',
      'V1', 'V2', 'V3', 'V4', 'V5', 'V6',
    ];
    for (const lead of expected) {
      expect(LEAD_VECTORS[lead]).toBeDefined();
      expect(LEAD_VECTORS[lead]).toHaveLength(3);
    }
  });

  it('lead I points along +X', () => {
    expect(LEAD_VECTORS['I'][0]).toBeCloseTo(1, 10);
    expect(LEAD_VECTORS['I'][1]).toBeCloseTo(0, 10);
    expect(LEAD_VECTORS['I'][2]).toBeCloseTo(0, 10);
  });

  it('lead aVF points along +Y (inferior)', () => {
    expect(LEAD_VECTORS['aVF'][0]).toBeCloseTo(0, 10);
    expect(LEAD_VECTORS['aVF'][1]).toBeCloseTo(1, 10);
    expect(LEAD_VECTORS['aVF'][2]).toBeCloseTo(0, 10);
  });
});
