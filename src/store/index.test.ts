import { describe, it, expect, beforeEach } from 'vitest';
import { useSimulatorStore } from './index';

beforeEach(() => {
  useSimulatorStore.setState({ meshCutMode: 'none' });
});

describe('meshCutMode', () => {
  it('defaults to none', () => {
    expect(useSimulatorStore.getState().meshCutMode).toBe('none');
  });

  it('setMeshCutMode sets front', () => {
    useSimulatorStore.getState().setMeshCutMode('front');
    expect(useSimulatorStore.getState().meshCutMode).toBe('front');
  });

  it('setMeshCutMode sets back', () => {
    useSimulatorStore.getState().setMeshCutMode('back');
    expect(useSimulatorStore.getState().meshCutMode).toBe('back');
  });

  it('setMeshCutMode resets to none', () => {
    useSimulatorStore.getState().setMeshCutMode('front');
    useSimulatorStore.getState().setMeshCutMode('none');
    expect(useSimulatorStore.getState().meshCutMode).toBe('none');
  });
});
