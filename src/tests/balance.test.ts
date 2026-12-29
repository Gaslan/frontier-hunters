import { describe, expect, it } from 'vitest';
import {
  COMPANIONS,
  COMPANION_IDS,
  FIXED_DT,
  GATE_INTERACT_DISTANCE,
  LEADER_UNIT_ID,
  SQUAD_MEMBERS,
  SQUAD_MEMBER_IDS,
  UNIT_BODY_RADIUS,
  UPGRADES,
  WORLD_MAX_X,
  WORLD_MAX_Y,
  WORLD_MIN_X,
  WORLD_MIN_Y,
  ZONES,
} from '../core/BalanceConfig';
import { getUpgradeCost } from '../core/EconomySystem';
import { Simulation } from '../core/Simulation';
import type { EnemyState, ResourceBundle, UpgradeId, ZoneGateState, ZoneId } from '../core/types';

function moveToward(
  sim: Simulation,
  targetX: number,
  targetY: number,
  stopDist = 6
): void {
  const state = sim.getState();
  const { leader, worldMap, gates } = state;
  const dx = targetX - leader.x;
  const dy = targetY - leader.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= stopDist) {
    sim.setInput({ moveX: 0, moveY: 0 });
    return;
  }

  const dirX = dx / dist;
  const dirY = dy / dist;
  const probeDist = Math.min(dist, 54);
  const probePad = UNIT_BODY_RADIUS + 4;

  if (
    !worldMap.isPointBlocked(
      leader.x + dirX * probeDist,
      leader.y + dirY * probeDist,
      probePad,
      false,
      gates
    )
  ) {
    sim.setInput({ moveX: dirX, moveY: dirY });
    return;
  }

  // Steer around blocking rock_wall / lake / tree with multi-angle probing
  const baseAngle = Math.atan2(dirY, dirX);
  const offsets = [
    0.55,
    -0.55,
    1.05,
    -1.05,
    1.5,
    -1.5,
    2.05,
    -2.05,
  ];

  for (let i = 0; i < offsets.length; i++) {
    const a = baseAngle + offsets[i];
    const sx = Math.cos(a);
    const sy = Math.sin(a);
    if (
      !worldMap.isPointBlocked(
        leader.x + sx * probeDist,
        leader.y + sy * probeDist,
        probePad,
        false,
        gates
      )
    ) {
      sim.setInput({ moveX: sx, moveY: sy });
      return;
    }
  }

  sim.setInput({ moveX: dirX, moveY: dirY });
}

function getNextAffordableLockedGate(sim: Simulation): ZoneGateState | null {
  const state = sim.getState();
  for (let i = 0; i < state.gates.length; i++) {
    const gate = state.gates[i];
    if (gate.isUnlocked) continue;
    if (gate.zoneToUnlock > 2 && !state.unlockedZones.includes((gate.zoneToUnlock - 1) as ZoneId)) {
      continue;
    }
    if (!state.defeatedBosses.includes(gate.requiredBossId)) {
      continue;
    }
    if (
      state.bank.leather >= gate.cost.leather &&
      state.bank.iron >= gate.cost.iron &&
      state.bank.gold >= gate.cost.gold
    ) {
      return gate;
    }
  }
  return null;
}

function getNextLockedGateCost(sim: Simulation): ResourceBundle | null {
  const state = sim.getState();
  for (let i = 0; i < state.gates.length; i++) {
    const gate = state.gates[i];
    if (
      !gate.isUnlocked &&
      state.defeatedBosses.includes(gate.requiredBossId)
    ) {
      return gate.cost;
    }
  }
  return null;
}

function getHighestUnlockedZone(sim: Simulation): ZoneId {
  const zones = sim.getState().unlockedZones;
  return zones[zones.length - 1] ?? 1;
}

function getTotalEffectiveResources(sim: Simulation): ResourceBundle {
  const { bank, cargo } = sim.getState();
  return {
    leather: bank.leather + cargo.items.leather,
    iron: bank.iron + cargo.items.iron,
    gold: bank.gold + cargo.items.gold,
  };
}

function runCampPurchases(sim: Simulation): void {
  const state = sim.getState();
  const reserved = getNextLockedGateCost(sim) ?? { leather: 0, iron: 0, gold: 0 };

  // 1. Recruit squad members in order (gold)
  for (let i = 0; i < SQUAD_MEMBER_IDS.length; i++) {
    const id = SQUAD_MEMBER_IDS[i];
    if (state.unlockedSquadIds.includes(id)) {
      continue;
    }
    const cost = SQUAD_MEMBERS[id].unlockCostGold;
    if (state.bank.gold - cost >= reserved.gold) {
      sim.recruitSquadMember(id);
    }
  }

  // 2. Unlock animal companions in order (leather)
  for (let i = 0; i < COMPANION_IDS.length; i++) {
    const id = COMPANION_IDS[i];
    if (state.unlockedCompanions.includes(id)) {
      continue;
    }
    const cost = COMPANIONS[id].unlockCostLeather;
    if (state.bank.leather - cost >= reserved.leather) {
      sim.unlockCompanion(id);
    }
  }

  // 3. Assign unlocked companions to any open unit slots
  const unitOrder: string[] = [LEADER_UNIT_ID, ...state.unlockedSquadIds];
  for (let u = 0; u < unitOrder.length; u++) {
    const unitId = unitOrder[u];
    const maxSlots =
      unitId === LEADER_UNIT_ID ? state.leaderMaxCompanionSlots : 1;
    const assigned = state.unitCompanions[unitId] ?? [];
    if (assigned.length >= maxSlots) {
      continue;
    }
    for (let c = 0; c < state.unlockedCompanions.length; c++) {
      const compId = state.unlockedCompanions[c];
      if (!assigned.includes(compId)) {
        sim.assignCompanionToUnit(unitId, compId);
        if ((state.unitCompanions[unitId] ?? []).length >= maxSlots) {
          break;
        }
      }
    }
  }

  // 4. Purchase affordable upgrades without dipping into gate reserves
  const goldPriority: UpgradeId[] = [
    'cargo_capacity',
    'leader_hp',
    'leader_speed',
  ];
  const ironPriority: UpgradeId[] = ['weapon_hand_axe', 'weapon_hunting_knife'];

  let bought = true;
  while (bought) {
    bought = false;

    for (const id of ironPriority) {
      const cfg = UPGRADES[id];
      const lvl = state.upgrades[id];
      if (lvl >= cfg.maxLevel) continue;
      const cost = getUpgradeCost(id, lvl);
      if (state.bank.iron - cost >= reserved.iron) {
        if (sim.purchaseUpgrade(id)) {
          bought = true;
        }
      }
    }

    const nextSquad = SQUAD_MEMBER_IDS.find(
      (id) => !state.unlockedSquadIds.includes(id)
    );
    const saveForSquad =
      nextSquad !== undefined &&
      state.bank.gold >= SQUAD_MEMBERS[nextSquad].unlockCostGold * 0.55;

    if (!saveForSquad) {
      for (const id of goldPriority) {
        const cfg = UPGRADES[id];
        const lvl = state.upgrades[id];
        if (lvl >= cfg.maxLevel) continue;
        const cost = getUpgradeCost(id, lvl);
        if (state.bank.gold - cost >= reserved.gold) {
          if (sim.purchaseUpgrade(id)) {
            bought = true;
            break;
          }
        }
      }
    }

    const nextComp = COMPANION_IDS.find(
      (id) => !state.unlockedCompanions.includes(id)
    );
    const saveForComp =
      nextComp !== undefined &&
      state.bank.leather >= COMPANIONS[nextComp].unlockCostLeather * 0.5;

    if (!saveForComp) {
      const lvl = state.upgrades.kennel_level;
      if (lvl < UPGRADES.kennel_level.maxLevel) {
        const cost = getUpgradeCost('kennel_level', lvl);
        if (state.bank.leather - cost >= reserved.leather) {
          if (sim.purchaseUpgrade('kennel_level')) {
            bought = true;
          }
        }
      }
    }
  }
}

function findBestTarget(
  sim: Simulation,
  highestZone: ZoneId
): EnemyState | null {
  const state = sim.getState();
  const { leader, enemies, defeatedBosses, squadMembers, upgrades } = state;

  const zoneBossId = ZONES[highestZone].bossId;
  const bossNeeded =
    highestZone < 4 && !defeatedBosses.includes(zoneBossId);
  const readyForBoss =
    (highestZone === 1 &&
      (squadMembers.length >= 1 ||
        upgrades.weapon_hand_axe + upgrades.weapon_hunting_knife >= 2) &&
      leader.maxHp >= 140) ||
    (highestZone === 2 &&
      squadMembers.length >= 2 &&
      upgrades.weapon_hand_axe >= 4) ||
    (highestZone === 3 &&
      squadMembers.length >= 3 &&
      upgrades.weapon_hand_axe >= 7);

  if (bossNeeded && readyForBoss) {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.typeId === zoneBossId && e.aiState !== 'DEAD' && e.hp > 0) {
        return e;
      }
    }
  }

  let best: EnemyState | null = null;
  let bestDistSq = Infinity;

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.zoneId !== highestZone || e.isBoss || e.aiState === 'DEAD' || e.hp <= 0) {
      continue;
    }
    const dx = e.x - leader.x;
    const dy = e.y - leader.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = e;
    }
  }

  if (best === null) {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (
        !state.unlockedZones.includes(e.zoneId) ||
        e.aiState === 'DEAD' ||
        e.hp <= 0
      ) {
        continue;
      }
      const dx = e.x - leader.x;
      const dy = e.y - leader.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = e;
      }
    }
  }

  return best;
}

function getZoneWaypoint(zoneId: ZoneId): { x: number; y: number } {
  switch (zoneId) {
    case 1:
      return { x: 0, y: -500 };
    case 2:
      return { x: 500, y: 0 };
    case 3:
      return { x: -500, y: 0 };
    case 4:
      return { x: 0, y: 500 };
  }
}

function routeTowardPoint(
  sim: Simulation,
  targetX: number,
  targetY: number,
  stopDist: number
): void {
  const { leader, worldMap } = sim.getState();
  const leaderZone = worldMap.getZoneAt(leader.x, leader.y);
  const targetZone = worldMap.getZoneAt(targetX, targetY);
  const leaderDistCamp = Math.hypot(leader.x, leader.y);
  const targetDistCamp = Math.hypot(targetX, targetY);

  // If moving between different quadrants outside the camp ring, route via Ana Kamp (0, 0)
  if (
    leaderZone !== targetZone &&
    leaderDistCamp > 300 &&
    targetDistCamp > 300
  ) {
    moveToward(sim, 0, 0, 20);
    return;
  }

  // If leaving camp into a specific zone, aim through that zone's gate corridor first
  if (leaderDistCamp < 440 && targetDistCamp > 560) {
    const gateWp = getZoneWaypoint(targetZone);
    moveToward(sim, gateWp.x, gateWp.y, 18);
    return;
  }

  moveToward(sim, targetX, targetY, stopDist);
}

function assertNoInvalidNumbers(sim: Simulation): void {
  const s = sim.getState();
  expect(
    Number.isFinite(s.leader.x) &&
      s.leader.x >= WORLD_MIN_X &&
      s.leader.x <= WORLD_MAX_X
  ).toBe(true);
  expect(
    Number.isFinite(s.leader.y) &&
      s.leader.y >= WORLD_MIN_Y &&
      s.leader.y <= WORLD_MAX_Y
  ).toBe(true);
  expect(Number.isFinite(s.leader.hp) && s.leader.hp >= 0).toBe(true);
  expect(Number.isFinite(s.bank.leather) && s.bank.leather >= 0).toBe(true);
  expect(Number.isFinite(s.bank.iron) && s.bank.iron >= 0).toBe(true);
  expect(Number.isFinite(s.bank.gold) && s.bank.gold >= 0).toBe(true);
  expect(Number.isFinite(s.cargo.currentLoad) && s.cargo.currentLoad >= 0).toBe(true);
}

describe('Balance — 30-Minute Headless Economy Simulation (4-Way Map)', () => {
  it('hits zone gate pacing targets with zero NaN/negative values over 1800 seconds', () => {
    const sim = new Simulation({ seed: 20261229 });
    const state = sim.getState();

    const totalSeconds = 1800;
    const totalSteps = Math.round(totalSeconds / FIXED_DT);
    const reportMinutes = new Set([5, 10, 15, 20, 30]);
    const gateUnlockMinutes: Partial<Record<ZoneId, number>> = {};
    let mode: 'HUNT' | 'RETURN' | 'UNLOCK_GATE' = 'HUNT';
    let bossDefeats = 0;

    sim.events.on('target:defeated', (e) => {
      if (e.targetId.startsWith('boss_')) {
        bossDefeats++;
      }
    });

    const summaryRows: {
      min: number;
      zones: string;
      squad: number;
      companions: number;
      leaderSlots: number;
      leather: number;
      iron: number;
      gold: number;
      axeLv: number;
      hpLv: number;
    }[] = [];

    for (let step = 1; step <= totalSteps; step++) {
      const elapsedSec = step * FIXED_DT;
      const elapsedMin = elapsedSec / 60;
      const { leader, cargo, campCenter, isInCamp } = state;

      // 1. Mode transitions
      const cargoRatio =
        cargo.maxCapacity > 0 ? cargo.currentLoad / cargo.maxCapacity : 0;
      const hpRatio = leader.maxHp > 0 ? leader.hp / leader.maxHp : 0;

      let canAffordNextGate = false;
      for (let i = 0; i < state.gates.length; i++) {
        const g = state.gates[i];
        if (
          !g.isUnlocked &&
          state.defeatedBosses.includes(g.requiredBossId)
        ) {
          const total = getTotalEffectiveResources(sim);
          if (
            total.leather >= g.cost.leather &&
            total.iron >= g.cost.iron &&
            total.gold >= g.cost.gold
          ) {
            canAffordNextGate = true;
          }
          break;
        }
      }

      if (mode === 'HUNT') {
        if (cargoRatio >= 0.85 || hpRatio < 0.35 || canAffordNextGate) {
          mode = 'RETURN';
        }
      } else if (mode === 'RETURN' && isInCamp) {
        runCampPurchases(sim);
        const readyGate = getNextAffordableLockedGate(sim);
        if (readyGate !== null && leader.hp >= leader.maxHp * 0.9) {
          mode = 'UNLOCK_GATE';
        } else if (leader.hp >= leader.maxHp * 0.98) {
          mode = 'HUNT';
        }
      } else if (mode === 'UNLOCK_GATE') {
        const readyGate = getNextAffordableLockedGate(sim);
        if (readyGate === null) {
          mode = 'HUNT';
        } else {
          const dGate = Math.hypot(leader.x - readyGate.x, leader.y - readyGate.y);
          if (dGate <= GATE_INTERACT_DISTANCE - 10) {
            if (sim.unlockZoneGate(readyGate.zoneToUnlock)) {
              gateUnlockMinutes[readyGate.zoneToUnlock] = elapsedMin;
            }
            mode = 'HUNT';
          }
        }
      }

      // 2. Movement decision
      if (mode === 'RETURN') {
        routeTowardPoint(sim, campCenter.x, campCenter.y, 18);
      } else if (mode === 'UNLOCK_GATE') {
        const readyGate = getNextAffordableLockedGate(sim);
        if (readyGate !== null) {
          routeTowardPoint(sim, readyGate.x, readyGate.y, 120);
        } else {
          mode = 'HUNT';
        }
      } else {
        // Dodge any active boss telegraph targeting near the leader
        let dodgeX = 0;
        let dodgeY = 0;
        for (let i = 0; i < state.enemies.length; i++) {
          const e = state.enemies[i];
          const t = e.telegraph;
          if (!t || !t.active) continue;
          const dx = leader.x - t.x;
          const dy = leader.y - t.y;
          const dist = Math.hypot(dx, dy);
          if (dist < t.radius + 22) {
            if (dist < 1) {
              dodgeX = 0;
              dodgeY = 1;
            } else {
              dodgeX = dx / dist;
              dodgeY = dy / dist;
            }
            break;
          }
        }

        if (dodgeX !== 0 || dodgeY !== 0) {
          sim.setInput({ moveX: dodgeX, moveY: dodgeY });
        } else {
          // Pick up nearby loot if cargo has space (safe for negative coordinates!)
          let nearestLootDistSq = 180 * 180;
          let hasLoot = false;
          let lootX = 0;
          let lootY = 0;
          if (cargo.currentLoad < cargo.maxCapacity) {
            for (let i = 0; i < state.lootDrops.length; i++) {
              const drop = state.lootDrops[i];
              const dx = drop.x - leader.x;
              const dy = drop.y - leader.y;
              const dSq = dx * dx + dy * dy;
              if (dSq < nearestLootDistSq) {
                nearestLootDistSq = dSq;
                hasLoot = true;
                lootX = drop.x;
                lootY = drop.y;
              }
            }
          }

          if (hasLoot) {
            moveToward(sim, lootX, lootY, 12);
          } else {
            const highestZone = getHighestUnlockedZone(sim);
            const target = findBestTarget(sim, highestZone);
            if (target) {
              routeTowardPoint(sim, target.x, target.y, 70);
            } else {
              const anchor = ZONES[highestZone].patrolAnchor;
              routeTowardPoint(sim, anchor.x, anchor.y, 40);
            }
          }
        }
      }

      sim.step(FIXED_DT);

      if (step % 600 === 0) {
        assertNoInvalidNumbers(sim);
      }

      if (step % 3600 === 0) {
        const min = step / 3600;
        if (reportMinutes.has(min)) {
          summaryRows.push({
            min,
            zones: state.unlockedZones.join(','),
            squad: state.unlockedSquadIds.length,
            companions: state.unlockedCompanions.length,
            leaderSlots: state.leaderMaxCompanionSlots,
            leather: state.bank.leather,
            iron: state.bank.iron,
            gold: state.bank.gold,
            axeLv: state.upgrades.weapon_hand_axe,
            hpLv: state.upgrades.leader_hp,
          });
        }
      }
    }

    assertNoInvalidNumbers(sim);

    console.log('\n=== 30-MINUTE ECONOMY SIMULATION SUMMARY (V2.1 4-WAY) ===');
    console.table(summaryRows);
    console.log('Gate unlock minutes:', {
      zone2:
        gateUnlockMinutes[2] !== undefined
          ? Number(gateUnlockMinutes[2].toFixed(2))
          : null,
      zone3:
        gateUnlockMinutes[3] !== undefined
          ? Number(gateUnlockMinutes[3].toFixed(2))
          : null,
      zone4:
        gateUnlockMinutes[4] !== undefined
          ? Number(gateUnlockMinutes[4].toFixed(2))
          : null,
    });
    console.log('Boss defeats:', bossDefeats);

    // Mandatory pacing assertions
    expect(gateUnlockMinutes[2]).toBeDefined();
    expect(gateUnlockMinutes[2] as number).toBeGreaterThanOrEqual(4);
    expect(gateUnlockMinutes[2] as number).toBeLessThanOrEqual(11);

    expect(gateUnlockMinutes[3]).toBeDefined();
    expect(gateUnlockMinutes[3] as number).toBeGreaterThanOrEqual(13);
    expect(gateUnlockMinutes[3] as number).toBeLessThanOrEqual(26);
    expect(state.leaderMaxCompanionSlots).toBe(2);

    expect(state.unlockedSquadIds.length).toBeGreaterThanOrEqual(3);
    expect(state.unlockedCompanions.length).toBeGreaterThanOrEqual(2);
  });
});
