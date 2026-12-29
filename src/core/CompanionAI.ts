import {
  COMPANIONS,
  COMPANION_ATTACK_RANGE,
  COMPANION_BODY_RADIUS,
  COMPANION_CAMP_HEAL_PER_SEC,
  COMPANION_FOLLOW_LERP_SPEED,
  COMPANION_FOLLOW_OFFSET_BACK,
  COMPANION_FOLLOW_OFFSET_SIDE,
  COMPANION_LEAP_SPEED_MULTIPLIER,
  COMPANION_RESPAWN_DELAY,
  COMPANION_RETURN_ARRIVE_DISTANCE,
  ENEMIES,
  LEADER_UNIT_ID,
} from './BalanceConfig';
import { clearEnemyStatus, provokeEnemy } from './EnemyAI';
import type { EventBus } from './EventBus';
import type { SpatialGrid } from './SpatialGrid';
import type {
  CompanionConfig,
  CompanionId,
  CompanionState,
  CoreEventMap,
  EnemyState,
  GameState,
  HumanUnitState,
  MovementResolution,
} from './types';

const TIMER_EPSILON = 1e-9;
const MOVE_EPSILON_SQ = 1e-4;

// Module-level reusable buffers to avoid allocations in the hot update loop.
const companionQueryBuffer: EnemyState[] = [];
const companionMoveScratch: MovementResolution = { x: 0, y: 0, collided: false };

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function isHostileAliveEnemy(enemy: EnemyState): boolean {
  return (
    enemy.aiState !== 'DEAD' &&
    enemy.aiState !== 'PATROL' &&
    enemy.hp > 0
  );
}

function findHostileEnemyById(
  enemies: readonly EnemyState[],
  enemyId: string | null
): EnemyState | null {
  if (enemyId === null) {
    return null;
  }
  for (let i = 0; i < enemies.length; i++) {
    const enemy = enemies[i];
    if (enemy.id === enemyId) {
      return isHostileAliveEnemy(enemy) ? enemy : null;
    }
  }
  return null;
}

function resolvePriorityLeaderAttacker(
  state: Readonly<GameState>,
  owner: Readonly<HumanUnitState>,
  leashRangeSq: number
): EnemyState | null {
  if (state.leaderAttackerId === null || state.leaderAttackerTimer <= 0) {
    return null;
  }
  const attacker = findHostileEnemyById(state.enemies, state.leaderAttackerId);
  if (attacker === null) {
    return null;
  }
  const dx = attacker.x - owner.x;
  const dy = attacker.y - owner.y;
  return dx * dx + dy * dy <= leashRangeSq ? attacker : null;
}

function selectTarget(
  state: Readonly<GameState>,
  companion: CompanionState,
  cfg: Readonly<CompanionConfig>,
  owner: Readonly<HumanUnitState>,
  enemyGrid: SpatialGrid<EnemyState>,
  leashRangeSq: number
): EnemyState | null {
  const priorityAttacker = resolvePriorityLeaderAttacker(
    state,
    owner,
    leashRangeSq
  );
  if (priorityAttacker !== null) {
    return priorityAttacker;
  }

  // Query centered on owner so companions never chain outward away from the hero.
  enemyGrid.queryRadius(
    owner.x,
    owner.y,
    cfg.aggroRange,
    companionQueryBuffer
  );

  let best: EnemyState | null = null;
  let bestDistSq = Infinity;
  let bestHp = Infinity;
  let bestIsBandit = false;
  let bestIsAttacking = false;

  for (let i = 0; i < companionQueryBuffer.length; i++) {
    const candidate = companionQueryBuffer[i];
    if (!isHostileAliveEnemy(candidate)) {
      continue;
    }

    const dx = candidate.x - companion.x;
    const dy = candidate.y - companion.y;
    const distSq = dx * dx + dy * dy;
    const isAttacking =
      candidate.aiState === 'ATTACK' || candidate.aiState === 'TELEGRAPH';

    // Always prefer enemies actively attacking over ones merely chasing.
    if (best !== null && isAttacking !== bestIsAttacking) {
      if (isAttacking) {
        best = candidate;
        bestIsAttacking = true;
        bestDistSq = distSq;
        bestHp = candidate.hp;
        bestIsBandit =
          candidate.typeId === 'bandit_rookie' ||
          candidate.typeId === 'poacher' ||
          candidate.typeId === 'shield_bandit' ||
          candidate.typeId === 'northern_raider';
      }
      continue;
    }

    if (cfg.id === 'hound') {
      if (
        best === null ||
        distSq < bestDistSq ||
        (distSq === bestDistSq && candidate.id < best.id)
      ) {
        best = candidate;
        bestIsAttacking = isAttacking;
        bestDistSq = distSq;
      }
    } else if (cfg.id === 'wolf') {
      if (
        best === null ||
        candidate.hp < bestHp ||
        (candidate.hp === bestHp &&
          (distSq < bestDistSq ||
            (distSq === bestDistSq && candidate.id < best.id)))
      ) {
        best = candidate;
        bestIsAttacking = isAttacking;
        bestHp = candidate.hp;
        bestDistSq = distSq;
      }
    } else {
      // hawk: prefer nearest humanoid enemy in range, otherwise nearest hostile enemy
      const isBandit =
        candidate.typeId === 'bandit_rookie' ||
        candidate.typeId === 'poacher' ||
        candidate.typeId === 'shield_bandit' ||
        candidate.typeId === 'northern_raider';
      if (
        best === null ||
        (isBandit && !bestIsBandit) ||
        (isBandit === bestIsBandit &&
          (distSq < bestDistSq ||
            (distSq === bestDistSq && candidate.id < best.id)))
      ) {
        best = candidate;
        bestIsAttacking = isAttacking;
        bestIsBandit = isBandit;
        bestDistSq = distSq;
      }
    }
  }

  return best;
}

function moveToward(
  companion: CompanionState,
  targetX: number,
  targetY: number,
  maxStep: number,
  worldMinX: number,
  worldMaxX: number,
  worldMinY: number,
  worldMaxY: number
): number {
  const dx = targetX - companion.x;
  const dy = targetY - companion.y;
  const distSq = dx * dx + dy * dy;

  if (distSq <= TIMER_EPSILON) {
    return 0;
  }

  const dist = Math.sqrt(distSq);
  companion.facingAngle = Math.atan2(dy, dx);

  if (dist <= maxStep) {
    companion.x = clamp(targetX, worldMinX, worldMaxX);
    companion.y = clamp(targetY, worldMinY, worldMaxY);
    return 0;
  }

  const invDist = 1 / dist;
  companion.x = clamp(companion.x + dx * invDist * maxStep, worldMinX, worldMaxX);
  companion.y = clamp(companion.y + dy * invDist * maxStep, worldMinY, worldMaxY);
  return dist - maxStep;
}

export function resolveCompanionOwner(
  state: Readonly<GameState>,
  ownerId: string
): Readonly<HumanUnitState> {
  if (ownerId === state.leader.id) {
    return state.leader;
  }
  const { squadMembers } = state;
  for (let i = 0; i < squadMembers.length; i++) {
    const member = squadMembers[i];
    if (member.id === ownerId) {
      if (member.hp > 0 && member.respawnTimer <= 0) {
        return member;
      }
      return state.leader;
    }
  }
  return state.leader;
}

export function computeCompanionFollowAnchor(
  owner: Readonly<HumanUnitState>,
  worldMinX: number,
  worldMaxX: number,
  worldMinY: number,
  worldMaxY: number,
  slotIndex = 0
): { x: number; y: number } {
  const sideSign = slotIndex % 2 === 0 ? 1 : -1;
  const sideOffset = COMPANION_FOLLOW_OFFSET_SIDE * sideSign;
  const cos = Math.cos(owner.facingAngle);
  const sin = Math.sin(owner.facingAngle);
  const x = clamp(
    owner.x - cos * COMPANION_FOLLOW_OFFSET_BACK - sin * sideOffset,
    worldMinX,
    worldMaxX
  );
  const y = clamp(
    owner.y - sin * COMPANION_FOLLOW_OFFSET_BACK + cos * sideOffset,
    worldMinY,
    worldMaxY
  );
  return { x, y };
}

export function createCompanionState(
  typeId: CompanionId,
  ownerX: number,
  ownerY: number,
  worldMinX: number,
  worldMaxX: number,
  worldMinY: number,
  worldMaxY: number,
  ownerId: string = LEADER_UNIT_ID,
  slotIndex = 0
): CompanionState {
  const cfg = COMPANIONS[typeId];
  const sideSign = slotIndex % 2 === 0 ? 1 : -1;
  return {
    id: `companion_${ownerId}_${slotIndex}_${typeId}`,
    typeId,
    ownerId,
    x: clamp(ownerX - COMPANION_FOLLOW_OFFSET_BACK, worldMinX, worldMaxX),
    y: clamp(ownerY + COMPANION_FOLLOW_OFFSET_SIDE * sideSign, worldMinY, worldMaxY),
    hp: cfg.maxHp,
    maxHp: cfg.maxHp,
    aiState: 'FOLLOW',
    targetEnemyId: null,
    attackTimer: 0,
    respawnTimer: 0,
    facingAngle: 0,
  };
}

export function updateCompanions(
  state: GameState,
  enemyGrid: SpatialGrid<EnemyState>,
  dt: number,
  eventBus: EventBus<CoreEventMap>,
  onEnemyDefeated: (enemy: EnemyState) => void
): void {
  const {
    companions,
    enemies,
    worldMinX,
    worldMaxX,
    worldMinY,
    worldMaxY,
    worldMap,
    gates,
  } = state;
  if (companions.length === 0) {
    return;
  }

  const attackRangeSq = COMPANION_ATTACK_RANGE * COMPANION_ATTACK_RANGE;
  const returnArriveSq =
    COMPANION_RETURN_ARRIVE_DISTANCE * COMPANION_RETURN_ARRIVE_DISTANCE;
  const followAlpha = 1 - Math.exp(-COMPANION_FOLLOW_LERP_SPEED * dt);

  for (let i = 0; i < companions.length; i++) {
    const companion = companions[i];
    const cfg = COMPANIONS[companion.typeId];

    if (companion.attackTimer > 0) {
      companion.attackTimer = Math.max(0, companion.attackTimer - dt);
      if (companion.attackTimer <= TIMER_EPSILON) {
        companion.attackTimer = 0;
      }
    }

    let slotIndex = 0;
    for (let j = 0; j < i; j++) {
      if (companions[j].ownerId === companion.ownerId) {
        slotIndex++;
      }
    }

    const owner = resolveCompanionOwner(state, companion.ownerId);
    const followAnchor = computeCompanionFollowAnchor(
      owner,
      worldMinX,
      worldMaxX,
      worldMinY,
      worldMaxY,
      slotIndex
    );

    // Respawn handling for knocked-out ground companions
    if (!cfg.isAirUnit && companion.hp <= 0) {
      companion.hp = 0;
      if (companion.respawnTimer <= 0) {
        companion.respawnTimer = COMPANION_RESPAWN_DELAY;
        companion.aiState = 'FOLLOW';
        companion.targetEnemyId = null;
      } else {
        companion.respawnTimer = Math.max(0, companion.respawnTimer - dt);
        if (companion.respawnTimer <= TIMER_EPSILON) {
          companion.respawnTimer = 0;
          companion.hp = companion.maxHp;
          companion.x = followAnchor.x;
          companion.y = followAnchor.y;
          companion.aiState = 'FOLLOW';
          companion.targetEnemyId = null;
        }
      }
      continue;
    }

    // Rapid healing while inside safe camp
    if (state.isInCamp && !cfg.isAirUnit && companion.hp < companion.maxHp) {
      companion.hp = Math.min(
        companion.maxHp,
        companion.hp + COMPANION_CAMP_HEAL_PER_SEC * dt
      );
    }

    const leashRangeSq = cfg.leashRange * cfg.leashRange;
    const dxOwner = companion.x - owner.x;
    const dyOwner = companion.y - owner.y;
    const distToOwnerSq = dxOwner * dxOwner + dyOwner * dyOwner;

    const safeState =
      state.isInCamp || state.leader.hp <= 0 || state.leader.respawnTimer > 0;
    const priorityAttacker = !safeState
      ? resolvePriorityLeaderAttacker(state, owner, leashRangeSq)
      : null;

    if (companion.aiState === 'FOLLOW') {
      if (!safeState) {
        const target =
          priorityAttacker ??
          selectTarget(state, companion, cfg, owner, enemyGrid, leashRangeSq);
        if (target !== null) {
          companion.targetEnemyId = target.id;
          companion.aiState = 'LEAP';
        }
      }

      if (companion.aiState === 'FOLLOW') {
        const prevX = companion.x;
        const prevY = companion.y;
        const nextX = companion.x + (followAnchor.x - companion.x) * followAlpha;
        const nextY = companion.y + (followAnchor.y - companion.y) * followAlpha;
        worldMap.resolveMovement(
          nextX,
          nextY,
          COMPANION_BODY_RADIUS,
          cfg.isAirUnit,
          gates,
          companionMoveScratch
        );
        companion.x = companionMoveScratch.x;
        companion.y = companionMoveScratch.y;
        const mx = companion.x - prevX;
        const my = companion.y - prevY;
        if (mx * mx + my * my > MOVE_EPSILON_SQ) {
          companion.facingAngle = Math.atan2(my, mx);
        } else {
          companion.facingAngle = owner.facingAngle;
        }
        continue;
      }
    }

    if (companion.aiState === 'LEAP') {
      if (safeState || distToOwnerSq > leashRangeSq) {
        companion.targetEnemyId = null;
        companion.aiState = 'RETURN';
      } else {
        // Immediately drop any distraction target when an enemy attacks the hero.
        if (
          priorityAttacker !== null &&
          companion.targetEnemyId !== priorityAttacker.id
        ) {
          companion.targetEnemyId = priorityAttacker.id;
        }
        let target = findHostileEnemyById(enemies, companion.targetEnemyId);
        if (target !== null) {
          const tdx = target.x - owner.x;
          const tdy = target.y - owner.y;
          if (tdx * tdx + tdy * tdy > leashRangeSq) {
            target = null;
          }
        }
        if (target === null) {
          target = selectTarget(
            state,
            companion,
            cfg,
            owner,
            enemyGrid,
            leashRangeSq
          );
          companion.targetEnemyId = target !== null ? target.id : null;
        }

        if (target === null) {
          companion.aiState = 'RETURN';
        } else {
          moveToward(
            companion,
            target.x,
            target.y,
            cfg.speed * COMPANION_LEAP_SPEED_MULTIPLIER * dt,
            worldMinX,
            worldMaxX,
            worldMinY,
            worldMaxY
          );
          worldMap.resolveMovement(
            companion.x,
            companion.y,
            COMPANION_BODY_RADIUS,
            cfg.isAirUnit,
            gates,
            companionMoveScratch
          );
          companion.x = companionMoveScratch.x;
          companion.y = companionMoveScratch.y;
          const postDx = target.x - companion.x;
          const postDy = target.y - companion.y;
          if (postDx * postDx + postDy * postDy <= attackRangeSq) {
            companion.aiState = 'ATTACK';
          } else {
            continue;
          }
        }
      }
    }

    if (companion.aiState === 'ATTACK') {
      if (safeState || distToOwnerSq > leashRangeSq) {
        companion.targetEnemyId = null;
        companion.aiState = 'RETURN';
      } else if (
        priorityAttacker !== null &&
        companion.targetEnemyId !== priorityAttacker.id
      ) {
        // Immediately drop current target and leap onto the hero's attacker.
        companion.targetEnemyId = priorityAttacker.id;
        companion.aiState = 'LEAP';
        continue;
      } else {
        let target = findHostileEnemyById(enemies, companion.targetEnemyId);
        if (target !== null) {
          const tdx = target.x - owner.x;
          const tdy = target.y - owner.y;
          if (tdx * tdx + tdy * tdy > leashRangeSq) {
            target = null;
          }
        }
        if (target === null) {
          companion.targetEnemyId = null;
          companion.aiState = 'RETURN';
        } else {
          const dxTarget = target.x - companion.x;
          const dyTarget = target.y - companion.y;
          const distToTargetSq = dxTarget * dxTarget + dyTarget * dyTarget;
          if (distToTargetSq > attackRangeSq) {
            companion.aiState = 'LEAP';
            continue;
          }

          companion.facingAngle = Math.atan2(dyTarget, dxTarget);
          if (companion.attackTimer <= 0) {
            companion.attackTimer = cfg.attackCooldown;
            const companionDamage =
              target.status.armorBreakTimer > 0 &&
              target.status.armorBreakBonus > 0
                ? Math.round(cfg.damage * (1 + target.status.armorBreakBonus))
                : cfg.damage;
            target.hp = Math.max(0, target.hp - companionDamage);

            if (cfg.specialEffect === 'taunt') {
              target.status.tauntTargetId = companion.id;
              target.status.tauntTimer = Math.max(
                target.status.tauntTimer,
                cfg.effectDuration
              );
            } else if (cfg.specialEffect === 'bleed') {
              target.status.bleedTimer = Math.max(
                target.status.bleedTimer,
                cfg.effectDuration
              );
              target.status.bleedDps = Math.max(
                target.status.bleedDps,
                cfg.effectValue
              );
            } else {
              target.status.stunTimer = Math.max(
                target.status.stunTimer,
                cfg.effectDuration
              );
            }

            eventBus.emit('companion:attack', {
              companionId: companion.id,
              typeId: companion.typeId,
              targetEnemyId: target.id,
              x: target.x,
              y: target.y,
              effect: cfg.specialEffect,
            });

            eventBus.emit('target:hit', {
              targetId: target.id,
              damage: companionDamage,
              remainingHp: target.hp,
              x: target.x,
              y: target.y,
            });

            if (target.hp <= 0) {
              target.hp = 0;
              target.aiState = 'DEAD';
              target.telegraph = null;
              target.respawnTimer = ENEMIES[target.typeId].respawnDelay;
              if (state.leaderAttackerId === target.id) {
                state.leaderAttackerId = null;
                state.leaderAttackerTimer = 0;
              }
              clearEnemyStatus(target.status);
              eventBus.emit('target:defeated', {
                targetId: target.id,
                x: target.x,
                y: target.y,
              });
              onEnemyDefeated(target);
              companion.targetEnemyId = null;
              companion.aiState = 'RETURN';
            } else {
              provokeEnemy(target, state);
            }
          }
          continue;
        }
      }
    }

    if (companion.aiState === 'RETURN') {
      if (priorityAttacker !== null && distToOwnerSq <= leashRangeSq) {
        companion.targetEnemyId = priorityAttacker.id;
        companion.aiState = 'LEAP';
        continue;
      }
      moveToward(
        companion,
        followAnchor.x,
        followAnchor.y,
        cfg.speed * COMPANION_LEAP_SPEED_MULTIPLIER * dt,
        worldMinX,
        worldMaxX,
        worldMinY,
        worldMaxY
      );
      worldMap.resolveMovement(
        companion.x,
        companion.y,
        COMPANION_BODY_RADIUS,
        cfg.isAirUnit,
        gates,
        companionMoveScratch
      );
      companion.x = companionMoveScratch.x;
      companion.y = companionMoveScratch.y;
      const rdx = followAnchor.x - companion.x;
      const rdy = followAnchor.y - companion.y;
      if (rdx * rdx + rdy * rdy <= returnArriveSq) {
        companion.aiState = 'FOLLOW';
      }
    }
  }
}
