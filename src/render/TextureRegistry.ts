import * as THREE from 'three';

export type TerrainTextureKey = 'grass' | 'road' | 'rock' | 'snow' | 'waterNormal';

interface TextureSpec {
  readonly file: string;
  readonly size: number;
  readonly isAlbedo: boolean;
}

const TEXTURE_SPECS: Readonly<Record<TerrainTextureKey, TextureSpec>> = {
  grass: { file: 'grass_albedo.jpg', size: 512, isAlbedo: true },
  road: { file: 'road_albedo.jpg', size: 512, isAlbedo: true },
  rock: { file: 'rock_albedo.jpg', size: 512, isAlbedo: true },
  snow: { file: 'snow_albedo.jpg', size: 512, isAlbedo: true },
  waterNormal: { file: 'water_normal.jpg', size: 256, isAlbedo: false },
};

const TEXTURE_KEYS: readonly TerrainTextureKey[] = [
  'grass',
  'road',
  'rock',
  'snow',
  'waterNormal',
];

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return v | 0;
}

function wrapInt(v: number, period: number): number {
  const m = v % period;
  return m < 0 ? m + period : m;
}

/**
 * Tileable periodic 2D value noise. `period` is the integer grid repeat count
 * across [0, 1), guaranteeing seamless wrapping across all texture edges.
 */
function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);

  const ix0 = wrapInt(x0, period);
  const iy0 = wrapInt(y0, period);
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const a = hash2D(ix0, iy0, seed);
  const b = hash2D(ix1, iy0, seed);
  const c = hash2D(ix0, iy1, seed);
  const d = hash2D(ix1, iy1, seed);

  const top = a + (b - a) * fx;
  const bot = c + (d - c) * fx;
  return top + (bot - top) * fy;
}

export function generateSeamlessNoise(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoise(u, v, period, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

function seededRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Wraps a stamped radial fleck/pebble across texture boundaries so edges tile cleanly.
 */
function stampWrappedDisc(
  pixels: Uint8ClampedArray,
  size: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  dr: number,
  dg: number,
  db: number,
  strength: number
): void {
  const minX = Math.floor(cx - rx);
  const maxX = Math.ceil(cx + rx);
  const minY = Math.floor(cy - ry);
  const maxY = Math.ceil(cy + ry);
  const invRxSq = 1 / Math.max(0.25, rx * rx);
  const invRySq = 1 / Math.max(0.25, ry * ry);

  for (let y = minY; y <= maxY; y++) {
    const wy = wrapInt(y, size);
    const dy = y - cy;
    const dyNorm = dy * dy * invRySq;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dSq = dx * dx * invRxSq + dyNorm;
      if (dSq >= 1) continue;
      const falloff = (1 - dSq) * strength;
      const wx = wrapInt(x, size);
      const p = (wy * size + wx) << 2;
      pixels[p] = clampByte(pixels[p] + dr * falloff);
      pixels[p + 1] = clampByte(pixels[p + 1] + dg * falloff);
      pixels[p + 2] = clampByte(pixels[p + 2] + db * falloff);
    }
  }
}

export function generateGrassPixels(size: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(size * size * 4);
  const inv = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const macro = generateSeamlessNoise(u, v, 4, 4, 101);
      const moss = generateSeamlessNoise(u, v, 8, 3, 211);
      const grain = periodicNoise(u, v, 64, 307);
      const micro = hash2D(x, y, 409) * 0.5 + grain * 0.5;

      // Desaturated matte forest floor: loam <-> mossy olive <-> dry turf
      let r = 64 + macro * 22 + (moss - 0.5) * 14 + (micro - 0.5) * 18;
      let g = 79 + macro * 26 + (moss - 0.5) * 20 + (micro - 0.5) * 18;
      let b = 46 + macro * 12 + (moss - 0.5) * 10 + (micro - 0.5) * 12;

      // Occasional darker soil patches
      if (macro < 0.38) {
        const t = (0.38 - macro) / 0.38;
        r += (74 - r) * t * 0.55;
        g += (64 - g) * t * 0.55;
        b += (44 - b) * t * 0.55;
      }

      const p = (y * size + x) << 2;
      pixels[p] = clampByte(r);
      pixels[p + 1] = clampByte(g);
      pixels[p + 2] = clampByte(b);
      pixels[p + 3] = 255;
    }
  }

  // Subtle organic grass/moss tufts and soil flecks wrapped seamlessly
  const rand = seededRand(135791);
  const tuftCount = Math.round((size * size) / 260);
  for (let i = 0; i < tuftCount; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = 1.2 + rand() * 3.8;
    const ry = 1.0 + rand() * 3.2;
    const pick = rand();
    if (pick < 0.45) {
      stampWrappedDisc(pixels, size, cx, cy, rx, ry, -10, 12, -8, 0.55);
    } else if (pick < 0.78) {
      stampWrappedDisc(pixels, size, cx, cy, rx, ry, 14, 16, 4, 0.45);
    } else {
      stampWrappedDisc(pixels, size, cx, cy, rx * 0.9, ry * 0.9, -14, -14, -10, 0.48);
    }
  }

  return pixels;
}

export function generateRoadPixels(size: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(size * size * 4);
  const inv = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const macro = generateSeamlessNoise(u, v, 4, 4, 503);
      const streak = generateSeamlessNoise(u * 0.5, v, 8, 3, 617);
      const fine = periodicNoise(u, v, 64, 709);
      const grit = hash2D(x, y, 821);

      // Soft periodic wheel/foot rut bands along the tile axis
      const rutWave = Math.sin(u * Math.PI * 4) * 0.5 + 0.5;
      const rut = Math.pow(rutWave, 3) * (0.4 + streak * 0.6) * 0.22;

      const r = 112 + (macro - 0.5) * 28 + (fine - 0.5) * 18 + (grit - 0.5) * 14 - rut * 20;
      const g = 91 + (macro - 0.5) * 24 + (fine - 0.5) * 15 + (grit - 0.5) * 12 - rut * 16;
      const b = 66 + (macro - 0.5) * 18 + (fine - 0.5) * 12 + (grit - 0.5) * 10 - rut * 12;

      const p = (y * size + x) << 2;
      pixels[p] = clampByte(r);
      pixels[p + 1] = clampByte(g);
      pixels[p + 2] = clampByte(b);
      pixels[p + 3] = 255;
    }
  }

  // Fine compacted pebbles and light gravel
  const rand = seededRand(246802);
  const pebbleCount = Math.round((size * size) / 210);
  for (let i = 0; i < pebbleCount; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = 1.0 + rand() * 3.0;
    const ry = 0.8 + rand() * 2.6;
    const bright = rand() > 0.45;
    if (bright) {
      stampWrappedDisc(pixels, size, cx, cy, rx, ry, 24, 20, 14, 0.55);
    } else {
      stampWrappedDisc(pixels, size, cx, cy, rx, ry, -20, -17, -13, 0.58);
    }
  }

  return pixels;
}

export function generateRockPixels(size: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(size * size * 4);
  const inv = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const warpX = generateSeamlessNoise(u, v, 4, 3, 911) - 0.5;
      const warpY = generateSeamlessNoise(u, v, 4, 3, 1013) - 0.5;
      const strata = Math.sin((v * 6 + warpY * 1.6 + warpX * 0.4) * Math.PI * 2) * 0.5 + 0.5;
      const macro = generateSeamlessNoise(u + warpX * 0.08, v + warpY * 0.08, 6, 4, 1109);
      const ridge = Math.abs(generateSeamlessNoise(u, v, 8, 3, 1223) * 2 - 1);
      const fissure = ridge < 0.065 ? (0.065 - ridge) / 0.065 : 0;
      const dust = periodicNoise(u, v, 48, 1301) * 0.5 + hash2D(x, y, 1427) * 0.5;

      let base = 92 + (macro - 0.5) * 34 + (strata - 0.5) * 18 + (dust - 0.5) * 20;
      base -= fissure * 28;

      const r = base + 6 + (strata - 0.5) * 6;
      const g = base + 1;
      const b = base - 5 - (macro - 0.5) * 4;

      const p = (y * size + x) << 2;
      pixels[p] = clampByte(r);
      pixels[p + 1] = clampByte(g);
      pixels[p + 2] = clampByte(b);
      pixels[p + 3] = 255;
    }
  }

  // Dusty mineral speckles & stone chips
  const rand = seededRand(369258);
  const chipCount = Math.round((size * size) / 360);
  for (let i = 0; i < chipCount; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = 1.4 + rand() * 4.2;
    const ry = 0.9 + rand() * 2.4;
    const isLight = rand() > 0.52;
    if (isLight) {
      stampWrappedDisc(pixels, size, cx, cy, rx, ry, 20, 18, 15, 0.45);
    } else {
      stampWrappedDisc(pixels, size, cx, cy, rx, ry, -22, -20, -18, 0.5);
    }
  }

  return pixels;
}

export function generateSnowPixels(size: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(size * size * 4);
  const inv = 1 / size;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const drift = generateSeamlessNoise(u * 0.5 + 0.13, v, 4, 4, 1511);
      const ripple = Math.sin((u * 3 + v * 1 + drift * 0.7) * Math.PI * 2) * 0.5 + 0.5;
      const frost = generateSeamlessNoise(u, v, 12, 3, 1621);
      const sparkle = hash2D(x, y, 1733);

      // Muted cold snow/ice palette tuned for ACESFilmicToneMapping (no white clipping)
      let r = 158 + (drift - 0.5) * 32 + (ripple - 0.5) * 14 + (frost - 0.5) * 14;
      let g = 171 + (drift - 0.5) * 30 + (ripple - 0.5) * 14 + (frost - 0.5) * 14;
      let b = 184 + (drift - 0.5) * 26 + (ripple - 0.5) * 12 + (frost - 0.5) * 12;

      if (sparkle > 0.985) {
        r += 24;
        g += 26;
        b += 28;
      }

      const p = (y * size + x) << 2;
      pixels[p] = clampByte(r);
      pixels[p + 1] = clampByte(g);
      pixels[p + 2] = clampByte(b);
      pixels[p + 3] = 255;
    }
  }

  // Sparse cold tundra stone flecks poking through frost
  const rand = seededRand(741852);
  const fleckCount = Math.round((size * size) / 900);
  for (let i = 0; i < fleckCount; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = 1.0 + rand() * 2.8;
    const ry = 0.8 + rand() * 2.4;
    stampWrappedDisc(pixels, size, cx, cy, rx, ry, -42, -36, -30, 0.42);
  }

  return pixels;
}

/**
 * Generates a seamless 256x256 tangent-space normal map from a periodic
 * multi-wave heightfield using wrapped central differences.
 */
export function generateWaterNormalPixels(size: number): Uint8ClampedArray {
  const height = new Float32Array(size * size);
  const inv = 1 / size;
  const tau = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y * inv;
    for (let x = 0; x < size; x++) {
      const u = x * inv;
      const w1 = Math.sin((u * 3 + v * 2) * tau) * 0.34;
      const w2 = Math.cos((u * 2 - v * 4) * tau + 0.9) * 0.28;
      const w3 = Math.sin((u * 6 + v * 5) * tau + 1.7) * 0.16;
      const w4 = Math.cos((u * 5 - v * 7) * tau + 2.4) * 0.12;
      const fbm = (generateSeamlessNoise(u, v, 8, 3, 2111) - 0.5) * 0.65;
      height[y * size + x] = w1 + w2 + w3 + w4 + fbm;
    }
  }

  const pixels = new Uint8ClampedArray(size * size * 4);
  const strength = 2.6;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    const row = y * size;
    const rowM = ym * size;
    const rowP = yp * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dX = (height[row + xp] - height[row + xm]) * strength;
      const dY = (height[rowP + x] - height[rowM + x]) * strength;

      const nx = -dX;
      const ny = -dY;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const p = (row + x) << 2;
      pixels[p] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      pixels[p + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      pixels[p + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      pixels[p + 3] = 255;
    }
  }

  return pixels;
}

function generatePixelsForKey(key: TerrainTextureKey, size: number): Uint8ClampedArray {
  switch (key) {
    case 'grass':
      return generateGrassPixels(size);
    case 'road':
      return generateRoadPixels(size);
    case 'rock':
      return generateRockPixels(size);
    case 'snow':
      return generateSnowPixels(size);
    case 'waterNormal':
      return generateWaterNormalPixels(size);
  }
}

function configureTexture(tex: THREE.Texture, isAlbedo: boolean): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  if (isAlbedo) {
    tex.anisotropy = 4;
  }
  tex.needsUpdate = true;
  return tex;
}

function createProceduralTexture(key: TerrainTextureKey): THREE.Texture {
  const spec = TEXTURE_SPECS[key];
  const pixels = generatePixelsForKey(key, spec.size);

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = spec.size;
    canvas.height = spec.size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const imageData = ctx.createImageData(spec.size, spec.size);
      imageData.data.set(pixels);
      ctx.putImageData(imageData, 0, 0);
      return configureTexture(new THREE.CanvasTexture(canvas), spec.isAlbedo);
    }
  }

  const dataBytes = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  const dataTex = new THREE.DataTexture(
    dataBytes,
    spec.size,
    spec.size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  return configureTexture(dataTex, spec.isAlbedo);
}

export class TextureRegistry {
  private readonly basePath: string;
  private readonly textures = new Map<TerrainTextureKey, THREE.Texture>();
  private readonly listeners = new Map<TerrainTextureKey, Set<(tex: THREE.Texture) => void>>();
  private readonly loader: THREE.TextureLoader | null;
  private disposed = false;

  constructor(basePath = '/assets/textures', loadExternal = true) {
    this.basePath = basePath.replace(/\/+$/, '');
    this.loader =
      loadExternal && typeof fetch === 'function' && typeof window !== 'undefined'
        ? new THREE.TextureLoader()
        : null;

    for (let i = 0; i < TEXTURE_KEYS.length; i++) {
      const key = TEXTURE_KEYS[i];
      this.textures.set(key, createProceduralTexture(key));
    }

    if (this.loader !== null) {
      for (let i = 0; i < TEXTURE_KEYS.length; i++) {
        void this.tryLoadExternal(TEXTURE_KEYS[i]);
      }
    }
  }

  private async tryLoadExternal(key: TerrainTextureKey): Promise<void> {
    const loader = this.loader;
    if (!loader || this.disposed) {
      return;
    }

    const spec = TEXTURE_SPECS[key];
    const url = `${this.basePath}/${spec.file}`;

    try {
      const res = await fetch(url, { method: 'HEAD' });
      const contentType = res.headers.get('content-type') ?? '';
      // Vite serves index.html (200 OK, text/html) for missing public files.
      if (!res.ok || !contentType.toLowerCase().startsWith('image/')) {
        return;
      }
    } catch {
      return;
    }

    if (this.disposed) {
      return;
    }

    loader.load(
      url,
      (loaded) => {
        if (this.disposed) {
          loaded.dispose();
          return;
        }
        configureTexture(loaded, spec.isAlbedo);
        const prev = this.textures.get(key);
        this.textures.set(key, loaded);

        const subs = this.listeners.get(key);
        if (subs) {
          for (const listener of subs) {
            listener(loaded);
          }
        }
        if (prev && prev !== loaded) {
          prev.dispose();
        }
      },
      undefined,
      () => {
        // Keep procedural fallback on any load error.
      }
    );
  }

  public getTexture(key: TerrainTextureKey): THREE.Texture {
    const tex = this.textures.get(key);
    if (!tex) {
      const fallback = createProceduralTexture(key);
      this.textures.set(key, fallback);
      return fallback;
    }
    return tex;
  }

  public onTextureUpdated(
    key: TerrainTextureKey,
    listener: (tex: THREE.Texture) => void
  ): () => void {
    let subs = this.listeners.get(key);
    if (!subs) {
      subs = new Set();
      this.listeners.set(key, subs);
    }
    subs.add(listener);
    return () => {
      subs?.delete(listener);
    };
  }

  public disposeAll(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const tex of this.textures.values()) {
      tex.dispose();
    }
    this.textures.clear();
    this.listeners.clear();
  }
}
