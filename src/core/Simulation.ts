import {
  BOSS_COMBAT_YIELD_SPEED,
  BOSS_IDS,
  CAMP_CENTER_X,
  CAMP_CENTER_Y,
  CAMP_RADIUS,
  COMPANION_IDS,
  ENEMIES,
  ENEMY_COMBAT_YIELD_SPEED,
  FOG_GATE_UNLOCK_REVEAL_RADIUS,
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
  MAX_LEADER_BONUS_HP,
  MAX_LEADER_BONUS_REGEN,
  MAX_LEADER_BONUS_SPEED,
  ROAD_SPEED_BONUS,
  SAVE_VERSION,
  SPATIAL_CELL_SIZE,
  SQUAD_MEMBERS,
  SQUAD_MEMBER_IDS,
  STAT_CARRIER_PROFILES,
  STAT_CARRIER_REWARDS_BY_ZONE,
  UNIT_BODY_RADIUS,
  UPGRADE_IDS,
  UPGRADES,
  WAYPOINT_CLEAR_DISTANCE,
  WEAPON_IDS,
  WORLD_HEIGHT,
  WORLD_MAX_X,
  WORLD_MAX_Y,
  WORLD_MIN_X,
  WORLD_MIN_Y,
  WORLD_WIDTH,
  ZONE_IDS,
} from './BalanceConfig';
import { updateCombat } from './CombatSystem';
import { updateCompanions } from './CompanionAI';
import {
  applyUpgradesToState,
  assignCompanionToUnit as executeAssignCompanionToUnit,
  createInitialLeaderStatBonuses,
  createInitialUnitLoadouts,
  createInitialUpgrades,
  equipCompanion as executeEquipCompanion,
  equipWeapon as executeEquipWeapon,
  getUnitMaxCompanionSlots,
  grantLeaderStatBonus,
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
import { FogOfWar } from './FogOfWar';
import { createWorldMapLayout } from './MapLayout';
import { SpatialGrid } from './SpatialGrid';
import { computeFormationTarget, updateSquad } from './SquadSystem';
import { WorldMap } from './WorldMap';
import type {
  CompanionId,
  CoreEventMap,
  EnemySpawnSpec,
  EnemyState,
  EnemyTypeId,
  GameState,
  HandSlot,
  InputState,
  LeaderBonusStatType,
  LootDrop,
  MapObstacle,
  MovementResolution,
  RoadPolyline,
  SaveData,
  SquadMemberId,
  UnitLoadout,
  UpgradeId,
  Vec2,
  WeaponId,
  ZoneGateState,
  ZoneId,
} from './types';

const VELOCITY_EPSILON_SQ = 1e-6;
const DEFAULT_RNG_SEED = 20261229;

const leaderMoveScratch: MovementResolution = { x: 0, y: 0, collided: false };
const standoffMoveScratch: MovementResolution = { x: 0, y: 0, collided: false };
const loadPosScratch: Vec2 = { x: 0, y: 0 };

export interface SimulationOptions {
  enemies?: EnemyState[];
  obstacles?: MapObstacle[];
  roads?: RoadPolyline[];
  gates?: ZoneGateState[];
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
  y: number,
  statRewardType?: LeaderBonusStatType
): EnemyState {
  const cfg = ENEMIES[typeId];
  const profile = statRewardType ? STAT_CARRIER_PROFILES[statRewardType] : null;
  const maxHp = profile ? Math.round(cfg.maxHp * profile.hpMultiplier) : cfg.maxHp;
  const speed = profile ? Math.round(cfg.speed * profile.speedMultiplier) : cfg.speed;
  const damage = profile ? Math.round(cfg.damage * profile.damageMultiplier) : cfg.damage;
  const statReward = statRewardType
    ? {
        stat: statRewardType,
        amount: STAT_CARRIER_REWARDS_BY_ZONE[cfg.zoneId][statRewardType],
      }
    : null;
  const powerScale = profile ? profile.visualScaleMultiplier : 1;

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
    hp: maxHp,
    maxHp,
    speed,
    damage,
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
    statReward,
    powerScale,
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

function createInitialEnemies(spawns: readonly EnemySpawnSpec[]): EnemyState[] {
  const enemies: EnemyState[] = [];

  for (let i = 0; i < spawns.length; i++) {
    const spec = spawns[i];
    const x = clamp(spec.x, WORLD_MIN_X + 40, WORLD_MAX_X - 40);
    const y = clamp(spec.y, WORLD_MIN_Y + 40, WORLD_MAX_Y - 40);
    const id = ENEMIES[spec.typeId].isBoss
      ? spec.typeId
      : `${spec.typeId}_${i + 1}`;
    enemies.push(createEnemyState(id, spec.typeId, x, y, spec.statRewardType));
  }

  return enemies;
}

export class Simulation {
  public readonly events = new EventBus<CoreEventMap>();

  private readonly state: GameState;
  private readonly worldMap: WorldMap;
  private readonly fogOfWar = new FogOfWar();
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
    if (enemy.statReward !== null) {
      grantLeaderStatBonus(this.state, enemy, this.events);
      return;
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

    const layout = createWorldMapLayout();
    const obstacles = options?.obstacles ?? layout.obstacles;
    const roads = options?.roads ?? layout.roads;
    const gates = options?.gates ?? layout.gates;
    const enemies = options?.enemies ?? createInitialEnemies(layout.enemySpawns);

    this.worldMap = new WorldMap(obstacles, roads, {
      minX: WORLD_MIN_X,
      maxX: WORLD_MAX_X,
      minY: WORLD_MIN_Y,
      maxY: WORLD_MAX_Y,
    });

    this.fogOfWar.revealInitialArea();
    this.fogOfWar.updateForPosition(campCenterX, campCenterY);

    this.state = {
      time: 0,
      worldMinX: WORLD_MIN_X,
      worldMaxX: WORLD_MAX_X,
      worldMinY: WORLD_MIN_Y,
      worldMaxY: WORLD_MAX_Y,
      worldWidth: WORLD_WIDTH,
      worldHeight: WORLD_HEIGHT,
      campCenter: {
        x: campCenterX,
        y: campCenterY,
      },
      campRadius: CAMP_RADIUS,
      isInCamp: true,
      leaderOnRoad: this.worldMap.isPointOnRoad(campCenterX, campCenterY),
      currentZone: this.worldMap.getZoneAt(campCenterX, campCenterY),
      unlockedZones: [1],
      defeatedBosses: [],
      gates,
      obstacles,
      roads,
      worldMap: this.worldMap,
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
      enemies,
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
      leaderStatBonuses: createInitialLeaderStatBonuses(),
      unlockedWeapons: [...INITIAL_UNLOCKED_WEAPONS],
      unitLoadouts: createInitialUnitLoadouts(),
      waypoint: null,
      fogVersion: this.fogOfWar.getVersion(),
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

    const { leader, enemies } = this.state;
    this.state.time += dt;

    // 0. If leader is defeated, hold at death site while enemies disengage until respawn timer completes.
    if (leader.respawnTimer > 0 || leader.hp <= 0) {
      leader.vx = 0;
      leader.vy = 0;
      leader.respawnTimer = Math.max(0, leader.respawnTimer - dt);
      if (leader.respawnTimer <= 1e-9) {
        respawnLeaderAtCamp(this.state, this.events);
        this.state.currentZone = this.worldMap.getZoneAt(leader.x, leader.y);
        this.state.leaderOnRoad = this.worldMap.isPointOnRoad(leader.x, leader.y);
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

    // 1. Move leader (road speed bonus + sliding collision against obstacles, lakes, and locked gates)
    const wasOnRoad = this.worldMap.isPointOnRoad(leader.x, leader.y);
    const effectiveSpeed = wasOnRoad
      ? leader.speed * (1 + ROAD_SPEED_BONUS)
      : leader.speed;
    const vx = this.input.moveX * effectiveSpeed;
    const vy = this.input.moveY * effectiveSpeed;

    const prevLeaderX = leader.x;
    const prevLeaderY = leader.y;
    leader.vx = vx;
    leader.vy = vy;
    this.worldMap.resolveMovement(
      leader.x + vx * dt,
      leader.y + vy * dt,
      UNIT_BODY_RADIUS,
      false,
      this.state.gates,
      leaderMoveScratch
    );
    leader.x = leaderMoveScratch.x;
    leader.y = leaderMoveScratch.y;
    this.state.leaderOnRoad = this.worldMap.isPointOnRoad(leader.x, leader.y);
    this.state.currentZone = this.worldMap.getZoneAt(leader.x, leader.y);

    if (this.fogOfWar.updateForPosition(leader.x, leader.y)) {
      this.state.fogVersion = this.fogOfWar.getVersion();
      this.events.emit('fog:updated', { version: this.state.fogVersion });
    }

    if (this.state.waypoint !== null) {
      const wpDx = leader.x - this.state.waypoint.x;
      const wpDy = leader.y - this.state.waypoint.y;
      if (wpDx * wpDx + wpDy * wpDy <= WAYPOINT_CLEAR_DISTANCE * WAYPOINT_CLEAR_DISTANCE) {
        this.state.waypoint = null;
        this.events.emit('waypoint:changed', { waypoint: null });
      }
    }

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
      this.state.currentZone = this.worldMap.getZoneAt(leader.x, leader.y);
      return;
    }

    // 3.5. Resolve combat standoff for moving human units (never pushes enemies deeply)
    if (!this.state.isInCamp) {
      this.resolveCombatStandoff(prevLeaderX, prevLeaderY, dt);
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
    const unlocked = executeUnlockZoneGate(
      this.state,
      zoneToUnlock,
      this.events
    );
    if (unlocked) {
      for (let i = 0; i < this.state.gates.length; i++) {
        const gate = this.state.gates[i];
        if (gate.zoneToUnlock === zoneToUnlock) {
          if (
            this.fogOfWar.revealCircle(
              gate.x,
              gate.y,
              FOG_GATE_UNLOCK_REVEAL_RADIUS
            )
          ) {
            this.state.fogVersion = this.fogOfWar.getVersion();
            this.events.emit('fog:updated', { version: this.state.fogVersion });
          }
          break;
        }
      }
    }
    return unlocked;
  }

  public setWaypoint(pos: Vec2 | null): void {
    if (pos === null) {
      if (this.state.waypoint !== null) {
        this.state.waypoint = null;
        this.events.emit('waypoint:changed', { waypoint: null });
      }
      return;
    }
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
      return;
    }
    const clamped: Vec2 = {
      x: clamp(pos.x, WORLD_MIN_X, WORLD_MAX_X),
      y: clamp(pos.y, WORLD_MIN_Y, WORLD_MAX_Y),
    };
    this.state.waypoint = clamped;
    this.events.emit('waypoint:changed', {
      waypoint: { x: clamped.x, y: clamped.y },
    });
  }

  public getFogOfWar(): FogOfWar {
    return this.fogOfWar;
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
      leaderStatBonuses: {
        hp: this.state.leaderStatBonuses.hp,
        regen: this.state.leaderStatBonuses.regen,
        speed: this.state.leaderStatBonuses.speed,
      },
      fogOfWarBase64: this.fogOfWar.serialize(),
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
    // Always restore leader safely at Ana Kamp (0, 0) when loading any save.
    this.state.leader.x = this.state.campCenter.x;
    this.state.leader.y = this.state.campCenter.y;
    if (
      typeof data.fogOfWarBase64 === 'string' &&
      data.fogOfWarBase64.length > 0
    ) {
      this.fogOfWar.deserialize(data.fogOfWarBase64);
    } else {
      this.fogOfWar.resetToInitial();
    }
    this.state.fogVersion = this.fogOfWar.getVersion();
    this.state.waypoint = null;
    this.events.emit('fog:updated', { version: this.state.fogVersion });
    this.state.leader.vx = 0;
    this.state.leader.vy = 0;
    this.state.leader.respawnTimer = 0;
    this.state.leader.hpRegenAccumulator = 0;
    this.state.leaderAttackerId = null;
    this.state.leaderAttackerTimer = 0;
    this.state.leader.leftHand.cooldownRemaining = 0;
    this.state.leader.leftHand.hitCounter = 0;
    this.state.leader.rightHand.cooldownRemaining = 0;
    this.state.leader.rightHand.hitCounter = 0;
    this.state.isInCamp = true;
    this.wasInCamp = true;
    this.state.leaderOnRoad = this.worldMap.isPointOnRoad(
      this.state.campCenter.x,
      this.state.campCenter.y
    );
    this.state.currentZone = this.worldMap.getZoneAt(
      this.state.campCenter.x,
      this.state.campCenter.y
    );

    syncSquadMembers(this.state);
    for (let i = 0; i < this.state.squadMembers.length; i++) {
      const member = this.state.squadMembers[i];
      if (member.roleId !== 'leader') {
        computeFormationTarget(
          this.state.campCenter.x,
          this.state.campCenter.y,
          this.state.formationAngle,
          SQUAD_MEMBERS[member.roleId].formationSlot,
          this.state.worldMinX,
          this.state.worldMaxX,
          this.state.worldMinY,
          this.state.worldMaxY,
          loadPosScratch
        );
        member.x = loadPosScratch.x;
        member.y = loadPosScratch.y;
      }
      member.vx = 0;
      member.vy = 0;
    }
    const sanitizeBonus = (value: unknown, cap: number): number => {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        return 0;
      }
      return Math.round(clamp(value, 0, cap) * 1000) / 1000;
    };
    const rawBonuses = data.leaderStatBonuses;
    this.state.leaderStatBonuses = {
      hp: sanitizeBonus(rawBonuses?.hp, MAX_LEADER_BONUS_HP),
      regen: sanitizeBonus(rawBonuses?.regen, MAX_LEADER_BONUS_REGEN),
      speed: sanitizeBonus(rawBonuses?.speed, MAX_LEADER_BONUS_SPEED),
    };

    applyUpgradesToState(this.state);
    syncActiveCompanions(this.state);
    for (let i = 0; i < this.state.companions.length; i++) {
      const companion = this.state.companions[i];
      companion.x = this.state.campCenter.x;
      companion.y = this.state.campCenter.y;
      companion.aiState = 'FOLLOW';
      companion.targetEnemyId = null;
    }
  }

  private resolveCombatStandoff(
    prevLeaderX: number,
    prevLeaderY: number,
    dt: number
  ): void {
    const { leader, squadMembers, enemies, gates } = this.state;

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
            this.worldMap.resolveMovement(
              enemy.x - nx * enemyNudge,
              enemy.y - ny * enemyNudge,
              enemy.radius,
              false,
              gates,
              standoffMoveScratch
            );
            enemy.x = standoffMoveScratch.x;
            enemy.y = standoffMoveScratch.y;
          }
        }

        this.worldMap.resolveMovement(
          enemy.x + nx * minDist,
          enemy.y + ny * minDist,
          UNIT_BODY_RADIUS,
          false,
          gates,
          standoffMoveScratch
        );
        unit.x = standoffMoveScratch.x;
        unit.y = standoffMoveScratch.y;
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
    this.state.currentZone = this.worldMap.getZoneAt(leader.x, leader.y);
    this.state.leaderOnRoad = this.worldMap.isPointOnRoad(leader.x, leader.y);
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
