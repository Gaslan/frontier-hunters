import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  FOG_GRID_SIZE,
  WAYPOINT_CLEAR_DISTANCE,
} from '../core/BalanceConfig';
import { FogOfWar, decodeBase64 } from '../core/FogOfWar';
import { Simulation } from '../core/Simulation';
import type { SaveData } from '../core/types';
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

describe('V2.2 — FogOfWar, 512-byte persistence, and Waypoint system', () => {
  it('1. reveals camp initially, opens distant cells on move, and skips redundant same-cell updates', () => {
    const sim = new Simulation({ enemies: [], obstacles: [] });
    const fog = sim.getFogOfWar();
    const state = sim.getState();

    // Camp (0, 0) and 4 road entrances start explored; distant (2000, 2000) starts hidden
    expect(fog.isExplored(0, 0)).toBe(true);
    expect(fog.isExplored(0, -450)).toBe(true);
    expect(fog.isExplored(450, 0)).toBe(true);
    expect(fog.isExplored(-450, 0)).toBe(true);
    expect(fog.isExplored(0, 450)).toBe(true);
    expect(fog.isExplored(2000, 2000)).toBe(false);

    const versionBefore = state.fogVersion;
    const fogEvents: number[] = [];
    sim.events.on('fog:updated', (ev) => {
      fogEvents.push(ev.version);
    });

    // Moving leader to (2000, 2000) reveals that area and increments fogVersion
    state.leader.x = 2000;
    state.leader.y = 2000;
    sim.step(FIXED_DT);

    expect(fog.isExplored(2000, 2000)).toBe(true);
    expect(state.fogVersion).toBeGreaterThan(versionBefore);
    expect(fogEvents.length).toBe(1);

    // Moving 10 px inside the same 100 px cell (2000..2099) returns false and skips work
    const versionAfterMove = state.fogVersion;
    expect(fog.updateForPosition(2010, 2010)).toBe(false);
    expect(state.fogVersion).toBe(versionAfterMove);
    expect(fogEvents.length).toBe(1);
  });

  it('2. bit-packs 64x64 grid into exactly 512 bytes Base64 and round-trips through Simulation and LocalSaveManager', () => {
    const simA = new Simulation({ enemies: [], obstacles: [] });
    const fogA = simA.getFogOfWar();

    // Reveal a couple of distinct far regions
    expect(fogA.revealCircle(1850, -1450, 450)).toBe(true);
    expect(fogA.revealCircle(-2150, 1250, 350)).toBe(true);

    const serialized = fogA.serialize();
    const rawBytes = decodeBase64(serialized);
    expect(rawBytes).not.toBeNull();
    expect(rawBytes?.byteLength).toBe((FOG_GRID_SIZE * FOG_GRID_SIZE) / 8);
    expect(rawBytes?.byteLength).toBe(512);

    // Direct Simulation exportSaveData -> loadSaveData
    const exported = simA.exportSaveData();
    expect(exported.fogOfWarBase64).toBe(serialized);

    const simB = new Simulation({ enemies: [], obstacles: [] });
    simB.loadSaveData(exported);
    const gridA = fogA.getGrid();
    const gridB = simB.getFogOfWar().getGrid();
    expect(gridB.length).toBe(gridA.length);
    for (let i = 0; i < gridA.length; i++) {
      expect(gridB[i]).toBe(gridA[i]);
    }

    // Also verify LocalSaveManager JSON persistence preserves fogOfWarBase64
    const storage = createMemoryStorage();
    const saveManager = new LocalSaveManager('test_v2_2_save', storage);
    saveManager.save(exported);

    const simC = new Simulation({ enemies: [], obstacles: [] });
    expect(saveManager.loadInto(simC)).toBe(true);
    const gridC = simC.getFogOfWar().getGrid();
    for (let i = 0; i < gridA.length; i++) {
      expect(gridC[i]).toBe(gridA[i]);
    }
  });

  it('3. handles legacy SaveData without fogOfWarBase64 and malformed fog data gracefully', () => {
    const legacySave: SaveData = {
      version: 1,
      bank: { leather: 10, iron: 20, gold: 30 },
      upgrades: {},
    };

    const sim = new Simulation({ enemies: [], obstacles: [] });
    expect(() => sim.loadSaveData(legacySave)).not.toThrow();

    const fog = sim.getFogOfWar();
    expect(fog.isExplored(0, 0)).toBe(true);
    expect(fog.isExplored(2000, 2000)).toBe(false);

    // Corrupt Base64 string must fall back cleanly to initial camp reveal
    const corruptSave: SaveData = {
      version: 1,
      bank: { leather: 0, iron: 0, gold: 0 },
      upgrades: {},
      fogOfWarBase64: '!!!invalid-base64!!!',
    };
    const standaloneFog = new FogOfWar();
    expect(standaloneFog.deserialize('!!!invalid-base64!!!')).toBe(false);
    expect(standaloneFog.isExplored(0, 0)).toBe(true);
    expect(standaloneFog.isExplored(2000, 2000)).toBe(false);

    expect(() => sim.loadSaveData(corruptSave)).not.toThrow();
    expect(fog.isExplored(0, 0)).toBe(true);
    expect(fog.isExplored(2000, 2000)).toBe(false);
  });

  it('4. clears waypoint automatically within WAYPOINT_CLEAR_DISTANCE and emits waypoint:changed', () => {
    const sim = new Simulation({ enemies: [], obstacles: [], gates: [] });
    const events: Array<{ x: number; y: number } | null> = [];
    sim.events.on('waypoint:changed', (ev) => {
      events.push(ev.waypoint);
    });

    sim.setWaypoint({ x: 300, y: 0 });
    expect(sim.getState().waypoint).toEqual({ x: 300, y: 0 });
    expect(events).toEqual([{ x: 300, y: 0 }]);

    // Walk east toward (300, 0) until leader crosses into WAYPOINT_CLEAR_DISTANCE
    sim.setInput({ moveX: 1, moveY: 0 });
    for (let i = 0; i < 60 * 4; i++) {
      sim.step(FIXED_DT);
      if (sim.getState().waypoint === null) {
        break;
      }
    }

    expect(sim.getState().waypoint).toBeNull();
    expect(events[events.length - 1]).toBeNull();
    expect(
      Math.hypot(sim.getState().leader.x - 300, sim.getState().leader.y)
    ).toBeLessThanOrEqual(WAYPOINT_CLEAR_DISTANCE + 2);
  });

  it('reveals surrounding fog when unlocking a zone gate', () => {
    const sim = new Simulation({ enemies: [] });
    const state = sim.getState();

    // Ensure cell further past east gate (500, 0) is unexplored before unlocking
    expect(sim.getFogOfWar().isExplored(900, 0)).toBe(false);

    state.defeatedBosses.push('boss_redback');
    state.bank.leather = 1000;
    state.bank.iron = 1000;
    state.bank.gold = 1000;
    const eastGate = state.gates.find((g) => g.zoneToUnlock === 2)!;
    state.leader.x = eastGate.x - 100;
    state.leader.y = eastGate.y;

    const versionBefore = state.fogVersion;
    expect(sim.unlockZoneGate(2)).toBe(true);
    expect(sim.getFogOfWar().isExplored(900, 0)).toBe(true);
    expect(state.fogVersion).toBeGreaterThan(versionBefore);
  });
});
