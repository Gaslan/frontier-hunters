import type {
  CampStationId,
  CompanionId,
  ResourceType,
  UnitRoleId,
  UpgradeId,
  WeaponId,
} from '../core/types';

interface IconProps {
  className?: string;
}

export function ResourceIcon({
  type,
  className = 'h-4 w-4',
}: {
  type: ResourceType;
  className?: string;
}) {
  if (type === 'gold') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" fill="#a87008" stroke="#241506" strokeWidth="1.8" />
        <circle cx="12" cy="11.5" r="7.5" fill="#f6c942" />
        <circle cx="12" cy="11.5" r="5.2" fill="none" stroke="#b87d0d" strokeWidth="1.2" />
        <path d="M9.5 7.5a5 5 0 0 1 5-1" stroke="#fff7c2" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        <path d="M12 8.5l1.1 2.2 2.4.3-1.8 1.6.5 2.4-2.2-1.2-2.2 1.2.5-2.4-1.8-1.6 2.4-.3z" fill="#c98910" />
      </svg>
    );
  }
  if (type === 'iron') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M4 15.5l4.2-7h7.6l4.2 7-2.2 3H6.2z" fill="#707e8c" stroke="#181c20" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M8.2 8.5h7.6l1.7 3.8H6.5z" fill="#b8c6d4" stroke="#181c20" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M6.5 12.3h11l2.5 3.2-2.2 3H6.2l-2.2-3z" fill="#8898a8" opacity="0.6" />
        <path d="M9.2 10h5.4" stroke="#f1f5f9" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  // leather
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M6 5.5c2 1 4 1 6 0 2 1 4 1 6 0l1.5 3-1.2 3.5 1.7 5c-2.5 1.5-5.5 2-8 2s-5.5-.5-8-2l1.7-5L4.5 8.5z" fill="#9c6234" stroke="#22140a" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M7.5 8c1.5.6 3 .6 4.5 0 1.5.6 3 .6 4.5 0l.8 2-.9 2.2 1 3.2c-1.8 1-3.7 1.3-5.4 1.3s-3.6-.3-5.4-1.3l1-3.2-.9-2.2z" fill="#c08048" opacity="0.7" />
      <path d="M8 10.5l1.2 1m6.8-1l-1.2 1M12 8.5v7.5" stroke="#5b3416" strokeWidth="1.2" strokeLinecap="round" opacity="0.75" />
    </svg>
  );
}

export function StationIcon({
  station,
  className = 'h-6 w-6',
}: {
  station: CampStationId;
  className?: string;
}) {
  if (station === 'campfire') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M5 19.5l14-4M5 15.5l14 4" stroke="#5b361a" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M5 19.5l14-4M5 15.5l14 4" stroke="#24150a" strokeWidth="1" strokeLinecap="round" opacity="0.5" />
        <path d="M12 3c2 3.2 5.8 5.2 5.8 9.4A5.8 5.8 0 0 1 6.2 12.4c0-2.6 1.6-4.4 2.8-5.5.3 1.4 1 2.2 1.8 2.4-.2-2.6.5-4.8 1.2-6.3z" fill="#ea580c" stroke="#241106" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M12 8.5c1.1 1.7 2.8 2.8 2.8 4.8a2.8 2.8 0 0 1-5.6 0c0-1.9 1.6-3.1 2.8-4.8z" fill="#facc15" />
        <ellipse cx="12" cy="14.2" rx="1.4" ry="1.8" fill="#fef9c3" />
      </svg>
    );
  }
  if (station === 'anvil') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M8 18.5h8l1.2 2H6.8z" fill="#525c66" stroke="#181c20" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M9.5 14h5l.8 4.5H8.7z" fill="#64707d" stroke="#181c20" strokeWidth="1.4" />
        <path d="M3.5 9.5h13.5l4 1.6-4 3.2H7.5c-2.5 0-3.8-2-4-4.8z" fill="#46505a" stroke="#14181c" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M4.8 10.6h12" stroke="#b8c6d4" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M6.5 3.5l5.5 4.8" stroke="#7d4f2a" strokeWidth="2.2" strokeLinecap="round" />
        <rect x="4" y="2.2" width="5.2" height="3.8" rx="1" transform="rotate(-38 6.6 4.1)" fill="#9aa8b6" stroke="#181c20" strokeWidth="1.2" />
      </svg>
    );
  }
  // kennel
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <ellipse cx="6.2" cy="9.5" rx="2.3" ry="2.8" transform="rotate(-22 6.2 9.5)" fill="#c98f5a" stroke="#24150a" strokeWidth="1.5" />
      <ellipse cx="9.8" cy="6.2" rx="2.2" ry="2.9" transform="rotate(-8 9.8 6.2)" fill="#c98f5a" stroke="#24150a" strokeWidth="1.5" />
      <ellipse cx="14.2" cy="6.2" rx="2.2" ry="2.9" transform="rotate(8 14.2 6.2)" fill="#c98f5a" stroke="#24150a" strokeWidth="1.5" />
      <ellipse cx="17.8" cy="9.5" rx="2.3" ry="2.8" transform="rotate(22 17.8 9.5)" fill="#c98f5a" stroke="#24150a" strokeWidth="1.5" />
      <path d="M12 10.5c3.4 0 5.6 2.8 5.6 5.6 0 2.1-1.6 3.5-3.4 3.5-.9 0-1.5-.4-2.2-.4s-1.3.4-2.2.4c-1.8 0-3.4-1.4-3.4-3.5 0-2.8 2.2-5.6 5.6-5.6z" fill="#d9a16c" stroke="#24150a" strokeWidth="1.6" />
      <path d="M10.2 13a3 2 0 0 1 3.6 0" stroke="#f7dec2" strokeWidth="1.2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function WeaponIcon({
  weaponId,
  className = 'h-7 w-7',
}: {
  weaponId: WeaponId;
  className?: string;
}) {
  if (weaponId === 'hunting_knife') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M4.5 19.5l4-4" stroke="#6e4423" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M7 13.5l3.5 3.5" stroke="#d4a34c" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M9.5 14.5l9.5-9.5-1.5 6.5-5 5z" fill="#cbd5e1" stroke="#181c20" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M11 13.2l6.2-6.2" stroke="#f8fafc" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }
  if (weaponId === 'hand_axe') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M5.5 19.5L16.5 7" stroke="#754925" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M11.5 6.5c2.2-2.2 5.8-2.4 8.2.2L17 12.2l-3.6-2.4z" fill="#b0bac5" stroke="#181c20" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M12.5 6.8c2-1.4 4.6-1.4 6.4.4" stroke="#f8fafc" strokeWidth="1.3" strokeLinecap="round" fill="none" />
      </svg>
    );
  }
  if (weaponId === 'short_bow') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M6.5 5l11 14" stroke="#e5dec9" strokeWidth="1.3" />
        <path d="M6.5 5c5.8 0 11 4.2 11 14" stroke="#7d4f2a" strokeWidth="3" strokeLinecap="round" fill="none" />
        <path d="M6.5 5c5.8 0 11 4.2 11 14" stroke="#24150a" strokeWidth="0.9" strokeLinecap="round" fill="none" opacity="0.5" />
        <path d="M5 19L18.5 5.5" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M19.5 4.5l-4.2.8 3.4 3.4z" fill="#f1f5f9" stroke="#181c20" strokeWidth="1" />
      </svg>
    );
  }
  if (weaponId === 'hunting_spear') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M4 20l11.5-11.5" stroke="#754925" strokeWidth="2.8" strokeLinecap="round" />
        <path d="M20.5 3.5l-7.5 3 4.5 4.5z" fill="#cbd5e1" stroke="#181c20" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M15 8.5l-2 2" stroke="#c93b39" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M19 5l-3.8 1.5" stroke="#f8fafc" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (weaponId === 'iron_mace') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M5 19l9.5-9.5" stroke="#634025" strokeWidth="3" strokeLinecap="round" />
        <circle cx="15.8" cy="8.2" r="4.6" fill="#7c8a99" stroke="#181c20" strokeWidth="1.6" />
        <path d="M15.8 1.8v2M22.2 8.2h-2M20.2 3.8l-1.4 1.4M11.4 3.8l1.4 1.4M20.2 12.6l-1.4-1.4" stroke="#f1f5f9" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="14.5" cy="6.8" r="1.3" fill="#e2e8f0" />
      </svg>
    );
  }
  // heavy_axe
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M4.5 19.5L18 6" stroke="#523018" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M10.8 5.2c1.8-2.2 5-2.6 7.8-.2L14 10.6z" fill="#b0bac5" stroke="#181c20" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M18.8 13.2c2.2-1.8 2.6-5 .2-7.8L13.4 10z" fill="#9aa8b6" stroke="#181c20" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M11.8 5.2c1.8-1.5 4.2-1.6 6 .2M18.8 12.2c1.5-1.8 1.6-4.2-.2-6" stroke="#fef3c7" strokeWidth="1.4" strokeLinecap="round" fill="none" />
      <circle cx="14.5" cy="9.5" r="1.6" fill="#d4a34c" stroke="#24150a" strokeWidth="1" />
    </svg>
  );
}

export function UpgradeIcon({
  upgradeId,
  className = 'h-7 w-7',
}: {
  upgradeId: UpgradeId;
  className?: string;
}) {
  if (upgradeId === 'leader_hp') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M12 20.5s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.5a4.3 4.3 0 0 1 7.5 3c0 5.6-7.5 10-7.5 10z" fill="#dc3535" stroke="#260b0b" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M7.5 9.8a2.3 2.3 0 0 1 2.2-1.8" stroke="#fecaca" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      </svg>
    );
  }
  if (upgradeId === 'leader_regen') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M12 20.5s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.5a4.3 4.3 0 0 1 7.5 3c0 5.6-7.5 10-7.5 10z" fill="#3fa856" stroke="#122b18" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M12 9.4v5.8M9.1 12.3h5.8" stroke="#fef3c7" strokeWidth="2.1" strokeLinecap="round" />
      </svg>
    );
  }
  if (upgradeId === 'leader_speed') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M7 5h5.5l1 7.5 5 2.3c1.2.6 1.5 2 .8 3.2l-.7 1H6.5c-1.1 0-2-.9-2-2v-3L7 5z" fill="#c08448" stroke="#24150a" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M3 8.5h3M2.2 12h2.5" stroke="#fde68a" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M6.5 16.5h11.5" stroke="#5b3416" strokeWidth="1.4" />
      </svg>
    );
  }
  if (upgradeId === 'cargo_capacity') {
    return <BackpackIcon className={className} />;
  }
  if (upgradeId === 'kennel_level') {
    return <StationIcon station="kennel" className={className} />;
  }
  const map: Partial<Record<UpgradeId, WeaponId>> = {
    weapon_hunting_knife: 'hunting_knife',
    weapon_hand_axe: 'hand_axe',
    weapon_short_bow: 'short_bow',
    weapon_hunting_spear: 'hunting_spear',
    weapon_iron_mace: 'iron_mace',
    weapon_heavy_axe: 'heavy_axe',
  };
  return <WeaponIcon weaponId={map[upgradeId] ?? 'hand_axe'} className={className} />;
}

export function UnitRoleIcon({
  roleId,
  className = 'h-6 w-6',
}: {
  roleId: UnitRoleId | string;
  className?: string;
}) {
  if (roleId === 'archer') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M5 18c0-6 3-11 7-13 4 2 7 7 7 13H5z" fill="#3b5e38" stroke="#182416" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="12" cy="13" r="4" fill="#d6b798" stroke="#24150a" strokeWidth="1.3" />
        <path d="M16 7l4-4-2 5z" fill="#d84b49" stroke="#24110b" strokeWidth="1" />
      </svg>
    );
  }
  if (roleId === 'axeman') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M5 16c0-4.5 3-8 7-8s7 3.5 7 8v3H5z" fill="#8b735f" stroke="#241a12" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M6 10L3.5 5.5 8.5 8M18 10l2.5-4.5L15.5 8" fill="#e5dec9" stroke="#241a12" strokeWidth="1.3" strokeLinejoin="round" />
        <rect x="7.5" y="13" width="9" height="4" rx="1.5" fill="#d6b798" stroke="#24150a" strokeWidth="1.1" />
      </svg>
    );
  }
  if (roleId === 'trapper') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <ellipse cx="12" cy="11.5" rx="9" ry="2.8" fill="#524833" stroke="#1e1a12" strokeWidth="1.5" />
        <rect x="7.5" y="5" width="9" height="6.5" rx="2.5" fill="#7c6e50" stroke="#1e1a12" strokeWidth="1.5" />
        <rect x="7.6" y="9.2" width="8.8" height="2" fill="#a62c2b" />
        <circle cx="12" cy="15.8" r="3.6" fill="#d6b798" stroke="#24150a" strokeWidth="1.3" />
      </svg>
    );
  }
  if (roleId === 'guard') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M5.5 14a6.5 6.5 0 0 1 13 0v4.5h-13z" fill="#8592a1" stroke="#1b2026" strokeWidth="1.6" />
        <path d="M10.5 4h3v6h-3z" fill="#c93b39" stroke="#24110b" strokeWidth="1" />
        <rect x="5" y="12.5" width="14" height="3" rx="1" fill="#4f5964" stroke="#1b2026" strokeWidth="1.3" />
        <path d="M8.5 8.5a4 4 0 0 1 4-2" stroke="#e2eaf2" strokeWidth="1.4" strokeLinecap="round" fill="none" />
      </svg>
    );
  }
  // leader
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M5 18c0-6.5 3-12 7-13.5 4 1.5 7 7 7 13.5z" fill="#4a3728" stroke="#1e140c" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="12" cy="12.5" r="4.2" fill="#d6b798" stroke="#24150a" strokeWidth="1.3" />
      <path d="M6.5 16.5c2 1.2 9 1.2 11 0v3h-11z" fill="#c93b39" stroke="#24110b" strokeWidth="1.3" />
    </svg>
  );
}

export function CompanionIcon({
  companionId,
  className = 'h-7 w-7',
}: {
  companionId: CompanionId;
  className?: string;
}) {
  if (companionId === 'hound') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M6 10L4.5 5l4.5 2.5M18 10l1.5-5L15 7.5" fill="#9c7e56" stroke="#24190e" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="12" cy="12.8" r="6.5" fill="#dec59d" stroke="#24190e" strokeWidth="1.6" />
        <ellipse cx="12" cy="15.2" rx="3.8" ry="2.8" fill="#3a3028" />
        <circle cx="9.5" cy="11.2" r="1.1" fill="#1f1712" />
        <circle cx="14.5" cy="11.2" r="1.1" fill="#1f1712" />
        <circle cx="12" cy="14.2" r="1.2" fill="#15100c" />
      </svg>
    );
  }
  if (companionId === 'wolf') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path d="M6.5 9.5L5.5 3.5l4.8 3.2M17.5 9.5l1-6-4.8 3.2" fill="#5b646d" stroke="#1b2024" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M12 6.5l6 4.2 1.2 4.5L12 19.5l-7.2-4.3L6 10.7z" fill="#828d98" stroke="#1b2024" strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="9.3" cy="11.8" r="1.1" fill="#facc15" />
        <circle cx="14.7" cy="11.8" r="1.1" fill="#facc15" />
        <path d="M10.4 15.2h3.2l-1.6 1.7z" fill="#1e2429" />
      </svg>
    );
  }
  // hawk
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M2 10.5c3.5-2 6.5-1.8 10 0 3.5-1.8 6.5-2 10 0-2.5 3.2-5 4.8-7.6 5.2L12 19l-2.4-3.3C7 15.3 4.5 13.7 2 10.5z" fill="#6b513b" stroke="#22170e" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="12" cy="9.5" r="2.8" fill="#f1f5f9" stroke="#22170e" strokeWidth="1.3" />
      <path d="M10.8 10.6l1.2 2 1.2-2z" fill="#f4c430" stroke="#22170e" strokeWidth="0.9" />
    </svg>
  );
}

export function HeartIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 20.5s-7.5-4.5-7.5-10a4.2 4.2 0 0 1 7.5-2.7 4.2 4.2 0 0 1 7.5 2.7c0 5.5-7.5 10-7.5 10z" fill="#54c24d" stroke="#142611" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M7.5 10a2.2 2.2 0 0 1 2-1.7" stroke="#dcfce7" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function BackpackIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M9 6V5a3 3 0 0 1 6 0v1" stroke="#3b2310" strokeWidth="2.2" fill="none" />
      <rect x="5" y="6.5" width="14" height="13.5" rx="3.5" fill="#c88b47" stroke="#24150a" strokeWidth="1.7" />
      <path d="M5 11.5h14" stroke="#5b3416" strokeWidth="1.8" />
      <rect x="8.5" y="13.5" width="7" height="4.2" rx="1.2" fill="#9c6234" stroke="#24150a" strokeWidth="1.2" />
      <rect x="11" y="10.2" width="2" height="3" rx="0.6" fill="#f4c430" stroke="#24150a" strokeWidth="0.8" />
    </svg>
  );
}

export function InventoryIcon({ className = 'h-6 w-6' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {/* Top arched chest/satchel lid */}
      <path
        d="M4.5 9.5C4.5 6.8 6.8 5 12 5s7.5 1.8 7.5 4.5v2H4.5v-2z"
        fill="#a96b34"
        stroke="#24150a"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* Lower body */}
      <rect
        x="4.5"
        y="11"
        width="15"
        height="8.5"
        rx="2"
        fill="#824d22"
        stroke="#24150a"
        strokeWidth="1.6"
      />
      {/* Vertical bronze straps */}
      <path
        d="M8 5.8v13.5M16 5.8v13.5"
        stroke="#d4a34c"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {/* Horizontal rim band */}
      <path d="M4.5 11.2h15" stroke="#24150a" strokeWidth="1.6" />
      {/* Center gold clasp */}
      <rect
        x="10.1"
        y="9.6"
        width="3.8"
        height="4.6"
        rx="1"
        fill="#f6c942"
        stroke="#24150a"
        strokeWidth="1.3"
      />
      <circle cx="12" cy="12" r="0.8" fill="#4a280a" />
    </svg>
  );
}

export function LockIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M7.5 11V8a4.5 4.5 0 0 1 9 0v3" stroke="#d9d0bd" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="#9c7a44" stroke="#1f150a" strokeWidth="1.6" />
      <circle cx="12" cy="15.2" r="1.6" fill="#1f150a" />
    </svg>
  );
}

export function SkullIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M6.5 11.5a5.5 5.5 0 1 1 11 0c0 2.1-1.1 3.7-2.5 4.6V19H9v-2.9c-1.4-.9-2.5-2.5-2.5-4.6z" fill="#f1ece1" stroke="#261414" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="9.8" cy="11.5" r="1.4" fill="#991b1b" />
      <circle cx="14.2" cy="11.5" r="1.4" fill="#991b1b" />
      <path d="M12 13.5l-.8 1.5h1.6z" fill="#261414" />
    </svg>
  );
}

export function SparkBoltIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M13 2L4 13h7l-1 9 10-12h-7l1-8z" />
    </svg>
  );
}

export function ResetIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

export function AudioIcon({
  muted,
  className = 'h-3.5 w-3.5',
}: {
  muted: boolean;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5L6 9H2v6h4l5 4V5z" />
      {muted ? (
        <>
          <line x1="22" y1="9" x2="16" y2="15" />
          <line x1="16" y1="9" x2="22" y2="15" />
        </>
      ) : (
        <>
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </>
      )}
    </svg>
  );
}
