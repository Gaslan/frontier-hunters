import { describe, expect, it } from 'vitest';
import {
  ENEMIES,
  FIXED_DT,
  SPATIAL_CELL_SIZE,
  WEAPONS,
} from '../core/BalanceConfig';
import { createEnemyState, Simulation } from '../core/Simulation';
import { SpatialGrid } from '../core/SpatialGrid';
import type {
  EnemyState,
  SpatialItem,
  TargetDefeatedEvent,
  TargetHitEvent,
  WeaponAttackEvent,
} from '../core/types';

function createTestEnemy(
  id: string,
  x: number,
  y: number,
  hp: number = ENEMIES.bandit_rookie.maxHp
): EnemyState {
  const enemy = createEnemyState(id, 'bandit_rookie', x, y);
  enemy.hp = hp;
  enemy.maxHp = hp;
  return enemy;
}

describe('Combat & SpatialGrid (Faz 1)', () => {
  it('SpatialGrid returns only items within query radius and clears properly', () => {
    const grid = new SpatialGrid<SpatialItem>(SPATIAL_CELL_SIZE);
    const items: SpatialItem[] = [
      { id: 'center', x: 100, y: 100 },
      { id: 'inside_neighbor_cell', x: 170, y: 110 },
      { id: 'exact_boundary', x: 200, y: 100 },
      { id: 'just_outside', x: 201, y: 100 },
      { id: 'diagonal_outside', x: 180, y: 180 },
      { id: 'far_away', x: 900, y: 900 },
    ];

    for (const item of items) {
      grid.insert(item);
    }

    const found = grid.queryRadius(100, 100, 100).map((item) => item.id).sort();
    expect(found).toEqual(['center', 'exact_boundary', 'inside_neighbor_cell']);

    grid.clear();
    expect(grid.queryRadius(100, 100, 500)).toEqual([]);
  });

  it('triggers left hunting_knife and right hand_axe on independent cooldowns over 1.9s (114 steps)', () => {
    const sim = new Simulation({ enemies: [] });
    const { leader, enemies } = sim.getState();

    // Place a single target within both knife (76) and axe (84) ranges (leader is in camp so enemy stays put)
    const enemy = createTestEnemy('single_enemy', leader.x + 60, leader.y, 300);
    enemy.patrolWaitTimer = 10;
    enemies.push(enemy);

    const attacks: WeaponAttackEvent[] = [];
    const hits: TargetHitEvent[] = [];
    sim.events.on('weapon:attack', (e) => attacks.push(e));
    sim.events.on('target:hit', (e) => hits.push(e));

    for (let i = 0; i < 114; i++) {
      sim.step(FIXED_DT);
    }

    const knifeAttacks = attacks.filter(
      (a) => a.hand === 'left' && a.weaponId === 'hunting_knife'
    );
    const axeAttacks = attacks.filter(
      (a) => a.hand === 'right' && a.weaponId === 'hand_axe'
    );

    // Over 114 fixed steps (~1.9s) starting ready (cooldownRemaining = 0), before 4th knife hit triggers bleed:
    // Knife (0.65s): 0.00s, 0.65s, 1.30s -> 3 attacks
    // Axe (1.18s): 0.00s, 1.18s -> 2 attacks
    expect(knifeAttacks.length).toBe(3);
    expect(axeAttacks.length).toBe(2);

    const expectedDamage =
      knifeAttacks.length * WEAPONS.hunting_knife.damage +
      axeAttacks.length * WEAPONS.hand_axe.damage;
    const totalEventDamage = hits.reduce((sum, hit) => sum + hit.damage, 0);

    expect(totalEventDamage).toBe(expectedDamage);
    expect(enemy.hp).toBe(300 - expectedDamage);
  });

  it('hand_axe hits at most maxTargets (2) closest targets when 3 are in range', () => {
    const sim = new Simulation({ enemies: [] });
    const { leader, enemies } = sim.getState();

    // Put left hand (knife) on cooldown so we isolate right hand (hand_axe)
    leader.leftHand.cooldownRemaining = 5;

    const close1 = createTestEnemy('d_close1', leader.x + 50, leader.y, 100);
    const close2 = createTestEnemy('d_close2', leader.x, leader.y + 68, 100);
    const farInRange = createTestEnemy(
      'd_far',
      leader.x - (WEAPONS.hand_axe.range - 2),
      leader.y,
      100
    );
    close1.patrolWaitTimer = 10;
    close2.patrolWaitTimer = 10;
    farInRange.patrolWaitTimer = 10;
    enemies.push(farInRange, close2, close1);

    const attacks: WeaponAttackEvent[] = [];
    sim.events.on('weapon:attack', (e) => attacks.push(e));

    sim.step(FIXED_DT);

    expect(attacks).toHaveLength(1);
    expect(attacks[0].hand).toBe('right');
    expect(attacks[0].weaponId).toBe('hand_axe');
    expect(attacks[0].targetIds).toHaveLength(WEAPONS.hand_axe.maxTargets);
    expect(attacks[0].targetIds).toEqual(['d_close1', 'd_close2']);

    expect(close1.hp).toBe(100 - WEAPONS.hand_axe.damage);
    expect(close2.hp).toBe(100 - WEAPONS.hand_axe.damage);
    expect(farInRange.hp).toBe(100);
  });

  it('emits target:defeated and respawns enemy at full HP after respawnDelay', () => {
    const sim = new Simulation({ enemies: [] });
    const { leader, enemies } = sim.getState();

    // Low HP enemy killed by the very first knife attack
    const enemy = createTestEnemy('fragile', leader.x + 50, leader.y, 10);
    enemy.patrolWaitTimer = 10;
    enemies.push(enemy);

    const defeated: TargetDefeatedEvent[] = [];
    sim.events.on('target:defeated', (e) => defeated.push(e));

    sim.step(FIXED_DT);

    expect(defeated).toHaveLength(1);
    expect(defeated[0].targetId).toBe('fragile');
    expect(enemy.hp).toBe(0);
    expect(enemy.aiState).toBe('DEAD');
    expect(enemy.respawnTimer).toBe(ENEMIES.bandit_rookie.respawnDelay);

    // Move leader far away so respawned enemy stays full HP
    sim.setInput({ moveX: -1, moveY: 0 });
    const stepsForRespawn = Math.ceil(ENEMIES.bandit_rookie.respawnDelay / FIXED_DT);
    for (let i = 0; i < stepsForRespawn; i++) {
      sim.step(FIXED_DT);
    }

    expect(enemy.respawnTimer).toBe(0);
    expect(enemy.aiState).toBe('PATROL');
    expect(enemy.hp).toBe(enemy.maxHp);
  });
});
