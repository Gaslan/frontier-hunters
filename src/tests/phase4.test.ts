import { describe, expect, it } from 'vitest';
import {
  COMPANIONS,
  ENEMIES,
  FIXED_DT,
  LEADER_BASE_HP,
  LEADER_UNIT_ID,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import { LocalSaveManager } from '../storage/LocalSaveManager';
import type {
  CompanionAttackEvent,
  CompanionUnequippedEvent,
  CompanionUnlockedEvent,
  LootSpawnedEvent,
  SaveData,
} from '../core/types';

describe('Phase 4 — Animal Companions (CompanionAI), Status Effects, and Kennel Unlock/Equip', () => {
  it('unlocks hound with sufficient leather, auto-equips it, rejects insufficient leather, and swaps equipped companion cleanly', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();

    // Insufficient leather
    state.bank.leather = COMPANIONS.hound.unlockCostLeather - 1;
    expect(sim.unlockCompanion('hound')).toBe(false);
    expect(state.unlockedCompanions).toEqual([]);
    expect(state.equippedCompanionId).toBeNull();
    expect(state.companions).toHaveLength(0);

    // Fund enough for both hound (10) and wolf (25)
    state.bank.leather =
      COMPANIONS.hound.unlockCostLeather + COMPANIONS.wolf.unlockCostLeather;

    const unlockedEvents: CompanionUnlockedEvent[] = [];
    sim.events.on('companion:unlocked', (e) => unlockedEvents.push(e));

    expect(sim.unlockCompanion('hound')).toBe(true);
    expect(state.bank.leather).toBe(COMPANIONS.wolf.unlockCostLeather);
    expect(state.unlockedCompanions).toEqual(['hound']);
    expect(state.equippedCompanionId).toBe('hound');
    expect(state.companions).toHaveLength(1);
    expect(state.companions[0].typeId).toBe('hound');
    expect(state.companions[0].hp).toBe(COMPANIONS.hound.maxHp);

    // Unlocking a second companion keeps the first equipped until equipCompanion is called
    expect(sim.unlockCompanion('wolf')).toBe(true);
    expect(state.bank.leather).toBe(0);
    expect(state.unlockedCompanions).toEqual(['hound', 'wolf']);
    expect(state.equippedCompanionId).toBe('hound');
    expect(state.companions[0].typeId).toBe('hound');

    // Equip wolf replaces active companion
    expect(sim.equipCompanion('wolf')).toBe(true);
    expect(state.equippedCompanionId).toBe('wolf');
    expect(state.companions).toHaveLength(1);
    expect(state.companions[0].typeId).toBe('wolf');

    // Cannot equip locked hawk
    expect(sim.equipCompanion('hawk')).toBe(false);
    expect(state.equippedCompanionId).toBe('wolf');

    expect(unlockedEvents).toEqual([{ typeId: 'hound' }, { typeId: 'wolf' }]);
  });

  it('hound applies taunt on attack and forces enemy to damage hound instead of leader', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    state.bank.leather = COMPANIONS.hound.unlockCostLeather;
    expect(sim.unlockCompanion('hound')).toBe(true);
    const hound = state.companions[0];

    // Move leader & hound outside camp and disable leader weapons
    leader.x = campCenter.x + campRadius + 260;
    leader.y = campCenter.y;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;
    hound.x = leader.x + 20;
    hound.y = leader.y;

    const boar = createEnemyState('boar_taunt', 'wild_boar', leader.x + 90, leader.y);
    boar.patrolWaitTimer = 10;
    enemies.push(boar);

    const attacks: CompanionAttackEvent[] = [];
    sim.events.on('companion:attack', (e) => attacks.push(e));

    // Step until hound leaps, strikes, and applies taunt
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
      if (boar.status.tauntTimer > 0) {
        break;
      }
    }

    expect(attacks.length).toBeGreaterThanOrEqual(1);
    expect(attacks[0].typeId).toBe('hound');
    expect(attacks[0].effect).toBe('taunt');
    expect(boar.status.tauntTimer).toBeGreaterThan(0);
    expect(boar.status.tauntTargetId).toBe(hound.id);

    // Step further so boar attacks the taunting hound while leader stays at full HP
    const houndHpBefore = hound.hp;
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
      if (hound.hp < houndHpBefore) {
        break;
      }
    }

    expect(hound.hp).toBeLessThan(houndHpBefore);
    expect(houndHpBefore - hound.hp).toBe(ENEMIES.wild_boar.damage);
    expect(leader.hp).toBe(LEADER_BASE_HP);
  });

  it('wolf applies bleed on attack, drains enemy HP over time without further hits, and drops loot on bleed kill', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    state.bank.leather = COMPANIONS.wolf.unlockCostLeather;
    expect(sim.unlockCompanion('wolf')).toBe(true);
    const wolf = state.companions[0];

    leader.x = campCenter.x + campRadius + 260;
    leader.y = campCenter.y;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;
    wolf.x = leader.x + 20;
    wolf.y = leader.y;

    const boar = createEnemyState('boar_bleed', 'wild_boar', leader.x + 70, leader.y);
    boar.patrolWaitTimer = 10;
    enemies.push(boar);

    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
      if (boar.status.bleedTimer > 0) {
        break;
      }
    }

    expect(boar.status.bleedTimer).toBeGreaterThan(0);
    expect(boar.status.bleedDps).toBe(COMPANIONS.wolf.effectValue);

    // Prevent wolf from attacking again and verify pure bleed DoT over 1.0s
    wolf.attackTimer = 999;
    const hpAfterInitialHit = boar.hp;
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    expect(boar.hp).toBeLessThan(hpAfterInitialHit);
    expect(hpAfterInitialHit - boar.hp).toBeCloseTo(
      COMPANIONS.wolf.effectValue,
      0
    );

    // Verify bleed kill transitions enemy to DEAD and spawns loot
    const spawnedLoot: LootSpawnedEvent[] = [];
    sim.events.on('loot:spawned', (e) => spawnedLoot.push(e));
    boar.hp = 2;
    boar.status.bleedTimer = 1.0;
    boar.status.bleedDps = 10;

    for (let i = 0; i < 30; i++) {
      sim.step(FIXED_DT);
      if (boar.aiState === 'DEAD') {
        break;
      }
    }

    expect(boar.aiState).toBe('DEAD');
    expect(boar.hp).toBe(0);
    expect(boar.status.bleedTimer).toBe(0);
    expect(spawnedLoot.length).toBeGreaterThan(0);
  });

  it('hawk applies stun on attack, freezing enemy position and preventing enemy attacks on leader', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    state.bank.leather = COMPANIONS.hawk.unlockCostLeather;
    expect(sim.unlockCompanion('hawk')).toBe(true);
    const hawk = state.companions[0];

    leader.x = campCenter.x + campRadius + 260;
    leader.y = campCenter.y;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;
    hawk.x = leader.x + 20;
    hawk.y = leader.y;

    const bandit = createEnemyState(
      'bandit_stun',
      'bandit_rookie',
      leader.x + 30,
      leader.y
    );
    bandit.patrolWaitTimer = 10;
    bandit.attackTimer = 0.5; // Ready to hit shortly if not stunned
    enemies.push(bandit);

    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
      if (bandit.status.stunTimer > 0) {
        break;
      }
    }

    expect(bandit.status.stunTimer).toBeGreaterThan(0);

    // Move leader slightly away (still inside aggro range) and zero bandit's attack timer
    const stunnedX = bandit.x;
    const stunnedY = bandit.y;
    const leaderHpBefore = leader.hp;
    bandit.attackTimer = 0;
    hawk.attackTimer = 999;
    leader.x = bandit.x - 35;
    leader.y = bandit.y;

    // Step 0.6s (well within 1.2s stun duration)
    for (let i = 0; i < 36; i++) {
      sim.step(FIXED_DT);
    }

    expect(bandit.x).toBe(stunnedX);
    expect(bandit.y).toBe(stunnedY);
    expect(leader.hp).toBe(leaderHpBefore);
    expect(bandit.status.stunTimer).toBeGreaterThan(0);
  });

  it('preserves backward compatibility for Phase 3 saves and persists companion unlock/equip state', () => {
    const legacySave: SaveData = {
      version: 1,
      bank: { leather: 30, iron: 10, gold: 20 },
      upgrades: {
        leader_hp: 1,
        leader_speed: 0,
        cargo_capacity: 0,
        weapon_hunting_knife: 0,
        weapon_hand_axe: 0,
        kennel_level: 1,
      },
    };

    const simA = new Simulation({ enemies: [] });
    simA.loadSaveData(legacySave);
    expect(simA.getState().unlockedCompanions).toEqual([]);
    expect(simA.getState().equippedCompanionId).toBeNull();
    expect(simA.getState().companions).toHaveLength(0);

    // Unlock hound, export, and restore into a fresh simulation
    expect(simA.unlockCompanion('hound')).toBe(true);
    const exported = simA.exportSaveData();

    const simB = new Simulation({ enemies: [] });
    simB.loadSaveData(exported);
    expect(simB.getState().unlockedCompanions).toEqual(['hound']);
    expect(simB.getState().equippedCompanionId).toBe('hound');
    expect(simB.getState().companions).toHaveLength(1);
    expect(simB.getState().companions[0].typeId).toBe('hound');
  });

  it('keeps companions close to leader, ignores calm PATROL enemies, switches immediately onto hero attacker, and leashes back', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    state.bank.leather = COMPANIONS.wolf.unlockCostLeather;
    expect(sim.unlockCompanion('wolf')).toBe(true);
    const wolf = state.companions[0];

    // 1. Calm PATROL enemy inside wolf aggroRange (145) but outside enemy aggroRange (105): wolf stays in FOLLOW near hero
    leader.x = campCenter.x + campRadius + 260;
    leader.y = campCenter.y;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;
    wolf.x = leader.x - 20;
    wolf.y = leader.y;

    const calmBoar = createEnemyState('calm_patrol', 'wild_boar', leader.x + 125, leader.y);
    calmBoar.patrolWaitTimer = 20;
    enemies.push(calmBoar);

    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }
    expect(calmBoar.aiState).toBe('PATROL');
    expect(calmBoar.hp).toBe(calmBoar.maxHp);
    expect(wolf.aiState).toBe('FOLLOW');
    expect(Math.hypot(wolf.x - leader.x, wolf.y - leader.y)).toBeLessThan(80);

    // 2. Distraction enemy A is CHASE, then enemy B attacks hero -> wolf immediately switches onto B
    const sideEnemy = createEnemyState('distraction_a', 'wild_boar', leader.x - 80, leader.y);
    sideEnemy.patrolWaitTimer = 20;
    sideEnemy.aiState = 'CHASE';
    sideEnemy.hp = 300;
    sideEnemy.maxHp = 300;

    const attackerB = createEnemyState('attacker_b', 'bandit_rookie', leader.x + 50, leader.y);
    attackerB.patrolWaitTimer = 20;
    attackerB.aiState = 'ATTACK';
    attackerB.attackTimer = 0;
    attackerB.hp = 300;
    attackerB.maxHp = 300;

    enemies.length = 0;
    enemies.push(sideEnemy);
    // Start wolf engaging sideEnemy first
    sim.step(FIXED_DT);
    expect(wolf.targetEnemyId).toBe('distraction_a');

    // Now attackerB enters and hits the hero
    enemies.push(attackerB);
    for (let i = 0; i < 30; i++) {
      sim.step(FIXED_DT);
      if (wolf.targetEnemyId === 'attacker_b') {
        break;
      }
    }
    expect(state.leaderAttackerId).toBe('attacker_b');
    expect(wolf.targetEnemyId).toBe('attacker_b');

    // 3. Hard leash: hero moves beyond wolf leashRange (185) -> wolf immediately disengages and returns close
    attackerB.status.stunTimer = 5;
    leader.x += 320;
    sim.step(FIXED_DT);
    expect(wolf.aiState).toBe('RETURN');
    expect(wolf.targetEnemyId).toBeNull();
    for (let i = 0; i < 180; i++) {
      sim.step(FIXED_DT);
    }
    expect(wolf.aiState).toBe('FOLLOW');
    expect(Math.hypot(wolf.x - leader.x, wolf.y - leader.y)).toBeLessThan(80);
  });

  it('allows unequipping/dismissing companions from leader while keeping them unlocked, clears stale taunts, and persists empty slot', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const saveManager = new LocalSaveManager('companion_unequip_test', storage);

    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();

    state.bank.leather =
      COMPANIONS.hound.unlockCostLeather + COMPANIONS.wolf.unlockCostLeather;
    expect(sim.unlockCompanion('hound')).toBe(true);
    expect(sim.unlockCompanion('wolf')).toBe(true);
    expect(state.companions).toHaveLength(1);
    const activeHoundId = state.companions[0].id;

    // Simulate an enemy taunted by the hound
    const boar = createEnemyState('taunted_boar', 'wild_boar', state.leader.x + 60, state.leader.y);
    boar.status.tauntTargetId = activeHoundId;
    boar.status.tauntTimer = 3.0;
    state.enemies.push(boar);

    const unequipped: CompanionUnequippedEvent[] = [];
    sim.events.on('companion:unequipped', (e) => unequipped.push(e));

    // Unequipping unassigned wolf returns false
    expect(sim.unassignCompanionFromUnit(LEADER_UNIT_ID, 'wolf')).toBe(false);

    // Unequipping active hound removes it, clears taunt, keeps it unlocked
    expect(sim.unequipCompanion()).toBe(true);
    expect(unequipped).toEqual([{ typeId: 'hound', unitId: LEADER_UNIT_ID }]);
    expect(state.companions).toHaveLength(0);
    expect(state.unitCompanions[LEADER_UNIT_ID]).toEqual([]);
    expect(state.equippedCompanionId).toBeNull();
    expect(state.unlockedCompanions).toEqual(['hound', 'wolf']);
    expect(boar.status.tauntTargetId).toBeNull();
    expect(boar.status.tauntTimer).toBe(0);

    // Save & reload preserves empty companion slot
    saveManager.save(sim.exportSaveData());
    const reloaded = new Simulation({ enemies: [] });
    expect(saveManager.loadInto(reloaded)).toBe(true);
    expect(reloaded.getState().unlockedCompanions).toEqual(['hound', 'wolf']);
    expect(reloaded.getState().unitCompanions[LEADER_UNIT_ID]).toEqual([]);
    expect(reloaded.getState().equippedCompanionId).toBeNull();
    expect(reloaded.getState().companions).toHaveLength(0);

    // Re-assigning hound for free works cleanly
    expect(sim.assignCompanionToUnit(LEADER_UNIT_ID, 'hound')).toBe(true);
    expect(state.companions).toHaveLength(1);
    expect(state.equippedCompanionId).toBe('hound');
  });
});
