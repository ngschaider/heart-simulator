import { describe, it, expect } from 'vitest';
import { labelsToMask } from './engine';

describe('labelsToMask', () => {
  it('maps active wall labels (1,3,5,7,9) to 255', () => {
    for (const label of [1, 3, 5, 7, 9]) {
      const labels = new Uint8Array([label]);
      expect(labelsToMask(labels)[0]).toBe(255);
    }
  });

  it('maps cavity labels (2,4,6,8) to 0', () => {
    for (const label of [2, 4, 6, 8]) {
      const labels = new Uint8Array([label]);
      expect(labelsToMask(labels)[0]).toBe(0);
    }
  });

  it('maps outside label (0) to 0', () => {
    const labels = new Uint8Array([0]);
    expect(labelsToMask(labels)[0]).toBe(0);
  });

  it('mixed-label volume produces expected binary mask with no cross-contamination', () => {
    // LV wall, LV cavity, outside, RV wall, IVS
    const labels = new Uint8Array([1, 2, 0, 3, 9]);
    const mask = labelsToMask(labels);
    expect(Array.from(mask)).toEqual([255, 0, 0, 255, 255]);
  });
});
