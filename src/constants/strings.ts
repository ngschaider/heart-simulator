// All user-facing strings centralized for future i18n.

export const APP_TITLE = 'Heart Simulator';

// Control Panel
export const STRINGS = {
  // App
  appTitle: 'Heart Simulator',

  // Simulation control
  pauseSimulation: 'Pause',
  resumeSimulation: 'Resume',

  // Parameters
  conductionVelocity: 'Conduction Velocity',
  heartRate: 'Heart Rate',
  refractoryPeriod: 'Refractory Period',
  bpm: 'BPM',
  ms: 'ms',

  // Lead Mode Selector
  leadModeSelector: 'ECG Mode',

  // Measurement
  measureECG: 'Measure ECG',
  capturing: 'Capturing...',

  // Slicing Plane
  slicingPlane: 'Slicing Plane',
  resetSlice: 'Reset',
  axial: 'Axial (XY)',
  coronal: 'Coronal (XZ)',
  sagittal: 'Sagittal (YZ)',
  noCut: 'No Cut',
  cutFront: 'Cut Front',
  cutBack: 'Cut Back',

  // Block Regions
  blockRegions: 'Conduction Blocks',
  avNode: 'AV Node',
  leftBundle: 'Left Bundle',
  rightBundle: 'Right Bundle',

  // Presets
  presets: 'Presets',
  selectPreset: '— Select a preset —',
  normalSinusRhythm: 'Normal Sinus Rhythm',
  normalSinusRhythmDesc: 'Normal cardiac rhythm at 72 BPM',
  atrialFibrillation: 'Atrial Fibrillation',
  atrialFibrillationDesc: 'Rapid chaotic atrial activity, ~160 BPM',
  ventricularTachycardia: 'Ventricular Tachycardia',
  ventricularTachycardiaDesc: 'Rapid ventricular rhythm at 180 BPM',
  firstDegreeAVBlock: '1st Degree AV Block',
  firstDegreeAVBlockDesc: 'Prolonged PR interval, all impulses conducted',
  secondDegreeAVBlockTypeI: '2nd Degree AV Block (Type I)',
  secondDegreeAVBlockTypeIDesc: 'Progressive PR lengthening, Wenckebach pattern',
  secondDegreeAVBlockTypeII: '2nd Degree AV Block (Type II)',
  secondDegreeAVBlockTypeIIDesc: 'Intermittent dropped beats with partial AV block',
  thirdDegreeAVBlock: '3rd Degree AV Block',
  thirdDegreeAVBlockDesc: 'Complete AV dissociation, ventricular escape at 40 BPM',
  leftBundleBranchBlock: 'Left Bundle Branch Block',
  leftBundleBranchBlockDesc: 'Delayed left ventricular activation',
  wpwSyndrome: 'WPW Syndrome',
  wpwSyndromeDesc: 'Accessory pathway with pre-excitation, short refractory period',
} as const;
