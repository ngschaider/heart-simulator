export interface BlockRegion {
  id: string;
  position: [number, number, number];
  radius: number;
  conductivity: number; // 0 = complete block, 1 = normal
}

export interface EctopicSite {
  id: string;
  position: [number, number, number];
  frequency: number; // Hz
  active: boolean;
}

export interface SimulationParams {
  conductionVelocity: number; // mm/s (typical: 500-1000)
  refractoryPeriod: number; // ms (typical: 200-300)
  heartRate: number; // BPM (typical: 60-100)
  blockRegions: BlockRegion[];
  ectopicSites: EctopicSite[];
}

export interface SlicingPlane {
  point: [number, number, number];
  normal: [number, number, number];
}

export type MeshCutMode = 'none' | 'front' | 'back';

export type Lead =
  | 'I'
  | 'II'
  | 'III'
  | 'aVR'
  | 'aVL'
  | 'aVF'
  | 'V1'
  | 'V2'
  | 'V3'
  | 'V4'
  | 'V5'
  | 'V6';

export type LeadMode =
  | 'defib-pads'
  | 'lead-3'
  | 'lead-12'
  | 'lead-12-posterior'
  | 'lewis';

export interface ECGConfig {
  lead: Lead;
  leadMode: LeadMode;
  amplitudeGain: number; // mm/mV
  paperSpeed: number; // mm/s
  captureDuration: number; // seconds
}

export interface MeasurementState {
  isCapturing: boolean;
  capturedData: number[] | null;
  captureStartTime: number | null;
}

export interface Preset {
  id: string;
  nameKey: string;
  descriptionKey: string;
  params: Partial<SimulationParams>;
  slicingPlane?: Partial<SlicingPlane>;
}
