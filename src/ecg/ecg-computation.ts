// ECG signal computation: cardiac dipole → lead projection
// Slice 11: Full implementation with dipole computation and lead projection.

import type { Lead } from '../types';
import { LEAD_VECTORS } from './lead-vectors';

/**
 * A single voxel's state in the 3D simulation grid.
 * u = excitation (0 = resting, 1 = fully depolarized)
 * v = recovery (slow variable for refractoriness)
 */
export interface VoxelState {
  x: number;
  y: number;
  z: number;
  u: number;
  v: number;
}

/**
 * Compute the net cardiac dipole from a collection of voxel states.
 *
 * The cardiac dipole is the spatial gradient of excitation across all
 * excitable tissue. For each voxel above the excitation threshold, we
 * compute the local gradient of u (using central differences) and sum
 * them to obtain the net dipole moment.
 *
 * D = Σ ∇u_i   for all voxels where u_i > threshold
 *
 * @param voxels - Array of voxel states from the simulation grid
 * @param threshold - Minimum excitation value to include (default 0.1)
 * @returns Net cardiac dipole as a 3D vector [Dx, Dy, Dz]
 */
export function computeCardiacDipole(
  voxels: VoxelState[],
  threshold = 0.1
): [number, number, number] {
  // Build a lookup map for O(1) neighbor access
  const voxelMap = new Map<string, VoxelState>();
  for (const v of voxels) {
    voxelMap.set(`${v.x},${v.y},${v.z}`, v);
  }

  let dx = 0;
  let dy = 0;
  let dz = 0;

  for (const v of voxels) {
    // Only include voxels that are sufficiently excited
    if (v.u <= threshold) continue;

    // Compute local gradient using central differences
    const neighborXP = voxelMap.get(`${v.x + 1},${v.y},${v.z}`);
    const neighborXM = voxelMap.get(`${v.x - 1},${v.y},${v.z}`);
    const neighborYP = voxelMap.get(`${v.x},${v.y + 1},${v.z}`);
    const neighborYM = voxelMap.get(`${v.x},${v.y - 1},${v.z}`);
    const neighborZP = voxelMap.get(`${v.x},${v.y},${v.z + 1}`);
    const neighborZM = voxelMap.get(`${v.x},${v.y},${v.z - 1}`);

    // Central difference: du/dx = (u(x+1) - u(x-1)) / 2
    const duDx = ((neighborXP?.u ?? v.u) - (neighborXM?.u ?? v.u)) * 0.5;
    const duDy = ((neighborYP?.u ?? v.u) - (neighborYM?.u ?? v.u)) * 0.5;
    const duDz = ((neighborZP?.u ?? v.u) - (neighborZM?.u ?? v.u)) * 0.5;

    dx += duDx;
    dy += duDy;
    dz += duDz;
  }

  return [dx, dy, dz];
}

/**
 * Project the cardiac dipole onto a standard ECG lead vector.
 *
 * The ECG signal for a given lead is the dot product of the net cardiac
 * dipole and the lead's unit vector (Wilson's standard lead orientations).
 *
 * signal = D · lead_vector
 *
 * @param dipole - Net cardiac dipole [Dx, Dy, Dz]
 * @param lead - ECG lead identifier (I, II, III, aVR, aVL, aVF, V1-V6)
 * @returns Scalar ECG signal value (millivolts, uncalibrated)
 */
export function projectDipoleToLead(
  dipole: [number, number, number],
  lead: Lead
): number {
  const leadVector = LEAD_VECTORS[lead];
  return (
    dipole[0] * leadVector[0] +
    dipole[1] * leadVector[1] +
    dipole[2] * leadVector[2]
  );
}

/**
 * Compute the ECG signal for a given lead from voxel states.
 *
 * Convenience function that combines dipole computation and lead projection.
 *
 * @param voxels - Array of voxel states from the simulation grid
 * @param lead - ECG lead identifier
 * @param threshold - Minimum excitation value to include (default 0.1)
 * @returns Scalar ECG signal value
 */
export function computeECGSignal(
  voxels: VoxelState[],
  lead: Lead,
  threshold = 0.1
): number {
  const dipole = computeCardiacDipole(voxels, threshold);
  return projectDipoleToLead(dipole, lead);
}
