import { describe, expect, it } from 'vitest';
import {
  COMPANIONS,
  FIXED_DT,
  UNIT_BODY_RADIUS,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import type { MapObstacle } from '../core/types';

describe('Solid World Obstacles (V2.1 MapObstacle)', () => {
  it('places rock_wall, lake, and tree obstacles clear of camp, gates, and enemy spawns', () => {
    const sim = new Simulation();
    const { obstacles, campCenter, campRadius, gates, enemies } =
      sim.getState();

    const rockWalls = obstacles.filter((o) => o.kind === 'rock_wall');
    const lakes = obstacles.filter((o) => o.kind === 'lake');
    const trees = obstacles.filter((o) => o.kind === 'tree');

    expect(rockWalls.length).toBeGreaterThanOrEqual(40);
    expect(lakes.length).toBeGreaterThanOrEqual(5);
    expect(trees.length).toBeGreaterThanOrEqual(100);

    for (const obs of obstacles) {
      // Keep clear of camp interior
      const distCamp = Math.hypot(obs.x - campCenter.x, obs.y - campCenter.y);
      expect(distCamp).toBeGreaterThanOrEqual(campRadius + obs.radius);

      // Keep clear of initial enemy spawns
      for (const enemy of enemies) {
        const d = Math.hypot(enemy.spawnX - obs.x, enemy.spawnY - obs.y);
        expect(d).toBeGreaterThanOrEqual(obs.radius + enemy.radius - 1);
      }
    }

    // Verify gates are kept clear of trees so passages stay open when unlocked
    for (const tree of trees) {
      for (const gate of gates) {
        expect(Math.hypot(tree.x - gate.x, tree.y - gate.y)).toBeGreaterThanOrEqual(
          150
        );
      }
    }
  });

  it('blocks leader from walking through a rock_wall and lets leader slide around it', () => {
    const rock: MapObstacle = {
      id: 'test_rock',
      kind: 'rock_wall',
      x: 100,
      y: 0,
      radius: 32,
      height: 1.9,
      blocksAir: false,
      blocksProjectiles: true,
    };
    const sim = new Simulation({ enemies: [], obstacles: [rock], roads: [], gates: [] });
    const { leader } = sim.getState();

    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }

    const dist = Math.hypot(leader.x - rock.x, leader.y - rock.y);
    expect(dist).toBeGreaterThanOrEqual(rock.radius + UNIT_BODY_RADIUS - 0.5);
    expect(leader.x).toBeLessThan(rock.x);

    // Steer diagonally (+X, +Y) to go around the rock
    sim.setInput({ moveX: 0.6, moveY: 0.8 });
    for (let i = 0; i < 180; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.x).toBeGreaterThan(rock.x);
  });

  it('blocks a chasing enemy from passing through a solid rock_wall', () => {
    const rock: MapObstacle = {
      id: 'enemy_block_rock',
      kind: 'rock_wall',
      x: 120,
      y: -700,
      radius: 38,
      height: 2.0,
      blocksAir: false,
      blocksProjectiles: true,
    };
    const sim = new Simulation({ enemies: [], obstacles: [rock], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    leader.x = 40;
    leader.y = -700;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;

    const boar = createEnemyState('rock_boar', 'wild_boar', 190, -700);
    boar.aiState = 'CHASE';
    enemies.push(boar);

    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }

    const dist = Math.hypot(boar.x - rock.x, boar.y - rock.y);
    expect(dist).toBeGreaterThanOrEqual(rock.radius + boar.radius - 0.5);
  });

  it('blocks ground companion (hound) at a rock_wall while allowing air companion (hawk) to fly over it', () => {
    const rock: MapObstacle = {
      id: 'comp_rock',
      kind: 'rock_wall',
      x: 100,
      y: -700,
      radius: 40,
      height: 2.1,
      blocksAir: false,
      blocksProjectiles: true,
    };

    const runCompanionTest = (typeId: 'hound' | 'hawk') => {
      const sim = new Simulation({ enemies: [], obstacles: [rock], roads: [], gates: [] });
      const state = sim.getState();
      state.bank.leather = COMPANIONS[typeId].unlockCostLeather;
      expect(sim.unlockCompanion(typeId)).toBe(true);

      const { leader, companions, enemies } = state;
      leader.x = 40;
      leader.y = -700;
      leader.leftHand.cooldownRemaining = 999;
      leader.rightHand.cooldownRemaining = 999;

      const comp = companions[0];
      comp.x = 45;
      comp.y = -700;

      const target = createEnemyState('comp_target', 'wild_boar', 175, -700);
      target.patrolWaitTimer = 20;
      target.aiState = 'CHASE';
      target.status.stunTimer = 5;
      enemies.push(target);

      for (let i = 0; i < 120; i++) {
        sim.step(FIXED_DT);
      }
      return comp.x;
    };

    const houndX = runCompanionTest('hound');
    const hawkX = runCompanionTest('hawk');

    expect(houndX).toBeLessThanOrEqual(rock.x - rock.radius - 11);
    expect(hawkX).toBeGreaterThan(rock.x + rock.radius);
  });
});
