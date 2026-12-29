import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  WORLD_SCALE,
  coreAngleToWorldYaw,
  toWorldSize,
  toWorldX,
  toWorldZ,
} from '../render/RenderConstants';

describe('V2.3 — RenderConstants Coordinate Mapping', () => {
  it('scales 2D core coordinates (6400x6400 px) to 128x128 m at WORLD_SCALE = 0.02', () => {
    expect(WORLD_SCALE).toBe(0.02);
    expect(toWorldX(3200)).toBeCloseTo(64, 6);
    expect(toWorldX(-3200)).toBeCloseTo(-64, 6);
    expect(toWorldZ(3200)).toBeCloseTo(64, 6);
    expect(toWorldZ(-3200)).toBeCloseTo(-64, 6);
    expect(toWorldSize(6400)).toBeCloseTo(128, 6);
    expect(toWorldSize(50)).toBeCloseTo(1, 6);
  });

  it('maps core facingAngle so local +Z forward rotates to (cos(a), 0, sin(a))', () => {
    const angles = [
      0,                  // East (+X)
      Math.PI * 0.5,      // South (+Y core -> +Z world)
      Math.PI,            // West (-X)
      -Math.PI * 0.5,     // North (-Y core -> -Z world)
      Math.PI * 0.25,     // Southeast
      -Math.PI * 0.75,    // Northwest
    ];
    const up = new Vector3(0, 1, 0);

    for (const a of angles) {
      const yaw = coreAngleToWorldYaw(a);
      const forward = new Vector3(0, 0, 1).applyAxisAngle(up, yaw);
      expect(forward.x).toBeCloseTo(Math.cos(a), 6);
      expect(forward.y).toBeCloseTo(0, 6);
      expect(forward.z).toBeCloseTo(Math.sin(a), 6);
    }
  });
});
