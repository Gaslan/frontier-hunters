import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/Simulation';
import { LocalSaveManager } from '../storage/LocalSaveManager';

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

describe('LocalSaveManager', () => {
  it('saves and restores progressed simulation state', () => {
    const storage = createMemoryStorage();
    const saveManager = new LocalSaveManager('test_save_key', storage);

    const progressedSim = new Simulation({ enemies: [] });
    const state = progressedSim.getState();
    state.bank.leather = 42;
    state.bank.iron = 17;
    state.bank.gold = 55;
    expect(progressedSim.purchaseUpgrade('leader_hp')).toBe(true);
    state.defeatedBosses.push('boss_redback');
    state.bank.leather = 500;
    state.bank.iron = 500;
    state.bank.gold = 500;
    const eastGate = state.gates.find((g) => g.zoneToUnlock === 2)!;
    state.leader.x = eastGate.x - 100;
    state.leader.y = eastGate.y;
    expect(progressedSim.unlockZoneGate(2)).toBe(true);

    const expectedBank = { ...state.bank };
    const expectedHpLevel = state.upgrades.leader_hp;
    const expectedZones = [...state.unlockedZones];

    saveManager.save(progressedSim.exportSaveData());

    const restoredSim = new Simulation({ enemies: [] });
    expect(saveManager.loadInto(restoredSim)).toBe(true);

    const restoredState = restoredSim.getState();
    expect(restoredState.bank).toEqual(expectedBank);
    expect(restoredState.upgrades.leader_hp).toBe(expectedHpLevel);
    expect(restoredState.unlockedZones).toEqual(expectedZones);
  });

  it('clears saved data so a fresh simulation stays at defaults', () => {
    const storage = createMemoryStorage();
    const saveManager = new LocalSaveManager('test_save_key', storage);

    const progressedSim = new Simulation({ enemies: [] });
    const state = progressedSim.getState();
    state.bank.leather = 25;
    state.bank.iron = 10;
    state.bank.gold = 30;
    expect(progressedSim.purchaseUpgrade('leader_hp')).toBe(true);
    state.unlockedZones.push(2);

    saveManager.save(progressedSim.exportSaveData());
    expect(saveManager.load()).not.toBeNull();

    saveManager.clear();
    expect(saveManager.load()).toBeNull();

    const freshSim = new Simulation({ enemies: [] });
    expect(saveManager.loadInto(freshSim)).toBe(false);

    const freshState = freshSim.getState();
    expect(freshState.bank).toEqual({ leather: 0, iron: 0, gold: 0 });
    expect(freshState.unlockedZones).toEqual([1]);
    expect(freshState.upgrades.leader_hp).toBe(0);
  });
});
