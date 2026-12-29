import { describe, expect, it } from 'vitest';
import {
  LOOT_COMBO_WINDOW_SECONDS,
  MUTE_STORAGE_KEY,
  RATE_LIMIT_SECONDS,
  SoundManager,
} from '../audio/SoundManager';
import { EventBus } from '../core/EventBus';
import type { CoreEventMap } from '../core/types';
import {
  CameraFeedback,
  HIT_STOP_COOLDOWN,
  HIT_STOP_HEAVY_WEAPON,
  MAX_SHAKE_OFFSET,
  TRAUMA_BOSS_SLAM,
  TRAUMA_DECAY_PER_SEC,
} from '../render/CameraFeedback';
import {
  clearRegisteredTextures,
  getRegisteredTexture,
  hasRegisteredTexture,
  registerTexture,
} from '../render/ProceduralAssets3D';
import type { Texture } from 'three';

function createMemoryStorage(initial?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
  };
}

describe('Phase 8 — CameraFeedback', () => {
  it('clamps trauma to [0, 1], decays at TRAUMA_DECAY_PER_SEC, and scales shake quadratically', () => {
    const feedback = new CameraFeedback();
    feedback.addTrauma(0.7);
    feedback.addTrauma(0.8);
    expect(feedback.getTrauma()).toBe(1);

    const step1 = feedback.update(0.1);
    const expectedTrauma = 1 - 0.1 * TRAUMA_DECAY_PER_SEC;
    expect(feedback.getTrauma()).toBeCloseTo(expectedTrauma, 5);
    expect(Math.abs(step1.offsetX)).toBeLessThanOrEqual(
      MAX_SHAKE_OFFSET * expectedTrauma * expectedTrauma + 1e-6
    );
    expect(Math.abs(step1.offsetY)).toBeLessThanOrEqual(
      MAX_SHAKE_OFFSET * expectedTrauma * expectedTrauma + 1e-6
    );
    expect(step1.offsetX !== 0 || step1.offsetY !== 0).toBe(true);

    feedback.update(1.0);
    expect(feedback.getTrauma()).toBe(0);
    const settled = feedback.update(1 / 60);
    expect(settled.offsetX).toBe(0);
    expect(settled.offsetY).toBe(0);
  });

  it('disables shake offsets cleanly when setShakeEnabled(false)', () => {
    const feedback = new CameraFeedback();
    feedback.addTrauma(TRAUMA_BOSS_SLAM);
    feedback.setShakeEnabled(false);

    expect(feedback.getTrauma()).toBe(0);
    feedback.addTrauma(0.5);
    expect(feedback.getTrauma()).toBe(0);

    const step = feedback.update(0.016);
    expect(step.offsetX).toBe(0);
    expect(step.offsetY).toBe(0);
  });

  it('freezes visualDt during hit-stop and enforces HIT_STOP_COOLDOWN', () => {
    const feedback = new CameraFeedback();

    expect(feedback.triggerHitStop(HIT_STOP_HEAVY_WEAPON)).toBe(true);
    // Immediate spam should be blocked by cooldown
    expect(feedback.triggerHitStop(0.05)).toBe(false);

    const frozen = feedback.update(0.02);
    expect(frozen.isHitStopped).toBe(true);
    expect(frozen.visualDt).toBe(0);

    const thawed = feedback.update(0.03);
    expect(thawed.isHitStopped).toBe(false);
    expect(thawed.visualDt).toBeCloseTo(0.03, 5);

    // Still inside cooldown (0.05s elapsed < 0.25s)
    expect(feedback.triggerHitStop(HIT_STOP_HEAVY_WEAPON)).toBe(false);

    feedback.update(HIT_STOP_COOLDOWN);
    expect(feedback.triggerHitStop(HIT_STOP_HEAVY_WEAPON)).toBe(true);
  });
});

describe('Phase 8 — SoundManager', () => {
  it('persists mute preference in storage under frontier_hunters_muted', () => {
    const storage = createMemoryStorage({ [MUTE_STORAGE_KEY]: 'true' });
    const manager = new SoundManager({ storage });

    expect(manager.isMuted()).toBe(true);
    expect(manager.toggleMute()).toBe(false);
    expect(storage.getItem(MUTE_STORAGE_KEY)).toBe('false');

    expect(manager.toggleMute()).toBe(true);
    expect(storage.getItem(MUTE_STORAGE_KEY)).toBe('true');

    manager.destroy();
  });

  it('rate limits repeated sound triggers within RATE_LIMIT_SECONDS', () => {
    let now = 1.0;
    const manager = new SoundManager({
      storage: null,
      nowProvider: () => now,
    });

    expect(manager.canPlayCategory('light_weapon')).toBe(true);
    now += RATE_LIMIT_SECONDS * 0.5;
    expect(manager.canPlayCategory('light_weapon')).toBe(false);
    // Independent category is not blocked
    expect(manager.canPlayCategory('bow')).toBe(true);
    now += RATE_LIMIT_SECONDS;
    expect(manager.canPlayCategory('light_weapon')).toBe(true);

    manager.destroy();
  });

  it('escalates loot pitch combo within LOOT_COMBO_WINDOW_SECONDS and resets after gap', () => {
    let now = 10.0;
    const manager = new SoundManager({
      storage: null,
      nowProvider: () => now,
    });

    const p0 = manager.computeLootPitchMultiplier();
    now += 0.2;
    const p1 = manager.computeLootPitchMultiplier();
    now += 0.2;
    const p2 = manager.computeLootPitchMultiplier();

    expect(p0).toBeCloseTo(1.0, 5);
    expect(p1).toBeGreaterThan(p0);
    expect(p2).toBeGreaterThan(p1);

    now += LOOT_COMBO_WINDOW_SECONDS + 0.1;
    const pReset = manager.computeLootPitchMultiplier();
    expect(pReset).toBeCloseTo(1.0, 5);

    manager.destroy();
  });

  it('attaches to EventBus safely in headless mode without throwing', () => {
    const events = new EventBus<CoreEventMap>();
    const manager = new SoundManager({ storage: null });
    const detach = manager.attach(events);

    expect(() => {
      events.emit('weapon:attack', {
        unitId: 'leader',
        hand: 'left',
        weaponId: 'hunting_knife',
        originX: 0,
        originY: 0,
        angle: 0,
        targetIds: ['e1'],
      });
      events.emit('weapon:attack', {
        unitId: 'leader',
        hand: 'right',
        weaponId: 'heavy_axe',
        originX: 0,
        originY: 0,
        angle: 0,
        targetIds: ['e1'],
      });
      events.emit('weapon:attack', {
        unitId: 'archer',
        hand: 'left',
        weaponId: 'short_bow',
        originX: 0,
        originY: 0,
        angle: 0,
        targetIds: ['e1'],
      });
      events.emit('companion:attack', {
        companionId: 'c1',
        typeId: 'wolf',
        targetEnemyId: 'e1',
        x: 10,
        y: 10,
        effect: 'bleed',
      });
      events.emit('loot:collected', {
        lootId: 'l1',
        resourceType: 'gold',
        amount: 2,
        fromX: 10,
        fromY: 10,
      });
      events.emit('camp:delivered', {
        delivered: { leather: 2, iron: 2, gold: 4 },
      });
      events.emit('upgrade:purchased', {
        upgradeId: 'leader_hp',
        newLevel: 1,
        cost: 8,
        resourceType: 'gold',
      });
      events.emit('boss:slam', {
        enemyId: 'boss_redback',
        x: 0,
        y: 0,
        radius: 95,
        damage: 56,
      });
      events.emit('zone:unlocked', { zoneId: 2 });
    }).not.toThrow();

    detach();
    manager.destroy();
  });
});

describe('Phase 8 — AssetRegistry Texture Atlas Hooks', () => {
  it('registers, retrieves, checks, and clears optional textures', () => {
    clearRegisteredTextures();
    expect(hasRegisteredTexture('unit:leader')).toBe(false);
    expect(getRegisteredTexture('unit:leader')).toBeUndefined();

    const mockTexture = { label: 'mock_leader_tex' } as unknown as Texture;
    registerTexture('unit:leader', mockTexture);

    expect(hasRegisteredTexture('unit:leader')).toBe(true);
    expect(getRegisteredTexture('unit:leader')).toBe(mockTexture);

    clearRegisteredTextures();
    expect(hasRegisteredTexture('unit:leader')).toBe(false);
  });
});
