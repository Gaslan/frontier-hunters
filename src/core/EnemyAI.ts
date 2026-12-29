import {
  COMBAT_STANDOFF_GAP,
  COMPANION_THREAT_MEMORY_DURATION,
  COMPANIONS,
  ENEMIES,
  ENEMY_PATROL_HOME_STEER_STRENGTH,
  ENEMY_PATROL_MOVE_MAX,
  ENEMY_PATROL_MOVE_MIN,
  ENEMY_PATROL_RADIUS,
  ENEMY_PATROL_SPEED_MULTIPLIER,
  ENEMY_PATROL_TURN_RATE_MAX,
  ENEMY_PATROL_WAIT_MAX,
  ENEMY_PATROL_WAIT_MIN,
  ENEMY_SEPARATION_GAP,
  ENEMY_STANDOFF_PUSH_SPEED,
  LEADER_RESPAWN_DELAY,
  SQUAD_MEMBERS,
  SQUAD_RESPAWN_DELAY,
  UNIT_BODY_RADIUS,
} from './BalanceConfig';
import type { EventBus } from './EventBus';
import { computeFormationTarget, normalizeAngle } from './SquadSystem';
import type {
  CompanionState,
  CoreEventMap,
  EnemyState,
  EnemyStatusEffects,
  GameState,
  HumanUnitState,
  MovementResolution,
  Vec2,
} from './types';

const TIMER_EPSILON = 1e-9;
const respawnPosScratch: Vec2 = { x: 0, y: 0 };
const enemyMoveScratch: MovementResolution = { x: 0, y: 0, collided: false };
const enemySteerScratch: MovementResolution = { x: 0, y: 0, collided: false };

export function clearEnemyStatus(status: EnemyStatusEffects): void {
  status.bleedTimer = 0;
  status.bleedDps = 0;
  status.slowTimer = 0;
  status.slowFactor = 0;
  status.armorBreakTimer = 0;
  status.armorBreakBonus = 0;
  status.stunTimer = 0;
  status.tauntTargetId = null;
  status.tauntTimer = 0;
}

function findTauntedCompanion(
  companions: readonly CompanionState[],
  tauntTargetId: string | null
): CompanionState | null {
  if (tauntTargetId === null) {
    return null;
  }
  for (let i = 0; i < companions.length; i++) {
    const companion = companions[i];
    if (
      companion.id === tauntTargetId &&
      companion.hp > 0 &&
      !COMPANIONS[companion.typeId].isAirUnit
    ) {
      return companion;
    }
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function getCombatStandoffDistance(
  enemy: Readonly<EnemyState>
): number {
  return UNIT_BODY_RADIUS + enemy.radius + COMBAT_STANDOFF_GAP;
}

export function provokeEnemy(
  enemy: EnemyState,
  state: Readonly<GameState>
): void {
  const leaderUnavailable =
    state.isInCamp || state.leader.hp <= 0 || state.leader.respawnTimer > 0;
  if (
    enemy.aiState === 'PATROL' &&
    !leaderUnavailable &&
    enemy.hp > 0 &&
    state.unlockedZones.includes(enemy.zoneId)
  ) {
    enemy.aiState = 'CHASE';
  }
}

function startPatrolStroll(
  enemy: EnemyState,
  nextRandom: () => number
): void {
  const toSpawnX = enemy.spawnX - enemy.x;
  const toSpawnY = enemy.spawnY - enemy.y;
  const distFromSpawn = Math.hypot(toSpawnX, toSpawnY);

  if (distFromSpawn > ENEMY_PATROL_RADIUS * 0.7) {
    const angleToSpawn = Math.atan2(toSpawnY, toSpawnX);
    enemy.patrolHeading = normalizeAngle(
      angleToSpawn + (nextRandom() - 0.5) * 0.9
    );
  } else if (enemy.patrolMoveDuration === 0) {
    enemy.patrolHeading = normalizeAngle((nextRandom() * 2 - 1) * Math.PI);
  } else {
    enemy.patrolHeading = normalizeAngle(
      enemy.patrolHeading + (nextRandom() * 2 - 1) * Math.PI * 0.65
    );
  }

  enemy.patrolTurnRate = (nextRandom() * 2 - 1) * ENEMY_PATROL_TURN_RATE_MAX;
  enemy.patrolMoveDuration =
    ENEMY_PATROL_MOVE_MIN +
    nextRandom() * (ENEMY_PATROL_MOVE_MAX - ENEMY_PATROL_MOVE_MIN);
  enemy.patrolMoveTimer = enemy.patrolMoveDuration;
  enemy.patrolSpeedFactor = 0.68 + nextRandom() * 0.48;
}

function returnToPatrol(enemy: EnemyState): void {
  enemy.aiState = 'PATROL';
  enemy.telegraph = null;
  enemy.patrolTargetX = enemy.spawnX;
  enemy.patrolTargetY = enemy.spawnY;
  enemy.patrolWaitTimer = 0;
  enemy.patrolMoveTimer = 0;
  enemy.patrolMoveDuration = 0;
  enemy.patrolTurnRate = 0;
}

function tryStartBossTelegraph(
  enemy: EnemyState,
  targetX: number,
  targetY: number,
  distToTargetSq: number,
  eventBus: EventBus<CoreEventMap>
): boolean {
  if (!enemy.isBoss || enemy.telegraphCooldownTimer > 0) {
    return false;
  }
  const cfg = ENEMIES[enemy.typeId];
  const duration = cfg.telegraphDuration;
  const radius = cfg.telegraphRadius;
  const damage = cfg.telegraphDamage;
  if (
    duration === undefined ||
    radius === undefined ||
    damage === undefined ||
    cfg.telegraphCooldown === undefined
  ) {
    return false;
  }

  const triggerRange = Math.max(radius * 1.8, enemy.attackRange + 80);
  if (distToTargetSq > triggerRange * triggerRange) {
    return false;
  }

  enemy.aiState = 'TELEGRAPH';
  enemy.telegraph = {
    active: true,
    x: targetX,
    y: targetY,
    radius,
    timer: 0,
    duration,
    damage,
  };
  eventBus.emit('boss:telegraph', {
    enemyId: enemy.id,
    x: targetX,
    y: targetY,
    radius,
    duration,
  });
  return true;
}

function executeBossSlam(
  enemy: EnemyState,
  state: GameState,
  eventBus: EventBus<CoreEventMap>
): boolean {
  const telegraph = enemy.telegraph;
  if (!telegraph) {
    return false;
  }
  const { x, y, radius, damage } = telegraph;
  const radiusSq = radius * radius;
  const { leader, squadMembers } = state;
  let leaderDefeated = false;

  eventBus.emit('boss:slam', {
    enemyId: enemy.id,
    x,
    y,
    radius,
    damage,
  });

  if (leader.hp > 0) {
    const dx = leader.x - x;
    const dy = leader.y - y;
    if (dx * dx + dy * dy <= radiusSq) {
      leader.hp = Math.max(0, leader.hp - damage);
      state.leaderAttackerId = enemy.id;
      state.leaderAttackerTimer = COMPANION_THREAT_MEMORY_DURATION;
      eventBus.emit('leader:hit', {
        damage,
        remainingHp: leader.hp,
        x: leader.x,
        y: leader.y,
        sourceX: x,
        sourceY: y,
      });
      if (leader.hp <= 0) {
        handleLeaderDefeat(state, eventBus);
        leaderDefeated = true;
      }
    }
  }

  if (!leaderDefeated) {
    for (let j = 0; j < squadMembers.length; j++) {
      const member = squadMembers[j];
      if (member.hp <= 0 || member.respawnTimer > 0) {
        continue;
      }
      const dx = member.x - x;
      const dy = member.y - y;
      if (dx * dx + dy * dy <= radiusSq) {
        member.hp = Math.max(0, member.hp - damage);
        if (member.hp <= 0) {
          member.hp = 0;
          member.vx = 0;
          member.vy = 0;
          member.respawnTimer = SQUAD_RESPAWN_DELAY;
        }
      }
    }
  }

  enemy.telegraph = null;
  enemy.telegraphCooldownTimer = ENEMIES[enemy.typeId].telegraphCooldown ?? 5.5;
  enemy.attackTimer = Math.max(enemy.attackTimer, enemy.attackCooldown * 0.5);
  enemy.aiState = state.isInCamp ? 'PATROL' : 'CHASE';
  return leaderDefeated;
}

function moveToward(
  enemy: EnemyState,
  targetX: number,
  targetY: number,
  maxStep: number,
  worldMinX: number,
  worldMaxX: number,
  worldMinY: number,
  worldMaxY: number
): number {
  const dx = targetX - enemy.x;
  const dy = targetY - enemy.y;
  const dist = Math.hypot(dx, dy);

  if (dist <= TIMER_EPSILON) {
    return 0;
  }

  if (dist <= maxStep) {
    enemy.x = clamp(targetX, worldMinX + enemy.radius, worldMaxX - enemy.radius);
    enemy.y = clamp(targetY, worldMinY + enemy.radius, worldMaxY - enemy.radius);
    return 0;
  }

  const invDist = 1 / dist;
  enemy.x = clamp(
    enemy.x + dx * invDist * maxStep,
    worldMinX + enemy.radius,
    worldMaxX - enemy.radius
  );
  enemy.y = clamp(
    enemy.y + dy * invDist * maxStep,
    worldMinY + enemy.radius,
    worldMaxY - enemy.radius
  );
  return dist - maxStep;
}

function findNearestAliveHumanUnit(
  state: GameState,
  x: number,
  y: number
): HumanUnitState {
  let best: HumanUnitState = state.leader;
  let bestDistSq = Infinity;

  if (state.leader.hp > 0) {
    const dx = state.leader.x - x;
    const dy = state.leader.y - y;
    bestDistSq = dx * dx + dy * dy;
  }

  const { squadMembers } = state;
  for (let i = 0; i < squadMembers.length; i++) {
    const member = squadMembers[i];
    if (member.hp <= 0 || member.respawnTimer > 0) {
      continue;
    }
    const dx = member.x - x;
    const dy = member.y - y;
    const distSq = dx * dx + dy * dy;
    if (
      distSq < bestDistSq ||
      (distSq === bestDistSq && member.id < best.id)
    ) {
      best = member;
      bestDistSq = distSq;
    }
  }

  return best;
}

function handleLeaderDefeat(
  state: GameState,
  eventBus: EventBus<CoreEventMap>
): void {
  const { leader, cargo, enemies } = state;
  const lostCargo = {
    leather: cargo.items.leather,
    iron: cargo.items.iron,
    gold: cargo.items.gold,
  };

  cargo.items.leather = 0;
  cargo.items.iron = 0;
  cargo.items.gold = 0;
  cargo.currentLoad = 0;

  // Keep leader at the death spot during hold + camera pan; respawn happens after LEADER_RESPAWN_DELAY.
  leader.hp = 0;
  leader.vx = 0;
  leader.vy = 0;
  leader.respawnTimer = LEADER_RESPAWN_DELAY;
  leader.hpRegenAccumulator = 0;
  state.leaderAttackerId = null;
  state.leaderAttackerTimer = 0;

  // Disengage all alive enemies calmly while the hero lies defeated.
  for (let i = 0; i < enemies.length; i++) {
    const enemy = enemies[i];
    if (enemy.aiState !== 'DEAD') {
      returnToPatrol(enemy);
    }
  }

  eventBus.emit('leader:defeated', {
    lostCargo,
    x: leader.x,
    y: leader.y,
  });
}

export function respawnLeaderAtCamp(
  state: GameState,
  eventBus: EventBus<CoreEventMap>
): void {
  const {
    leader,
    campCenter,
    squadMembers,
    worldMinX,
    worldMaxX,
    worldMinY,
    worldMaxY,
    worldMap,
  } = state;

  leader.x = campCenter.x;
  leader.y = campCenter.y;
  leader.vx = 0;
  leader.vy = 0;
  leader.hp = leader.maxHp;
  leader.respawnTimer = 0;
  leader.hpRegenAccumulator = 0;
  state.leaderAttackerId = null;
  state.leaderAttackerTimer = 0;
  state.isInCamp = true;
  state.leaderOnRoad = worldMap.isPointOnRoad(campCenter.x, campCenter.y);
  state.currentZone = worldMap.getZoneAt(campCenter.x, campCenter.y);

  for (let i = 0; i < squadMembers.length; i++) {
    const member = squadMembers[i];
    if (member.roleId !== 'leader') {
      computeFormationTarget(
        campCenter.x,
        campCenter.y,
        state.formationAngle,
        SQUAD_MEMBERS[member.roleId].formationSlot,
        worldMinX,
        worldMaxX,
        worldMinY,
        worldMaxY,
        respawnPosScratch
      );
      member.x = respawnPosScratch.x;
      member.y = respawnPosScratch.y;
    } else {
      member.x = campCenter.x;
      member.y = campCenter.y;
    }
    member.vx = 0;
    member.vy = 0;
    member.hp = member.maxHp;
    member.respawnTimer = 0;
  }

  for (let i = 0; i < state.companions.length; i++) {
    const companion = state.companions[i];
    let ownerX = campCenter.x;
    let ownerY = campCenter.y;
    if (companion.ownerId !== leader.id) {
      for (let j = 0; j < squadMembers.length; j++) {
        if (squadMembers[j].id === companion.ownerId) {
          ownerX = squadMembers[j].x;
          ownerY = squadMembers[j].y;
          break;
        }
      }
    }
    companion.x = ownerX;
    companion.y = ownerY;
    companion.aiState = 'FOLLOW';
    companion.targetEnemyId = null;
    if (companion.hp > 0) {
      companion.hp = companion.maxHp;
    }
  }

  eventBus.emit('leader:respawned', { x: campCenter.x, y: campCenter.y });
}

export function updateEnemies(
  state: GameState,
  dt: number,
  eventBus: EventBus<CoreEventMap>,
  nextRandom: () => number,
  onEnemyDefeated: (enemy: EnemyState) => void
): boolean {
  const {
    enemies,
    leader,
    companions,
    worldMinX,
    worldMaxX,
    worldMinY,
    worldMaxY,
    worldMap,
    gates,
  } = state;
  let leaderDefeated = false;

  if (state.isInCamp || leader.hp <= 0 || leader.respawnTimer > 0) {
    state.leaderAttackerId = null;
    state.leaderAttackerTimer = 0;
  } else if (state.leaderAttackerTimer > 0) {
    state.leaderAttackerTimer = Math.max(0, state.leaderAttackerTimer - dt);
    if (state.leaderAttackerTimer <= TIMER_EPSILON) {
      state.leaderAttackerTimer = 0;
      state.leaderAttackerId = null;
    }
  }

  for (let i = 0; i < enemies.length; i++) {
    const enemy = enemies[i];

    if (enemy.aiState === 'DEAD') {
      if (enemy.respawnTimer > 0) {
        enemy.respawnTimer = Math.max(0, enemy.respawnTimer - dt);
        if (enemy.respawnTimer <= TIMER_EPSILON) {
          enemy.respawnTimer = 0;
          enemy.hp = enemy.maxHp;
          enemy.x = enemy.spawnX;
          enemy.y = enemy.spawnY;
          enemy.patrolTargetX = enemy.spawnX;
          enemy.patrolTargetY = enemy.spawnY;
          enemy.patrolWaitTimer = 0;
          enemy.patrolHeading = 0;
          enemy.patrolTurnRate = 0;
          enemy.patrolMoveTimer = 0;
          enemy.patrolMoveDuration = 0;
          enemy.patrolSpeedFactor = 1;
          enemy.attackTimer = 0;
          enemy.telegraph = null;
          enemy.telegraphCooldownTimer = 0;
          enemy.aiState = 'PATROL';
          clearEnemyStatus(enemy.status);
          eventBus.emit('enemy:respawned', {
            enemyId: enemy.id,
            typeId: enemy.typeId,
            x: enemy.spawnX,
            y: enemy.spawnY,
            isBoss: enemy.isBoss,
          });
        }
      }
      continue;
    }

    // Chunk sleep: skip AI and status updates for alive enemies outside the 3×3 chunk window.
    if (!worldMap.isChunkActive(enemy.x, enemy.y, leader.x, leader.y)) {
      continue;
    }

    if (enemy.attackTimer > 0) {
      enemy.attackTimer = Math.max(0, enemy.attackTimer - dt);
      if (enemy.attackTimer <= TIMER_EPSILON) {
        enemy.attackTimer = 0;
      }
    }

    if (enemy.aiState !== 'TELEGRAPH' && enemy.telegraphCooldownTimer > 0) {
      enemy.telegraphCooldownTimer = Math.max(
        0,
        enemy.telegraphCooldownTimer - dt
      );
      if (enemy.telegraphCooldownTimer <= TIMER_EPSILON) {
        enemy.telegraphCooldownTimer = 0;
      }
    }

    // Status effect 1: Bleed damage over time
    if (enemy.status.bleedTimer > 0) {
      const bleedStep = Math.min(enemy.status.bleedTimer, dt);
      const bleedDamage = enemy.status.bleedDps * bleedStep;
      enemy.status.bleedTimer = Math.max(0, enemy.status.bleedTimer - dt);
      if (enemy.status.bleedTimer <= TIMER_EPSILON) {
        enemy.status.bleedTimer = 0;
        enemy.status.bleedDps = 0;
      }
      enemy.hp = Math.max(0, enemy.hp - bleedDamage);
      if (enemy.hp <= 0) {
        enemy.hp = 0;
        enemy.aiState = 'DEAD';
        enemy.telegraph = null;
        enemy.respawnTimer = ENEMIES[enemy.typeId].respawnDelay;
        if (state.leaderAttackerId === enemy.id) {
          state.leaderAttackerId = null;
          state.leaderAttackerTimer = 0;
        }
        clearEnemyStatus(enemy.status);
        eventBus.emit('target:defeated', {
          targetId: enemy.id,
          x: enemy.x,
          y: enemy.y,
        });
        onEnemyDefeated(enemy);
        continue;
      }
    }

    // Snapshot active slow before ticking timer so slow applies cleanly over its duration
    const isSlowed = enemy.status.slowTimer > 0;
    const activeSlowFactor = enemy.status.slowFactor;
    if (enemy.status.slowTimer > 0) {
      enemy.status.slowTimer = Math.max(0, enemy.status.slowTimer - dt);
      if (enemy.status.slowTimer <= TIMER_EPSILON) {
        enemy.status.slowTimer = 0;
        enemy.status.slowFactor = 0;
      }
    }

    // Status effect: Armor break timer tick
    if (enemy.status.armorBreakTimer > 0) {
      enemy.status.armorBreakTimer = Math.max(
        0,
        enemy.status.armorBreakTimer - dt
      );
      if (enemy.status.armorBreakTimer <= TIMER_EPSILON) {
        enemy.status.armorBreakTimer = 0;
        enemy.status.armorBreakBonus = 0;
      }
    }

    // Status effect 2: Taunt timer tick
    if (enemy.status.tauntTimer > 0) {
      enemy.status.tauntTimer = Math.max(0, enemy.status.tauntTimer - dt);
      if (enemy.status.tauntTimer <= TIMER_EPSILON) {
        enemy.status.tauntTimer = 0;
        enemy.status.tauntTargetId = null;
      }
    }

    // Status effect 3: Stun (blocks movement and attacks)
    if (enemy.status.stunTimer > 0) {
      enemy.status.stunTimer = Math.max(0, enemy.status.stunTimer - dt);
      if (enemy.status.stunTimer <= TIMER_EPSILON) {
        enemy.status.stunTimer = 0;
      }
      continue;
    }

    const effectiveSpeed = isSlowed
      ? enemy.speed * Math.max(0, 1 - activeSlowFactor)
      : enemy.speed;

    const leaderUnavailable =
      state.isInCamp || leader.hp <= 0 || leader.respawnTimer > 0;

    // Boss TELEGRAPH state: stand still until timer completes, then slam AoE
    if (enemy.aiState === 'TELEGRAPH') {
      if (!enemy.telegraph || !enemy.telegraph.active || leaderUnavailable) {
        returnToPatrol(enemy);
        continue;
      }
      enemy.telegraph.timer += dt;
      if (enemy.telegraph.timer >= enemy.telegraph.duration) {
        if (executeBossSlam(enemy, state, eventBus)) {
          leaderDefeated = true;
        }
      }
      continue;
    }

    // Resolve taunted companion target if taunt is active and target is alive
    let tauntedCompanion: CompanionState | null = null;
    if (enemy.status.tauntTimer > 0 && enemy.status.tauntTargetId !== null) {
      tauntedCompanion = findTauntedCompanion(
        companions,
        enemy.status.tauntTargetId
      );
      if (tauntedCompanion === null) {
        enemy.status.tauntTargetId = null;
        enemy.status.tauntTimer = 0;
      }
    }

    const humanTarget =
      tauntedCompanion !== null
        ? null
        : findNearestAliveHumanUnit(state, enemy.x, enemy.y);

    const targetX =
      tauntedCompanion !== null
        ? tauntedCompanion.x
        : (humanTarget ?? leader).x;
    const targetY =
      tauntedCompanion !== null
        ? tauntedCompanion.y
        : (humanTarget ?? leader).y;

    const dxTarget = targetX - enemy.x;
    const dyTarget = targetY - enemy.y;
    const distToTargetSq = dxTarget * dxTarget + dyTarget * dyTarget;

    const dxSpawn = enemy.x - enemy.spawnX;
    const dySpawn = enemy.y - enemy.spawnY;
    const distToSpawnSq = dxSpawn * dxSpawn + dySpawn * dySpawn;

    const aggroRangeSq = enemy.aggroRange * enemy.aggroRange;
    const leashRangeSq = enemy.leashRange * enemy.leashRange;
    const attackRangeSq = enemy.attackRange * enemy.attackRange;

    if (enemy.aiState === 'PATROL') {
      const zoneUnlocked = state.unlockedZones.includes(enemy.zoneId);
      if (
        zoneUnlocked &&
        !leaderUnavailable &&
        distToSpawnSq < leashRangeSq &&
        (tauntedCompanion !== null || distToTargetSq <= aggroRangeSq)
      ) {
        enemy.aiState = 'CHASE';
      } else {
        if (enemy.patrolWaitTimer > 0) {
          enemy.patrolWaitTimer = Math.max(0, enemy.patrolWaitTimer - dt);
          if (enemy.patrolWaitTimer <= TIMER_EPSILON) {
            enemy.patrolWaitTimer = 0;
            startPatrolStroll(enemy, nextRandom);
          }
        } else if (enemy.patrolMoveTimer <= 0) {
          if (enemy.patrolMoveDuration === 0) {
            startPatrolStroll(enemy, nextRandom);
          } else {
            // Staggered pauses: 30% quick look-around glance, 70% calm idle rest.
            const glanceRoll = nextRandom();
            if (glanceRoll < 0.3) {
              enemy.patrolWaitTimer = 0.45 + nextRandom() * 0.5;
            } else {
              enemy.patrolWaitTimer =
                ENEMY_PATROL_WAIT_MIN +
                nextRandom() * (ENEMY_PATROL_WAIT_MAX - ENEMY_PATROL_WAIT_MIN);
            }
          }
        } else {
          enemy.patrolMoveTimer = Math.max(0, enemy.patrolMoveTimer - dt);
          const toSpawnX = enemy.spawnX - enemy.x;
          const toSpawnY = enemy.spawnY - enemy.y;
          const distFromSpawn = Math.hypot(toSpawnX, toSpawnY);

          if (distFromSpawn > ENEMY_PATROL_RADIUS * 0.65) {
            const angleToSpawn = Math.atan2(toSpawnY, toSpawnX);
            const headingDiff = normalizeAngle(
              angleToSpawn - enemy.patrolHeading
            );
            const pullMult =
              distFromSpawn > ENEMY_PATROL_RADIUS ? 2.2 : 1.0;
            enemy.patrolHeading = normalizeAngle(
              enemy.patrolHeading +
                headingDiff * ENEMY_PATROL_HOME_STEER_STRENGTH * pullMult * dt
            );
          } else {
            enemy.patrolHeading = normalizeAngle(
              enemy.patrolHeading + enemy.patrolTurnRate * dt
            );
          }

          const elapsed = Math.max(
            0,
            enemy.patrolMoveDuration - enemy.patrolMoveTimer
          );
          const rampIn = Math.min(1, elapsed / 0.35);
          const rampOut = Math.min(1, enemy.patrolMoveTimer / 0.4);
          const env = Math.min(rampIn, rampOut);
          const smooth = env * env * (3 - 2 * env);

          const stepDist =
            effectiveSpeed *
            ENEMY_PATROL_SPEED_MULTIPLIER *
            enemy.patrolSpeedFactor *
            smooth *
            dt;

          const desiredX = enemy.x + Math.cos(enemy.patrolHeading) * stepDist;
          const desiredY = enemy.y + Math.sin(enemy.patrolHeading) * stepDist;
          worldMap.resolveMovement(
            desiredX,
            desiredY,
            enemy.radius,
            false,
            gates,
            enemyMoveScratch
          );
          enemy.x = enemyMoveScratch.x;
          enemy.y = enemyMoveScratch.y;

          if (enemyMoveScratch.collided) {
            if (distFromSpawn > TIMER_EPSILON) {
              enemy.patrolHeading = normalizeAngle(
                Math.atan2(toSpawnY, toSpawnX) + 0.65
              );
            } else {
              enemy.patrolHeading = normalizeAngle(
                enemy.patrolHeading + Math.PI * 0.75
              );
            }
          }

          enemy.patrolTargetX = clamp(
            enemy.x + Math.cos(enemy.patrolHeading) * 32,
            worldMinX + enemy.radius,
            worldMaxX - enemy.radius
          );
          enemy.patrolTargetY = clamp(
            enemy.y + Math.sin(enemy.patrolHeading) * 32,
            worldMinY + enemy.radius,
            worldMaxY - enemy.radius
          );

          if (enemy.patrolMoveTimer <= TIMER_EPSILON) {
            enemy.patrolMoveTimer = 0;
          }
        }
        continue;
      }
    }

    const standoffDist =
      tauntedCompanion === null ? getCombatStandoffDistance(enemy) : 0;

    if (enemy.aiState === 'CHASE') {
      if (leaderUnavailable || distToSpawnSq > leashRangeSq) {
        returnToPatrol(enemy);
        continue;
      }

      if (
        tryStartBossTelegraph(enemy, targetX, targetY, distToTargetSq, eventBus)
      ) {
        continue;
      }

      if (distToTargetSq <= attackRangeSq) {
        enemy.aiState = 'ATTACK';
      } else {
        const dist = Math.sqrt(distToTargetSq);
        const maxStep =
          tauntedCompanion === null
            ? Math.min(effectiveSpeed * dt, Math.max(0, dist - standoffDist))
            : effectiveSpeed * dt;
        if (maxStep > 0) {
          const prevX = enemy.x;
          const prevY = enemy.y;
          moveToward(
            enemy,
            targetX,
            targetY,
            maxStep,
            worldMinX,
            worldMaxX,
            worldMinY,
            worldMaxY
          );
          worldMap.resolveMovement(
            enemy.x,
            enemy.y,
            enemy.radius,
            false,
            gates,
            enemyMoveScratch
          );
          enemy.x = enemyMoveScratch.x;
          enemy.y = enemyMoveScratch.y;

          // Lightweight local steering when blocked by a rock/lake/gate
          if (enemyMoveScratch.collided) {
            const movedDist = Math.hypot(enemy.x - prevX, enemy.y - prevY);
            if (movedDist < maxStep * 0.5 && dist > TIMER_EPSILON) {
              const dirX = dxTarget / dist;
              const dirY = dyTarget / dist;
              const perpX = -dirY;
              const perpY = dirX;
              const probeDist = enemy.radius + 14;
              const leftBlocked = worldMap.isPointBlocked(
                prevX + perpX * probeDist,
                prevY + perpY * probeDist,
                enemy.radius,
                false,
                gates
              );
              const rightBlocked = worldMap.isPointBlocked(
                prevX - perpX * probeDist,
                prevY - perpY * probeDist,
                enemy.radius,
                false,
                gates
              );
              const side = !leftBlocked ? 1 : !rightBlocked ? -1 : 0;
              if (side !== 0) {
                worldMap.resolveMovement(
                  prevX + perpX * side * maxStep * 0.85,
                  prevY + perpY * side * maxStep * 0.85,
                  enemy.radius,
                  false,
                  gates,
                  enemySteerScratch
                );
                enemy.x = enemySteerScratch.x;
                enemy.y = enemySteerScratch.y;
              }
            }
          }
        }
        const postDx = targetX - enemy.x;
        const postDy = targetY - enemy.y;
        if (postDx * postDx + postDy * postDy <= attackRangeSq) {
          enemy.aiState = 'ATTACK';
        }
        continue;
      }
    }

    if (enemy.aiState === 'ATTACK') {
      if (leaderUnavailable || distToSpawnSq > leashRangeSq) {
        returnToPatrol(enemy);
        continue;
      }

      if (
        tryStartBossTelegraph(enemy, targetX, targetY, distToTargetSq, eventBus)
      ) {
        if (
          tauntedCompanion === null &&
          (humanTarget ?? leader).id === leader.id
        ) {
          state.leaderAttackerId = enemy.id;
          state.leaderAttackerTimer = COMPANION_THREAT_MEMORY_DURATION;
        }
        continue;
      }

      if (distToTargetSq > attackRangeSq) {
        enemy.aiState = 'CHASE';
        continue;
      }

      if (
        tauntedCompanion === null &&
        (humanTarget ?? leader).id === leader.id
      ) {
        state.leaderAttackerId = enemy.id;
        state.leaderAttackerTimer = COMPANION_THREAT_MEMORY_DURATION;
      }

      if (enemy.attackTimer <= 0) {
        enemy.attackTimer = enemy.attackCooldown;

        if (tauntedCompanion !== null) {
          tauntedCompanion.hp = Math.max(0, tauntedCompanion.hp - enemy.damage);

          eventBus.emit('enemy:attack', {
            enemyId: enemy.id,
            damage: enemy.damage,
            x: enemy.x,
            y: enemy.y,
          });

          if (tauntedCompanion.hp <= 0) {
            enemy.status.tauntTargetId = null;
            enemy.status.tauntTimer = 0;
          }
        } else {
          const targetUnit = humanTarget ?? leader;
          targetUnit.hp = Math.max(0, targetUnit.hp - enemy.damage);

          eventBus.emit('enemy:attack', {
            enemyId: enemy.id,
            damage: enemy.damage,
            x: enemy.x,
            y: enemy.y,
          });

          if (targetUnit.id === leader.id) {
            state.leaderAttackerId = enemy.id;
            state.leaderAttackerTimer = COMPANION_THREAT_MEMORY_DURATION;
            eventBus.emit('leader:hit', {
              damage: enemy.damage,
              remainingHp: leader.hp,
              x: leader.x,
              y: leader.y,
              sourceX: enemy.x,
              sourceY: enemy.y,
            });

            if (leader.hp <= 0) {
              handleLeaderDefeat(state, eventBus);
              leaderDefeated = true;
            }
          } else if (targetUnit.hp <= 0) {
            targetUnit.hp = 0;
            targetUnit.vx = 0;
            targetUnit.vy = 0;
            targetUnit.respawnTimer = SQUAD_RESPAWN_DELAY;
          }
        }
      }
    }
  }

  // Gentle separation between active non-stunned enemies so they don't stack during fights.
  if (!state.isInCamp) {
    const halfMaxPush = ENEMY_STANDOFF_PUSH_SPEED * 0.5 * dt;
    for (let i = 0; i < enemies.length; i++) {
      const a = enemies[i];
      if (
        a.aiState !== 'CHASE' && a.aiState !== 'ATTACK'
      ) {
        continue;
      }
      if (a.hp <= 0 || a.status.stunTimer > 0) {
        continue;
      }
      if (!worldMap.isChunkActive(a.x, a.y, leader.x, leader.y)) {
        continue;
      }
      for (let j = i + 1; j < enemies.length; j++) {
        const b = enemies[j];
        if (
          b.aiState !== 'CHASE' && b.aiState !== 'ATTACK'
        ) {
          continue;
        }
        if (b.hp <= 0 || b.status.stunTimer > 0) {
          continue;
        }
        if (!worldMap.isChunkActive(b.x, b.y, leader.x, leader.y)) {
          continue;
        }
        const minDist = a.radius + b.radius + ENEMY_SEPARATION_GAP;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDist * minDist) {
          continue;
        }
        let nx = 1;
        let ny = 0;
        let dist = 0;
        if (distSq > TIMER_EPSILON) {
          dist = Math.sqrt(distSq);
          nx = dx / dist;
          ny = dy / dist;
        }
        const halfPush = Math.min((minDist - dist) * 0.5, halfMaxPush);
        worldMap.resolveMovement(
          a.x - nx * halfPush,
          a.y - ny * halfPush,
          a.radius,
          false,
          gates,
          enemyMoveScratch
        );
        a.x = enemyMoveScratch.x;
        a.y = enemyMoveScratch.y;
        worldMap.resolveMovement(
          b.x + nx * halfPush,
          b.y + ny * halfPush,
          b.radius,
          false,
          gates,
          enemyMoveScratch
        );
        b.x = enemyMoveScratch.x;
        b.y = enemyMoveScratch.y;
      }
    }
  }

  return leaderDefeated;
}
