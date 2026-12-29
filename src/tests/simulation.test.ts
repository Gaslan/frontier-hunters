import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  LEADER_BASE_SPEED,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../core/BalanceConfig';
import { Simulation } from '../core/Simulation';

describe('Simulation (Faz 0)', () => {
  it('moves leader by LEADER_BASE_SPEED along +X after 60 fixed steps (1s)', () => {
    const sim = new Simulation();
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
    const sim = new Simulation({ enemies: [] });
    // Unlock all gates in this test to verify outer world wall clamping
    for (const gate of sim.getState().gates) {
      gate.isUnlocked = true;
    }

    // Right boundary
    const maxHorizSteps = Math.ceil((WORLD_WIDTH / LEADER_BASE_SPEED) / FIXED_DT) + 120;
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < maxHorizSteps; i++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getState().leader.x).toBe(WORLD_WIDTH);

    // Bottom boundary
    const maxVertSteps = Math.ceil((WORLD_HEIGHT / LEADER_BASE_SPEED) / FIXED_DT) + 120;
    sim.setInput({ moveX: 0, moveY: 1 });
    for (let i = 0; i < maxVertSteps; i++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getState().leader.y).toBe(WORLD_HEIGHT);

    // Left boundary
    sim.setInput({ moveX: -1, moveY: 0 });
    for (let i = 0; i < maxHorizSteps; i++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getState().leader.x).toBe(0);

    // Top boundary
    sim.setInput({ moveX: 0, moveY: -1 });
    for (let i = 0; i < maxVertSteps; i++) {
      sim.step(FIXED_DT);
    }
    expect(sim.getState().leader.y).toBe(0);
  });

  it('normalizes diagonal input with magnitude > 1 so distance never exceeds LEADER_BASE_SPEED', () => {
    const sim = new Simulation();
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
