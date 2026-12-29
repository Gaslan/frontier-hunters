import {
  FORMATION_OFFSETS,
  SQUAD_CAMP_HEAL_PER_SEC,
  SQUAD_CATCHUP_SPEED_MULTIPLIER,
  SQUAD_FOLLOW_LERP_SPEED,
  SQUAD_FORMATION_ANGLE_LERP,
  SQUAD_MEMBERS,
  SQUAD_PASSIVE_MAX_HP_BONUS,
  SQUAD_RECOVERY_DISTANCE,
  SQUAD_RESPAWN_DELAY,
  SQUAD_SEPARATION_RADIUS,
  SQUAD_SEPARATION_STRENGTH,
  UNIT_BODY_RADIUS,
} from './BalanceConfig';
import type {
  FormationSlot,
  GameState,
  HumanUnitState,
  LeaderState,
  MovementResolution,
  SquadMemberId,
  Vec2,
} from './types';

const TIMER_EPSILON = 1e-9;
const MOVE_EPSILON_SQ = 25;
const DIST_EPSILON = 1e-4;
const FALLBACK_SEPARATION_ANGLE_STEP = 1.7;
const RECOVERY_ANGLES: readonly number[] = [
  0,
  0.55,
  -0.55,
  1.1,
  -1.1,
  1.65,
  -1.65,
  Math.PI,
];

// Module-level reusable scratch objects to avoid allocations in the hot update loop.
const targetPosScratch: Vec2 = { x: 0, y: 0 };
const squadMoveScratch: MovementResolution = { x: 0, y: 0, collided: false };

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function normalizeAngle(angle: number): number {
  let result = angle;
  while (result > Math.PI) {
    result -= Math.PI * 2;
  }
  while (result <= -Math.PI) {
    result += Math.PI * 2;
  }
  return result;
}

export function computeFormationTarget(
  leaderX: number,
  leaderY: number,
  formationAngle: number,
  slot: FormationSlot,
  worldMinX: number,
  worldMaxX: number,
  worldMinY: number,
  worldMaxY: number,
  out: Vec2
): void {
  const cos = Math.cos(formationAngle);
  const sin = Math.sin(formationAngle);
  const offset = FORMATION_OFFSETS[slot];
  out.x = clamp(
    leaderX + cos * offset.forward - sin * offset.side,
    worldMinX,
    worldMaxX
  );
  out.y = clamp(
    leaderY + sin * offset.forward + cos * offset.side,
    worldMinY,
    worldMaxY
  );
}

export function getSquadMaxHpMultiplier(state: Readonly<GameState>): number {
  return state.unlockedSquadIds.includes('guard')
    ? 1 + SQUAD_PASSIVE_MAX_HP_BONUS
    : 1;
}

export function createSquadMemberState(
  memberId: SquadMemberId,
  leader: Readonly<LeaderState>,
  formationAngle: number,
  worldMinX: number,
  worldMaxX: number,
  worldMinY: number,
  worldMaxY: number,
  maxHpMultiplier = 1
): HumanUnitState {
  const cfg = SQUAD_MEMBERS[memberId];
  const initialPos: Vec2 = { x: leader.x, y: leader.y };
  computeFormationTarget(
    leader.x,
    leader.y,
    formationAngle,
    cfg.formationSlot,
    worldMinX,
    worldMaxX,
    worldMinY,
    worldMaxY,
    initialPos
  );
  const maxHp = Math.round(cfg.maxHp * maxHpMultiplier);

  return {
    id: memberId,
    roleId: memberId,
    x: initialPos.x,
    y: initialPos.y,
    vx: 0,
    vy: 0,
    hp: maxHp,
    maxHp,
    speed: cfg.speed,
    facingAngle: leader.facingAngle,
    leftHand: {
      weaponId: cfg.defaultLeftWeapon,
      cooldownRemaining: 0,
      hitCounter: 0,
    },
    rightHand: {
      weaponId: cfg.defaultRightWeapon,
      cooldownRemaining: 0,
      hitCounter: 0,
    },
    respawnTimer: 0,
  };
}

function findSafeRecoveryPoint(
  state: Readonly<GameState>,
  out: Vec2
): void {
  const { leader, worldMap, gates } = state;
  const backAngle = leader.facingAngle + Math.PI;
  const recoverRadius = SQUAD_SEPARATION_RADIUS + 20;

  for (let i = 0; i < RECOVERY_ANGLES.length; i++) {
    const a = backAngle + RECOVERY_ANGLES[i];
    const cx = leader.x + Math.cos(a) * recoverRadius;
    const cy = leader.y + Math.sin(a) * recoverRadius;
    if (!worldMap.isPointBlocked(cx, cy, UNIT_BODY_RADIUS, false, gates)) {
      out.x = cx;
      out.y = cy;
      return;
    }
  }

  out.x = leader.x;
  out.y = leader.y;
}

export function updateSquad(state: GameState, dt: number): void {
  const {
    leader,
    squadMembers,
    worldMinX,
    worldMaxX,
    worldMinY,
    worldMaxY,
    worldMap,
    gates,
  } = state;

  // Smoothly turn the formation orientation so 180-degree turns do not whip units harshly.
  const angleAlpha = 1 - Math.exp(-SQUAD_FORMATION_ANGLE_LERP * dt);
  const angleDiff = normalizeAngle(leader.facingAngle - state.formationAngle);
  state.formationAngle = normalizeAngle(
    state.formationAngle + angleDiff * angleAlpha
  );

  if (squadMembers.length === 0) {
    return;
  }

  const followAlpha = 1 - Math.exp(-SQUAD_FOLLOW_LERP_SPEED * dt);
  const recoveryDistSq = SQUAD_RECOVERY_DISTANCE * SQUAD_RECOVERY_DISTANCE;

  for (let i = 0; i < squadMembers.length; i++) {
    const member = squadMembers[i];
    if (member.roleId === 'leader') {
      continue;
    }
    const cfg = SQUAD_MEMBERS[member.roleId];

    // Respawn handling for knocked-out squad members.
    if (member.hp <= 0) {
      member.hp = 0;
      member.vx = 0;
      member.vy = 0;

      if (member.respawnTimer <= 0) {
        member.respawnTimer = SQUAD_RESPAWN_DELAY;
      } else {
        member.respawnTimer = Math.max(0, member.respawnTimer - dt);
        if (member.respawnTimer <= TIMER_EPSILON) {
          computeFormationTarget(
            leader.x,
            leader.y,
            state.formationAngle,
            cfg.formationSlot,
            worldMinX,
            worldMaxX,
            worldMinY,
            worldMaxY,
            targetPosScratch
          );
          worldMap.resolveMovement(
            targetPosScratch.x,
            targetPosScratch.y,
            UNIT_BODY_RADIUS,
            false,
            gates,
            squadMoveScratch
          );
          member.respawnTimer = 0;
          member.hp = member.maxHp;
          member.x = squadMoveScratch.x;
          member.y = squadMoveScratch.y;
          member.facingAngle = leader.facingAngle;
        }
      }
      continue;
    }

    // Rapid healing while inside safe camp.
    if (state.isInCamp && member.hp < member.maxHp) {
      member.hp = Math.min(member.maxHp, member.hp + SQUAD_CAMP_HEAL_PER_SEC * dt);
    }

    // Soft recovery if a squad member got stuck behind a rock wall far from the leader.
    const ldx = member.x - leader.x;
    const ldy = member.y - leader.y;
    if (ldx * ldx + ldy * ldy > recoveryDistSq) {
      findSafeRecoveryPoint(state, targetPosScratch);
      member.x = targetPosScratch.x;
      member.y = targetPosScratch.y;
      member.vx = 0;
      member.vy = 0;
      member.facingAngle = leader.facingAngle;
      continue;
    }

    computeFormationTarget(
      leader.x,
      leader.y,
      state.formationAngle,
      cfg.formationSlot,
      worldMinX,
      worldMaxX,
      worldMinY,
      worldMaxY,
      targetPosScratch
    );

    let stepX = (targetPosScratch.x - member.x) * followAlpha;
    let stepY = (targetPosScratch.y - member.y) * followAlpha;
    const maxStep =
      Math.max(member.speed, leader.speed) * SQUAD_CATCHUP_SPEED_MULTIPLIER * dt;
    const stepLenSq = stepX * stepX + stepY * stepY;

    if (stepLenSq > maxStep * maxStep) {
      const invLen = maxStep / Math.sqrt(stepLenSq);
      stepX *= invLen;
      stepY *= invLen;
    }

    const prevX = member.x;
    const prevY = member.y;
    worldMap.resolveMovement(
      member.x + stepX,
      member.y + stepY,
      UNIT_BODY_RADIUS,
      false,
      gates,
      squadMoveScratch
    );
    member.x = squadMoveScratch.x;
    member.y = squadMoveScratch.y;

    member.vx = (member.x - prevX) / dt;
    member.vy = (member.y - prevY) / dt;

    if (member.vx * member.vx + member.vy * member.vy > MOVE_EPSILON_SQ) {
      member.facingAngle = Math.atan2(member.vy, member.vx);
    } else {
      member.facingAngle = leader.facingAngle;
    }
  }

  // Separation pass: never push leader so player input distance stays exact.
  const minDist = SQUAD_SEPARATION_RADIUS;
  const minDistSq = minDist * minDist;
  const maxPush = SQUAD_SEPARATION_STRENGTH * dt;

  for (let i = 0; i < squadMembers.length; i++) {
    const member = squadMembers[i];
    if (member.hp <= 0 || member.respawnTimer > 0) {
      continue;
    }

    const dx = member.x - leader.x;
    const dy = member.y - leader.y;
    const distSq = dx * dx + dy * dy;

    if (distSq < minDistSq) {
      let nx: number;
      let ny: number;
      let dist: number;
      if (distSq < DIST_EPSILON * DIST_EPSILON) {
        const fallbackAngle = (i + 1) * FALLBACK_SEPARATION_ANGLE_STEP;
        nx = Math.cos(fallbackAngle);
        ny = Math.sin(fallbackAngle);
        dist = 0;
      } else {
        dist = Math.sqrt(distSq);
        nx = dx / dist;
        ny = dy / dist;
      }
      const push = Math.min(minDist - dist, maxPush);
      member.x = clamp(member.x + nx * push, worldMinX, worldMaxX);
      member.y = clamp(member.y + ny * push, worldMinY, worldMaxY);
    }
  }

  for (let i = 0; i < squadMembers.length; i++) {
    const a = squadMembers[i];
    if (a.hp <= 0 || a.respawnTimer > 0) {
      continue;
    }
    for (let j = i + 1; j < squadMembers.length; j++) {
      const b = squadMembers[j];
      if (b.hp <= 0 || b.respawnTimer > 0) {
        continue;
      }

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDistSq) {
        let nx: number;
        let ny: number;
        let dist: number;
        if (distSq < DIST_EPSILON * DIST_EPSILON) {
          const fallbackAngle = (i + j + 1) * FALLBACK_SEPARATION_ANGLE_STEP;
          nx = Math.cos(fallbackAngle);
          ny = Math.sin(fallbackAngle);
          dist = 0;
        } else {
          dist = Math.sqrt(distSq);
          nx = dx / dist;
          ny = dy / dist;
        }
        const halfPush = 0.5 * Math.min(minDist - dist, maxPush);
        a.x = clamp(a.x - nx * halfPush, worldMinX, worldMaxX);
        a.y = clamp(a.y - ny * halfPush, worldMinY, worldMaxY);
        b.x = clamp(b.x + nx * halfPush, worldMinX, worldMaxX);
        b.y = clamp(b.y + ny * halfPush, worldMinY, worldMaxY);
      }
    }
  }

  for (let i = 0; i < squadMembers.length; i++) {
    const member = squadMembers[i];
    if (member.hp <= 0 || member.respawnTimer > 0) {
      continue;
    }
    worldMap.resolveMovement(
      member.x,
      member.y,
      UNIT_BODY_RADIUS,
      false,
      gates,
      squadMoveScratch
    );
    member.x = squadMoveScratch.x;
    member.y = squadMoveScratch.y;
  }
}
