import type {
  CompanionConfig,
  CompanionId,
  EnemyConfig,
  EnemyPowerProfile,
  EnemyTypeId,
  FormationOffset,
  FormationSlot,
  LeaderBonusStatType,
  SquadMemberConfig,
  SquadMemberId,
  UpgradeConfig,
  UpgradeId,
  Vec2,
  WeaponConfig,
  WeaponId,
  ZoneConfig,
  ZoneId,
} from './types';

export const WORLD_MIN_X = -3200;
export const WORLD_MAX_X = 3200;
export const WORLD_MIN_Y = -3200;
export const WORLD_MAX_Y = 3200;
export const WORLD_WIDTH = WORLD_MAX_X - WORLD_MIN_X;
export const WORLD_HEIGHT = WORLD_MAX_Y - WORLD_MIN_Y;
export const CHUNK_SIZE = 800;
export const CAMP_CENTER_X = 0;
export const CAMP_CENTER_Y = 0;
export const CAMP_CENTER: Readonly<Vec2> = { x: CAMP_CENTER_X, y: CAMP_CENTER_Y };
export const CAMP_RADIUS = 220;
export const FOG_GRID_SIZE = 64;
export const FOG_REVEAL_RADIUS = 450;
export const FOG_INITIAL_CAMP_REVEAL_RADIUS = 550;
export const FOG_ROAD_ENTRANCE_REVEAL_RADIUS = 260;
export const FOG_GATE_UNLOCK_REVEAL_RADIUS = 480;
export const WAYPOINT_CLEAR_DISTANCE = 130;
export const ROAD_SPEED_BONUS = 0.10;
export const GATE_BARRIER_PADDING = 20;
export const GATE_INTERACT_DISTANCE = 200;
export const GATE_PASS_WIDTH = 220;
export const GATE_THICKNESS = 48;
export const GATE_RING_DISTANCE = 500;
export const SQUAD_RECOVERY_DISTANCE = 360;
export const COMPANION_BODY_RADIUS = 12;
export const WORLD_MAP_SEED = 42;
export const STATIC_GRID_CELL_SIZE = 200;
export const LEADER_ZONE3_COMPANION_SLOTS = 2;
export const BOSS_SLAM_VFX_DURATION = 0.35;
export const MAX_LOOT_STACKS_PER_RESOURCE = 5;
export const LEADER_BASE_SPEED = 110;
export const UNIT_BODY_RADIUS = 18;
export const COMBAT_STANDOFF_GAP = 16;
export const ENEMY_STANDOFF_PUSH_SPEED = 140;
export const ENEMY_SEPARATION_GAP = 6;
export const ENEMY_COMBAT_YIELD_SPEED = 20;
export const BOSS_COMBAT_YIELD_SPEED = 8;
export const LEADER_BASE_HP = 120;
export const LEADER_BASE_HP_REGEN = 0.25;
export const LEADER_HP_REGEN_STEP = 0.5;
export const LEADER_CAMP_HEAL_PER_SEC = 45;
export const LEADER_DEATH_HOLD_DURATION = 4.0;
export const LEADER_RESPAWN_PAN_DURATION = 1.0;
export const LEADER_RESPAWN_DELAY =
  LEADER_DEATH_HOLD_DURATION + LEADER_RESPAWN_PAN_DURATION;
export const LEADER_BASE_PICKUP_RADIUS = 110;
export const LEADER_BASE_CARGO_CAPACITY = 20;

export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.1;
export const CAMERA_LERP_SPEED = 8;
export const HUD_UPDATE_INTERVAL_MS = 100;
export const JOYSTICK_MAX_RADIUS = 56;
export const JOYSTICK_DEADZONE = 4;

export const SPATIAL_CELL_SIZE = 160;
export const LEADER_UNIT_ID = 'leader';
export const LEADER_DEFAULT_LEFT_WEAPON: WeaponId = 'hunting_knife';
export const LEADER_DEFAULT_RIGHT_WEAPON: WeaponId = 'hand_axe';

export const WEAPON_IDS: readonly WeaponId[] = [
  'hunting_knife',
  'hand_axe',
  'short_bow',
  'hunting_spear',
  'iron_mace',
  'heavy_axe',
];

export const INITIAL_UNLOCKED_WEAPONS: readonly WeaponId[] = [
  'hunting_knife',
  'hand_axe',
];

export const BLEED_HIT_THRESHOLD = 4;
export const BLEED_BURST_BONUS = 0.2;
export const PIERCE_LINE_PADDING = 18;
export const IRON_MACE_STUN_DURATION = 0.45;
export const IRON_MACE_BOSS_STUN_MULTIPLIER = 0.5;
export const HEAVY_AXE_BOSS_KNOCKBACK_DISTANCE = 14;

export const WEAPONS: Readonly<Record<WeaponId, WeaponConfig>> = {
  hunting_knife: {
    id: 'hunting_knife',
    name: 'Av Bıçağı',
    damage: 16,
    cooldown: 0.65,
    range: 140,
    maxTargets: 1,
    arcAngle: Math.PI / 3,
    animType: 'thrust',
    animDuration: 0.42,
    impactRatio: 0.42,
    unlockCostIron: 0,
    effectType: 'bleed_on_4th',
    effectDuration: 3.5,
    effectValue: 8,
    description: 'Hızlı saplama • Her 4. vuruşta 8 DPS Kanama (3.5 sn)',
  },
  hand_axe: {
    id: 'hand_axe',
    name: 'El Baltası',
    damage: 38,
    cooldown: 1.18,
    range: 155,
    maxTargets: 2,
    arcAngle: Math.PI * 0.75,
    animType: 'chop',
    animDuration: 0.68,
    impactRatio: 0.5,
    unlockCostIron: 0,
    effectType: 'cleave',
    description: 'Ön konide 2 hedefe geniş alan savuruşu',
  },
  short_bow: {
    id: 'short_bow',
    name: 'Kısa Yay',
    damage: 22,
    cooldown: 1.35,
    range: 325,
    maxTargets: 1,
    arcAngle: Math.PI / 8,
    animType: 'shoot',
    animDuration: 0.5,
    impactRatio: 0.38,
    unlockCostIron: 18,
    effectType: 'slow',
    effectDuration: 2.5,
    effectValue: 0.2,
    description: 'Uzun menzil • Hedefi 2.5 sn %20 yavaşlatır',
  },
  heavy_axe: {
    id: 'heavy_axe',
    name: 'Ağır Balta',
    damage: 56,
    cooldown: 1.95,
    range: 170,
    maxTargets: 2,
    arcAngle: Math.PI * 0.85,
    animType: 'chop',
    animDuration: 0.88,
    impactRatio: 0.52,
    unlockCostIron: 80,
    effectType: 'knockback',
    knockbackDistance: 42,
    description: 'Geri itme (42px) • Kanayan hedefe +%20 bitirici hasar',
  },
  iron_mace: {
    id: 'iron_mace',
    name: 'Demir Gürz',
    damage: 46,
    cooldown: 1.75,
    range: 155,
    maxTargets: 1,
    arcAngle: Math.PI * 0.65,
    animType: 'swing',
    animDuration: 0.8,
    impactRatio: 0.48,
    unlockCostIron: 55,
    effectType: 'armor_break',
    effectDuration: 4.0,
    effectValue: 0.25,
    description: 'Zırh Kırma (+%25 hasar, 4 sn) ve 0.45 sn sersemletme',
  },
  hunting_spear: {
    id: 'hunting_spear',
    name: 'Av Mızrağı',
    damage: 35,
    cooldown: 1.48,
    range: 230,
    maxTargets: 3,
    arcAngle: Math.PI / 6,
    animType: 'thrust',
    animDuration: 0.54,
    impactRatio: 0.44,
    unlockCostIron: 35,
    effectType: 'pierce',
    description: 'Düz hat boyunca en fazla 3 hedefi deler',
  },
};

export const SQUAD_MEMBER_IDS: readonly SquadMemberId[] = [
  'archer',
  'axeman',
  'trapper',
  'guard',
];

export const SQUAD_MEMBERS: Readonly<Record<SquadMemberId, SquadMemberConfig>> = {
  archer: {
    id: 'archer',
    name: 'Okçu',
    roleLabel: 'Korucu',
    unlockCostGold: 35,
    maxHp: 90,
    speed: 115,
    formationSlot: 'back_left',
    defaultLeftWeapon: 'short_bow',
    defaultRightWeapon: 'hunting_knife',
    passiveDescription: 'Ekip menzilli hasarı +%10',
  },
  axeman: {
    id: 'axeman',
    name: 'Baltacı',
    roleLabel: 'Öncü',
    unlockCostGold: 85,
    maxHp: 170,
    speed: 110,
    formationSlot: 'front_left',
    defaultLeftWeapon: 'heavy_axe',
    defaultRightWeapon: 'iron_mace',
    passiveDescription: 'Ekip yakın dövüş hasarı +%15',
  },
  trapper: {
    id: 'trapper',
    name: 'Tuzakçı',
    roleLabel: 'Avcı',
    unlockCostGold: 135,
    maxHp: 115,
    speed: 120,
    formationSlot: 'back_right',
    defaultLeftWeapon: 'short_bow',
    defaultRightWeapon: 'hunting_spear',
    passiveDescription: 'Ekip saldırı hızı +%10',
  },
  guard: {
    id: 'guard',
    name: 'Kıdemli Muhafız',
    roleLabel: 'Muhafız',
    unlockCostGold: 230,
    maxHp: 210,
    speed: 110,
    formationSlot: 'front_right',
    defaultLeftWeapon: 'iron_mace',
    defaultRightWeapon: 'hunting_spear',
    passiveDescription: 'Ekip maksimum canı +%15',
  },
};

export const FORMATION_OFFSETS: Readonly<Record<FormationSlot, FormationOffset>> = {
  front_left: { forward: 45, side: -55 },
  front_right: { forward: 45, side: 55 },
  back_left: { forward: -65, side: -60 },
  back_right: { forward: -65, side: 60 },
};

export const SQUAD_RESPAWN_DELAY = 10.0;
export const SQUAD_SEPARATION_RADIUS = 38;
export const SQUAD_FORMATION_ANGLE_LERP = 6.0;
export const SQUAD_FOLLOW_LERP_SPEED = 7.5;
export const SQUAD_CATCHUP_SPEED_MULTIPLIER = 1.35;
export const SQUAD_SEPARATION_STRENGTH = 240;
export const SQUAD_CAMP_HEAL_PER_SEC = 45;
export const SQUAD_PASSIVE_RANGED_DAMAGE_BONUS = 0.1;
export const SQUAD_PASSIVE_MELEE_DAMAGE_BONUS = 0.15;
export const SQUAD_PASSIVE_ATTACK_SPEED_BONUS = 0.1;
export const SQUAD_PASSIVE_MAX_HP_BONUS = 0.15;
export const LEADER_MAX_COMPANION_SLOTS = 1;
export const SQUAD_MEMBER_MAX_COMPANION_SLOTS = 1;

export const ZONE_IDS: readonly ZoneId[] = [1, 2, 3, 4];

export const ZONES: Readonly<Record<ZoneId, ZoneConfig>> = {
  1: {
    id: 1,
    direction: 'Kuzey',
    name: 'Sınır Ormanı',
    groundColor: 0x3b3f30,
    accentColor: 0x2f4328,
    bossId: 'boss_redback',
    gateCost: { leather: 0, iron: 0, gold: 0 },
    patrolAnchor: { x: 0, y: -1100 },
  },
  2: {
    id: 2,
    direction: 'Doğu',
    name: 'Eski Taş Ocağı',
    groundColor: 0x47433b,
    accentColor: 0x615b50,
    bossId: 'boss_ironjaw',
    gateCost: { leather: 155, iron: 145, gold: 250 },
    patrolAnchor: { x: 1200, y: 0 },
  },
  3: {
    id: 3,
    direction: 'Batı',
    name: 'Göl Kıyısı & Bataklık',
    groundColor: 0x323b37,
    accentColor: 0x263438,
    bossId: 'boss_canyon_juggernaut',
    gateCost: { leather: 560, iron: 650, gold: 1000 },
    patrolAnchor: { x: -1200, y: 0 },
  },
  4: {
    id: 4,
    direction: 'Güney',
    name: 'Kızıl Kanyon & Karlı Zirve',
    groundColor: 0x564137,
    accentColor: 0x9aa8b3,
    bossId: 'boss_frost_warlord',
    gateCost: { leather: 1700, iron: 1750, gold: 2800 },
    patrolAnchor: { x: 0, y: 1250 },
  },
};

export const BOSS_IDS: readonly EnemyTypeId[] = [
  'boss_redback',
  'boss_ironjaw',
  'boss_canyon_juggernaut',
  'boss_frost_warlord',
];

export const ENEMIES: Readonly<Record<EnemyTypeId, EnemyConfig>> = {
  // Zone 1 — Sınır Ormanı
  wild_boar: {
    id: 'wild_boar',
    name: 'Yaban Domuzu',
    zoneId: 1,
    isBoss: false,
    maxHp: 75,
    speed: 65,
    damage: 8,
    radius: 20,
    attackRange: 60,
    attackCooldown: 1.2,
    aggroRange: 105,
    leashRange: 380,
    respawnDelay: 18,
    drops: { leather: 7, iron: 0, gold: 4 },
  },
  bandit_rookie: {
    id: 'bandit_rookie',
    name: 'Acemi Haydut',
    zoneId: 1,
    isBoss: false,
    maxHp: 110,
    speed: 72,
    damage: 12,
    radius: 20,
    attackRange: 62,
    attackCooldown: 1.1,
    aggroRange: 110,
    leashRange: 420,
    respawnDelay: 20,
    drops: { leather: 0, iron: 7, gold: 4 },
  },
  boss_redback: {
    id: 'boss_redback',
    name: 'Kızıl Sırt',
    zoneId: 1,
    isBoss: true,
    maxHp: 950,
    speed: 86,
    damage: 24,
    radius: 32,
    attackRange: 74,
    attackCooldown: 1.1,
    aggroRange: 140,
    leashRange: 440,
    respawnDelay: 60,
    drops: { leather: 10, iron: 6, gold: 15 },
    telegraphDuration: 1.2,
    telegraphRadius: 95,
    telegraphDamage: 56,
    telegraphCooldown: 5.5,
  },

  // Zone 2 — Sisli Bataklık & Geçit
  swamp_bear: {
    id: 'swamp_bear',
    name: 'Bataklık Ayısı',
    zoneId: 2,
    isBoss: false,
    maxHp: 280,
    speed: 66,
    damage: 24,
    radius: 24,
    attackRange: 64,
    attackCooldown: 1.3,
    aggroRange: 105,
    leashRange: 400,
    respawnDelay: 22,
    drops: { leather: 22, iron: 0, gold: 11 },
  },
  poacher: {
    id: 'poacher',
    name: 'Kaçak Avcı',
    zoneId: 2,
    isBoss: false,
    maxHp: 380,
    speed: 78,
    damage: 32,
    radius: 20,
    attackRange: 64,
    attackCooldown: 1.15,
    aggroRange: 115,
    leashRange: 440,
    respawnDelay: 24,
    drops: { leather: 0, iron: 21, gold: 17 },
  },
  boss_ironjaw: {
    id: 'boss_ironjaw',
    name: 'Demir Çene',
    zoneId: 2,
    isBoss: true,
    maxHp: 2600,
    speed: 82,
    damage: 64,
    radius: 34,
    attackRange: 76,
    attackCooldown: 1.2,
    aggroRange: 145,
    leashRange: 460,
    respawnDelay: 60,
    drops: { leather: 24, iron: 26, gold: 50 },
    telegraphDuration: 1.25,
    telegraphRadius: 110,
    telegraphDamage: 140,
    telegraphCooldown: 5.5,
  },

  // Zone 3 — Kayalık Kanyon
  canyon_puma: {
    id: 'canyon_puma',
    name: 'Kanyon Puması',
    zoneId: 3,
    isBoss: false,
    maxHp: 620,
    speed: 94,
    damage: 60,
    radius: 21,
    attackRange: 62,
    attackCooldown: 1.0,
    aggroRange: 115,
    leashRange: 450,
    respawnDelay: 26,
    drops: { leather: 28, iron: 0, gold: 14 },
  },
  shield_bandit: {
    id: 'shield_bandit',
    name: 'Kalkanlı Eşkıya',
    zoneId: 3,
    isBoss: false,
    maxHp: 880,
    speed: 72,
    damage: 78,
    radius: 23,
    attackRange: 64,
    attackCooldown: 1.25,
    aggroRange: 110,
    leashRange: 440,
    respawnDelay: 28,
    drops: { leather: 0, iron: 28, gold: 25 },
  },
  boss_canyon_juggernaut: {
    id: 'boss_canyon_juggernaut',
    name: 'Kanyon Zırhlısı',
    zoneId: 3,
    isBoss: true,
    maxHp: 5400,
    speed: 78,
    damage: 155,
    radius: 36,
    attackRange: 78,
    attackCooldown: 1.3,
    aggroRange: 150,
    leashRange: 480,
    respawnDelay: 60,
    drops: { leather: 80, iron: 90, gold: 170 },
    telegraphDuration: 1.3,
    telegraphRadius: 120,
    telegraphDamage: 340,
    telegraphCooldown: 5.5,
  },

  // Zone 4 — Karlı Kuzey Zirvesi
  white_wolf: {
    id: 'white_wolf',
    name: 'Beyaz Kurt',
    zoneId: 4,
    isBoss: false,
    maxHp: 1750,
    speed: 102,
    damage: 165,
    radius: 22,
    attackRange: 64,
    attackCooldown: 0.95,
    aggroRange: 120,
    leashRange: 480,
    respawnDelay: 30,
    drops: { leather: 92, iron: 0, gold: 46 },
  },
  northern_raider: {
    id: 'northern_raider',
    name: 'Kuzey Akıncısı',
    zoneId: 4,
    isBoss: false,
    maxHp: 2500,
    speed: 84,
    damage: 215,
    radius: 24,
    attackRange: 66,
    attackCooldown: 1.15,
    aggroRange: 115,
    leashRange: 480,
    respawnDelay: 32,
    drops: { leather: 0, iron: 94, gold: 80 },
  },
  boss_frost_warlord: {
    id: 'boss_frost_warlord',
    name: 'Buzul Savaş Beyi',
    zoneId: 4,
    isBoss: true,
    maxHp: 15500,
    speed: 84,
    damage: 420,
    radius: 38,
    attackRange: 80,
    attackCooldown: 1.25,
    aggroRange: 155,
    leashRange: 520,
    respawnDelay: 60,
    drops: { leather: 260, iron: 290, gold: 560 },
    telegraphDuration: 1.35,
    telegraphRadius: 130,
    telegraphDamage: 920,
    telegraphCooldown: 6.0,
  },
};

export const ENEMY_PATROL_RADIUS = 110;
export const ENEMY_PATROL_SPEED_MULTIPLIER = 0.4;
export const ENEMY_PATROL_WAIT_MIN = 1.1;
export const ENEMY_PATROL_WAIT_MAX = 2.8;
export const ENEMY_PATROL_MOVE_MIN = 1.5;
export const ENEMY_PATROL_MOVE_MAX = 3.2;
export const ENEMY_PATROL_TURN_RATE_MAX = 1.15;
export const ENEMY_PATROL_HOME_STEER_STRENGTH = 2.6;
export const ENEMY_PATROL_ARRIVE_EPSILON = 6;

export const STAT_CARRIER_PROFILES: Readonly<
  Record<LeaderBonusStatType, EnemyPowerProfile>
> = {
  hp: {
    stat: 'hp',
    hpMultiplier: 1.65,
    damageMultiplier: 1.2,
    speedMultiplier: 0.95,
    visualScaleMultiplier: 1.12,
  },
  regen: {
    stat: 'regen',
    hpMultiplier: 1.45,
    damageMultiplier: 1.25,
    speedMultiplier: 1.0,
    visualScaleMultiplier: 1.08,
  },
  speed: {
    stat: 'speed',
    hpMultiplier: 1.3,
    damageMultiplier: 1.3,
    speedMultiplier: 1.15,
    visualScaleMultiplier: 1.04,
  },
};

export const STAT_CARRIER_REWARDS_BY_ZONE: Readonly<
  Record<ZoneId, Readonly<Record<LeaderBonusStatType, number>>>
> = {
  1: { hp: 3, regen: 0.5, speed: 0.5 },
  2: { hp: 6, regen: 1.0, speed: 1.0 },
  3: { hp: 12, regen: 1.8, speed: 1.6 },
  4: { hp: 24, regen: 3.0, speed: 2.5 },
};

export const MAX_LEADER_BONUS_HP = 5000;
export const MAX_LEADER_BONUS_REGEN = 100;
export const MAX_LEADER_BONUS_SPEED = 80;

export const LOOT_SCATTER_RADIUS_MIN = 14;
export const LOOT_SCATTER_RADIUS_MAX = 34;
export const LOOT_FLY_DURATION = 0.25;
export const FLOATING_TEXT_DURATION = 1.2;

export const WEAPON_THRUST_DURATION = 0.42;
export const WEAPON_CHOP_DURATION = 0.68;
export const WEAPON_SWING_DURATION = 0.8;
export const WEAPON_THRUST_IMPACT_RATIO = 0.42;
export const WEAPON_CHOP_IMPACT_RATIO = 0.5;
export const WEAPON_SWING_IMPACT_RATIO = 0.48;
export const WEAPON_SHOOT_DURATION = 0.5;
export const ATTACK_VFX_DURATION = 0.28;
export const ARROW_VFX_DURATION = 0.14;
export const HIT_FLASH_DURATION = 0.12;
export const HIT_JITTER_DURATION = 0.14;

export const SAVE_VERSION = 1;
export const AUTOSAVE_INTERVAL_MS = 10_000;

export const UPGRADE_IDS: readonly UpgradeId[] = [
  'leader_hp',
  'leader_regen',
  'leader_speed',
  'cargo_capacity',
  'weapon_hunting_knife',
  'weapon_hand_axe',
  'weapon_short_bow',
  'weapon_hunting_spear',
  'weapon_iron_mace',
  'weapon_heavy_axe',
  'kennel_level',
];

export const UPGRADES: Readonly<Record<UpgradeId, UpgradeConfig>> = {
  leader_hp: {
    id: 'leader_hp',
    station: 'campfire',
    name: 'Dayanıklılık',
    description: '+20 Maks Can',
    resourceType: 'gold',
    baseCost: 8,
    costMultiplier: 1.18,
    maxLevel: 20,
    effectPerLevel: 20,
  },
  leader_regen: {
    id: 'leader_regen',
    station: 'campfire',
    name: 'Can Yenilenmesi',
    description: '+0.25 Can/sn (Kamp Dışı)',
    resourceType: 'gold',
    baseCost: 12,
    costMultiplier: 1.22,
    maxLevel: 15,
    effectPerLevel: 0.25,
  },
  leader_speed: {
    id: 'leader_speed',
    station: 'campfire',
    name: 'İzci Adımı',
    description: '+5 Hız',
    resourceType: 'gold',
    baseCost: 10,
    costMultiplier: 1.2,
    maxLevel: 15,
    effectPerLevel: 5,
  },
  cargo_capacity: {
    id: 'cargo_capacity',
    station: 'campfire',
    name: 'Sırt Çantası',
    description: '+8 Kargo',
    resourceType: 'gold',
    baseCost: 6,
    costMultiplier: 1.18,
    maxLevel: 20,
    effectPerLevel: 8,
  },
  weapon_hunting_knife: {
    id: 'weapon_hunting_knife',
    station: 'anvil',
    name: 'Av Bıçağı Bileme',
    description: '+4 Bıçak Hasarı',
    resourceType: 'iron',
    baseCost: 6,
    costMultiplier: 1.2,
    maxLevel: 20,
    effectPerLevel: 4,
  },
  weapon_hand_axe: {
    id: 'weapon_hand_axe',
    station: 'anvil',
    name: 'El Baltası Bileme',
    description: '+8 Balta Hasarı',
    resourceType: 'iron',
    baseCost: 8,
    costMultiplier: 1.2,
    maxLevel: 20,
    effectPerLevel: 8,
  },
  weapon_short_bow: {
    id: 'weapon_short_bow',
    station: 'anvil',
    name: 'Kısa Yay Bileme',
    description: '+5 Yay Hasarı',
    resourceType: 'iron',
    baseCost: 8,
    costMultiplier: 1.2,
    maxLevel: 20,
    effectPerLevel: 5,
  },
  weapon_hunting_spear: {
    id: 'weapon_hunting_spear',
    station: 'anvil',
    name: 'Av Mızrağı Bileme',
    description: '+7 Mızrak Hasarı',
    resourceType: 'iron',
    baseCost: 10,
    costMultiplier: 1.2,
    maxLevel: 20,
    effectPerLevel: 7,
  },
  weapon_iron_mace: {
    id: 'weapon_iron_mace',
    station: 'anvil',
    name: 'Demir Gürz Bileme',
    description: '+9 Gürz Hasarı',
    resourceType: 'iron',
    baseCost: 12,
    costMultiplier: 1.2,
    maxLevel: 20,
    effectPerLevel: 9,
  },
  weapon_heavy_axe: {
    id: 'weapon_heavy_axe',
    station: 'anvil',
    name: 'Ağır Balta Bileme',
    description: '+11 Ağır Balta Hasarı',
    resourceType: 'iron',
    baseCost: 14,
    costMultiplier: 1.2,
    maxLevel: 20,
    effectPerLevel: 11,
  },
  kennel_level: {
    id: 'kennel_level',
    station: 'kennel',
    name: 'Barınak & İz Sürme',
    description: '+15 Ganimet Menzili',
    resourceType: 'leather',
    baseCost: 6,
    costMultiplier: 1.22,
    maxLevel: 10,
    effectPerLevel: 15,
  },
};

export const COMPANION_IDS: readonly CompanionId[] = ['hound', 'wolf', 'hawk'];

export const COMPANIONS: Readonly<Record<CompanionId, CompanionConfig>> = {
  hound: {
    id: 'hound',
    name: 'Av Köpeği (Kangal)',
    role: 'Tank • Aggro',
    unlockCostLeather: 10,
    maxHp: 140,
    speed: 155,
    damage: 14,
    attackCooldown: 1.0,
    aggroRange: 135,
    leashRange: 175,
    isAirUnit: false,
    specialEffect: 'taunt',
    effectDuration: 3.0,
    effectValue: 0,
  },
  wolf: {
    id: 'wolf',
    name: 'Bozkurt',
    role: 'Avcı • Kanama (10 DPS)',
    unlockCostLeather: 25,
    maxHp: 95,
    speed: 175,
    damage: 18,
    attackCooldown: 0.75,
    aggroRange: 145,
    leashRange: 185,
    isAirUnit: false,
    specialEffect: 'bleed',
    effectDuration: 3.5,
    effectValue: 10,
  },
  hawk: {
    id: 'hawk',
    name: 'Dağ Şahini',
    role: 'Hava • Sersemletme (1.2 sn)',
    unlockCostLeather: 45,
    maxHp: 999,
    speed: 225,
    damage: 22,
    attackCooldown: 1.8,
    aggroRange: 160,
    leashRange: 205,
    isAirUnit: true,
    specialEffect: 'stun',
    effectDuration: 1.2,
    effectValue: 0,
  },
};

export const COMPANION_RESPAWN_DELAY = 8.0;
export const COMPANION_CAMP_HEAL_PER_SEC = 60;
export const COMPANION_LEAP_SPEED_MULTIPLIER = 1.25;
export const COMPANION_ATTACK_RANGE = 32;
export const COMPANION_FOLLOW_OFFSET_BACK = 26;
export const COMPANION_FOLLOW_OFFSET_SIDE = 24;
export const COMPANION_FOLLOW_LERP_SPEED = 9.0;
export const COMPANION_RETURN_ARRIVE_DISTANCE = 32;
export const COMPANION_THREAT_MEMORY_DURATION = 4.0;
export const COMPANION_VFX_DURATION = 0.25;

export const BALANCE = {
  WORLD_MIN_X,
  WORLD_MAX_X,
  WORLD_MIN_Y,
  WORLD_MAX_Y,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  CHUNK_SIZE,
  CAMP_CENTER_X,
  CAMP_CENTER_Y,
  CAMP_CENTER,
  CAMP_RADIUS,
  FOG_GRID_SIZE,
  FOG_REVEAL_RADIUS,
  FOG_INITIAL_CAMP_REVEAL_RADIUS,
  FOG_ROAD_ENTRANCE_REVEAL_RADIUS,
  FOG_GATE_UNLOCK_REVEAL_RADIUS,
  WAYPOINT_CLEAR_DISTANCE,
  ROAD_SPEED_BONUS,
  GATE_BARRIER_PADDING,
  GATE_INTERACT_DISTANCE,
  GATE_PASS_WIDTH,
  GATE_THICKNESS,
  GATE_RING_DISTANCE,
  SQUAD_RECOVERY_DISTANCE,
  COMPANION_BODY_RADIUS,
  WORLD_MAP_SEED,
  STATIC_GRID_CELL_SIZE,
  LEADER_ZONE3_COMPANION_SLOTS,
  BOSS_SLAM_VFX_DURATION,
  MAX_LOOT_STACKS_PER_RESOURCE,
  LEADER_BASE_SPEED,
  UNIT_BODY_RADIUS,
  COMBAT_STANDOFF_GAP,
  ENEMY_STANDOFF_PUSH_SPEED,
  ENEMY_SEPARATION_GAP,
  ENEMY_COMBAT_YIELD_SPEED,
  BOSS_COMBAT_YIELD_SPEED,
  LEADER_BASE_HP,
  LEADER_BASE_HP_REGEN,
  LEADER_HP_REGEN_STEP,
  LEADER_CAMP_HEAL_PER_SEC,
  LEADER_DEATH_HOLD_DURATION,
  LEADER_RESPAWN_PAN_DURATION,
  LEADER_RESPAWN_DELAY,
  LEADER_BASE_PICKUP_RADIUS,
  LEADER_BASE_CARGO_CAPACITY,
  FIXED_DT,
  MAX_FRAME_DT,
  CAMERA_LERP_SPEED,
  HUD_UPDATE_INTERVAL_MS,
  JOYSTICK_MAX_RADIUS,
  JOYSTICK_DEADZONE,
  SPATIAL_CELL_SIZE,
  LEADER_UNIT_ID,
  LEADER_DEFAULT_LEFT_WEAPON,
  LEADER_DEFAULT_RIGHT_WEAPON,
  WEAPON_IDS,
  INITIAL_UNLOCKED_WEAPONS,
  BLEED_HIT_THRESHOLD,
  BLEED_BURST_BONUS,
  PIERCE_LINE_PADDING,
  IRON_MACE_STUN_DURATION,
  IRON_MACE_BOSS_STUN_MULTIPLIER,
  HEAVY_AXE_BOSS_KNOCKBACK_DISTANCE,
  WEAPONS,
  ZONE_IDS,
  ZONES,
  BOSS_IDS,
  ENEMIES,
  ENEMY_PATROL_RADIUS,
  ENEMY_PATROL_SPEED_MULTIPLIER,
  ENEMY_PATROL_WAIT_MIN,
  ENEMY_PATROL_WAIT_MAX,
  ENEMY_PATROL_MOVE_MIN,
  ENEMY_PATROL_MOVE_MAX,
  ENEMY_PATROL_TURN_RATE_MAX,
  ENEMY_PATROL_HOME_STEER_STRENGTH,
  ENEMY_PATROL_ARRIVE_EPSILON,
  STAT_CARRIER_PROFILES,
  STAT_CARRIER_REWARDS_BY_ZONE,
  MAX_LEADER_BONUS_HP,
  MAX_LEADER_BONUS_REGEN,
  MAX_LEADER_BONUS_SPEED,
  LOOT_SCATTER_RADIUS_MIN,
  LOOT_SCATTER_RADIUS_MAX,
  LOOT_FLY_DURATION,
  FLOATING_TEXT_DURATION,
  WEAPON_THRUST_DURATION,
  WEAPON_CHOP_DURATION,
  WEAPON_SWING_DURATION,
  WEAPON_THRUST_IMPACT_RATIO,
  WEAPON_CHOP_IMPACT_RATIO,
  WEAPON_SWING_IMPACT_RATIO,
  WEAPON_SHOOT_DURATION,
  ATTACK_VFX_DURATION,
  ARROW_VFX_DURATION,
  SQUAD_MEMBER_IDS,
  SQUAD_MEMBERS,
  FORMATION_OFFSETS,
  SQUAD_RESPAWN_DELAY,
  SQUAD_SEPARATION_RADIUS,
  SQUAD_FORMATION_ANGLE_LERP,
  SQUAD_FOLLOW_LERP_SPEED,
  SQUAD_CATCHUP_SPEED_MULTIPLIER,
  SQUAD_SEPARATION_STRENGTH,
  SQUAD_CAMP_HEAL_PER_SEC,
  SQUAD_PASSIVE_RANGED_DAMAGE_BONUS,
  SQUAD_PASSIVE_MELEE_DAMAGE_BONUS,
  SQUAD_PASSIVE_ATTACK_SPEED_BONUS,
  SQUAD_PASSIVE_MAX_HP_BONUS,
  LEADER_MAX_COMPANION_SLOTS,
  SQUAD_MEMBER_MAX_COMPANION_SLOTS,
  HIT_FLASH_DURATION,
  HIT_JITTER_DURATION,
  SAVE_VERSION,
  AUTOSAVE_INTERVAL_MS,
  UPGRADE_IDS,
  UPGRADES,
  COMPANION_IDS,
  COMPANIONS,
  COMPANION_RESPAWN_DELAY,
  COMPANION_CAMP_HEAL_PER_SEC,
  COMPANION_LEAP_SPEED_MULTIPLIER,
  COMPANION_ATTACK_RANGE,
  COMPANION_FOLLOW_OFFSET_BACK,
  COMPANION_FOLLOW_OFFSET_SIDE,
  COMPANION_FOLLOW_LERP_SPEED,
  COMPANION_RETURN_ARRIVE_DISTANCE,
  COMPANION_THREAT_MEMORY_DURATION,
  COMPANION_VFX_DURATION,
} as const;
