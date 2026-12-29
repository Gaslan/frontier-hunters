import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/Simulation';
import { EnvironmentBuilder } from '../render/EnvironmentBuilder';
import { ModularUnitView3D } from '../render/ModularUnitView3D';
import { AssetLibrary3D } from '../render/ProceduralAssets3D';
import { FOG_PLANE_Y } from '../render/RenderConstants';
import { buildSplatmapRGBA } from '../render/TerrainBuilder';
import {
  TextureRegistry,
  generateWaterNormalPixels,
} from '../render/TextureRegistry';
import { WaterBuilder } from '../render/WaterBuilder';

function samplePixel(
  bytes: Uint8Array,
  size: number,
  coreX: number,
  coreY: number,
  worldMinX: number,
  worldMinY: number,
  worldWidth: number,
  worldHeight: number
): [number, number, number, number] {
  const px = Math.max(
    0,
    Math.min(size - 1, Math.floor(((coreX - worldMinX) / worldWidth) * size))
  );
  const py = Math.max(
    0,
    Math.min(size - 1, Math.floor(((coreY - worldMinY) / worldHeight) * size))
  );
  // buildSplatmapRGBA flips rows so row 0 is South (+Z) and row size-1 is North (-Z)
  const dstRow = size - 1 - py;
  const idx = (dstRow * size + px) << 2;
  return [bytes[idx], bytes[idx + 1], bytes[idx + 2], bytes[idx + 3]];
}

describe('V2.4 — Terrain Splatmap, Animated Water, Instanced Nature & Silhouette', () => {
  it('places FOG_PLANE_Y at 6.5m above the tallest rock walls and trees', () => {
    expect(FOG_PLANE_Y).toBe(6.5);
  });

  it('generates valid, upward-facing, seamlessly wrapped water normal vectors', () => {
    const size = 64;
    const pixels = generateWaterNormalPixels(size);
    expect(pixels.length).toBe(size * size * 4);

    // Every normal vector should be roughly unit-length and point upward (+Z)
    for (let i = 0; i < pixels.length; i += 4) {
      const nx = (pixels[i] / 255) * 2 - 1;
      const ny = (pixels[i + 1] / 255) * 2 - 1;
      const nz = (pixels[i + 2] / 255) * 2 - 1;
      const len = Math.hypot(nx, ny, nz);
      expect(len).toBeGreaterThan(0.95);
      expect(len).toBeLessThan(1.05);
      expect(pixels[i + 2]).toBeGreaterThan(128);
      expect(pixels[i + 3]).toBe(255);
    }

    // Opposite border rows/cols should remain continuous (no hard wrap seam)
    let maxBorderDiff = 0;
    for (let x = 0; x < size; x++) {
      const top = x << 2;
      const bot = ((size - 1) * size + x) << 2;
      maxBorderDiff = Math.max(
        maxBorderDiff,
        Math.abs(pixels[top] - pixels[bot]),
        Math.abs(pixels[top + 1] - pixels[bot + 1]),
        Math.abs(pixels[top + 2] - pixels[bot + 2])
      );
    }
    expect(maxBorderDiff).toBeLessThan(80);
  });

  it('builds a normalized RGBA splatmap with correct biome and road weights', () => {
    const sim = new Simulation();
    const state = sim.getState();
    const size = 128;
    const bytes = buildSplatmapRGBA(state, size);
    expect(bytes.length).toBe(size * size * 4);

    // Verify normalization across a dense sample grid
    for (let i = 0; i < bytes.length; i += 4 * 17) {
      const sum = bytes[i] + bytes[i + 1] + bytes[i + 2] + bytes[i + 3];
      expect(sum).toBe(255);
    }

    const sample = (x: number, y: number) =>
      samplePixel(
        bytes,
        size,
        x,
        y,
        state.worldMinX,
        state.worldMinY,
        state.worldWidth,
        state.worldHeight
      );

    // Ana Kamp (0, 0): strong Red (road/camp pad)
    const [campR] = sample(0, 0);
    expect(campR).toBeGreaterThan(220);

    // Zone 1 North off-road: strong Green (forest)
    const [, northG] = sample(-700, -1700);
    expect(northG).toBeGreaterThan(200);

    // Zone 2 East off-road: strong Blue (quarry stone)
    const [, , eastB] = sample(1900, -500);
    expect(eastB).toBeGreaterThan(180);

    // Zone 4 deep South snowy peak: strong Alpha (snow)
    const [, , , southA] = sample(-500, 2600);
    expect(southA).toBeGreaterThan(180);
  });

  it('animates water normal UV offset only when highQuality is enabled', () => {
    const sim = new Simulation();
    const registry = new TextureRegistry('/assets/textures', false);
    const water = new WaterBuilder(sim.getState().obstacles, registry);
    const normalTex = registry.getTexture('waterNormal');

    const startX = normalTex.offset.x;
    const startY = normalTex.offset.y;

    water.update(1.0, false);
    expect(normalTex.offset.x).toBe(startX);
    expect(normalTex.offset.y).toBe(startY);

    water.update(1.0, true);
    expect(normalTex.offset.x).toBeCloseTo(startX + 0.035, 6);
    expect(normalTex.offset.y).toBeCloseTo(startY + 0.022, 6);

    water.dispose();
    registry.disposeAll();
  });

  it('builds instanced nature within <= 10 draw calls and toggles decorative bushes by quality', () => {
    const sim = new Simulation();
    const env = new EnvironmentBuilder(sim.getState());

    expect(env.drawCallCount).toBeLessThanOrEqual(10);
    expect(env.rockCount).toBeGreaterThan(0);
    expect(env.treeCount).toBeGreaterThan(0);
    expect(env.bushCount).toBeGreaterThanOrEqual(150);
    expect(env.bushCount).toBeLessThanOrEqual(250);

    const instancedChildren = env.group.children.filter(
      (c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh
    );
    expect(instancedChildren.length).toBe(env.drawCallCount);

    env.setHighQuality(false);
    const hiddenInLow = instancedChildren.filter((m) => !m.visible);
    expect(hiddenInLow.length).toBe(2);

    env.setHighQuality(true);
    const hiddenInHigh = instancedChildren.filter((m) => !m.visible);
    expect(hiddenInHigh.length).toBe(0);

    env.dispose();
  });

  it('adds a GreaterDepth silhouette mesh on ModularUnitView3D', () => {
    const prevDocument = (globalThis as { document?: unknown }).document;
    const stubDocument = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => null,
      }),
    };
    (globalThis as { document?: unknown }).document = stubDocument;

    const assets = new AssetLibrary3D();
    const view = new ModularUnitView3D(assets, 'hunting_knife', 'hand_axe', 'leader');
    try {
      let silMesh: THREE.Mesh | null = null;
      view.rootGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material === assets.matUnitSilhouette) {
          silMesh = obj;
        }
      });

      expect(silMesh).not.toBeNull();
      const mesh = silMesh!;
      expect(mesh.renderOrder).toBe(50);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      expect(mat.depthFunc).toBe(THREE.GreaterDepth);
      expect(mat.depthWrite).toBe(false);
      expect(mat.transparent).toBe(true);
      expect(mat.opacity).toBeCloseTo(0.42, 4);

      view.setDefeatedPose(1, 0);
      expect(mesh.visible).toBe(false);
      view.clearDefeatedPose();
      expect(mesh.visible).toBe(true);
    } finally {
      view.dispose();
      assets.dispose();
      if (prevDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = prevDocument;
      }
    }
  });
});
