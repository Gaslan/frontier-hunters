import {
  BOSS_COMBAT_YIELD_SPEED,
  BOSS_IDS,
  CAMP_CENTER_X,
  CAMP_CENTER_Y,
  CAMP_RADIUS,
  COMPANION_IDS,
  ENEMIES,
  ENEMY_COMBAT_YIELD_SPEED,
  GATE_BARRIER_PADDING,
  INITIAL_UNLOCKED_WEAPONS,
  LEADER_BASE_CARGO_CAPACITY,
  LEADER_BASE_HP,
  LEADER_BASE_HP_REGEN,
  LEADER_BASE_PICKUP_RADIUS,
  LEADER_BASE_SPEED,
  LEADER_DEFAULT_LEFT_WEAPON,
  LEADER_DEFAULT_RIGHT_WEAPON,
  LEADER_MAX_COMPANION_SLOTS,
  LEADER_UNIT_ID,
  LEADER_ZONE3_COMPANION_SLOTS,
  SAVE_VERSION,
  SPATIAL_CELL_SIZE,
  SQUAD_MEMBERS,
  SQUAD_MEMBER_IDS,
  UNIT_BODY_RADIUS,
  UPGRADE_IDS,
  UPGRADES,
  WEAPON_IDS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZONES,
  ZONE_IDS,
} from './BalanceConfig';
import { updateCombat } from './CombatSystem';
import { updateCompanions } from './CompanionAI';
import {
  applyUpgradesToState,
  assignCompanionToUnit as executeAssignCompanionToUnit,
  createInitialUnitLoadouts,
  createInitialUpgrades,
  equipCompanion as executeEquipCompanion,
  equipWeapon as executeEquipWeapon,
  getUnitMaxCompanionSlots,
  getZoneIdForY,
  purchaseUpgrade as executePurchaseUpgrade,
  recruitSquadMember as executeRecruitSquadMember,
  spawnLootForEnemy,
  syncActiveCompanions,
  syncSquadMembers,
  unassignCompanionFromUnit as executeUnassignCompanionFromUnit,
  unlockCompanion as executeUnlockCompanion,
  unlockWeapon as executeUnlockWeapon,
  unlockZoneGate as executeUnlockZoneGate,
  updateCampDeliveryAndHealing,
  updateLeaderFieldRegeneration,
  updateLootCollection,
} from './EconomySystem';
import {
  getCombatStandoffDistance,
  respawnLeaderAtCamp,
  updateEnemies,
} from './EnemyAI';
import { EventBus } from './EventBus';
import {
  createInitialObstacles,
  resolveCircleAgainstObstacles,
} from './ObstacleSystem';
import { SpatialGrid } from './SpatialGrid';
import { updateSquad } from './SquadSystem';
import type {
  CompanionId,
  CoreEventMap,
  EnemyState,
  EnemyTypeId,
  GameState,
  HandSlot,
  InputState,
  LootDrop,
  SaveData,
  SquadMemberId,
  UnitLoadout,
  UpgradeId,
  WeaponId,
  WorldObstacle,
  ZoneGateState,
  ZoneId,
} from './types';

const VELOCITY_EPSILON_SQ = 1e-6;
const DEFAULT_RNG_SEED = 20261229;

interface EnemySpawnSpec {
  readonly typeId: EnemyTypeId;
  readonly x: number;
  readonly y: number;
}

// 4-biome layout across WORLD_WIDTH=1600 x WORLD_HEIGHT=4800 (Camp at 800, 4450)
const INITIAL_ENEMY_LAYOUT: readonly EnemySpawnSpec[] = [
  // Zone 1 — Sınır Ormanı (y: 3600..4800)
  { typeId: 'wild_boar', x: 340, y: 4460 },
  { typeId: 'wild_boar', x: 460, y: 4240 },
  { typeId: 'wild_boar', x: 260, y: 4060 },
  { typeId: 'wild_boar', x: 1220, y: 4460 },
  { typeId: 'wild_boar', x: 1120, y: 4220 },
  { typeId: 'wild_boar', x: 1320, y: 4020 },

  { typeId: 'bandit_rookie', x: 520, y: 3980 },
  { typeId: 'bandit_rookie', x: 380, y: 3860 },
  { typeId: 'bandit_rookie', x: 640, y: 4120 },
  { typeId: 'bandit_rookie', x: 1020, y: 4080 },
  { typeId: 'bandit_rookie', x: 1160, y: 3910 },
  { typeId: 'bandit_rookie', x: 960, y: 3860 },

  { typeId: 'boss_redback', x: 800, y: 3740 },

  // Zone 2 — Sisli Bataklık & Geçit (y: 2400..3600)
  { typeId: 'swamp_bear', x: 340, y: 3340 },
  { typeId: 'swamp_bear', x: 540, y: 3120 },
  { typeId: 'swamp_bear', x: 280, y: 2900 },
  { typeId: 'swamp_bear', x: 1240, y: 3300 },
  { typeId: 'swamp_bear', x: 1080, y: 2940 },

  { typeId: 'poacher', x: 800, y: 3340 },
  { typeId: 'poacher', x: 680, y: 3000 },
  { typeId: 'poacher', x: 980, y: 3160 },
  { typeId: 'poacher', x: 1260, y: 2780 },
  { typeId: 'poacher', x: 460, y: 2740 },

  { typeId: 'boss_ironjaw', x: 800, y: 2550 },

  // Zone 3 — Kayalık Kanyon (y: 1200..2400)
  { typeId: 'canyon_puma', x: 360, y: 2140 },
  { typeId: 'canyon_puma', x: 560, y: 1920 },
  { typeId: 'canyon_puma', x: 300, y: 1680 },
  { typeId: 'canyon_puma', x: 1220, y: 2120 },
  { typeId: 'canyon_puma', x: 1120, y: 1720 },

  { typeId: 'shield_bandit', x: 800, y: 2140 },
  { typeId: 'shield_bandit', x: 640, y: 1800 },
  { typeId: 'shield_bandit', x: 1020, y: 1940 },
  { typeId: 'shield_bandit', x: 1260, y: 1560 },
  { typeId: 'shield_bandit', x: 440, y: 1520 },

  { typeId: 'boss_canyon_juggernaut', x: 800, y: 1350 },

  // Zone 4 — Karlı Kuzey Zirvesi (y: 0..1200)
  { typeId: 'white_wolf', x: 360, y: 940 },
  { typeId: 'white_wolf', x: 560, y: 720 },
  { typeId: 'white_wolf', x: 280, y: 480 },
  { typeId: 'white_wolf', x: 1240, y: 920 },
  { typeId: 'white_wolf', x: 1120, y: 520 },

  { typeId: 'northern_raider', x: 800, y: 960 },
  { typeId: 'northern_raider', x: 640, y: 600 },
  { typeId: 'northern_raider', x: 1020, y: 740 },
  { typeId: 'northern_raider', x: 1260, y: 380 },
  { typeId: 'northern_raider', x: 420, y: 340 },

  { typeId: 'boss_frost_warlord', x: 800, y: 210 },
];

function createInitialGates(): ZoneGateState[] {
  return [
    {
      zoneToUnlock: 2,
      gateY: ZONES[2].maxY,
      requiredBossId: ZONES[1].bossId,
      cost: { ...ZONES[2].gateCost },
      isUnlocked: false,
    },
    {
      zoneToUnlock: 3,
      gateY: ZONES[3].maxY,
      requiredBossId: ZONES[2].bossId,
      cost: { ...ZONES[3].gateCost },
      isUnlocked: false,
    },
    {
      zoneToUnlock: 4,
      gateY: ZONES[4].maxY,
      requiredBossId: ZONES[3].bossId,
      cost: { ...ZONES[4].gateCost },
      isUnlocked: false,
    },
  ];
}

export interface SimulationOptions {
  enemies?: EnemyState[];
  obstacles?: WorldObstacle[];
  seed?: number;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function createEnemyState(
  id: string,
  typeId: EnemyTypeId,
  x: number,
  y: number
): EnemyState {
  const cfg = ENEMIES[typeId];
  return {
    id,
    typeId,
    zoneId: cfg.zoneId,
    isBoss: cfg.isBoss,
    telegraph: null,
    telegraphCooldownTimer: 0,
    x,
    y,
    spawnX: x,
    spawnY: y,
    radius: cfg.radius,
    hp: cfg.maxHp,
    maxHp: cfg.maxHp,
    speed: cfg.speed,
    damage: cfg.damage,
    attackRange: cfg.attackRange,
    attackCooldown: cfg.attackCooldown,
    attackTimer: 0,
    aggroRange: cfg.aggroRange,
    leashRange: cfg.leashRange,
    aiState: 'PATROL',
    patrolTargetX: x,
    patrolTargetY: y,
    patrolWaitTimer: 0,
    patrolHeading: 0,
    patrolTurnRate: 0,
    patrolMoveTimer: 0,
    patrolMoveDuration: 0,
    patrolSpeedFactor: 1,
    respawnTimer: 0,
    status: {
      bleedTimer: 0,
      bleedDps: 0,
      slowTimer: 0,
      slowFactor: 0,
      armorBreakTimer: 0,
      armorBreakBonus: 0,
      stunTimer: 0,
      tauntTargetId: null,
      tauntTimer: 0,
    },
  };
}

function createInitialEnemies(): EnemyState[] {
  const enemies: EnemyState[] = [];

  for (let i = 0; i < INITIAL_ENEMY_LAYOUT.length; i++) {
    const spec = INITIAL_ENEMY_LAYOUT[i];
    const x = clamp(spec.x, 40, WORLD_WIDTH - 40);
    const y = clamp(spec.y, 40, WORLD_HEIGHT - 40);
    const id = ENEMIES[spec.typeId].isBoss
      ? spec.typeId
      : `${spec.typeId}_${i + 1}`;
    enemies.push(createEnemyState(id, spec.typeId, x, y));
  }

  return enemies;
}

export class Simulation {
  public readonly events = new EventBus<CoreEventMap>();

  private readonly state: GameState;
  private readonly input: InputState = { moveX: 0, moveY: 0 };
  private readonly enemyGrid = new SpatialGrid<EnemyState>(SPATIAL_CELL_SIZE);
  private readonly lootGrid = new SpatialGrid<LootDrop>(SPATIAL_CELL_SIZE);
  private wasInCamp: boolean;
  private rngState: number;
  private lootSeq = 0;

  private readonly nextRandom = (): number => {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  };

  private readonly nextLootId = (): string => {
    this.lootSeq += 1;
    return `loot_${this.lootSeq}`;
  };

  private readonly handleEnemyDefeated = (enemy: EnemyState): void => {
    enemy.telegraph = null;
    if (
      enemy.isBoss &&
      !this.state.defeatedBosses.includes(enemy.typeId)
    ) {
      this.state.defeatedBosses.push(enemy.typeId);
    }
    spawnLootForEnemy(
      this.state,
      enemy,
      this.events,
      this.nextRandom,
      this.nextLootId
    );
  };

  constructor(options?: SimulationOptions) {
    const campCenterX = CAMP_CENTER_X;
    const campCenterY = CAMP_CENTER_Y;
    this.rngState = (options?.seed ?? DEFAULT_RNG_SEED) >>> 0;

    this.state = {
      time: 0,
      worldWidth: WORLD_WIDTH,
      worldHeight: WORLD_HEIGHT,
      campCenter: {
        x: campCenterX,
        y: campCenterY,
      },
      campRadius: CAMP_RADIUS,
      isInCamp: true,
      currentZone: getZoneIdForY(campCenterY),
      unlockedZones: [1],
      defeatedBosses: [],
      gates: createInitialGates(),
      obstacles: options?.obstacles ?? createInitialObstacles(),
      leaderMaxCompanionSlots: LEADER_MAX_COMPANION_SLOTS,
      leader: {
        id: LEADER_UNIT_ID,
        roleId: 'leader',
        x: campCenterX,
        y: campCenterY,
        vx: 0,
        vy: 0,
        facingAngle: 0,
        speed: LEADER_BASE_SPEED,
        hp: LEADER_BASE_HP,
        maxHp: LEADER_BASE_HP,
        pickupRadius: LEADER_BASE_PICKUP_RADIUS,
        hpRegen: LEADER_BASE_HP_REGEN,
        hpRegenAccumulator: 0,
        leftHand: {
          weaponId: LEADER_DEFAULT_LEFT_WEAPON,
          cooldownRemaining: 0,
          hitCounter: 0,
        },
        rightHand: {
          weaponId: LEADER_DEFAULT_RIGHT_WEAPON,
          cooldownRemaining: 0,
          hitCounter: 0,
        },
        respawnTimer: 0,
      },
      squadMembers: [],
      unlockedSquadIds: [],
      unitCompanions: {
        [LEADER_UNIT_ID]: [],
      },
      formationAngle: 0,
      enemies: options?.enemies ?? createInitialEnemies(),
      lootDrops: [],
      cargo: {
        items: { leather: 0, iron: 0, gold: 0 },
        currentLoad: 0,
        maxCapacity: LEADER_BASE_CARGO_CAPACITY,
      },
      bank: { leather: 0, iron: 0, gold: 0 },
      upgrades: createInitialUpgrades(),
      unlockedCompanions: [],
      equippedCompanionId: null,
      companions: [],
      leaderAttackerId: null,
      leaderAttackerTimer: 0,
      unlockedWeapons: [...INITIAL_UNLOCKED_WEAPONS],
      unitLoadouts: createInitialUnitLoadouts(),
    };

    this.state.isInCamp = this.isLeaderInCamp();
    this.wasInCamp = this.state.isInCamp;
  }

  public setInput(input: InputState): void {
    const rawX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const rawY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const lenSq = rawX * rawX + rawY * rawY;

    if (lenSq > 1) {
      const invLen = 1 / Math.sqrt(lenSq);
      this.input.moveX = rawX * invLen;
      this.input.moveY = rawY * invLen;
    } else {
      this.input.moveX = rawX;
      this.input.moveY = rawY;
    }
  }

  public step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }

    const { leader, worldWidth, worldHeight, enemies } = this.state;
    this.state.time += dt;

    // 0. If leader is defeated, hold at death site while enemies disengage until respawn timer completes.
    if (leader.respawnTimer > 0 || leader.hp <= 0) {
      leader.vx = 0;
      leader.vy = 0;
      leader.respawnTimer = Math.max(0, leader.respawnTimer - dt);
      if (leader.respawnTimer <= 1e-9) {
        respawnLeaderAtCamp(this.state, this.events);
        this.state.currentZone = getZoneIdForY(leader.y);
        if (!this.wasInCamp) {
          this.wasInCamp = true;
          this.events.emit('campEntered', { time: this.state.time });
        }
      } else {
        updateSquad(this.state, dt);
        updateEnemies(
          this.state,
          dt,
          this.events,
          this.nextRandom,
          this.handleEnemyDefeated
        );
        updateCompanions(
          this.state,
          this.enemyGrid,
          dt,
          this.events,
          this.handleEnemyDefeated
        );
      }
      return;
    }

    // 1. Move leader (clamped by world bounds and locked zone gates)
    const vx = this.input.moveX * leader.speed;
    const vy = this.input.moveY * leader.speed;

    let minAllowedY = 0;
    const { gates } = this.state;
    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i];
      if (!gate.isUnlocked) {
        const barrierY = gate.gateY + GATE_BARRIER_PADDING;
        if (barrierY > minAllowedY) {
          minAllowedY = barrierY;
        }
      }
    }

    const prevLeaderX = leader.x;
    const prevLeaderY = leader.y;
    leader.vx = vx;
    leader.vy = vy;
    leader.x = clamp(leader.x + vx * dt, 0, worldWidth);
    leader.y = clamp(leader.y + vy * dt, minAllowedY, worldHeight);
    resolveCircleAgainstObstacles(
      leader,
      UNIT_BODY_RADIUS,
      this.state.obstacles,
      worldWidth,
      worldHeight,
      minAllowedY
    );
    this.state.currentZone = getZoneIdForY(leader.y);

    if (vx * vx + vy * vy > VELOCITY_EPSILON_SQ) {
      leader.facingAngle = Math.atan2(vy, vx);
    }

    // 2. Camp zone transition check
    const inCamp = this.isLeaderInCamp();
    this.state.isInCamp = inCamp;
    if (inCamp !== this.wasInCamp) {
      this.wasInCamp = inCamp;
      if (inCamp) {
        this.events.emit('campEntered', { time: this.state.time });
      } else {
        this.events.emit('campExited', { time: this.state.time });
      }
    }

    // 2.5. Update dynamic squad formation, separation, camp healing & respawn
    updateSquad(this.state, dt);

    // 2.6. Small passive hero HP regeneration outside camp (before enemy hits)
    updateLeaderFieldRegeneration(this.state, dt);

    // 3. Update Enemy FSM (status effects, respawn, patrol, chase, attack, leader defeat)
    const leaderDefeated = updateEnemies(
      this.state,
      dt,
      this.events,
      this.nextRandom,
      this.handleEnemyDefeated
    );
    if (leaderDefeated) {
      // Leader stays at death spot until LEADER_RESPAWN_DELAY completes.
      this.state.currentZone = getZoneIdForY(leader.y);
      return;
    }

    // 3.5. Resolve combat standoff for moving human units (never pushes enemies)
    if (!this.state.isInCamp) {
      this.resolveCombatStandoff(minAllowedY, prevLeaderX, prevLeaderY, dt);
    }

    // 4. Rebuild enemy spatial grid with alive enemies
    this.enemyGrid.clear();
    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      if (enemy.aiState !== 'DEAD' && enemy.hp > 0) {
        this.enemyGrid.insert(enemy);
      }
    }

    // 5. Resolve independent dual-wield combat for leader and squad members
    updateCombat(
      this.state,
      this.enemyGrid,
      dt,
      this.events,
      this.handleEnemyDefeated
    );

    // 6. Update animal companions (FOLLOW, LEAP, ATTACK, RETURN & special effects)
    updateCompanions(
      this.state,
      this.enemyGrid,
      dt,
      this.events,
      this.handleEnemyDefeated
    );

    // 7. Magnetize & collect nearby loot up to cargo capacity
    updateLootCollection(this.state, this.lootGrid, dt, this.events);

    // 8. Auto-deliver cargo and heal leader while inside camp
    updateCampDeliveryAndHealing(this.state, dt, this.events);
  }

  public purchaseUpgrade(upgradeId: UpgradeId): boolean {
    return executePurchaseUpgrade(this.state, upgradeId, this.events);
  }

  public unlockCompanion(typeId: CompanionId): boolean {
    return executeUnlockCompanion(this.state, typeId, this.events);
  }

  public equipCompanion(typeId: CompanionId): boolean {
    return executeEquipCompanion(this.state, typeId, this.events);
  }

  public unassignCompanionFromUnit(
    unitId: string,
    companionId: CompanionId
  ): boolean {
    return executeUnassignCompanionFromUnit(
      this.state,
      unitId,
      companionId,
      this.events
    );
  }

  public unequipCompanion(typeId?: CompanionId): boolean {
    const target = typeId ?? this.state.equippedCompanionId;
    if (target === null) {
      return false;
    }
    return this.unassignCompanionFromUnit(LEADER_UNIT_ID, target);
  }

  public recruitSquadMember(memberId: SquadMemberId): boolean {
    return executeRecruitSquadMember(this.state, memberId, this.events);
  }

  public unlockZoneGate(zoneToUnlock: ZoneId): boolean {
    return executeUnlockZoneGate(this.state, zoneToUnlock, this.events);
  }

  public unlockWeapon(weaponId: WeaponId): boolean {
    return executeUnlockWeapon(this.state, weaponId, this.events);
  }

  public equipWeapon(
    unitId: string,
    hand: HandSlot,
    weaponId: WeaponId | null
  ): boolean {
    return executeEquipWeapon(this.state, unitId, hand, weaponId, this.events);
  }

  public unequipWeapon(unitId: string, hand: HandSlot): boolean {
    return this.equipWeapon(unitId, hand, null);
  }

  public assignCompanionToUnit(
    unitId: string,
    companionId: CompanionId
  ): boolean {
    return executeAssignCompanionToUnit(
      this.state,
      unitId,
      companionId,
      this.events
    );
  }

  public exportSaveData(): SaveData {
    const unitCompanions: Record<string, CompanionId[]> = {};
    const unitIds = Object.keys(this.state.unitCompanions);
    for (let i = 0; i < unitIds.length; i++) {
      const unitId = unitIds[i];
      unitCompanions[unitId] = [...this.state.unitCompanions[unitId]];
    }

    const unitLoadouts: Record<string, UnitLoadout> = {};
    const loadoutIds = Object.keys(this.state.unitLoadouts);
    for (let i = 0; i < loadoutIds.length; i++) {
      const unitId = loadoutIds[i];
      const loadout = this.state.unitLoadouts[unitId];
      unitLoadouts[unitId] = { left: loadout.left, right: loadout.right };
    }

    return {
      version: SAVE_VERSION,
      bank: {
        leather: this.state.bank.leather,
        iron: this.state.bank.iron,
        gold: this.state.bank.gold,
      },
      upgrades: {
        leader_hp: this.state.upgrades.leader_hp,
        leader_regen: this.state.upgrades.leader_regen,
        leader_speed: this.state.upgrades.leader_speed,
        cargo_capacity: this.state.upgrades.cargo_capacity,
        weapon_hunting_knife: this.state.upgrades.weapon_hunting_knife,
        weapon_hand_axe: this.state.upgrades.weapon_hand_axe,
        weapon_short_bow: this.state.upgrades.weapon_short_bow,
        weapon_hunting_spear: this.state.upgrades.weapon_hunting_spear,
        weapon_iron_mace: this.state.upgrades.weapon_iron_mace,
        weapon_heavy_axe: this.state.upgrades.weapon_heavy_axe,
        kennel_level: this.state.upgrades.kennel_level,
      },
      unlockedCompanions: [...this.state.unlockedCompanions],
      equippedCompanionId: this.state.equippedCompanionId,
      unlockedSquadIds: [...this.state.unlockedSquadIds],
      unitCompanions,
      unlockedZones: [...this.state.unlockedZones],
      defeatedBosses: [...this.state.defeatedBosses],
      unlockedWeapons: [...this.state.unlockedWeapons],
      unitLoadouts,
    };
  }

  public loadSaveData(data: SaveData): void {
    const sanitizeResource = (value: unknown): number => {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        return 0;
      }
      return Math.floor(value);
    };

    this.state.bank.leather = sanitizeResource(data.bank.leather);
    this.state.bank.iron = sanitizeResource(data.bank.iron);
    this.state.bank.gold = sanitizeResource(data.bank.gold);

    for (let i = 0; i < UPGRADE_IDS.length; i++) {
      const id = UPGRADE_IDS[i];
      const rawLevel = data.upgrades[id];
      const safeLevel =
        typeof rawLevel === 'number' && Number.isFinite(rawLevel)
          ? Math.floor(clamp(rawLevel, 0, UPGRADES[id].maxLevel))
          : 0;
      this.state.upgrades[id] = safeLevel;
    }

    const sanitizedUnlocked: CompanionId[] = [];
    if (Array.isArray(data.unlockedCompanions)) {
      for (let i = 0; i < data.unlockedCompanions.length; i++) {
        const candidate = data.unlockedCompanions[i];
        if (
          COMPANION_IDS.includes(candidate) &&
          !sanitizedUnlocked.includes(candidate)
        ) {
          sanitizedUnlocked.push(candidate);
        }
      }
    }
    this.state.unlockedCompanions = sanitizedUnlocked;

    const sanitizedUnlockedSquad: SquadMemberId[] = [];
    if (Array.isArray(data.unlockedSquadIds)) {
      for (let i = 0; i < data.unlockedSquadIds.length; i++) {
        const candidate = data.unlockedSquadIds[i];
        if (
          SQUAD_MEMBER_IDS.includes(candidate) &&
          !sanitizedUnlockedSquad.includes(candidate)
        ) {
          sanitizedUnlockedSquad.push(candidate);
        }
      }
    }
    this.state.unlockedSquadIds = sanitizedUnlockedSquad;

    const sanitizedUnlockedZones: ZoneId[] = [1];
    if (Array.isArray(data.unlockedZones)) {
      for (let i = 0; i < data.unlockedZones.length; i++) {
        const candidate = data.unlockedZones[i];
        if (
          ZONE_IDS.includes(candidate) &&
          !sanitizedUnlockedZones.includes(candidate)
        ) {
          sanitizedUnlockedZones.push(candidate);
        }
      }
    }
    sanitizedUnlockedZones.sort((a, b) => a - b);
    this.state.unlockedZones = sanitizedUnlockedZones;

    const sanitizedDefeatedBosses: EnemyTypeId[] = [];
    if (Array.isArray(data.defeatedBosses)) {
      for (let i = 0; i < data.defeatedBosses.length; i++) {
        const candidate = data.defeatedBosses[i];
        if (
          BOSS_IDS.includes(candidate) &&
          !sanitizedDefeatedBosses.includes(candidate)
        ) {
          sanitizedDefeatedBosses.push(candidate);
        }
      }
    }
    this.state.defeatedBosses = sanitizedDefeatedBosses;

    for (let i = 0; i < this.state.gates.length; i++) {
      const gate = this.state.gates[i];
      gate.isUnlocked = sanitizedUnlockedZones.includes(gate.zoneToUnlock);
    }

    this.state.leaderMaxCompanionSlots = sanitizedUnlockedZones.includes(3)
      ? LEADER_ZONE3_COMPANION_SLOTS
      : LEADER_MAX_COMPANION_SLOTS;

    const validUnitIds = new Set<string>([
      LEADER_UNIT_ID,
      ...sanitizedUnlockedSquad,
    ]);
    const sanitizedUnitCompanions: Record<string, CompanionId[]> = {
      [LEADER_UNIT_ID]: [],
    };
    for (let i = 0; i < sanitizedUnlockedSquad.length; i++) {
      sanitizedUnitCompanions[sanitizedUnlockedSquad[i]] = [];
    }

    if (
      data.unitCompanions &&
      typeof data.unitCompanions === 'object' &&
      !Array.isArray(data.unitCompanions)
    ) {
      const keys = Object.keys(data.unitCompanions);
      for (let i = 0; i < keys.length; i++) {
        const unitId = keys[i];
        if (!validUnitIds.has(unitId)) {
          continue;
        }
        const rawList = data.unitCompanions[unitId];
        if (!Array.isArray(rawList)) {
          continue;
        }
        const maxSlots = getUnitMaxCompanionSlots(unitId, this.state);
        const list: CompanionId[] = [];
        for (let j = 0; j < rawList.length && list.length < maxSlots; j++) {
          const companionId = rawList[j];
          if (
            COMPANION_IDS.includes(companionId) &&
            sanitizedUnlocked.includes(companionId) &&
            !list.includes(companionId)
          ) {
            list.push(companionId);
          }
        }
        sanitizedUnitCompanions[unitId] = list;
      }
    } else if (
      data.equippedCompanionId !== undefined &&
      data.equippedCompanionId !== null &&
      sanitizedUnlocked.includes(data.equippedCompanionId)
    ) {
      sanitizedUnitCompanions[LEADER_UNIT_ID] = [data.equippedCompanionId];
    }

    this.state.unitCompanions = sanitizedUnitCompanions;
    this.state.equippedCompanionId =
      sanitizedUnitCompanions[LEADER_UNIT_ID][0] ?? null;

    const sanitizedUnlockedWeapons: WeaponId[] = [...INITIAL_UNLOCKED_WEAPONS];
    if (Array.isArray(data.unlockedWeapons)) {
      for (let i = 0; i < data.unlockedWeapons.length; i++) {
        const candidate = data.unlockedWeapons[i];
        if (
          WEAPON_IDS.includes(candidate) &&
          !sanitizedUnlockedWeapons.includes(candidate)
        ) {
          sanitizedUnlockedWeapons.push(candidate);
        }
      }
    }
    this.state.unlockedWeapons = sanitizedUnlockedWeapons;

    const getDefaultLoadout = (unitId: string): UnitLoadout => {
      if (unitId === LEADER_UNIT_ID) {
        return {
          left: LEADER_DEFAULT_LEFT_WEAPON,
          right: LEADER_DEFAULT_RIGHT_WEAPON,
        };
      }
      const memberCfg = SQUAD_MEMBERS[unitId as SquadMemberId];
      return {
        left: memberCfg.defaultLeftWeapon,
        right: memberCfg.defaultRightWeapon,
      };
    };

    const sanitizedLoadouts: Record<string, UnitLoadout> = {
      [LEADER_UNIT_ID]: getDefaultLoadout(LEADER_UNIT_ID),
    };
    for (let i = 0; i < sanitizedUnlockedSquad.length; i++) {
      const memberId = sanitizedUnlockedSquad[i];
      sanitizedLoadouts[memberId] = getDefaultLoadout(memberId);
    }

    if (
      data.unitLoadouts &&
      typeof data.unitLoadouts === 'object' &&
      !Array.isArray(data.unitLoadouts)
    ) {
      const loadoutKeys = Object.keys(data.unitLoadouts);
      for (let i = 0; i < loadoutKeys.length; i++) {
        const unitId = loadoutKeys[i];
        if (!validUnitIds.has(unitId)) {
          continue;
        }
        const rawLoadout = data.unitLoadouts[unitId];
        if (!rawLoadout || typeof rawLoadout !== 'object') {
          continue;
        }
        const defaults = getDefaultLoadout(unitId);
        const left =
          rawLoadout.left === null
            ? null
            : WEAPON_IDS.includes(rawLoadout.left) &&
                (sanitizedUnlockedWeapons.includes(rawLoadout.left) ||
                  rawLoadout.left === defaults.left)
              ? rawLoadout.left
              : defaults.left;
        const right =
          rawLoadout.right === null
            ? null
            : WEAPON_IDS.includes(rawLoadout.right) &&
                (sanitizedUnlockedWeapons.includes(rawLoadout.right) ||
                  rawLoadout.right === defaults.right)
              ? rawLoadout.right
              : defaults.right;
        sanitizedLoadouts[unitId] = { left, right };
      }
    }

    this.state.unitLoadouts = sanitizedLoadouts;
    this.state.leader.respawnTimer = 0;
    this.state.leader.hpRegenAccumulator = 0;
    this.state.leaderAttackerId = null;
    this.state.leaderAttackerTimer = 0;
    this.state.leader.leftHand.cooldownRemaining = 0;
    this.state.leader.leftHand.hitCounter = 0;
    this.state.leader.rightHand.cooldownRemaining = 0;
    this.state.leader.rightHand.hitCounter = 0;

    syncSquadMembers(this.state);
    applyUpgradesToState(this.state);
    syncActiveCompanions(this.state);
  }

  private resolveCombatStandoff(
    minAllowedY: number,
    prevLeaderX: number,
    prevLeaderY: number,
    dt: number
  ): void {
    const { leader, squadMembers, enemies, worldWidth, worldHeight } = this.state;

    const clampMoverAgainstEnemies = (
      unit: {
        x: number;
        y: number;
        vx: number;
        vy: number;
        hp: number;
        respawnTimer: number;
      },
      prevX: number,
      prevY: number,
      isLeader: boolean
    ): void => {
      if (unit.hp <= 0 || (!isLeader && unit.respawnTimer > 0)) {
        return;
      }
      if (unit.vx * unit.vx + unit.vy * unit.vy <= VELOCITY_EPSILON_SQ) {
        return;
      }
      for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (
          enemy.aiState === 'DEAD' ||
          enemy.aiState === 'PATROL' ||
          enemy.hp <= 0
        ) {
          continue;
        }
        const minDist = getCombatStandoffDistance(enemy);
        const dx = unit.x - enemy.x;
        const dy = unit.y - enemy.y;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDist * minDist) {
          continue;
        }
        const prevDx = prevX - enemy.x;
        const prevDy = prevY - enemy.y;
        const prevDistSq = prevDx * prevDx + prevDy * prevDy;
        // Allow moving away if already inside standoff radius; only block approaching/closing in.
        if (distSq > prevDistSq + 1e-4) {
          continue;
        }
        let nx = 0;
        let ny = 1;
        if (distSq > VELOCITY_EPSILON_SQ) {
          const invDist = 1 / Math.sqrt(distSq);
          nx = dx * invDist;
          ny = dy * invDist;
        } else if (prevDistSq > VELOCITY_EPSILON_SQ) {
          const invPrevDist = 1 / Math.sqrt(prevDistSq);
          nx = prevDx * invPrevDist;
          ny = prevDy * invPrevDist;
        }

        if (
          isLeader &&
          enemy.status.stunTimer <= 0 &&
          enemy.aiState !== 'TELEGRAPH'
        ) {
          const dist = Math.sqrt(distSq);
          const overlap = Math.max(0, minDist - dist);
          const yieldSpeed = enemy.isBoss
            ? BOSS_COMBAT_YIELD_SPEED
            : ENEMY_COMBAT_YIELD_SPEED;
          const enemyNudge = Math.min(overlap * 0.2, yieldSpeed * dt);
          if (enemyNudge > 0) {
            let enemyMinY = enemy.radius;
            const { gates } = this.state;
            for (let g = 0; g < gates.length; g++) {
              const gate = gates[g];
              if (!gate.isUnlocked && enemy.y >= gate.gateY) {
                const barrierY = gate.gateY + GATE_BARRIER_PADDING;
                if (barrierY > enemyMinY) {
                  enemyMinY = barrierY;
                }
              }
            }
            enemy.x = clamp(
              enemy.x - nx * enemyNudge,
              enemy.radius,
              worldWidth - enemy.radius
            );
            enemy.y = clamp(
              enemy.y - ny * enemyNudge,
              enemyMinY,
              worldHeight - enemy.radius
            );
            resolveCircleAgainstObstacles(
              enemy,
              enemy.radius,
              this.state.obstacles,
              worldWidth,
              worldHeight,
              enemyMinY
            );
          }
        }

        unit.x = clamp(enemy.x + nx * minDist, 0, worldWidth);
        unit.y = clamp(enemy.y + ny * minDist, minAllowedY, worldHeight);
        resolveCircleAgainstObstacles(
          unit,
          UNIT_BODY_RADIUS,
          this.state.obstacles,
          worldWidth,
          worldHeight,
          minAllowedY
        );
      }
    };

    clampMoverAgainstEnemies(leader, prevLeaderX, prevLeaderY, true);
    for (let m = 0; m < squadMembers.length; m++) {
      const member = squadMembers[m];
      clampMoverAgainstEnemies(
        member,
        member.x - member.vx * dt,
        member.y - member.vy * dt,
        false
      );
    }
    this.state.currentZone = getZoneIdForY(leader.y);
  }

  public isLeaderInCamp(): boolean {
    const dx = this.state.leader.x - this.state.campCenter.x;
    const dy = this.state.leader.y - this.state.campCenter.y;
    const r = this.state.campRadius;
    return dx * dx + dy * dy <= r * r;
  }

  public getState(): Readonly<GameState> {
    return this.state;
  }
}
