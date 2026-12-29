import {
  CAMP_CENTER_X,
  CAMP_CENTER_Y,
  FOG_GRID_SIZE,
  FOG_INITIAL_CAMP_REVEAL_RADIUS,
  FOG_REVEAL_RADIUS,
  FOG_ROAD_ENTRANCE_REVEAL_RADIUS,
  GATE_RING_DISTANCE,
  WORLD_HEIGHT,
  WORLD_MIN_X,
  WORLD_MIN_Y,
  WORLD_WIDTH,
} from './BalanceConfig';

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Char(code: number): number {
  if (code >= 65 && code <= 90) return code - 65; // A-Z
  if (code >= 97 && code <= 122) return code - 71; // a-z
  if (code >= 48 && code <= 57) return code + 4; // 0-9
  if (code === 43) return 62; // +
  if (code === 47) return 63; // /
  return -1;
}

function clampInt(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function encodeBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  let result = '';

  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < len;
    const hasB2 = i + 2 < len;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;

    const triple = (b0 << 16) | (b1 << 8) | b2;
    result += BASE64_ALPHABET[(triple >> 18) & 63];
    result += BASE64_ALPHABET[(triple >> 12) & 63];
    result += hasB1 ? BASE64_ALPHABET[(triple >> 6) & 63] : '=';
    result += hasB2 ? BASE64_ALPHABET[triple & 63] : '=';
  }

  return result;
}

export function decodeBase64(encoded: string): Uint8Array | null {
  if (typeof encoded !== 'string') {
    return null;
  }
  const len = encoded.length;
  if (len === 0 || len % 4 !== 0) {
    return null;
  }

  let padding = 0;
  if (encoded.charCodeAt(len - 1) === 61) padding += 1;
  if (encoded.charCodeAt(len - 2) === 61) padding += 1;

  const outLen = (len >> 2) * 3 - padding;
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < len; i += 4) {
    const c0 = decodeBase64Char(encoded.charCodeAt(i));
    const c1 = decodeBase64Char(encoded.charCodeAt(i + 1));
    const code2 = encoded.charCodeAt(i + 2);
    const code3 = encoded.charCodeAt(i + 3);
    const isLast = i + 4 === len;

    if (c0 < 0 || c1 < 0) {
      return null;
    }

    const pad2 = code2 === 61;
    const pad3 = code3 === 61;

    if ((pad2 || pad3) && !isLast) {
      return null;
    }
    if (pad2 && !pad3) {
      return null;
    }

    const c2 = pad2 ? 0 : decodeBase64Char(code2);
    const c3 = pad3 ? 0 : decodeBase64Char(code3);
    if (c2 < 0 || c3 < 0) {
      return null;
    }

    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[outIdx++] = (triple >> 16) & 255;
    if (!pad2) {
      out[outIdx++] = (triple >> 8) & 255;
    }
    if (!pad3) {
      out[outIdx++] = triple & 255;
    }
  }

  return out;
}

export interface FogCellCoord {
  cellX: number;
  cellY: number;
}

export class FogOfWar {
  public readonly gridSize: number;
  public readonly worldMinX: number;
  public readonly worldMinY: number;
  public readonly worldWidth: number;
  public readonly worldHeight: number;
  public readonly cellSizeX: number;
  public readonly cellSizeY: number;

  private readonly cells: Uint8Array;
  private version = 0;
  private lastCellX = -1;
  private lastCellY = -1;

  constructor(
    gridSize: number = FOG_GRID_SIZE,
    worldMinX: number = WORLD_MIN_X,
    worldMinY: number = WORLD_MIN_Y,
    worldWidth: number = WORLD_WIDTH,
    worldHeight: number = WORLD_HEIGHT
  ) {
    if (!Number.isInteger(gridSize) || gridSize <= 0) {
      throw new Error('FogOfWar gridSize must be a positive integer.');
    }
    this.gridSize = gridSize;
    this.worldMinX = worldMinX;
    this.worldMinY = worldMinY;
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
    this.cellSizeX = worldWidth / gridSize;
    this.cellSizeY = worldHeight / gridSize;
    this.cells = new Uint8Array(gridSize * gridSize);
  }

  public worldToCell(x: number, y: number): FogCellCoord {
    const cellX = clampInt(
      Math.floor((x - this.worldMinX) / this.cellSizeX),
      0,
      this.gridSize - 1
    );
    const cellY = clampInt(
      Math.floor((y - this.worldMinY) / this.cellSizeY),
      0,
      this.gridSize - 1
    );
    return { cellX, cellY };
  }

  public updateForPosition(
    x: number,
    y: number,
    radius: number = FOG_REVEAL_RADIUS
  ): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return false;
    }

    const cellX = clampInt(
      Math.floor((x - this.worldMinX) / this.cellSizeX),
      0,
      this.gridSize - 1
    );
    const cellY = clampInt(
      Math.floor((y - this.worldMinY) / this.cellSizeY),
      0,
      this.gridSize - 1
    );

    if (cellX === this.lastCellX && cellY === this.lastCellY) {
      return false;
    }

    this.lastCellX = cellX;
    this.lastCellY = cellY;
    return this.revealCircle(x, y, radius);
  }

  public revealCircle(worldX: number, worldY: number, radius: number): boolean {
    if (
      !Number.isFinite(worldX) ||
      !Number.isFinite(worldY) ||
      !Number.isFinite(radius) ||
      radius <= 0
    ) {
      return false;
    }

    const maxIdx = this.gridSize - 1;
    const minCellX = clampInt(
      Math.floor((worldX - radius - this.worldMinX) / this.cellSizeX),
      0,
      maxIdx
    );
    const maxCellX = clampInt(
      Math.floor((worldX + radius - this.worldMinX) / this.cellSizeX),
      0,
      maxIdx
    );
    const minCellY = clampInt(
      Math.floor((worldY - radius - this.worldMinY) / this.cellSizeY),
      0,
      maxIdx
    );
    const maxCellY = clampInt(
      Math.floor((worldY + radius - this.worldMinY) / this.cellSizeY),
      0,
      maxIdx
    );

    const radiusSq = radius * radius;
    let changed = false;

    const centerCellX = clampInt(
      Math.floor((worldX - this.worldMinX) / this.cellSizeX),
      0,
      maxIdx
    );
    const centerCellY = clampInt(
      Math.floor((worldY - this.worldMinY) / this.cellSizeY),
      0,
      maxIdx
    );
    const centerIdx = centerCellY * this.gridSize + centerCellX;
    if (this.cells[centerIdx] === 0) {
      this.cells[centerIdx] = 1;
      changed = true;
    }

    for (let cy = minCellY; cy <= maxCellY; cy++) {
      const worldCenterY = this.worldMinY + (cy + 0.5) * this.cellSizeY;
      const dy = worldCenterY - worldY;
      const dySq = dy * dy;
      const rowOffset = cy * this.gridSize;

      for (let cx = minCellX; cx <= maxCellX; cx++) {
        const idx = rowOffset + cx;
        if (this.cells[idx] === 1) {
          continue;
        }
        const worldCenterX = this.worldMinX + (cx + 0.5) * this.cellSizeX;
        const dx = worldCenterX - worldX;
        if (dx * dx + dySq <= radiusSq) {
          this.cells[idx] = 1;
          changed = true;
        }
      }
    }

    if (changed) {
      this.version += 1;
    }
    return changed;
  }

  public revealInitialArea(): void {
    this.revealCircle(
      CAMP_CENTER_X,
      CAMP_CENTER_Y,
      FOG_INITIAL_CAMP_REVEAL_RADIUS
    );
    const entranceOffset = GATE_RING_DISTANCE - 50;
    this.revealCircle(
      CAMP_CENTER_X,
      CAMP_CENTER_Y - entranceOffset,
      FOG_ROAD_ENTRANCE_REVEAL_RADIUS
    );
    this.revealCircle(
      CAMP_CENTER_X + entranceOffset,
      CAMP_CENTER_Y,
      FOG_ROAD_ENTRANCE_REVEAL_RADIUS
    );
    this.revealCircle(
      CAMP_CENTER_X - entranceOffset,
      CAMP_CENTER_Y,
      FOG_ROAD_ENTRANCE_REVEAL_RADIUS
    );
    this.revealCircle(
      CAMP_CENTER_X,
      CAMP_CENTER_Y + entranceOffset,
      FOG_ROAD_ENTRANCE_REVEAL_RADIUS
    );
  }

  public resetToInitial(): void {
    this.cells.fill(0);
    this.lastCellX = -1;
    this.lastCellY = -1;
    const prevVersion = this.version;
    this.revealInitialArea();
    if (this.version === prevVersion) {
      this.version += 1;
    }
  }

  public isExplored(worldX: number, worldY: number): boolean {
    if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) {
      return false;
    }
    const cellX = clampInt(
      Math.floor((worldX - this.worldMinX) / this.cellSizeX),
      0,
      this.gridSize - 1
    );
    const cellY = clampInt(
      Math.floor((worldY - this.worldMinY) / this.cellSizeY),
      0,
      this.gridSize - 1
    );
    return this.cells[cellY * this.gridSize + cellX] === 1;
  }

  public getGrid(): Readonly<Uint8Array> {
    return this.cells;
  }

  public getVersion(): number {
    return this.version;
  }

  public serialize(): string {
    const totalBits = this.cells.length;
    const byteCount = Math.ceil(totalBits / 8);
    const packed = new Uint8Array(byteCount);

    for (let i = 0; i < totalBits; i++) {
      if (this.cells[i] === 1) {
        packed[i >> 3] |= 1 << (i & 7);
      }
    }

    return encodeBase64(packed);
  }

  public deserialize(encoded: string): boolean {
    const totalBits = this.cells.length;
    const expectedBytes = Math.ceil(totalBits / 8);
    const decoded = decodeBase64(encoded);

    if (decoded === null || decoded.length !== expectedBytes) {
      this.resetToInitial();
      return false;
    }

    for (let i = 0; i < totalBits; i++) {
      this.cells[i] = (decoded[i >> 3] & (1 << (i & 7))) !== 0 ? 1 : 0;
    }

    this.lastCellX = -1;
    this.lastCellY = -1;
    this.version += 1;
    return true;
  }
}
