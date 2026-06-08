// Standard 12-lead ECG lead vectors (Wilson's central terminal reference)
// Unit vectors in 3D torso space
// Slice 4 will populate these with correct anatomical orientations

import type { Lead } from '../types';

export const LEAD_VECTORS: Record<Lead, [number, number, number]> = {
  I: [1, 0, 0],
  II: [0.5, 0.866, 0],
  III: [-0.5, 0.866, 0],
  aVR: [-0.866, -0.5, 0],
  aVL: [0.866, -0.5, 0],
  aVF: [0, 1, 0],
  V1: [-0.2, -0.98, 0],
  V2: [0.2, -0.98, 0],
  V3: [0.5, -0.866, 0],
  V4: [0.866, -0.5, 0],
  V5: [1, 0, 0.2],
  V6: [1, 0, 0.5],
};
