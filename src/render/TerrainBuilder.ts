import * as THREE from 'three';
import { pointToSegmentDistSq } from '../core/WorldMap';
import type { GameState } from '../core/types';
import { toWorldSize, toWorldX, toWorldZ } from './RenderConstants';
import type { TextureRegistry } from './TextureRegistry';

const SPLAT_SIZE = 1024;
const TILE_SCALE = 28.0;

function clamp01(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function computeRoadCampMask(state: Readonly<GameState>, size: number): Uint8Array {
  const mask = new Uint8Array(size * size);
  const { worldMinX, worldMinY, worldWidth, worldHeight, roads, campCenter, campRadius } = state;

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const toPxX = (x: number): number => ((x - worldMinX) / worldWidth) * size;
      const toPxY = (y: number): number => ((y - worldMinY) / worldHeight) * size;

      // Opaque black backing prevents premultiplied-alpha loss during readback.
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, size, size);

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Multi-pass feathered road strokes for soft transitions into biomes
      for (let r = 0; r < roads.length; r++) {
        const road = roads[r];
        const pts = road.points;
        if (pts.length < 2) continue;

        const baseW = (road.width / worldWidth) * size;
        const passes: readonly [number, string][] = [
          [baseW * 1.45, 'rgba(255, 255, 255, 0.28)'],
          [baseW * 1.12, 'rgba(255, 255, 255, 0.55)'],
          [baseW * 0.8, 'rgba(255, 255, 255, 1.0)'],
        ];

        for (let p = 0; p < passes.length; p++) {
          ctx.strokeStyle = passes[p][1];
          ctx.lineWidth = passes[p][0];
          ctx.beginPath();
          ctx.moveTo(toPxX(pts[0].x), toPxY(pts[0].y));
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(toPxX(pts[i].x), toPxY(pts[i].y));
          }
          ctx.stroke();
        }
      }

      // Soft radial Ana Kamp pad
      const campCx = toPxX(campCenter.x);
      const campCy = toPxY(campCenter.y);
      const innerR = (campRadius * 0.9 / worldWidth) * size;
      const outerR = (campRadius * 1.18 / worldWidth) * size;
      const grad = ctx.createRadialGradient(campCx, campCy, innerR, campCx, campCy, outerR);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(campCx, campCy, outerR, 0, Math.PI * 2);
      ctx.fill();

      const data = ctx.getImageData(0, 0, size, size).data;
      for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
        mask[i] = data[p];
      }
      return mask;
    }
  }

  // Analytical fallback for headless Node/Vitest environments
  for (let py = 0; py < size; py++) {
    const wy = worldMinY + ((py + 0.5) / size) * worldHeight;
    const row = py * size;
    for (let px = 0; px < size; px++) {
      const wx = worldMinX + ((px + 0.5) / size) * worldWidth;
      let val = 0;

      const campDist = Math.hypot(wx - campCenter.x, wy - campCenter.y);
      if (campDist < campRadius * 1.18) {
        val = 1 - smoothstep(campRadius * 0.9, campRadius * 1.18, campDist);
      }

      if (val < 1) {
        for (let r = 0; r < roads.length; r++) {
          const road = roads[r];
          const pts = road.points;
          const innerHalf = road.width * 0.4;
          const outerHalf = road.width * 0.725;
          const outerSq = outerHalf * outerHalf;
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i];
            const b = pts[i + 1];
            const dSq = pointToSegmentDistSq(wx, wy, a.x, a.y, b.x, b.y);
            if (dSq < outerSq) {
              const d = Math.sqrt(dSq);
              const rv = 1 - smoothstep(innerHalf, outerHalf, d);
              if (rv > val) val = rv;
            }
          }
        }
      }

      mask[row + px] = Math.round(clamp01(val) * 255);
    }
  }

  return mask;
}

/**
 * Generates a normalized RGBA splatmap:
 * - R: compacted roads & Ana Kamp clearing
 * - G: North forest / West swamp grass weight
 * - B: East stone quarry / South canyon rock weight
 * - A: South snowy peak weight
 *
 * Stored row-flipped (row 0 = South +Z, row size-1 = North -Z) for THREE.DataTexture with flipY=false.
 */
export function buildSplatmapRGBA(state: Readonly<GameState>, size: number = SPLAT_SIZE): Uint8Array {
  const { worldMinX, worldMinY, worldWidth, worldHeight } = state;
  const roadMask = computeRoadCampMask(state, size);
  const bytes = new Uint8Array(size * size * 4);

  for (let py = 0; py < size; py++) {
    const wy = worldMinY + ((py + 0.5) / size) * worldHeight;
    const srcRow = py * size;
    const dstRow = (size - 1 - py) * size;

    for (let px = 0; px < size; px++) {
      const wx = worldMinX + ((px + 0.5) / size) * worldWidth;

      // Mild deterministic organic wobble along diagonal biome seams & snow line
      const wobble =
        Math.sin(wx * 0.0042 + wy * 0.0031) * 45 +
        Math.cos(wx * 0.0021 - wy * 0.0052) * 30;

      const absX = Math.abs(wx);
      const absY = Math.abs(wy);
      const diag = absX - absY + wobble;

      const ewFactor = smoothstep(-260, 260, diag);
      const eastFactor = smoothstep(-180, 180, wx);
      const southFactor = smoothstep(-180, 180, wy);

      // North (Zone 1): G=1.0
      // South (Zone 4): upper canyon B=0.90, G=0.10 -> snowy peak A=1.0
      const snowT = smoothstep(1400, 2150, wy + wobble);
      const canyonG = 0.1 * (1 - snowT);
      const canyonB = 0.9 * (1 - snowT);
      const canyonA = snowT;

      const nsG = 1.0 * (1 - southFactor) + canyonG * southFactor;
      const nsB = 0.0 * (1 - southFactor) + canyonB * southFactor;
      const nsA = 0.0 * (1 - southFactor) + canyonA * southFactor;

      // West (Zone 3): G=0.82, B=0.18
      // East (Zone 2): B=0.85, G=0.15
      const ewG = 0.82 * (1 - eastFactor) + 0.15 * eastFactor;
      const ewB = 0.18 * (1 - eastFactor) + 0.85 * eastFactor;

      let wG = nsG * (1 - ewFactor) + ewG * ewFactor;
      let wB = nsB * (1 - ewFactor) + ewB * ewFactor;
      let wA = nsA * (1 - ewFactor);

      // Blend with road/camp mask (R channel) and normalize so sum === 1.0
      const wR = roadMask[srcRow + px] / 255;
      const remain = 1 - wR;
      const biomeSum = wG + wB + wA;
      if (biomeSum > 1e-6) {
        const scale = remain / biomeSum;
        wG *= scale;
        wB *= scale;
        wA *= scale;
      } else {
        wG = remain;
        wB = 0;
        wA = 0;
      }

      // Quantize to bytes summing strictly to 255
      let r = Math.round(wR * 255);
      let g = Math.round(wG * 255);
      let b = Math.round(wB * 255);
      let a = Math.round(wA * 255);
      const diff = 255 - (r + g + b + a);
      if (diff !== 0) {
        if (g >= r && g >= b && g >= a) g = Math.max(0, Math.min(255, g + diff));
        else if (b >= r && b >= a) b = Math.max(0, Math.min(255, b + diff));
        else if (r >= a) r = Math.max(0, Math.min(255, r + diff));
        else a = Math.max(0, Math.min(255, a + diff));
      }

      const dstIdx = (dstRow + px) << 2;
      bytes[dstIdx] = r;
      bytes[dstIdx + 1] = g;
      bytes[dstIdx + 2] = b;
      bytes[dstIdx + 3] = a;
    }
  }

  return bytes;
}

export class TerrainBuilder {
  public readonly group = new THREE.Group();

  private readonly splatTexture: THREE.DataTexture;
  private readonly groundGeo: THREE.PlaneGeometry;
  private readonly groundMat: THREE.MeshStandardMaterial;
  private readonly skirtGeo: THREE.PlaneGeometry;
  private readonly skirtMat: THREE.MeshStandardMaterial;
  private readonly campRingGeo: THREE.RingGeometry;
  private readonly campRingMat: THREE.MeshStandardMaterial;
  private readonly unsubscribers: (() => void)[] = [];

  constructor(state: Readonly<GameState>, textures: TextureRegistry) {
    const splatBytes = buildSplatmapRGBA(state, SPLAT_SIZE);
    this.splatTexture = new THREE.DataTexture(
      splatBytes,
      SPLAT_SIZE,
      SPLAT_SIZE,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.splatTexture.minFilter = THREE.LinearFilter;
    this.splatTexture.magFilter = THREE.LinearFilter;
    this.splatTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.splatTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.splatTexture.colorSpace = THREE.NoColorSpace;
    this.splatTexture.flipY = false;
    this.splatTexture.generateMipmaps = false;
    this.splatTexture.needsUpdate = true;

    const uTexRoad = { value: textures.getTexture('road') };
    const uTexGrass = { value: textures.getTexture('grass') };
    const uTexRock = { value: textures.getTexture('rock') };
    const uTexSnow = { value: textures.getTexture('snow') };
    const uTileScale = { value: TILE_SCALE };

    this.unsubscribers.push(
      textures.onTextureUpdated('road', (tex) => {
        uTexRoad.value = tex;
      }),
      textures.onTextureUpdated('grass', (tex) => {
        uTexGrass.value = tex;
      }),
      textures.onTextureUpdated('rock', (tex) => {
        uTexRock.value = tex;
      }),
      textures.onTextureUpdated('snow', (tex) => {
        uTexSnow.value = tex;
      })
    );

    const wM = toWorldSize(state.worldWidth);
    const hM = toWorldSize(state.worldHeight);

    this.groundGeo = new THREE.PlaneGeometry(wM, hM, 1, 1);
    this.groundMat = new THREE.MeshStandardMaterial({
      map: this.splatTexture,
      roughness: 0.94,
      metalness: 0.02,
    });
    this.groundMat.customProgramCacheKey = () => 'frontier-splat-terrain-v24';
    this.groundMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTexRoad = uTexRoad;
      shader.uniforms.uTexGrass = uTexGrass;
      shader.uniforms.uTexRock = uTexRock;
      shader.uniforms.uTexSnow = uTexSnow;
      shader.uniforms.uTileScale = uTileScale;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uTexRoad;
uniform sampler2D uTexGrass;
uniform sampler2D uTexRock;
uniform sampler2D uTexSnow;
uniform float uTileScale;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
	vec4 splat = texture2D( map, vMapUv );
	float splatSum = max( splat.r + splat.g + splat.b + splat.a, 0.0001 );
	vec4 w = splat / splatSum;

	vec2 tiledUv = vMapUv * uTileScale;
	vec3 colRoad = texture2D( uTexRoad, tiledUv ).rgb;
	vec3 colGrass = texture2D( uTexGrass, tiledUv ).rgb;
	vec3 colRock = texture2D( uTexRock, tiledUv ).rgb;
	vec3 colSnow = texture2D( uTexSnow, tiledUv ).rgb;

	// Subtle quadrant climate tinting (vMapUv.y = 1.0 at North -Z, 0.0 at South +Z)
	vec2 centered = vMapUv - 0.5;
	float westMask = smoothstep( -0.04, 0.08, abs( centered.x ) - abs( centered.y ) ) * smoothstep( 0.02, 0.12, -centered.x );
	float southMask = smoothstep( -0.04, 0.08, abs( centered.y ) - abs( centered.x ) ) * smoothstep( 0.02, 0.12, -centered.y );

	colGrass = mix( colGrass, colGrass * vec3( 0.74, 0.84, 0.78 ), westMask );
	colRock = mix( colRock, colRock * vec3( 1.08, 0.82, 0.72 ), southMask );

	float macroShade = 0.94 + 0.06 * ( sin( vMapUv.x * 19.0 ) * cos( vMapUv.y * 17.0 ) * 0.5 + 0.5 );
	vec3 blended = colRoad * w.r + colGrass * w.g + colRock * w.b + colSnow * w.a;
	diffuseColor.rgb *= blended * macroShade;
#endif`
      );
    };

    const groundMesh = new THREE.Mesh(this.groundGeo, this.groundMat);
    groundMesh.rotation.x = -Math.PI * 0.5;
    groundMesh.receiveShadow = true;

    this.skirtGeo = new THREE.PlaneGeometry(wM + 52, hM + 52);
    this.skirtMat = new THREE.MeshStandardMaterial({
      color: 0x26251f,
      roughness: 1,
      metalness: 0,
    });
    const skirt = new THREE.Mesh(this.skirtGeo, this.skirtMat);
    skirt.rotation.x = -Math.PI * 0.5;
    skirt.position.y = -0.08;

    const campR = toWorldSize(state.campRadius);
    this.campRingGeo = new THREE.RingGeometry(Math.max(0.2, campR - 0.14), campR, 48);
    this.campRingMat = new THREE.MeshStandardMaterial({
      color: 0xc88b47,
      roughness: 0.72,
      metalness: 0.25,
    });
    const campRing = new THREE.Mesh(this.campRingGeo, this.campRingMat);
    campRing.rotation.x = -Math.PI * 0.5;
    campRing.position.set(toWorldX(state.campCenter.x), 0.015, toWorldZ(state.campCenter.y));
    campRing.receiveShadow = true;

    this.group.add(skirt, groundMesh, campRing);
  }

  public dispose(): void {
    for (let i = 0; i < this.unsubscribers.length; i++) {
      this.unsubscribers[i]();
    }
    this.unsubscribers.length = 0;
    this.splatTexture.dispose();
    this.groundGeo.dispose();
    this.groundMat.dispose();
    this.skirtGeo.dispose();
    this.skirtMat.dispose();
    this.campRingGeo.dispose();
    this.campRingMat.dispose();
  }
}
