import { describe, expect, it } from 'vitest';
import {
  COMPANIONS,
  ENEMIES,
  FIXED_DT,
  LEADER_BASE_SPEED,
  LEADER_UNIT_ID,
  SQUAD_MEMBERS,
  UNIT_BODY_RADIUS,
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
  it('clamps leader at locked East/West gate barriers and updates currentZone as leader crosses unlocked zones', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const eastGate = state.gates.find((g) => g.zoneToUnlock === 2)!;
    const westGate = state.gates.find((g) => g.zoneToUnlock === 3)!;

    expect(state.currentZone).toBe(1);
    expect(state.unlockedZones).toEqual([1]);

    // Walk straight east toward Kaya Göçüğü (x: 500, y: 0)
    const stepsToEast = Math.ceil((eastGate.x / LEADER_BASE_SPEED) / FIXED_DT) + 60;
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < stepsToEast; i++) {
      sim.step(FIXED_DT);
    }

    expect(state.leader.x).toBeLessThanOrEqual(
      eastGate.x - eastGate.width * 0.5 - UNIT_BODY_RADIUS + 0.5
    );
    expect(state.currentZone).toBe(2);

    // Defeat boss and pay cost to unlock Zone 2 (leader is right beside East gate)
    state.defeatedBosses.push('boss_redback');
    state.bank.leather = ZONES[2].gateCost.leather;
    state.bank.iron = ZONES[2].gateCost.iron;
    state.bank.gold = ZONES[2].gateCost.gold;

    expect(sim.unlockZoneGate(2)).toBe(true);
    expect(state.unlockedZones).toEqual([1, 2]);

    // Now walking east crosses through the unlocked gate into Zone 2
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT);
    }
    expect(state.leader.x).toBeGreaterThan(eastGate.x + eastGate.width);

    // Walk west toward Yıkık Köprü (x: -500, y: 0)
    const stepsToWest = Math.ceil(((state.leader.x - westGate.x) / LEADER_BASE_SPEED) / FIXED_DT) + 120;
    sim.setInput({ moveX: -1, moveY: 0 });
    for (let i = 0; i < stepsToWest; i++) {
      sim.step(FIXED_DT);
    }
    expect(state.leader.x).toBeGreaterThanOrEqual(
      westGate.x + westGate.width * 0.5 + UNIT_BODY_RADIUS - 0.5
    );
    expect(state.currentZone).toBe(3);
  });

  it('executes boss TELEGRAPH lifecycle, slams AoE on units inside circle, and allows dodging outside radius', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    state.bank.gold = SQUAD_MEMBERS.archer.unlockCostGold;
    expect(sim.recruitSquadMember('archer')).toBe(true);
    const archer = state.squadMembers[0];

    // Place leader and boss in North Zone 1
    leader.x = 0;
    leader.y = -1700;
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

    const boss = createEnemyState('boss_redback', 'boss_redback', 0, -1840);
    boss.patrolWaitTimer = 10;
    enemies.push(boss);

    const telegraphs: BossTelegraphEvent[] = [];
    const slams: BossSlamEvent[] = [];
    sim.events.on('boss:telegraph', (e) => telegraphs.push(e));
    sim.events.on('boss:slam', (e) => slams.push(e));

    sim.step(FIXED_DT);
    expect(boss.aiState).toBe('TELEGRAPH');
    expect(boss.telegraph).not.toBeNull();
    expect(telegraphs).toHaveLength(1);
    const bossStartX = boss.x;
    const bossStartY = boss.y;

    const halfSteps = Math.floor(
      ((ENEMIES.boss_redback.telegraphDuration ?? 1.2) * 0.5) / FIXED_DT
    );
    for (let i = 0; i < halfSteps; i++) {
      archer.x = boss.telegraph?.x ?? archer.x;
      archer.y = boss.telegraph?.y ?? archer.y;
      sim.step(FIXED_DT);
    }
    expect(boss.x).toBe(bossStartX);
    expect(boss.y).toBe(bossStartY);
    expect(slams).toHaveLength(0);

    const telegraphX = boss.telegraph?.x ?? 0;
    const telegraphY = boss.telegraph?.y ?? -1700;
    const telegraphRadius = boss.telegraph?.radius ?? 95;
    leader.x = telegraphX + telegraphRadius + 45;
    leader.y = telegraphY;
    const leaderHpBeforeSlam = leader.hp;
    const archerHpBeforeSlam = archer.hp;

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
    expect(leader.hp).toBe(leaderHpBeforeSlam);
    expect(archer.hp).toBe(
      archerHpBeforeSlam - (ENEMIES.boss_redback.telegraphDamage ?? 0)
    );
  });

  it('enforces boss-kill, resource, and 200px proximity gates, unlocks Zone 3 second companion slot, and emits zone:unlocked', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const eastGate = state.gates.find((g) => g.zoneToUnlock === 2)!;
    const westGate = state.gates.find((g) => g.zoneToUnlock === 3)!;

    const unlockedEvents: ZoneUnlockedEvent[] = [];
    sim.events.on('zone:unlocked', (e) => unlockedEvents.push(e));

    // Move near East gate
    state.leader.x = eastGate.x - 100;
    state.leader.y = eastGate.y;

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

    // Move near West gate and unlock Zone 3 -> leader gets 2nd companion slot
    state.leader.x = westGate.x + 100;
    state.leader.y = westGate.y;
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

    expect(sim.unlockCompanion('hound')).toBe(true);
    expect(sim.unlockCompanion('wolf')).toBe(true);
    expect(state.unitCompanions[LEADER_UNIT_ID]).toEqual(['hound', 'wolf']);
    expect(state.companions).toHaveLength(2);
  });

  it('persists unlockedZones, defeatedBosses, and 2 leader companions across save/load and restores leader safely at (0, 0)', () => {
    const simA = new Simulation({ enemies: [] });
    const stateA = simA.getState();
    const eastGate = stateA.gates.find((g) => g.zoneToUnlock === 2)!;
    const westGate = stateA.gates.find((g) => g.zoneToUnlock === 3)!;

    stateA.defeatedBosses.push('boss_redback', 'boss_ironjaw');
    stateA.bank.leather =
      ZONES[2].gateCost.leather +
      ZONES[3].gateCost.leather +
      COMPANIONS.hound.unlockCostLeather +
      COMPANIONS.wolf.unlockCostLeather;
    stateA.bank.iron = ZONES[2].gateCost.iron + ZONES[3].gateCost.iron;
    stateA.bank.gold = ZONES[2].gateCost.gold + ZONES[3].gateCost.gold;

    stateA.leader.x = eastGate.x - 100;
    stateA.leader.y = eastGate.y;
    expect(simA.unlockZoneGate(2)).toBe(true);

    stateA.leader.x = westGate.x + 100;
    stateA.leader.y = westGate.y;
    expect(simA.unlockZoneGate(3)).toBe(true);

    expect(simA.unlockCompanion('hound')).toBe(true);
    expect(simA.unlockCompanion('wolf')).toBe(true);

    const exported = simA.exportSaveData();
    const simB = new Simulation({ enemies: [] });
    simB.getState().leader.x = 1234;
    simB.getState().leader.y = -999;
    simB.loadSaveData(exported);
    const stateB = simB.getState();

    // Leader always restored safely to Ana Kamp (0, 0)
    expect(stateB.leader.x).toBe(0);
    expect(stateB.leader.y).toBe(0);
    expect(stateB.unlockedZones).toEqual([1, 2, 3]);
    expect(stateB.defeatedBosses).toEqual(['boss_redback', 'boss_ironjaw']);
    expect(stateB.gates[0].isUnlocked).toBe(true);
    expect(stateB.gates[1].isUnlocked).toBe(true);
    expect(stateB.gates[2].isUnlocked).toBe(false);
    expect(stateB.leaderMaxCompanionSlots).toBe(2);
    expect(stateB.unitCompanions[LEADER_UNIT_ID]).toEqual(['hound', 'wolf']);
    expect(stateB.companions).toHaveLength(2);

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
    expect(simC.getState().leader.x).toBe(0);
    expect(simC.getState().leader.y).toBe(0);
  });
});
