/**
 * ECG Display Component
 * Slice 12 will implement Canvas 2D waveform rendering with measurement button.
 */
import React from 'react';
import { STRINGS } from '../../constants/strings';

export const ECGDisplay: React.FC = () => {
  return (
    <div
      style={{
        padding: '16px',
        background: '#0a0a1a',
        color: '#666',
        textAlign: 'center',
      }}
    >
      <button style={{ padding: '8px 16px', cursor: 'pointer' }}>
        {STRINGS.measureECG}
      </button>
      <p>ECG Display (Slice 12)</p>
    </div>
  );
};
