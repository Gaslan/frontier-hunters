import { describe, expect, it } from 'vitest';
import {
  BLEED_BURST_BONUS,
  ENEMIES,
  FIXED_DT,
  HEAVY_AXE_BOSS_KNOCKBACK_DISTANCE,
  INITIAL_UNLOCKED_WEAPONS,
  IRON_MACE_BOSS_STUN_MULTIPLIER,
  IRON_MACE_STUN_DURATION,
  LEADER_DEFAULT_LEFT_WEAPON,
  LEADER_DEFAULT_RIGHT_WEAPON,
  LEADER_UNIT_ID,
  WEAPONS,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import type {
  EnemyStatusAppliedEvent,
  SaveData,
  TargetHitEvent,
  UnitLoadoutChangedEvent,
  WeaponAttackEvent,
  WeaponUnlockedEvent,
} from '../core/types';

describe('Phase 7 — All 6 Weapons, Loadout Management & Physical Status Synergies', () => {
  it('unlocks iron_mace with iron, gates upgrade/equip until unlocked, equips on leader, and persists across save/load + legacy fallback', () => {
    const simA = new Simulation({ enemies: [] });
    const stateA = simA.getState();

    expect(stateA.unlockedWeapons).toEqual([...INITIAL_UNLOCKED_WEAPONS]);

    // Locked weapon cannot be upgraded or equipped
    stateA.bank.iron = WEAPONS.iron_mace.unlockCostIron - 1;
    expect(simA.unlockWeapon('iron_mace')).toBe(false);
    expect(simA.equipWeapon(LEADER_UNIT_ID, 'right', 'iron_mace')).toBe(false);
    expect(simA.purchaseUpgrade('weapon_iron_mace')).toBe(false);

    // Unlock iron_mace with exact iron cost
    const unlockedEvents: WeaponUnlockedEvent[] = [];
    const loadoutEvents: UnitLoadoutChangedEvent[] = [];
    simA.events.on('weapon:unlocked', (e) => unlockedEvents.push(e));
    simA.events.on('unit:loadoutChanged', (e) => loadoutEvents.push(e));

    stateA.bank.iron = WEAPONS.iron_mace.unlockCostIron + 20;
    expect(simA.unlockWeapon('iron_mace')).toBe(true);
    expect(stateA.bank.iron).toBe(20);
    expect(stateA.unlockedWeapons).toContain('iron_mace');
    expect(unlockedEvents).toEqual([
      { weaponId: 'iron_mace', costIron: WEAPONS.iron_mace.unlockCostIron },
    ]);

    // Cannot unlock twice
    expect(simA.unlockWeapon('iron_mace')).toBe(false);

    // Upgrade unlocked weapon
    expect(simA.purchaseUpgrade('weapon_iron_mace')).toBe(true);
    expect(stateA.upgrades.weapon_iron_mace).toBe(1);

    // Equip iron_mace to leader right hand and verify timers reset
    stateA.leader.rightHand.cooldownRemaining = 2.5;
    stateA.leader.rightHand.hitCounter = 3;
    expect(simA.equipWeapon(LEADER_UNIT_ID, 'right', 'iron_mace')).toBe(true);
    expect(stateA.leader.rightHand.weaponId).toBe('iron_mace');
    expect(stateA.leader.rightHand.cooldownRemaining).toBe(0);
    expect(stateA.leader.rightHand.hitCounter).toBe(0);
    expect(stateA.unitLoadouts[LEADER_UNIT_ID]).toEqual({
      left: LEADER_DEFAULT_LEFT_WEAPON,
      right: 'iron_mace',
    });
    expect(loadoutEvents).toEqual([
      { unitId: LEADER_UNIT_ID, hand: 'right', weaponId: 'iron_mace' },
    ]);

    // Save & restore into a fresh simulation
    const exported = simA.exportSaveData();
    const simB = new Simulation({ enemies: [] });
    simB.loadSaveData(exported);
    const stateB = simB.getState();

    expect(stateB.unlockedWeapons).toContain('iron_mace');
    expect(stateB.upgrades.weapon_iron_mace).toBe(1);
    expect(stateB.unitLoadouts[LEADER_UNIT_ID].right).toBe('iron_mace');
    expect(stateB.leader.rightHand.weaponId).toBe('iron_mace');

    // Backward compatibility: legacy save without unlockedWeapons / unitLoadouts
    const legacySave: SaveData = {
      version: 1,
      bank: { leather: 10, iron: 15, gold: 20 },
      upgrades: {
        leader_hp: 1,
        leader_speed: 0,
        cargo_capacity: 0,
        weapon_hunting_knife: 0,
        weapon_hand_axe: 0,
        kennel_level: 0,
      },
    };
    const simC = new Simulation({ enemies: [] });
    simC.loadSaveData(legacySave);
    const stateC = simC.getState();
    expect(stateC.unlockedWeapons).toEqual([...INITIAL_UNLOCKED_WEAPONS]);
    expect(stateC.unitLoadouts[LEADER_UNIT_ID]).toEqual({
      left: LEADER_DEFAULT_LEFT_WEAPON,
      right: LEADER_DEFAULT_RIGHT_WEAPON,
    });
    expect(stateC.upgrades.weapon_iron_mace).toBe(0);
  });

  it('hunting_knife applies bleed on the 4th hit only, resets hitCounter, and drains HP over time', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    // Isolate left hand (hunting_knife)
    leader.rightHand.cooldownRemaining = 999;

    const enemy = createEnemyState(
      'boar_bleed_knife',
      'wild_boar',
      leader.x + 50,
      leader.y
    );
    enemy.hp = 500;
    enemy.maxHp = 500;
    enemy.patrolWaitTimer = 20;
    enemies.push(enemy);

    const statusEvents: EnemyStatusAppliedEvent[] = [];
    const attacks: WeaponAttackEvent[] = [];
    sim.events.on('enemy:statusApplied', (e) => statusEvents.push(e));
    sim.events.on('weapon:attack', (e) => attacks.push(e));

    // Step until 3 knife hits land
    for (let i = 0; i < 120 && attacks.length < 3; i++) {
      sim.step(FIXED_DT);
    }
    expect(attacks).toHaveLength(3);
    expect(leader.leftHand.hitCounter).toBe(3);
    expect(enemy.status.bleedTimer).toBe(0);
    expect(statusEvents.filter((e) => e.status === 'bleed')).toHaveLength(0);

    // Step until 4th hit lands
    for (let i = 0; i < 60 && attacks.length < 4; i++) {
      sim.step(FIXED_DT);
    }
    expect(attacks).toHaveLength(4);
    expect(leader.leftHand.hitCounter).toBe(0);
    expect(enemy.status.bleedTimer).toBeGreaterThan(0);
    expect(enemy.status.bleedDps).toBe(WEAPONS.hunting_knife.effectValue);
    expect(statusEvents.some((e) => e.status === 'bleed')).toBe(true);

    // Pause leader attacks and verify pure bleed DoT drains HP over 1s
    leader.leftHand.cooldownRemaining = 999;
    const hpAfter4th = enemy.hp;
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }
    expect(hpAfter4th - enemy.hp).toBeCloseTo(
      WEAPONS.hunting_knife.effectValue ?? 8,
      0
    );
  });

  it('short_bow applies 20% slow and reduces enemy chase distance traveled by ~20%', () => {
    const setupChaseSim = (withSlow: boolean) => {
      const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
      const state = sim.getState();
      const { leader, campCenter, campRadius, enemies } = state;

      // Position leader outside camp so enemy enters CHASE
      leader.x = campCenter.x + campRadius + 40;
      leader.y = campCenter.y;
      leader.hp = 500;
      leader.maxHp = 500;
      leader.rightHand.cooldownRemaining = 999;

      const enemyX = leader.x + 200;
      const enemy = createEnemyState(
        'chase_boar',
        'wild_boar',
        enemyX,
        leader.y
      );
      enemy.hp = 500;
      enemy.maxHp = 500;
      enemy.patrolWaitTimer = 20;
      enemies.push(enemy);

      const statusEvents: EnemyStatusAppliedEvent[] = [];
      sim.events.on('enemy:statusApplied', (e) => statusEvents.push(e));

      if (withSlow) {
        state.bank.iron = WEAPONS.short_bow.unlockCostIron;
        expect(sim.unlockWeapon('short_bow')).toBe(true);
        expect(sim.equipWeapon(LEADER_UNIT_ID, 'left', 'short_bow')).toBe(true);
        // Step once so bow shoots and slows enemy
        sim.step(FIXED_DT);
        expect(enemy.status.slowTimer).toBeGreaterThan(0);
        expect(enemy.status.slowFactor).toBe(WEAPONS.short_bow.effectValue);
        expect(statusEvents.some((e) => e.status === 'slow')).toBe(true);
      } else {
        leader.leftHand.cooldownRemaining = 999;
        enemy.aiState = 'CHASE';
        sim.step(FIXED_DT);
      }

      // Freeze leader weapons so no more hits occur and measure pure travel distance over 1.0s
      leader.leftHand.cooldownRemaining = 999;
      const startX = enemy.x;
      for (let i = 0; i < 60; i++) {
        sim.step(FIXED_DT);
      }
      return { traveled: startX - enemy.x, slowTimer: enemy.status.slowTimer };
    };

    const normal = setupChaseSim(false);
    const slowed = setupChaseSim(true);

    expect(normal.traveled).toBeCloseTo(ENEMIES.wild_boar.speed, 1);
    expect(slowed.traveled).toBeCloseTo(ENEMIES.wild_boar.speed * 0.8, 1);
    expect(slowed.slowTimer).toBeGreaterThan(0);
  });

  it('hunting_spear pierces up to 3 enemies aligned on a line and ignores a 4th or off-axis target', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    state.bank.iron = WEAPONS.hunting_spear.unlockCostIron;
    expect(sim.unlockWeapon('hunting_spear')).toBe(true);
    expect(sim.equipWeapon(LEADER_UNIT_ID, 'left', 'hunting_spear')).toBe(true);
    leader.rightHand.cooldownRemaining = 999;

    const e1 = createEnemyState('line_1', 'wild_boar', leader.x + 50, leader.y);
    const e2 = createEnemyState('line_2', 'wild_boar', leader.x + 95, leader.y);
    const e3 = createEnemyState('line_3', 'wild_boar', leader.x + 140, leader.y);
    const e4 = createEnemyState('line_4', 'wild_boar', leader.x + 160, leader.y);
    const offAxis = createEnemyState(
      'off_axis',
      'wild_boar',
      leader.x + 95,
      leader.y + 80
    );

    for (const e of [e1, e2, e3, e4, offAxis]) {
      e.hp = 200;
      e.maxHp = 200;
      e.patrolWaitTimer = 20;
      enemies.push(e);
    }

    const attacks: WeaponAttackEvent[] = [];
    sim.events.on('weapon:attack', (ev) => attacks.push(ev));

    sim.step(FIXED_DT);

    expect(attacks).toHaveLength(1);
    expect(attacks[0].targetIds).toEqual(['line_1', 'line_2', 'line_3']);
    expect(e1.hp).toBe(200 - WEAPONS.hunting_spear.damage);
    expect(e2.hp).toBe(200 - WEAPONS.hunting_spear.damage);
    expect(e3.hp).toBe(200 - WEAPONS.hunting_spear.damage);
    expect(e4.hp).toBe(200);
    expect(offAxis.hp).toBe(200);
  });

  it('iron_mace applies armor_break (+25% damage taken on next hit) and stun (half duration on boss)', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    state.bank.iron = WEAPONS.iron_mace.unlockCostIron;
    expect(sim.unlockWeapon('iron_mace')).toBe(true);
    expect(sim.equipWeapon(LEADER_UNIT_ID, 'left', 'iron_mace')).toBe(true);
    leader.rightHand.cooldownRemaining = 999;

    const regular = createEnemyState(
      'mace_target',
      'bandit_rookie',
      leader.x + 60,
      leader.y
    );
    regular.hp = 500;
    regular.maxHp = 500;
    regular.patrolWaitTimer = 20;
    enemies.push(regular);

    const hits: TargetHitEvent[] = [];
    const statusEvents: EnemyStatusAppliedEvent[] = [];
    sim.events.on('target:hit', (e) => hits.push(e));
    sim.events.on('enemy:statusApplied', (e) => statusEvents.push(e));

    // First hit: iron_mace applies armor_break and stun
    sim.step(FIXED_DT);
    expect(hits).toHaveLength(1);
    expect(hits[0].damage).toBe(WEAPONS.iron_mace.damage);
    expect(regular.status.armorBreakTimer).toBeGreaterThan(0);
    expect(regular.status.armorBreakBonus).toBe(WEAPONS.iron_mace.effectValue);
    expect(regular.status.stunTimer).toBeCloseTo(IRON_MACE_STUN_DURATION, 2);
    expect(statusEvents.some((e) => e.status === 'armor_break')).toBe(true);
    expect(statusEvents.some((e) => e.status === 'stun')).toBe(true);

    // Next hit from right hand (hand_axe) deals +25% damage
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 0;
    sim.step(FIXED_DT);

    expect(hits).toHaveLength(2);
    const expectedBoosted = Math.round(
      WEAPONS.hand_axe.damage * (1 + (WEAPONS.iron_mace.effectValue ?? 0.25))
    );
    expect(hits[1].damage).toBe(expectedBoosted);

    // Verify boss receives half stun duration
    const simBoss = new Simulation({ enemies: [] });
    const bossState = simBoss.getState();
    bossState.bank.iron = WEAPONS.iron_mace.unlockCostIron;
    expect(simBoss.unlockWeapon('iron_mace')).toBe(true);
    expect(simBoss.equipWeapon(LEADER_UNIT_ID, 'left', 'iron_mace')).toBe(true);
    bossState.leader.rightHand.cooldownRemaining = 999;

    const boss = createEnemyState(
      'boss_stun_check',
      'boss_redback',
      bossState.leader.x + 60,
      bossState.leader.y
    );
    boss.patrolWaitTimer = 20;
    bossState.enemies.push(boss);

    simBoss.step(FIXED_DT);
    expect(boss.status.stunTimer).toBeCloseTo(
      IRON_MACE_STUN_DURATION * IRON_MACE_BOSS_STUN_MULTIPLIER,
      2
    );
  });

  it('heavy_axe knocks back enemies (boss resistant, clamped by locked gates) and triggers +20% bleed burst synergy', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    state.bank.iron = WEAPONS.heavy_axe.unlockCostIron;
    expect(sim.unlockWeapon('heavy_axe')).toBe(true);
    expect(sim.equipWeapon(LEADER_UNIT_ID, 'left', 'heavy_axe')).toBe(true);
    leader.rightHand.cooldownRemaining = 999;

    // Regular bleeding enemy positioned along +X
    const startX = leader.x + 60;
    const target = createEnemyState('axe_target', 'wild_boar', startX, leader.y);
    target.hp = 500;
    target.maxHp = 500;
    target.patrolWaitTimer = 20;
    target.status.bleedTimer = 3.0;
    target.status.bleedDps = 8;
    enemies.push(target);

    const hits: TargetHitEvent[] = [];
    const statusEvents: EnemyStatusAppliedEvent[] = [];
    sim.events.on('target:hit', (e) => hits.push(e));
    sim.events.on('enemy:statusApplied', (e) => statusEvents.push(e));

    sim.step(FIXED_DT);

    const expectedSynergyDmg = Math.round(
      WEAPONS.heavy_axe.damage * (1 + BLEED_BURST_BONUS)
    );
    expect(hits).toHaveLength(1);
    expect(hits[0].damage).toBe(expectedSynergyDmg);
    expect(target.x).toBeCloseTo(
      startX + (WEAPONS.heavy_axe.knockbackDistance ?? 42),
      1
    );
    expect(statusEvents.some((e) => e.status === 'knockback')).toBe(true);

    // Boss knockback resistance (14px) and non-bleeding base damage
    const simBoss = new Simulation({ enemies: [] });
    const bossState = simBoss.getState();
    bossState.bank.iron = WEAPONS.heavy_axe.unlockCostIron;
    expect(simBoss.unlockWeapon('heavy_axe')).toBe(true);
    expect(simBoss.equipWeapon(LEADER_UNIT_ID, 'left', 'heavy_axe')).toBe(true);
    bossState.leader.rightHand.cooldownRemaining = 999;

    const bossStartX = bossState.leader.x + 60;
    const boss = createEnemyState(
      'boss_kb',
      'boss_redback',
      bossStartX,
      bossState.leader.y
    );
    boss.patrolWaitTimer = 20;
    bossState.enemies.push(boss);

    const bossHits: TargetHitEvent[] = [];
    simBoss.events.on('target:hit', (e) => bossHits.push(e));
    simBoss.step(FIXED_DT);

    expect(bossHits[0].damage).toBe(WEAPONS.heavy_axe.damage);
    expect(boss.x).toBeCloseTo(
      bossStartX + HEAVY_AXE_BOSS_KNOCKBACK_DISTANCE,
      1
    );

    // Knockback clamped against locked East Zone 2 gate barrier (x: 500, width: 48 -> left face 476)
    const simGate = new Simulation({ enemies: [] });
    const gateState = simGate.getState();
    gateState.bank.iron = WEAPONS.heavy_axe.unlockCostIron;
    expect(simGate.unlockWeapon('heavy_axe')).toBe(true);
    expect(simGate.equipWeapon(LEADER_UNIT_ID, 'left', 'heavy_axe')).toBe(true);
    gateState.leader.rightHand.cooldownRemaining = 999;

    const eastGate = gateState.gates.find((g) => g.zoneToUnlock === 2)!;
    const gateLeftFace = eastGate.x - eastGate.width * 0.5;
    gateState.leader.x = gateLeftFace - 95;
    gateState.leader.y = eastGate.y;
    const nearGate = createEnemyState(
      'gate_enemy',
      'wild_boar',
      gateLeftFace - 35,
      eastGate.y
    );
    nearGate.hp = 500;
    nearGate.maxHp = 500;
    nearGate.patrolWaitTimer = 20;
    gateState.enemies.push(nearGate);

    simGate.step(FIXED_DT);
    expect(nearGate.x).toBeLessThanOrEqual(gateLeftFace - nearGate.radius + 0.5);
  });
});
