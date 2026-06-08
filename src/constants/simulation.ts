// Default simulation constants

import type { SimulationParams, SlicingPlane, ECGConfig, Lead, BlockRegion } from '../types';

export const GRID_RESOLUTION = 128;

export const DEFAULT_SIMULATION_PARAMS: SimulationParams = {
  conductionVelocity: 700,
  refractoryPeriod: 250,
  heartRate: 72,
  blockRegions: [],
  ectopicSites: [],
};

export const DEFAULT_SLICING_PLANE: SlicingPlane = {
  point: [0, 0, 0],
  normal: [0, 0, 1],
};

export const DEFAULT_ECG_CONFIG: ECGConfig = {
  lead: 'II',
  amplitudeGain: 10,
  paperSpeed: 25,
  captureDuration: 6,
};

export const ALL_LEADS: Lead[] = [
  'I', 'II', 'III', 'aVR', 'aVL', 'aVF',
  'V1', 'V2', 'V3', 'V4', 'V5', 'V6',
];

// Predefined conduction block regions in voxel space (0-127).
// SA node is at ~(64, 80, 64); the heart fills voxels 8-120.
// AV junction is at ~y=58; bundle branches descend into the ventricles below y≈50.
export const PREDEFINED_BLOCK_REGIONS: ReadonlyArray<BlockRegion> = [
  { id: 'av-node',      position: [64, 58, 64], radius: 6, conductivity: 0 },
  { id: 'left-bundle',  position: [48, 44, 58], radius: 5, conductivity: 0 },
  { id: 'right-bundle', position: [76, 44, 68], radius: 5, conductivity: 0 },
] as const;
