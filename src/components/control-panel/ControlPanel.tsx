/**
 * Control Panel Component
 * Slice 13 will implement parameter sliders and lead selector.
 */
import React from 'react';
import { STRINGS } from '../../constants/strings';

export const ControlPanel: React.FC = () => {
  return (
    <div style={{ padding: '16px', color: '#fff', background: '#1a1a2e' }}>
      <h3>{STRINGS.presets}</h3>
      <p>Control panel coming in Slice 13.</p>
    </div>
  );
};
