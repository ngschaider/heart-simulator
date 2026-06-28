import { create } from 'zustand';
import type {
  SimulationParams,
  SlicingPlane,
  MeshCutMode,
  ECGConfig,
  Lead,
  LeadMode,
  MeasurementState,
  BlockRegion,
  EctopicSite,
} from '../types';
import {
  DEFAULT_SIMULATION_PARAMS,
  DEFAULT_SLICING_PLANE,
  DEFAULT_ECG_CONFIG,
  LEAD_MODES,
} from '../constants/simulation';

export interface SimulatorState {
  // Simulation parameters
  simulationParams: SimulationParams;
  setSimulationParams: (params: Partial<SimulationParams>) => void;
  setConductionVelocity: (value: number) => void;
  setHeartRate: (value: number) => void;
  setRefractoryPeriod: (value: number) => void;

  // Block regions
  blockRegions: BlockRegion[];
  addBlockRegion: (region: BlockRegion) => void;
  removeBlockRegion: (id: string) => void;
  toggleBlockRegion: (id: string) => void;

  // Ectopic sites
  ectopicSites: EctopicSite[];
  addEctopicSite: (site: EctopicSite) => void;
  removeEctopicSite: (id: string) => void;
  toggleEctopicSite: (id: string) => void;

  // Slicing plane
  slicingPlane: SlicingPlane;
  setSlicingPlane: (plane: Partial<SlicingPlane>) => void;
  resetSlicingPlane: () => void;

  // Mesh cut mode
  meshCutMode: MeshCutMode;
  setMeshCutMode: (mode: MeshCutMode) => void;

  // ECG config
  ecgConfig: ECGConfig;
  setECGConfig: (config: Partial<ECGConfig>) => void;
  setLead: (lead: Lead) => void;
  setLeadMode: (mode: LeadMode) => void;

  // Measurement state
  measurement: MeasurementState;
  startMeasurement: () => void;
  finishMeasurement: (data: number[]) => void;

  // Simulation running state
  isRunning: boolean;
  toggleRunning: () => void;

  // Load a preset (partial override of all state)
  loadPreset: (params: Partial<SimulationParams>, plane?: Partial<SlicingPlane>) => void;
}

export const useSimulatorStore = create<SimulatorState>((set) => ({
  // Simulation parameters
  simulationParams: DEFAULT_SIMULATION_PARAMS,
  setSimulationParams: (params) =>
    set((state) => ({
      simulationParams: { ...state.simulationParams, ...params },
    })),
  setConductionVelocity: (value) =>
    set((state) => ({
      simulationParams: { ...state.simulationParams, conductionVelocity: value },
    })),
  setHeartRate: (value) =>
    set((state) => ({
      simulationParams: { ...state.simulationParams, heartRate: value },
    })),
  setRefractoryPeriod: (value) =>
    set((state) => ({
      simulationParams: { ...state.simulationParams, refractoryPeriod: value },
    })),

  // Block regions
  blockRegions: [],
  addBlockRegion: (region) =>
    set((state) => ({ blockRegions: [...state.blockRegions, region] })),
  removeBlockRegion: (id) =>
    set((state) => ({
      blockRegions: state.blockRegions.filter((r) => r.id !== id),
    })),
  toggleBlockRegion: (id) =>
    set((state) => ({
      blockRegions: state.blockRegions.map((r) =>
        r.id === id ? { ...r, conductivity: r.conductivity === 0 ? 1 : 0 } : r
      ),
    })),

  // Ectopic sites
  ectopicSites: [],
  addEctopicSite: (site) =>
    set((state) => ({ ectopicSites: [...state.ectopicSites, site] })),
  removeEctopicSite: (id) =>
    set((state) => ({
      ectopicSites: state.ectopicSites.filter((s) => s.id !== id),
    })),
  toggleEctopicSite: (id) =>
    set((state) => ({
      ectopicSites: state.ectopicSites.map((s) =>
        s.id === id ? { ...s, active: !s.active } : s
      ),
    })),

  // Slicing plane
  slicingPlane: DEFAULT_SLICING_PLANE,
  setSlicingPlane: (plane) =>
    set((state) => ({
      slicingPlane: { ...state.slicingPlane, ...plane },
    })),
  resetSlicingPlane: () => set({ slicingPlane: DEFAULT_SLICING_PLANE }),

  // Mesh cut mode
  meshCutMode: 'none',
  setMeshCutMode: (mode) => set({ meshCutMode: mode }),

  // ECG config
  ecgConfig: DEFAULT_ECG_CONFIG,
  setECGConfig: (config) =>
    set((state) => ({
      ecgConfig: { ...state.ecgConfig, ...config },
    })),
  setLead: (lead) =>
    set((state) => ({
      ecgConfig: { ...state.ecgConfig, lead },
    })),
  setLeadMode: (mode) =>
    set((state) => {
      const modeConfig = LEAD_MODES.find((m) => m.id === mode);
      return {
        ecgConfig: {
          ...state.ecgConfig,
          leadMode: mode,
          lead: modeConfig ? modeConfig.primaryLead : state.ecgConfig.lead,
        },
      };
    }),

  // Measurement state
  measurement: {
    isCapturing: false,
    capturedData: null,
    captureStartTime: null,
  },
  startMeasurement: () =>
    set({
      measurement: {
        isCapturing: true,
        capturedData: null,
        captureStartTime: performance.now(),
      },
    }),
  finishMeasurement: (data) =>
    set({
      measurement: {
        isCapturing: false,
        capturedData: data,
        captureStartTime: null,
      },
    }),

  // Running state
  isRunning: true,
  toggleRunning: () => set((state) => ({ isRunning: !state.isRunning })),

  // Preset loader
  loadPreset: (params, plane) =>
    set((state) => ({
      simulationParams: { ...state.simulationParams, ...params },
      blockRegions: params.blockRegions !== undefined ? params.blockRegions : state.blockRegions,
      slicingPlane: plane
        ? { ...state.slicingPlane, ...plane }
        : state.slicingPlane,
    })),
}));
