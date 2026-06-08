// ECG Computation Module (Slice 11)
// Cardiac dipole computation, lead vectors, lead projection

export {
  computeCardiacDipole,
  projectDipoleToLead,
  computeECGSignal,
} from './ecg-computation';
export type { VoxelState } from './ecg-computation';
export { LEAD_VECTORS } from './lead-vectors';
