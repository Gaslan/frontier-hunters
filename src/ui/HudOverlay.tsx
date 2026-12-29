import { useCallback, useEffect, useRef, useState } from 'react';
import {
  COMPANION_IDS,
  COMPANIONS,
  ENEMIES,
  GATE_INTERACT_DISTANCE,
  HUD_UPDATE_INTERVAL_MS,
  SQUAD_MEMBERS,
  SQUAD_MEMBER_IDS,
  UPGRADE_IDS,
  UPGRADES,
  WEAPONS,
  WEAPON_IDS,
  ZONES,
} from '../core/BalanceConfig';
import { UPGRADE_WEAPON_MAP, getUpgradeCost } from '../core/EconomySystem';
import type { Simulation } from '../core/Simulation';
import type {
  CampStationId,
  CompanionId,
  EnemyTypeId,
  HandSlot,
  LeaderStatBonuses,
  ResourceBundle,
  SquadMemberId,
  UnitLoadout,
  UpgradeId,
  UpgradeLevels,
  WeaponId,
  ZoneGateState,
  ZoneId,
} from '../core/types';
import type { EffectsQuality, PendingVisualRewards } from '../render/ThreeApp';
import {
  AudioIcon,
  BackpackIcon,
  InventoryIcon,
  LockIcon,
  ResetIcon,
  ResourceIcon,
  SkullIcon,
  SparkBoltIcon,
} from './GameIcons';
import { CampUpgradeModal } from './modals/CampUpgradeModal';
import { MinimapWidget } from './MinimapWidget';

interface HudOverlayProps {
  simulation: Simulation;
  isMuted: boolean;
  onToggleMute: () => void;
  effectsQuality: EffectsQuality;
  onToggleEffectsQuality: () => void;
  onPausedChange?: (paused: boolean) => void;
  onResetProgress?: () => void;
  getPendingVisualRewards?: () => Readonly<PendingVisualRewards> | null;
}

const RESET_CONFIRM_TIMEOUT_MS = 3000;

interface HudSnapshot {
  leather: number;
  iron: number;
  gold: number;
  cargoLoad: number;
  cargoCapacity: number;
  inCamp: boolean;
  upgrades: UpgradeLevels;
  unlockedCompanions: CompanionId[];
  equippedCompanionId: CompanionId | null;
  unlockedSquadIds: SquadMemberId[];
  unitCompanions: Record<string, CompanionId[]>;
  unlockedWeapons: WeaponId[];
  unitLoadouts: Record<string, UnitLoadout>;
  currentZone: ZoneId;
  unlockedZones: ZoneId[];
  defeatedBosses: EnemyTypeId[];
  leaderMaxCompanionSlots: number;
  leaderStatBonuses: LeaderStatBonuses;
  nearbyLockedGate: ZoneGateState | null;
}

function readSnapshot(
  simulation: Simulation,
  getPendingVisualRewards?: () => Readonly<PendingVisualRewards> | null
): HudSnapshot {
  const state = simulation.getState();
  const pending = getPendingVisualRewards?.() ?? null;
  const unitCompanions: Record<string, CompanionId[]> = {};
  const unitIds = Object.keys(state.unitCompanions);
  for (let i = 0; i < unitIds.length; i++) {
    const unitId = unitIds[i];
    unitCompanions[unitId] = [...state.unitCompanions[unitId]];
  }

  const unitLoadouts: Record<string, UnitLoadout> = {};
  const loadoutIds = Object.keys(state.unitLoadouts);
  for (let i = 0; i < loadoutIds.length; i++) {
    const unitId = loadoutIds[i];
    const loadout = state.unitLoadouts[unitId];
    unitLoadouts[unitId] = { left: loadout.left, right: loadout.right };
  }

  let nearbyLockedGate: ZoneGateState | null = null;
  let nearestGateDist = GATE_INTERACT_DISTANCE;
  for (let i = 0; i < state.gates.length; i++) {
    const gate = state.gates[i];
    if (gate.isUnlocked) {
      continue;
    }
    const dist = Math.hypot(state.leader.x - gate.x, state.leader.y - gate.y);
    if (dist < nearestGateDist) {
      nearestGateDist = dist;
      nearbyLockedGate = {
        ...gate,
        cost: { ...gate.cost },
      };
    }
  }

  return {
    leather: state.bank.leather,
    iron: state.bank.iron,
    gold: state.bank.gold,
    cargoLoad: Math.max(0, state.cargo.currentLoad - (pending?.cargoLoad ?? 0)),
    cargoCapacity: state.cargo.maxCapacity,
    inCamp: state.isInCamp,
    upgrades: {
      leader_hp: state.upgrades.leader_hp,
      leader_regen: state.upgrades.leader_regen,
      leader_speed: state.upgrades.leader_speed,
      cargo_capacity: state.upgrades.cargo_capacity,
      weapon_hunting_knife: state.upgrades.weapon_hunting_knife,
      weapon_hand_axe: state.upgrades.weapon_hand_axe,
      weapon_short_bow: state.upgrades.weapon_short_bow,
      weapon_hunting_spear: state.upgrades.weapon_hunting_spear,
      weapon_iron_mace: state.upgrades.weapon_iron_mace,
      weapon_heavy_axe: state.upgrades.weapon_heavy_axe,
      kennel_level: state.upgrades.kennel_level,
    },
    unlockedCompanions: [...state.unlockedCompanions],
    equippedCompanionId: state.equippedCompanionId,
    unlockedSquadIds: [...state.unlockedSquadIds],
    unitCompanions,
    unlockedWeapons: [...state.unlockedWeapons],
    unitLoadouts,
    currentZone: state.currentZone,
    unlockedZones: [...state.unlockedZones],
    defeatedBosses: [...state.defeatedBosses],
    leaderMaxCompanionSlots: state.leaderMaxCompanionSlots,
    leaderStatBonuses: {
      hp: Math.max(0, state.leaderStatBonuses.hp - (pending?.statHp ?? 0)),
      regen: Math.max(0, state.leaderStatBonuses.regen - (pending?.statRegen ?? 0)),
      speed: Math.max(0, state.leaderStatBonuses.speed - (pending?.statSpeed ?? 0)),
    },
    nearbyLockedGate,
  };
}

function areGatesEqual(
  a: ZoneGateState | null,
  b: ZoneGateState | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.zoneToUnlock === b.zoneToUnlock &&
    a.isUnlocked === b.isUnlocked
  );
}

function areStringArraysEqual<T extends string>(
  a: readonly T[],
  b: readonly T[]
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function areUnitCompanionsEqual(
  a: Readonly<Record<string, readonly CompanionId[]>>,
  b: Readonly<Record<string, readonly CompanionId[]>>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    const listB = b[key];
    if (!listB || !areStringArraysEqual(a[key], listB)) {
      return false;
    }
  }
  return true;
}

function areUnitLoadoutsEqual(
  a: Readonly<Record<string, UnitLoadout>>,
  b: Readonly<Record<string, UnitLoadout>>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    const lb = b[key];
    if (!lb || a[key].left !== lb.left || a[key].right !== lb.right) {
      return false;
    }
  }
  return true;
}

function areUpgradesEqual(
  a: Readonly<UpgradeLevels>,
  b: Readonly<UpgradeLevels>
): boolean {
  for (let i = 0; i < UPGRADE_IDS.length; i++) {
    const id = UPGRADE_IDS[i];
    if (a[id] !== b[id]) {
      return false;
    }
  }
  return true;
}

function hasAffordableUpgradeInStation(
  station: CampStationId,
  bank: Readonly<ResourceBundle>,
  upgrades: Readonly<UpgradeLevels>,
  unlockedCompanions: readonly CompanionId[],
  unlockedSquadIds: readonly SquadMemberId[],
  unlockedWeapons: readonly WeaponId[]
): boolean {
  for (let i = 0; i < UPGRADE_IDS.length; i++) {
    const id = UPGRADE_IDS[i];
    const cfg = UPGRADES[id];
    if (cfg.station !== station) {
      continue;
    }
    const reqWeapon = UPGRADE_WEAPON_MAP[id];
    if (reqWeapon && !unlockedWeapons.includes(reqWeapon)) {
      continue;
    }
    const level = upgrades[id];
    if (level < cfg.maxLevel && bank[cfg.resourceType] >= getUpgradeCost(id, level)) {
      return true;
    }
  }
  if (station === 'anvil') {
    for (let i = 0; i < WEAPON_IDS.length; i++) {
      const id = WEAPON_IDS[i];
      if (
        !unlockedWeapons.includes(id) &&
        bank.iron >= WEAPONS[id].unlockCostIron
      ) {
        return true;
      }
    }
  }
  if (station === 'campfire') {
    for (let i = 0; i < SQUAD_MEMBER_IDS.length; i++) {
      const id = SQUAD_MEMBER_IDS[i];
      if (
        !unlockedSquadIds.includes(id) &&
        bank.gold >= SQUAD_MEMBERS[id].unlockCostGold
      ) {
        return true;
      }
    }
  }
  if (station === 'kennel') {
    for (let i = 0; i < COMPANION_IDS.length; i++) {
      const id = COMPANION_IDS[i];
      if (
        !unlockedCompanions.includes(id) &&
        bank.leather >= COMPANIONS[id].unlockCostLeather
      ) {
        return true;
      }
    }
  }
  return false;
}

export function HudOverlay({
  simulation,
  isMuted,
  onToggleMute,
  effectsQuality,
  onToggleEffectsQuality,
  onPausedChange,
  onResetProgress,
  getPendingVisualRewards,
}: HudOverlayProps) {
  const getPendingVisualRewardsRef = useRef(getPendingVisualRewards);
  getPendingVisualRewardsRef.current = getPendingVisualRewards;
  const [hud, setHud] = useState<HudSnapshot>(() =>
    readSnapshot(simulation, getPendingVisualRewards)
  );
  const [isInventoryOpen, setIsInventoryOpen] = useState<boolean>(false);
  const [activeStation, setActiveStation] = useState<CampStationId>('campfire');
  const [isMapOpen, setIsMapOpen] = useState<boolean>(false);
  const [confirmingReset, setConfirmingReset] = useState<boolean>(false);
  const resetTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimeoutRef.current !== null) {
        window.clearTimeout(resetTimeoutRef.current);
        resetTimeoutRef.current = null;
      }
    };
  }, []);

  const handleResetClick = useCallback(() => {
    if (!onResetProgress) {
      return;
    }
    if (!confirmingReset) {
      setConfirmingReset(true);
      if (resetTimeoutRef.current !== null) {
        window.clearTimeout(resetTimeoutRef.current);
      }
      resetTimeoutRef.current = window.setTimeout(() => {
        resetTimeoutRef.current = null;
        setConfirmingReset(false);
      }, RESET_CONFIRM_TIMEOUT_MS);
      return;
    }
    if (resetTimeoutRef.current !== null) {
      window.clearTimeout(resetTimeoutRef.current);
      resetTimeoutRef.current = null;
    }
    setConfirmingReset(false);
    setIsInventoryOpen(false);
    setIsMapOpen(false);
    setActiveStation('campfire');
    onResetProgress();
  }, [confirmingReset, onResetProgress]);

  const syncHud = useCallback(() => {
    const next = readSnapshot(simulation, getPendingVisualRewardsRef.current);
    setHud((prev) => {
      if (
        prev.leather === next.leather &&
        prev.iron === next.iron &&
        prev.gold === next.gold &&
        prev.cargoLoad === next.cargoLoad &&
        prev.cargoCapacity === next.cargoCapacity &&
        prev.inCamp === next.inCamp &&
        areUpgradesEqual(prev.upgrades, next.upgrades) &&
        prev.equippedCompanionId === next.equippedCompanionId &&
        areStringArraysEqual(prev.unlockedCompanions, next.unlockedCompanions) &&
        areStringArraysEqual(prev.unlockedSquadIds, next.unlockedSquadIds) &&
        areUnitCompanionsEqual(prev.unitCompanions, next.unitCompanions) &&
        areStringArraysEqual(prev.unlockedWeapons, next.unlockedWeapons) &&
        areUnitLoadoutsEqual(prev.unitLoadouts, next.unitLoadouts) &&
        prev.currentZone === next.currentZone &&
        prev.leaderMaxCompanionSlots === next.leaderMaxCompanionSlots &&
        prev.leaderStatBonuses.hp === next.leaderStatBonuses.hp &&
        prev.leaderStatBonuses.regen === next.leaderStatBonuses.regen &&
        prev.leaderStatBonuses.speed === next.leaderStatBonuses.speed &&
        areStringArraysEqual(
          prev.unlockedZones.map(String),
          next.unlockedZones.map(String)
        ) &&
        areStringArraysEqual(prev.defeatedBosses, next.defeatedBosses) &&
        areGatesEqual(prev.nearbyLockedGate, next.nearbyLockedGate)
      ) {
        return prev;
      }
      return next;
    });
  }, [simulation]);

  useEffect(() => {
    const id = window.setInterval(syncHud, HUD_UPDATE_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
    };
  }, [syncHud]);

  const handleMapPausedChange = useCallback((paused: boolean) => {
    setIsMapOpen(paused);
  }, []);

  useEffect(() => {
    onPausedChange?.(isInventoryOpen || isMapOpen);
  }, [isInventoryOpen, isMapOpen, onPausedChange]);

  useEffect(() => {
    return () => {
      onPausedChange?.(false);
    };
  }, [onPausedChange]);

  const handleToggleInventory = useCallback(() => {
    setIsInventoryOpen((prev) => {
      const next = !prev;
      if (next) {
        simulation.setInput({ moveX: 0, moveY: 0 });
      }
      return next;
    });
  }, [simulation]);

  const handleCloseInventory = useCallback(() => {
    setIsInventoryOpen(false);
  }, []);

  const handlePurchase = useCallback(
    (upgradeId: UpgradeId) => {
      if (simulation.purchaseUpgrade(upgradeId)) {
        syncHud();
      }
    },
    [simulation, syncHud]
  );

  const handleUnlockCompanion = useCallback(
    (companionId: CompanionId) => {
      if (simulation.unlockCompanion(companionId)) {
        syncHud();
      }
    },
    [simulation, syncHud]
  );

  const handleAssignCompanion = useCallback(
    (unitId: string, companionId: CompanionId) => {
      if (simulation.assignCompanionToUnit(unitId, companionId)) {
        syncHud();
      }
    },
    [simulation, syncHud]
  );

  const handleUnassignCompanion = useCallback(
    (unitId: string, companionId: CompanionId) => {
      if (simulation.unassignCompanionFromUnit(unitId, companionId)) {
        syncHud();
      }
    },
    [simulation, syncHud]
  );

  const handleRecruitSquadMember = useCallback(
    (memberId: SquadMemberId) => {
      if (simulation.recruitSquadMember(memberId)) {
        syncHud();
      }
    },
    [simulation, syncHud]
  );

  const handleUnlockZoneGate = useCallback(
    (zoneToUnlock: ZoneId) => {
      if (simulation.unlockZoneGate(zoneToUnlock)) {
        syncHud();
      }
    },
    [simulation, syncHud]
  );

  const handleUnlockWeapon = useCallback(
    (weaponId: WeaponId) => {
      if (simulation.unlockWeapon(weaponId)) {
        syncHud();
      }
    },
    [simulation, syncHud]
  );

  const handleEquipWeapon = useCallback(
    (unitId: string, hand: HandSlot, weaponId: WeaponId | null) => {
      if (simulation.equipWeapon(unitId, hand, weaponId)) {
        syncHud();
      }
    },
    [simulation, syncHud]
  );

  const cargoPct =
    hud.cargoCapacity > 0
      ? Math.max(0, Math.min(100, (hud.cargoLoad / hud.cargoCapacity) * 100))
      : 0;
  const isCargoFull = hud.cargoLoad >= hud.cargoCapacity;
  const bank: ResourceBundle = {
    leather: hud.leather,
    iron: hud.iron,
    gold: hud.gold,
  };
  const stationBadges: Record<CampStationId, boolean> = {
    campfire: hasAffordableUpgradeInStation(
      'campfire',
      bank,
      hud.upgrades,
      hud.unlockedCompanions,
      hud.unlockedSquadIds,
      hud.unlockedWeapons
    ),
    anvil: hasAffordableUpgradeInStation(
      'anvil',
      bank,
      hud.upgrades,
      hud.unlockedCompanions,
      hud.unlockedSquadIds,
      hud.unlockedWeapons
    ),
    kennel: hasAffordableUpgradeInStation(
      'kennel',
      bank,
      hud.upgrades,
      hud.unlockedCompanions,
      hud.unlockedSquadIds,
      hud.unlockedWeapons
    ),
  };
  const hasAnyInventoryBadge =
    stationBadges.campfire || stationBadges.anvil || stationBadges.kennel;

  return (
    <>
      {/* Floating Mobile-Game Top HUD (leaves center viewport clear) */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2 px-2.5 pb-2"
        style={{ paddingTop: 'max(0.6rem, env(safe-area-inset-top))' }}
      >
        {/* Strip 1: Floating currency pills (left) + zone crest & tactile controls (right) */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <div
              className="game-pill flex items-center gap-1 rounded-full py-0.5 pl-1 pr-2"
              title="Deri"
              aria-label={`Deri: ${hud.leather}`}
            >
              <ResourceIcon type="leather" className="h-4 w-4 shrink-0" />
              <span className="game-text-shadow font-mono text-[11px] font-extrabold leading-none text-[#f6ead0]">
                {hud.leather}
              </span>
            </div>
            <div
              className="game-pill flex items-center gap-1 rounded-full py-0.5 pl-1 pr-2"
              title="Demir"
              aria-label={`Demir: ${hud.iron}`}
            >
              <ResourceIcon type="iron" className="h-4 w-4 shrink-0" />
              <span className="game-text-shadow font-mono text-[11px] font-extrabold leading-none text-[#f6ead0]">
                {hud.iron}
              </span>
            </div>
            <div
              className="game-pill flex items-center gap-1 rounded-full py-0.5 pl-1 pr-2"
              title="Altın"
              aria-label={`Altın: ${hud.gold}`}
            >
              <ResourceIcon type="gold" className="h-4 w-4 shrink-0" />
              <span className="game-text-shadow font-mono text-[11px] font-extrabold leading-none text-[#fde68a]">
                {hud.gold}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <span
              title={`${ZONES[hud.currentZone].direction} — ${ZONES[hud.currentZone].name}`}
              className={
                hud.inCamp
                  ? 'game-text-shadow rounded-full border border-[#e3b26f]/70 bg-gradient-to-b from-[#966126] to-[#5e3912] px-2 py-1 text-[10px] font-extrabold leading-none text-[#fef3c7] shadow-md'
                  : 'game-text-shadow rounded-full border border-[#d84b49]/70 bg-gradient-to-b from-[#8c2726] to-[#571716] px-2 py-1 text-[10px] font-extrabold leading-none text-[#fee2e2] shadow-md'
              }
            >
              {hud.inCamp
                ? 'Ana Kamp'
                : `${ZONES[hud.currentZone].direction} — ${ZONES[hud.currentZone].name}`}
            </span>

            {hud.leaderMaxCompanionSlots >= 2 && (
              <span
                title="Lider 2 Yoldaş Slotu"
                className="game-text-shadow rounded-full border border-[#62bac0]/70 bg-gradient-to-b from-[#3d878c] to-[#235256] px-1.5 py-1 text-[10px] font-extrabold leading-none text-[#e0fbff] shadow-md"
              >
                2Y
              </span>
            )}

            <div className="pointer-events-auto flex items-center gap-1">
              {onResetProgress && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={handleResetClick}
                  aria-label={
                    confirmingReset
                      ? 'Sıfırlamayı Onayla'
                      : 'İlerlemeyi Sıfırla (Geliştirme)'
                  }
                  title={
                    confirmingReset
                      ? 'Tüm ilerlemeyi silmek için tekrar tıkla'
                      : 'İlerlemeyi Sıfırla (Geliştirme)'
                  }
                  className={
                    confirmingReset
                      ? 'game-btn-crimson flex h-6 items-center gap-0.5 rounded-lg px-1.5 text-[10px] font-extrabold leading-none'
                      : 'game-btn-dark flex h-6 items-center gap-0.5 rounded-lg border-[#d84b49]/50 px-1.5 text-[10px] font-extrabold leading-none text-[#fca5a5]'
                  }
                >
                  {confirmingReset ? (
                    <span>Sıfırla?</span>
                  ) : (
                    <>
                      <ResetIcon className="h-3 w-3" />
                      <span>DEV</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={onToggleEffectsQuality}
                aria-label={
                  effectsQuality === 'high'
                    ? 'Efekt Yoğunluğu: Yüksek'
                    : 'Efekt Yoğunluğu: Düşük'
                }
                title={
                  effectsQuality === 'high'
                    ? 'Efektler: Yüksek (Düşüğe geç)'
                    : 'Efektler: Düşük (Yükseğe geç)'
                }
                className={
                  effectsQuality === 'high'
                    ? 'game-btn-gold flex h-6 items-center gap-0.5 rounded-lg px-1.5 text-[10px] font-extrabold leading-none'
                    : 'game-btn-dark flex h-6 items-center gap-0.5 rounded-lg px-1.5 text-[10px] font-extrabold leading-none text-[#a8a29e]'
                }
              >
                <SparkBoltIcon className="h-3 w-3" />
                <span>{effectsQuality === 'high' ? 'Y' : 'D'}</span>
              </button>

              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={onToggleMute}
                aria-label={isMuted ? 'Sesi Aç' : 'Sesi Kapat'}
                title={isMuted ? 'Sesi Aç' : 'Sesi Kapat'}
                className={
                  isMuted
                    ? 'game-btn-crimson flex h-6 w-6 items-center justify-center rounded-lg'
                    : 'game-btn-dark flex h-6 w-6 items-center justify-center rounded-lg'
                }
              >
                <AudioIcon muted={isMuted} className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Strip 2: Floating Cargo gel gauge (left) + circular radar Minimap (right) */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex w-full max-w-[184px] flex-col gap-1.5 pt-0.5">
            {/* Cargo gauge */}
            <div className="flex items-center gap-1" title="Kargo">
              <div
                className={
                  isCargoFull
                    ? 'z-10 -mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#fde68a] bg-[#7c2d12] shadow-md'
                    : 'z-10 -mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#e3b26f]/70 bg-[#2b1e12] shadow-md'
                }
              >
                <BackpackIcon className="h-4 w-4" />
              </div>
              <div className="game-bar-track h-4 flex-1 rounded-full">
                <div
                  className={
                    isCargoFull
                      ? 'game-bar-fill h-full rounded-full bg-gradient-to-b from-[#fde047] via-[#f59e0b] to-[#c2410c]'
                      : 'game-bar-fill h-full rounded-full bg-gradient-to-b from-[#e6ab5c] via-[#c88b47] to-[#8a5620]'
                  }
                  style={{ width: `${cargoPct}%` }}
                />
                <span className="game-text-shadow pointer-events-none absolute inset-0 flex items-center justify-center font-mono text-[10px] font-black leading-none text-white">
                  {hud.cargoLoad}/{hud.cargoCapacity}
                </span>
              </div>
            </div>

            {/* Juicy cargo-full ribbon */}
            {isCargoFull && (
              <div className="game-text-shadow mt-0.5 self-start rounded-full border border-[#fde68a]/80 bg-gradient-to-b from-[#c2410c] to-[#7c2d12] px-2.5 py-0.5 text-[10px] font-extrabold tracking-wide text-[#fef3c7] shadow-lg">
                Çanta Dolu — Kampa Dön!
              </div>
            )}
          </div>

          <MinimapWidget
            simulation={simulation}
            onPausedChange={handleMapPausedChange}
          />
        </div>
      </div>

      {/* Always-visible right-side Inventory trigger */}
      <div className="pointer-events-none absolute right-2.5 top-[46%] z-20 -translate-y-1/2">
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={handleToggleInventory}
          aria-label="Envanteri Aç"
          aria-expanded={isInventoryOpen}
          title="Envanter"
          className={
            isInventoryOpen
              ? 'game-btn-gold pointer-events-auto relative flex w-[56px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl px-1.5 py-2 shadow-xl'
              : 'game-dock-tray pointer-events-auto relative flex w-[56px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl px-1.5 py-2 shadow-xl transition-transform active:scale-95'
          }
        >
          {hasAnyInventoryBadge && (
            <span
              aria-label="Yükseltme mevcut"
              className="animate-badge-glow absolute -right-1 -top-1 h-3 w-3 rounded-full bg-[#fbbf24]"
            />
          )}
          <InventoryIcon className="h-7 w-7 drop-shadow-[0_2px_2px_rgba(0,0,0,0.5)]" />
          <span
            className={
              isInventoryOpen
                ? 'text-[9px] font-black leading-none tracking-tight text-[#1f1306]'
                : 'game-text-shadow text-[9px] font-extrabold leading-none tracking-tight text-[#f6ead0]'
            }
          >
            Envanter
          </span>
        </button>
      </div>

      {/* Sculpted gate unlock plaque (visible when approaching a locked gate outside camp) */}
      {!hud.inCamp && hud.nearbyLockedGate !== null && (() => {
        const gate = hud.nearbyLockedGate;
        const bossName = ENEMIES[gate.requiredBossId].name;
        const bossDefeated = hud.defeatedBosses.includes(gate.requiredBossId);
        const hasLeather = hud.leather >= gate.cost.leather;
        const hasIron = hud.iron >= gate.cost.iron;
        const hasGold = hud.gold >= gate.cost.gold;
        const canUnlock = bossDefeated && hasLeather && hasIron && hasGold;

        return (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-4"
            style={{ paddingBottom: 'max(1.2rem, env(safe-area-inset-bottom))' }}
          >
            <div className="game-dock-tray pointer-events-auto flex w-full max-w-[320px] flex-col items-center gap-2 rounded-2xl p-3">
              <div className="flex items-center gap-2">
                {bossDefeated ? (
                  <LockIcon className="h-5 w-5 shrink-0" />
                ) : (
                  <SkullIcon className="h-5 w-5 shrink-0" />
                )}
                <span className="game-text-shadow text-xs font-black tracking-wide text-[#f6ead0]">
                  {gate.name} · {ZONES[gate.zoneToUnlock].direction}
                </span>
              </div>

              {!bossDefeated ? (
                <div className="rounded-lg border border-[#d84b49]/60 bg-[#571716]/75 px-3 py-1 text-[11px] font-bold text-[#fee2e2]">
                  Önce {bossName} Yenilmeli
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <span
                      className={`game-pill flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-extrabold ${hasLeather ? 'text-[#f6ead0]' : 'text-[#f87171]'}`}
                    >
                      <ResourceIcon type="leather" className="h-3.5 w-3.5" />
                      {gate.cost.leather}
                    </span>
                    <span
                      className={`game-pill flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-extrabold ${hasIron ? 'text-[#f6ead0]' : 'text-[#f87171]'}`}
                    >
                      <ResourceIcon type="iron" className="h-3.5 w-3.5" />
                      {gate.cost.iron}
                    </span>
                    <span
                      className={`game-pill flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-extrabold ${hasGold ? 'text-[#fde68a]' : 'text-[#f87171]'}`}
                    >
                      <ResourceIcon type="gold" className="h-3.5 w-3.5" />
                      {gate.cost.gold}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={!canUnlock}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => handleUnlockZoneGate(gate.zoneToUnlock)}
                    className={
                      canUnlock
                        ? 'game-btn-gold w-full rounded-xl py-2 text-xs font-black uppercase tracking-wider'
                        : 'game-btn-disabled w-full rounded-xl py-2 text-xs font-black uppercase tracking-wider'
                    }
                  >
                    {canUnlock ? 'Kapıyı Aç' : 'Yetersiz Kaynak'}
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* Unified Inventory bottom-sheet modal */}
      {isInventoryOpen && (
        <CampUpgradeModal
          station={activeStation}
          stationBadges={stationBadges}
          onSelectStation={setActiveStation}
          bank={bank}
          upgrades={hud.upgrades}
          unlockedCompanions={hud.unlockedCompanions}
          unlockedSquadIds={hud.unlockedSquadIds}
          unitCompanions={hud.unitCompanions}
          unlockedWeapons={hud.unlockedWeapons}
          unitLoadouts={hud.unitLoadouts}
          leaderMaxCompanionSlots={hud.leaderMaxCompanionSlots}
          leaderStatBonuses={hud.leaderStatBonuses}
          onPurchase={handlePurchase}
          onUnlockWeapon={handleUnlockWeapon}
          onEquipWeapon={handleEquipWeapon}
          onUnlockCompanion={handleUnlockCompanion}
          onAssignCompanion={handleAssignCompanion}
          onUnassignCompanion={handleUnassignCompanion}
          onRecruitSquadMember={handleRecruitSquadMember}
          onClose={handleCloseInventory}
        />
      )}
    </>
  );
}
