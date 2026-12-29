import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  LEADER_BASE_SPEED,
  UNIT_BODY_RADIUS,
  WORLD_MAX_X,
  WORLD_MAX_Y,
  WORLD_MIN_X,
  WORLD_MIN_Y,
} from '../core/BalanceConfig';
import { Simulation } from '../core/Simulation';

describe('Simulation (Faz 0)', () => {
  it('moves leader by LEADER_BASE_SPEED along +X after 60 fixed steps (1s)', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const initial = sim.getState();
    const startX = initial.leader.x;
    const startY = initial.leader.y;

    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    const after = sim.getState();
    expect(after.leader.x).toBeCloseTo(startX + LEADER_BASE_SPEED, 4);
    expect(after.leader.y).toBeCloseTo(startY, 4);
    expect(after.leader.facingAngle).toBeCloseTo(0, 6);
    expect(after.time).toBeCloseTo(1, 6);
  });

  it('clamps leader within all four world boundaries', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const halfSpan = WORLD_MAX_X;

    // Right boundary
    const maxHorizSteps = Math.ceil((halfSpan * 2 / LEADER_BASE_SPEED) / FIXED_DT) + 120;
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < maxHorizSteps; i++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getState().leader.x).toBe(WORLD_MAX_X - UNIT_BODY_RADIUS);

    // Bottom boundary
    const maxVertSteps = Math.ceil(((WORLD_MAX_Y - WORLD_MIN_Y) / LEADER_BASE_SPEED) / FIXED_DT) + 120;
    sim.setInput({ moveX: 0, moveY: 1 });
    for (let i = 0; i < maxVertSteps; i++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getState().leader.y).toBe(WORLD_MAX_Y - UNIT_BODY_RADIUS);

    // Left boundary
    sim.setInput({ moveX: -1, moveY: 0 });
    for (let i = 0; i < maxHorizSteps; i++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getState().leader.x).toBe(WORLD_MIN_X + UNIT_BODY_RADIUS);

    // Top boundary
    sim.setInput({ moveX: 0, moveY: -1 });
    for (let i = 0; i < maxVertSteps; i++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getState().leader.y).toBe(WORLD_MIN_Y + UNIT_BODY_RADIUS);
  });

  it('normalizes diagonal input with magnitude > 1 so distance never exceeds LEADER_BASE_SPEED', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const startX = sim.getState().leader.x;
    const startY = sim.getState().leader.y;

    sim.setInput({ moveX: 1, moveY: 1 });
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    const dx = sim.getState().leader.x - startX;
    const dy = sim.getState().leader.y - startY;
    const dist = Math.hypot(dx, dy);

    expect(dist).toBeCloseTo(LEADER_BASE_SPEED, 4);
    expect(sim.getState().leader.facingAngle).toBeCloseTo(Math.PI / 4, 6);
  });
});
