import { describe, expect, it } from 'vitest';
import {
  COMPANION_BODY_RADIUS,
  FIXED_DT,
  GATE_INTERACT_DISTANCE,
  LEADER_BASE_SPEED,
  ROAD_SPEED_BONUS,
  SPATIAL_CELL_SIZE,
  UNIT_BODY_RADIUS,
  ZONES,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import { SpatialGrid } from '../core/SpatialGrid';
import type { MapObstacle, RoadPolyline, SpatialItem, ZoneGateState } from '../core/types';

describe('V2.1 — 4-Way 6400×6400 Map, Natural Obstacles, Roads, Sliding Collision & Chunk Sleep', () => {
  it('supports negative coordinates accurately in SpatialGrid', () => {
    const grid = new SpatialGrid<SpatialItem>(SPATIAL_CELL_SIZE);
    const items: SpatialItem[] = [
      { id: 'nw_near', x: -2400, y: -1800 },
      { id: 'nw_edge', x: -2300, y: -1800 },
      { id: 'nw_far', x: -2299, y: -1800 },
      { id: 'origin', x: 0, y: 0 },
      { id: 'se_far', x: 3100, y: 3100 },
    ];
    for (const item of items) {
      grid.insert(item);
    }

    const found = grid.queryRadius(-2400, -1800, 100).map((i) => i.id).sort();
    expect(found).toEqual(['nw_edge', 'nw_near']);
    expect(grid.queryRadius(3100, 3100, 20).map((i) => i.id)).toEqual(['se_far']);
  });

  it('prevents penetration and slides leader smoothly along a rock_wall on diagonal impact', () => {
    const rock: MapObstacle = {
      id: 'test_rock_wall',
      kind: 'rock_wall',
      x: 120,
      y: 0,
      radius: 48,
      height: 2.0,
      blocksAir: false,
      blocksProjectiles: true,
    };
    const sim = new Simulation({ enemies: [], obstacles: [rock], roads: [], gates: [] });
    const { leader } = sim.getState();
    leader.x = 40;
    leader.y = 12;

    // Walk diagonally (+X, +Y) directly into the side of the rock wall
    sim.setInput({ moveX: 0.7, moveY: 0.7 });
    let minObservedDist = Infinity;
    for (let i = 0; i < 150; i++) {
      sim.step(FIXED_DT);
      const dist = Math.hypot(leader.x - rock.x, leader.y - rock.y);
      if (dist < minObservedDist) {
        minObservedDist = dist;
      }
    }

    // Never penetrates inside rock radius + UNIT_BODY_RADIUS
    expect(minObservedDist).toBeGreaterThanOrEqual(
      rock.radius + UNIT_BODY_RADIUS - 0.5
    );
    // Slides tangentially past the rock instead of stopping dead
    expect(leader.y).toBeGreaterThan(rock.y + rock.radius * 0.5);
    expect(leader.x).toBeGreaterThan(rock.x);
  });

  it('blocks ground leader and hound at lake while allowing hawk and arrows to cross lake', () => {
    const lake: MapObstacle = {
      id: 'test_lake',
      kind: 'lake',
      x: 140,
      y: 0,
      radius: 60,
      blocksAir: false,
      blocksProjectiles: false,
    };
    const rock: MapObstacle = {
      id: 'test_blocking_rock',
      kind: 'rock_wall',
      x: 0,
      y: -140,
      radius: 45,
      height: 2.1,
      blocksAir: false,
      blocksProjectiles: true,
    };

    const sim = new Simulation({ enemies: [], obstacles: [lake, rock], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, worldMap } = state;

    // Projectile line-of-sight rule: lake passes arrows, rock_wall blocks arrows
    expect(worldMap.isLineBlockedByProjectileObstacle(0, 0, 280, 0)).toBe(false);
    expect(worldMap.isLineBlockedByProjectileObstacle(0, 0, 0, -280)).toBe(true);

    // Ground leader cannot enter the lake
    leader.x = 20;
    leader.y = 0;
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }
    const leaderDist = Math.hypot(leader.x - lake.x, leader.y - lake.y);
    expect(leaderDist).toBeGreaterThanOrEqual(lake.radius + UNIT_BODY_RADIUS - 0.5);
    expect(leader.x).toBeLessThan(lake.x);

    // Companion comparison: hound blocked at lake, hawk flies right across
    // Placed outside CAMP_RADIUS (220) and within both hound (135) & hawk (160) aggroRange.
    const runCompanion = (typeId: 'hound' | 'hawk'): { x: number; lakeRight: number; lakeLeft: number } => {
      const compLake: MapObstacle = {
        id: 'comp_lake',
        kind: 'lake',
        x: 125,
        y: -500,
        radius: 35,
        blocksAir: false,
        blocksProjectiles: false,
      };
      const cSim = new Simulation({
        enemies: [],
        obstacles: [compLake],
        roads: [],
        gates: [],
      });
      const cState = cSim.getState();
      cState.bank.leather = 100;
      cSim.unlockCompanion(typeId);
      cState.leader.x = 70;
      cState.leader.y = -500;
      cState.leader.leftHand.cooldownRemaining = 999;
      cState.leader.rightHand.cooldownRemaining = 999;

      const comp = cState.companions[0];
      comp.x = 75;
      comp.y = -500;

      const target = createEnemyState('lake_target', 'wild_boar', 200, -500);
      target.patrolWaitTimer = 20;
      target.aiState = 'CHASE';
      target.status.stunTimer = 5;
      cState.enemies.push(target);

      for (let i = 0; i < 120; i++) {
        cSim.step(FIXED_DT);
      }
      return {
        x: comp.x,
        lakeLeft: compLake.x - compLake.radius,
        lakeRight: compLake.x + compLake.radius,
      };
    };

    const houndRes = runCompanion('hound');
    const hawkRes = runCompanion('hawk');
    expect(houndRes.x).toBeLessThanOrEqual(
      houndRes.lakeLeft - COMPANION_BODY_RADIUS + 0.5
    );
    expect(hawkRes.x).toBeGreaterThan(hawkRes.lakeRight);
  });

  it('grants exactly +10% movement speed bonus while leader is on a RoadPolyline', () => {
    const road: RoadPolyline = {
      id: 'straight_test_road',
      width: 100,
      points: [
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
      ],
    };

    const simRoad = new Simulation({ enemies: [], obstacles: [], roads: [road], gates: [] });
    const simOff = new Simulation({ enemies: [], obstacles: [], roads: [road], gates: [] });
    simOff.getState().leader.y = 400; // Far off the road

    simRoad.setInput({ moveX: 1, moveY: 0 });
    simOff.setInput({ moveX: 1, moveY: 0 });

    for (let i = 0; i < 60; i++) {
      simRoad.step(FIXED_DT);
      simOff.step(FIXED_DT);
    }

    expect(simRoad.getState().leaderOnRoad).toBe(true);
    expect(simOff.getState().leaderOnRoad).toBe(false);
    expect(simRoad.getState().leader.x).toBeCloseTo(
      LEADER_BASE_SPEED * (1 + ROAD_SPEED_BONUS),
      3
    );
    expect(simOff.getState().leader.x).toBeCloseTo(LEADER_BASE_SPEED, 3);
    expect(simRoad.getState().leader.x / simOff.getState().leader.x).toBeCloseTo(
      1 + ROAD_SPEED_BONUS,
      4
    );
  });

  it('blocks passage at a locked gate, enforces 200px unlock distance, and opens freely once unlocked', () => {
    const gate: ZoneGateState = {
      id: 'gate_east',
      zoneToUnlock: 2,
      name: 'Kaya Göçüğü',
      x: 500,
      y: 0,
      width: 48,
      height: 220,
      orientation: 'vertical',
      requiredBossId: 'boss_redback',
      cost: { ...ZONES[2].gateCost },
      isUnlocked: false,
    };
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [gate] });
    const state = sim.getState();

    // Prepare boss kill & resources
    state.defeatedBosses.push('boss_redback');
    state.bank.leather = ZONES[2].gateCost.leather;
    state.bank.iron = ZONES[2].gateCost.iron;
    state.bank.gold = ZONES[2].gateCost.gold;

    // Leader at (0, 0) is 500px away (> 200px) -> unlock must fail
    expect(sim.unlockZoneGate(2)).toBe(false);

    // Walk east into the locked gate -> stopped outside its left edge
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 360; i++) {
      sim.step(FIXED_DT);
    }
    const gateLeft = gate.x - gate.width * 0.5;
    expect(state.leader.x).toBeLessThanOrEqual(gateLeft - UNIT_BODY_RADIUS + 0.5);
    expect(Math.hypot(state.leader.x - gate.x, state.leader.y - gate.y)).toBeLessThanOrEqual(
      GATE_INTERACT_DISTANCE
    );

    // Now unlock succeeds and walking east passes right through
    expect(sim.unlockZoneGate(2)).toBe(true);
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }
    expect(state.leader.x).toBeGreaterThan(gate.x + gate.width);
    expect(state.currentZone).toBe(2);
  });

  it('sleeps enemies in distant chunks and wakes them when leader enters an adjacent chunk', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, enemies, worldMap } = state;

    // Leader is at (0, 0) -> chunk (0, 0); enemy at (0, -2400) -> chunk (0, -3) (sleeping!)
    const distant = createEnemyState('distant_boar', 'wild_boar', 0, -2400);
    distant.patrolWaitTimer = 0;
    enemies.push(distant);

    expect(worldMap.isChunkActive(distant.x, distant.y, leader.x, leader.y)).toBe(false);

    const startX = distant.x;
    const startY = distant.y;
    for (let i = 0; i < 180; i++) {
      sim.step(FIXED_DT);
    }
    // Sleeping enemy must not have moved at all
    expect(distant.x).toBe(startX);
    expect(distant.y).toBe(startY);

    // Move leader into chunk (0, -3) near the enemy so it wakes up and chases
    leader.x = 0;
    leader.y = -2300;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;
    expect(worldMap.isChunkActive(distant.x, distant.y, leader.x, leader.y)).toBe(true);

    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }
    const movedDist = Math.hypot(distant.x - startX, distant.y - startY);
    expect(movedDist).toBeGreaterThan(10);
  });

  it('places all default enemy spawns on walkable ground outside obstacles and locked gates', () => {
    const sim = new Simulation();
    const { enemies, worldMap, gates, roads } = sim.getState();

    expect(roads).toHaveLength(4);
    expect(gates).toHaveLength(3);
    expect(worldMap.isPointOnRoad(0, 0)).toBe(false); // Camp interior off-road

    for (const enemy of enemies) {
      const blocked = worldMap.isPointBlocked(
        enemy.spawnX,
        enemy.spawnY,
        enemy.radius - 1,
        false,
        gates
      );
      expect(blocked).toBe(false);
    }
  });
});
