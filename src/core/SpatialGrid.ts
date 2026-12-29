import { SPATIAL_CELL_SIZE } from './BalanceConfig';
import type { SpatialItem } from './types';

const CELL_OFFSET = 32768;
const CELL_STRIDE = 65536;

export class SpatialGrid<T extends SpatialItem> {
  private readonly invCellSize: number;
  private readonly cells = new Map<number, T[]>();
  private readonly activeCells: T[][] = [];

  constructor(cellSize: number = SPATIAL_CELL_SIZE) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new Error('SpatialGrid cellSize must be a positive finite number.');
    }
    this.invCellSize = 1 / cellSize;
  }

  private cellKey(cx: number, cy: number): number {
    return (cx + CELL_OFFSET) * CELL_STRIDE + (cy + CELL_OFFSET);
  }

  public clear(): void {
    const active = this.activeCells;
    for (let i = 0; i < active.length; i++) {
      active[i].length = 0;
    }
    active.length = 0;
  }

  public insert(item: T): void {
    const cx = Math.floor(item.x * this.invCellSize);
    const cy = Math.floor(item.y * this.invCellSize);
    const key = this.cellKey(cx, cy);

    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }

    if (bucket.length === 0) {
      this.activeCells.push(bucket);
    }

    bucket.push(item);
  }

  public queryRadius(x: number, y: number, radius: number, out?: T[]): T[] {
    const results = out ?? [];
    results.length = 0;

    if (!Number.isFinite(radius) || radius < 0) {
      return results;
    }

    const minCx = Math.floor((x - radius) * this.invCellSize);
    const maxCx = Math.floor((x + radius) * this.invCellSize);
    const minCy = Math.floor((y - radius) * this.invCellSize);
    const maxCy = Math.floor((y + radius) * this.invCellSize);
    const radiusSq = radius * radius;

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.cells.get(this.cellKey(cx, cy));
        if (!bucket || bucket.length === 0) {
          continue;
        }

        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const dx = item.x - x;
          const dy = item.y - y;
          if (dx * dx + dy * dy <= radiusSq) {
            results.push(item);
          }
        }
      }
    }

    return results;
  }
}
