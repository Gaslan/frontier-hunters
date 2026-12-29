import { describe, expect, it } from 'vitest';
import {
  COMPANIONS,
  COMPANION_IDS,
  FIXED_DT,
  LEADER_UNIT_ID,
  SQUAD_MEMBERS,
  SQUAD_MEMBER_IDS,
  UNIT_BODY_RADIUS,
  UPGRADES,
  ZONES,
} from '../core/BalanceConfig';
import { getUpgradeCost } from '../core/EconomySystem';
import { isPointNearObstacle } from '../core/ObstacleSystem';
import { Simulation } from '../core/Simulation';
import type { EnemyState, ResourceBundle, UpgradeId, ZoneId } from '../core/types';

function moveToward(
  sim: Simulation,
  targetX: number,
  targetY: number,
  stopDist = 6
): void {
  const state = sim.getState();
  const { leader, obstacles } = state;
  const dx = targetX - leader.x;
  const dy = targetY - leader.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= stopDist) {
    sim.setInput({ moveX: 0, moveY: 0 });
    return;
  }

  const dirX = dx / dist;
  const dirY = dy / dist;
  const probeDist = Math.min(dist, 44);
  const probePad = UNIT_BODY_RADIUS + 4;

  if (
    !isPointNearObstacle(
      leader.x + dirX * probeDist,
      leader.y + dirY * probeDist,
      obstacles,
      probePad
    )
  ) {
    sim.setInput({ moveX: dirX, moveY: dirY });
    return;
  }

  // Try steering around the blocking obstacle, biasing toward the clear central road (x = 800) first.
  const baseAngle = Math.atan2(dirY, dirX);
  const preferSign =
    Math.abs(dirY) >= Math.abs(dirX)
      ? (leader.x >= 800 ? 1 : -1) * (dirY < 0 ? -1 : 1)
      : dirY >= 0
        ? 1
        : -1;
  const offsets = [
    0.7 * preferSign,
    -0.7 * preferSign,
    1.25 * preferSign,
    -1.25 * preferSign,
    1.57 * preferSign,
    -1.57 * preferSign,
  ];

  for (let i = 0; i < offsets.length; i++) {
    const a = baseAngle + offsets[i];
    const sx = Math.cos(a);
    const sy = Math.sin(a);
    if (
      !isPointNearObstacle(
        leader.x + sx * probeDist,
        leader.y + sy * probeDist,
        obstacles,
        probePad
      )
    ) {
      sim.setInput({ moveX: sx, moveY: sy });
      return;
    }
  }

  sim.setInput({ moveX: dirX, moveY: dirY });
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

function runCampPurchases(
  sim: Simulation,
  gateUnlockMinutes: Partial<Record<ZoneId, number>>,
  elapsedMinutes: number
): void {
  const state = sim.getState();

  // 1. Unlock any eligible zone gate first
  for (let i = 0; i < state.gates.length; i++) {
    const gate = state.gates[i];
    if (!gate.isUnlocked && sim.unlockZoneGate(gate.zoneToUnlock)) {
      gateUnlockMinutes[gate.zoneToUnlock] = elapsedMinutes;
    }
  }

  // Reserve funds for the next gate if its boss is already defeated
  const reserved = getNextLockedGateCost(sim) ?? { leather: 0, iron: 0, gold: 0 };

  // 2. Recruit squad members in order (gold)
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

  // 3. Unlock animal companions in order (leather)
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

  // 4. Assign unlocked companions to any open unit slots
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

  // 5. Purchase affordable upgrades without dipping into gate reserves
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

    // Buy gold upgrades only after checking if we're close to recruiting next squad member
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
        // Pick the cheapest affordable gold upgrade to balance stats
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

  // Decide if ready to challenge the undefeated boss of highest unlocked zone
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

  // Otherwise pick the nearest alive non-boss enemy in the highest unlocked zone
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

  // Fallback: any alive enemy in unlocked zones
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

function assertNoInvalidNumbers(sim: Simulation): void {
  const s = sim.getState();
  expect(Number.isFinite(s.leader.x) && s.leader.x >= 0).toBe(true);
  expect(Number.isFinite(s.leader.y) && s.leader.y >= 0).toBe(true);
  expect(Number.isFinite(s.leader.hp) && s.leader.hp >= 0).toBe(true);
  expect(Number.isFinite(s.bank.leather) && s.bank.leather >= 0).toBe(true);
  expect(Number.isFinite(s.bank.iron) && s.bank.iron >= 0).toBe(true);
  expect(Number.isFinite(s.bank.gold) && s.bank.gold >= 0).toBe(true);
  expect(Number.isFinite(s.cargo.currentLoad) && s.cargo.currentLoad >= 0).toBe(true);
}

describe('Balance — 30-Minute Headless Economy Simulation', () => {
  it('hits zone gate pacing targets with zero NaN/negative values over 1800 seconds', () => {
    const sim = new Simulation({ seed: 20261229 });
    const state = sim.getState();

    const totalSeconds = 1800;
    const totalSteps = Math.round(totalSeconds / FIXED_DT);
    const reportMinutes = new Set([5, 10, 15, 20, 30]);
    const gateUnlockMinutes: Partial<Record<ZoneId, number>> = {};
    let mode: 'HUNT' | 'RETURN' = 'HUNT';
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

      // Check if returning to camp lets us unlock the next gate right now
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
      } else if (isInCamp) {
        runCampPurchases(sim, gateUnlockMinutes, elapsedMin);
        if (leader.hp >= leader.maxHp * 0.98) {
          mode = 'HUNT';
        }
      }

      // 2. Movement decision
      if (mode === 'RETURN') {
        moveToward(sim, campCenter.x, campCenter.y, 18);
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
          // Pick up nearby loot if cargo has space
          let nearestLootDistSq = 180 * 180;
          let lootX = -1;
          let lootY = -1;
          if (cargo.currentLoad < cargo.maxCapacity) {
            for (let i = 0; i < state.lootDrops.length; i++) {
              const drop = state.lootDrops[i];
              const dx = drop.x - leader.x;
              const dy = drop.y - leader.y;
              const dSq = dx * dx + dy * dy;
              if (dSq < nearestLootDistSq) {
                nearestLootDistSq = dSq;
                lootX = drop.x;
                lootY = drop.y;
              }
            }
          }

          if (lootX >= 0) {
            moveToward(sim, lootX, lootY, 12);
          } else {
            const highestZone = getHighestUnlockedZone(sim);
            const target = findBestTarget(sim, highestZone);
            if (target) {
              moveToward(sim, target.x, target.y, 70);
            } else {
              // Patrol center of highest unlocked zone waiting for respawn
              const zone = ZONES[highestZone];
              moveToward(sim, 800, (zone.minY + zone.maxY) * 0.5, 40);
            }
          }
        }
      }

      sim.step(FIXED_DT);

      // Periodic integrity check every 10 simulated seconds
      if (step % 600 === 0) {
        assertNoInvalidNumbers(sim);
      }

      // Minute snapshot reporting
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

    // Final integrity check
    assertNoInvalidNumbers(sim);

    console.log('\n=== 30-MINUTE ECONOMY SIMULATION SUMMARY ===');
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
