import type { WorldObstacle } from './types';

const EPSILON_SQ = 1e-8;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Curated solid rocks and masonry walls across all 4 biomes.
 * Placement invariants:
 * - Clears camp interior (dist >= campRadius + 30 + halfExtent)
 * - Clears central north-south main road (x in [710, 890])
 * - Clears horizontal camp baseline (y in [4395, 4505])
 * - Clears outer 60px border and zone gates (|y - gateY| >= 110)
 * - Clears all INITIAL_ENEMY_LAYOUT spawns
 */
export function createInitialObstacles(): WorldObstacle[] {
  return [
    // --- Zone 1: Sınır Ormanı (y: 3600..4800) ---
    { id: 'z1_rock_sw', kind: 'rock', shape: 'circle', zoneId: 1, x: 400, y: 4330, radius: 30, variant: 0 },
    { id: 'z1_rock_se', kind: 'rock', shape: 'circle', zoneId: 1, x: 1200, y: 4330, radius: 30, variant: 1 },
    { id: 'z1_rock_mid_w', kind: 'rock', shape: 'circle', zoneId: 1, x: 635, y: 3955, radius: 28, variant: 2 },
    { id: 'z1_rock_mid_e', kind: 'rock', shape: 'circle', zoneId: 1, x: 965, y: 3955, radius: 28, variant: 0 },
    { id: 'z1_rock_nw', kind: 'rock', shape: 'circle', zoneId: 1, x: 480, y: 3755, radius: 34, variant: 1 },
    { id: 'z1_rock_ne', kind: 'rock', shape: 'circle', zoneId: 1, x: 1120, y: 3755, radius: 34, variant: 2 },
    { id: 'z1_rock_far_w', kind: 'rock', shape: 'circle', zoneId: 1, x: 220, y: 4240, radius: 34, variant: 0 },
    { id: 'z1_rock_far_e', kind: 'rock', shape: 'circle', zoneId: 1, x: 1380, y: 4220, radius: 34, variant: 1 },

    // --- Zone 2: Sisli Bataklık & Geçit (y: 2400..3600) ---
    { id: 'z2_rock_mid_w', kind: 'rock', shape: 'circle', zoneId: 2, x: 390, y: 3060, radius: 32, variant: 0 },
    { id: 'z2_rock_mid_e', kind: 'rock', shape: 'circle', zoneId: 2, x: 1210, y: 3070, radius: 32, variant: 1 },
    { id: 'z2_rock_n_w', kind: 'rock', shape: 'circle', zoneId: 2, x: 560, y: 2650, radius: 30, variant: 2 },
    { id: 'z2_rock_n_e', kind: 'rock', shape: 'circle', zoneId: 2, x: 1040, y: 2650, radius: 30, variant: 0 },
    { id: 'z2_rock_far_w', kind: 'rock', shape: 'circle', zoneId: 2, x: 260, y: 2690, radius: 36, variant: 1 },
    { id: 'z2_rock_far_e', kind: 'rock', shape: 'circle', zoneId: 2, x: 1340, y: 2940, radius: 34, variant: 2 },

    // --- Zone 3: Kayalık Kanyon (y: 1200..2400) ---
    { id: 'z3_rock_mid_w', kind: 'rock', shape: 'circle', zoneId: 3, x: 360, y: 1870, radius: 36, variant: 0 },
    { id: 'z3_rock_mid_e', kind: 'rock', shape: 'circle', zoneId: 3, x: 1240, y: 1870, radius: 36, variant: 1 },
    { id: 'z3_rock_n_w', kind: 'rock', shape: 'circle', zoneId: 3, x: 600, y: 1470, radius: 32, variant: 2 },
    { id: 'z3_rock_n_e', kind: 'rock', shape: 'circle', zoneId: 3, x: 1000, y: 1470, radius: 32, variant: 0 },
    { id: 'z3_rock_s_w', kind: 'rock', shape: 'circle', zoneId: 3, x: 580, y: 2240, radius: 32, variant: 1 },
    { id: 'z3_rock_s_e', kind: 'rock', shape: 'circle', zoneId: 3, x: 1020, y: 2240, radius: 32, variant: 2 },

    // --- Zone 4: Karlı Kuzey Zirvesi (y: 0..1200) ---
    { id: 'z4_rock_mid_w', kind: 'rock', shape: 'circle', zoneId: 4, x: 380, y: 660, radius: 36, variant: 0 },
    { id: 'z4_rock_mid_e', kind: 'rock', shape: 'circle', zoneId: 4, x: 1220, y: 660, radius: 36, variant: 1 },
    { id: 'z4_rock_n_w', kind: 'rock', shape: 'circle', zoneId: 4, x: 600, y: 280, radius: 34, variant: 2 },
    { id: 'z4_rock_n_e', kind: 'rock', shape: 'circle', zoneId: 4, x: 1000, y: 280, radius: 34, variant: 0 },
    { id: 'z4_rock_s_w', kind: 'rock', shape: 'circle', zoneId: 4, x: 430, y: 1040, radius: 32, variant: 1 },
    { id: 'z4_rock_s_e', kind: 'rock', shape: 'circle', zoneId: 4, x: 1170, y: 1040, radius: 32, variant: 2 },
  ];
}

export function resolveCircleAgainstObstacles(
  entity: { x: number; y: number },
  entityRadius: number,
  obstacles: readonly WorldObstacle[],
  worldWidth: number,
  worldHeight: number,
  minY = 0
): boolean {
  let displaced = false;
  const maxX = Math.max(0, worldWidth);
  const maxY = Math.max(minY, worldHeight);

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (Math.abs(entity.y - obs.y) > 140 || Math.abs(entity.x - obs.x) > 140) {
        continue;
      }

      if (obs.shape === 'circle') {
        const obsR = obs.radius ?? 28;
        const minDist = entityRadius + obsR;
        const dx = entity.x - obs.x;
        const dy = entity.y - obs.y;
        const distSq = dx * dx + dy * dy;

        if (distSq >= minDist * minDist) {
          continue;
        }

        if (distSq <= EPSILON_SQ) {
          entity.y = obs.y + minDist;
        } else {
          const dist = Math.sqrt(distSq);
          const inv = 1 / dist;
          entity.x = obs.x + dx * inv * minDist;
          entity.y = obs.y + dy * inv * minDist;
        }
        displaced = true;
      } else {
        const hw = (obs.width ?? 60) * 0.5;
        const hh = (obs.height ?? 26) * 0.5;
        const left = obs.x - hw;
        const right = obs.x + hw;
        const top = obs.y - hh;
        const bottom = obs.y + hh;

        const closestX = clamp(entity.x, left, right);
        const closestY = clamp(entity.y, top, bottom);
        const dx = entity.x - closestX;
        const dy = entity.y - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq >= entityRadius * entityRadius) {
          continue;
        }

        if (distSq <= EPSILON_SQ) {
          // Center is strictly inside AABB: push out along nearest face.
          const penLeft = entity.x - left;
          const penRight = right - entity.x;
          const penTop = entity.y - top;
          const penBottom = bottom - entity.y;
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);

          if (minPen === penTop) {
            entity.y = top - entityRadius;
          } else if (minPen === penBottom) {
            entity.y = bottom + entityRadius;
          } else if (minPen === penLeft) {
            entity.x = left - entityRadius;
          } else {
            entity.x = right + entityRadius;
          }
        } else {
          const dist = Math.sqrt(distSq);
          const push = entityRadius - dist;
          const inv = 1 / dist;
          entity.x += dx * inv * push;
          entity.y += dy * inv * push;
        }
        displaced = true;
      }
    }

    entity.x = clamp(entity.x, 0, maxX);
    entity.y = clamp(entity.y, minY, maxY);
  }

  return displaced;
}

export function isPointNearObstacle(
  x: number,
  y: number,
  obstacles: readonly WorldObstacle[],
  padding = 0
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.shape === 'circle') {
      const r = (obs.radius ?? 28) + padding;
      const dx = x - obs.x;
      const dy = y - obs.y;
      if (dx * dx + dy * dy <= r * r) {
        return true;
      }
    } else {
      const hw = (obs.width ?? 60) * 0.5 + padding;
      const hh = (obs.height ?? 26) * 0.5 + padding;
      if (Math.abs(x - obs.x) <= hw && Math.abs(y - obs.y) <= hh) {
        return true;
      }
    }
  }
  return false;
}
