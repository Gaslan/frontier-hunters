import {
  AUTOSAVE_INTERVAL_MS,
  BOSS_IDS,
  COMPANION_IDS,
  INITIAL_UNLOCKED_WEAPONS,
  LEADER_MAX_COMPANION_SLOTS,
  LEADER_UNIT_ID,
  LEADER_ZONE3_COMPANION_SLOTS,
  SAVE_VERSION,
  SQUAD_MEMBER_IDS,
  UPGRADE_IDS,
  WEAPON_IDS,
  ZONE_IDS,
} from '../core/BalanceConfig';
import {
  createInitialUpgrades,
  getUnitMaxCompanionSlots,
} from '../core/EconomySystem';
import type { Simulation } from '../core/Simulation';
import type {
  CompanionId,
  EnemyTypeId,
  LeaderStatBonuses,
  ResourceBundle,
  SaveData,
  SquadMemberId,
  UnitLoadout,
  UpgradeLevels,
  WeaponId,
  ZoneId,
} from '../core/types';

export const LOCAL_SAVE_KEY = 'frontier_hunters_save_v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readSafeNonNegInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function readSafeNonNegFloat(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(value * 1000) / 1000;
}

function isCompanionId(value: unknown): value is CompanionId {
  return (
    typeof value === 'string' &&
    COMPANION_IDS.includes(value as CompanionId)
  );
}

function isSquadMemberId(value: unknown): value is SquadMemberId {
  return (
    typeof value === 'string' &&
    SQUAD_MEMBER_IDS.includes(value as SquadMemberId)
  );
}

function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === 'string' && WEAPON_IDS.includes(value as WeaponId);
}

function isWeaponOrNull(value: unknown): value is WeaponId | null {
  return value === null || isWeaponId(value);
}

function parseSaveData(raw: unknown): SaveData | null {
  if (!isRecord(raw)) {
    return null;
  }

  const version = raw['version'];
  if (typeof version !== 'number' || !Number.isFinite(version) || version < 1) {
    return null;
  }

  const rawBank = raw['bank'];
  if (!isRecord(rawBank)) {
    return null;
  }

  const bank: ResourceBundle = {
    leather: readSafeNonNegInt(rawBank['leather']),
    iron: readSafeNonNegInt(rawBank['iron']),
    gold: readSafeNonNegInt(rawBank['gold']),
  };

  const rawUpgrades = raw['upgrades'];
  const upgrades: UpgradeLevels = createInitialUpgrades();
  if (isRecord(rawUpgrades)) {
    for (let i = 0; i < UPGRADE_IDS.length; i++) {
      const id = UPGRADE_IDS[i];
      upgrades[id] = readSafeNonNegInt(rawUpgrades[id]);
    }
  }

  const rawUnlocked = raw['unlockedCompanions'];
  const unlockedCompanions: CompanionId[] = [];
  if (Array.isArray(rawUnlocked)) {
    for (let i = 0; i < rawUnlocked.length; i++) {
      const item = rawUnlocked[i];
      if (isCompanionId(item) && !unlockedCompanions.includes(item)) {
        unlockedCompanions.push(item);
      }
    }
  }

  const rawEquipped = raw['equippedCompanionId'];
  const equippedCompanionId: CompanionId | null =
    isCompanionId(rawEquipped) && unlockedCompanions.includes(rawEquipped)
      ? rawEquipped
      : null;

  const rawUnlockedSquad = raw['unlockedSquadIds'];
  const unlockedSquadIds: SquadMemberId[] = [];
  if (Array.isArray(rawUnlockedSquad)) {
    for (let i = 0; i < rawUnlockedSquad.length; i++) {
      const item = rawUnlockedSquad[i];
      if (isSquadMemberId(item) && !unlockedSquadIds.includes(item)) {
        unlockedSquadIds.push(item);
      }
    }
  }

  const rawUnlockedZones = raw['unlockedZones'];
  const unlockedZones: ZoneId[] = [1];
  if (Array.isArray(rawUnlockedZones)) {
    for (let i = 0; i < rawUnlockedZones.length; i++) {
      const item = rawUnlockedZones[i];
      if (
        typeof item === 'number' &&
        ZONE_IDS.includes(item as ZoneId) &&
        !unlockedZones.includes(item as ZoneId)
      ) {
        unlockedZones.push(item as ZoneId);
      }
    }
  }
  unlockedZones.sort((a, b) => a - b);

  const rawDefeatedBosses = raw['defeatedBosses'];
  const defeatedBosses: EnemyTypeId[] = [];
  if (Array.isArray(rawDefeatedBosses)) {
    for (let i = 0; i < rawDefeatedBosses.length; i++) {
      const item = rawDefeatedBosses[i];
      if (
        typeof item === 'string' &&
        BOSS_IDS.includes(item as EnemyTypeId) &&
        !defeatedBosses.includes(item as EnemyTypeId)
      ) {
        defeatedBosses.push(item as EnemyTypeId);
      }
    }
  }

  const leaderMaxSlots = unlockedZones.includes(3)
    ? LEADER_ZONE3_COMPANION_SLOTS
    : LEADER_MAX_COMPANION_SLOTS;

  const validUnitIds = new Set<string>([LEADER_UNIT_ID, ...unlockedSquadIds]);
  const rawUnitCompanions = raw['unitCompanions'];
  let unitCompanions: Record<string, CompanionId[]> | undefined;
  if (isRecord(rawUnitCompanions)) {
    unitCompanions = {};
    const keys = Object.keys(rawUnitCompanions);
    for (let i = 0; i < keys.length; i++) {
      const unitId = keys[i];
      if (!validUnitIds.has(unitId)) {
        continue;
      }
      const rawList = rawUnitCompanions[unitId];
      if (!Array.isArray(rawList)) {
        continue;
      }
      const maxSlots =
        unitId === LEADER_UNIT_ID
          ? leaderMaxSlots
          : getUnitMaxCompanionSlots(unitId);
      const list: CompanionId[] = [];
      for (let j = 0; j < rawList.length && list.length < maxSlots; j++) {
        const item = rawList[j];
        if (
          isCompanionId(item) &&
          unlockedCompanions.includes(item) &&
          !list.includes(item)
        ) {
          list.push(item);
        }
      }
      unitCompanions[unitId] = list;
    }
  }

  const unlockedWeapons: WeaponId[] = [...INITIAL_UNLOCKED_WEAPONS];
  const rawUnlockedWeapons = raw['unlockedWeapons'];
  if (Array.isArray(rawUnlockedWeapons)) {
    for (let i = 0; i < rawUnlockedWeapons.length; i++) {
      const item = rawUnlockedWeapons[i];
      if (isWeaponId(item) && !unlockedWeapons.includes(item)) {
        unlockedWeapons.push(item);
      }
    }
  }

  let unitLoadouts: Record<string, UnitLoadout> | undefined;
  const rawUnitLoadouts = raw['unitLoadouts'];
  if (isRecord(rawUnitLoadouts)) {
    unitLoadouts = {};
    const keys = Object.keys(rawUnitLoadouts);
    for (let i = 0; i < keys.length; i++) {
      const unitId = keys[i];
      if (!validUnitIds.has(unitId)) {
        continue;
      }
      const rawLoadout = rawUnitLoadouts[unitId];
      if (
        isRecord(rawLoadout) &&
        isWeaponOrNull(rawLoadout['left']) &&
        isWeaponOrNull(rawLoadout['right'])
      ) {
        unitLoadouts[unitId] = {
          left: rawLoadout['left'],
          right: rawLoadout['right'],
        };
      }
    }
  }

  let leaderStatBonuses: Partial<LeaderStatBonuses> | undefined;
  const rawBonuses = raw['leaderStatBonuses'];
  if (isRecord(rawBonuses)) {
    leaderStatBonuses = {
      hp: readSafeNonNegFloat(rawBonuses['hp']),
      regen: readSafeNonNegFloat(rawBonuses['regen']),
      speed: readSafeNonNegFloat(rawBonuses['speed']),
    };
  }

  const rawFog = raw['fogOfWarBase64'];
  const fogOfWarBase64 =
    typeof rawFog === 'string' && rawFog.length > 0 ? rawFog : undefined;

  return {
    version: Math.min(Math.floor(version), SAVE_VERSION),
    bank,
    upgrades,
    unlockedCompanions,
    equippedCompanionId,
    unlockedSquadIds,
    unlockedZones,
    defeatedBosses,
    unlockedWeapons,
    ...(unitCompanions !== undefined ? { unitCompanions } : {}),
    ...(unitLoadouts !== undefined ? { unitLoadouts } : {}),
    ...(leaderStatBonuses !== undefined ? { leaderStatBonuses } : {}),
    ...(fogOfWarBase64 !== undefined ? { fogOfWarBase64 } : {}),
  };
}

export class LocalSaveManager {
  private readonly storageKey: string;
  private readonly storage: StorageLike | null;
  private unsubscribers: (() => void)[] = [];
  private intervalId: number | null = null;

  constructor(storageKey = LOCAL_SAVE_KEY, storage?: StorageLike | null) {
    this.storageKey = storageKey;
    this.storage = storage === undefined ? getDefaultStorage() : storage;
  }

  public load(): SaveData | null {
    if (!this.storage) {
      return null;
    }
    try {
      const serialized = this.storage.getItem(this.storageKey);
      if (!serialized) {
        return null;
      }
      const parsed: unknown = JSON.parse(serialized);
      return parseSaveData(parsed);
    } catch {
      return null;
    }
  }

  public save(data: SaveData): void {
    if (!this.storage) {
      return;
    }
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(data));
    } catch {
      // Ignore storage quota or private-mode errors gracefully.
    }
  }

  public clear(): void {
    if (!this.storage) {
      return;
    }
    try {
      this.storage.removeItem(this.storageKey);
    } catch {
      // Ignore storage restrictions or private-mode errors gracefully.
    }
  }

  public loadInto(simulation: Simulation): boolean {
    const saved = this.load();
    if (!saved) {
      return false;
    }
    simulation.loadSaveData(saved);
    return true;
  }

  public attach(simulation: Simulation): () => void {
    this.detach();

    const persist = (): void => {
      this.save(simulation.exportSaveData());
    };

    this.unsubscribers.push(
      simulation.events.on('camp:delivered', persist),
      simulation.events.on('upgrade:purchased', persist),
      simulation.events.on('companion:unlocked', persist),
      simulation.events.on('companion:equipped', persist),
      simulation.events.on('companion:unequipped', persist),
      simulation.events.on('squad:recruited', persist),
      simulation.events.on('zone:unlocked', persist),
      simulation.events.on('weapon:unlocked', persist),
      simulation.events.on('unit:loadoutChanged', persist),
      simulation.events.on('leader:statGained', persist),
      simulation.events.on('target:defeated', (event) => {
        if (BOSS_IDS.includes(event.targetId as EnemyTypeId)) {
          persist();
        }
      })
    );

    this.intervalId = window.setInterval(persist, AUTOSAVE_INTERVAL_MS);

    return () => {
      this.detach();
    };
  }

  public detach(): void {
    for (let i = 0; i < this.unsubscribers.length; i++) {
      this.unsubscribers[i]();
    }
    this.unsubscribers.length = 0;

    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }
}
