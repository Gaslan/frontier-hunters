import { describe, expect, it } from 'vitest';
import {
  ENEMIES,
  FIXED_DT,
  LEADER_BASE_CARGO_CAPACITY,
  LEADER_BASE_HP,
  LEADER_RESPAWN_DELAY,
  MAX_LOOT_STACKS_PER_RESOURCE,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import type {
  CampDeliveredEvent,
  EnemyAttackEvent,
  LeaderDefeatedEvent,
  LeaderHitEvent,
  LeaderRespawnedEvent,
  LootCollectedEvent,
  LootSpawnedEvent,
} from '../core/types';

describe('Phase 2 — Enemy FSM, Loot & Cargo Limit, Camp Delivery & Healing', () => {
  it('transitions PATROL -> CHASE -> ATTACK when leader enters aggroRange, deals damage, and returns to PATROL when leader flees into camp', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    // Place a wild_boar outside camp in open space
    const boarX = campCenter.x;
    const boarY = campCenter.y - (campRadius + 240);
    const boar = createEnemyState('boar_1', 'wild_boar', boarX, boarY);
    boar.patrolWaitTimer = 10;
    enemies.push(boar);

    // Put leader outside camp, within boar aggroRange (105) but outside leader weapon range (84)
    leader.x = boarX;
    leader.y = boarY + (ENEMIES.wild_boar.aggroRange - 10);
    // Prevent leader from killing the boar during the FSM chase/attack check
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;

    const enemyAttacks: EnemyAttackEvent[] = [];
    const leaderHits: LeaderHitEvent[] = [];
    sim.events.on('enemy:attack', (e) => enemyAttacks.push(e));
    sim.events.on('leader:hit', (e) => leaderHits.push(e));

    // Step once -> should enter CHASE
    sim.step(FIXED_DT);
    expect(state.isInCamp).toBe(false);
    expect(boar.aiState).toBe('CHASE');

    // Simulate up to 3 seconds until boar closes distance and attacks leader
    for (let i = 0; i < 180; i++) {
      sim.step(FIXED_DT);
      if (leaderHits.length > 0) {
        break;
      }
    }

    expect(boar.aiState).toBe('ATTACK');
    expect(enemyAttacks.length).toBeGreaterThanOrEqual(1);
    expect(leaderHits.length).toBeGreaterThanOrEqual(1);
    expect(leader.hp).toBe(LEADER_BASE_HP - ENEMIES.wild_boar.damage);

    // Leader retreats back inside camp -> boar must return to PATROL
    leader.x = campCenter.x;
    leader.y = campCenter.y;
    sim.step(FIXED_DT);

    expect(state.isInCamp).toBe(true);
    expect(boar.aiState).toBe('PATROL');
  });

  it('spawns loot on enemy death, collects nearby loot into cargo, and never exceeds maxCapacity', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies, cargo } = state;

    // Place leader outside camp so loot is not auto-delivered immediately
    leader.x = campCenter.x + campRadius + 260;
    leader.y = campCenter.y;

    // Pre-fill cargo close to maxCapacity (leave only 2 slots free)
    cargo.items.gold = LEADER_BASE_CARGO_CAPACITY - 2;
    cargo.currentLoad = LEADER_BASE_CARGO_CAPACITY - 2;

    // Place a low-HP bandit_rookie (drops 2 iron + 2 gold = 4 items total) right next to leader
    const bandit = createEnemyState(
      'bandit_1',
      'bandit_rookie',
      leader.x + 50,
      leader.y
    );
    bandit.hp = 10;
    bandit.patrolWaitTimer = 10;
    enemies.push(bandit);

    const spawned: LootSpawnedEvent[] = [];
    const collected: LootCollectedEvent[] = [];
    sim.events.on('loot:spawned', (e) => spawned.push(e));
    sim.events.on('loot:collected', (e) => collected.push(e));

    // One step kills the bandit, spawns drops from BalanceConfig (capped at MAX_LOOT_STACKS_PER_RESOURCE per resource), and collects at most 2 units (filling cargo to 20/20)
    const drops = ENEMIES.bandit_rookie.drops;
    const totalDropAmount = drops.leather + drops.iron + drops.gold;
    const expectedStacks =
      Math.min(drops.leather, MAX_LOOT_STACKS_PER_RESOURCE) +
      Math.min(drops.iron, MAX_LOOT_STACKS_PER_RESOURCE) +
      Math.min(drops.gold, MAX_LOOT_STACKS_PER_RESOURCE);
    sim.step(FIXED_DT);

    const collectedAmount = collected.reduce((sum, ev) => sum + ev.amount, 0);
    const remainingAmount = state.lootDrops.reduce((sum, d) => sum + d.amount, 0);

    expect(bandit.aiState).toBe('DEAD');
    expect(spawned).toHaveLength(expectedStacks);
    expect(collectedAmount).toBe(2);
    expect(cargo.currentLoad).toBe(cargo.maxCapacity);
    expect(remainingAmount).toBe(totalDropAmount - 2);

    // Stepping more while standing on remaining drops must never overflow cargo
    for (let i = 0; i < 30; i++) {
      sim.step(FIXED_DT);
    }

    expect(cargo.currentLoad).toBe(cargo.maxCapacity);
    expect(state.lootDrops.reduce((sum, d) => sum + d.amount, 0)).toBe(
      totalDropAmount - 2
    );
  });

  it('delivers cargo to bank, clears currentLoad to 0, and heals leader upon entering campRadius', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, cargo, bank } = state;

    // Start outside camp with full cargo and reduced HP
    leader.x = campCenter.x + campRadius + 50;
    leader.y = campCenter.y;
    leader.hp = 50;
    cargo.items.leather = 8;
    cargo.items.iron = 6;
    cargo.items.gold = 6;
    cargo.currentLoad = 20;

    // Sync outside-camp state first (1 tick of 0.25 HP/s is below the 0.5 regen step)
    sim.step(FIXED_DT);
    expect(state.isInCamp).toBe(false);
    expect(cargo.currentLoad).toBe(20);
    expect(leader.hp).toBe(50);

    const deliveries: CampDeliveredEvent[] = [];
    sim.events.on('camp:delivered', (e) => deliveries.push(e));

    // Move leader into campRadius
    leader.x = campCenter.x + campRadius * 0.5;
    leader.y = campCenter.y;

    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    expect(state.isInCamp).toBe(true);
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].delivered).toEqual({ leather: 8, iron: 6, gold: 6 });

    expect(cargo.currentLoad).toBe(0);
    expect(cargo.items).toEqual({ leather: 0, iron: 0, gold: 0 });
    expect(bank).toEqual({ leather: 8, iron: 6, gold: 6 });

    // Leader healed over 1 second in camp (50 + 45 = 95)
    expect(leader.hp).toBeGreaterThan(50);
    expect(leader.hp).toBeCloseTo(95, 2);
  });

  it('holds fallen leader at death spot, disengages enemies, then respawns at camp at full HP after delay', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, cargo, enemies } = state;

    const deathX = campCenter.x + campRadius + 300;
    const deathY = campCenter.y;
    leader.x = deathX;
    leader.y = deathY;
    leader.hp = 5;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;

    cargo.items.leather = 3;
    cargo.items.gold = 2;
    cargo.currentLoad = 5;

    const bandit = createEnemyState(
      'lethal_bandit',
      'bandit_rookie',
      leader.x + 20,
      leader.y
    );
    enemies.push(bandit);

    const defeats: LeaderDefeatedEvent[] = [];
    const respawns: LeaderRespawnedEvent[] = [];
    sim.events.on('leader:defeated', (e) => defeats.push(e));
    sim.events.on('leader:respawned', (e) => respawns.push(e));

    // Beat 1: Lethal hit triggers defeat immediately at battlefield spot (no instant teleport)
    sim.step(FIXED_DT);

    expect(defeats).toHaveLength(1);
    expect(defeats[0].lostCargo).toEqual({ leather: 3, iron: 0, gold: 2 });
    expect(defeats[0].x).toBeCloseTo(deathX, 2);
    expect(defeats[0].y).toBeCloseTo(deathY, 2);
    expect(cargo.currentLoad).toBe(0);
    expect(cargo.items).toEqual({ leather: 0, iron: 0, gold: 0 });
    expect(leader.hp).toBe(0);
    expect(leader.respawnTimer).toBeCloseTo(LEADER_RESPAWN_DELAY, 4);
    expect(leader.x).toBeCloseTo(deathX, 2);
    expect(leader.y).toBeCloseTo(deathY, 2);
    expect(state.isInCamp).toBe(false);
    expect(bandit.aiState).toBe('PATROL');
    expect(respawns).toHaveLength(0);

    // Beat 2: Mid-sequence hold — movement input ignored and hero remains at death spot
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.hp).toBe(0);
    expect(leader.x).toBeCloseTo(deathX, 2);
    expect(leader.y).toBeCloseTo(deathY, 2);
    expect(state.isInCamp).toBe(false);
    expect(bandit.aiState).toBe('PATROL');
    expect(respawns).toHaveLength(0);

    // Beat 3: Release movement input and step until full respawn delay completes
    sim.setInput({ moveX: 0, moveY: 0 });
    const remainingSteps = Math.ceil(LEADER_RESPAWN_DELAY / FIXED_DT);
    for (let i = 0; i < remainingSteps; i++) {
      sim.step(FIXED_DT);
    }

    expect(respawns).toHaveLength(1);
    expect(respawns[0].x).toBe(campCenter.x);
    expect(respawns[0].y).toBe(campCenter.y);
    expect(leader.x).toBe(campCenter.x);
    expect(leader.y).toBe(campCenter.y);
    expect(leader.hp).toBe(leader.maxHp);
    expect(leader.respawnTimer).toBe(0);
    expect(state.isInCamp).toBe(true);
  });
});
