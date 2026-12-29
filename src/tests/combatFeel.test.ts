import { describe, expect, it } from 'vitest';
import {
  ENEMY_COMBAT_YIELD_SPEED,
  ENEMY_PATROL_RADIUS,
  FIXED_DT,
  LEADER_BASE_HP_REGEN,
  LEADER_BASE_SPEED,
  LEADER_CAMP_HEAL_PER_SEC,
  LEADER_DEATH_HOLD_DURATION,
  LEADER_HP_REGEN_STEP,
  LEADER_RESPAWN_DELAY,
  LEADER_RESPAWN_PAN_DURATION,
  LEADER_UNIT_ID,
  SQUAD_PASSIVE_ATTACK_SPEED_BONUS,
  UPGRADES,
  WEAPON_IDS,
  WEAPONS,
} from '../core/BalanceConfig';
import { getCombatStandoffDistance } from '../core/EnemyAI';
import { createEnemyState, Simulation } from '../core/Simulation';
import { LocalSaveManager } from '../storage/LocalSaveManager';

describe('Combat Feel — Movement Speed, Melee Reach & Standoff Distance', () => {
  it('halves leader base movement speed to 110 px/s', () => {
    expect(LEADER_BASE_SPEED).toBe(110);
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const startX = sim.getState().leader.x;

    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    expect(sim.getState().leader.x - startX).toBeCloseTo(110, 3);
  });

  it('hits an enemy standing 115px away with starting melee weapons and ignores enemies well outside reach', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    expect(WEAPONS.hunting_knife.range).toBeGreaterThanOrEqual(120);
    expect(WEAPONS.hand_axe.range).toBeGreaterThanOrEqual(135);

    const midEnemy = createEnemyState(
      'mid_boar',
      'wild_boar',
      leader.x + 115,
      leader.y
    );
    midEnemy.patrolWaitTimer = 20;

    const farEnemy = createEnemyState(
      'far_boar',
      'wild_boar',
      leader.x - (WEAPONS.hand_axe.range + 30),
      leader.y
    );
    farEnemy.patrolWaitTimer = 20;
    enemies.push(midEnemy, farEnemy);

    const midStartHp = midEnemy.hp;
    const farStartHp = farEnemy.hp;
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    expect(midEnemy.hp).toBeLessThan(midStartHp);
    expect(farEnemy.hp).toBe(farStartHp);
  });

  it('holds defeated leader at death spot longer than the 3.667s Death animation before panning to camp', () => {
    expect(LEADER_DEATH_HOLD_DURATION).toBeGreaterThanOrEqual(3.8);
    expect(LEADER_RESPAWN_DELAY).toBeCloseTo(
      LEADER_DEATH_HOLD_DURATION + LEADER_RESPAWN_PAN_DURATION,
      6
    );

    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    const deathX = campCenter.x + campRadius + 240;
    const deathY = campCenter.y;
    leader.x = deathX;
    leader.y = deathY;
    leader.hp = 1;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;

    const killer = createEnemyState('killer_bandit', 'bandit_rookie', deathX + 30, deathY);
    enemies.push(killer);

    // Lethal hit
    sim.step(FIXED_DT);
    expect(leader.hp).toBe(0);

    // Advance 3.7s (222 ticks): full Death clip finishes while still holding before camera pan starts
    for (let i = 0; i < 222; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.hp).toBe(0);
    expect(leader.x).toBeCloseTo(deathX, 2);
    expect(leader.y).toBeCloseTo(deathY, 2);
    expect(leader.respawnTimer).toBeGreaterThan(LEADER_RESPAWN_PAN_DURATION);
    expect(state.isInCamp).toBe(false);
  });

  it('stops chasing enemy at standoff distance, attacks, and holds constant distance while both are stationary', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    leader.x = campCenter.x + campRadius + 240;
    leader.y = campCenter.y;
    leader.hp = 500;
    leader.maxHp = 500;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;

    const boar = createEnemyState(
      'standoff_boar',
      'wild_boar',
      leader.x + 100,
      leader.y
    );
    boar.patrolWaitTimer = 20;
    enemies.push(boar);

    const standoffDist = getCombatStandoffDistance(boar);
    const leaderHits: { sourceX?: number; sourceY?: number }[] = [];
    sim.events.on('leader:hit', (e) => {
      leaderHits.push({ sourceX: e.sourceX, sourceY: e.sourceY });
    });

    // Let boar chase and settle into attack state
    for (let i = 0; i < 180; i++) {
      sim.step(FIXED_DT);
      if (boar.aiState === 'ATTACK' && leader.hp < leader.maxHp) {
        break;
      }
    }

    expect(boar.aiState).toBe('ATTACK');
    expect(leader.hp).toBeLessThan(leader.maxHp);
    expect(leaderHits.length).toBeGreaterThan(0);
    expect(leaderHits[0].sourceX).toBeCloseTo(boar.x, 3);
    expect(leaderHits[0].sourceY).toBeCloseTo(boar.y, 3);

    const distAtEngage = Math.hypot(boar.x - leader.x, boar.y - leader.y);
    expect(distAtEngage).toBeGreaterThanOrEqual(standoffDist - 0.5);
    expect(distAtEngage).toBeLessThanOrEqual(boar.attackRange + 0.5);

    // Hold still for 2 more seconds: spacing must remain steady
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }

    const distAfterHold = Math.hypot(boar.x - leader.x, boar.y - leader.y);
    expect(distAfterHold).toBeCloseTo(distAtEngage, 2);
  });

  it('allows only a subtle weighty nudge when player leans into an engaged enemy, and stops once idle', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    leader.x = campCenter.x + campRadius + 240;
    leader.y = campCenter.y;
    leader.hp = 500;
    leader.maxHp = 500;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;

    const bandit = createEnemyState(
      'push_bandit',
      'bandit_rookie',
      leader.x + 90,
      leader.y
    );
    bandit.patrolWaitTimer = 20;
    enemies.push(bandit);

    const standoffDist = getCombatStandoffDistance(bandit);

    // First let the bandit aggro and settle into ATTACK range
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
      if (bandit.aiState === 'ATTACK') {
        break;
      }
    }
    expect(bandit.aiState).toBe('ATTACK');
    const enemyXAtEngage = bandit.x;
    const enemyYAtEngage = bandit.y;

    // Walk directly into the engaged enemy for 1 second: enemy yields only slightly
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    const distWhilePushing = Math.hypot(bandit.x - leader.x, bandit.y - leader.y);
    const pushedDist = Math.hypot(
      bandit.x - enemyXAtEngage,
      bandit.y - enemyYAtEngage
    );
    expect(distWhilePushing).toBeGreaterThanOrEqual(standoffDist - 0.5);
    expect(pushedDist).toBeGreaterThan(0.5);
    expect(pushedDist).toBeLessThanOrEqual(ENEMY_COMBAT_YIELD_SPEED + 2);

    // Stop moving and step 1 second: enemy stays completely fixed at its nudged position
    const enemyXAfterPush = bandit.x;
    const enemyYAfterPush = bandit.y;
    sim.setInput({ moveX: 0, moveY: 0 });
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    const distAfterStop = Math.hypot(bandit.x - leader.x, bandit.y - leader.y);
    expect(distAfterStop).toBeGreaterThanOrEqual(standoffDist - 0.5);
    expect(bandit.x).toBeCloseTo(enemyXAfterPush, 3);
    expect(bandit.y).toBeCloseTo(enemyYAfterPush, 3);
  });

  it('wanders organically along curved headings within ENEMY_PATROL_RADIUS during patrol', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [], seed: 123456 });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    leader.x = campCenter.x + campRadius + 500;
    leader.y = campCenter.y;
    const boar = createEnemyState(
      'wander_boar',
      'wild_boar',
      campCenter.x - 400,
      campCenter.y
    );
    boar.patrolWaitTimer = 0;
    enemies.push(boar);

    const headings: number[] = [];
    let maxDistFromSpawn = 0;
    let movedTotal = 0;
    let prevX = boar.x;
    let prevY = boar.y;

    // Simulate 8 seconds of calm wandering
    for (let i = 0; i < 480; i++) {
      sim.step(FIXED_DT);
      const stepDist = Math.hypot(boar.x - prevX, boar.y - prevY);
      movedTotal += stepDist;
      prevX = boar.x;
      prevY = boar.y;
      const distFromSpawn = Math.hypot(
        boar.x - boar.spawnX,
        boar.y - boar.spawnY
      );
      if (distFromSpawn > maxDistFromSpawn) {
        maxDistFromSpawn = distFromSpawn;
      }
      if (i % 20 === 0 && stepDist > 0.01) {
        headings.push(boar.patrolHeading);
      }
    }

    expect(boar.aiState).toBe('PATROL');
    expect(movedTotal).toBeGreaterThan(20);
    expect(maxDistFromSpawn).toBeLessThanOrEqual(ENEMY_PATROL_RADIUS + 20);
    expect(headings.length).toBeGreaterThanOrEqual(3);
    // Heading must curve organically instead of staying locked on a single straight angle
    let headingChanged = false;
    for (let i = 1; i < headings.length; i++) {
      if (Math.abs(headings[i] - headings[0]) > 0.05) {
        headingChanged = true;
        break;
      }
    }
    expect(headingChanged).toBe(true);
  });

  it('keeps enemies patrolling calmly when leader is 150px away and does not attack', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    leader.x = campCenter.x + campRadius + 240;
    leader.y = campCenter.y;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;

    const boar = createEnemyState(
      'calm_boar',
      'wild_boar',
      leader.x + 150,
      leader.y
    );
    boar.patrolWaitTimer = 0.2;
    enemies.push(boar);

    for (let i = 0; i < 180; i++) {
      sim.step(FIXED_DT);
    }

    expect(boar.aiState).toBe('PATROL');
    expect(leader.hp).toBe(leader.maxHp);
  });

  it('provokes a distant patrolling enemy into CHASE when attacked with short_bow', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius, enemies } = state;

    leader.x = campCenter.x + campRadius + 240;
    leader.y = campCenter.y;
    state.bank.iron = WEAPONS.short_bow.unlockCostIron;
    expect(sim.unlockWeapon('short_bow')).toBe(true);
    expect(sim.equipWeapon(LEADER_UNIT_ID, 'left', 'short_bow')).toBe(true);
    leader.rightHand.cooldownRemaining = 999;

    const boar = createEnemyState(
      'provoke_boar',
      'wild_boar',
      leader.x + 200,
      leader.y
    );
    boar.hp = 300;
    boar.maxHp = 300;
    boar.patrolWaitTimer = 20;
    enemies.push(boar);

    expect(boar.aiState).toBe('PATROL');
    sim.step(FIXED_DT);
    expect(boar.aiState).toBe('CHASE');
    expect(boar.hp).toBeLessThan(boar.maxHp);
  });

  it('assigns distinct readable attack choreographies that fit within effective cooldowns', () => {
    expect(WEAPONS.hunting_knife.animType).toBe('thrust');
    expect(WEAPONS.hunting_spear.animType).toBe('thrust');
    expect(WEAPONS.hand_axe.animType).toBe('chop');
    expect(WEAPONS.heavy_axe.animType).toBe('chop');
    expect(WEAPONS.iron_mace.animType).toBe('swing');
    expect(WEAPONS.short_bow.animType).toBe('shoot');

    for (const id of WEAPON_IDS) {
      const weapon = WEAPONS[id];
      const maxDuration = weapon.cooldown / (1 + SQUAD_PASSIVE_ATTACK_SPEED_BONUS);
      expect(weapon.animDuration).toBeGreaterThanOrEqual(0.4);
      expect(weapon.animDuration).toBeLessThan(maxDuration);
      expect(weapon.impactRatio).toBeGreaterThan(0.2);
      expect(weapon.impactRatio).toBeLessThan(0.75);
    }
  });

  it('allows unequipping either or both hands, skips attacks for empty hands, and persists null loadouts', () => {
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
    const saveManager = new LocalSaveManager('unequip_test_key', storage);

    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    const boar = createEnemyState(
      'unequip_target',
      'wild_boar',
      leader.x + 55,
      leader.y
    );
    boar.hp = 500;
    boar.maxHp = 500;
    boar.patrolWaitTimer = 20;
    enemies.push(boar);

    // Unequip left hand -> only right hand (hand_axe) attacks
    expect(sim.equipWeapon(LEADER_UNIT_ID, 'left', null)).toBe(true);
    expect(leader.leftHand.weaponId).toBeNull();
    expect(state.unitLoadouts[LEADER_UNIT_ID].left).toBeNull();

    const attacks: string[] = [];
    sim.events.on('weapon:attack', (e) => {
      attacks.push(e.hand);
    });

    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    expect(attacks).toEqual(['right']);
    expect(boar.hp).toBe(500 - WEAPONS.hand_axe.damage);

    // Save and reload with left hand null and right hand hand_axe
    saveManager.save(sim.exportSaveData());
    const reloaded = new Simulation({ enemies: [] });
    expect(saveManager.loadInto(reloaded)).toBe(true);
    expect(reloaded.getState().leader.leftHand.weaponId).toBeNull();
    expect(reloaded.getState().leader.rightHand.weaponId).toBe('hand_axe');

    // Unequip right hand too -> zero attacks
    attacks.length = 0;
    expect(sim.unequipWeapon(LEADER_UNIT_ID, 'right')).toBe(true);
    expect(leader.rightHand.weaponId).toBeNull();
    const hpBefore = boar.hp;

    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }

    expect(attacks).toHaveLength(0);
    expect(boar.hp).toBe(hpBefore);

    saveManager.save(sim.exportSaveData());
    const reloadedEmpty = new Simulation({ enemies: [] });
    expect(saveManager.loadInto(reloadedEmpty)).toBe(true);
    expect(reloadedEmpty.getState().leader.leftHand.weaponId).toBeNull();
    expect(reloadedEmpty.getState().leader.rightHand.weaponId).toBeNull();
  });

  it('regenerates 0.25 HP/s outside camp in 0.5 HP steps (every 2s), scales with leader_regen upgrade, never revives dead hero, and persists across saves', () => {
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
    const saveManager = new LocalSaveManager('regen_test_key', storage);

    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const { leader, campCenter, campRadius } = state;

    expect(LEADER_BASE_HP_REGEN).toBe(0.25);
    expect(LEADER_HP_REGEN_STEP).toBe(0.5);
    expect(leader.hpRegen).toBe(0.25);
    expect(LEADER_BASE_HP_REGEN).toBeLessThan(LEADER_CAMP_HEAL_PER_SEC * 0.05);

    // Move hero outside camp and lower HP
    leader.x = campCenter.x + campRadius + 240;
    leader.y = campCenter.y;
    leader.hp = 50;

    // 1.0s (60 ticks) at 0.25 HP/s -> accumulated 0.25 < 0.5 -> HP stays at 50
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }
    expect(state.isInCamp).toBe(false);
    expect(leader.hp).toBe(50);

    // 2.0s total (60 more ticks) -> crosses 0.5 -> HP jumps to exact 50.5
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.hp).toBe(50.5);

    // 4.0s total (120 more ticks) -> HP jumps to exact 51.0
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.hp).toBe(51);

    // Purchase leader_regen upgrade (+0.25 -> 0.50 HP/s -> +0.5 every 1s)
    state.bank.gold = 100;
    expect(sim.purchaseUpgrade('leader_regen')).toBe(true);
    const upgradedRate = LEADER_BASE_HP_REGEN + UPGRADES.leader_regen.effectPerLevel;
    expect(leader.hpRegen).toBeCloseTo(upgradedRate, 4);

    leader.hp = 50;
    leader.hpRegenAccumulator = 0;
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.hp).toBe(50.5);

    // Never exceeds maxHp
    leader.hp = leader.maxHp - 0.1;
    leader.hpRegenAccumulator = 0;
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.hp).toBe(leader.maxHp);

    // Save & reload preserves upgraded regen
    saveManager.save(sim.exportSaveData());
    const reloaded = new Simulation({ enemies: [] });
    expect(saveManager.loadInto(reloaded)).toBe(true);
    expect(reloaded.getState().upgrades.leader_regen).toBe(1);
    expect(reloaded.getState().leader.hpRegen).toBeCloseTo(upgradedRate, 4);

    // Defeated hero does not regenerate during death hold (1.5s < 2.0s respawnTimer)
    leader.hp = 0;
    leader.respawnTimer = 2.0;
    for (let i = 0; i < 90; i++) {
      sim.step(FIXED_DT);
    }
    expect(leader.hp).toBe(0);

    // Legacy save without leader_regen cleanly defaults to level 0
    const legacy = sim.exportSaveData();
    delete legacy.upgrades.leader_regen;
    const legacySim = new Simulation({ enemies: [] });
    legacySim.loadSaveData(legacy);
    expect(legacySim.getState().upgrades.leader_regen).toBe(0);
    expect(legacySim.getState().leader.hpRegen).toBe(LEADER_BASE_HP_REGEN);
  });
});
