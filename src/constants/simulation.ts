// Default simulation constants

import type { SimulationParams, SlicingPlane, ECGConfig, Lead, LeadMode, BlockRegion, Preset } from '../types';

export interface LeadModeConfig {
  id: LeadMode;
  label: string;
  primaryLead: Lead;
  leads: Lead[];
}

export const LEAD_MODES: ReadonlyArray<LeadModeConfig> = [
  {
    id: 'defib-pads',
    label: 'Defibrillator Pads',
    primaryLead: 'II',
    leads: ['II'],
  },
  {
    id: 'lead-3',
    label: '3-Lead',
    primaryLead: 'II',
    leads: ['I', 'II', 'III'],
  },
  {
    id: 'lead-12',
    label: '12-Lead',
    primaryLead: 'II',
    leads: ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'],
  },
  {
    id: 'lead-12-posterior',
    label: '12-Lead + Posterior (V7–V9)',
    primaryLead: 'II',
    leads: ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'],
  },
  {
    id: 'lewis',
    label: 'Lewis Leads',
    primaryLead: 'I',
    leads: ['I'],
  },
] as const;

export const GRID_RESOLUTION = 128;

export const DEFAULT_SIMULATION_PARAMS: SimulationParams = {
  conductionVelocity: 700,
  refractoryPeriod: 250,
  heartRate: 72,
  blockRegions: [],
  ectopicSites: [],
};

// Default slice at z=0.035 m — the center of the VH model's z-extent [-0.02, 0.09],
// placing the first visible cross-section through the mid-ventricular level.
export const DEFAULT_SLICING_PLANE: SlicingPlane = {
  point: [0, 0, 0.035],
  normal: [0, 0, 1],
};

export const DEFAULT_ECG_CONFIG: ECGConfig = {
  lead: 'II',
  leadMode: 'lead-3',
  amplitudeGain: 10,
  paperSpeed: 25,
  captureDuration: 6,
};

export const ALL_LEADS: Lead[] = [
  'I', 'II', 'III', 'aVR', 'aVL', 'aVF',
  'V1', 'V2', 'V3', 'V4', 'V5', 'V6',
];

// Predefined conduction block regions in voxel space (0-127).
// Positions derived from VH model fractions (PADDING=8, ACTIVE_SIZE=112):
//   voxel = 8 + frac * 112
// SA node  frac [0.223, 0.946, 0.366] → voxel (33, 114, 49) — shader-driven, verified in heart-volume.bin.
// AV node  frac [0.29, 0.32, 0.45] → voxel (40,  44, 58)
// LBB      frac [0.46, 0.36, 0.55] → voxel (60,  48, 70)
// RBB      frac [0.25, 0.36, 0.55] → voxel (36,  48, 70)
export const PREDEFINED_BLOCK_REGIONS: ReadonlyArray<BlockRegion> = [
  { id: 'av-node',      position: [40, 44, 58], radius: 6, conductivity: 0 },
  { id: 'left-bundle',  position: [60, 48, 70], radius: 5, conductivity: 0 },
  { id: 'right-bundle', position: [36, 48, 70], radius: 5, conductivity: 0 },
] as const;

const AV_NODE_BLOCK: BlockRegion = { id: 'av-node', position: [40, 44, 58], radius: 6, conductivity: 0 };
const LEFT_BUNDLE_BLOCK: BlockRegion = { id: 'left-bundle', position: [60, 48, 70], radius: 5, conductivity: 0 };

export const PRESETS: ReadonlyArray<Preset> = [
  {
    id: 'normal-sinus-rhythm',
    nameKey: 'normalSinusRhythm',
    descriptionKey: 'normalSinusRhythmDesc',
    params: { conductionVelocity: 700, heartRate: 72, refractoryPeriod: 250, blockRegions: [], ectopicSites: [] },
  },
  {
    id: 'atrial-fibrillation',
    nameKey: 'atrialFibrillation',
    descriptionKey: 'atrialFibrillationDesc',
    params: { conductionVelocity: 700, heartRate: 160, refractoryPeriod: 120, blockRegions: [], ectopicSites: [] },
  },
  {
    id: 'ventricular-tachycardia',
    nameKey: 'ventricularTachycardia',
    descriptionKey: 'ventricularTachycardiaDesc',
    params: { conductionVelocity: 700, heartRate: 180, refractoryPeriod: 200, blockRegions: [], ectopicSites: [] },
  },
  {
    id: 'first-degree-av-block',
    nameKey: 'firstDegreeAVBlock',
    descriptionKey: 'firstDegreeAVBlockDesc',
    params: { conductionVelocity: 400, heartRate: 72, refractoryPeriod: 280, blockRegions: [], ectopicSites: [] },
  },
  {
    id: 'second-degree-av-block-type-i',
    nameKey: 'secondDegreeAVBlockTypeI',
    descriptionKey: 'secondDegreeAVBlockTypeIDesc',
    params: { conductionVelocity: 500, heartRate: 65, refractoryPeriod: 300, blockRegions: [], ectopicSites: [] },
  },
  {
    id: 'second-degree-av-block-type-ii',
    nameKey: 'secondDegreeAVBlockTypeII',
    descriptionKey: 'secondDegreeAVBlockTypeIIDesc',
    params: {
      conductionVelocity: 700,
      heartRate: 60,
      refractoryPeriod: 300,
      blockRegions: [{ ...AV_NODE_BLOCK, radius: 4 }],
      ectopicSites: [],
    },
  },
  {
    id: 'third-degree-av-block',
    nameKey: 'thirdDegreeAVBlock',
    descriptionKey: 'thirdDegreeAVBlockDesc',
    params: {
      conductionVelocity: 500,
      heartRate: 40,
      refractoryPeriod: 350,
      blockRegions: [AV_NODE_BLOCK],
      ectopicSites: [],
    },
  },
  {
    id: 'left-bundle-branch-block',
    nameKey: 'leftBundleBranchBlock',
    descriptionKey: 'leftBundleBranchBlockDesc',
    params: {
      conductionVelocity: 700,
      heartRate: 72,
      refractoryPeriod: 260,
      blockRegions: [LEFT_BUNDLE_BLOCK],
      ectopicSites: [],
    },
  },
  {
    id: 'wpw-syndrome',
    nameKey: 'wpwSyndrome',
    descriptionKey: 'wpwSyndromeDesc',
    params: { conductionVelocity: 1200, heartRate: 90, refractoryPeriod: 140, blockRegions: [], ectopicSites: [] },
  },
];
