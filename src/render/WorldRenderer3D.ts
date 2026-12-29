import * as THREE from 'three';
import {
  ARROW_VFX_DURATION,
  CAMERA_LERP_SPEED,
  COMPANIONS,
  ENEMIES,
  HIT_FLASH_DURATION,
  HIT_JITTER_DURATION,
  LEADER_DEATH_HOLD_DURATION,
  LEADER_RESPAWN_DELAY,
  LEADER_RESPAWN_PAN_DURATION,
  WEAPONS,
} from '../core/BalanceConfig';
import type { EventBus } from '../core/EventBus';
import type { FogOfWar } from '../core/FogOfWar';
import type {
  BossSlamEvent,
  CampDeliveredEvent,
  CompanionState,
  CoreEventMap,
  EnemyRespawnedEvent,
  EnemyState,
  EnemyTypeId,
  GameState,
  HumanUnitState,
  LeaderBonusStatType,
  LeaderDefeatedEvent,
  LeaderHitEvent,
  LeaderRespawnedEvent,
  LeaderStatGainedEvent,
  LootCollectedEvent,
  LootDrop,
  LootSpawnedEvent,
  TargetDefeatedEvent,
  TargetHitEvent,
  UnitLoadoutChangedEvent,
  WeaponAttackEvent,
  WeaponId,
  ZoneGateState,
  ZoneId,
} from '../core/types';
import {
  CameraFeedback,
  HIT_STOP_BOSS_SLAM,
  HIT_STOP_HEAVY_WEAPON,
  TRAUMA_BOSS_SLAM,
  TRAUMA_ENEMY_DEATH,
  TRAUMA_HEAVY_WEAPON,
  TRAUMA_LEADER_HIT,
} from './CameraFeedback';
import { EnvironmentBuilder } from './EnvironmentBuilder';
import { ModularUnitView3D } from './ModularUnitView3D';
import {
  AssetLibrary3D,
  ENEMY_VISUAL_SCALE,
  RespawnTimerSprite3D,
  TextPlaqueSprite3D,
  type CampStationsVisual3D,
  type CompanionVisual3D,
  type EnemyVisual3D,
} from './ProceduralAssets3D';
import {
  FOG_PLANE_Y,
  HAWK_CRUISE_Y,
  WORLD_SCALE,
  coreAngleToWorldYaw,
  toWorldSize,
  toWorldX,
  toWorldZ,
  type EffectsQuality,
} from './RenderConstants';
import { TerrainBuilder } from './TerrainBuilder';
import { TextureRegistry } from './TextureRegistry';
import { VfxManager3D, type DamageTextKind } from './VfxManager3D';
import { WaterBuilder } from './WaterBuilder';

const FOG_UNEXPLORED_R = 16;
const FOG_UNEXPLORED_G = 20;
const FOG_UNEXPLORED_B = 24;
const FOG_UNEXPLORED_A = 216;
const TELEGRAPH_POOL_SIZE = 4;
const RESPAWN_MARKER_POOL_SIZE = 20;
const ATMOSPHERE_COUNT = 24;
const ENEMY_CULL_DIST_CORE = 1250;
const RETURN_ARROW_ORBIT_M = 1.05;
const WAYPOINT_ARROW_ORBIT_M = 1.28;
const WAYPOINT_OFFSCREEN_DIST_M = 9.5;
const HIT_SQUASH_DURATION = 0.14;
const BLEED_TICK_DISPLAY_INTERVAL = 0.5;
const POST_DEATH_REWARD_DELAY = 0.08;

export interface PendingVisualRewards {
  readonly cargoLoad: number;
  readonly statHp: number;
  readonly statRegen: number;
  readonly statSpeed: number;
}

interface EnemyEntry3D {
  visual: EnemyVisual3D;
  facingAngle: number;
  isBoss: boolean;
  flashTimer: number;
  jitterTimer: number;
  squashTimer: number;
  jitterSeed: number;
  bleedTickTimer: number;
  lastHpRatio: number;
  lastHpText: number;
  lastX: number;
  lastY: number;
  walkPhase: number;
  displayedHp: number;
  pendingHitCount: number;
  pendingDeathTimer: number;
  pendingDeathX: number;
  pendingDeathY: number;
}

interface CompanionEntry3D {
  visual: CompanionVisual3D;
  lastHpRatio: number;
}

interface HumanUnitEntry3D {
  view: ModularUnitView3D;
  lastHpRatio: number;
  lastHpText: number;
}

interface GateEntry3D {
  root: THREE.Group;
  barricade: THREE.Group;
  plaque: TextPlaqueSprite3D;
  lastUnlocked: boolean | null;
  lastBossDefeated: boolean | null;
}

interface TelegraphSlot3D {
  root: THREE.Group;
  baseDisc: THREE.Mesh;
  fillDisc: THREE.Mesh;
  outerRing: THREE.Mesh;
}

interface RespawnMarkerSlot3D {
  root: THREE.Group;
  groundRing: THREE.Mesh;
  groundRingMat: THREE.MeshBasicMaterial;
  innerDisc: THREE.Mesh;
  innerDiscMat: THREE.MeshBasicMaterial;
  badge: RespawnTimerSprite3D;
}

interface PendingMeleeVfxSlot {
  active: boolean;
  timer: number;
  event: WeaponAttackEvent;
  targetX: number;
  targetY: number;
  triggerHeavyCamera: boolean;
}

interface PendingHitSlot {
  active: boolean;
  timer: number;
  targetId: string;
  damage: number;
  remainingHp: number;
  x: number;
  y: number;
  kind: DamageTextKind;
}

interface PendingStatGainSlot {
  active: boolean;
  timer: number;
  stat: LeaderBonusStatType;
  amount: number;
}

interface PendingFlyingLootSlot {
  active: boolean;
  timer: number;
  event: LootCollectedEvent;
}

interface AtmosphereMote {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  phase: number;
  size: number;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export class WorldRenderer3D {
  private readonly scene: THREE.Scene;
  private readonly worldRoot = new THREE.Group();
  private readonly entitiesGroup = new THREE.Group();
  private readonly gatesGroup = new THREE.Group();
  private readonly lootGroup = new THREE.Group();

  private readonly assets = new AssetLibrary3D();
  private readonly textureRegistry: TextureRegistry;
  private readonly terrainBuilder: TerrainBuilder;
  private readonly waterBuilder: WaterBuilder;
  private readonly environmentBuilder: EnvironmentBuilder;
  private readonly vfxManager: VfxManager3D;
  private readonly cameraFeedback = new CameraFeedback();
  private readonly fogOfWar: FogOfWar;
  private readonly fogData: Uint8Array;
  private readonly fogTexture: THREE.DataTexture;
  private readonly fogMesh: THREE.Mesh;
  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  private readonly campStations: CampStationsVisual3D;
  private readonly telegraphSlots: TelegraphSlot3D[] = [];
  private readonly respawnMarkerSlots: RespawnMarkerSlot3D[] = [];
  private readonly returnArrow = new THREE.Group();
  private readonly waypointMarker = new THREE.Group();
  private readonly waypointRingOuter: THREE.Mesh;
  private readonly waypointDiamond: THREE.Mesh;
  private readonly waypointArrow = new THREE.Group();

  private readonly atmosphereMesh: THREE.InstancedMesh;
  private readonly atmosphereMat: THREE.MeshBasicMaterial;
  private readonly atmosphereMotes: AtmosphereMote[] = [];
  private lastAtmosphereZone: ZoneId | null = null;

  private readonly gateEntries = new Map<ZoneId, GateEntry3D>();
  private readonly unitEntries = new Map<string, HumanUnitEntry3D>();
  private readonly seenUnitIds = new Set<string>();
  private readonly enemyEntries = new Map<string, EnemyEntry3D>();
  private readonly companionEntries = new Map<string, CompanionEntry3D>();
  private readonly seenCompanionIds = new Set<string>();
  private readonly lootEntries = new Map<string, THREE.Group>();
  private readonly seenLootIds = new Set<string>();
  private readonly unsubscribers: (() => void)[] = [];

  private readonly pendingMeleeVfx: PendingMeleeVfxSlot[] = [];
  private readonly pendingHits: PendingHitSlot[] = [];
  private readonly pendingLootRevealTimers = new Map<string, number>();
  private readonly pendingStatGains: PendingStatGainSlot[] = [];
  private readonly pendingFlyingLoots: PendingFlyingLootSlot[] = [];
  private readonly pendingVisualRewards = {
    cargoLoad: 0,
    statHp: 0,
    statRegen: 0,
    statSpeed: 0,
  };
  private readonly onVisualLootCollected?: () => void;
  private readonly currentAttackRemainingTargets: string[] = [];
  private readonly lastPendingHitDelayByEnemy = new Map<string, number>();
  private currentAttackWeaponId: WeaponId | null = null;
  private currentAttackImpactDelay = 0;

  // Reusable scratch objects (zero per-frame allocations)
  private readonly scratchMat4 = new THREE.Matrix4();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchScale = new THREE.Vector3();

  private readonly campCenterX: number;
  private readonly campCenterY: number;
  private latestState: Readonly<GameState>;
  private lastFogVersion = -1;
  private effectsQuality: EffectsQuality = 'high';
  private visualTime = 0;

  private cameraInitialized = false;
  private camX = 0;
  private camY = 0;
  private shakeOffsetX = 0;
  private shakeOffsetY = 0;

  private leaderDeathActive = false;
  private leaderDeathX = 0;
  private leaderDeathY = 0;
  private leaderDeathElapsed = 0;
  private leaderPanStarted = false;
  private leaderPanStartCamX = 0;
  private leaderPanStartCamY = 0;

  constructor(
    scene: THREE.Scene,
    initialState: Readonly<GameState>,
    events: EventBus<CoreEventMap>,
    fogOfWar: FogOfWar,
    onVisualLootCollected?: () => void
  ) {
    this.scene = scene;
    this.latestState = initialState;
    this.fogOfWar = fogOfWar;
    this.onVisualLootCollected = onVisualLootCollected;
    this.campCenterX = initialState.campCenter.x;
    this.campCenterY = initialState.campCenter.y;
    this.vfxManager = new VfxManager3D(this.assets);

    // 1. V2.4 PBR texture registry, 1024x1024 splatmap terrain, animated water, instanced nature
    this.textureRegistry = new TextureRegistry();
    this.terrainBuilder = new TerrainBuilder(initialState, this.textureRegistry);
    this.waterBuilder = new WaterBuilder(initialState.obstacles, this.textureRegistry);
    this.environmentBuilder = new EnvironmentBuilder(initialState);
    this.worldRoot.add(
      this.terrainBuilder.group,
      this.waterBuilder.group,
      this.environmentBuilder.group
    );

    // 2. Camp stations (Campfire, Anvil, Kennel)
    this.campStations = this.assets.createCampStations();
    this.campStations.campfireRoot.position.set(
      toWorldX(initialState.campCenter.x),
      0,
      toWorldZ(initialState.campCenter.y)
    );
    this.campStations.anvilRoot.position.set(
      toWorldX(initialState.campCenter.x - 78),
      0,
      toWorldZ(initialState.campCenter.y - 64)
    );
    this.campStations.kennelRoot.position.set(
      toWorldX(initialState.campCenter.x + 78),
      0,
      toWorldZ(initialState.campCenter.y - 64)
    );
    this.worldRoot.add(
      this.campStations.campfireRoot,
      this.campStations.anvilRoot,
      this.campStations.kennelRoot
    );

    // 3. Gates
    this.buildGates(initialState.gates);

    // 5. Telegraph ring pool
    this.buildTelegraphPool();
    this.buildRespawnMarkerPool();

    // 6. Arrows & Waypoint marker
    const wpParts = this.buildArrowsAndWaypoint();
    this.waypointRingOuter = wpParts.ringOuter;
    this.waypointDiamond = wpParts.diamond;

    // 7. 3D Fog of War DataTexture (64x64 linear filtered, Y-flipped to match -Z North)
    const gs = fogOfWar.gridSize;
    this.fogData = new Uint8Array(gs * gs * 4);
    this.fogTexture = new THREE.DataTexture(
      this.fogData,
      gs,
      gs,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.fogTexture.minFilter = THREE.LinearFilter;
    this.fogTexture.magFilter = THREE.LinearFilter;
    this.fogTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.fogTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.fogTexture.generateMipmaps = false;

    const fogGeo = this.trackGeo(
      new THREE.PlaneGeometry(
        toWorldSize(initialState.worldWidth),
        toWorldSize(initialState.worldHeight)
      )
    );
    const fogMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.fogTexture,
        transparent: true,
        depthWrite: false,
      })
    );
    this.fogMesh = new THREE.Mesh(fogGeo, fogMat);
    this.fogMesh.rotation.x = -Math.PI * 0.5;
    this.fogMesh.position.set(0, FOG_PLANE_Y, 0);
    this.fogMesh.renderOrder = 60;

    // 8. 3D Atmosphere motes (InstancedMesh)
    const atmoGeo = this.trackGeo(new THREE.OctahedronGeometry(0.08, 0));
    this.atmosphereMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfde68a,
        transparent: true,
        opacity: 0.55,
      })
    );
    this.atmosphereMesh = new THREE.InstancedMesh(atmoGeo, this.atmosphereMat, ATMOSPHERE_COUNT);
    this.atmosphereMesh.frustumCulled = false;
    this.atmosphereMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.initAtmosphereMotes();

    this.worldRoot.add(
      this.gatesGroup,
      this.lootGroup,
      this.entitiesGroup,
      this.returnArrow,
      this.waypointMarker,
      this.waypointArrow,
      this.vfxManager.group,
      this.atmosphereMesh,
      this.fogMesh
    );
    this.scene.add(this.worldRoot);

    // Initial sync
    this.syncGates(initialState.gates, initialState.defeatedBosses);
    this.syncEnemies(initialState.enemies, 0, initialState.time);
    this.syncRespawnMarkers(initialState.enemies);
    this.syncCompanions(initialState.companions, initialState.time);
    this.syncUnits(initialState.leader, initialState.squadMembers, 0);
    this.syncLootDrops(initialState.lootDrops);
    this.syncFogTexture(initialState);

    // Subscribe to core events
    this.unsubscribers.push(
      events.on('weapon:attack', (event) => this.onWeaponAttack(event)),
      events.on('companion:attack', (event) => {
        this.currentAttackRemainingTargets.length = 0;
        this.vfxManager.spawnCompanionAttack(event);
      }),
      events.on('boss:slam', (event) => this.onBossSlam(event)),
      events.on('target:hit', (event) => this.onTargetHit(event)),
      events.on('target:defeated', (event) => this.onTargetDefeated(event)),
      events.on('enemy:respawned', (event) => this.onEnemyRespawned(event)),
      events.on('leader:hit', (event) => this.onLeaderHit(event)),
      events.on('leader:defeated', (event) => this.onLeaderDefeated(event)),
      events.on('leader:respawned', (event) => this.onLeaderRespawned(event)),
      events.on('leader:statGained', (event) => this.onLeaderStatGained(event)),
      events.on('loot:spawned', (event) => this.onLootSpawned(event)),
      events.on('loot:collected', (event) => this.onLootCollected(event)),
      events.on('camp:delivered', (event) => this.onCampDelivered(event)),
      events.on('unit:loadoutChanged', (event) => this.onUnitLoadoutChanged(event))
    );
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeos.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.disposableMats.push(mat);
    return mat;
  }

  private buildGates(gates: readonly ZoneGateState[]): void {
    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i];
      const root = new THREE.Group();
      root.position.set(toWorldX(gate.x), 0, toWorldZ(gate.y));

      const w = toWorldSize(gate.width);
      const d = toWorldSize(gate.height);
      const isHorizontal = gate.orientation === 'horizontal';

      // Side stone pillars
      const pillarOffsets: readonly [number, number][] = isHorizontal
        ? [[-w * 0.5, 0], [w * 0.5, 0]]
        : [[0, -d * 0.5], [0, d * 0.5]];
      for (let p = 0; p < pillarOffsets.length; p++) {
        const pillar = new THREE.Mesh(this.assets.unitBox, this.assets.matStoneDark);
        pillar.scale.set(0.75, 2.2, 0.75);
        pillar.position.set(pillarOffsets[p][0], 1.1, pillarOffsets[p][1]);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        root.add(pillar);
      }

      const barricade = new THREE.Group();
      if (gate.zoneToUnlock === 2) {
        // Kaya Göçüğü (rockslide)
        const count = 6;
        for (let k = 0; k < count; k++) {
          const t = (k / (count - 1)) - 0.5;
          const rock = new THREE.Mesh(this.assets.unitDodeca, this.assets.matStone);
          rock.scale.set(0.95, 1.35 + (k % 2) * 0.45, 0.9);
          rock.position.set(
            (k % 2 === 0 ? -0.18 : 0.18),
            0.55 + (k % 2) * 0.12,
            t * (d - 0.7)
          );
          rock.castShadow = true;
          rock.receiveShadow = true;
          barricade.add(rock);
        }
      } else if (gate.zoneToUnlock === 3) {
        // Yıkık Köprü (broken timber barricade)
        const beamCount = 5;
        for (let k = 0; k < beamCount; k++) {
          const t = (k / (beamCount - 1)) - 0.5;
          const plank = new THREE.Mesh(this.assets.unitBox, this.assets.matWood);
          plank.scale.set(w * 0.95, 0.24, 0.52);
          plank.position.set(0, 0.45 + (k % 2) * 0.36, t * (d - 0.5));
          plank.rotation.z = (k % 2 === 0 ? 1 : -1) * 0.12;
          plank.castShadow = true;
          plank.receiveShadow = true;
          barricade.add(plank);
        }
      } else {
        // Demir Barikat (iron bars)
        const barCount = 7;
        for (let k = 0; k < barCount; k++) {
          const t = (k / (barCount - 1)) - 0.5;
          const bar = new THREE.Mesh(this.assets.unitBox, this.assets.matDarkIron);
          bar.scale.set(0.18, 1.9, 0.18);
          bar.position.set(t * (w - 0.5), 0.95, 0);
          bar.castShadow = true;
          barricade.add(bar);
        }
        const cross = new THREE.Mesh(this.assets.unitBox, this.assets.matDarkIron);
        cross.scale.set(w, 0.22, 0.24);
        cross.position.set(0, 1.25, 0);
        cross.castShadow = true;
        barricade.add(cross);
      }

      const plaque = new TextPlaqueSprite3D(5.2, 1.56);
      plaque.sprite.position.set(0, 3.1, 0);

      root.add(barricade, plaque.sprite);
      this.gatesGroup.add(root);

      this.gateEntries.set(gate.zoneToUnlock, {
        root,
        barricade,
        plaque,
        lastUnlocked: null,
        lastBossDefeated: null,
      });
    }
  }

  private buildTelegraphPool(): void {
    const discGeo = this.trackGeo(new THREE.CircleGeometry(1, 28));
    discGeo.rotateX(-Math.PI * 0.5);
    const ringGeo = this.trackGeo(new THREE.RingGeometry(0.92, 1.0, 32));
    ringGeo.rotateX(-Math.PI * 0.5);

    for (let i = 0; i < TELEGRAPH_POOL_SIZE; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const baseMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xdc2626,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
        })
      );
      const fillMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xdc2626,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        })
      );
      const ringMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
        })
      );

      const baseDisc = new THREE.Mesh(discGeo, baseMat);
      baseDisc.renderOrder = 4;
      const fillDisc = new THREE.Mesh(discGeo, fillMat);
      fillDisc.position.y = 0.01;
      fillDisc.renderOrder = 5;
      const outerRing = new THREE.Mesh(ringGeo, ringMat);
      outerRing.position.y = 0.02;
      outerRing.renderOrder = 6;

      root.add(baseDisc, fillDisc, outerRing);
      this.worldRoot.add(root);
      this.telegraphSlots.push({ root, baseDisc, fillDisc, outerRing });
    }
  }

  private buildRespawnMarkerPool(): void {
    for (let i = 0; i < RESPAWN_MARKER_POOL_SIZE; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const groundRingMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      const groundRing = new THREE.Mesh(this.assets.unitRing, groundRingMat);
      groundRing.rotation.x = -Math.PI * 0.5;
      groundRing.position.y = 0.05;
      groundRing.renderOrder = 4;

      const innerDiscMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        })
      );
      const innerDisc = new THREE.Mesh(this.assets.unitDisc, innerDiscMat);
      innerDisc.rotation.x = -Math.PI * 0.5;
      innerDisc.position.y = 0.04;
      innerDisc.renderOrder = 3;

      const badge = new RespawnTimerSprite3D();
      root.add(groundRing, innerDisc, badge.sprite);
      this.worldRoot.add(root);
      this.respawnMarkerSlots.push({
        root,
        groundRing,
        groundRingMat,
        innerDisc,
        innerDiscMat,
        badge,
      });
    }
  }

  private syncRespawnMarkers(enemies: readonly EnemyState[]): void {
    let slotIdx = 0;
    for (let i = 0; i < enemies.length && slotIdx < this.respawnMarkerSlots.length; i++) {
      const enemy = enemies[i];
      if (enemy.aiState !== 'DEAD' || enemy.respawnTimer <= 0) {
        continue;
      }

      const entry = this.enemyEntries.get(enemy.id);
      if (entry && entry.pendingDeathTimer > 0) {
        continue;
      }

      if (
        Math.abs(enemy.spawnX - this.camX) > ENEMY_CULL_DIST_CORE ||
        Math.abs(enemy.spawnY - this.camY) > ENEMY_CULL_DIST_CORE
      ) {
        continue;
      }

      if (!this.fogOfWar.isExplored(enemy.spawnX, enemy.spawnY)) {
        continue;
      }

      const slot = this.respawnMarkerSlots[slotIdx++];
      slot.root.position.set(toWorldX(enemy.spawnX), 0, toWorldZ(enemy.spawnY));

      const ringRadius = toWorldSize(enemy.radius) * 1.18 * (ENEMY_VISUAL_SCALE * 0.75);
      const urgent = enemy.respawnTimer <= 3;
      const pulseSpeed = urgent ? 9.0 : 3.2;
      const pulse = 0.5 + 0.5 * Math.sin(this.visualTime * pulseSpeed + i);
      const colorHex = enemy.isBoss ? 0xef4444 : 0xf59e0b;

      slot.groundRingMat.color.setHex(colorHex);
      slot.groundRingMat.opacity = (urgent ? 0.55 : 0.35) + pulse * (urgent ? 0.35 : 0.22);
      slot.groundRing.scale.setScalar(ringRadius * (urgent ? 0.96 + pulse * 0.1 : 1));

      slot.innerDiscMat.color.setHex(colorHex);
      slot.innerDiscMat.opacity = (urgent ? 0.18 : 0.1) + pulse * 0.08;
      slot.innerDisc.scale.setScalar(ringRadius * 0.84);

      const baseBadgeY = enemy.isBoss ? 1.25 : 0.9;
      slot.badge.sprite.position.set(
        0,
        baseBadgeY + Math.sin(this.visualTime * 2.8 + i) * 0.04,
        0
      );
      const baseBadgeScale = enemy.isBoss ? 1.4 : 1.08;
      const badgeScale = urgent ? baseBadgeScale * (1 + pulse * 0.1) : baseBadgeScale;
      slot.badge.sprite.scale.set(badgeScale, badgeScale, 1);
      slot.badge.update(
        enemy.respawnTimer,
        ENEMIES[enemy.typeId].respawnDelay,
        enemy.isBoss
      );
      slot.root.visible = true;
    }

    for (let i = slotIdx; i < this.respawnMarkerSlots.length; i++) {
      this.respawnMarkerSlots[i].root.visible = false;
    }
  }

  private buildArrowsAndWaypoint(): {
    ringOuter: THREE.Mesh;
    diamond: THREE.Mesh;
  } {
    // Return-to-camp orange chevron (pointing along +Z)
    const retMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
    const retCone = new THREE.Mesh(this.assets.unitCone, retMat);
    retCone.rotation.x = Math.PI * 0.5;
    retCone.scale.set(0.46, 0.72, 0.16);
    this.returnArrow.add(retCone);
    this.returnArrow.visible = false;

    // Waypoint beacon
    const wpRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthTest: false,
      })
    );
    const ringOuter = new THREE.Mesh(this.assets.unitRing, wpRingMat);
    ringOuter.rotation.x = -Math.PI * 0.5;
    ringOuter.scale.setScalar(0.85);
    ringOuter.position.y = 0.08;
    ringOuter.renderOrder = 15;

    const wpDiamondMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfde68a,
        depthTest: false,
      })
    );
    const diamond = new THREE.Mesh(this.assets.unitOcta, wpDiamondMat);
    diamond.scale.set(0.42, 0.65, 0.42);
    diamond.position.y = 1.1;
    diamond.renderOrder = 16;

    this.waypointMarker.add(ringOuter, diamond);
    this.waypointMarker.visible = false;

    // Waypoint orbiting arrow (turquoise)
    const wpArrowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    const wpCone = new THREE.Mesh(this.assets.unitCone, wpArrowMat);
    wpCone.rotation.x = Math.PI * 0.5;
    wpCone.scale.set(0.42, 0.68, 0.16);
    this.waypointArrow.add(wpCone);
    this.waypointArrow.visible = false;

    return { ringOuter, diamond };
  }

  private initAtmosphereMotes(): void {
    const rand = seededRandom(424299);
    for (let i = 0; i < ATMOSPHERE_COUNT; i++) {
      this.atmosphereMotes.push({
        x: (rand() - 0.5) * 20,
        y: 0.6 + rand() * 4.5,
        z: (rand() - 0.5) * 24,
        vx: (rand() - 0.5) * 0.5,
        vy: (rand() - 0.5) * 0.2,
        vz: 0.3 + rand() * 0.5,
        phase: rand() * Math.PI * 2,
        size: 0.6 + rand() * 0.7,
      });
    }
  }

  private updateAtmosphere(zoneId: ZoneId, dt: number): void {
    if (this.effectsQuality === 'low') {
      this.atmosphereMesh.visible = false;
      return;
    }
    this.atmosphereMesh.visible = true;

    if (this.lastAtmosphereZone !== zoneId) {
      this.lastAtmosphereZone = zoneId;
      if (zoneId === 1) {
        this.atmosphereMat.color.setHex(0xfde68a);
        this.atmosphereMat.opacity = 0.42;
      } else if (zoneId === 2) {
        this.atmosphereMat.color.setHex(0xd6d3d1);
        this.atmosphereMat.opacity = 0.3;
      } else if (zoneId === 3) {
        this.atmosphereMat.color.setHex(0xcbd5e1);
        this.atmosphereMat.opacity = 0.35;
      } else {
        this.atmosphereMat.color.setHex(0xf8fafc);
        this.atmosphereMat.opacity = 0.65;
      }
    }

    const camWX = toWorldX(this.camX);
    const camWZ = toWorldZ(this.camY);
    this.scratchQuat.identity();

    for (let i = 0; i < this.atmosphereMotes.length; i++) {
      const m = this.atmosphereMotes[i];
      m.phase += dt * 1.4;
      m.x += (m.vx + Math.sin(m.phase) * 0.35) * dt;
      m.z += m.vz * dt;
      m.y += (zoneId === 4 ? -0.65 : m.vy + Math.cos(m.phase) * 0.15) * dt;

      if (m.x < -10) m.x += 20;
      else if (m.x > 10) m.x -= 20;
      if (m.z < -12) m.z += 24;
      else if (m.z > 12) m.z -= 24;
      if (m.y < 0.3) m.y = 4.8;
      else if (m.y > 5.0) m.y = 0.5;

      this.scratchPos.set(camWX + m.x, m.y, camWZ + m.z);
      this.scratchScale.setScalar(m.size);
      this.scratchMat4.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
      this.atmosphereMesh.setMatrixAt(i, this.scratchMat4);
    }
    this.atmosphereMesh.instanceMatrix.needsUpdate = true;
  }

  private syncFogTexture(state: Readonly<GameState>): void {
    if (state.fogVersion === this.lastFogVersion) {
      return;
    }
    this.lastFogVersion = state.fogVersion;

    const gs = this.fogOfWar.gridSize;
    const grid = this.fogOfWar.getGrid();
    const data = this.fogData;

    // PlaneGeometry rotated -pi/2 around X puts UV v=1 at -Z (North, cy=0).
    // Flip row index so North fog matches world coordinates identically.
    for (let cy = 0; cy < gs; cy++) {
      const dstRow = (gs - 1 - cy) * gs;
      const srcRow = cy * gs;
      for (let cx = 0; cx < gs; cx++) {
        const p = (dstRow + cx) << 2;
        if (grid[srcRow + cx] === 1) {
          data[p] = 0;
          data[p + 1] = 0;
          data[p + 2] = 0;
          data[p + 3] = 0;
        } else {
          data[p] = FOG_UNEXPLORED_R;
          data[p + 1] = FOG_UNEXPLORED_G;
          data[p + 2] = FOG_UNEXPLORED_B;
          data[p + 3] = FOG_UNEXPLORED_A;
        }
      }
    }
    this.fogTexture.needsUpdate = true;
  }

  private syncGates(
    gates: readonly ZoneGateState[],
    defeatedBosses: readonly EnemyTypeId[]
  ): void {
    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i];
      const entry = this.gateEntries.get(gate.zoneToUnlock);
      if (!entry) continue;

      const bossDefeated = defeatedBosses.includes(gate.requiredBossId);
      if (
        entry.lastUnlocked === gate.isUnlocked &&
        entry.lastBossDefeated === bossDefeated
      ) {
        continue;
      }
      entry.lastUnlocked = gate.isUnlocked;
      entry.lastBossDefeated = bossDefeated;

      entry.barricade.visible = !gate.isUnlocked;
      entry.plaque.sprite.visible = !gate.isUnlocked;

      if (!gate.isUnlocked) {
        const bossName = ENEMIES[gate.requiredBossId].name;
        const costStr = `${gate.cost.leather} Deri • ${gate.cost.iron} Demir • ${gate.cost.gold} Altın`;
        entry.plaque.setText(
          bossDefeated ? gate.name : `${gate.name}: Önce ${bossName}`,
          costStr
        );
      }
    }
  }

  private syncTelegraphs(enemies: readonly EnemyState[]): void {
    let slotIdx = 0;
    for (let i = 0; i < enemies.length && slotIdx < this.telegraphSlots.length; i++) {
      const enemy = enemies[i];
      const t = enemy.telegraph;
      if (!t || !t.active || enemy.aiState === 'DEAD') {
        continue;
      }
      const slot = this.telegraphSlots[slotIdx++];
      const r = toWorldSize(t.radius);
      const progress = Math.max(0.05, Math.min(1, t.timer / Math.max(0.01, t.duration)));
      slot.root.visible = true;
      slot.root.position.set(toWorldX(t.x), 0.05, toWorldZ(t.y));
      slot.baseDisc.scale.setScalar(r);
      slot.outerRing.scale.setScalar(r);
      slot.fillDisc.scale.setScalar(r * progress);
    }
    for (let i = slotIdx; i < this.telegraphSlots.length; i++) {
      this.telegraphSlots[i].root.visible = false;
    }
  }

  private getOrCreateEnemyEntry(enemy: EnemyState): EnemyEntry3D {
    let entry = this.enemyEntries.get(enemy.id);
    if (!entry) {
      const visual = this.assets.createEnemyVisual(
        enemy.typeId,
        enemy.statReward,
        enemy.powerScale
      );
      this.entitiesGroup.add(visual.root);
      entry = {
        visual,
        facingAngle: 0,
        isBoss: enemy.isBoss,
        flashTimer: 0,
        jitterTimer: 0,
        squashTimer: 0,
        jitterSeed: 0,
        bleedTickTimer: 0,
        lastHpRatio: -1,
        lastHpText: -1,
        lastX: enemy.x,
        lastY: enemy.y,
        walkPhase: (enemy.x + enemy.y) * 0.05,
        displayedHp: enemy.hp,
        pendingHitCount: 0,
        pendingDeathTimer: 0,
        pendingDeathX: enemy.x,
        pendingDeathY: enemy.y,
      };
      this.enemyEntries.set(enemy.id, entry);
    }
    return entry;
  }

  private syncEnemies(
    enemies: readonly EnemyState[],
    dt: number,
    stateTime: number
  ): void {
    const leaderX = this.latestState.leader.x;
    const leaderY = this.latestState.leader.y;

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      const entry = this.getOrCreateEnemyEntry(enemy);
      const { visual } = entry;

      const alive = enemy.aiState !== 'DEAD' && enemy.hp > 0;
      let isPendingDeath = false;
      if (!alive && entry.pendingDeathTimer > 0) {
        entry.pendingDeathTimer -= dt;
        if (entry.pendingDeathTimer > 0) {
          isPendingDeath = true;
        } else {
          entry.pendingDeathTimer = 0;
          entry.pendingHitCount = 0;
          entry.displayedHp = 0;
          this.vfxManager.spawnDeathBurst(
            entry.pendingDeathX,
            entry.pendingDeathY,
            entry.isBoss
          );
          this.cameraFeedback.addTrauma(TRAUMA_ENEMY_DEATH);
        }
      }

      if (!alive && !isPendingDeath) {
        visual.root.visible = false;
        entry.flashTimer = 0;
        entry.jitterTimer = 0;
        entry.squashTimer = 0;
        entry.bleedTickTimer = 0;
        entry.displayedHp = 0;
        entry.pendingHitCount = 0;
        entry.pendingDeathTimer = 0;
        continue;
      }

      // Distance culling for far enemies
      if (
        !isPendingDeath &&
        (Math.abs(enemy.x - this.camX) > ENEMY_CULL_DIST_CORE ||
          Math.abs(enemy.y - this.camY) > ENEMY_CULL_DIST_CORE)
      ) {
        visual.root.visible = false;
        continue;
      }

      visual.root.visible = true;

      let moveSpeed = 0;
      if (isPendingDeath) {
        visual.root.position.set(
          toWorldX(entry.pendingDeathX),
          0,
          toWorldZ(entry.pendingDeathY)
        );
      } else {
        const dx = enemy.x - entry.lastX;
        const dy = enemy.y - entry.lastY;
        if (dt > 1e-5) {
          moveSpeed = Math.hypot(dx, dy) / dt;
        }
        if (enemy.aiState === 'CHASE' || enemy.aiState === 'ATTACK' || enemy.aiState === 'TELEGRAPH') {
          entry.facingAngle = Math.atan2(leaderY - enemy.y, leaderX - enemy.x);
        } else if (dx * dx + dy * dy > 0.04) {
          entry.facingAngle = Math.atan2(dy, dx);
        }
        entry.lastX = enemy.x;
        entry.lastY = enemy.y;

        visual.root.position.set(toWorldX(enemy.x), 0, toWorldZ(enemy.y));
        visual.body.rotation.y = coreAngleToWorldYaw(entry.facingAngle);

        if (entry.pendingHitCount === 0) {
          entry.displayedHp = enemy.hp;
        }
      }

      const hpRatio = Math.max(0, Math.min(1, entry.displayedHp / enemy.maxHp));
      const shownHp = Math.max(0, Math.ceil(entry.displayedHp));
      if (hpRatio !== entry.lastHpRatio || shownHp !== entry.lastHpText) {
        entry.lastHpRatio = hpRatio;
        entry.lastHpText = shownHp;
        visual.hpBar.update(hpRatio, String(shownHp));
      }

      // Status effects
      const bleeding = !isPendingDeath && enemy.status.bleedTimer > 0;
      visual.bleedIndicator.visible = bleeding;
      if (bleeding) {
        visual.bleedIndicator.rotation.y = stateTime * 3.5 + i;
        entry.bleedTickTimer += dt;
        if (entry.bleedTickTimer >= BLEED_TICK_DISPLAY_INTERVAL) {
          entry.bleedTickTimer -= BLEED_TICK_DISPLAY_INTERVAL;
          const tickDamage = Math.max(
            1,
            Math.round(enemy.status.bleedDps * BLEED_TICK_DISPLAY_INTERVAL)
          );
          this.vfxManager.spawnDamageNumber(enemy.x, enemy.y, tickDamage, 'bleed', 14);
        }
      } else {
        entry.bleedTickTimer = 0;
      }

      visual.slowIndicator.visible = !isPendingDeath && enemy.status.slowTimer > 0;
      const armorBroken = !isPendingDeath && enemy.status.armorBreakTimer > 0;
      visual.armorBreakIndicator.visible = armorBroken;
      if (armorBroken) {
        visual.armorBreakIndicator.rotation.y = stateTime * 2.5 + i;
      }
      const stunned = !isPendingDeath && enemy.status.stunTimer > 0;
      visual.stunIndicator.visible = stunned;
      if (stunned) {
        visual.stunIndicator.rotation.y = stateTime * 5.2 + i;
      }

      // Hit emissive flash
      let flashVal = 0;
      if (entry.flashTimer > 0) {
        entry.flashTimer = Math.max(0, entry.flashTimer - dt);
        flashVal = (entry.flashTimer / HIT_FLASH_DURATION) * 0.85;
      }
      for (let m = 0; m < visual.flashMaterials.length; m++) {
        const mat = visual.flashMaterials[m];
        if (flashVal > 0.01) {
          mat.emissive.setHex(0xffffff);
          mat.emissiveIntensity = flashVal;
        } else if (mat.emissiveIntensity !== 0) {
          mat.emissiveIntensity = 0;
        }
      }

      // Walk bob & squash/jitter
      let bobY = 0;
      let breath = 0;
      if (!isPendingDeath && moveSpeed > 4) {
        entry.walkPhase += dt * Math.min(12, Math.max(4, moveSpeed * 0.14));
        bobY = Math.abs(Math.sin(entry.walkPhase)) * (entry.isBoss ? 0.14 : 0.11);
        visual.body.rotation.z = Math.sin(entry.walkPhase) * (entry.isBoss ? 0.035 : 0.055);
      } else {
        visual.body.rotation.z += (0 - visual.body.rotation.z) * (1 - Math.exp(-10 * dt));
        if (!isPendingDeath) {
          breath = Math.sin(stateTime * 2.5 + i * 1.7) * 0.026;
        }
      }

      let jitterX = 0;
      if (entry.jitterTimer > 0) {
        entry.jitterTimer = Math.max(0, entry.jitterTimer - dt);
        const strength = (entry.jitterTimer / HIT_JITTER_DURATION) * 0.18;
        const dir = entry.jitterSeed % 2 === 0 ? 1 : -1;
        jitterX = dir * Math.sin((HIT_JITTER_DURATION - entry.jitterTimer) * 90) * strength;
      }
      visual.body.position.set(jitterX, bobY, 0);

      if (entry.squashTimer > 0) {
        entry.squashTimer = Math.max(0, entry.squashTimer - dt);
        const squash = Math.sin((entry.squashTimer / HIT_SQUASH_DURATION) * Math.PI);
        visual.body.scale.set(
          visual.baseScale * (1 + squash * 0.16 - breath * 0.5),
          visual.baseScale * (1 - squash * 0.14 + breath),
          visual.baseScale * (1 + squash * 0.16 - breath * 0.5)
        );
      } else {
        visual.body.scale.set(
          visual.baseScale * (1 - breath * 0.5),
          visual.baseScale * (1 + breath),
          visual.baseScale * (1 - breath * 0.5)
        );
      }
    }
  }

  private syncCompanions(
    companions: readonly CompanionState[],
    stateTime: number
  ): void {
    this.seenCompanionIds.clear();

    for (let i = 0; i < companions.length; i++) {
      const comp = companions[i];
      this.seenCompanionIds.add(comp.id);

      let entry = this.companionEntries.get(comp.id);
      if (!entry) {
        const visual = this.assets.createCompanionVisual(comp.typeId);
        this.entitiesGroup.add(visual.root);
        entry = { visual, lastHpRatio: -1 };
        this.companionEntries.set(comp.id, entry);
      }

      const cfg = COMPANIONS[comp.typeId];
      const active = cfg.isAirUnit || (comp.hp > 0 && comp.respawnTimer <= 0);
      entry.visual.root.visible = active;
      if (!active) continue;

      const wx = toWorldX(comp.x);
      const wz = toWorldZ(comp.y);
      const diving = comp.aiState === 'LEAP' || comp.aiState === 'ATTACK';

      if (cfg.isAirUnit) {
        const targetY = diving ? 0.95 : HAWK_CRUISE_Y + Math.sin(stateTime * 3.2 + i) * 0.16;
        entry.visual.root.position.set(wx, targetY, wz);
        entry.visual.body.rotation.y = coreAngleToWorldYaw(comp.facingAngle);
        if (entry.visual.wings) {
          const flap = Math.sin(stateTime * (diving ? 18 : 9.5) + i) * 0.42;
          entry.visual.wings[0].rotation.z = flap;
          entry.visual.wings[1].rotation.z = -flap;
        }
      } else {
        const moving = comp.aiState === 'LEAP' || comp.aiState === 'RETURN';
        const hopY = moving ? Math.abs(Math.sin(stateTime * 14 + i)) * 0.12 : 0;
        entry.visual.root.position.set(wx, hopY, wz);
        entry.visual.body.rotation.y = coreAngleToWorldYaw(comp.facingAngle);

        if (entry.visual.hpBar) {
          const hpRatio = Math.max(0, Math.min(1, comp.hp / comp.maxHp));
          if (hpRatio !== entry.lastHpRatio) {
            entry.lastHpRatio = hpRatio;
            entry.visual.hpBar.update(hpRatio, '');
          }
        }
      }
    }

    for (const [id, entry] of this.companionEntries) {
      if (!this.seenCompanionIds.has(id)) {
        this.entitiesGroup.remove(entry.visual.root);
        entry.visual.hpBar?.dispose();
        this.companionEntries.delete(id);
      }
    }
  }

  private syncLootDrops(drops: readonly LootDrop[]): void {
    this.seenLootIds.clear();

    for (let i = 0; i < drops.length; i++) {
      const drop = drops[i];
      this.seenLootIds.add(drop.id);

      let mesh = this.lootEntries.get(drop.id);
      if (!mesh) {
        mesh = this.assets.createLootMesh(drop.resourceType);
        this.lootGroup.add(mesh);
        this.lootEntries.set(drop.id, mesh);
      }

      mesh.visible = (this.pendingLootRevealTimers.get(drop.id) ?? 0) <= 0;
      const bob = Math.sin(drop.age * 4.5 + i) * 0.08;
      mesh.position.set(toWorldX(drop.x), 0.2 + bob, toWorldZ(drop.y));
      mesh.rotation.y = drop.age * 1.8 + i;
    }

    for (const [id, mesh] of this.lootEntries) {
      if (!this.seenLootIds.has(id)) {
        this.lootGroup.remove(mesh);
        this.lootEntries.delete(id);
      }
    }
  }

  private syncHumanUnit(unit: Readonly<HumanUnitState>, dt: number): void {
    this.seenUnitIds.add(unit.id);

    let entry = this.unitEntries.get(unit.id);
    if (!entry) {
      const view = new ModularUnitView3D(
        this.assets,
        unit.leftHand.weaponId,
        unit.rightHand.weaponId,
        unit.roleId
      );
      this.entitiesGroup.add(view.rootGroup);
      entry = { view, lastHpRatio: -1, lastHpText: -1 };
      this.unitEntries.set(unit.id, entry);
    }

    if (unit.roleId === 'leader' && (unit.hp <= 0 || unit.respawnTimer > 0)) {
      const elapsed = Math.max(0, LEADER_RESPAWN_DELAY - unit.respawnTimer);
      const collapseProgress = Math.min(1, elapsed / 0.45);
      let fadeAlpha = 1;
      if (elapsed >= LEADER_DEATH_HOLD_DURATION) {
        fadeAlpha = 0.88 * Math.max(0, 1 - (elapsed - LEADER_DEATH_HOLD_DURATION) / 0.35);
      } else if (elapsed > 0.45) {
        fadeAlpha = 0.88;
      }

      entry.view.setWeapons(unit.leftHand.weaponId, unit.rightHand.weaponId);
      entry.view.setTransform(unit.x, unit.y, unit.facingAngle, 0);
      entry.view.setDefeatedPose(collapseProgress, fadeAlpha);
      entry.view.update(dt, 0, true);
      return;
    }

    const alive = unit.hp > 0 && (unit.roleId === 'leader' || unit.respawnTimer <= 0);
    entry.view.rootGroup.visible = alive;
    if (!alive) {
      entry.view.updateHpBar(0, '0', false);
      return;
    }

    if (unit.roleId === 'leader') {
      entry.view.clearDefeatedPose();
    }

    entry.view.setWeapons(unit.leftHand.weaponId, unit.rightHand.weaponId);
    const moveSpeed = Math.hypot(unit.vx, unit.vy);
    entry.view.setTransform(unit.x, unit.y, unit.facingAngle, moveSpeed);
    entry.view.update(dt, moveSpeed, false);

    const hpRatio = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
    const shownHp =
      unit.roleId === 'leader' && !this.latestState.isInCamp
        ? unit.hp <= 0
          ? 0
          : Math.ceil(unit.hp * 2 - 1e-9) / 2
        : Math.max(0, Math.ceil(unit.hp));
    if (hpRatio !== entry.lastHpRatio || shownHp !== entry.lastHpText) {
      entry.lastHpRatio = hpRatio;
      entry.lastHpText = shownHp;
      const label = Number.isInteger(shownHp) ? String(shownHp) : shownHp.toFixed(1);
      entry.view.updateHpBar(hpRatio, label, true);
    }
  }

  private syncUnits(
    leader: Readonly<HumanUnitState>,
    squadMembers: readonly HumanUnitState[],
    dt: number
  ): void {
    this.seenUnitIds.clear();
    for (let i = 0; i < squadMembers.length; i++) {
      this.syncHumanUnit(squadMembers[i], dt);
    }
    this.syncHumanUnit(leader, dt);

    for (const [id, entry] of this.unitEntries) {
      if (!this.seenUnitIds.has(id)) {
        this.entitiesGroup.remove(entry.view.rootGroup);
        entry.view.dispose();
        this.unitEntries.delete(id);
      }
    }
  }

  private updateCampfire(dt: number): void {
    const t = this.visualTime;
    const flickerA = 1 + Math.sin(t * 9.5) * 0.1 + Math.sin(t * 17.3) * 0.05;
    const flickerB = 1 + Math.cos(t * 12.1) * 0.12;

    this.campStations.flameOuter.scale.set(0.56 * flickerA, 0.85 * flickerB, 0.56 * flickerA);
    this.campStations.flameInner.scale.set(0.3 * flickerB, 0.52 * flickerA, 0.3 * flickerB);
    this.campStations.fireLight.intensity = 2.6 + Math.sin(t * 11.2) * 0.55;

    for (let i = 0; i < this.campStations.sparks.length; i++) {
      const sp = this.campStations.sparks[i];
      const p = ((t * (0.45 + i * 0.08) + i * 0.25) % 1);
      sp.position.set(
        Math.sin(p * 8 + i * 1.9) * 0.22 * p,
        0.5 + p * 1.6,
        Math.cos(p * 7 + i * 1.3) * 0.18 * p
      );
      const sc = (1 - p * 0.7) * (i % 2 === 0 ? 0.07 : 0.05);
      sp.scale.setScalar(Math.max(0.01, sc));
    }
    void dt;
  }

  private syncWaypointVisuals(state: Readonly<GameState>): void {
    const wp = state.waypoint;
    if (!wp) {
      this.waypointMarker.visible = false;
      this.waypointArrow.visible = false;
      return;
    }

    const wx = toWorldX(wp.x);
    const wz = toWorldZ(wp.y);
    const pulse = 0.85 + Math.sin(this.visualTime * 4.2) * 0.14;
    this.waypointMarker.visible = true;
    this.waypointMarker.position.set(wx, 0, wz);
    this.waypointRingOuter.scale.setScalar(pulse);
    this.waypointDiamond.position.y = 1.1 + Math.sin(this.visualTime * 4.8) * 0.18;
    this.waypointDiamond.rotation.y = this.visualTime * 2.2;

    const leader = state.leader;
    const leaderDefeatedState = leader.hp <= 0 || leader.respawnTimer > 0;
    const distFromCam = Math.hypot(wx - toWorldX(this.camX), wz - toWorldZ(this.camY));
    const showArrow = distFromCam > WAYPOINT_OFFSCREEN_DIST_M && !leaderDefeatedState;
    this.waypointArrow.visible = showArrow;
    if (showArrow) {
      const angle = Math.atan2(wp.y - leader.y, wp.x - leader.x);
      this.waypointArrow.position.set(
        toWorldX(leader.x) + Math.cos(angle) * WAYPOINT_ARROW_ORBIT_M,
        0.42,
        toWorldZ(leader.y) + Math.sin(angle) * WAYPOINT_ARROW_ORBIT_M
      );
      this.waypointArrow.rotation.y = coreAngleToWorldYaw(angle);
    }
  }

  private onUnitLoadoutChanged(event: UnitLoadoutChangedEvent): void {
    const entry = this.unitEntries.get(event.unitId);
    if (entry) {
      entry.view.setHandWeapon(event.hand, event.weaponId);
    }
  }

  private findEnemyInLatestState(enemyId: string): EnemyState | null {
    const enemies = this.latestState.enemies;
    for (let i = 0; i < enemies.length; i++) {
      if (enemies[i].id === enemyId) {
        return enemies[i];
      }
    }
    return null;
  }

  private enqueuePendingMeleeVfx(
    event: WeaponAttackEvent,
    targetX: number,
    targetY: number,
    timer: number,
    triggerHeavyCamera: boolean
  ): void {
    for (let i = 0; i < this.pendingMeleeVfx.length; i++) {
      const slot = this.pendingMeleeVfx[i];
      if (!slot.active) {
        slot.active = true;
        slot.timer = timer;
        slot.event = event;
        slot.targetX = targetX;
        slot.targetY = targetY;
        slot.triggerHeavyCamera = triggerHeavyCamera;
        return;
      }
    }
    this.pendingMeleeVfx.push({
      active: true,
      timer,
      event,
      targetX,
      targetY,
      triggerHeavyCamera,
    });
  }

  private enqueuePendingHit(
    timer: number,
    targetId: string,
    damage: number,
    remainingHp: number,
    x: number,
    y: number,
    kind: DamageTextKind
  ): void {
    for (let i = 0; i < this.pendingHits.length; i++) {
      const slot = this.pendingHits[i];
      if (!slot.active) {
        slot.active = true;
        slot.timer = timer;
        slot.targetId = targetId;
        slot.damage = damage;
        slot.remainingHp = remainingHp;
        slot.x = x;
        slot.y = y;
        slot.kind = kind;
        return;
      }
    }
    this.pendingHits.push({
      active: true,
      timer,
      targetId,
      damage,
      remainingHp,
      x,
      y,
      kind,
    });
  }

  private applyTargetHitVisual(
    targetId: string,
    damage: number,
    x: number,
    y: number,
    kind: DamageTextKind
  ): void {
    const entry = this.enemyEntries.get(targetId);
    if (entry) {
      entry.flashTimer = HIT_FLASH_DURATION;
      entry.jitterTimer = HIT_JITTER_DURATION;
      entry.squashTimer = HIT_SQUASH_DURATION;
      entry.jitterSeed += 1;
    }

    const dx = x - this.latestState.leader.x;
    const dist = Math.hypot(dx, y - this.latestState.leader.y);
    const awayX = dist > 1e-3 ? dx / dist : 1;
    const sideX = Math.abs(awayX) < 0.25 ? 12 : awayX * 14;
    const driftBiasX = Math.abs(awayX) < 0.25 ? 16 : awayX * 20;

    this.vfxManager.spawnDamageNumber(x + sideX, y, damage, kind, driftBiasX);
    this.vfxManager.spawnHitParticles(x, y, kind !== 'normal');
  }

  private flushPendingMeleeVfx(dt: number): void {
    for (let i = 0; i < this.pendingMeleeVfx.length; i++) {
      const slot = this.pendingMeleeVfx[i];
      if (!slot.active) continue;
      slot.timer -= dt;
      if (slot.timer <= 0) {
        slot.active = false;
        this.vfxManager.spawnWeaponAttack(slot.event, slot.targetX, slot.targetY);
        if (slot.triggerHeavyCamera) {
          this.cameraFeedback.addTrauma(TRAUMA_HEAVY_WEAPON);
          this.cameraFeedback.triggerHitStop(HIT_STOP_HEAVY_WEAPON);
        }
      }
    }
  }

  private flushPendingHits(dt: number): void {
    for (let i = 0; i < this.pendingHits.length; i++) {
      const slot = this.pendingHits[i];
      if (!slot.active) continue;
      slot.timer -= dt;
      if (slot.timer <= 0) {
        slot.active = false;
        const entry = this.enemyEntries.get(slot.targetId);
        let hitX = slot.x;
        let hitY = slot.y;
        if (entry) {
          entry.pendingHitCount = Math.max(0, entry.pendingHitCount - 1);
          entry.displayedHp = slot.remainingHp;
          if (entry.visual.root.visible) {
            hitX = entry.lastX;
            hitY = entry.lastY;
          }
        }
        this.applyTargetHitVisual(slot.targetId, slot.damage, hitX, hitY, slot.kind);
      }
    }
  }

  private onWeaponAttack(event: WeaponAttackEvent): void {
    const weapon = WEAPONS[event.weaponId];
    const unitEntry = this.unitEntries.get(event.unitId);
    if (unitEntry) {
      unitEntry.view.triggerAttackAnimation(
        event.hand,
        event.weaponId,
        weapon.animType,
        event.angle
      );
    }

    let targetX = event.originX + Math.cos(event.angle) * weapon.range * 0.75;
    let targetY = event.originY + Math.sin(event.angle) * weapon.range * 0.75;
    if (event.targetX !== undefined && event.targetY !== undefined) {
      targetX = event.targetX;
      targetY = event.targetY;
    } else if (event.targetIds.length > 0) {
      const targetEntry = this.enemyEntries.get(event.targetIds[0]);
      if (targetEntry) {
        targetX = targetEntry.lastX;
        targetY = targetEntry.lastY;
      }
    }

    let impactDelay: number;
    if (weapon.animType === 'shoot') {
      const releaseDelay = weapon.animDuration * weapon.impactRatio;
      impactDelay = releaseDelay + ARROW_VFX_DURATION;
      this.enqueuePendingMeleeVfx(event, targetX, targetY, releaseDelay, false);
    } else {
      impactDelay = weapon.animDuration * weapon.impactRatio;
      const triggerHeavy =
        event.weaponId === 'heavy_axe' || event.weaponId === 'iron_mace';
      this.enqueuePendingMeleeVfx(event, targetX, targetY, impactDelay * 0.88, triggerHeavy);
    }

    this.currentAttackWeaponId = event.weaponId;
    this.currentAttackImpactDelay = impactDelay;
    this.currentAttackRemainingTargets.length = 0;
    for (let i = 0; i < event.targetIds.length; i++) {
      this.currentAttackRemainingTargets.push(event.targetIds[i]);
    }
  }

  private onBossSlam(event: BossSlamEvent): void {
    this.vfxManager.spawnBossSlam(event);
    this.cameraFeedback.addTrauma(TRAUMA_BOSS_SLAM);
    this.cameraFeedback.triggerHitStop(HIT_STOP_BOSS_SLAM);
  }

  private onTargetHit(event: TargetHitEvent): void {
    let matchedIdx = -1;
    for (let i = 0; i < this.currentAttackRemainingTargets.length; i++) {
      if (this.currentAttackRemainingTargets[i] === event.targetId) {
        matchedIdx = i;
        break;
      }
    }

    let delay = 0;
    let weaponId: WeaponId | null = null;
    if (matchedIdx !== -1) {
      this.currentAttackRemainingTargets.splice(matchedIdx, 1);
      delay = this.currentAttackImpactDelay;
      weaponId = this.currentAttackWeaponId;
    }

    const enemy = this.findEnemyInLatestState(event.targetId);
    const isHeavy = weaponId === 'heavy_axe' || weaponId === 'iron_mace';
    const isBleedSynergy =
      weaponId === 'heavy_axe' && enemy !== null && enemy.status.bleedTimer > 0;
    const isArmorBroken = enemy !== null && enemy.status.armorBreakTimer > 0;

    let kind: DamageTextKind = 'normal';
    if (isBleedSynergy || isArmorBroken) kind = 'synergy';
    else if (isHeavy) kind = 'heavy';

    if (delay <= 0) {
      this.applyTargetHitVisual(event.targetId, event.damage, event.x, event.y, kind);
      return;
    }

    const entry = this.enemyEntries.get(event.targetId);
    if (entry) entry.pendingHitCount += 1;
    this.lastPendingHitDelayByEnemy.set(event.targetId, delay);
    this.enqueuePendingHit(
      delay,
      event.targetId,
      event.damage,
      event.remainingHp,
      event.x,
      event.y,
      kind
    );
  }

  private onTargetDefeated(event: TargetDefeatedEvent): void {
    const deathDelay = this.lastPendingHitDelayByEnemy.get(event.targetId) ?? 0;
    this.lastPendingHitDelayByEnemy.delete(event.targetId);

    const entry = this.enemyEntries.get(event.targetId);
    if (deathDelay <= 0 || !entry) {
      this.vfxManager.spawnDeathBurst(event.x, event.y, entry ? entry.isBoss : false);
      this.cameraFeedback.addTrauma(TRAUMA_ENEMY_DEATH);
      return;
    }

    entry.pendingDeathTimer = deathDelay;
    entry.pendingDeathX = event.x;
    entry.pendingDeathY = event.y;
  }

  private onEnemyRespawned(event: EnemyRespawnedEvent): void {
    const entry = this.enemyEntries.get(event.enemyId);
    if (entry) {
      entry.lastX = event.x;
      entry.lastY = event.y;
      entry.lastHpRatio = -1;
      entry.lastHpText = -1;
      const enemy = this.findEnemyInLatestState(event.enemyId);
      if (enemy) {
        entry.displayedHp = enemy.maxHp;
      }
    }

    if (
      Math.abs(event.x - this.camX) <= ENEMY_CULL_DIST_CORE &&
      Math.abs(event.y - this.camY) <= ENEMY_CULL_DIST_CORE
    ) {
      this.vfxManager.spawnEnemyRespawnBurst(event.x, event.y, event.isBoss);
    }
  }

  private onLeaderHit(event: LeaderHitEvent): void {
    this.cameraFeedback.addTrauma(TRAUMA_LEADER_HIT);
    if (event.damage > 0) {
      this.vfxManager.spawnDamageNumber(event.x, event.y, event.damage, 'leader_damage', -16);
    }
  }

  private onLeaderDefeated(event: LeaderDefeatedEvent): void {
    this.leaderDeathActive = true;
    this.leaderDeathElapsed = 0;
    this.leaderPanStarted = false;
    this.leaderDeathX = event.x ?? this.latestState.leader.x;
    this.leaderDeathY = event.y ?? this.latestState.leader.y;
    this.vfxManager.spawnLeaderDeathBurst(this.leaderDeathX, this.leaderDeathY);
    this.cameraFeedback.addTrauma(0.65);
    this.cameraFeedback.triggerHitStop(0.08);
  }

  private onLeaderRespawned(event: LeaderRespawnedEvent): void {
    this.leaderDeathActive = false;
    this.leaderPanStarted = false;
    this.leaderDeathElapsed = 0;
    this.camX = event.x;
    this.camY = event.y;
    this.vfxManager.spawnLeaderRespawnBurst(event.x, event.y);
    const leaderEntry = this.unitEntries.get(this.latestState.leader.id);
    if (leaderEntry) {
      leaderEntry.view.triggerRespawnAnimation();
    }
  }

  private onCampDelivered(event: CampDeliveredEvent): void {
    this.vfxManager.spawnCampDeliveryText(this.campCenterX, this.campCenterY, event);
  }

  private recomputePendingVisualRewards(): void {
    let cargoLoad = 0;
    for (let i = 0; i < this.pendingFlyingLoots.length; i++) {
      const slot = this.pendingFlyingLoots[i];
      if (slot.active) {
        cargoLoad += slot.event.amount;
      }
    }

    let statHp = 0;
    let statRegen = 0;
    let statSpeed = 0;
    for (let i = 0; i < this.pendingStatGains.length; i++) {
      const slot = this.pendingStatGains[i];
      if (!slot.active) continue;
      if (slot.stat === 'hp') statHp += slot.amount;
      else if (slot.stat === 'regen') statRegen += slot.amount;
      else if (slot.stat === 'speed') statSpeed += slot.amount;
    }

    this.pendingVisualRewards.cargoLoad = cargoLoad;
    this.pendingVisualRewards.statHp = statHp;
    this.pendingVisualRewards.statRegen = statRegen;
    this.pendingVisualRewards.statSpeed = statSpeed;
  }

  private enqueuePendingStatGain(
    timer: number,
    stat: LeaderBonusStatType,
    amount: number
  ): void {
    let placed = false;
    for (let i = 0; i < this.pendingStatGains.length; i++) {
      const slot = this.pendingStatGains[i];
      if (!slot.active) {
        slot.active = true;
        slot.timer = timer;
        slot.stat = stat;
        slot.amount = amount;
        placed = true;
        break;
      }
    }
    if (!placed) {
      this.pendingStatGains.push({
        active: true,
        timer,
        stat,
        amount,
      });
    }
    this.recomputePendingVisualRewards();
  }

  private enqueuePendingFlyingLoot(
    timer: number,
    event: LootCollectedEvent
  ): void {
    let placed = false;
    for (let i = 0; i < this.pendingFlyingLoots.length; i++) {
      const slot = this.pendingFlyingLoots[i];
      if (!slot.active) {
        slot.active = true;
        slot.timer = timer;
        slot.event.lootId = event.lootId;
        slot.event.resourceType = event.resourceType;
        slot.event.amount = event.amount;
        slot.event.fromX = event.fromX;
        slot.event.fromY = event.fromY;
        placed = true;
        break;
      }
    }
    if (!placed) {
      this.pendingFlyingLoots.push({
        active: true,
        timer,
        event: {
          lootId: event.lootId,
          resourceType: event.resourceType,
          amount: event.amount,
          fromX: event.fromX,
          fromY: event.fromY,
        },
      });
    }
    this.recomputePendingVisualRewards();
  }

  private flushPendingLootRevealTimers(dt: number): void {
    if (this.pendingLootRevealTimers.size === 0) {
      return;
    }
    for (const [lootId, remaining] of this.pendingLootRevealTimers) {
      const next = remaining - dt;
      if (next <= 0) {
        this.pendingLootRevealTimers.delete(lootId);
      } else {
        this.pendingLootRevealTimers.set(lootId, next);
      }
    }
  }

  private flushPendingRewards(dt: number, leaderX: number, leaderY: number): void {
    let changed = false;

    for (let i = 0; i < this.pendingStatGains.length; i++) {
      const slot = this.pendingStatGains[i];
      if (!slot.active) continue;
      slot.timer -= dt;
      if (slot.timer <= 0) {
        slot.active = false;
        changed = true;
        this.vfxManager.spawnStatGainText(leaderX, leaderY, slot.stat, slot.amount);
      }
    }

    for (let i = 0; i < this.pendingFlyingLoots.length; i++) {
      const slot = this.pendingFlyingLoots[i];
      if (!slot.active) continue;
      slot.timer -= dt;
      if (slot.timer <= 0) {
        slot.active = false;
        changed = true;
        this.vfxManager.spawnFlyingLoot(slot.event);
        this.onVisualLootCollected?.();
      }
    }

    if (changed) {
      this.recomputePendingVisualRewards();
    }
  }

  private onLootSpawned(event: LootSpawnedEvent): void {
    if (!event.sourceEnemyId) {
      return;
    }
    const entry = this.enemyEntries.get(event.sourceEnemyId);
    if (entry && entry.pendingDeathTimer > 0) {
      this.pendingLootRevealTimers.set(event.lootId, entry.pendingDeathTimer);
    }
  }

  private onLootCollected(event: LootCollectedEvent): void {
    const revealDelay = this.pendingLootRevealTimers.get(event.lootId) ?? 0;
    this.pendingLootRevealTimers.delete(event.lootId);

    if (revealDelay <= 0) {
      this.vfxManager.spawnFlyingLoot(event);
      this.onVisualLootCollected?.();
      return;
    }

    this.enqueuePendingFlyingLoot(revealDelay + POST_DEATH_REWARD_DELAY, event);
  }

  private onLeaderStatGained(event: LeaderStatGainedEvent): void {
    const entry = this.enemyEntries.get(event.enemyId);
    if (entry && entry.pendingDeathTimer > 0) {
      this.enqueuePendingStatGain(
        entry.pendingDeathTimer + POST_DEATH_REWARD_DELAY,
        event.stat,
        event.amount
      );
      return;
    }

    this.vfxManager.spawnStatGainText(
      this.latestState.leader.x,
      this.latestState.leader.y,
      event.stat,
      event.amount
    );
  }

  public getPendingVisualRewards(): Readonly<PendingVisualRewards> {
    return this.pendingVisualRewards;
  }

  public setEffectsQuality(quality: EffectsQuality): void {
    this.effectsQuality = quality;
    const isLow = quality === 'low';
    const high = !isLow;
    this.vfxManager.setLowQuality(isLow);
    this.cameraFeedback.setShakeEnabled(high);
    this.atmosphereMesh.visible = high;
    this.waterBuilder.setHighQuality(high);
    this.environmentBuilder.setHighQuality(high);
  }

  public getCameraTarget(out: THREE.Vector3): void {
    out.set(toWorldX(this.camX), 0, toWorldZ(this.camY));
  }

  public getShakeOffset(out: THREE.Vector2): void {
    out.set(this.shakeOffsetX * WORLD_SCALE, this.shakeOffsetY * WORLD_SCALE);
  }

  public update(state: Readonly<GameState>, dt: number): void {
    this.latestState = state;
    const safeDt = dt > 0 ? dt : 0;
    const feedback = this.cameraFeedback.update(safeDt);
    const visualDt = feedback.visualDt;
    const { leader, cargo, campCenter, isInCamp } = state;

    this.shakeOffsetX = feedback.offsetX;
    this.shakeOffsetY = feedback.offsetY;

    if (!feedback.isHitStopped) {
      this.visualTime += visualDt;
      this.currentAttackRemainingTargets.length = 0;
      this.lastPendingHitDelayByEnemy.clear();

      this.flushPendingMeleeVfx(visualDt);
      this.flushPendingHits(visualDt);

      this.syncGates(state.gates, state.defeatedBosses);
      this.syncTelegraphs(state.enemies);
      this.syncEnemies(state.enemies, visualDt, state.time);
      this.syncRespawnMarkers(state.enemies);
      this.flushPendingLootRevealTimers(visualDt);
      this.flushPendingRewards(visualDt, leader.x, leader.y);
      this.syncCompanions(state.companions, state.time);
      this.syncUnits(leader, state.squadMembers, visualDt);
      this.syncLootDrops(state.lootDrops);

      const leaderDefeatedState = leader.hp <= 0 || leader.respawnTimer > 0;
      const visibleCargoLoad = Math.max(
        0,
        cargo.currentLoad - this.pendingVisualRewards.cargoLoad
      );
      const showReturnArrow =
        visibleCargoLoad >= cargo.maxCapacity && !isInCamp && !leaderDefeatedState;
      this.returnArrow.visible = showReturnArrow;
      if (showReturnArrow) {
        const angleToCamp = Math.atan2(campCenter.y - leader.y, campCenter.x - leader.x);
        const pulse = 1 + Math.sin(state.time * 7) * 0.14;
        this.returnArrow.position.set(
          toWorldX(leader.x) + Math.cos(angleToCamp) * RETURN_ARROW_ORBIT_M,
          0.42,
          toWorldZ(leader.y) + Math.sin(angleToCamp) * RETURN_ARROW_ORBIT_M
        );
        this.returnArrow.rotation.y = coreAngleToWorldYaw(angleToCamp);
        this.returnArrow.scale.setScalar(pulse);
      }

      this.updateCampfire(visualDt);
      this.waterBuilder.update(visualDt, this.effectsQuality === 'high');
      this.vfxManager.update(visualDt, leader.x, leader.y);

      if (!this.cameraInitialized) {
        this.camX = leader.x;
        this.camY = leader.y;
        this.cameraInitialized = true;
      } else if (this.leaderDeathActive || leaderDefeatedState) {
        const elapsed =
          leader.respawnTimer > 0
            ? Math.max(0, LEADER_RESPAWN_DELAY - leader.respawnTimer)
            : this.leaderDeathElapsed + visualDt;
        this.leaderDeathElapsed = elapsed;

        if (elapsed < LEADER_DEATH_HOLD_DURATION) {
          const alpha = 1 - Math.exp(-CAMERA_LERP_SPEED * visualDt);
          this.camX += (this.leaderDeathX - this.camX) * alpha;
          this.camY += (this.leaderDeathY - this.camY) * alpha;
        } else {
          if (!this.leaderPanStarted) {
            this.leaderPanStarted = true;
            this.leaderPanStartCamX = this.camX;
            this.leaderPanStartCamY = this.camY;
          }
          const panT = Math.min(
            1,
            (elapsed - LEADER_DEATH_HOLD_DURATION) /
              Math.max(LEADER_RESPAWN_PAN_DURATION, 1e-4)
          );
          const eased =
            panT < 0.5
              ? 4 * panT * panT * panT
              : 1 - Math.pow(-2 * panT + 2, 3) / 2;
          this.camX =
            this.leaderPanStartCamX + (campCenter.x - this.leaderPanStartCamX) * eased;
          this.camY =
            this.leaderPanStartCamY + (campCenter.y - this.leaderPanStartCamY) * eased;
        }
      } else {
        const alpha = 1 - Math.exp(-CAMERA_LERP_SPEED * visualDt);
        this.camX += (leader.x - this.camX) * alpha;
        this.camY += (leader.y - this.camY) * alpha;
      }

      this.updateAtmosphere(state.currentZone, visualDt);
    }

    this.syncFogTexture(state);
    this.syncWaypointVisuals(state);
  }

  public destroy(): void {
    for (let i = 0; i < this.unsubscribers.length; i++) {
      this.unsubscribers[i]();
    }
    this.unsubscribers.length = 0;

    for (const entry of this.unitEntries.values()) {
      entry.view.dispose();
    }
    this.unitEntries.clear();

    for (const entry of this.enemyEntries.values()) {
      entry.visual.hpBar.dispose();
      entry.visual.statBadge?.dispose();
    }
    this.enemyEntries.clear();

    for (let i = 0; i < this.respawnMarkerSlots.length; i++) {
      this.respawnMarkerSlots[i].badge.dispose();
    }
    this.respawnMarkerSlots.length = 0;

    for (const entry of this.companionEntries.values()) {
      entry.visual.hpBar?.dispose();
    }
    this.companionEntries.clear();

    for (const entry of this.gateEntries.values()) {
      entry.plaque.dispose();
    }
    this.gateEntries.clear();

    this.lootEntries.clear();
    this.seenUnitIds.clear();
    this.seenCompanionIds.clear();
    this.seenLootIds.clear();
    this.pendingMeleeVfx.length = 0;
    this.pendingHits.length = 0;
    this.pendingLootRevealTimers.clear();
    this.pendingStatGains.length = 0;
    this.pendingFlyingLoots.length = 0;
    this.pendingVisualRewards.cargoLoad = 0;
    this.pendingVisualRewards.statHp = 0;
    this.pendingVisualRewards.statRegen = 0;
    this.pendingVisualRewards.statSpeed = 0;
    this.currentAttackRemainingTargets.length = 0;
    this.lastPendingHitDelayByEnemy.clear();

    this.vfxManager.dispose();
    this.fogTexture.dispose();
    this.terrainBuilder.dispose();
    this.waterBuilder.dispose();
    this.environmentBuilder.dispose();
    this.textureRegistry.disposeAll();

    for (let i = 0; i < this.disposableGeos.length; i++) {
      this.disposableGeos[i].dispose();
    }
    this.disposableGeos.length = 0;
    for (let i = 0; i < this.disposableMats.length; i++) {
      this.disposableMats[i].dispose();
    }
    this.disposableMats.length = 0;

    this.assets.dispose();
    this.scene.remove(this.worldRoot);
  }
}
