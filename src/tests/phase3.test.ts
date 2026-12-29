import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  LEADER_BASE_CARGO_CAPACITY,
  LEADER_BASE_HP,
  LEADER_BASE_PICKUP_RADIUS,
  LEADER_BASE_SPEED,
  UPGRADES,
  WEAPONS,
} from '../core/BalanceConfig';
import {
  getEffectiveWeaponDamage,
  getUpgradeCost,
} from '../core/EconomySystem';
import { createEnemyState, Simulation } from '../core/Simulation';
import type { TargetHitEvent, UpgradePurchasedEvent } from '../core/types';

describe('Phase 3 — Camp Upgrades, Exponential Costs, and Save Serialization', () => {
  it('computes exponential upgrade costs accurately across levels', () => {
    const hpCfg = UPGRADES.leader_hp;
    expect(getUpgradeCost('leader_hp', 0)).toBe(hpCfg.baseCost);
    expect(getUpgradeCost('leader_hp', 1)).toBe(
      Math.floor(hpCfg.baseCost * Math.pow(hpCfg.costMultiplier, 1))
    );
    expect(getUpgradeCost('leader_hp', 5)).toBe(
      Math.floor(hpCfg.baseCost * Math.pow(hpCfg.costMultiplier, 5))
    );
    expect(getUpgradeCost('leader_hp', 5)).toBeGreaterThan(
      getUpgradeCost('leader_hp', 1)
    );

    const kennelCfg = UPGRADES.kennel_level;
    expect(getUpgradeCost('kennel_level', 0)).toBe(kennelCfg.baseCost);
    expect(getUpgradeCost('kennel_level', 4)).toBe(
      Math.floor(kennelCfg.baseCost * Math.pow(kennelCfg.costMultiplier, 4))
    );
  });

  it('deducts resources, increments level, updates derived stats & weapon damage, and rejects unaffordable purchases', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();

    // Insufficient resources initially
    expect(sim.purchaseUpgrade('leader_hp')).toBe(false);
    expect(state.upgrades.leader_hp).toBe(0);

    // Fund bank with enough gold, iron, leather
    state.bank.gold = 50;
    state.bank.iron = 40;
    state.bank.leather = 20;

    const purchasedEvents: UpgradePurchasedEvent[] = [];
    sim.events.on('upgrade:purchased', (e) => purchasedEvents.push(e));

    // Purchase leader_hp (cost 8 gold)
    const hpCost0 = getUpgradeCost('leader_hp', 0);
    expect(sim.purchaseUpgrade('leader_hp')).toBe(true);
    expect(state.upgrades.leader_hp).toBe(1);
    expect(state.bank.gold).toBe(50 - hpCost0);
    expect(state.leader.maxHp).toBe(
      LEADER_BASE_HP + UPGRADES.leader_hp.effectPerLevel
    );

    // Purchase cargo_capacity (cost 6 gold)
    const cargoCost0 = getUpgradeCost('cargo_capacity', 0);
    expect(sim.purchaseUpgrade('cargo_capacity')).toBe(true);
    expect(state.upgrades.cargo_capacity).toBe(1);
    expect(state.bank.gold).toBe(50 - hpCost0 - cargoCost0);
    expect(state.cargo.maxCapacity).toBe(
      LEADER_BASE_CARGO_CAPACITY + UPGRADES.cargo_capacity.effectPerLevel
    );

    // Purchase leader_speed & kennel_level
    expect(sim.purchaseUpgrade('leader_speed')).toBe(true);
    expect(state.leader.speed).toBe(
      LEADER_BASE_SPEED + UPGRADES.leader_speed.effectPerLevel
    );
    expect(sim.purchaseUpgrade('kennel_level')).toBe(true);
    expect(state.leader.pickupRadius).toBe(
      LEADER_BASE_PICKUP_RADIUS + UPGRADES.kennel_level.effectPerLevel
    );

    // Purchase weapon_hunting_knife twice and verify combat damage uses upgraded value
    expect(sim.purchaseUpgrade('weapon_hunting_knife')).toBe(true);
    expect(sim.purchaseUpgrade('weapon_hunting_knife')).toBe(true);
    const expectedKnifeDmg =
      WEAPONS.hunting_knife.damage +
      2 * UPGRADES.weapon_hunting_knife.effectPerLevel;
    expect(getEffectiveWeaponDamage('hunting_knife', state.upgrades)).toBe(
      expectedKnifeDmg
    );

    // Verify CombatSystem applies upgraded damage to an enemy
    const hits: TargetHitEvent[] = [];
    sim.events.on('target:hit', (e) => hits.push(e));

    state.leader.rightHand.cooldownRemaining = 999; // isolate left hand (hunting_knife)
    const target = createEnemyState(
      'dummy_boar',
      'wild_boar',
      state.leader.x + 50,
      state.leader.y
    );
    target.patrolWaitTimer = 10;
    state.enemies.push(target);

    sim.step(FIXED_DT);
    expect(hits).toHaveLength(1);
    expect(hits[0].damage).toBe(expectedKnifeDmg);

    // Verify events were emitted for all 6 successful purchases
    expect(purchasedEvents).toHaveLength(6);
    expect(purchasedEvents[0]).toEqual({
      upgradeId: 'leader_hp',
      newLevel: 1,
      cost: hpCost0,
      resourceType: 'gold',
    });

    // Deplete iron and ensure purchase returns false
    state.bank.iron = 0;
    expect(sim.purchaseUpgrade('weapon_hand_axe')).toBe(false);
    expect(state.upgrades.weapon_hand_axe).toBe(0);
  });

  it('exports and restores full bank resources, upgrade levels, and derived stats cleanly', () => {
    const simA = new Simulation({ enemies: [] });
    const stateA = simA.getState();

    stateA.bank.gold = 120;
    stateA.bank.iron = 85;
    stateA.bank.leather = 45;

    expect(simA.purchaseUpgrade('leader_hp')).toBe(true);
    expect(simA.purchaseUpgrade('leader_hp')).toBe(true);
    expect(simA.purchaseUpgrade('cargo_capacity')).toBe(true);
    expect(simA.purchaseUpgrade('weapon_hand_axe')).toBe(true);
    expect(simA.purchaseUpgrade('kennel_level')).toBe(true);

    const exported = simA.exportSaveData();

    // Load into a completely fresh Simulation instance
    const simB = new Simulation({ enemies: [] });
    simB.loadSaveData(exported);
    const stateB = simB.getState();

    expect(stateB.bank).toEqual(stateA.bank);
    expect(stateB.upgrades).toEqual(stateA.upgrades);
    expect(stateB.leader.maxHp).toBe(stateA.leader.maxHp);
    expect(stateB.leader.speed).toBe(stateA.leader.speed);
    expect(stateB.leader.pickupRadius).toBe(stateA.leader.pickupRadius);
    expect(stateB.cargo.maxCapacity).toBe(stateA.cargo.maxCapacity);
    expect(getEffectiveWeaponDamage('hand_axe', stateB.upgrades)).toBe(
      getEffectiveWeaponDamage('hand_axe', stateA.upgrades)
    );
  });
});
