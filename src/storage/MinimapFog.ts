import { WORLD_HEIGHT, WORLD_WIDTH } from '../core/BalanceConfig';

export const MINIMAP_FOG_STORAGE_KEY = 'frontier_hunters_minimap_fog_v1';
export const FOG_CELL_SIZE = 50;
export const FOG_REVEAL_RADIUS = 340;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function clampInt(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export class MinimapFogGrid {
  public readonly worldWidth: number;
  public readonly worldHeight: number;
  public readonly worldMinX: number;
  public readonly worldMinY: number;
  public readonly cols: number;
  public readonly rows: number;

  private readonly storageKey: string;
  private readonly storage: StorageLike | null;
  private readonly cells: Uint8Array;

  constructor(
    worldWidth = WORLD_WIDTH,
    worldHeight = WORLD_HEIGHT,
    storageKey = MINIMAP_FOG_STORAGE_KEY,
    storage?: StorageLike | null,
    worldMinX = 0,
    worldMinY = 0
  ) {
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
    this.worldMinX = worldMinX;
    this.worldMinY = worldMinY;
    this.cols = Math.max(1, Math.ceil(worldWidth / FOG_CELL_SIZE));
    this.rows = Math.max(1, Math.ceil(worldHeight / FOG_CELL_SIZE));
    this.storageKey = storageKey;
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.cells = new Uint8Array(this.cols * this.rows);
  }

  public revealCircle(
    worldX: number,
    worldY: number,
    radius = FOG_REVEAL_RADIUS
  ): boolean {
    if (!Number.isFinite(worldX) || !Number.isFinite(worldY) || radius <= 0) {
      return false;
    }

    const localX = worldX - this.worldMinX;
    const localY = worldY - this.worldMinY;

    const minCol = clampInt(
      Math.floor((localX - radius) / FOG_CELL_SIZE),
      0,
      this.cols - 1
    );
    const maxCol = clampInt(
      Math.floor((localX + radius) / FOG_CELL_SIZE),
      0,
      this.cols - 1
    );
    const minRow = clampInt(
      Math.floor((localY - radius) / FOG_CELL_SIZE),
      0,
      this.rows - 1
    );
    const maxRow = clampInt(
      Math.floor((localY + radius) / FOG_CELL_SIZE),
      0,
      this.rows - 1
    );

    const radiusSq = radius * radius;
    let changed = false;

    for (let row = minRow; row <= maxRow; row++) {
      const cy = this.worldMinY + (row + 0.5) * FOG_CELL_SIZE;
      const dy = cy - worldY;
      const dySq = dy * dy;
      const rowOffset = row * this.cols;

      for (let col = minCol; col <= maxCol; col++) {
        const idx = rowOffset + col;
        if (this.cells[idx] === 1) {
          continue;
        }
        const cx = this.worldMinX + (col + 0.5) * FOG_CELL_SIZE;
        const dx = cx - worldX;
        if (dx * dx + dySq <= radiusSq) {
          this.cells[idx] = 1;
          changed = true;
        }
      }
    }

    return changed;
  }

  public isExplored(worldX: number, worldY: number): boolean {
    const col = clampInt(
      Math.floor((worldX - this.worldMinX) / FOG_CELL_SIZE),
      0,
      this.cols - 1
    );
    const row = clampInt(
      Math.floor((worldY - this.worldMinY) / FOG_CELL_SIZE),
      0,
      this.rows - 1
    );
    return this.cells[row * this.cols + col] === 1;
  }

  public forEachExploredCell(
    cb: (worldX: number, worldY: number) => void
  ): void {
    for (let row = 0; row < this.rows; row++) {
      const cy = this.worldMinY + (row + 0.5) * FOG_CELL_SIZE;
      const rowOffset = row * this.cols;
      for (let col = 0; col < this.cols; col++) {
        if (this.cells[rowOffset + col] === 1) {
          cb(this.worldMinX + (col + 0.5) * FOG_CELL_SIZE, cy);
        }
      }
    }
  }

  public serialize(): string {
    const total = this.cells.length;
    let out = '';
    for (let i = 0; i < total; i += 4) {
      let nibble = 0;
      if (this.cells[i] === 1) nibble |= 1;
      if (i + 1 < total && this.cells[i + 1] === 1) nibble |= 2;
      if (i + 2 < total && this.cells[i + 2] === 1) nibble |= 4;
      if (i + 3 < total && this.cells[i + 3] === 1) nibble |= 8;
      out += nibble.toString(16);
    }
    return out;
  }

  public deserialize(hex: string): boolean {
    if (typeof hex !== 'string' || hex.length === 0) {
      return false;
    }
    const expectedLen = Math.ceil(this.cells.length / 4);
    if (hex.length !== expectedLen) {
      return false;
    }

    const total = this.cells.length;
    for (let i = 0; i < expectedLen; i++) {
      const ch = hex.charCodeAt(i);
      let nibble: number;
      if (ch >= 48 && ch <= 57) {
        nibble = ch - 48;
      } else if (ch >= 97 && ch <= 102) {
        nibble = ch - 87;
      } else if (ch >= 65 && ch <= 70) {
        nibble = ch - 55;
      } else {
        return false;
      }
      const base = i * 4;
      if (base < total) this.cells[base] = (nibble & 1) !== 0 ? 1 : 0;
      if (base + 1 < total) this.cells[base + 1] = (nibble & 2) !== 0 ? 1 : 0;
      if (base + 2 < total) this.cells[base + 2] = (nibble & 4) !== 0 ? 1 : 0;
      if (base + 3 < total) this.cells[base + 3] = (nibble & 8) !== 0 ? 1 : 0;
    }

    return true;
  }

  public load(): boolean {
    if (!this.storage) {
      return false;
    }
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) {
        return false;
      }
      return this.deserialize(raw);
    } catch {
      return false;
    }
  }

  public save(): void {
    if (!this.storage) {
      return;
    }
    try {
      this.storage.setItem(this.storageKey, this.serialize());
    } catch {
      // Ignore storage quota or sandbox restrictions.
    }
  }

  public clear(): void {
    this.cells.fill(0);
    if (!this.storage) {
      return;
    }
    try {
      this.storage.removeItem(this.storageKey);
    } catch {
      // Ignore storage restrictions.
    }
  }
}

export function clearSavedMinimapFog(
  storageKey = MINIMAP_FOG_STORAGE_KEY
): void {
  const storage = getDefaultStorage();
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(storageKey);
  } catch {
    // Ignore storage restrictions.
  }
}
