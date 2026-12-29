import { describe, expect, it } from 'vitest';
import {
  COMPANIONS,
  ENEMIES,
  FIXED_DT,
  GATE_BARRIER_PADDING,
  LEADER_BASE_SPEED,
  LEADER_UNIT_ID,
  SQUAD_MEMBERS,
  ZONES,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import type {
  BossSlamEvent,
  BossTelegraphEvent,
  SaveData,
  ZoneUnlockedEvent,
} from '../core/types';

describe('Phase 6 — 4 Biomes, Boss Telegraph, Zone Gates & 2nd Companion Slot', () => {
  it('clamps leader at locked gate barrier and updates currentZone as leader crosses unlocked zones', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();

    expect(state.currentZone).toBe(1);
    expect(state.unlockedZones).toEqual([1]);

    // Walk straight north toward Gate 1 (y: 3600)
    const stepsToGate1 =
      Math.ceil(((state.leader.y - ZONES[2].maxY) / LEADER_BASE_SPEED) / FIXED_DT) + 60;
    sim.setInput({ moveX: 0, moveY: -1 });
    for (let i = 0; i < stepsToGate1; i++) {
      sim.step(FIXED_DT);
    }

    expect(state.leader.y).toBe(ZONES[2].maxY + GATE_BARRIER_PADDING);
    expect(state.currentZone).toBe(1);

    // Defeat boss and pay cost to unlock Zone 2
    state.defeatedBosses.push('boss_redback');
    state.bank.leather = ZONES[2].gateCost.leather;
    state.bank.iron = ZONES[2].gateCost.iron;
    state.bank.gold = ZONES[2].gateCost.gold;

    expect(sim.unlockZoneGate(2)).toBe(true);
    expect(state.unlockedZones).toEqual([1, 2]);

    // Now walking north enters Zone 2 and stops at Gate 2 (y: 2400)
    const stepsToGate2 =
      Math.ceil(((state.leader.y - ZONES[3].maxY) / LEADER_BASE_SPEED) / FIXED_DT) + 60;
    for (let i = 0; i < stepsToGate2; i++) {
      sim.step(FIXED_DT);
    }
    expect(state.leader.y).toBe(ZONES[3].maxY + GATE_BARRIER_PADDING);
    expect(state.currentZone).toBe(2);
  });

  it('executes boss TELEGRAPH lifecycle, slams AoE on units inside circle, and allows dodging outside radius', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    // Give squad member to verify AoE hits both leader and squad
    state.bank.gold = SQUAD_MEMBERS.archer.unlockCostGold;
    expect(sim.recruitSquadMember('archer')).toBe(true);
    const archer = state.squadMembers[0];

    // Place leader and boss outside camp in Zone 1
    leader.x = 800;
    leader.y = 3950;
    leader.hp = 500;
    leader.maxHp = 500;
    leader.leftHand.cooldownRemaining = 999;
    leader.rightHand.cooldownRemaining = 999;

    archer.x = leader.x + 25;
    archer.y = leader.y;
    archer.hp = 300;
    archer.maxHp = 300;
    archer.leftHand.cooldownRemaining = 999;
    archer.rightHand.cooldownRemaining = 999;

    const boss = createEnemyState('boss_redback', 'boss_redback', 800, 3810);
    boss.patrolWaitTimer = 10;
    enemies.push(boss);

    const telegraphs: BossTelegraphEvent[] = [];
    const slams: BossSlamEvent[] = [];
    sim.events.on('boss:telegraph', (e) => telegraphs.push(e));
    sim.events.on('boss:slam', (e) => slams.push(e));

    // Step once -> boss aggros and enters TELEGRAPH
    sim.step(FIXED_DT);
    expect(boss.aiState).toBe('TELEGRAPH');
    expect(boss.telegraph).not.toBeNull();
    expect(telegraphs).toHaveLength(1);
    const bossStartX = boss.x;
    const bossStartY = boss.y;

    // Halfway through duration: boss stays stationary, no slam yet
    const halfSteps = Math.floor(
      ((ENEMIES.boss_redback.telegraphDuration ?? 1.2) * 0.5) / FIXED_DT
    );
    for (let i = 0; i < halfSteps; i++) {
      // Keep archer inside circle
      archer.x = boss.telegraph?.x ?? archer.x;
      archer.y = boss.telegraph?.y ?? archer.y;
      sim.step(FIXED_DT);
    }
    expect(boss.x).toBe(bossStartX);
    expect(boss.y).toBe(bossStartY);
    expect(slams).toHaveLength(0);

    // Move leader OUTSIDE the red circle (dodge) while keeping archer INSIDE
    const telegraphX = boss.telegraph?.x ?? 800;
    const telegraphY = boss.telegraph?.y ?? 3950;
    const telegraphRadius = boss.telegraph?.radius ?? 95;
    leader.x = telegraphX + telegraphRadius + 45;
    leader.y = telegraphY;
    const leaderHpBeforeSlam = leader.hp;
    const archerHpBeforeSlam = archer.hp;

    // Advance past completion
    const remainSteps = Math.ceil(
      ((ENEMIES.boss_redback.telegraphDuration ?? 1.2) * 0.7) / FIXED_DT
    );
    for (let i = 0; i < remainSteps; i++) {
      archer.x = telegraphX;
      archer.y = telegraphY;
      sim.step(FIXED_DT);
      if (slams.length > 0) {
        break;
      }
    }

    expect(slams).toHaveLength(1);
    expect(boss.telegraph).toBeNull();
    expect(leader.hp).toBe(leaderHpBeforeSlam); // dodged!
    expect(archer.hp).toBe(
      archerHpBeforeSlam - (ENEMIES.boss_redback.telegraphDamage ?? 0)
    );
  });

  it('enforces boss-kill and resource gates, unlocks Zone 3 second companion slot, and emits zone:unlocked', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();

    const unlockedEvents: ZoneUnlockedEvent[] = [];
    sim.events.on('zone:unlocked', (e) => unlockedEvents.push(e));

    // Fund resources, but boss not yet defeated -> must reject
    state.bank.leather = 500;
    state.bank.iron = 500;
    state.bank.gold = 1000;
    expect(sim.unlockZoneGate(2)).toBe(false);

    // Defeat Redback but drain gold -> must reject
    state.defeatedBosses.push('boss_redback');
    state.bank.gold = ZONES[2].gateCost.gold - 1;
    expect(sim.unlockZoneGate(2)).toBe(false);

    // Fund exact Zone 2 cost -> unlock succeeds
    state.bank.leather = ZONES[2].gateCost.leather;
    state.bank.iron = ZONES[2].gateCost.iron;
    state.bank.gold = ZONES[2].gateCost.gold;
    expect(sim.unlockZoneGate(2)).toBe(true);
    expect(state.bank).toEqual({ leather: 0, iron: 0, gold: 0 });
    expect(state.leaderMaxCompanionSlots).toBe(1);

    // Unlock Zone 3 -> leader gets 2nd companion slot
    state.defeatedBosses.push('boss_ironjaw');
    state.bank.leather =
      ZONES[3].gateCost.leather +
      COMPANIONS.hound.unlockCostLeather +
      COMPANIONS.wolf.unlockCostLeather;
    state.bank.iron = ZONES[3].gateCost.iron;
    state.bank.gold = ZONES[3].gateCost.gold;

    expect(sim.unlockZoneGate(3)).toBe(true);
    expect(state.unlockedZones).toEqual([1, 2, 3]);
    expect(state.leaderMaxCompanionSlots).toBe(2);
    expect(unlockedEvents).toEqual([{ zoneId: 2 }, { zoneId: 3 }]);

    // Unlock hound & wolf -> both active simultaneously on leader
    expect(sim.unlockCompanion('hound')).toBe(true);
    expect(sim.unlockCompanion('wolf')).toBe(true);
    expect(state.unitCompanions[LEADER_UNIT_ID]).toEqual(['hound', 'wolf']);
    expect(state.companions).toHaveLength(2);
  });

  it('persists unlockedZones, defeatedBosses, and 2 leader companions across save/load and handles legacy saves', () => {
    const simA = new Simulation({ enemies: [] });
    const stateA = simA.getState();

    stateA.defeatedBosses.push('boss_redback', 'boss_ironjaw');
    stateA.bank.leather =
      ZONES[2].gateCost.leather +
      ZONES[3].gateCost.leather +
      COMPANIONS.hound.unlockCostLeather +
      COMPANIONS.wolf.unlockCostLeather;
    stateA.bank.iron = ZONES[2].gateCost.iron + ZONES[3].gateCost.iron;
    stateA.bank.gold = ZONES[2].gateCost.gold + ZONES[3].gateCost.gold;
    expect(simA.unlockZoneGate(2)).toBe(true);
    expect(simA.unlockZoneGate(3)).toBe(true);
    expect(simA.unlockCompanion('hound')).toBe(true);
    expect(simA.unlockCompanion('wolf')).toBe(true);

    const exported = simA.exportSaveData();
    const simB = new Simulation({ enemies: [] });
    simB.loadSaveData(exported);
    const stateB = simB.getState();

    expect(stateB.unlockedZones).toEqual([1, 2, 3]);
    expect(stateB.defeatedBosses).toEqual(['boss_redback', 'boss_ironjaw']);
    expect(stateB.gates[0].isUnlocked).toBe(true);
    expect(stateB.gates[1].isUnlocked).toBe(true);
    expect(stateB.gates[2].isUnlocked).toBe(false);
    expect(stateB.leaderMaxCompanionSlots).toBe(2);
    expect(stateB.unitCompanions[LEADER_UNIT_ID]).toEqual(['hound', 'wolf']);
    expect(stateB.companions).toHaveLength(2);

    // Backward compatibility: legacy save without unlockedZones / defeatedBosses
    const legacySave: SaveData = {
      version: 1,
      bank: { leather: 20, iron: 10, gold: 30 },
      upgrades: {
        leader_hp: 0,
        leader_speed: 0,
        cargo_capacity: 0,
        weapon_hunting_knife: 0,
        weapon_hand_axe: 0,
        kennel_level: 0,
      },
    };
    const simC = new Simulation({ enemies: [] });
    simC.loadSaveData(legacySave);
    expect(simC.getState().unlockedZones).toEqual([1]);
    expect(simC.getState().defeatedBosses).toEqual([]);
    expect(simC.getState().leaderMaxCompanionSlots).toBe(1);
  });
});
