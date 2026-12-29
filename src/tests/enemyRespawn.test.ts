import { describe, expect, it } from 'vitest';
import { ENEMIES, FIXED_DT, ZONE_IDS } from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import type { EnemyRespawnedEvent, EnemyTypeId } from '../core/types';
import { CHARACTER_VISUAL_SCALE } from '../render/ModelRegistry';
import {
  AssetLibrary3D,
  ENEMY_VISUAL_SCALE,
  RespawnTimerSprite3D,
} from '../render/ProceduralAssets3D';
import { FOG_PLANE_Y } from '../render/RenderConstants';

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

describe('Enemy Density, Respawn Delay & Respawn Countdown Sprite', () => {
  it('spawns 36 enemies total (8 regular + 1 boss per zone) with longer respawn delays', () => {
    const sim = new Simulation();
    const { enemies } = sim.getState();

    expect(enemies).toHaveLength(36);

    for (const zoneId of ZONE_IDS) {
      const zoneEnemies = enemies.filter((e) => e.zoneId === zoneId);
      const regulars = zoneEnemies.filter((e) => !e.isBoss);
      const bosses = zoneEnemies.filter((e) => e.isBoss);

      expect(regulars).toHaveLength(8);
      expect(bosses).toHaveLength(1);
    }

    for (const cfg of Object.values(ENEMIES)) {
      if (cfg.isBoss) {
        expect(cfg.respawnDelay).toBeGreaterThanOrEqual(60);
      } else {
        expect(cfg.respawnDelay).toBeGreaterThanOrEqual(18);
      }
    }
  });

  it('ticks respawnTimer down, respawns enemy at (spawnX, spawnY), and emits enemy:respawned', () => {
    const sim = new Simulation({ enemies: [] });
    const { leader, enemies } = sim.getState();

    const spawnX = 300;
    const spawnY = -400;
    const enemy = createEnemyState('chaser_boar', 'wild_boar', spawnX, spawnY);
    // Simulate enemy having chased far away from its spawn point before dying
    enemy.x = leader.x + 50;
    enemy.y = leader.y;
    enemy.hp = 10;
    enemy.maxHp = 10;
    enemy.patrolWaitTimer = 20;
    enemies.push(enemy);

    const respawnEvents: EnemyRespawnedEvent[] = [];
    sim.events.on('enemy:respawned', (e) => respawnEvents.push(e));

    // Kill enemy on first step
    sim.step(FIXED_DT);
    expect(enemy.aiState).toBe('DEAD');
    expect(enemy.hp).toBe(0);
    expect(enemy.respawnTimer).toBe(ENEMIES.wild_boar.respawnDelay);
    expect(respawnEvents).toHaveLength(0);

    // Move leader away so the enemy remains untouched upon respawn
    leader.x = -1200;
    leader.y = -1200;

    // Advance halfway through respawn delay
    const halfSteps = Math.floor((ENEMIES.wild_boar.respawnDelay * 0.5) / FIXED_DT);
    for (let i = 0; i < halfSteps; i++) {
      sim.step(FIXED_DT);
    }
    expect(enemy.aiState).toBe('DEAD');
    expect(enemy.respawnTimer).toBeGreaterThan(0);
    expect(enemy.respawnTimer).toBeLessThan(ENEMIES.wild_boar.respawnDelay);
    expect(respawnEvents).toHaveLength(0);

    // Finish remaining respawn time
    const remainingSteps =
      Math.ceil(ENEMIES.wild_boar.respawnDelay / FIXED_DT) - halfSteps + 1;
    for (let i = 0; i < remainingSteps; i++) {
      sim.step(FIXED_DT);
    }

    expect(enemy.aiState).toBe('PATROL');
    expect(enemy.respawnTimer).toBe(0);
    expect(enemy.hp).toBe(enemy.maxHp);
    expect(enemy.x).toBe(spawnX);
    expect(enemy.y).toBe(spawnY);
    expect(respawnEvents).toEqual([
      {
        enemyId: 'chaser_boar',
        typeId: 'wild_boar',
        x: spawnX,
        y: spawnY,
        isBoss: false,
      },
    ]);
  });

  it('constructs, updates across normal/urgent/boss states, and disposes RespawnTimerSprite3D cleanly', () => {
    withStubDocument(() => {
      const badge = new RespawnTimerSprite3D();
      expect(badge.sprite.renderOrder).toBe(21);

      // Normal regular countdown
      badge.update(14.2, 18, false);
      // Redundant call with same quantized state should not throw
      badge.update(14.2, 18, false);
      // Urgent regular countdown (<= 3s)
      badge.update(2.4, 18, false);
      // Boss countdown normal & urgent
      badge.update(45, 60, true);
      badge.update(1.2, 60, true);

      badge.dispose();
    });
  });

  it('scales all enemy visuals proportionally to CHARACTER_VISUAL_SCALE below FOG_PLANE_Y', () => {
    expect(ENEMY_VISUAL_SCALE).toBe(CHARACTER_VISUAL_SCALE);

    withStubDocument(() => {
      const assets = new AssetLibrary3D();
      try {
        const typeIds = Object.keys(ENEMIES) as EnemyTypeId[];
        const heights: Partial<Record<EnemyTypeId, number>> = {};

        for (const typeId of typeIds) {
          const visual = assets.createEnemyVisual(typeId);
          heights[typeId] = visual.bodyHeight;

          expect(visual.baseScale).toBeGreaterThanOrEqual(CHARACTER_VISUAL_SCALE * 0.9);
          expect(visual.bodyHeight).toBeLessThan(FOG_PLANE_Y);
          expect(visual.hpBar.sprite.position.y).toBeGreaterThan(visual.bodyHeight);
          expect(visual.hpBar.sprite.position.y).toBeLessThanOrEqual(FOG_PLANE_Y);

          visual.hpBar.dispose();
        }

        expect(heights.boss_ironjaw as number).toBeGreaterThan(heights.poacher as number);
        expect(heights.boss_canyon_juggernaut as number).toBeGreaterThan(
          heights.shield_bandit as number
        );
        expect(heights.boss_frost_warlord as number).toBeGreaterThan(
          heights.northern_raider as number
        );
        expect(heights.boss_redback as number).toBeGreaterThan(
          heights.wild_boar as number
        );
      } finally {
        assets.dispose();
      }
    });
  });
});
