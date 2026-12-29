import { useState } from 'react';
import {
  BLEED_BURST_BONUS,
  LEADER_DEFAULT_LEFT_WEAPON,
  LEADER_DEFAULT_RIGHT_WEAPON,
  LEADER_UNIT_ID,
  SQUAD_MEMBERS,
  UPGRADES,
  WEAPONS,
  WEAPON_IDS,
} from '../../core/BalanceConfig';
import {
  WEAPON_UPGRADE_MAP,
  getEffectiveWeaponDamage,
  getUpgradeCost,
} from '../../core/EconomySystem';
import type {
  CompanionId,
  HandSlot,
  ResourceBundle,
  SquadMemberId,
  UnitLoadout,
  UpgradeId,
  UpgradeLevels,
  WeaponEffectType,
  WeaponId,
} from '../../core/types';
import {
  LockIcon,
  ResourceIcon,
  SparkBoltIcon,
  UnitRoleIcon,
  WeaponIcon,
} from '../GameIcons';

interface AnvilPanelProps {
  bank: Readonly<ResourceBundle>;
  upgrades: Readonly<UpgradeLevels>;
  unlockedWeapons: readonly WeaponId[];
  unlockedSquadIds: readonly SquadMemberId[];
  unitLoadouts: Readonly<Record<string, UnitLoadout>>;
  unlockedCompanions: readonly CompanionId[];
  unitCompanions: Readonly<Record<string, readonly CompanionId[]>>;
  onPurchase: (upgradeId: UpgradeId) => void;
  onUnlockWeapon: (weaponId: WeaponId) => void;
  onEquipWeapon: (
    unitId: string,
    hand: HandSlot,
    weaponId: WeaponId | null
  ) => void;
}

type AnvilTab = 'forge' | 'equip';

const EFFECT_BADGE: Readonly<
  Record<WeaponEffectType, { label: string; className: string }>
> = {
  bleed_on_4th: {
    label: 'Kanama',
    className: 'border-[#ef4444]/60 bg-[#7f1d1d]/70 text-[#fecaca]',
  },
  cleave: {
    label: 'Alan (2)',
    className: 'border-[#f59e0b]/60 bg-[#78350f]/70 text-[#fde68a]',
  },
  slow: {
    label: 'Yavaşlatma',
    className: 'border-[#38bdf8]/60 bg-[#0c4a6e]/70 text-[#bae6fd]',
  },
  pierce: {
    label: 'Delici (3)',
    className: 'border-[#cbd5e1]/60 bg-[#334155]/75 text-[#f1f5f9]',
  },
  armor_break: {
    label: 'Zırh Kırma',
    className: 'border-[#fb923c]/60 bg-[#7c2d12]/70 text-[#fed7aa]',
  },
  knockback: {
    label: 'Geri İtme',
    className: 'border-[#fbbf24]/60 bg-[#713f12]/70 text-[#fef08a]',
  },
};

function getDefaultLoadout(unitId: string): UnitLoadout {
  if (unitId === LEADER_UNIT_ID) {
    return {
      left: LEADER_DEFAULT_LEFT_WEAPON,
      right: LEADER_DEFAULT_RIGHT_WEAPON,
    };
  }
  const cfg = SQUAD_MEMBERS[unitId as SquadMemberId];
  return {
    left: cfg.defaultLeftWeapon,
    right: cfg.defaultRightWeapon,
  };
}

export function AnvilPanel({
  bank,
  upgrades,
  unlockedWeapons,
  unlockedSquadIds,
  unitLoadouts,
  unlockedCompanions,
  unitCompanions,
  onPurchase,
  onUnlockWeapon,
  onEquipWeapon,
}: AnvilPanelProps) {
  const [activeTab, setActiveTab] = useState<AnvilTab>('forge');
  const [selectedUnitId, setSelectedUnitId] = useState<string>(LEADER_UNIT_ID);
  const [selectedHand, setSelectedHand] = useState<HandSlot>('left');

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
  const activeLoadout =
    unitLoadouts[effectiveUnitId] ?? getDefaultLoadout(effectiveUnitId);
  const equippedWeaponId =
    selectedHand === 'left' ? activeLoadout.left : activeLoadout.right;

  // Detect active synergies for the selected unit and party
  const hasHeavyAxe =
    activeLoadout.left === 'heavy_axe' || activeLoadout.right === 'heavy_axe';
  const hasIronMace =
    activeLoadout.left === 'iron_mace' || activeLoadout.right === 'iron_mace';
  const hasShortBow =
    activeLoadout.left === 'short_bow' || activeLoadout.right === 'short_bow';
  const hasKnifeOnUnit =
    activeLoadout.left === 'hunting_knife' ||
    activeLoadout.right === 'hunting_knife';

  let partyHasBleedSource = hasKnifeOnUnit;
  if (!partyHasBleedSource) {
    const allUnits = [LEADER_UNIT_ID, ...unlockedSquadIds];
    for (let i = 0; i < allUnits.length; i++) {
      const uid = allUnits[i];
      const loadout = unitLoadouts[uid] ?? getDefaultLoadout(uid);
      if (
        loadout.left === 'hunting_knife' ||
        loadout.right === 'hunting_knife'
      ) {
        partyHasBleedSource = true;
        break;
      }
      const comps = unitCompanions[uid];
      if (
        comps &&
        comps.includes('wolf') &&
        unlockedCompanions.includes('wolf')
      ) {
        partyHasBleedSource = true;
        break;
      }
    }
  }

  const synergyNotes: string[] = [];
  if (hasHeavyAxe && partyHasBleedSource) {
    synergyNotes.push(
      `Kanama + Ağır Balta +%${Math.round(BLEED_BURST_BONUS * 100)} Hasar`
    );
  }
  if (hasIronMace) {
    synergyNotes.push(
      'Zırh Kırma: Tüm saldırılardan +%25 hasar'
    );
  }
  if (hasShortBow) {
    synergyNotes.push('Buz Oku: 2.5 sn %20 yavaşlatma');
  }

  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2.5">
      {/* Chunky segmented game sub-tabs */}
      <div className="game-slot grid shrink-0 grid-cols-2 gap-1.5 rounded-2xl p-1">
        <button
          type="button"
          onClick={() => setActiveTab('forge')}
          className={
            activeTab === 'forge'
              ? 'game-btn-gold rounded-xl py-1.5 text-xs font-black uppercase tracking-wide'
              : 'rounded-xl py-1.5 text-xs font-extrabold uppercase tracking-wide text-[#9e9482] transition active:scale-95'
          }
        >
          Döv &amp; Bile
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('equip')}
          className={
            activeTab === 'equip'
              ? 'game-btn-gold rounded-xl py-1.5 text-xs font-black uppercase tracking-wide'
              : 'rounded-xl py-1.5 text-xs font-extrabold uppercase tracking-wide text-[#9e9482] transition active:scale-95'
          }
        >
          Kuşan
        </button>
      </div>

      {/* Scrollable tab body */}
      <div className="game-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-1">
        {activeTab === 'forge' ? (
          WEAPON_IDS.map((weaponId) => {
            const weapon = WEAPONS[weaponId];
            const upgradeId = WEAPON_UPGRADE_MAP[weaponId];
            const upgradeCfg = UPGRADES[upgradeId];
            const isUnlocked = unlockedWeapons.includes(weaponId);
            const level = upgrades[upgradeId];
            const isMaxed = level >= upgradeCfg.maxLevel;
            const upgradeCost = getUpgradeCost(upgradeId, level);
            const canUnlock = bank.iron >= weapon.unlockCostIron;
            const canUpgrade =
              isUnlocked && !isMaxed && bank.iron >= upgradeCost;
            const effectiveDmg = getEffectiveWeaponDamage(weaponId, upgrades);
            const badge = EFFECT_BADGE[weapon.effectType];
            const progressPct = Math.min(100, (level / upgradeCfg.maxLevel) * 100);

            return (
              <div
                key={weaponId}
                className={
                  isUnlocked
                    ? 'game-card flex items-center gap-2.5 rounded-2xl p-2'
                    : 'game-card flex items-center gap-2.5 rounded-2xl p-2 opacity-85'
                }
              >
                {/* Weapon medallion slot */}
                <div className="game-slot relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl">
                  <WeaponIcon
                    weaponId={weaponId}
                    className={`h-8 w-8 ${isUnlocked ? '' : 'opacity-45 grayscale'}`}
                  />
                  {isUnlocked ? (
                    <span className="absolute -bottom-1 -right-1 rounded-md border border-[#9aa6b2]/70 bg-[#14171c] px-1 py-[1px] font-mono text-[9px] font-black leading-none text-[#e2eaf2] shadow">
                      {level}
                    </span>
                  ) : (
                    <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-[#d4a34c]/60 bg-[#1a140e]">
                      <LockIcon className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>

                {/* Details */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="game-text-shadow text-sm font-extrabold text-[#fef3c7]">
                      {weapon.name}
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[9px] font-black uppercase leading-none ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <span className="rounded border border-[#f2e8cf]/10 bg-[#14110d] px-1.5 py-[1px] font-mono text-[9px] font-bold text-[#fde68a]">
                      Hsr {effectiveDmg}
                    </span>
                    <span className="rounded border border-[#f2e8cf]/10 bg-[#14110d] px-1.5 py-[1px] font-mono text-[9px] font-bold text-[#cbd5e1]">
                      {weapon.cooldown.toFixed(2)}s
                    </span>
                    <span className="rounded border border-[#f2e8cf]/10 bg-[#14110d] px-1.5 py-[1px] font-mono text-[9px] font-bold text-[#c9beaa]">
                      Menzil {weapon.range}
                    </span>
                  </div>

                  {isUnlocked ? (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <div className="game-bar-track h-2 flex-1 rounded-full">
                        <div
                          className="game-bar-fill h-full rounded-full bg-gradient-to-b from-[#cbd5e1] to-[#64748b]"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <span className="font-mono text-[9px] font-bold text-[#b8c4d0]">
                        {level}/{upgradeCfg.maxLevel}
                      </span>
                    </div>
                  ) : (
                    <p className="mt-1 truncate text-[10px] font-medium text-[#b5aa95]">
                      {weapon.description}
                    </p>
                  )}
                </div>

                {/* 3D Action Button */}
                {!isUnlocked ? (
                  <button
                    type="button"
                    disabled={!canUnlock}
                    onClick={() => onUnlockWeapon(weaponId)}
                    className={
                      canUnlock
                        ? 'game-btn-gold flex min-w-[78px] shrink-0 flex-col items-center justify-center rounded-xl px-2 py-2'
                        : 'game-btn-disabled flex min-w-[78px] shrink-0 flex-col items-center justify-center rounded-xl px-2 py-2'
                    }
                  >
                    <span className="text-[11px] font-black uppercase leading-none">
                      Döv
                    </span>
                    <span className="mt-1 flex items-center gap-1 leading-none">
                      <ResourceIcon type="iron" className="h-3.5 w-3.5" />
                      <span className="font-mono text-xs font-black">
                        {weapon.unlockCostIron}
                      </span>
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canUpgrade}
                    onClick={() => onPurchase(upgradeId)}
                    className={
                      canUpgrade
                        ? 'game-btn-steel flex min-w-[78px] shrink-0 flex-col items-center justify-center rounded-xl px-2 py-2'
                        : 'game-btn-disabled flex min-w-[78px] shrink-0 flex-col items-center justify-center rounded-xl px-2 py-2'
                    }
                  >
                    <span className="text-[11px] font-black uppercase leading-none">
                      {isMaxed ? 'MAKS' : 'Bile'}
                    </span>
                    {!isMaxed && (
                      <span className="mt-1 flex items-center gap-1 leading-none">
                        <ResourceIcon type="iron" className="h-3.5 w-3.5" />
                        <span className="font-mono text-xs font-black">
                          {upgradeCost}
                        </span>
                      </span>
                    )}
                  </button>
                )}
              </div>
            );
          })
        ) : (
          <div className="flex flex-col gap-2.5">
            {/* Tactile unit selector ribbon */}
            <div className="flex flex-wrap gap-1.5">
              {unitTabs.map((tab) => {
                const isSelected = tab.id === effectiveUnitId;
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
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Side-by-side RPG Equipment Hand Slots */}
            <div className="grid grid-cols-2 gap-2">
              {(['left', 'right'] as const).map((hand) => {
                const weaponId =
                  hand === 'left' ? activeLoadout.left : activeLoadout.right;
                const weapon = weaponId !== null ? WEAPONS[weaponId] : null;
                const badge =
                  weapon !== null ? EFFECT_BADGE[weapon.effectType] : null;
                const isSelected = selectedHand === hand;
                const dmg =
                  weaponId !== null
                    ? getEffectiveWeaponDamage(weaponId, upgrades)
                    : 0;

                return (
                  <div
                    key={hand}
                    className={
                      isSelected
                        ? 'game-card-active flex flex-col items-center gap-1.5 rounded-2xl border-2 border-[#f6c95e] p-2.5 text-center shadow-[0_0_16px_rgba(246,201,94,0.28)] transition'
                        : 'game-card flex flex-col items-center gap-1.5 rounded-2xl p-2.5 text-center transition'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedHand(hand)}
                      className="flex w-full flex-col items-center gap-1.5 transition active:scale-95"
                    >
                      <span className="text-[10px] font-black uppercase tracking-widest text-[#e3b26f]">
                        {hand === 'left' ? 'Sol El' : 'Sağ El'}
                      </span>
                      {weaponId !== null && weapon !== null && badge !== null ? (
                        <>
                          <div className="game-slot flex h-12 w-12 items-center justify-center rounded-xl">
                            <WeaponIcon weaponId={weaponId} className="h-8 w-8" />
                          </div>
                          <span className="game-text-shadow truncate text-xs font-extrabold text-[#fef3c7]">
                            {weapon.name}
                          </span>
                          <div className="flex items-center gap-1">
                            <span
                              className={`rounded border px-1.5 py-[1px] text-[9px] font-black uppercase leading-none ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                            <span className="font-mono text-[10px] font-black text-[#fde68a]">
                              {dmg}
                            </span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-dashed border-[#9e9482]/50 bg-[#14110d]/70">
                            <span className="text-lg font-black text-[#7d7362]">
                              —
                            </span>
                          </div>
                          <span className="game-text-shadow truncate text-xs font-extrabold text-[#9e9482]">
                            Boş El
                          </span>
                          <span className="rounded border border-[#9e9482]/35 bg-[#1a1612]/80 px-1.5 py-[1px] text-[9px] font-bold uppercase leading-none text-[#9e9482]">
                            Silah Yok
                          </span>
                        </>
                      )}
                    </button>

                    {weaponId !== null && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEquipWeapon(effectiveUnitId, hand, null);
                        }}
                        className="game-btn-crimson mt-0.5 w-full rounded-lg py-1 text-[10px] font-black uppercase tracking-wide"
                      >
                        Bırak
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Active Synergy Banner */}
            {synergyNotes.length > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-[#f6c95e]/45 bg-gradient-to-r from-[#3a2a14]/90 to-[#241b10]/90 px-2.5 py-2 shadow-inner">
                <SparkBoltIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#fde047]" />
                <div className="flex flex-col gap-0.5">
                  {synergyNotes.map((note) => (
                    <p
                      key={note}
                      className="text-[11px] font-bold leading-snug text-[#fef3c7]"
                    >
                      {note}
                    </p>
                  ))}
                </div>
              </div>
            )}

            {/* Weapon Armory Picker */}
            <div className="flex items-center gap-2 pt-0.5">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent to-[#9aa6b2]/40" />
              <span className="game-text-shadow text-[10px] font-black uppercase tracking-widest text-[#cbd5e1]">
                {selectedHand === 'left' ? 'Sol El' : 'Sağ El'} Cephanelik
              </span>
              <div className="h-px flex-1 bg-gradient-to-l from-transparent to-[#9aa6b2]/40" />
            </div>

            <div className="flex flex-col gap-1.5">
              {WEAPON_IDS.map((weaponId) => {
                const weapon = WEAPONS[weaponId];
                const isUnlocked = unlockedWeapons.includes(weaponId);
                const isEquippedInSelectedHand = equippedWeaponId === weaponId;
                const badge = EFFECT_BADGE[weapon.effectType];
                const dmg = getEffectiveWeaponDamage(weaponId, upgrades);

                return (
                  <button
                    key={weaponId}
                    type="button"
                    disabled={!isUnlocked}
                    onClick={() =>
                      onEquipWeapon(
                        effectiveUnitId,
                        selectedHand,
                        isEquippedInSelectedHand ? null : weaponId
                      )
                    }
                    className={
                      isEquippedInSelectedHand
                        ? 'game-card-active flex items-center gap-2.5 rounded-xl p-2 text-left'
                        : isUnlocked
                          ? 'game-card flex items-center gap-2.5 rounded-xl p-2 text-left transition active:scale-[0.98]'
                          : 'game-card flex items-center gap-2.5 rounded-xl p-2 text-left opacity-55'
                    }
                  >
                    <div className="game-slot flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                      <WeaponIcon
                        weaponId={weaponId}
                        className={`h-6 w-6 ${isUnlocked ? '' : 'grayscale'}`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="game-text-shadow truncate text-xs font-extrabold text-[#fef3c7]">
                          {weapon.name}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-[1px] text-[9px] font-black uppercase leading-none ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] font-semibold text-[#b5aa95]">
                        Hsr {dmg} • {weapon.cooldown.toFixed(2)}s
                      </p>
                    </div>

                    {isEquippedInSelectedHand ? (
                      <span className="game-btn-crimson shrink-0 rounded-lg px-2.5 py-1.5 text-[10px] font-black uppercase">
                        Bırak
                      </span>
                    ) : isUnlocked ? (
                      <span className="game-btn-teal shrink-0 rounded-lg px-2.5 py-1.5 text-[10px] font-black uppercase">
                        Kuşan
                      </span>
                    ) : (
                      <span className="game-btn-disabled flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-bold">
                        <LockIcon className="h-3 w-3" />
                        <span>Kilitli</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
