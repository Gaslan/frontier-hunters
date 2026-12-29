import { useEffect, useState } from 'react';
import {
  COMPANION_IDS,
  COMPANIONS,
  LEADER_UNIT_ID,
  SQUAD_MEMBERS,
  SQUAD_MEMBER_IDS,
  UPGRADE_IDS,
  UPGRADES,
  WEAPONS,
} from '../../core/BalanceConfig';
import { getUpgradeCost } from '../../core/EconomySystem';
import type {
  CampStationId,
  CompanionId,
  HandSlot,
  LeaderStatBonuses,
  ResourceBundle,
  ResourceType,
  SquadMemberId,
  UnitLoadout,
  UpgradeId,
  UpgradeLevels,
  WeaponId,
} from '../../core/types';
import {
  CompanionIcon,
  InventoryIcon,
  ResourceIcon,
  StationIcon,
  UnitRoleIcon,
  UpgradeIcon,
} from '../GameIcons';
import { AnvilPanel } from './AnvilPanel';

interface CampUpgradeModalProps {
  station: CampStationId;
  stationBadges: Readonly<Record<CampStationId, boolean>>;
  onSelectStation: (station: CampStationId) => void;
  bank: Readonly<ResourceBundle>;
  upgrades: Readonly<UpgradeLevels>;
  unlockedCompanions: readonly CompanionId[];
  unlockedSquadIds: readonly SquadMemberId[];
  unitCompanions: Readonly<Record<string, readonly CompanionId[]>>;
  unlockedWeapons: readonly WeaponId[];
  unitLoadouts: Readonly<Record<string, UnitLoadout>>;
  leaderMaxCompanionSlots: number;
  leaderStatBonuses: Readonly<LeaderStatBonuses>;
  onPurchase: (upgradeId: UpgradeId) => void;
  onUnlockWeapon: (weaponId: WeaponId) => void;
  onEquipWeapon: (
    unitId: string,
    hand: HandSlot,
    weaponId: WeaponId | null
  ) => void;
  onUnlockCompanion: (companionId: CompanionId) => void;
  onAssignCompanion: (unitId: string, companionId: CompanionId) => void;
  onUnassignCompanion: (unitId: string, companionId: CompanionId) => void;
  onRecruitSquadMember: (memberId: SquadMemberId) => void;
  onClose: () => void;
}

interface StationMeta {
  readonly title: string;
  readonly subtitle: string;
  readonly resourceType: ResourceType;
  readonly accentText: string;
}

const STATION_META: Readonly<Record<CampStationId, StationMeta>> = {
  campfire: {
    title: 'Kamp Ateşi',
    subtitle: 'Statlar, Kargo & Sınır Birliği',
    resourceType: 'gold',
    accentText: 'text-[#fde68a]',
  },
  anvil: {
    title: 'Demirci Örsü',
    subtitle: 'Silah Dövme, Bileme & Kuşanma',
    resourceType: 'iron',
    accentText: 'text-[#cbd5e1]',
  },
  kennel: {
    title: 'Hayvan Barınağı',
    subtitle: 'İz Sürme & Yoldaş Eğitimi',
    resourceType: 'leather',
    accentText: 'text-[#e3b26f]',
  },
};

const INVENTORY_TABS: readonly {
  readonly id: CampStationId;
  readonly label: string;
}[] = [
  { id: 'campfire', label: 'Kamp Ateşi' },
  { id: 'anvil', label: 'Demirci Örsü' },
  { id: 'kennel', label: 'Barınak' },
];

export function CampUpgradeModal({
  station,
  stationBadges,
  onSelectStation,
  bank,
  upgrades,
  unlockedCompanions,
  unlockedSquadIds,
  unitCompanions,
  unlockedWeapons,
  unitLoadouts,
  leaderMaxCompanionSlots,
  leaderStatBonuses,
  onPurchase,
  onUnlockWeapon,
  onEquipWeapon,
  onUnlockCompanion,
  onAssignCompanion,
  onUnassignCompanion,
  onRecruitSquadMember,
  onClose,
}: CampUpgradeModalProps) {
  const [selectedUnitId, setSelectedUnitId] = useState<string>(LEADER_UNIT_ID);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const meta = STATION_META[station];
  const stationUpgrades = UPGRADE_IDS.map((id) => UPGRADES[id]).filter(
    (cfg) => cfg.station === station
  );

  const unitTabs: { id: string; label: string }[] = [
    { id: LEADER_UNIT_ID, label: 'Lider' },
    ...unlockedSquadIds.map((id) => ({
      id,
      label: SQUAD_MEMBERS[id].name,
    })),
  ];
  const effectiveUnitId = unitTabs.some((t) => t.id === selectedUnitId)
    ? selectedUnitId
    : LEADER_UNIT_ID;
  const selectedUnitAssigned = unitCompanions[effectiveUnitId] ?? [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Envanter"
      className="pointer-events-auto absolute inset-0 z-30 flex flex-col justify-end bg-black/60 backdrop-blur-[2px]"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="game-panel animate-sheet-up flex max-h-[82%] flex-col rounded-t-3xl px-3.5 pt-2 text-[#f2e8cf]"
        style={{ paddingBottom: 'max(0.95rem, env(safe-area-inset-bottom))' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Top metallic drag grip */}
        <div className="mx-auto mb-2 h-1.5 w-12 rounded-full border border-[#140f0a] bg-gradient-to-b from-[#d4a34c]/70 to-[#75420c]/70" />

        {/* Sculpted Header Ribbon */}
        <div className="flex items-center justify-between gap-2 border-b border-[#e3b26f]/20 pb-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="game-slot flex h-11 w-11 shrink-0 items-center justify-center rounded-xl">
              <InventoryIcon className="h-7 w-7" />
            </div>
            <div className="min-w-0">
              <h2 className="game-text-shadow truncate text-base font-black tracking-wide text-[#fef3c7]">
                Envanter
              </h2>
              <p className={`truncate text-[10px] font-semibold ${meta.accentText} opacity-85`}>
                {meta.title} · {meta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="game-pill flex items-center gap-1.5 rounded-full py-1 pl-1.5 pr-2.5">
              <ResourceIcon type={meta.resourceType} className="h-4 w-4" />
              <span className="game-text-shadow font-mono text-xs font-black text-[#fef3c7]">
                {bank[meta.resourceType]}
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="game-btn-crimson flex h-8 w-8 items-center justify-center rounded-full text-xs font-black"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Pinned 3-Tab Switcher Bar */}
        <div className="game-slot mt-2.5 grid shrink-0 grid-cols-3 gap-1.5 rounded-2xl p-1">
          {INVENTORY_TABS.map((tab) => {
            const isSelected = tab.id === station;
            const hasBadge = stationBadges[tab.id];

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectStation(tab.id)}
                className={
                  isSelected
                    ? 'game-btn-gold relative flex items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[11px] font-black leading-tight text-[#1f1306]'
                    : 'game-btn-dark relative flex items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[11px] font-extrabold leading-tight text-[#d9d0bd]'
                }
              >
                {hasBadge && (
                  <span
                    aria-label="Yükseltme mevcut"
                    className="animate-badge-glow absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#fbbf24]"
                  />
                )}
                <StationIcon station={tab.id} className="h-4 w-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {station === 'anvil' ? (
          <AnvilPanel
            bank={bank}
            upgrades={upgrades}
            unlockedWeapons={unlockedWeapons}
            unlockedSquadIds={unlockedSquadIds}
            unitLoadouts={unitLoadouts}
            unlockedCompanions={unlockedCompanions}
            unitCompanions={unitCompanions}
            onPurchase={onPurchase}
            onUnlockWeapon={onUnlockWeapon}
            onEquipWeapon={onEquipWeapon}
          />
        ) : (
          <div className="game-scroll mt-3 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pb-1">
            {/* Upgrade cards */}
            {stationUpgrades.map((cfg) => {
              const level = upgrades[cfg.id];
              const isMaxed = level >= cfg.maxLevel;
              const cost = getUpgradeCost(cfg.id, level);
              const affordable = !isMaxed && bank[cfg.resourceType] >= cost;
              const progressPct = Math.min(100, (level / cfg.maxLevel) * 100);

              return (
                <div
                  key={cfg.id}
                  className="game-card flex items-center gap-2.5 rounded-2xl p-2"
                >
                  {/* Icon medallion with level corner pill */}
                  <div className="game-slot relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">
                    <UpgradeIcon upgradeId={cfg.id} className="h-7 w-7" />
                    <span className="absolute -bottom-1 -right-1 rounded-md border border-[#d4a34c]/70 bg-[#18120c] px-1 py-[1px] font-mono text-[9px] font-black leading-none text-[#fde68a] shadow">
                      {level}
                    </span>
                  </div>

                  {/* Info + progress bar */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="game-text-shadow truncate text-sm font-extrabold text-[#fef3c7]">
                        {cfg.name}
                      </span>
                      {(() => {
                        const huntBonus =
                          cfg.id === 'leader_hp'
                            ? leaderStatBonuses.hp
                            : cfg.id === 'leader_regen'
                              ? leaderStatBonuses.regen
                              : cfg.id === 'leader_speed'
                                ? leaderStatBonuses.speed
                                : 0;
                        if (huntBonus <= 0) {
                          return null;
                        }
                        const badgeClass =
                          cfg.id === 'leader_hp'
                            ? 'border-[#ef4444]/60 bg-[#7f1d1d]/70 text-[#fecaca]'
                            : cfg.id === 'leader_regen'
                              ? 'border-[#22c55e]/60 bg-[#14532d]/70 text-[#bbf7d0]'
                              : 'border-[#f59e0b]/60 bg-[#78350f]/70 text-[#fef08a]';
                        const formatted = Number.isInteger(huntBonus)
                          ? `+${huntBonus}`
                          : `+${Number(huntBonus.toFixed(2))}`;
                        return (
                          <span
                            className={`rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-black leading-none ${badgeClass}`}
                          >
                            {formatted} Av
                          </span>
                        );
                      })()}
                    </div>
                    <p className="mt-0.5 text-[11px] font-semibold text-[#c9beaa]">
                      {cfg.description}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <div className="game-bar-track h-2 flex-1 rounded-full">
                        <div
                          className="game-bar-fill h-full rounded-full bg-gradient-to-b from-[#f6c95e] to-[#b8731f]"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <span className="font-mono text-[9px] font-bold text-[#d4a34c]">
                        {level}/{cfg.maxLevel}
                      </span>
                    </div>
                  </div>

                  {/* 3D Upgrade Button */}
                  <button
                    type="button"
                    disabled={!affordable}
                    onClick={() => onPurchase(cfg.id)}
                    className={
                      affordable
                        ? 'game-btn-gold flex min-w-[82px] shrink-0 flex-col items-center justify-center rounded-xl px-2.5 py-2'
                        : 'game-btn-disabled flex min-w-[82px] shrink-0 flex-col items-center justify-center rounded-xl px-2.5 py-2'
                    }
                  >
                    <span className="text-[11px] font-black uppercase leading-none tracking-wide">
                      {isMaxed ? 'MAKS' : 'Yükselt'}
                    </span>
                    {!isMaxed && (
                      <span className="mt-1 flex items-center gap-1 leading-none">
                        <ResourceIcon type={cfg.resourceType} className="h-3.5 w-3.5" />
                        <span className="font-mono text-xs font-black">
                          {cost}
                        </span>
                      </span>
                    )}
                  </button>
                </div>
              );
            })}

            {/* Squad recruitment section inside Kamp Ateşi */}
            {station === 'campfire' && (
              <div className="mt-1 flex flex-col gap-2">
                <div className="flex items-center gap-2 pt-1">
                  <div className="h-px flex-1 bg-gradient-to-r from-transparent to-[#e3b26f]/45" />
                  <span className="game-text-shadow text-[11px] font-black uppercase tracking-widest text-[#fde68a]">
                    Sınır Birliği
                  </span>
                  <div className="h-px flex-1 bg-gradient-to-l from-transparent to-[#e3b26f]/45" />
                </div>

                {SQUAD_MEMBER_IDS.map((memberId) => {
                  const cfg = SQUAD_MEMBERS[memberId];
                  const isRecruited = unlockedSquadIds.includes(memberId);
                  const affordable = bank.gold >= cfg.unlockCostGold;
                  const leftWeaponName = WEAPONS[cfg.defaultLeftWeapon].name;
                  const rightWeaponName = WEAPONS[cfg.defaultRightWeapon].name;

                  return (
                    <div
                      key={cfg.id}
                      className={
                        isRecruited
                          ? 'game-card-active flex items-center gap-2.5 rounded-2xl p-2'
                          : 'game-card flex items-center gap-2.5 rounded-2xl p-2'
                      }
                    >
                      <div className="game-slot flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">
                        <UnitRoleIcon roleId={cfg.id} className="h-8 w-8" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="game-text-shadow truncate text-sm font-extrabold text-[#fef3c7]">
                            {cfg.name}
                          </span>
                          <span className="rounded-md border border-[#e3b26f]/40 bg-[#14110d] px-1.5 py-0.5 text-[9px] font-black uppercase leading-none text-[#e3b26f]">
                            {cfg.roleLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[10px] font-semibold text-[#d9d0bd]/80">
                          {leftWeaponName} + {rightWeaponName}
                        </p>
                        <p className="mt-0.5 text-[10px] font-bold text-[#9de69a]">
                          {cfg.passiveDescription}
                        </p>
                      </div>

                      {isRecruited ? (
                        <span className="game-btn-crimson flex min-w-[82px] shrink-0 items-center justify-center rounded-xl px-2 py-2.5 text-[10px] font-black uppercase tracking-wide">
                          Birlikte
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!affordable}
                          onClick={() => onRecruitSquadMember(cfg.id)}
                          className={
                            affordable
                              ? 'game-btn-gold flex min-w-[82px] shrink-0 flex-col items-center justify-center rounded-xl px-2 py-2'
                              : 'game-btn-disabled flex min-w-[82px] shrink-0 flex-col items-center justify-center rounded-xl px-2 py-2'
                          }
                        >
                          <span className="text-[11px] font-black uppercase leading-none">
                            Katıl
                          </span>
                          <span className="mt-1 flex items-center gap-1 leading-none">
                            <ResourceIcon type="gold" className="h-3.5 w-3.5" />
                            <span className="font-mono text-xs font-black">
                              {cfg.unlockCostGold}
                            </span>
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Animal companions section inside Hayvan Barınağı */}
            {station === 'kennel' && (
              <div className="mt-1 flex flex-col gap-2">
                <div className="flex items-center gap-2 pt-1">
                  <div className="h-px flex-1 bg-gradient-to-r from-transparent to-[#c48b5a]/50" />
                  <span className="game-text-shadow text-[11px] font-black uppercase tracking-widest text-[#e3b26f]">
                    Hayvan Yoldaşlar
                  </span>
                  <div className="h-px flex-1 bg-gradient-to-l from-transparent to-[#c48b5a]/50" />
                </div>

                {/* Tactile unit selector ribbon */}
                <div className="flex flex-wrap gap-1.5">
                  {unitTabs.map((tab) => {
                    const isSelected = tab.id === effectiveUnitId;
                    const assignedCount = (unitCompanions[tab.id] ?? []).length;
                    const maxSlotsForTab =
                      tab.id === LEADER_UNIT_ID ? leaderMaxCompanionSlots : 1;

                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSelectedUnitId(tab.id)}
                        className={
                          isSelected
                            ? 'game-btn-gold flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-black'
                            : 'game-btn-dark flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-[#c9beaa]'
                        }
                      >
                        <UnitRoleIcon roleId={tab.id} className="h-4 w-4" />
                        <span>
                          {tab.label}
                          {maxSlotsForTab > 1
                            ? ` (${assignedCount}/${maxSlotsForTab})`
                            : ''}
                        </span>
                        {assignedCount > 0 && (
                          <span className="h-1.5 w-1.5 rounded-full bg-[#38bdf8] shadow-[0_0_4px_#38bdf8]" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Leader companion slot status */}
                {effectiveUnitId === LEADER_UNIT_ID && (
                  <div className="game-slot flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[11px]">
                    {leaderMaxCompanionSlots >= 2 ? (
                      <>
                        {[0, 1].map((slotIdx) => {
                          const slotCompId = selectedUnitAssigned[slotIdx];
                          if (slotCompId) {
                            return (
                              <button
                                key={slotIdx}
                                type="button"
                                onClick={() =>
                                  onUnassignCompanion(
                                    effectiveUnitId,
                                    slotCompId
                                  )
                                }
                                title="Bırak"
                                className="flex flex-1 items-center justify-between gap-1 truncate rounded-lg border border-[#62bac0]/55 bg-[#244a4d]/70 px-2 py-1 text-left font-bold text-[#d2f5f7] transition hover:border-[#f87171]/70 hover:bg-[#5b2020]/70 active:scale-95"
                              >
                                <span className="truncate">
                                  {slotIdx + 1}: {COMPANIONS[slotCompId].name}
                                </span>
                                <span className="shrink-0 text-[10px] font-black text-[#fca5a5]">
                                  ×
                                </span>
                              </button>
                            );
                          }
                          return (
                            <span
                              key={slotIdx}
                              className="flex-1 truncate rounded-lg border border-[#62bac0]/30 bg-[#1a2c2e]/45 px-2 py-1 text-center font-bold text-[#8fb6b9]"
                            >
                              {slotIdx + 1}: Boş
                            </span>
                          );
                        })}
                      </>
                    ) : (
                      <span className="mx-auto text-[10px] font-semibold text-[#c9beaa]">
                        Bölge 3 açıldığında Lider 2. Yoldaş Slotunu kazanır.
                      </span>
                    )}
                  </div>
                )}

                {COMPANION_IDS.map((companionId) => {
                  const cfg = COMPANIONS[companionId];
                  const isUnlocked = unlockedCompanions.includes(companionId);
                  const assignedSlotIndex = selectedUnitAssigned.indexOf(companionId);
                  const isAssignedToSelected = assignedSlotIndex !== -1;
                  const affordable = bank.leather >= cfg.unlockCostLeather;
                  const isLeaderMultiSlot =
                    effectiveUnitId === LEADER_UNIT_ID &&
                    leaderMaxCompanionSlots >= 2;

                  return (
                    <div
                      key={cfg.id}
                      className={
                        isAssignedToSelected
                          ? 'game-card-active flex items-center gap-2.5 rounded-2xl p-2'
                          : 'game-card flex items-center gap-2.5 rounded-2xl p-2'
                      }
                    >
                      <div className="game-slot flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">
                        <CompanionIcon companionId={cfg.id} className="h-8 w-8" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="game-text-shadow truncate text-sm font-extrabold text-[#fef3c7]">
                            {cfg.name}
                          </span>
                          {cfg.isAirUnit && (
                            <span className="rounded-md border border-[#38bdf8]/50 bg-[#0c4a6e]/65 px-1.5 py-0.5 text-[9px] font-black uppercase leading-none text-[#bae6fd]">
                              Hava
                            </span>
                          )}
                          {isAssignedToSelected && (
                            <span className="rounded-md border border-[#62bac0]/60 bg-[#1f4d52]/80 px-1.5 py-0.5 text-[9px] font-black uppercase leading-none text-[#cffafe]">
                              {isLeaderMultiSlot
                                ? `Slot ${assignedSlotIndex + 1}`
                                : 'Aktif'}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[10px] font-semibold text-[#c9beaa]">
                          {cfg.role}
                        </p>
                        <span className="mt-1 inline-block rounded border border-[#e3b26f]/25 bg-[#14110d] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#fde68a]">
                          Hasar {cfg.damage}
                        </span>
                      </div>

                      {isAssignedToSelected ? (
                        <button
                          type="button"
                          onClick={() =>
                            onUnassignCompanion(effectiveUnitId, cfg.id)
                          }
                          className="game-btn-crimson flex min-w-[82px] shrink-0 items-center justify-center rounded-xl px-2.5 py-2.5 text-[11px] font-black uppercase tracking-wide"
                        >
                          Bırak
                        </button>
                      ) : isUnlocked ? (
                        <button
                          type="button"
                          onClick={() =>
                            onAssignCompanion(effectiveUnitId, cfg.id)
                          }
                          className="game-btn-teal flex min-w-[82px] shrink-0 items-center justify-center rounded-xl px-2.5 py-2.5 text-[11px] font-black uppercase tracking-wide"
                        >
                          {isLeaderMultiSlot && selectedUnitAssigned.length === 1
                            ? "Slot 2'ye"
                            : 'Ata'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!affordable}
                          onClick={() => onUnlockCompanion(cfg.id)}
                          className={
                            affordable
                              ? 'game-btn-gold flex min-w-[82px] shrink-0 flex-col items-center justify-center rounded-xl px-2 py-2'
                              : 'game-btn-disabled flex min-w-[82px] shrink-0 flex-col items-center justify-center rounded-xl px-2 py-2'
                          }
                        >
                          <span className="text-[11px] font-black uppercase leading-none">
                            Eğit
                          </span>
                          <span className="mt-1 flex items-center gap-1 leading-none">
                            <ResourceIcon type="leather" className="h-3.5 w-3.5" />
                            <span className="font-mono text-xs font-black">
                              {cfg.unlockCostLeather}
                            </span>
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
