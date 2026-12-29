import { describe, expect, it } from 'vitest';
import {
  COMPANIONS,
  FIXED_DT,
  LEADER_BASE_SPEED,
  LEADER_UNIT_ID,
  SQUAD_MEMBERS,
  SQUAD_PASSIVE_RANGED_DAMAGE_BONUS,
  SQUAD_SEPARATION_RADIUS,
  WEAPONS,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import type {
  SaveData,
  SquadRecruitedEvent,
  TargetHitEvent,
  WeaponAttackEvent,
} from '../core/types';

describe('Phase 5 — Growing Squad (SquadSystem), Dynamic Formation, Multi-Unit Combat & Companion Ownership', () => {
  it('recruits archer with gold, emits squad:recruited, persists across save/load, and handles legacy saves', () => {
    const simA = new Simulation({ enemies: [] });
    const stateA = simA.getState();

    // Insufficient gold
    stateA.bank.gold = SQUAD_MEMBERS.archer.unlockCostGold - 1;
    expect(simA.recruitSquadMember('archer')).toBe(false);
    expect(stateA.unlockedSquadIds).toEqual([]);
    expect(stateA.squadMembers).toHaveLength(0);

    // Fund exact gold required for archer
    stateA.bank.gold = SQUAD_MEMBERS.archer.unlockCostGold;
    const recruitedEvents: SquadRecruitedEvent[] = [];
    simA.events.on('squad:recruited', (e) => recruitedEvents.push(e));

    expect(simA.recruitSquadMember('archer')).toBe(true);
    expect(stateA.bank.gold).toBe(0);
    expect(stateA.unlockedSquadIds).toEqual(['archer']);
    expect(stateA.squadMembers).toHaveLength(1);
    expect(stateA.squadMembers[0].id).toBe('archer');
    expect(stateA.squadMembers[0].roleId).toBe('archer');
    expect(stateA.squadMembers[0].leftHand.weaponId).toBe(
      SQUAD_MEMBERS.archer.defaultLeftWeapon
    );
    expect(stateA.squadMembers[0].rightHand.weaponId).toBe(
      SQUAD_MEMBERS.archer.defaultRightWeapon
    );
    expect(recruitedEvents).toEqual([
      { memberId: 'archer', costGold: SQUAD_MEMBERS.archer.unlockCostGold },
    ]);

    // Cannot recruit the same member twice
    stateA.bank.gold = 999;
    expect(simA.recruitSquadMember('archer')).toBe(false);

    // Export and restore into a fresh simulation
    const exported = simA.exportSaveData();
    const simB = new Simulation({ enemies: [] });
    simB.loadSaveData(exported);
    const stateB = simB.getState();
    expect(stateB.unlockedSquadIds).toEqual(['archer']);
    expect(stateB.squadMembers).toHaveLength(1);
    expect(stateB.squadMembers[0].id).toBe('archer');
    expect(stateB.squadMembers[0].leftHand.weaponId).toBe('short_bow');

    // Backward compatibility: legacy save without unlockedSquadIds or unitCompanions
    const legacySave: SaveData = {
      version: 1,
      bank: { leather: 20, iron: 10, gold: 50 },
      upgrades: {
        leader_hp: 0,
        leader_speed: 0,
        cargo_capacity: 0,
        weapon_hunting_knife: 0,
        weapon_hand_axe: 0,
        kennel_level: 0,
      },
      unlockedCompanions: ['hound'],
      equippedCompanionId: 'hound',
    };
    const simC = new Simulation({ enemies: [] });
    simC.loadSaveData(legacySave);
    expect(simC.getState().unlockedSquadIds).toEqual([]);
    expect(simC.getState().squadMembers).toHaveLength(0);
    expect(simC.getState().unitCompanions[LEADER_UNIT_ID]).toEqual(['hound']);
    expect(simC.getState().companions).toHaveLength(1);
    expect(simC.getState().companions[0].ownerId).toBe(LEADER_UNIT_ID);
  });

  it('keeps 2 squad members following leader in formation while maintaining separation radius', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const startLeaderX = state.leader.x;

    state.bank.gold =
      SQUAD_MEMBERS.archer.unlockCostGold + SQUAD_MEMBERS.axeman.unlockCostGold;
    expect(sim.recruitSquadMember('archer')).toBe(true);
    expect(sim.recruitSquadMember('axeman')).toBe(true);
    expect(state.squadMembers).toHaveLength(2);

    const archer = state.squadMembers[0];
    const axeman = state.squadMembers[1];
    const startArcherX = archer.x;
    const startAxemanX = axeman.x;

    // Move leader right for 2 seconds (120 fixed steps)
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }

    expect(state.leader.x).toBeCloseTo(startLeaderX + LEADER_BASE_SPEED * 2, 2);
    expect(archer.x).toBeGreaterThan(startArcherX + LEADER_BASE_SPEED * 1.5);
    expect(axeman.x).toBeGreaterThan(startAxemanX + LEADER_BASE_SPEED * 1.5);

    // Force units onto the exact same pixel and step a few ticks to verify separation pushes them apart
    archer.x = state.leader.x;
    archer.y = state.leader.y;
    axeman.x = state.leader.x;
    axeman.y = state.leader.y;
    sim.setInput({ moveX: 0, moveY: 0 });
    for (let i = 0; i < 20; i++) {
      sim.step(FIXED_DT);
    }

    const distLeaderArcher = Math.hypot(
      archer.x - state.leader.x,
      archer.y - state.leader.y
    );
    const distLeaderAxeman = Math.hypot(
      axeman.x - state.leader.x,
      axeman.y - state.leader.y
    );
    const distArcherAxeman = Math.hypot(axeman.x - archer.x, axeman.y - archer.y);

    expect(distLeaderArcher).toBeGreaterThanOrEqual(SQUAD_SEPARATION_RADIUS - 1);
    expect(distLeaderAxeman).toBeGreaterThanOrEqual(SQUAD_SEPARATION_RADIUS - 1);
    expect(distArcherAxeman).toBeGreaterThanOrEqual(SQUAD_SEPARATION_RADIUS - 1);
  });

  it('allows leader and archer to attack enemies independently with their own weapons and archer ranged passive', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();

    state.bank.gold = SQUAD_MEMBERS.archer.unlockCostGold;
    expect(sim.recruitSquadMember('archer')).toBe(true);
    const archer = state.squadMembers[0];

    // Place leader and archer in camp so enemies stay stationary on patrolWaitTimer
    // Target A: within leader's melee range (60px from leader)
    const enemyA = createEnemyState(
      'enemy_melee',
      'bandit_rookie',
      state.leader.x + 60,
      state.leader.y
    );
    enemyA.hp = 500;
    enemyA.maxHp = 500;
    enemyA.patrolWaitTimer = 20;

    // Place archer at its formation spot (back_left at angle 0: leader.x - 65, leader.y - 60)
    // Distance from archer to enemy_melee (~139px) > distance to enemy_ranged (100px).
    // Distance from leader to enemy_ranged (~176px) > leader's max melee range (120px).
    const enemyRanged = createEnemyState(
      'enemy_ranged',
      'wild_boar',
      archer.x - 100,
      archer.y
    );
    enemyRanged.hp = 500;
    enemyRanged.maxHp = 500;
    enemyRanged.patrolWaitTimer = 20;

    state.enemies.push(enemyA, enemyRanged);

    const attacks: WeaponAttackEvent[] = [];
    const hits: TargetHitEvent[] = [];
    sim.events.on('weapon:attack', (e) => attacks.push(e));
    sim.events.on('target:hit', (e) => hits.push(e));

    // Step 1.0s (60 ticks)
    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
    }

    const leaderAttacks = attacks.filter((a) => a.unitId === LEADER_UNIT_ID);
    const archerBowAttacks = attacks.filter(
      (a) => a.unitId === 'archer' && a.weaponId === 'short_bow'
    );

    expect(leaderAttacks.length).toBeGreaterThanOrEqual(2);
    expect(archerBowAttacks.length).toBeGreaterThanOrEqual(1);
    expect(archerBowAttacks[0].targetIds).toContain('enemy_ranged');

    // Verify archer's +10% ranged passive damage on short_bow hits
    const expectedBowDamage = Math.round(
      WEAPONS.short_bow.damage * (1 + SQUAD_PASSIVE_RANGED_DAMAGE_BONUS)
    );
    const rangedHits = hits.filter((h) => h.targetId === 'enemy_ranged');
    expect(rangedHits.length).toBeGreaterThanOrEqual(1);
    expect(rangedHits[0].damage).toBe(expectedBowDamage);
  });

  it('supports multiple companions owned by different units and each follows its own ownerId', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();

    state.bank.gold = SQUAD_MEMBERS.archer.unlockCostGold;
    state.bank.leather =
      COMPANIONS.hound.unlockCostLeather + COMPANIONS.wolf.unlockCostLeather;

    expect(sim.recruitSquadMember('archer')).toBe(true);
    expect(sim.unlockCompanion('hound')).toBe(true);
    expect(sim.unlockCompanion('wolf')).toBe(true);

    // Assign hound to leader and wolf to archer
    expect(sim.assignCompanionToUnit(LEADER_UNIT_ID, 'hound')).toBe(true);
    expect(sim.assignCompanionToUnit('archer', 'wolf')).toBe(true);

    expect(state.companions).toHaveLength(2);
    const hound = state.companions.find((c) => c.ownerId === LEADER_UNIT_ID);
    const wolf = state.companions.find((c) => c.ownerId === 'archer');
    expect(hound?.typeId).toBe('hound');
    expect(wolf?.typeId).toBe('wolf');

    // Place archer and leader far apart inside the world and let companions converge to their owners
    const archer = state.squadMembers[0];
    state.leader.x = 1200;
    state.leader.y = 1200;
    archer.x = 1200;
    archer.y = 1380;

    // Step 1 second with enemies empty so squad/companions smoothly update (keeping archer near its offset)
    for (let i = 0; i < 60; i++) {
      // Pin archer further south to isolate owner-following behavior from formation pull
      archer.x = 1200;
      archer.y = 1520;
      sim.step(FIXED_DT);
    }

    const houndDistToLeader = Math.hypot(
      (hound?.x ?? 0) - state.leader.x,
      (hound?.y ?? 0) - state.leader.y
    );
    const wolfDistToArcher = Math.hypot(
      (wolf?.x ?? 0) - archer.x,
      (wolf?.y ?? 0) - archer.y
    );
    const wolfDistToLeader = Math.hypot(
      (wolf?.x ?? 0) - state.leader.x,
      (wolf?.y ?? 0) - state.leader.y
    );

    expect(houndDistToLeader).toBeLessThan(80);
    expect(wolfDistToArcher).toBeLessThan(80);
    expect(wolfDistToArcher).toBeLessThan(wolfDistToLeader);

    // Verify save/load persists multi-unit companion ownership
    const exported = sim.exportSaveData();
    const simLoaded = new Simulation({ enemies: [] });
    simLoaded.loadSaveData(exported);
    expect(simLoaded.getState().unitCompanions[LEADER_UNIT_ID]).toEqual([
      'hound',
    ]);
    expect(simLoaded.getState().unitCompanions['archer']).toEqual(['wolf']);
    expect(simLoaded.getState().companions).toHaveLength(2);
  });
});
