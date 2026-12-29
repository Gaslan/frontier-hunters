import {
  BLEED_BURST_BONUS,
  BLEED_HIT_THRESHOLD,
  ENEMIES,
  GATE_BARRIER_PADDING,
  HEAVY_AXE_BOSS_KNOCKBACK_DISTANCE,
  IRON_MACE_BOSS_STUN_MULTIPLIER,
  IRON_MACE_STUN_DURATION,
  PIERCE_LINE_PADDING,
  SQUAD_PASSIVE_ATTACK_SPEED_BONUS,
  SQUAD_PASSIVE_MELEE_DAMAGE_BONUS,
  SQUAD_PASSIVE_RANGED_DAMAGE_BONUS,
  WEAPONS,
} from './BalanceConfig';
import { getEffectiveWeaponDamage } from './EconomySystem';
import { clearEnemyStatus, provokeEnemy } from './EnemyAI';
import type { EventBus } from './EventBus';
import { resolveCircleAgainstObstacles } from './ObstacleSystem';
import type { SpatialGrid } from './SpatialGrid';
import type {
  CoreEventMap,
  EnemyState,
  GameState,
  HandSlot,
  HumanUnitState,
  WeaponSlotState,
} from './types';

const TIMER_EPSILON = 1e-9;

// Module-level reusable buffers to avoid allocations in the hot update loop.
const queryBuffer: EnemyState[] = [];
const nearestTargets: EnemyState[] = [];
const nearestDistSq: number[] = [];

function isAlive(enemy: EnemyState): boolean {
  return enemy.aiState !== 'DEAD' && enemy.hp > 0;
}

function selectNearestAliveTargets(
  candidates: readonly EnemyState[],
  originX: number,
  originY: number,
  maxTargets: number,
  outTargets: EnemyState[],
  outDistSq: number[]
): void {
  outTargets.length = 0;
  outDistSq.length = 0;

  if (maxTargets <= 0) {
    return;
  }

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (!isAlive(candidate)) {
      continue;
    }

    const dx = candidate.x - originX;
    const dy = candidate.y - originY;
    const distSq = dx * dx + dy * dy;

    let insertIdx = outTargets.length;
    while (insertIdx > 0) {
      const prevDistSq = outDistSq[insertIdx - 1];
      const shouldShift =
        distSq < prevDistSq ||
        (distSq === prevDistSq && candidate.id < outTargets[insertIdx - 1].id);
      if (!shouldShift) {
        break;
      }
      insertIdx--;
    }

    if (insertIdx >= maxTargets) {
      continue;
    }

    const currentLen = outTargets.length;
    const nextLen = currentLen < maxTargets ? currentLen + 1 : maxTargets;
    outTargets.length = nextLen;
    outDistSq.length = nextLen;

    for (let j = nextLen - 1; j > insertIdx; j--) {
      outTargets[j] = outTargets[j - 1];
      outDistSq[j] = outDistSq[j - 1];
    }

    outTargets[insertIdx] = candidate;
    outDistSq[insertIdx] = distSq;
  }
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function selectPierceTargets(
  candidates: readonly EnemyState[],
  originX: number,
  originY: number,
  range: number,
  maxTargets: number,
  facingAngle: number,
  outTargets: EnemyState[],
  outDistSq: number[]
): void {
  outTargets.length = 0;
  outDistSq.length = 0;

  if (maxTargets <= 0) {
    return;
  }

  // First find nearest alive enemy as primary direction anchor
  let primary: EnemyState | null = null;
  let primaryDistSq = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (!isAlive(candidate)) {
      continue;
    }
    const dx = candidate.x - originX;
    const dy = candidate.y - originY;
    const distSq = dx * dx + dy * dy;
    if (
      primary === null ||
      distSq < primaryDistSq ||
      (distSq === primaryDistSq && candidate.id < primary.id)
    ) {
      primary = candidate;
      primaryDistSq = distSq;
    }
  }

  if (primary === null) {
    return;
  }

  let dirX = primary.x - originX;
  let dirY = primary.y - originY;
  const primaryDist = Math.hypot(dirX, dirY);
  if (primaryDist > TIMER_EPSILON) {
    dirX /= primaryDist;
    dirY /= primaryDist;
  } else {
    dirX = Math.cos(facingAngle);
    dirY = Math.sin(facingAngle);
  }

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (!isAlive(candidate)) {
      continue;
    }

    const dx = candidate.x - originX;
    const dy = candidate.y - originY;
    const distSq = dx * dx + dy * dy;

    if (candidate.id !== primary.id) {
      const proj = dx * dirX + dy * dirY;
      if (proj < 0) {
        continue;
      }
      const clampedT = proj > range ? range : proj;
      const closestX = dirX * clampedT;
      const closestY = dirY * clampedT;
      const perpX = dx - closestX;
      const perpY = dy - closestY;
      const maxPerp = candidate.radius + PIERCE_LINE_PADDING;
      if (perpX * perpX + perpY * perpY > maxPerp * maxPerp) {
        continue;
      }
    }

    let insertIdx = outTargets.length;
    while (insertIdx > 0) {
      const prevDistSq = outDistSq[insertIdx - 1];
      const shouldShift =
        distSq < prevDistSq ||
        (distSq === prevDistSq && candidate.id < outTargets[insertIdx - 1].id);
      if (!shouldShift) {
        break;
      }
      insertIdx--;
    }

    if (insertIdx >= maxTargets) {
      continue;
    }

    const currentLen = outTargets.length;
    const nextLen = currentLen < maxTargets ? currentLen + 1 : maxTargets;
    outTargets.length = nextLen;
    outDistSq.length = nextLen;

    for (let j = nextLen - 1; j > insertIdx; j--) {
      outTargets[j] = outTargets[j - 1];
      outDistSq[j] = outDistSq[j - 1];
    }

    outTargets[insertIdx] = candidate;
    outDistSq[insertIdx] = distSq;
  }
}

function applyKnockback(
  enemy: EnemyState,
  originX: number,
  originY: number,
  fallbackAngle: number,
  distance: number,
  state: Readonly<GameState>
): void {
  let dx = enemy.x - originX;
  let dy = enemy.y - originY;
  const dist = Math.hypot(dx, dy);
  if (dist > TIMER_EPSILON) {
    dx /= dist;
    dy /= dist;
  } else {
    dx = Math.cos(fallbackAngle);
    dy = Math.sin(fallbackAngle);
  }

  let minAllowedY = enemy.radius;
  const { gates } = state;
  for (let g = 0; g < gates.length; g++) {
    const gate = gates[g];
    if (!gate.isUnlocked && enemy.y >= gate.gateY) {
      const barrierY = gate.gateY + GATE_BARRIER_PADDING;
      if (barrierY > minAllowedY) {
        minAllowedY = barrierY;
      }
    }
  }

  enemy.x = clamp(
    enemy.x + dx * distance,
    enemy.radius,
    state.worldWidth - enemy.radius
  );
  enemy.y = clamp(
    enemy.y + dy * distance,
    minAllowedY,
    state.worldHeight - enemy.radius
  );
  resolveCircleAgainstObstacles(
    enemy,
    enemy.radius,
    state.obstacles,
    state.worldWidth,
    state.worldHeight,
    minAllowedY
  );
}

function processHandSlot(
  unit: HumanUnitState,
  state: Readonly<GameState>,
  hand: HandSlot,
  slot: WeaponSlotState,
  grid: SpatialGrid<EnemyState>,
  dt: number,
  eventBus: EventBus<CoreEventMap>,
  onEnemyDefeated: (enemy: EnemyState) => void
): void {
  if (slot.weaponId === null) {
    slot.cooldownRemaining = 0;
    return;
  }

  slot.cooldownRemaining = Math.max(0, slot.cooldownRemaining - dt);
  if (slot.cooldownRemaining <= TIMER_EPSILON) {
    slot.cooldownRemaining = 0;
  }

  if (slot.cooldownRemaining > 0) {
    return;
  }

  const weapon = WEAPONS[slot.weaponId];
  grid.queryRadius(unit.x, unit.y, weapon.range, queryBuffer);
  if (weapon.effectType === 'pierce') {
    selectPierceTargets(
      queryBuffer,
      unit.x,
      unit.y,
      weapon.range,
      weapon.maxTargets,
      unit.facingAngle,
      nearestTargets,
      nearestDistSq
    );
  } else {
    selectNearestAliveTargets(
      queryBuffer,
      unit.x,
      unit.y,
      weapon.maxTargets,
      nearestTargets,
      nearestDistSq
    );
  }

  if (nearestTargets.length === 0) {
    return;
  }

  const attackSpeedMult = state.unlockedSquadIds.includes('trapper')
    ? 1 + SQUAD_PASSIVE_ATTACK_SPEED_BONUS
    : 1;
  slot.cooldownRemaining = weapon.cooldown / attackSpeedMult;

  const primary = nearestTargets[0];
  const angle = Math.atan2(primary.y - unit.y, primary.x - unit.x);
  if (unit.vx * unit.vx + unit.vy * unit.vy <= 1e-6) {
    unit.facingAngle = angle;
  }
  const targetIds: string[] = new Array(nearestTargets.length);
  for (let i = 0; i < nearestTargets.length; i++) {
    targetIds[i] = nearestTargets[i].id;
  }

  eventBus.emit('weapon:attack', {
    unitId: unit.id,
    hand,
    weaponId: slot.weaponId,
    originX: unit.x,
    originY: unit.y,
    angle,
    targetIds,
    targetX: primary.x,
    targetY: primary.y,
  });

  const baseEffectiveDamage = getEffectiveWeaponDamage(
    slot.weaponId,
    state.upgrades
  );
  const isRanged = weapon.animType === 'shoot';
  let damageMult = 1;
  if (isRanged && state.unlockedSquadIds.includes('archer')) {
    damageMult = 1 + SQUAD_PASSIVE_RANGED_DAMAGE_BONUS;
  } else if (!isRanged && state.unlockedSquadIds.includes('axeman')) {
    damageMult = 1 + SQUAD_PASSIVE_MELEE_DAMAGE_BONUS;
  }
  const effectiveDamage =
    damageMult === 1
      ? baseEffectiveDamage
      : Math.round(baseEffectiveDamage * damageMult);

  for (let i = 0; i < nearestTargets.length; i++) {
    const enemy = nearestTargets[i];

    // Apply existing debuff/synergy damage multipliers before applying new statuses
    let targetMult = 1;
    if (enemy.status.armorBreakTimer > 0 && enemy.status.armorBreakBonus > 0) {
      targetMult *= 1 + enemy.status.armorBreakBonus;
    }
    if (slot.weaponId === 'heavy_axe' && enemy.status.bleedTimer > 0) {
      targetMult *= 1 + BLEED_BURST_BONUS;
    }
    const targetDamage =
      targetMult === 1
        ? effectiveDamage
        : Math.round(effectiveDamage * targetMult);

    enemy.hp = Math.max(0, enemy.hp - targetDamage);

    eventBus.emit('target:hit', {
      targetId: enemy.id,
      damage: targetDamage,
      remainingHp: enemy.hp,
      x: enemy.x,
      y: enemy.y,
    });

    if (weapon.effectType === 'bleed_on_4th') {
      slot.hitCounter += 1;
      if (slot.hitCounter >= BLEED_HIT_THRESHOLD) {
        slot.hitCounter = 0;
        if (enemy.hp > 0) {
          const bleedDuration = weapon.effectDuration ?? 3.5;
          const bleedDps = weapon.effectValue ?? 8;
          enemy.status.bleedTimer = Math.max(
            enemy.status.bleedTimer,
            bleedDuration
          );
          enemy.status.bleedDps = Math.max(enemy.status.bleedDps, bleedDps);
          eventBus.emit('enemy:statusApplied', {
            enemyId: enemy.id,
            status: 'bleed',
            x: enemy.x,
            y: enemy.y,
          });
        }
      }
    }

    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.aiState = 'DEAD';
      enemy.telegraph = null;
      enemy.respawnTimer = ENEMIES[enemy.typeId].respawnDelay;
      clearEnemyStatus(enemy.status);
      eventBus.emit('target:defeated', {
        targetId: enemy.id,
        x: enemy.x,
        y: enemy.y,
      });
      onEnemyDefeated(enemy);
      continue;
    }

    provokeEnemy(enemy, state);

    if (weapon.effectType === 'slow') {
      const slowDuration = weapon.effectDuration ?? 2.5;
      const slowFactor = weapon.effectValue ?? 0.2;
      enemy.status.slowTimer = Math.max(enemy.status.slowTimer, slowDuration);
      enemy.status.slowFactor = Math.max(enemy.status.slowFactor, slowFactor);
      eventBus.emit('enemy:statusApplied', {
        enemyId: enemy.id,
        status: 'slow',
        x: enemy.x,
        y: enemy.y,
      });
    } else if (weapon.effectType === 'armor_break') {
      const breakDuration = weapon.effectDuration ?? 4.0;
      const breakBonus = weapon.effectValue ?? 0.25;
      enemy.status.armorBreakTimer = Math.max(
        enemy.status.armorBreakTimer,
        breakDuration
      );
      enemy.status.armorBreakBonus = Math.max(
        enemy.status.armorBreakBonus,
        breakBonus
      );
      eventBus.emit('enemy:statusApplied', {
        enemyId: enemy.id,
        status: 'armor_break',
        x: enemy.x,
        y: enemy.y,
      });

      const stunDuration = enemy.isBoss
        ? IRON_MACE_STUN_DURATION * IRON_MACE_BOSS_STUN_MULTIPLIER
        : IRON_MACE_STUN_DURATION;
      enemy.status.stunTimer = Math.max(enemy.status.stunTimer, stunDuration);
      eventBus.emit('enemy:statusApplied', {
        enemyId: enemy.id,
        status: 'stun',
        x: enemy.x,
        y: enemy.y,
      });
    } else if (weapon.effectType === 'knockback') {
      const pushDist = enemy.isBoss
        ? HEAVY_AXE_BOSS_KNOCKBACK_DISTANCE
        : (weapon.knockbackDistance ?? 42);
      applyKnockback(enemy, unit.x, unit.y, angle, pushDist, state);
      eventBus.emit('enemy:statusApplied', {
        enemyId: enemy.id,
        status: 'knockback',
        x: enemy.x,
        y: enemy.y,
      });
    }
  }
}

export function updateCombat(
  state: GameState,
  grid: SpatialGrid<EnemyState>,
  dt: number,
  eventBus: EventBus<CoreEventMap>,
  onEnemyDefeated: (enemy: EnemyState) => void
): void {
  const { leader, squadMembers } = state;

  if (leader.hp > 0) {
    processHandSlot(
      leader,
      state,
      'left',
      leader.leftHand,
      grid,
      dt,
      eventBus,
      onEnemyDefeated
    );
    processHandSlot(
      leader,
      state,
      'right',
      leader.rightHand,
      grid,
      dt,
      eventBus,
      onEnemyDefeated
    );
  }

  for (let i = 0; i < squadMembers.length; i++) {
    const member = squadMembers[i];
    if (member.hp <= 0 || member.respawnTimer > 0) {
      continue;
    }
    processHandSlot(
      member,
      state,
      'left',
      member.leftHand,
      grid,
      dt,
      eventBus,
      onEnemyDefeated
    );
    processHandSlot(
      member,
      state,
      'right',
      member.rightHand,
      grid,
      dt,
      eventBus,
      onEnemyDefeated
    );
  }
}

export const updateLeaderCombat = updateCombat;
