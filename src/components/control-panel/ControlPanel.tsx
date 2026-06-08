/**
 * Control Panel Component
 * Slice 13: Parameter sliders and lead selector wired to the Zustand store.
 *
 * Provides labeled sliders for conduction velocity and heart rate,
 * plus a lead selector dropdown. Changes propagate to the simulation
 * and ECG display in real time via the store.
 */
import React from 'react';
import { useSimulatorStore } from '../../store';
import { STRINGS } from '../../constants/strings';
import { ALL_LEADS } from '../../constants/simulation';
import type { Lead } from '../../types';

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

// ── ControlPanel ─────────────────────────────────────────────────────────────

export const ControlPanel: React.FC = () => {
  const conductionVelocity = useSimulatorStore(
    (s) => s.simulationParams.conductionVelocity
  );
  const heartRate = useSimulatorStore((s) => s.simulationParams.heartRate);
  const lead = useSimulatorStore((s) => s.ecgConfig.lead);

  const setConductionVelocity = useSimulatorStore(
    (s) => s.setConductionVelocity
  );
  const setHeartRate = useSimulatorStore((s) => s.setHeartRate);
  const setLead = useSimulatorStore((s) => s.setLead);

  return (
    <div style={{ padding: '16px', color: '#fff', background: '#1a1a2e' }}>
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

      {/* ECG Lead Selector */}
      <div style={sectionStyle}>
        <div style={sectionTitleStyle}>{STRINGS.leadSelector}</div>
        <select
          value={lead}
          onChange={(e) => setLead(e.target.value as Lead)}
          style={selectStyle}
        >
          {ALL_LEADS.map((l) => (
            <option key={l} value={l}>
              Lead {l}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};
