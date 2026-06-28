import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { meshCutModeToClippingPlane } from './mesh-cut';

const POINT: [number, number, number] = [0, 0, 0.5];
const NORMAL: [number, number, number] = [0, 0, 1];

describe('meshCutModeToClippingPlane', () => {
  it('returns null for none', () => {
    expect(meshCutModeToClippingPlane(POINT, NORMAL, 'none')).toBeNull();
  });

  it('front clips the normal-facing side', () => {
    const plane = meshCutModeToClippingPlane(POINT, NORMAL, 'front')!;
    expect(plane).toBeInstanceOf(THREE.Plane);
    // z=1.0 is on the normal-facing side (z > 0.5) → clipped (distance < 0)
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, 1.0))).toBeLessThan(0);
    // z=0.0 is behind the plane (z < 0.5) → kept (distance > 0)
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, 0.0))).toBeGreaterThan(0);
    // z=0.5 is on the plane → distance ≈ 0
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, 0.5))).toBeCloseTo(0);
  });

  it('back clips the opposite side', () => {
    const plane = meshCutModeToClippingPlane(POINT, NORMAL, 'back')!;
    expect(plane).toBeInstanceOf(THREE.Plane);
    // z=0.0 is behind the plane (opposite of normal) → clipped (distance < 0)
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, 0.0))).toBeLessThan(0);
    // z=1.0 is on the normal-facing side → kept (distance > 0)
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, 1.0))).toBeGreaterThan(0);
    // z=0.5 is on the plane → distance ≈ 0
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, 0.5))).toBeCloseTo(0);
  });

  it('front and back are complementary', () => {
    const front = meshCutModeToClippingPlane(POINT, NORMAL, 'front')!;
    const back = meshCutModeToClippingPlane(POINT, NORMAL, 'back')!;
    expect(front.normal.dot(back.normal)).toBeCloseTo(-1);
    expect(front.constant).toBeCloseTo(-back.constant);
  });

  it('normalizes the input normal', () => {
    const unit = meshCutModeToClippingPlane([0, 0, 0], [0, 0, 1], 'front')!;
    const scaled = meshCutModeToClippingPlane([0, 0, 0], [0, 0, 3], 'front')!;
    expect(unit.normal.x).toBeCloseTo(scaled.normal.x);
    expect(unit.normal.y).toBeCloseTo(scaled.normal.y);
    expect(unit.normal.z).toBeCloseTo(scaled.normal.z);
    expect(unit.constant).toBeCloseTo(scaled.constant);
  });

  it('non-axis-aligned normal is handled correctly', () => {
    const diag: [number, number, number] = [1, 1, 0];
    const pt: [number, number, number] = [1, 1, 0];
    const plane = meshCutModeToClippingPlane(pt, diag, 'back')!;
    // origin is behind the plane (opposite of (1,1,0) direction from pt)
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, 0))).toBeLessThan(0);
    // a point further along normal is kept
    expect(plane.distanceToPoint(new THREE.Vector3(2, 2, 0))).toBeGreaterThan(0);
  });
});
