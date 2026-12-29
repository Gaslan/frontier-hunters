import { describe, expect, it } from 'vitest';
import {
  COMPANIONS,
  FIXED_DT,
  UNIT_BODY_RADIUS,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import type { WorldObstacle } from '../core/types';

describe('Solid World Obstacles (Rocks)', () => {
  it('places initial rock obstacles (no walls) clear of camp, main road, horizontal baseline, gates, and enemy spawns', () => {
    const sim = new Simulation();
    const { obstacles, campCenter, campRadius, gates, enemies } =
      sim.getState();

    expect(obstacles.length).toBeGreaterThanOrEqual(20);
    expect(obstacles.every((obs) => obs.kind === 'rock')).toBe(true);

    for (const obs of obstacles) {
      const halfW =
        obs.shape === 'rect' ? (obs.width ?? 0) * 0.5 : (obs.radius ?? 0);
      const halfH =
        obs.shape === 'rect' ? (obs.height ?? 0) * 0.5 : (obs.radius ?? 0);

      // Keep clear of camp interior
      const distCamp = Math.hypot(obs.x - campCenter.x, obs.y - campCenter.y);
      expect(distCamp).toBeGreaterThanOrEqual(campRadius + Math.max(halfW, halfH));

      // Keep central north-south road (x in [710, 890]) completely clear
      const left = obs.x - halfW;
      const right = obs.x + halfW;
      expect(right < 710 || left > 890).toBe(true);

      // Keep horizontal camp baseline (y in [4395, 4505]) clear
      const top = obs.y - halfH;
      const bottom = obs.y + halfH;
      expect(bottom < 4395 || top > 4505).toBe(true);

      // Keep clear of locked gates
      for (const gate of gates) {
        expect(Math.abs(obs.y - gate.gateY)).toBeGreaterThanOrEqual(110);
      }

      // Keep clear of initial enemy spawns
      for (const enemy of enemies) {
        if (obs.shape === 'circle') {
          const d = Math.hypot(enemy.spawnX - obs.x, enemy.spawnY - obs.y);
          expect(d).toBeGreaterThanOrEqual((obs.radius ?? 0) + enemy.radius);
        } else {
          const cx = Math.max(left, Math.min(enemy.spawnX, right));
          const cy = Math.max(top, Math.min(enemy.spawnY, bottom));
          const d = Math.hypot(enemy.spawnX - cx, enemy.spawnY - cy);
          expect(d).toBeGreaterThanOrEqual(enemy.radius);
        }
      }
    }
  });

  it('blocks leader from walking through a rock and lets leader slide around it', () => {
    const rock: WorldObstacle = {
      id: 'test_rock',
      kind: 'rock',
      shape: 'circle',
      zoneId: 1,
      x: 900,
      y: 4450,
      radius: 32,
      variant: 0,
    };
    const sim = new Simulation({ enemies: [], obstacles: [rock] });
    const { leader } = sim.getState();

    // Walk straight +X into the rock for 2 seconds
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }

    const dist = Math.hypot(leader.x - rock.x, leader.y - rock.y);
    expect(dist).toBeGreaterThanOrEqual(
      (rock.radius ?? 0) + UNIT_BODY_RADIUS - 0.5
    );
    expect(leader.x).toBeLessThan(rock.x);

    // Steer diagonally (+X, +Y) to go around the rock
    sim.setInput({ moveX: 0.6, moveY: 0.8 });
    for (let i = 0; i < 180; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.x).toBeGreaterThan(rock.x);
  });

  it('blocks leader from walking through a wall and allows walking around its edge', () => {
    const wall: WorldObstacle = {
      id: 'test_wall',
      kind: 'wall',
      shape: 'rect',
      zoneId: 1,
      x: 900,
      y: 4450,
      width: 28,
      height: 120,
      variant: 0,
    };
    const sim = new Simulation({ enemies: [], obstacles: [wall] });
    const { leader } = sim.getState();

    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }

    const wallLeft = wall.x - (wall.width ?? 0) * 0.5;
    expect(leader.x).toBeLessThanOrEqual(wallLeft - UNIT_BODY_RADIUS + 0.5);

    // Walk down past the bottom edge, then right past the wall
    sim.setInput({ moveX: 0, moveY: 1 });
    for (let i = 0; i < 90; i++) {
      sim.step(FIXED_DT);
    }
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.x).toBeGreaterThan(wall.x + (wall.width ?? 0) * 0.5);
  });

  it('blocks a chasing enemy from passing through a solid rock', () => {
    const rock: WorldObstacle = {
      id: 'enemy_block_rock',
      kind: 'rock',
      shape: 'circle',
      zoneId: 1,
      x: 1260,
      y: 4450,
      radius: 38,
      variant: 0,
    };
    const sim = new Simulation({ enemies: [], obstacles: [rock] });
    const state = sim.getState();
    const { leader, enemies } = state;

    leader.x = 1200;
    leader.y = 4450;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;

    const boar = createEnemyState('rock_boar', 'wild_boar', 1325, 4450);
    boar.aiState = 'CHASE';
    enemies.push(boar);

    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }

    const dist = Math.hypot(boar.x - rock.x, boar.y - rock.y);
    expect(dist).toBeGreaterThanOrEqual((rock.radius ?? 0) + boar.radius - 0.5);
    expect(boar.x).toBeGreaterThan(rock.x);
  });

  it('blocks ground companion (hound) at a rock while allowing air companion (hawk) to fly over it', () => {
    const rock: WorldObstacle = {
      id: 'comp_rock',
      kind: 'rock',
      shape: 'circle',
      zoneId: 1,
      x: 1260,
      y: 4450,
      radius: 40,
      variant: 0,
    };

    const runCompanionTest = (typeId: 'hound' | 'hawk') => {
      const sim = new Simulation({ enemies: [], obstacles: [rock] });
      const state = sim.getState();
      state.bank.leather = COMPANIONS[typeId].unlockCostLeather;
      expect(sim.unlockCompanion(typeId)).toBe(true);

      const { leader, companions, enemies } = state;
      leader.x = 1200;
      leader.y = 4450;
      leader.leftHand.cooldownRemaining = 999;
      leader.rightHand.cooldownRemaining = 999;

      const comp = companions[0];
      comp.x = 1205;
      comp.y = 4450;

      const target = createEnemyState('comp_target', 'wild_boar', 1335, 4450);
      target.patrolWaitTimer = 20;
      target.aiState = 'CHASE';
      // Freeze target behind the rock so the hawk must fly all the way across the rock (x > 1300) to hit it
      target.status.stunTimer = 5;
      enemies.push(target);

      for (let i = 0; i < 120; i++) {
        sim.step(FIXED_DT);
      }
      return comp.x;
    };

    const houndX = runCompanionTest('hound');
    const hawkX = runCompanionTest('hawk');

    expect(houndX).toBeLessThanOrEqual(rock.x - (rock.radius ?? 0) - 11);
    expect(hawkX).toBeGreaterThan(rock.x + (rock.radius ?? 0));
  });
});
