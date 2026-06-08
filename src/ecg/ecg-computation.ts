// ECG signal computation: cardiac dipole → lead projection
// Slice 4 will implement the full computation.

import type { Lead } from '../types';
import { LEAD_VECTORS } from './lead-vectors';

export function computeECGSignal(
  _dipole: [number, number, number],
  _lead: Lead
): number {
  const leadVector = LEAD_VECTORS[_lead];
  // Dot product of dipole with lead vector
  const signal =
    _dipole[0] * leadVector[0] +
    _dipole[1] * leadVector[1] +
    _dipole[2] * leadVector[2];
  return signal;
}
