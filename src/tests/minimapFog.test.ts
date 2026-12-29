import { describe, expect, it } from 'vitest';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../core/BalanceConfig';
import { FOG_REVEAL_RADIUS, MinimapFogGrid } from '../storage/MinimapFog';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

describe('MinimapFogGrid', () => {
  it('starts unexplored, reveals cells within radius, and returns false when nothing new is revealed', () => {
    const storage = createMemoryStorage();
    const fog = new MinimapFogGrid(
      WORLD_WIDTH,
      WORLD_HEIGHT,
      'test_fog_key',
      storage
    );

    expect(fog.isExplored(800, 4450)).toBe(false);
    expect(fog.isExplored(800, 3000)).toBe(false);

    expect(fog.revealCircle(800, 4450, FOG_REVEAL_RADIUS)).toBe(true);
    expect(fog.isExplored(800, 4450)).toBe(true);
    expect(fog.isExplored(800 + FOG_REVEAL_RADIUS - 60, 4450)).toBe(true);
    expect(fog.isExplored(800, 3000)).toBe(false);

    // Repeating at the same position does not reveal any new cell
    expect(fog.revealCircle(800, 4450, FOG_REVEAL_RADIUS)).toBe(false);
  });

  it('persists explored regions via save/load and wipes cleanly with clear()', () => {
    const storage = createMemoryStorage();
    const fogA = new MinimapFogGrid(
      WORLD_WIDTH,
      WORLD_HEIGHT,
      'test_fog_key',
      storage
    );

    fogA.revealCircle(800, 4450, FOG_REVEAL_RADIUS);
    fogA.save();

    const fogB = new MinimapFogGrid(
      WORLD_WIDTH,
      WORLD_HEIGHT,
      'test_fog_key',
      storage
    );
    expect(fogB.load()).toBe(true);
    expect(fogB.isExplored(800, 4450)).toBe(true);
    expect(fogB.isExplored(800, 3000)).toBe(false);

    fogB.clear();
    expect(fogB.isExplored(800, 4450)).toBe(false);

    const fogC = new MinimapFogGrid(
      WORLD_WIDTH,
      WORLD_HEIGHT,
      'test_fog_key',
      storage
    );
    expect(fogC.load()).toBe(false);
    expect(fogC.isExplored(800, 4450)).toBe(false);
  });
});
