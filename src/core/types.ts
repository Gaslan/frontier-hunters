import type { WorldMap } from './WorldMap';

export interface Vec2 {
  x: number;
  y: number;
}

export interface InputState {
  moveX: number;
  moveY: number;
}

export type WeaponId =
  | 'hunting_knife'
  | 'hand_axe'
  | 'short_bow'
  | 'heavy_axe'
  | 'iron_mace'
  | 'hunting_spear';

export type HandSlot = 'left' | 'right';

export type WeaponAnimType = 'thrust' | 'swing' | 'chop' | 'shoot';

export type WeaponEffectType =
  | 'bleed_on_4th'
  | 'cleave'
  | 'slow'
  | 'pierce'
  | 'armor_break'
  | 'knockback';

export interface UnitLoadout {
  left: WeaponId | null;
  right: WeaponId | null;
}

export type SquadMemberId = 'archer' | 'axeman' | 'trapper' | 'guard';

export type UnitRoleId = 'leader' | SquadMemberId;

export type FormationSlot =
  | 'front_left'
  | 'front_right'
  | 'back_left'
  | 'back_right';

export interface FormationOffset {
  readonly forward: number;
  readonly side: number;
}

export type CompanionId = 'hound' | 'wolf' | 'hawk';

export type CompanionAIState = 'FOLLOW' | 'LEAP' | 'ATTACK' | 'RETURN';

export type CompanionSpecialEffect = 'taunt' | 'bleed' | 'stun';

export interface CompanionConfig {
  readonly id: CompanionId;
  readonly name: string;
  readonly role: string;
  readonly unlockCostLeather: number;
  readonly maxHp: number;
  readonly speed: number;
  readonly damage: number;
  readonly attackCooldown: number;
  readonly aggroRange: number;
  readonly leashRange: number;
  readonly isAirUnit: boolean;
  readonly specialEffect: CompanionSpecialEffect;
  readonly effectDuration: number;
  readonly effectValue: number;
}

export interface CompanionState {
  id: string;
  typeId: CompanionId;
  ownerId: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  aiState: CompanionAIState;
  targetEnemyId: string | null;
  attackTimer: number;
  respawnTimer: number;
  facingAngle: number;
}

export interface EnemyStatusEffects {
  bleedTimer: number;
  bleedDps: number;
  slowTimer: number;
  slowFactor: number;
  armorBreakTimer: number;
  armorBreakBonus: number;
  stunTimer: number;
  tauntTargetId: string | null;
  tauntTimer: number;
}

export type ResourceType = 'leather' | 'iron' | 'gold';

export interface ResourceBundle {
  leather: number;
  iron: number;
  gold: number;
}

export type CampStationId = 'campfire' | 'anvil' | 'kennel';

export type UpgradeId =
  | 'leader_hp'
  | 'leader_regen'
  | 'leader_speed'
  | 'cargo_capacity'
  | 'weapon_hunting_knife'
  | 'weapon_hand_axe'
  | 'weapon_short_bow'
  | 'weapon_hunting_spear'
  | 'weapon_iron_mace'
  | 'weapon_heavy_axe'
  | 'kennel_level';

export interface UpgradeConfig {
  readonly id: UpgradeId;
  readonly station: CampStationId;
  readonly name: string;
  readonly description: string;
  readonly resourceType: ResourceType;
  readonly baseCost: number;
  readonly costMultiplier: number;
  readonly maxLevel: number;
  readonly effectPerLevel: number;
}

export type UpgradeLevels = Record<UpgradeId, number>;

export type ZoneId = 1 | 2 | 3 | 4;

export type ObstacleKind = 'rock_wall' | 'lake' | 'tree';

export interface MapObstacle {
  readonly id: string;
  readonly kind: ObstacleKind;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly height?: number;
  readonly blocksAir: boolean;
  readonly blocksProjectiles: boolean;
}

export interface RoadPolyline {
  readonly id: string;
  readonly width: number;
  readonly points: readonly Vec2[];
}

export interface MovementResolution {
  x: number;
  y: number;
  collided: boolean;
}

export type LeaderBonusStatType = 'hp' | 'regen' | 'speed';

export interface LeaderStatBonuses {
  hp: number;
  regen: number;
  speed: number;
}

export interface EnemyStatReward {
  readonly stat: LeaderBonusStatType;
  readonly amount: number;
}

export interface EnemyPowerProfile {
  readonly stat: LeaderBonusStatType;
  readonly hpMultiplier: number;
  readonly damageMultiplier: number;
  readonly speedMultiplier: number;
  readonly visualScaleMultiplier: number;
}

export interface EnemySpawnSpec {
  readonly typeId: EnemyTypeId;
  readonly x: number;
  readonly y: number;
  readonly statRewardType?: LeaderBonusStatType;
}

export interface SaveData {
  version: number;
  bank: ResourceBundle;
  upgrades: Partial<UpgradeLevels>;
  unlockedCompanions?: CompanionId[];
  equippedCompanionId?: CompanionId | null;
  unlockedSquadIds?: SquadMemberId[];
  unitCompanions?: Record<string, CompanionId[]>;
  unlockedZones?: ZoneId[];
  defeatedBosses?: EnemyTypeId[];
  unlockedWeapons?: WeaponId[];
  unitLoadouts?: Record<string, UnitLoadout>;
  leaderStatBonuses?: Partial<LeaderStatBonuses>;
  fogOfWarBase64?: string;
}

export type EnemyTypeId =
  | 'wild_boar'
  | 'bandit_rookie'
  | 'boss_redback'
  | 'swamp_bear'
  | 'poacher'
  | 'boss_ironjaw'
  | 'canyon_puma'
  | 'shield_bandit'
  | 'boss_canyon_juggernaut'
  | 'white_wolf'
  | 'northern_raider'
  | 'boss_frost_warlord';

export type EnemyAIState = 'PATROL' | 'CHASE' | 'TELEGRAPH' | 'ATTACK' | 'DEAD';

export interface TelegraphAttack {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  timer: number;
  duration: number;
  damage: number;
}

export type ZoneDirection = 'Kuzey' | 'Doğu' | 'Batı' | 'Güney';

export interface ZoneConfig {
  readonly id: ZoneId;
  readonly direction: ZoneDirection;
  readonly name: string;
  readonly groundColor: number;
  readonly accentColor: number;
  readonly bossId: EnemyTypeId;
  readonly gateCost: Readonly<ResourceBundle>;
  readonly patrolAnchor: Readonly<Vec2>;
}

export interface ZoneGateState {
  id: string;
  zoneToUnlock: ZoneId;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  orientation: 'horizontal' | 'vertical';
  requiredBossId: EnemyTypeId;
  cost: ResourceBundle;
  isUnlocked: boolean;
}

export interface WeaponConfig {
  readonly id: WeaponId;
  readonly name: string;
  readonly damage: number;
  readonly cooldown: number;
  readonly range: number;
  readonly maxTargets: number;
  readonly arcAngle: number;
  readonly animType: WeaponAnimType;
  readonly animDuration: number;
  readonly impactRatio: number;
  readonly unlockCostIron: number;
  readonly effectType: WeaponEffectType;
  readonly effectDuration?: number;
  readonly effectValue?: number;
  readonly knockbackDistance?: number;
  readonly description: string;
}

export interface EnemyConfig {
  readonly id: EnemyTypeId;
  readonly name: string;
  readonly zoneId: ZoneId;
  readonly isBoss: boolean;
  readonly maxHp: number;
  readonly speed: number;
  readonly damage: number;
  readonly radius: number;
  readonly attackRange: number;
  readonly attackCooldown: number;
  readonly aggroRange: number;
  readonly leashRange: number;
  readonly respawnDelay: number;
  readonly drops: Readonly<ResourceBundle>;
  readonly telegraphDuration?: number;
  readonly telegraphRadius?: number;
  readonly telegraphDamage?: number;
  readonly telegraphCooldown?: number;
}

export interface WeaponSlotState {
  weaponId: WeaponId | null;
  cooldownRemaining: number;
  hitCounter: number;
}

export interface SpatialItem {
  id: string;
  x: number;
  y: number;
}

export interface HumanUnitState {
  id: string;
  roleId: UnitRoleId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  speed: number;
  facingAngle: number;
  leftHand: WeaponSlotState;
  rightHand: WeaponSlotState;
  respawnTimer: number;
}

export interface SquadMemberConfig {
  readonly id: SquadMemberId;
  readonly name: string;
  readonly roleLabel: string;
  readonly unlockCostGold: number;
  readonly maxHp: number;
  readonly speed: number;
  readonly formationSlot: FormationSlot;
  readonly defaultLeftWeapon: WeaponId;
  readonly defaultRightWeapon: WeaponId;
  readonly passiveDescription: string;
}

export interface LeaderState extends HumanUnitState {
  roleId: 'leader';
  pickupRadius: number;
  hpRegen: number;
  hpRegenAccumulator: number;
}

export interface EnemyState extends SpatialItem {
  id: string;
  typeId: EnemyTypeId;
  zoneId: ZoneId;
  isBoss: boolean;
  telegraph: TelegraphAttack | null;
  telegraphCooldownTimer: number;
  x: number;
  y: number;
  spawnX: number;
  spawnY: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  attackRange: number;
  attackCooldown: number;
  attackTimer: number;
  aggroRange: number;
  leashRange: number;
  aiState: EnemyAIState;
  patrolTargetX: number;
  patrolTargetY: number;
  patrolWaitTimer: number;
  patrolHeading: number;
  patrolTurnRate: number;
  patrolMoveTimer: number;
  patrolMoveDuration: number;
  patrolSpeedFactor: number;
  respawnTimer: number;
  statReward: EnemyStatReward | null;
  powerScale: number;
  status: EnemyStatusEffects;
}

export interface LootDrop extends SpatialItem {
  id: string;
  resourceType: ResourceType;
  amount: number;
  x: number;
  y: number;
  age: number;
}

export interface CargoState {
  items: ResourceBundle;
  currentLoad: number;
  maxCapacity: number;
}

export interface GameState {
  time: number;
  worldMinX: number;
  worldMaxX: number;
  worldMinY: number;
  worldMaxY: number;
  worldWidth: number;
  worldHeight: number;
  campCenter: Vec2;
  campRadius: number;
  isInCamp: boolean;
  leaderOnRoad: boolean;
  currentZone: ZoneId;
  unlockedZones: ZoneId[];
  defeatedBosses: EnemyTypeId[];
  gates: ZoneGateState[];
  obstacles: MapObstacle[];
  roads: RoadPolyline[];
  worldMap: Readonly<WorldMap>;
  leaderMaxCompanionSlots: number;
  leader: LeaderState;
  squadMembers: HumanUnitState[];
  unlockedSquadIds: SquadMemberId[];
  unitCompanions: Record<string, CompanionId[]>;
  formationAngle: number;
  enemies: EnemyState[];
  lootDrops: LootDrop[];
  cargo: CargoState;
  bank: ResourceBundle;
  upgrades: UpgradeLevels;
  unlockedCompanions: CompanionId[];
  equippedCompanionId: CompanionId | null;
  companions: CompanionState[];
  leaderAttackerId: string | null;
  leaderAttackerTimer: number;
  leaderStatBonuses: LeaderStatBonuses;
  unlockedWeapons: WeaponId[];
  unitLoadouts: Record<string, UnitLoadout>;
  waypoint: Vec2 | null;
  fogVersion: number;
}

export interface WeaponAttackEvent {
  unitId: string;
  hand: HandSlot;
  weaponId: WeaponId;
  originX: number;
  originY: number;
  angle: number;
  targetIds: string[];
  targetX?: number;
  targetY?: number;
}

export interface TargetHitEvent {
  targetId: string;
  damage: number;
  remainingHp: number;
  x: number;
  y: number;
}

export interface TargetDefeatedEvent {
  targetId: string;
  x: number;
  y: number;
}

export interface EnemyRespawnedEvent {
  enemyId: string;
  typeId: EnemyTypeId;
  x: number;
  y: number;
  isBoss: boolean;
}

export interface EnemyAttackEvent {
  enemyId: string;
  damage: number;
  x: number;
  y: number;
}

export interface LeaderHitEvent {
  damage: number;
  remainingHp: number;
  x: number;
  y: number;
  sourceX?: number;
  sourceY?: number;
}

export interface LeaderDefeatedEvent {
  lostCargo: ResourceBundle;
  x?: number;
  y?: number;
}

export interface LeaderRespawnedEvent {
  x: number;
  y: number;
}

export interface LeaderStatGainedEvent {
  enemyId: string;
  stat: LeaderBonusStatType;
  amount: number;
  totalBonus: number;
  x: number;
  y: number;
}

export interface LootSpawnedEvent {
  lootId: string;
  resourceType: ResourceType;
  x: number;
  y: number;
  sourceEnemyId?: string;
}

export interface LootCollectedEvent {
  lootId: string;
  resourceType: ResourceType;
  amount: number;
  fromX: number;
  fromY: number;
}

export interface CampDeliveredEvent {
  delivered: ResourceBundle;
}

export interface UpgradePurchasedEvent {
  upgradeId: UpgradeId;
  newLevel: number;
  cost: number;
  resourceType: ResourceType;
}

export interface CompanionAttackEvent {
  companionId: string;
  typeId: CompanionId;
  targetEnemyId: string;
  x: number;
  y: number;
  effect: CompanionSpecialEffect;
}

export interface CompanionUnlockedEvent {
  typeId: CompanionId;
}

export interface CompanionEquippedEvent {
  typeId: CompanionId;
  unitId?: string;
}

export interface CompanionUnequippedEvent {
  typeId: CompanionId;
  unitId: string;
}

export interface SquadRecruitedEvent {
  memberId: SquadMemberId;
  costGold: number;
}

export interface BossTelegraphEvent {
  enemyId: string;
  x: number;
  y: number;
  radius: number;
  duration: number;
}

export interface BossSlamEvent {
  enemyId: string;
  x: number;
  y: number;
  radius: number;
  damage: number;
}

export interface ZoneUnlockedEvent {
  zoneId: ZoneId;
}

export interface FogUpdatedEvent {
  version: number;
}

export interface WaypointChangedEvent {
  waypoint: Vec2 | null;
}

export type EnemyStatusEventType =
  | 'bleed'
  | 'slow'
  | 'armor_break'
  | 'stun'
  | 'knockback';

export interface WeaponUnlockedEvent {
  weaponId: WeaponId;
  costIron: number;
}

export interface UnitLoadoutChangedEvent {
  unitId: string;
  hand: HandSlot;
  weaponId: WeaponId | null;
}

export interface EnemyStatusAppliedEvent {
  enemyId: string;
  status: EnemyStatusEventType;
  x: number;
  y: number;
}

export interface CoreEventMap {
  campEntered: { time: number };
  campExited: { time: number };
  'weapon:attack': WeaponAttackEvent;
  'weapon:unlocked': WeaponUnlockedEvent;
  'unit:loadoutChanged': UnitLoadoutChangedEvent;
  'enemy:statusApplied': EnemyStatusAppliedEvent;
  'target:hit': TargetHitEvent;
  'target:defeated': TargetDefeatedEvent;
  'enemy:respawned': EnemyRespawnedEvent;
  'enemy:attack': EnemyAttackEvent;
  'leader:hit': LeaderHitEvent;
  'leader:defeated': LeaderDefeatedEvent;
  'leader:respawned': LeaderRespawnedEvent;
  'leader:statGained': LeaderStatGainedEvent;
  'loot:spawned': LootSpawnedEvent;
  'loot:collected': LootCollectedEvent;
  'camp:delivered': CampDeliveredEvent;
  'upgrade:purchased': UpgradePurchasedEvent;
  'companion:attack': CompanionAttackEvent;
  'companion:unlocked': CompanionUnlockedEvent;
  'companion:equipped': CompanionEquippedEvent;
  'companion:unequipped': CompanionUnequippedEvent;
  'squad:recruited': SquadRecruitedEvent;
  'boss:telegraph': BossTelegraphEvent;
  'boss:slam': BossSlamEvent;
  'zone:unlocked': ZoneUnlockedEvent;
  'fog:updated': FogUpdatedEvent;
  'waypoint:changed': WaypointChangedEvent;
}
