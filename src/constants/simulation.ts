// Default simulation constants

import type { SimulationParams, SlicingPlane, ECGConfig, Lead } from '../types';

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
