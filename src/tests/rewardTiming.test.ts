import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SoundManager } from '../audio/SoundManager';
import {
  ARROW_VFX_DURATION,
  FIXED_DT,
  LEADER_BASE_PICKUP_RADIUS,
  WEAPONS,
} from '../core/BalanceConfig';
import { EventBus } from '../core/EventBus';
import { createEnemyState, Simulation } from '../core/Simulation';
import type { CoreEventMap, LootSpawnedEvent } from '../core/types';
import { WorldRenderer3D } from '../render/WorldRenderer3D';

function withStubDocument(fn: () => void): void {
  const prevDocument = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => null,
    }),
  };
  try {
    fn();
  } finally {
    if (prevDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  }
}

interface InternalRendererView {
  enemyEntries: Map<string, { visual: { root: THREE.Object3D }; pendingDeathTimer: number }>;
  lootEntries: Map<string, THREE.Object3D>;
  vfxManager: {
    statGainPopups: { active: boolean }[];
    flyingLoots: { active: boolean }[];
  };
}

function getInternal(renderer: WorldRenderer3D): InternalRendererView {
  return renderer as unknown as InternalRendererView;
}

describe('Reward Timing Synchronization (after visual enemy death)', () => {
  it('populates sourceEnemyId on loot:spawned events when an enemy dies', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
    const { leader, enemies } = sim.getState();

    const boar = createEnemyState('boar_src_1', 'wild_boar', leader.x + 60, leader.y);
    boar.hp = 1;
    boar.patrolWaitTimer = 20;
    enemies.push(boar);

    const spawned: LootSpawnedEvent[] = [];
    sim.events.on('loot:spawned', (e) => spawned.push(e));

    sim.step(FIXED_DT);

    expect(boar.aiState).toBe('DEAD');
    expect(spawned.length).toBeGreaterThan(0);
    for (const ev of spawned) {
      expect(ev.sourceEnemyId).toBe('boar_src_1');
    }
  });

  it('defers stat-carrier popup and pending HUD stat bonus until after hand_axe visual death', () => {
    withStubDocument(() => {
      const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
      const state = sim.getState();
      const { leader, enemies } = state;
      leader.leftHand.weaponId = null;
      leader.rightHand.weaponId = 'hand_axe';

      const carrier = createEnemyState(
        'hp_carrier_delay',
        'wild_boar',
        leader.x + 80,
        leader.y,
        'hp'
      );
      carrier.hp = 1;
      carrier.patrolWaitTimer = 20;
      enemies.push(carrier);

      const scene = new THREE.Scene();
      const renderer = new WorldRenderer3D(scene, state, sim.events, sim.getFogOfWar());
      const internal = getInternal(renderer);

      // Register enemy entry before the killing swing fires
      renderer.update(state, 0);
      expect(internal.enemyEntries.get(carrier.id)?.visual.root.visible).toBe(true);

      // Kill enemy in core
      sim.step(FIXED_DT);
      expect(carrier.aiState).toBe('DEAD');

      const impactDelay = WEAPONS.hand_axe.animDuration * WEAPONS.hand_axe.impactRatio;
      expect(impactDelay).toBeGreaterThan(0.2);

      // Advance briefly while enemy is still visually alive
      renderer.update(state, 0.05);
      expect(internal.enemyEntries.get(carrier.id)?.visual.root.visible).toBe(true);
      expect(renderer.getPendingVisualRewards().statHp).toBe(carrier.statReward!.amount);
      expect(internal.vfxManager.statGainPopups.some((p) => p.active)).toBe(false);

      // Advance past impactDelay + post-death delay
      for (let i = 0; i < 40; i++) {
        renderer.update(state, 0.02);
      }
      expect(internal.enemyEntries.get(carrier.id)?.visual.root.visible).toBe(false);
      expect(renderer.getPendingVisualRewards().statHp).toBe(0);
      expect(internal.vfxManager.statGainPopups.some((p) => p.active)).toBe(true);

      renderer.destroy();
    });
  });

  it('defers flying loot VFX, pickup sound, and pending cargo until after hand_axe visual death', () => {
    withStubDocument(() => {
      const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
      const state = sim.getState();
      const { leader, campCenter, campRadius, enemies } = state;

      // Move outside camp so loot stays in cargo instead of being auto-delivered
      leader.x = campCenter.x + campRadius + 260;
      leader.y = campCenter.y;
      leader.leftHand.weaponId = null;
      leader.rightHand.weaponId = 'hand_axe';

      // Inside leader pickup radius so core collects loot on the same tick
      const boar = createEnemyState('boar_loot_delay', 'wild_boar', leader.x + 60, leader.y);
      boar.hp = 1;
      boar.patrolWaitTimer = 20;
      enemies.push(boar);

      const onVisualLoot = vi.fn();
      const scene = new THREE.Scene();
      const renderer = new WorldRenderer3D(
        scene,
        state,
        sim.events,
        sim.getFogOfWar(),
        onVisualLoot
      );
      const internal = getInternal(renderer);

      renderer.update(state, 0);
      sim.step(FIXED_DT);

      expect(boar.aiState).toBe('DEAD');
      expect(state.cargo.currentLoad).toBeGreaterThan(0);

      // Still visually alive: no flying loot, no sound callback, pending cargo hides early jump
      renderer.update(state, 0.05);
      expect(internal.enemyEntries.get(boar.id)?.visual.root.visible).toBe(true);
      expect(onVisualLoot).not.toHaveBeenCalled();
      expect(internal.vfxManager.flyingLoots.some((l) => l.active)).toBe(false);
      expect(renderer.getPendingVisualRewards().cargoLoad).toBe(state.cargo.currentLoad);

      // Advance until post-death reward fires (enemy is hidden, flying loot spawns)
      for (let i = 0; i < 40; i++) {
        renderer.update(state, 0.02);
        if (onVisualLoot.mock.calls.length > 0) {
          break;
        }
      }
      expect(internal.enemyEntries.get(boar.id)?.visual.root.visible).toBe(false);
      expect(onVisualLoot).toHaveBeenCalled();
      expect(internal.vfxManager.flyingLoots.some((l) => l.active)).toBe(true);
      expect(renderer.getPendingVisualRewards().cargoLoad).toBe(0);

      renderer.destroy();
    });
  });

  it('keeps uncollected ground loot meshes hidden until short_bow visual death completes', () => {
    withStubDocument(() => {
      const sim = new Simulation({ enemies: [], obstacles: [], roads: [], gates: [] });
      const state = sim.getState();
      const { leader, campCenter, campRadius, enemies } = state;

      leader.x = campCenter.x + campRadius + 260;
      leader.y = campCenter.y;
      leader.leftHand.weaponId = null;
      leader.rightHand.weaponId = 'short_bow';

      // Beyond pickup radius (+ scatter margin) so drops remain on the ground
      const farDist = LEADER_BASE_PICKUP_RADIUS + 140;
      const boar = createEnemyState('boar_bow_delay', 'wild_boar', leader.x + farDist, leader.y);
      boar.hp = 1;
      boar.patrolWaitTimer = 20;
      enemies.push(boar);

      const scene = new THREE.Scene();
      const renderer = new WorldRenderer3D(scene, state, sim.events, sim.getFogOfWar());
      const internal = getInternal(renderer);

      renderer.update(state, 0);
      sim.step(FIXED_DT);

      expect(boar.aiState).toBe('DEAD');
      expect(state.lootDrops.length).toBeGreaterThan(0);

      const bowImpactDelay =
        WEAPONS.short_bow.animDuration * WEAPONS.short_bow.impactRatio + ARROW_VFX_DURATION;
      expect(bowImpactDelay).toBeGreaterThan(0.25);

      // Before arrow visually hits: enemy still visible, ground loot meshes hidden
      renderer.update(state, 0.05);
      expect(internal.enemyEntries.get(boar.id)?.visual.root.visible).toBe(true);
      expect(internal.lootEntries.size).toBe(state.lootDrops.length);
      for (const mesh of internal.lootEntries.values()) {
        expect(mesh.visible).toBe(false);
      }

      // After arrow visually hits and enemy dies: ground loot meshes become visible
      for (let i = 0; i < 40; i++) {
        renderer.update(state, 0.02);
      }
      expect(internal.enemyEntries.get(boar.id)?.visual.root.visible).toBe(false);
      for (const mesh of internal.lootEntries.values()) {
        expect(mesh.visible).toBe(true);
      }

      renderer.destroy();
    });
  });

  it('respects deferLootSound option on SoundManager.attach', () => {
    const eventsDeferred = new EventBus<CoreEventMap>();
    const managerDeferred = new SoundManager({ storage: null, nowProvider: () => 1 });
    const spyDeferred = vi.spyOn(managerDeferred, 'playLootCollected');
    const detachDeferred = managerDeferred.attach(eventsDeferred, { deferLootSound: true });

    eventsDeferred.emit('loot:collected', {
      lootId: 'l1',
      resourceType: 'gold',
      amount: 1,
      fromX: 0,
      fromY: 0,
    });
    expect(spyDeferred).not.toHaveBeenCalled();

    detachDeferred();
    managerDeferred.destroy();

    const eventsDefault = new EventBus<CoreEventMap>();
    const managerDefault = new SoundManager({ storage: null, nowProvider: () => 1 });
    const spyDefault = vi.spyOn(managerDefault, 'playLootCollected');
    const detachDefault = managerDefault.attach(eventsDefault);

    eventsDefault.emit('loot:collected', {
      lootId: 'l2',
      resourceType: 'iron',
      amount: 1,
      fromX: 0,
      fromY: 0,
    });
    expect(spyDefault).toHaveBeenCalledTimes(1);

    detachDefault();
    managerDefault.destroy();
  });
});
