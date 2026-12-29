import {
  CAMP_RADIUS,
  CHUNK_SIZE,
  STATIC_GRID_CELL_SIZE,
  WORLD_MAX_X,
  WORLD_MAX_Y,
  WORLD_MIN_X,
  WORLD_MIN_Y,
} from './BalanceConfig';
import type {
  MapObstacle,
  MovementResolution,
  RoadPolyline,
  ZoneGateState,
  ZoneId,
} from './types';

const CELL_OFFSET = 32768;
const CELL_STRIDE = 65536;
const EPSILON_SQ = 1e-8;
const RESOLVE_ITERATIONS = 3;

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function getZoneIdAt(x: number, y: number): ZoneId {
  const distSq = x * x + y * y;
  if (distSq <= CAMP_RADIUS * CAMP_RADIUS) {
    return 1;
  }
  const absX = Math.abs(x);
  const absY = Math.abs(y);
  if (absY >= absX) {
    return y <= 0 ? 1 : 4;
  }
  return x >= 0 ? 2 : 3;
}

export function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq <= EPSILON_SQ) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / abLenSq, 0, 1);
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

export class StaticSpatialGrid {
  private readonly invCellSize: number;
  private readonly obstacles: readonly MapObstacle[];
  private readonly cells = new Map<number, number[]>();
  private readonly visitStamp: Int32Array;
  private currentStamp = 0;

  constructor(
    obstacles: readonly MapObstacle[],
    cellSize: number = STATIC_GRID_CELL_SIZE
  ) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new Error('StaticSpatialGrid cellSize must be a positive finite number.');
    }
    this.invCellSize = 1 / cellSize;
    this.obstacles = obstacles;
    this.visitStamp = new Int32Array(obstacles.length);

    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const minCx = Math.floor((obs.x - obs.radius) * this.invCellSize);
      const maxCx = Math.floor((obs.x + obs.radius) * this.invCellSize);
      const minCy = Math.floor((obs.y - obs.radius) * this.invCellSize);
      const maxCy = Math.floor((obs.y + obs.radius) * this.invCellSize);

      for (let cy = minCy; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const key = this.cellKey(cx, cy);
          let bucket = this.cells.get(key);
          if (!bucket) {
            bucket = [];
            this.cells.set(key, bucket);
          }
          bucket.push(i);
        }
      }
    }
  }

  private cellKey(cx: number, cy: number): number {
    return (cx + CELL_OFFSET) * CELL_STRIDE + (cy + CELL_OFFSET);
  }

  private nextStamp(): number {
    this.currentStamp += 1;
    if (this.currentStamp >= 0x7fffffff) {
      this.visitStamp.fill(0);
      this.currentStamp = 1;
    }
    return this.currentStamp;
  }

  public queryCircle(
    x: number,
    y: number,
    radius: number,
    out: MapObstacle[]
  ): MapObstacle[] {
    out.length = 0;
    if (this.obstacles.length === 0 || !Number.isFinite(radius) || radius < 0) {
      return out;
    }

    const stamp = this.nextStamp();
    const minCx = Math.floor((x - radius) * this.invCellSize);
    const maxCx = Math.floor((x + radius) * this.invCellSize);
    const minCy = Math.floor((y - radius) * this.invCellSize);
    const maxCy = Math.floor((y + radius) * this.invCellSize);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.cells.get(this.cellKey(cx, cy));
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (this.visitStamp[idx] === stamp) {
            continue;
          }
          this.visitStamp[idx] = stamp;

          const obs = this.obstacles[idx];
          const dx = x - obs.x;
          const dy = y - obs.y;
          const maxDist = radius + obs.radius;
          if (dx * dx + dy * dy <= maxDist * maxDist) {
            out.push(obs);
          }
        }
      }
    }

    return out;
  }

  public queryRect(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    out: MapObstacle[]
  ): MapObstacle[] {
    out.length = 0;
    if (this.obstacles.length === 0) {
      return out;
    }

    const stamp = this.nextStamp();
    const minCx = Math.floor(minX * this.invCellSize);
    const maxCx = Math.floor(maxX * this.invCellSize);
    const minCy = Math.floor(minY * this.invCellSize);
    const maxCy = Math.floor(maxY * this.invCellSize);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.cells.get(this.cellKey(cx, cy));
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          if (this.visitStamp[idx] === stamp) {
            continue;
          }
          this.visitStamp[idx] = stamp;

          const obs = this.obstacles[idx];
          if (
            obs.x + obs.radius >= minX &&
            obs.x - obs.radius <= maxX &&
            obs.y + obs.radius >= minY &&
            obs.y - obs.radius <= maxY
          ) {
            out.push(obs);
          }
        }
      }
    }

    return out;
  }
}

export interface WorldBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export class WorldMap {
  public readonly minX: number;
  public readonly maxX: number;
  public readonly minY: number;
  public readonly maxY: number;
  public readonly obstacles: readonly MapObstacle[];
  public readonly roads: readonly RoadPolyline[];

  private readonly staticGrid: StaticSpatialGrid;
  private readonly queryScratch: MapObstacle[] = [];
  private readonly lineScratch: MapObstacle[] = [];

  constructor(
    obstacles: readonly MapObstacle[],
    roads: readonly RoadPolyline[],
    bounds?: WorldBounds
  ) {
    this.minX = bounds?.minX ?? WORLD_MIN_X;
    this.maxX = bounds?.maxX ?? WORLD_MAX_X;
    this.minY = bounds?.minY ?? WORLD_MIN_Y;
    this.maxY = bounds?.maxY ?? WORLD_MAX_Y;
    this.obstacles = obstacles;
    this.roads = roads;
    this.staticGrid = new StaticSpatialGrid(obstacles, STATIC_GRID_CELL_SIZE);
  }

  public resolveMovement(
    x: number,
    y: number,
    radius: number,
    isAirUnit: boolean,
    activeGates: readonly ZoneGateState[],
    out?: MovementResolution
  ): MovementResolution {
    const result = out ?? { x: 0, y: 0, collided: false };
    const safeRadius = Math.max(0, radius);
    const minBoundX = this.minX + safeRadius;
    const maxBoundX = this.maxX - safeRadius;
    const minBoundY = this.minY + safeRadius;
    const maxBoundY = this.maxY - safeRadius;

    let curX = x;
    let curY = y;
    let collided = false;

    const clampedInitX = clamp(curX, minBoundX, maxBoundX);
    const clampedInitY = clamp(curY, minBoundY, maxBoundY);
    if (clampedInitX !== curX || clampedInitY !== curY) {
      curX = clampedInitX;
      curY = clampedInitY;
      collided = true;
    }

    for (let iter = 0; iter < RESOLVE_ITERATIONS; iter++) {
      // 1. Static circular obstacles (rock_wall, lake, tree)
      const nearby = this.staticGrid.queryCircle(
        curX,
        curY,
        safeRadius + 2,
        this.queryScratch
      );

      for (let i = 0; i < nearby.length; i++) {
        const obs = nearby[i];
        if (isAirUnit && !obs.blocksAir) {
          continue;
        }
        const minDist = safeRadius + obs.radius;
        const dx = curX - obs.x;
        const dy = curY - obs.y;
        const distSq = dx * dx + dy * dy;

        if (distSq >= minDist * minDist) {
          continue;
        }

        if (distSq <= EPSILON_SQ) {
          curY = obs.y + minDist;
        } else {
          const dist = Math.sqrt(distSq);
          const inv = 1 / dist;
          curX = obs.x + dx * inv * minDist;
          curY = obs.y + dy * inv * minDist;
        }
        collided = true;
      }

      // 2. Locked directional zone gates (circle vs AABB)
      for (let g = 0; g < activeGates.length; g++) {
        const gate = activeGates[g];
        if (gate.isUnlocked) {
          continue;
        }
        const hw = gate.width * 0.5;
        const hh = gate.height * 0.5;
        const left = gate.x - hw;
        const right = gate.x + hw;
        const top = gate.y - hh;
        const bottom = gate.y + hh;

        const closestX = clamp(curX, left, right);
        const closestY = clamp(curY, top, bottom);
        const dx = curX - closestX;
        const dy = curY - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq >= safeRadius * safeRadius) {
          continue;
        }

        if (distSq <= EPSILON_SQ) {
          // Center is strictly inside gate rectangle: push out along nearest face.
          const penLeft = curX - left;
          const penRight = right - curX;
          const penTop = curY - top;
          const penBottom = bottom - curY;
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);

          if (minPen === penTop) {
            curY = top - safeRadius;
          } else if (minPen === penBottom) {
            curY = bottom + safeRadius;
          } else if (minPen === penLeft) {
            curX = left - safeRadius;
          } else {
            curX = right + safeRadius;
          }
        } else {
          const dist = Math.sqrt(distSq);
          const push = safeRadius - dist;
          const inv = 1 / dist;
          curX += dx * inv * push;
          curY += dy * inv * push;
        }
        collided = true;
      }

      // 3. Re-clamp to world bounds
      const cx = clamp(curX, minBoundX, maxBoundX);
      const cy = clamp(curY, minBoundY, maxBoundY);
      if (cx !== curX || cy !== curY) {
        curX = cx;
        curY = cy;
        collided = true;
      }
    }

    result.x = curX;
    result.y = curY;
    result.collided = collided;
    return result;
  }

  public isPointBlocked(
    x: number,
    y: number,
    radius: number,
    isAirUnit: boolean,
    activeGates: readonly ZoneGateState[]
  ): boolean {
    const safeRadius = Math.max(0, radius);
    if (
      x < this.minX + safeRadius ||
      x > this.maxX - safeRadius ||
      y < this.minY + safeRadius ||
      y > this.maxY - safeRadius
    ) {
      return true;
    }

    const nearby = this.staticGrid.queryCircle(
      x,
      y,
      safeRadius,
      this.queryScratch
    );
    for (let i = 0; i < nearby.length; i++) {
      const obs = nearby[i];
      if (isAirUnit && !obs.blocksAir) {
        continue;
      }
      const dx = x - obs.x;
      const dy = y - obs.y;
      const minDist = safeRadius + obs.radius;
      if (dx * dx + dy * dy < minDist * minDist) {
        return true;
      }
    }

    for (let g = 0; g < activeGates.length; g++) {
      const gate = activeGates[g];
      if (gate.isUnlocked) {
        continue;
      }
      const hw = gate.width * 0.5;
      const hh = gate.height * 0.5;
      const closestX = clamp(x, gate.x - hw, gate.x + hw);
      const closestY = clamp(y, gate.y - hh, gate.y + hh);
      const dx = x - closestX;
      const dy = y - closestY;
      if (dx * dx + dy * dy < safeRadius * safeRadius) {
        return true;
      }
    }

    return false;
  }

  public isPointOnRoad(x: number, y: number): boolean {
    for (let r = 0; r < this.roads.length; r++) {
      const road = this.roads[r];
      const halfWidthSq = (road.width * 0.5) * (road.width * 0.5);
      const pts = road.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (pointToSegmentDistSq(x, y, a.x, a.y, b.x, b.y) <= halfWidthSq) {
          return true;
        }
      }
    }
    return false;
  }

  public isLineBlockedByProjectileObstacle(
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): boolean {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);

    const candidates = this.staticGrid.queryRect(
      minX,
      minY,
      maxX,
      maxY,
      this.lineScratch
    );

    for (let i = 0; i < candidates.length; i++) {
      const obs = candidates[i];
      if (!obs.blocksProjectiles) {
        continue;
      }
      const distSq = pointToSegmentDistSq(obs.x, obs.y, x1, y1, x2, y2);
      if (distSq < obs.radius * obs.radius) {
        return true;
      }
    }

    return false;
  }

  public getZoneAt(x: number, y: number): ZoneId {
    return getZoneIdAt(x, y);
  }

  public isChunkActive(
    entityX: number,
    entityY: number,
    leaderX: number,
    leaderY: number
  ): boolean {
    const cx = Math.floor(entityX / CHUNK_SIZE);
    const cy = Math.floor(entityY / CHUNK_SIZE);
    const lcx = Math.floor(leaderX / CHUNK_SIZE);
    const lcy = Math.floor(leaderY / CHUNK_SIZE);
    return Math.abs(cx - lcx) <= 1 && Math.abs(cy - lcy) <= 1;
  }

  public queryObstaclesInRect(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    out: MapObstacle[]
  ): MapObstacle[] {
    return this.staticGrid.queryRect(minX, minY, maxX, maxY, out);
  }
}
