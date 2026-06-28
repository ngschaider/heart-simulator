/**
 * Control Panel Component
 * Slice 13: Parameter sliders and lead selector wired to the Zustand store.
 *
 * Provides labeled sliders for conduction velocity and heart rate,
 * plus a lead selector dropdown. Changes propagate to the simulation
 * and ECG display in real time via the store.
 */
import React, { useState } from 'react';
import { useSimulatorStore } from '../../store';
import { STRINGS } from '../../constants/strings';
import { DEFAULT_SLICING_PLANE, PREDEFINED_BLOCK_REGIONS, PRESETS, LEAD_MODES } from '../../constants/simulation';
import type { LeadMode, MeshCutMode } from '../../types';

// ── SliderRow ────────────────────────────────────────────────────────────────

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}) => {
  return (
    <div style={sliderRowStyle}>
      <div style={sliderLabelRowStyle}>
        <label style={sliderLabelStyle}>{label}</label>
        <span style={sliderValueStyle}>
          {value} {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={sliderInputStyle}
      />
    </div>
  );
};

// ── Styles ───────────────────────────────────────────────────────────────────

const sliderRowStyle: React.CSSProperties = {
  marginBottom: '16px',
};

const sliderLabelRowStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: '4px',
};

const sliderLabelStyle: React.CSSProperties = {
  fontSize: '0.85rem',
  fontWeight: 500,
  color: '#ccc',
};

const sliderValueStyle: React.CSSProperties = {
  fontSize: '0.8rem',
  color: '#999',
  fontFamily: 'monospace',
};

const sliderInputStyle: React.CSSProperties = {
  width: '100%',
  height: '6px',
  borderRadius: '3px',
  background: '#333',
  outline: 'none',
  cursor: 'pointer',
  accentColor: '#4a6cf7',
};

const sectionStyle: React.CSSProperties = {
  marginBottom: '20px',
};

const sectionTitleStyle: React.CSSProperties = {
  fontSize: '0.75rem',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  color: '#666',
  marginBottom: '10px',
  paddingBottom: '4px',
  borderBottom: '1px solid #2a2a3e',
};

const selectStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  background: '#0a0a1a',
  color: '#ccc',
  border: '1px solid #333',
  borderRadius: '4px',
  fontSize: '0.85rem',
  cursor: 'pointer',
  outline: 'none',
};

const blockButtonActiveStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  background: '#7c2d2d',
  color: '#ffcccc',
  border: '1px solid #c0392b',
  borderRadius: '4px',
  fontSize: '0.82rem',
  cursor: 'pointer',
  textAlign: 'left',
  marginBottom: '6px',
};

const blockButtonInactiveStyle: React.CSSProperties = {
  ...blockButtonActiveStyle,
  background: '#1a1a2e',
  color: '#999',
  border: '1px solid #333',
};

const BLOCK_LABELS: Record<string, string> = {
  'av-node':      STRINGS.avNode,
  'left-bundle':  STRINGS.leftBundle,
  'right-bundle': STRINGS.rightBundle,
};

const SLICE_ORIENTATIONS: { label: string; normal: [number, number, number] }[] = [
  { label: STRINGS.axial,    normal: [0, 0, 1] },
  { label: STRINGS.coronal,  normal: [0, 1, 0] },
  { label: STRINGS.sagittal, normal: [1, 0, 0] },
];

const sliceOrientationButtonStyle: React.CSSProperties = {
  flex: 1,
  padding: '6px 4px',
  background: '#0a0a1a',
  color: '#aaa',
  border: '1px solid #333',
  borderRadius: '4px',
  fontSize: '0.72rem',
  cursor: 'pointer',
  textAlign: 'center',
};

const meshCutButtonBaseStyle: React.CSSProperties = {
  flex: 1,
  padding: '6px 4px',
  border: '1px solid #333',
  borderRadius: '4px',
  fontSize: '0.72rem',
  cursor: 'pointer',
  textAlign: 'center',
};

const meshCutButtonInactiveStyle: React.CSSProperties = {
  ...meshCutButtonBaseStyle,
  background: '#0a0a1a',
  color: '#aaa',
};

const meshCutButtonActiveStyle: React.CSSProperties = {
  ...meshCutButtonBaseStyle,
  background: '#1a2a4a',
  color: '#88aaff',
  border: '1px solid #4a6cf7',
};

const MESH_CUT_MODES: { label: string; mode: MeshCutMode }[] = [
  { label: STRINGS.noCut,    mode: 'none' },
  { label: STRINGS.cutFront, mode: 'front' },
  { label: STRINGS.cutBack,  mode: 'back' },
];

// ── ControlPanel ─────────────────────────────────────────────────────────────

export const ControlPanel: React.FC = () => {
  const [selectedPresetId, setSelectedPresetId] = useState('');

  const conductionVelocity = useSimulatorStore(
    (s) => s.simulationParams.conductionVelocity
  );
  const heartRate = useSimulatorStore((s) => s.simulationParams.heartRate);
  const leadMode = useSimulatorStore((s) => s.ecgConfig.leadMode);
  const blockRegions = useSimulatorStore((s) => s.blockRegions);
  const isRunning = useSimulatorStore((s) => s.isRunning);

  const setConductionVelocity = useSimulatorStore(
    (s) => s.setConductionVelocity
  );
  const setHeartRate = useSimulatorStore((s) => s.setHeartRate);
  const setLeadMode = useSimulatorStore((s) => s.setLeadMode);
  const toggleRunning = useSimulatorStore((s) => s.toggleRunning);
  const setSlicingPlane = useSimulatorStore((s) => s.setSlicingPlane);
  const resetSlicingPlane = useSimulatorStore((s) => s.resetSlicingPlane);
  const meshCutMode = useSimulatorStore((s) => s.meshCutMode);
  const setMeshCutMode = useSimulatorStore((s) => s.setMeshCutMode);
  const addBlockRegion = useSimulatorStore((s) => s.addBlockRegion);
  const removeBlockRegion = useSimulatorStore((s) => s.removeBlockRegion);
  const loadPreset = useSimulatorStore((s) => s.loadPreset);

  const handlePresetChange = (id: string) => {
    setSelectedPresetId(id);
    const preset = PRESETS.find((p) => p.id === id);
    if (preset) {
      loadPreset(preset.params, preset.slicingPlane);
    }
  };

  const toggleBlock = (id: string) => {
    const isActive = blockRegions.some((r) => r.id === id);
    if (isActive) {
      removeBlockRegion(id);
    } else {
      const template = PREDEFINED_BLOCK_REGIONS.find((r) => r.id === id);
      if (template) addBlockRegion({ ...template });
    }
  };

  return (
    <div style={{ padding: '16px', color: '#fff', background: '#1a1a2e' }}>
      {/* Simulation Control */}
      <div style={{ ...sectionStyle, marginBottom: '16px' }}>
        <button
          onClick={toggleRunning}
          style={{
            width: '100%',
            padding: '10px',
            background: isRunning ? '#1a3a1a' : '#3a1a1a',
            color: isRunning ? '#66ff66' : '#ff6666',
            border: `1px solid ${isRunning ? '#2a6a2a' : '#6a2a2a'}`,
            borderRadius: '6px',
            fontSize: '0.9rem',
            fontWeight: 600,
            cursor: 'pointer',
            letterSpacing: '0.04em',
          }}
        >
          {isRunning ? `⏸ ${STRINGS.pauseSimulation}` : `▶ ${STRINGS.resumeSimulation}`}
        </button>
      </div>

      {/* Presets */}
      <div style={sectionStyle}>
        <div style={sectionTitleStyle}>{STRINGS.presets}</div>
        <select
          value={selectedPresetId}
          onChange={(e) => handlePresetChange(e.target.value)}
          style={selectStyle}
        >
          <option value="">{STRINGS.selectPreset}</option>
          {PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {STRINGS[preset.nameKey as keyof typeof STRINGS]}
            </option>
          ))}
        </select>
      </div>

      {/* Simulation Parameters */}
      <div style={sectionStyle}>
        <div style={sectionTitleStyle}>Parameters</div>

        <SliderRow
          label={STRINGS.conductionVelocity}
          value={conductionVelocity}
          min={100}
          max={2000}
          step={10}
          unit="mm/s"
          onChange={setConductionVelocity}
        />

        <SliderRow
          label={STRINGS.heartRate}
          value={heartRate}
          min={20}
          max={220}
          step={1}
          unit={STRINGS.bpm}
          onChange={setHeartRate}
        />
      </div>

      {/* ECG Mode Selector */}
      <div style={sectionStyle}>
        <div style={sectionTitleStyle}>{STRINGS.leadModeSelector}</div>
        <select
          value={leadMode}
          onChange={(e) => setLeadMode(e.target.value as LeadMode)}
          style={selectStyle}
        >
          {LEAD_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>

      {/* Slicing Plane */}
      <div style={sectionStyle}>
        <div style={sectionTitleStyle}>{STRINGS.slicingPlane}</div>
        <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
          {SLICE_ORIENTATIONS.map(({ label, normal }) => (
            <button
              key={label}
              onClick={() => setSlicingPlane({ normal, point: DEFAULT_SLICING_PLANE.point })}
              style={sliceOrientationButtonStyle}
              title={label}
            >
              {label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
          {MESH_CUT_MODES.map(({ label, mode }) => (
            <button
              key={mode}
              onClick={() => setMeshCutMode(mode)}
              style={meshCutMode === mode ? meshCutButtonActiveStyle : meshCutButtonInactiveStyle}
            >
              {label}
            </button>
          ))}
        </div>
        <button onClick={resetSlicingPlane} style={blockButtonInactiveStyle}>
          ↺ {STRINGS.resetSlice}
        </button>
      </div>

      {/* Conduction Blocks */}
      <div style={sectionStyle}>
        <div style={sectionTitleStyle}>{STRINGS.blockRegions}</div>
        {PREDEFINED_BLOCK_REGIONS.map((block) => {
          const isActive = blockRegions.some((r) => r.id === block.id);
          return (
            <button
              key={block.id}
              onClick={() => toggleBlock(block.id)}
              style={isActive ? blockButtonActiveStyle : blockButtonInactiveStyle}
            >
              {isActive ? '✕ ' : '+ '}{BLOCK_LABELS[block.id] ?? block.id}
            </button>
          );
        })}
      </div>
    </div>
  );
};
