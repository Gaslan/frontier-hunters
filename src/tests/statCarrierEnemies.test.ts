import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ENEMIES,
  FIXED_DT,
  LEADER_BASE_HP,
  LEADER_BASE_HP_REGEN,
  LEADER_BASE_SPEED,
  STAT_CARRIER_PROFILES,
  STAT_CARRIER_REWARDS_BY_ZONE,
  ZONE_IDS,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import type {
  LeaderBonusStatType,
  LeaderStatGainedEvent,
  LootSpawnedEvent,
} from '../core/types';
import {
  AssetLibrary3D,
  formatStatRewardAmount,
} from '../render/ProceduralAssets3D';
import { toWorldX, toWorldZ } from '../render/RenderConstants';
import {
  STAT_GAIN_HOLD_END,
  STAT_GAIN_IN_DURATION,
  STAT_GAIN_TOTAL_DURATION,
  VfxManager3D,
} from '../render/VfxManager3D';
import { LocalSaveManager } from '../storage/LocalSaveManager';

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

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('Stat-Carrier Elite Enemies', () => {
  it('spawns stronger hp, regen, and speed stat-carrier enemies in every zone with zone-scaled rewards', () => {
    const sim = new Simulation();
    const { enemies } = sim.getState();

    const expectedStats: readonly LeaderBonusStatType[] = ['hp', 'regen', 'speed'];

    for (const zoneId of ZONE_IDS) {
      const zoneCarriers = enemies.filter(
        (e) => e.zoneId === zoneId && e.statReward !== null
      );
      expect(zoneCarriers).toHaveLength(3);

      for (const stat of expectedStats) {
        const carrier = zoneCarriers.find((e) => e.statReward?.stat === stat);
        expect(carrier).toBeDefined();
        if (!carrier) continue;

        const baseCfg = ENEMIES[carrier.typeId];
        const profile = STAT_CARRIER_PROFILES[stat];
        expect(carrier.maxHp).toBeGreaterThan(baseCfg.maxHp);
        expect(carrier.maxHp).toBe(Math.round(baseCfg.maxHp * profile.hpMultiplier));
        expect(carrier.damage).toBeGreaterThan(baseCfg.damage);
        expect(carrier.damage).toBe(Math.round(baseCfg.damage * profile.damageMultiplier));
        expect(carrier.powerScale).toBe(profile.visualScaleMultiplier);
        expect(carrier.statReward?.amount).toBe(STAT_CARRIER_REWARDS_BY_ZONE[zoneId][stat]);
      }
    }

    // Minimum baseline and strictly increasing Zone 1 -> 4 rewards for every stat
    expect(STAT_CARRIER_REWARDS_BY_ZONE[1].regen).toBeGreaterThanOrEqual(0.5);
    expect(STAT_CARRIER_REWARDS_BY_ZONE[1].hp).toBeGreaterThanOrEqual(2);
    for (const stat of expectedStats) {
      expect(STAT_CARRIER_REWARDS_BY_ZONE[2][stat]).toBeGreaterThan(
        STAT_CARRIER_REWARDS_BY_ZONE[1][stat]
      );
      expect(STAT_CARRIER_REWARDS_BY_ZONE[3][stat]).toBeGreaterThan(
        STAT_CARRIER_REWARDS_BY_ZONE[2][stat]
      );
      expect(STAT_CARRIER_REWARDS_BY_ZONE[4][stat]).toBeGreaterThan(
        STAT_CARRIER_REWARDS_BY_ZONE[3][stat]
      );
    }
  });

  it('drops zero resources on death and grants permanent hp, regen, and speed bonuses to leader', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();
    const { leader, enemies } = state;

    const lootEvents: LootSpawnedEvent[] = [];
    const statEvents: LeaderStatGainedEvent[] = [];
    sim.events.on('loot:spawned', (e) => lootEvents.push(e));
    sim.events.on('leader:statGained', (e) => statEvents.push(e));

    const hpCarrier = createEnemyState('hp_z1', 'wild_boar', leader.x + 60, leader.y, 'hp');
    const regenCarrier = createEnemyState(
      'regen_z2',
      'swamp_bear',
      leader.x + 65,
      leader.y,
      'regen'
    );
    const speedCarrier = createEnemyState(
      'speed_z3',
      'canyon_puma',
      leader.x - 65,
      leader.y,
      'speed'
    );

    // One-shot HP so first step kills them cleanly
    hpCarrier.hp = 1;
    regenCarrier.hp = 1;
    speedCarrier.hp = 1;
    hpCarrier.patrolWaitTimer = 20;
    regenCarrier.patrolWaitTimer = 20;
    speedCarrier.patrolWaitTimer = 20;
    enemies.push(hpCarrier, regenCarrier, speedCarrier);

    for (let i = 0; i < 60; i++) {
      sim.step(FIXED_DT);
      if (statEvents.length === 3) {
        break;
      }
    }

    expect(lootEvents).toHaveLength(0);
    expect(state.lootDrops).toHaveLength(0);
    expect(statEvents).toHaveLength(3);

    expect(state.leaderStatBonuses.hp).toBe(STAT_CARRIER_REWARDS_BY_ZONE[1].hp);
    expect(state.leaderStatBonuses.regen).toBe(STAT_CARRIER_REWARDS_BY_ZONE[2].regen);
    expect(state.leaderStatBonuses.speed).toBe(STAT_CARRIER_REWARDS_BY_ZONE[3].speed);

    expect(leader.maxHp).toBe(LEADER_BASE_HP + STAT_CARRIER_REWARDS_BY_ZONE[1].hp);
    expect(leader.hpRegen).toBeCloseTo(
      LEADER_BASE_HP_REGEN + STAT_CARRIER_REWARDS_BY_ZONE[2].regen,
      4
    );
    expect(leader.speed).toBeCloseTo(
      LEADER_BASE_SPEED + STAT_CARRIER_REWARDS_BY_ZONE[3].speed,
      4
    );
  });

  it('persists decimal leaderStatBonuses via LocalSaveManager and defaults legacy saves to zero', () => {
    const storage = createMemoryStorage();
    const saveManager = new LocalSaveManager('test_stat_carrier_save', storage);

    const simA = new Simulation({ enemies: [] });
    const stateA = simA.getState();
    const carrier = createEnemyState('regen_z4', 'white_wolf', stateA.leader.x + 50, stateA.leader.y, 'regen');
    carrier.hp = 1;
    carrier.patrolWaitTimer = 20;
    stateA.enemies.push(carrier);
    const speedCarrier = createEnemyState('speed_z1', 'bandit_rookie', stateA.leader.x + 55, stateA.leader.y, 'speed');
    speedCarrier.hp = 1;
    speedCarrier.patrolWaitTimer = 20;
    stateA.enemies.push(speedCarrier);

    for (let i = 0; i < 60; i++) {
      simA.step(FIXED_DT);
      if (stateA.leaderStatBonuses.regen > 0 && stateA.leaderStatBonuses.speed > 0) {
        break;
      }
    }
    saveManager.save(simA.exportSaveData());

    const simB = new Simulation({ enemies: [] });
    expect(saveManager.loadInto(simB)).toBe(true);
    expect(simB.getState().leaderStatBonuses.regen).toBeCloseTo(
      STAT_CARRIER_REWARDS_BY_ZONE[4].regen,
      4
    );
    expect(simB.getState().leaderStatBonuses.speed).toBeCloseTo(
      STAT_CARRIER_REWARDS_BY_ZONE[1].speed,
      4
    );
    expect(simB.getState().leader.hpRegen).toBeCloseTo(
      LEADER_BASE_HP_REGEN + STAT_CARRIER_REWARDS_BY_ZONE[4].regen,
      4
    );
    expect(simB.getState().leader.speed).toBeCloseTo(
      LEADER_BASE_SPEED + STAT_CARRIER_REWARDS_BY_ZONE[1].speed,
      4
    );

    // Legacy save without leaderStatBonuses safely defaults to zeros
    const legacySave = simA.exportSaveData();
    delete legacySave.leaderStatBonuses;
    const simC = new Simulation({ enemies: [] });
    simC.loadSaveData(legacySave);
    expect(simC.getState().leaderStatBonuses).toEqual({ hp: 0, regen: 0, speed: 0 });
  });

  it('attaches StatRewardBadgeSprite3D above hpBar on stat-carrier enemy visuals and disposes cleanly', () => {
    expect(formatStatRewardAmount(2)).toBe('+2');
    expect(formatStatRewardAmount(0.04)).toBe('+0.04');
    expect(formatStatRewardAmount(0.3)).toBe('+0.3');

    withStubDocument(() => {
      const assets = new AssetLibrary3D();
      try {
        const regular = assets.createEnemyVisual('wild_boar');
        expect(regular.statBadge).toBeNull();
        regular.hpBar.dispose();

        const stats: readonly LeaderBonusStatType[] = ['hp', 'regen', 'speed'];
        for (const stat of stats) {
          const reward = { stat, amount: STAT_CARRIER_REWARDS_BY_ZONE[2][stat] };
          const visual = assets.createEnemyVisual(
            'swamp_bear',
            reward,
            STAT_CARRIER_PROFILES[stat].visualScaleMultiplier
          );
          expect(visual.statBadge).not.toBeNull();
          if (visual.statBadge) {
            expect(visual.statBadge.sprite.position.y).toBeGreaterThan(
              visual.hpBar.sprite.position.y
            );
            visual.statBadge.dispose();
          }
          visual.hpBar.dispose();
        }
      } finally {
        assets.dispose();
      }
    });
  });

  it('animates hero-anchored stat gain popup with slide-up fade-in, 1.5s hold, and slide-up fade-out', () => {
    withStubDocument(() => {
      const assets = new AssetLibrary3D();
      const vfx = new VfxManager3D(assets);
      try {
        vfx.spawnStatGainText(100, -200, 'hp', 3);

        const popupSprite = vfx.group.children.find(
          (child): child is THREE.Sprite =>
            child instanceof THREE.Sprite && child.visible && child.renderOrder === 33
        );
        expect(popupSprite).toBeDefined();
        if (!popupSprite) return;

        const mat = popupSprite.material as THREE.SpriteMaterial;
        expect(mat.opacity).toBe(0);
        expect(popupSprite.position.x).toBeGreaterThan(toWorldX(100));
        expect(popupSprite.position.y).toBeLessThan(2.35);

        // Mid slide-up fade-in
        vfx.update(STAT_GAIN_IN_DURATION * 0.5, 100, -200);
        expect(mat.opacity).toBeGreaterThan(0);
        expect(mat.opacity).toBeLessThan(1);
        const fadeInY = popupSprite.position.y;
        expect(fadeInY).toBeLessThan(2.35);

        // Hold phase (stays visible and anchored to moving hero's right side)
        vfx.update(0.5 - STAT_GAIN_IN_DURATION * 0.5, 250, -50);
        expect(mat.opacity).toBe(1);
        expect(popupSprite.position.x).toBeGreaterThan(toWorldX(250));
        expect(popupSprite.position.z).toBeCloseTo(toWorldZ(-50), 4);
        expect(popupSprite.position.y).toBeCloseTo(2.35, 4);

        vfx.update(STAT_GAIN_HOLD_END - 0.6, 250, -50);
        expect(mat.opacity).toBe(1);
        expect(popupSprite.position.y).toBeCloseTo(2.35, 4);

        // Slide-up fade-out phase after 1.5s
        vfx.update(0.3, 250, -50);
        expect(mat.opacity).toBeGreaterThan(0);
        expect(mat.opacity).toBeLessThan(1);
        expect(popupSprite.position.y).toBeGreaterThan(2.35);

        // Completed & hidden
        vfx.update(STAT_GAIN_TOTAL_DURATION - 1.6, 250, -50);
        expect(popupSprite.visible).toBe(false);
      } finally {
        vfx.dispose();
        assets.dispose();
      }
    });
  });
});
