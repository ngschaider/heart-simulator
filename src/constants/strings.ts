// All user-facing strings centralized for future i18n.

export const APP_TITLE = 'Heart Simulator';

// Control Panel
export const STRINGS = {
  // App
  appTitle: 'Heart Simulator',

  // Parameters
  conductionVelocity: 'Conduction Velocity',
  heartRate: 'Heart Rate',
  refractoryPeriod: 'Refractory Period',
  bpm: 'BPM',
  ms: 'ms',

  // Lead Selector
  leadSelector: 'ECG Lead',

  // Measurement
  measureECG: 'Measure ECG',
  capturing: 'Capturing...',

  // Slicing Plane
  slicingPlane: 'Slicing Plane',
  resetSlice: 'Reset',
  axial: 'Axial (XY)',
  coronal: 'Coronal (XZ)',
  sagittal: 'Sagittal (YZ)',

  // Block Regions
  blockRegions: 'Conduction Blocks',
  avNode: 'AV Node',
  leftBundle: 'Left Bundle',
  rightBundle: 'Right Bundle',

  // Presets
  presets: 'Presets',
  normalSinusRhythm: 'Normal Sinus Rhythm',
  atrialFibrillation: 'Atrial Fibrillation',
  ventricularTachycardia: 'Ventricular Tachycardia',
  firstDegreeAVBlock: '1st Degree AV Block',
  secondDegreeAVBlockTypeI: '2nd Degree AV Block (Type I)',
  secondDegreeAVBlockTypeII: '2nd Degree AV Block (Type II)',
  thirdDegreeAVBlock: '3rd Degree AV Block',
  leftBundleBranchBlock: 'Left Bundle Branch Block',
  wpwSyndrome: 'WPW Syndrome',
} as const;
