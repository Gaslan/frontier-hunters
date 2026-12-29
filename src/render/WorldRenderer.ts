import { CanvasSource, Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import {
  ARROW_VFX_DURATION,
  CAMERA_LERP_SPEED,
  CHUNK_SIZE,
  COMPANIONS,
  ENEMIES,
  HIT_FLASH_DURATION,
  HIT_JITTER_DURATION,
  LEADER_DEATH_HOLD_DURATION,
  LEADER_RESPAWN_DELAY,
  LEADER_RESPAWN_PAN_DURATION,
  WEAPONS,
  ZONES,
} from '../core/BalanceConfig';
import type { EventBus } from '../core/EventBus';
import type { FogOfWar } from '../core/FogOfWar';
import { getZoneIdAt } from '../core/WorldMap';
import type {
  BossSlamEvent,
  CampDeliveredEvent,
  CompanionState,
  CoreEventMap,
  EnemyState,
  EnemyTypeId,
  GameState,
  HumanUnitState,
  LeaderDefeatedEvent,
  LeaderHitEvent,
  LeaderRespawnedEvent,
  LootDrop,
  TargetDefeatedEvent,
  TargetHitEvent,
  UnitLoadoutChangedEvent,
  WeaponAttackEvent,
  WeaponId,
  ZoneGateState,
  ZoneId,
} from '../core/types';
import {
  createAnvilStationProp,
  createCampfireProp,
  createCompanionVisual,
  createEnemyVisual,
  createKennelStationProp,
  createLootGraphic,
  createObstacleVisual,
  createReturnArrowGraphic,
  createUnitHpBarVisual,
  type CampfirePropVisual,
  type CompanionVisual,
  type EnemyVisual,
  type LeaderHpBarVisual,
} from './AssetRegistry';
import {
  CameraFeedback,
  HIT_STOP_BOSS_SLAM,
  HIT_STOP_HEAVY_WEAPON,
  TRAUMA_BOSS_SLAM,
  TRAUMA_ENEMY_DEATH,
  TRAUMA_HEAVY_WEAPON,
  TRAUMA_LEADER_HIT,
} from './CameraFeedback';
import { ModularUnitView } from './ModularUnitView';
import { VfxManager, type DamageTextKind } from './VfxManager';

export type EffectsQuality = 'high' | 'low';

const GRID_SIZE = 120;
const WORLD_GRID_COLOR = 0x1c1c18;
const WORLD_BORDER_OUTER_COLOR = 0x26251f;
const WORLD_BORDER_INNER_COLOR = 0x6b5b45;
const CAMP_FILL_COLOR = 0x524634;
const CAMP_RING_COLOR = 0xc88b47;

const TELEGRAPH_RING_COLOR = 0xef4444;
const TELEGRAPH_FILL_COLOR = 0xdc2626;
const RETURN_ARROW_ORBIT_RADIUS = 46;
const WAYPOINT_ARROW_ORBIT_RADIUS = 56;
const WAYPOINT_OFFSCREEN_MARGIN = 36;
const FOG_UNEXPLORED_R = 14;
const FOG_UNEXPLORED_G = 18;
const FOG_UNEXPLORED_B = 22;
const FOG_UNEXPLORED_A = 224; // ~0.88 opacity
const LEADER_HP_BAR_OFFSET_Y = -37;
const HIT_SQUASH_DURATION = 0.14;
const BLEED_TICK_DISPLAY_INTERVAL = 0.5;
const CAMPFIRE_SPARK_COUNT = 4;
const ATMOSPHERE_PARTICLE_COUNT = 22;

const GATE_LABEL_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 13,
  fontWeight: '800',
  fill: 0xfef3c7,
  stroke: { color: 0x18120c, width: 3 },
  align: 'center',
});

interface EnemyVisualEntry {
  visual: EnemyVisual;
  baseScale: number;
  facingSign: 1 | -1;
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

interface CompanionVisualEntry {
  visual: CompanionVisual;
  lastHpRatio: number;
}

interface GateVisualEntry {
  root: Container;
  barricade: Graphics;
  lockPlaque: Container;
  labelText: Text;
  lastUnlocked: boolean | null;
  lastBossDefeated: boolean | null;
}

interface HumanUnitVisualEntry {
  view: ModularUnitView;
  hpBar: LeaderHpBarVisual;
  lastHpRatio: number;
  lastHpText: number;
}

interface CampfireSparkSlot {
  graphics: Graphics;
  phase: number;
  speed: number;
  driftAmp: number;
  driftFreq: number;
  height: number;
}

interface AtmosphereParticleSlot {
  graphics: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  swayPhase: number;
  swayAmp: number;
  size: number;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export class WorldRenderer {
  private readonly worldContainer = new Container();
  private readonly groundGraphics = new Graphics();
  private readonly waterLayer = new Container();
  private readonly campGraphics = new Graphics();
  private readonly gatesLayer = new Container();
  private readonly telegraphLayer = new Container();
  private readonly telegraphGraphics = new Graphics();
  private readonly worldEntityLayer = new Container();
  private readonly atmosphereLayer = new Container();
  private readonly returnArrow: Graphics;
  private readonly fogOfWar: FogOfWar;
  private readonly fogCanvas: HTMLCanvasElement;
  private readonly fogCtx: CanvasRenderingContext2D | null;
  private readonly fogImageData: ImageData | null;
  private readonly fogSource: CanvasSource;
  private readonly fogTexture: Texture;
  private readonly fogSprite: Sprite;
  private readonly waypointMarker = new Container();
  private readonly waypointRing = new Graphics();
  private readonly waypointDiamond = new Graphics();
  private readonly waypointArrow = new Graphics();
  private lastFogVersion = -1;

  private readonly vfxManager = new VfxManager();
  private readonly cameraFeedback = new CameraFeedback();
  private readonly campfireProp: CampfirePropVisual;
  private readonly campfireSparks: CampfireSparkSlot[] = [];
  private readonly atmosphereParticles: AtmosphereParticleSlot[] = [];
  private readonly obstacleChunks = new Map<number, Container[]>();
  private lastCullMinCx = 9999;
  private lastCullMaxCx = -9999;
  private lastCullMinCy = 9999;
  private lastCullMaxCy = -9999;
  private currentViewportW = 540;
  private currentViewportH = 960;

  private readonly gateEntries = new Map<ZoneId, GateVisualEntry>();
  private readonly unitEntries = new Map<string, HumanUnitVisualEntry>();
  private readonly seenUnitIds = new Set<string>();
  private readonly enemyEntries = new Map<string, EnemyVisualEntry>();
  private readonly companionEntries = new Map<string, CompanionVisualEntry>();
  private readonly seenCompanionIds = new Set<string>();
  private readonly lootEntries = new Map<string, Container>();
  private readonly seenLootIds = new Set<string>();
  private readonly unsubscribers: (() => void)[] = [];

  private readonly campCenterX: number;
  private readonly campCenterY: number;

  private latestState: Readonly<GameState>;
  private readonly pendingMeleeVfx: PendingMeleeVfxSlot[] = [];
  private readonly pendingHits: PendingHitSlot[] = [];
  private readonly currentAttackRemainingTargets: string[] = [];
  private readonly lastPendingHitDelayByEnemy = new Map<string, number>();
  private currentAttackWeaponId: WeaponId | null = null;
  private currentAttackImpactDelay = 0;
  private lastAtmosphereZone: ZoneId | null = null;
  private effectsQuality: EffectsQuality = 'high';
  private visualTime = 0;

  private cameraInitialized = false;
  private camX = 0;
  private camY = 0;
  private leaderDeathActive = false;
  private leaderDeathX = 0;
  private leaderDeathY = 0;
  private leaderDeathElapsed = 0;
  private leaderPanStarted = false;
  private leaderPanStartCamX = 0;
  private leaderPanStartCamY = 0;

  constructor(
    stage: Container,
    initialState: Readonly<GameState>,
    events: EventBus<CoreEventMap>,
    fogOfWar: FogOfWar
  ) {
    this.latestState = initialState;
    this.fogOfWar = fogOfWar;
    this.campCenterX = initialState.campCenter.x;
    this.campCenterY = initialState.campCenter.y;
    this.worldEntityLayer.sortableChildren = true;

    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = fogOfWar.gridSize;
    this.fogCanvas.height = fogOfWar.gridSize;
    this.fogCtx = this.fogCanvas.getContext('2d');
    this.fogImageData = this.fogCtx
      ? this.fogCtx.createImageData(fogOfWar.gridSize, fogOfWar.gridSize)
      : null;
    this.fogSource = new CanvasSource({
      resource: this.fogCanvas,
      scaleMode: 'linear',
    });
    this.fogTexture = new Texture({ source: this.fogSource });
    this.fogSprite = new Sprite(this.fogTexture);
    this.fogSprite.position.set(initialState.worldMinX, initialState.worldMinY);
    this.fogSprite.width = initialState.worldWidth;
    this.fogSprite.height = initialState.worldHeight;

    this.buildWaypointVisuals();

    this.buildGround(initialState);
    this.buildCamp(initialState);
    this.campfireProp = this.buildCampStations(initialState);
    this.buildObstacles(initialState);
    this.buildGates(initialState);
    this.buildAtmospherePool();
    this.telegraphLayer.addChild(this.telegraphGraphics);

    this.returnArrow = createReturnArrowGraphic();
    this.returnArrow.visible = false;

    this.syncGates(initialState.gates, initialState.defeatedBosses);
    this.syncEnemies(initialState.enemies, 0, initialState.time);
    this.syncCompanions(initialState.companions, initialState.time);
    this.syncUnits(initialState.leader, initialState.squadMembers, 0);
    this.syncLootDrops(initialState.lootDrops);
    this.syncFogTexture(initialState);

    this.worldContainer.addChild(
      this.groundGraphics,
      this.waterLayer,
      this.campGraphics,
      this.gatesLayer,
      this.telegraphLayer,
      this.worldEntityLayer,
      this.returnArrow,
      this.vfxManager.layer,
      this.atmosphereLayer,
      this.fogSprite,
      this.waypointMarker,
      this.waypointArrow
    );
    stage.addChild(this.worldContainer);

    this.unsubscribers.push(
      events.on('weapon:attack', (event) => {
        this.onWeaponAttack(event);
      }),
      events.on('companion:attack', (event) => {
        this.currentAttackRemainingTargets.length = 0;
        this.vfxManager.spawnCompanionAttack(event);
      }),
      events.on('boss:slam', (event) => {
        this.onBossSlam(event);
      }),
      events.on('target:hit', (event) => {
        this.onTargetHit(event);
      }),
      events.on('target:defeated', (event) => {
        this.onTargetDefeated(event);
      }),
      events.on('leader:hit', (event) => {
        this.onLeaderHit(event);
      }),
      events.on('leader:defeated', (event) => {
        this.onLeaderDefeated(event);
      }),
      events.on('leader:respawned', (event) => {
        this.onLeaderRespawned(event);
      }),
      events.on('loot:collected', (event) => {
        this.vfxManager.spawnFlyingLoot(event);
      }),
      events.on('camp:delivered', (event) => {
        this.onCampDelivered(event);
      }),
      events.on('unit:loadoutChanged', (event) => {
        this.onUnitLoadoutChanged(event);
      })
    );
  }

  private buildWaypointVisuals(): void {
    this.waypointRing.circle(0, 0, 26).stroke({ width: 3, color: 0x38bdf8, alpha: 0.9 });
    this.waypointRing.circle(0, 0, 14).stroke({ width: 2, color: 0xfde68a, alpha: 0.85 });

    this.waypointDiamond
      .poly([0, -10, 8, 0, 0, 10, -8, 0])
      .fill({ color: 0xfde68a, alpha: 0.95 })
      .stroke({ width: 2, color: 0x0ea5e9, alpha: 1 });

    this.waypointMarker.addChild(this.waypointRing, this.waypointDiamond);
    this.waypointMarker.visible = false;

    // Distinct turquoise/gold chevron arrow (different shape & hue from orange camp returnArrow)
    this.waypointArrow
      .poly([12, 0, -5, -7, -1, 0, -5, 7])
      .fill({ color: 0x38bdf8, alpha: 0.95 })
      .stroke({ width: 1.5, color: 0x0c4a6e, alpha: 0.95 });
    this.waypointArrow
      .poly([5, 0, -10, -6, -6, 0, -10, 6])
      .fill({ color: 0xfde68a, alpha: 0.85 });
    this.waypointArrow.visible = false;
  }

  private syncFogTexture(state: Readonly<GameState>): void {
    if (state.fogVersion === this.lastFogVersion) {
      return;
    }
    this.lastFogVersion = state.fogVersion;

    if (!this.fogCtx || !this.fogImageData) {
      return;
    }

    const grid = this.fogOfWar.getGrid();
    const pixels = this.fogImageData.data;
    const len = grid.length;
    for (let i = 0; i < len; i++) {
      const p = i << 2;
      if (grid[i] === 1) {
        pixels[p] = 0;
        pixels[p + 1] = 0;
        pixels[p + 2] = 0;
        pixels[p + 3] = 0;
      } else {
        pixels[p] = FOG_UNEXPLORED_R;
        pixels[p + 1] = FOG_UNEXPLORED_G;
        pixels[p + 2] = FOG_UNEXPLORED_B;
        pixels[p + 3] = FOG_UNEXPLORED_A;
      }
    }

    this.fogCtx.putImageData(this.fogImageData, 0, 0);
    this.fogSource.update();
  }

  private syncWaypointVisuals(
    state: Readonly<GameState>,
    viewportWidth: number,
    viewportHeight: number
  ): void {
    const wp = state.waypoint;
    if (!wp) {
      this.waypointMarker.visible = false;
      this.waypointArrow.visible = false;
      return;
    }

    const pulse = 1 + Math.sin(this.visualTime * 4.2) * 0.14;
    this.waypointMarker.visible = true;
    this.waypointMarker.position.set(wp.x, wp.y);
    this.waypointRing.scale.set(pulse);
    this.waypointDiamond.y = -4 + Math.sin(this.visualTime * 5.0) * 3;

    const leader = state.leader;
    const leaderDefeatedState = leader.hp <= 0 || leader.respawnTimer > 0;
    const offscreen =
      Math.abs(wp.x - this.camX) > viewportWidth * 0.5 - WAYPOINT_OFFSCREEN_MARGIN ||
      Math.abs(wp.y - this.camY) > viewportHeight * 0.5 - WAYPOINT_OFFSCREEN_MARGIN;

    const showArrow = offscreen && !leaderDefeatedState;
    this.waypointArrow.visible = showArrow;
    if (showArrow) {
      const angle = Math.atan2(wp.y - leader.y, wp.x - leader.x);
      this.waypointArrow.position.set(
        leader.x + Math.cos(angle) * WAYPOINT_ARROW_ORBIT_RADIUS,
        leader.y + Math.sin(angle) * WAYPOINT_ARROW_ORBIT_RADIUS
      );
      this.waypointArrow.rotation = angle;
      this.waypointArrow.scale.set(1 + Math.sin(this.visualTime * 5.5) * 0.08);
    }
  }

  public setEffectsQuality(quality: EffectsQuality): void {
    this.effectsQuality = quality;
    const isLow = quality === 'low';
    this.vfxManager.setLowQuality(isLow);
    this.cameraFeedback.setShakeEnabled(!isLow);
    this.atmosphereLayer.visible = !isLow;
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

  private onUnitLoadoutChanged(event: UnitLoadoutChangedEvent): void {
    const entry = this.unitEntries.get(event.unitId);
    if (entry) {
      entry.view.setHandWeapon(event.hand, event.weaponId);
    }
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
    const dy = y - this.latestState.leader.y;
    const dist = Math.hypot(dx, dy);
    const awayX = dist > 1e-3 ? dx / dist : 1;
    const awayY = dist > 1e-3 ? dy / dist : 0;
    const sideX = Math.abs(awayX) < 0.25 ? 14 : awayX * 16;
    const driftBiasX = Math.abs(awayX) < 0.25 ? 18 : awayX * 22;
    const offsetY = Math.abs(awayX) < 0.25 ? -26 : -22 + awayY * 5;

    this.vfxManager.spawnDamageNumber(
      x + sideX,
      y + offsetY,
      damage,
      kind,
      driftBiasX
    );
    this.vfxManager.spawnHitParticles(x, y - 4, kind !== 'normal');
  }

  private flushPendingMeleeVfx(dt: number): void {
    for (let i = 0; i < this.pendingMeleeVfx.length; i++) {
      const slot = this.pendingMeleeVfx[i];
      if (!slot.active) {
        continue;
      }
      slot.timer -= dt;
      if (slot.timer <= 0) {
        slot.active = false;
        this.vfxManager.spawnWeaponAttack(
          slot.event,
          slot.targetX,
          slot.targetY
        );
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
      if (!slot.active) {
        continue;
      }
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
            hitX = entry.visual.root.x;
            hitY = entry.visual.root.y;
          }
        }
        this.applyTargetHitVisual(
          slot.targetId,
          slot.damage,
          hitX,
          hitY,
          slot.kind
        );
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
        targetX = targetEntry.visual.root.x;
        targetY = targetEntry.visual.root.y;
      }
    }

    let impactDelay: number;
    if (weapon.animType === 'shoot') {
      const releaseDelay = weapon.animDuration * weapon.impactRatio;
      impactDelay = releaseDelay + ARROW_VFX_DURATION;
      this.enqueuePendingMeleeVfx(
        event,
        targetX,
        targetY,
        releaseDelay,
        false
      );
    } else {
      impactDelay = weapon.animDuration * weapon.impactRatio;
      const triggerHeavyCamera =
        event.weaponId === 'heavy_axe' || event.weaponId === 'iron_mace';
      this.enqueuePendingMeleeVfx(
        event,
        targetX,
        targetY,
        impactDelay * 0.88,
        triggerHeavyCamera
      );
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
    const isHeavyWeapon =
      weaponId === 'heavy_axe' || weaponId === 'iron_mace';
    const isBleedSynergy =
      weaponId === 'heavy_axe' &&
      enemy !== null &&
      enemy.status.bleedTimer > 0;
    const isArmorBroken =
      enemy !== null && enemy.status.armorBreakTimer > 0;

    let kind: DamageTextKind = 'normal';
    if (isBleedSynergy || isArmorBroken) {
      kind = 'synergy';
    } else if (isHeavyWeapon) {
      kind = 'heavy';
    }

    if (delay <= 0) {
      this.applyTargetHitVisual(
        event.targetId,
        event.damage,
        event.x,
        event.y,
        kind
      );
      return;
    }

    const entry = this.enemyEntries.get(event.targetId);
    if (entry) {
      entry.pendingHitCount += 1;
    }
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
      const isBoss = entry ? entry.isBoss : false;
      this.vfxManager.spawnDeathBurst(event.x, event.y, isBoss);
      this.cameraFeedback.addTrauma(TRAUMA_ENEMY_DEATH);
      return;
    }

    entry.pendingDeathTimer = deathDelay;
    entry.pendingDeathX = event.x;
    entry.pendingDeathY = event.y;
  }

  private onLeaderHit(event: LeaderHitEvent): void {
    this.cameraFeedback.addTrauma(TRAUMA_LEADER_HIT);
    if (event.damage > 0) {
      const srcX = event.sourceX ?? event.x + 1;
      const srcY = event.sourceY ?? event.y;
      const dx = event.x - srcX;
      const dy = event.y - srcY;
      const dist = Math.hypot(dx, dy);
      const awayX = dist > 1e-3 ? dx / dist : -1;
      const awayY = dist > 1e-3 ? dy / dist : 0;
      const sideX = Math.abs(awayX) < 0.25 ? -14 : awayX * 16;
      const driftBiasX = Math.abs(awayX) < 0.25 ? -18 : awayX * 22;
      const offsetY = Math.abs(awayX) < 0.25 ? -18 : -24 + awayY * 5;

      this.vfxManager.spawnDamageNumber(
        event.x + sideX,
        event.y + offsetY,
        event.damage,
        'leader_damage',
        driftBiasX
      );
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
    this.vfxManager.spawnCampDeliveryText(
      this.campCenterX,
      this.campCenterY - 46,
      event
    );
  }

  private buildGround(state: Readonly<GameState>): void {
    const g = this.groundGraphics;
    const { worldMinX, worldMaxX, worldMinY, worldMaxY, worldWidth, worldHeight, roads } =
      state;

    // Outer void margin
    g.rect(worldMinX - 120, worldMinY - 120, worldWidth + 240, worldHeight + 240).fill(
      WORLD_BORDER_OUTER_COLOR
    );

    // 4 radial biome quadrants meeting at Ana Kamp (0, 0)
    // Zone 1 — North (Sınır Ormanı)
    g.poly([0, 0, worldMinX, worldMinY, worldMaxX, worldMinY]).fill(ZONES[1].groundColor);
    // Zone 2 — East (Eski Taş Ocağı)
    g.poly([0, 0, worldMaxX, worldMinY, worldMaxX, worldMaxY]).fill(ZONES[2].groundColor);
    // Zone 3 — West (Göl Kıyısı & Bataklık)
    g.poly([0, 0, worldMinX, worldMaxY, worldMinX, worldMinY]).fill(ZONES[3].groundColor);
    // Zone 4 — South (Kızıl Kanyon & Karlı Zirve)
    g.poly([0, 0, worldMaxX, worldMaxY, worldMinX, worldMaxY]).fill(ZONES[4].groundColor);

    // Subtle snow dusting in deep south end of Zone 4
    g.poly([
      0, 1750,
      worldMaxX, 2400,
      worldMaxX, worldMaxY,
      worldMinX, worldMaxY,
      worldMinX, 2400,
    ]).fill({ color: 0x9aa8b3, alpha: 0.36 });

    // Subtle biome diagonal transition wash
    g.moveTo(worldMinX, worldMinY)
      .lineTo(worldMaxX, worldMaxY)
      .moveTo(worldMaxX, worldMinY)
      .lineTo(worldMinX, worldMaxY)
      .stroke({ width: 120, color: 0x221f1a, alpha: 0.25 });

    // Subtle spatial reference grid
    for (let x = worldMinX + GRID_SIZE * 2; x < worldMaxX; x += GRID_SIZE * 2) {
      g.moveTo(x, worldMinY).lineTo(x, worldMaxY);
    }
    for (let y = worldMinY + GRID_SIZE * 2; y < worldMaxY; y += GRID_SIZE * 2) {
      g.moveTo(worldMinX, y).lineTo(worldMaxX, y);
    }
    g.stroke({ width: 1, color: WORLD_GRID_COLOR, alpha: 0.08 });

    // 4 mathematical dirt roads from Ana Kamp to each biome boss arena
    for (let r = 0; r < roads.length; r++) {
      const road = roads[r];
      const pts = road.points;
      if (pts.length < 2) {
        continue;
      }

      // Outer worn shoulder
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        g.lineTo(pts[i].x, pts[i].y);
      }
      g.stroke({
        width: road.width,
        color: 0x4b3d2d,
        alpha: 0.56,
        cap: 'round',
        join: 'round',
      });

      // Inner packed dirt center
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        g.lineTo(pts[i].x, pts[i].y);
      }
      g.stroke({
        width: road.width * 0.72,
        color: 0x6c5942,
        alpha: 0.72,
        cap: 'round',
        join: 'round',
      });
    }

    // Subtle pebbles scattered along the 4 roads
    const roadRand = seededRandom(112233);
    for (let r = 0; r < roads.length; r++) {
      const road = roads[r];
      const pts = road.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const steps = 6;
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const bx = a.x + (b.x - a.x) * t;
          const by = a.y + (b.y - a.y) * t;
          for (let p = 0; p < 2; p++) {
            const px = bx + (roadRand() - 0.5) * road.width * 0.7;
            const py = by + (roadRand() - 0.5) * road.width * 0.7;
            g.ellipse(px, py, 2.5 + roadRand() * 3.5, 1.8 + roadRand() * 2).fill({
              color: 0x8b775e,
              alpha: 0.34,
            });
          }
        }
      }
    }

    // World border outline
    g.rect(worldMinX, worldMinY, worldWidth, worldHeight).stroke({
      width: 10,
      color: WORLD_BORDER_INNER_COLOR,
      alpha: 0.92,
    });
  }

  private buildCamp(state: Readonly<GameState>): void {
    const g = this.campGraphics;
    const { x, y } = state.campCenter;
    const r = state.campRadius;

    g.circle(x, y, r).fill({ color: CAMP_FILL_COLOR, alpha: 0.92 });
    g.circle(x, y, r).stroke({ width: 4, color: CAMP_RING_COLOR, alpha: 0.78 });
    g.circle(x, y, r - 12).stroke({
      width: 1.5,
      color: 0xe3b26f,
      alpha: 0.25,
    });

    // Subtle ground pads under Anvil and Kennel stations
    g.circle(x - 78, y - 62, 26)
      .fill({ color: 0x3a342a, alpha: 0.62 })
      .stroke({ width: 1.5, color: 0x737b84, alpha: 0.42 });
    g.circle(x + 78, y - 62, 28)
      .fill({ color: 0x453827, alpha: 0.62 })
      .stroke({ width: 1.5, color: 0x9c6638, alpha: 0.45 });
  }

  private buildCampStations(state: Readonly<GameState>): CampfirePropVisual {
    const { x, y } = state.campCenter;

    const campfire = createCampfireProp();
    campfire.root.position.set(x, y);
    campfire.root.zIndex = y;
    this.worldEntityLayer.addChild(campfire.root);

    // 4 pooled rising campfire sparks
    for (let i = 0; i < CAMPFIRE_SPARK_COUNT; i++) {
      const spark = new Graphics();
      spark.circle(0, 0, i % 2 === 0 ? 2.1 : 1.5).fill(i % 2 === 0 ? 0xfbbf24 : 0xfef3c7);
      spark.position.set(0, -10);
      campfire.root.addChild(spark);
      this.campfireSparks.push({
        graphics: spark,
        phase: i / CAMPFIRE_SPARK_COUNT,
        speed: 0.48 + i * 0.08,
        driftAmp: 7 + i * 2.2,
        driftFreq: 3.2 + i * 0.7,
        height: 44 + i * 7,
      });
    }

    const anvil = createAnvilStationProp();
    anvil.position.set(x - 78, y - 64);
    anvil.zIndex = y - 64;
    this.worldEntityLayer.addChild(anvil);

    const kennel = createKennelStationProp();
    kennel.position.set(x + 78, y - 64);
    kennel.zIndex = y - 64;
    this.worldEntityLayer.addChild(kennel);

    return campfire;
  }

  private obstacleChunkKey(cx: number, cy: number): number {
    return (cx + 16) * 64 + (cy + 16);
  }

  private buildObstacles(state: Readonly<GameState>): void {
    const { obstacles } = state;
    this.obstacleChunks.clear();

    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const zoneId = getZoneIdAt(obs.x, obs.y);
      const visual = createObstacleVisual(obs, zoneId);
      visual.position.set(obs.x, obs.y);
      visual.visible = false;

      if (obs.kind === 'lake') {
        this.waterLayer.addChild(visual);
      } else {
        visual.zIndex = obs.y + obs.radius * 0.38;
        this.worldEntityLayer.addChild(visual);
      }

      const cx = Math.floor(obs.x / CHUNK_SIZE);
      const cy = Math.floor(obs.y / CHUNK_SIZE);
      const key = this.obstacleChunkKey(cx, cy);
      let bucket = this.obstacleChunks.get(key);
      if (!bucket) {
        bucket = [];
        this.obstacleChunks.set(key, bucket);
      }
      bucket.push(visual);
    }
  }

  private updateObstacleCulling(viewportWidth: number, viewportHeight: number): void {
    const margin = 220;
    const minCx = Math.floor((this.camX - viewportWidth * 0.5 - margin) / CHUNK_SIZE);
    const maxCx = Math.floor((this.camX + viewportWidth * 0.5 + margin) / CHUNK_SIZE);
    const minCy = Math.floor((this.camY - viewportHeight * 0.5 - margin) / CHUNK_SIZE);
    const maxCy = Math.floor((this.camY + viewportHeight * 0.5 + margin) / CHUNK_SIZE);

    if (
      minCx === this.lastCullMinCx &&
      maxCx === this.lastCullMaxCx &&
      minCy === this.lastCullMinCy &&
      maxCy === this.lastCullMaxCy
    ) {
      return;
    }

    this.lastCullMinCx = minCx;
    this.lastCullMaxCx = maxCx;
    this.lastCullMinCy = minCy;
    this.lastCullMaxCy = maxCy;

    for (const [key, bucket] of this.obstacleChunks) {
      const cy = (key % 64) - 16;
      const cx = Math.floor(key / 64) - 16;
      const isVisible =
        cx >= minCx && cx <= maxCx && cy >= minCy && cy <= maxCy;
      for (let i = 0; i < bucket.length; i++) {
        bucket[i].visible = isVisible;
      }
    }
  }

  private buildAtmospherePool(): void {
    const rand = seededRandom(424299);
    for (let i = 0; i < ATMOSPHERE_PARTICLE_COUNT; i++) {
      const graphics = new Graphics();
      this.atmosphereLayer.addChild(graphics);
      this.atmosphereParticles.push({
        graphics,
        x: (rand() - 0.5) * 600,
        y: (rand() - 0.5) * 900,
        vx: (rand() - 0.5) * 18,
        vy: 10 + rand() * 18,
        swayPhase: rand() * Math.PI * 2,
        swayAmp: 8 + rand() * 14,
        size: 1.8 + rand() * 2.2,
      });
    }
  }

  private reconfigureAtmosphereForZone(zoneId: ZoneId): void {
    if (this.lastAtmosphereZone === zoneId) {
      return;
    }
    this.lastAtmosphereZone = zoneId;

    for (let i = 0; i < this.atmosphereParticles.length; i++) {
      const p = this.atmosphereParticles[i];
      const g = p.graphics;
      g.clear();

      if (zoneId === 1) {
        // Floating warm pollen / tiny forest leaves
        if (i % 3 === 0) {
          g.ellipse(0, 0, p.size * 1.4, p.size * 0.65).fill({
            color: 0x86a35e,
            alpha: 0.42,
          });
        } else {
          g.circle(0, 0, p.size * 0.72).fill({ color: 0xfde68a, alpha: 0.36 });
        }
        p.vx = 8 + (i % 5) * 2;
        p.vy = 10 + (i % 4) * 3;
      } else if (zoneId === 2) {
        // Drifting soft swamp mist wisps
        const w = 36 + (i % 4) * 14;
        const h = 11 + (i % 3) * 4;
        g.ellipse(0, 0, w, h).fill({ color: 0xcbd5e1, alpha: 0.085 });
        p.vx = 12 + (i % 4) * 3;
        p.vy = (i % 2 === 0 ? 1 : -1) * 2.5;
      } else if (zoneId === 3) {
        // Sparse red-canyon wind dust motes
        g.circle(0, 0, p.size * 0.85).fill({ color: 0xd6a372, alpha: 0.32 });
        p.vx = 24 + (i % 5) * 4;
        p.vy = 4 + (i % 3) * 2;
      } else {
        // Slow falling northern snowflakes
        g.circle(0, 0, p.size * 0.95).fill({ color: 0xf8fafc, alpha: 0.62 });
        p.vx = -6 + (i % 5) * 3;
        p.vy = 20 + (i % 4) * 5;
      }
    }
  }

  private updateAtmosphere(
    zoneId: ZoneId,
    viewportWidth: number,
    viewportHeight: number,
    dt: number
  ): void {
    if (this.effectsQuality === 'low') {
      this.atmosphereLayer.visible = false;
      return;
    }
    this.atmosphereLayer.visible = true;
    this.reconfigureAtmosphereForZone(zoneId);

    const halfW = viewportWidth * 0.5 + 48;
    const halfH = viewportHeight * 0.5 + 48;
    const minX = this.camX - halfW;
    const maxX = this.camX + halfW;
    const minY = this.camY - halfH;
    const maxY = this.camY + halfH;
    const spanW = halfW * 2;
    const spanH = halfH * 2;

    for (let i = 0; i < this.atmosphereParticles.length; i++) {
      const p = this.atmosphereParticles[i];
      p.swayPhase += dt * 1.4;
      p.x += (p.vx + Math.sin(p.swayPhase) * p.swayAmp) * dt;
      p.y += p.vy * dt;

      if (p.x < minX) p.x += spanW * Math.ceil((minX - p.x) / spanW);
      else if (p.x > maxX) p.x -= spanW * Math.ceil((p.x - maxX) / spanW);
      if (p.y < minY) p.y += spanH * Math.ceil((minY - p.y) / spanH);
      else if (p.y > maxY) p.y -= spanH * Math.ceil((p.y - maxY) / spanH);

      p.graphics.position.set(p.x, p.y);
    }
  }

  private updateCampfire(dt: number): void {
    const t = this.visualTime;
    const flickerA = 1 + Math.sin(t * 9.5) * 0.08 + Math.sin(t * 17.3) * 0.04;
    const flickerB = 1 + Math.cos(t * 12.1) * 0.1;

    this.campfireProp.halo.scale.set(flickerA);
    this.campfireProp.halo.alpha = 0.78 + Math.sin(t * 7.2) * 0.18;
    this.campfireProp.flameOuter.scale.set(1 + Math.sin(t * 11) * 0.07, flickerB);
    this.campfireProp.flameInner.scale.set(1 + Math.cos(t * 13.5) * 0.08, flickerA);

    for (let i = 0; i < this.campfireSparks.length; i++) {
      const spark = this.campfireSparks[i];
      spark.phase += spark.speed * dt;
      if (spark.phase >= 1) {
        spark.phase -= 1;
      }
      const p = spark.phase;
      const sx = Math.sin(p * spark.driftFreq * Math.PI + i * 1.7) * spark.driftAmp * p;
      const sy = -10 - p * spark.height;
      spark.graphics.position.set(sx, sy);
      spark.graphics.alpha = p < 0.2 ? p / 0.2 : 1 - (p - 0.2) / 0.8;
      spark.graphics.scale.set(1 - p * 0.55);
    }
  }

  private buildGates(state: Readonly<GameState>): void {
    const { gates } = state;

    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i];
      const root = new Container();
      root.position.set(gate.x, gate.y);

      const hw = gate.width * 0.5;
      const hh = gate.height * 0.5;
      const isHorizontal = gate.orientation === 'horizontal';

      const pillars = new Graphics();
      const pillarPositions: readonly [number, number][] = isHorizontal
        ? [[-hw, 0], [hw, 0]]
        : [[0, -hh], [0, hh]];
      for (let p = 0; p < pillarPositions.length; p++) {
        const [px, py] = pillarPositions[p];
        pillars
          .roundRect(px - 15, py - 20, 30, 40, 5)
          .fill(0x4b463f)
          .stroke({ width: 2, color: 0x1e1b17 });
        pillars
          .roundRect(px - 10, py - 16, 20, 11, 3)
          .fill(0x6e665c)
          .stroke({ width: 1, color: 0x2b2620 });
      }

      const barricade = new Graphics();
      if (gate.zoneToUnlock === 2) {
        // Kaya Göçüğü (rockslide)
        barricade
          .roundRect(-hw, -hh, gate.width, gate.height, 8)
          .fill(0x524c44)
          .stroke({ width: 2, color: 0x241f1a });
        for (let o = -hh + 26; o < hh - 10; o += 38) {
          barricade
            .circle((o % 2 === 0 ? -5 : 5), o, 22)
            .fill(0x6e675c)
            .stroke({ width: 1.8, color: 0x26211c });
        }
      } else if (gate.zoneToUnlock === 3) {
        // Yıkık Köprü (broken wooden bridge barricade)
        barricade
          .roundRect(-hw, -hh, gate.width, gate.height, 4)
          .fill(0x4a311f)
          .stroke({ width: 2, color: 0x21140b });
        for (let o = -hh + 18; o < hh - 8; o += 24) {
          barricade
            .roundRect(-hw + 3, o - 6, gate.width - 6, 12, 2)
            .fill(0x784e30)
            .stroke({ width: 1.4, color: 0x29180d });
        }
      } else {
        // Demir Barikat (iron barricade)
        barricade
          .roundRect(-hw, -hh, gate.width, gate.height, 4)
          .fill(0x2f353d)
          .stroke({ width: 2.2, color: 0x15181c });
        if (isHorizontal) {
          for (let x = -hw + 20; x < hw - 10; x += 26) {
            barricade
              .roundRect(x - 4, -hh - 6, 8, gate.height + 12, 2)
              .fill(0x4f5a66)
              .stroke({ width: 1.4, color: 0x15181c });
          }
        }
      }

      const lockPlaque = new Container();
      lockPlaque.position.set(0, -hh - 30);
      const plaqueBg = new Graphics();
      plaqueBg
        .roundRect(-138, -26, 276, 52, 8)
        .fill({ color: 0x1b1915, alpha: 0.92 })
        .stroke({ width: 2, color: 0xc88b47 });
      const labelText = new Text({ text: '', style: GATE_LABEL_STYLE });
      labelText.anchor.set(0.5, 0.5);
      labelText.position.set(0, 0);
      lockPlaque.addChild(plaqueBg, labelText);

      root.addChild(barricade, pillars, lockPlaque);
      this.gatesLayer.addChild(root);

      this.gateEntries.set(gate.zoneToUnlock, {
        root,
        barricade,
        lockPlaque,
        labelText,
        lastUnlocked: null,
        lastBossDefeated: null,
      });
    }
  }

  private syncGates(
    gates: readonly ZoneGateState[],
    defeatedBosses: readonly EnemyTypeId[]
  ): void {
    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i];
      const entry = this.gateEntries.get(gate.zoneToUnlock);
      if (!entry) {
        continue;
      }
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
      entry.lockPlaque.visible = !gate.isUnlocked;

      if (!gate.isUnlocked) {
        const bossName = ENEMIES[gate.requiredBossId].name;
        const costStr = `${gate.cost.leather} Deri • ${gate.cost.iron} Demir • ${gate.cost.gold} Altın`;
        entry.labelText.text = bossDefeated
          ? `${gate.name}\n${costStr}`
          : `${gate.name}: Önce ${bossName}\n${costStr}`;
      }
    }
  }

  private renderTelegraphs(enemies: readonly EnemyState[]): void {
    const g = this.telegraphGraphics;
    g.clear();

    for (let i = 0; i < enemies.length; i++) {
      const enemy = enemies[i];
      const t = enemy.telegraph;
      if (!t || !t.active || enemy.aiState === 'DEAD') {
        continue;
      }

      const progress = Math.max(0, Math.min(1, t.timer / Math.max(0.01, t.duration)));
      g.circle(t.x, t.y, t.radius).fill({
        color: TELEGRAPH_FILL_COLOR,
        alpha: 0.14,
      });
      g.circle(t.x, t.y, Math.max(4, t.radius * progress)).fill({
        color: TELEGRAPH_FILL_COLOR,
        alpha: 0.28 + progress * 0.22,
      });
      g.circle(t.x, t.y, t.radius).stroke({
        width: 3,
        color: TELEGRAPH_RING_COLOR,
        alpha: 0.9,
      });
    }
  }

  private getOrCreateEnemyEntry(enemy: EnemyState): EnemyVisualEntry {
    let entry = this.enemyEntries.get(enemy.id);
    if (!entry) {
      const visual = createEnemyVisual(enemy.typeId);
      const baseScale = Math.abs(visual.body.scale.y) || 1;
      this.worldEntityLayer.addChild(visual.root);
      entry = {
        visual,
        baseScale,
        facingSign: 1,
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

      visual.root.visible = alive || isPendingDeath;
      if (!alive && !isPendingDeath) {
        entry.flashTimer = 0;
        entry.jitterTimer = 0;
        entry.squashTimer = 0;
        entry.bleedTickTimer = 0;
        entry.displayedHp = 0;
        entry.pendingHitCount = 0;
        entry.pendingDeathTimer = 0;
        visual.flashOverlay.alpha = 0;
        visual.body.position.set(0, 0);
        visual.body.rotation = 0;
        visual.body.scale.set(entry.facingSign * entry.baseScale, entry.baseScale);
        visual.bleedIndicator.visible = false;
        visual.stunIndicator.visible = false;
        visual.slowIndicator.visible = false;
        visual.armorBreakIndicator.visible = false;
        continue;
      }

      if (!isPendingDeath) {
        const halfW = this.currentViewportW * 0.5 + 220;
        const halfH = this.currentViewportH * 0.5 + 220;
        if (
          Math.abs(enemy.x - this.camX) > halfW ||
          Math.abs(enemy.y - this.camY) > halfH
        ) {
          visual.root.visible = false;
          continue;
        }
      }

      let moveSpeed = 0;
      if (isPendingDeath) {
        visual.root.position.set(entry.pendingDeathX, entry.pendingDeathY);
        visual.root.zIndex = entry.pendingDeathY;
      } else {
        const dx = enemy.x - entry.lastX;
        const dy = enemy.y - entry.lastY;
        if (dt > 1e-5) {
          moveSpeed = Math.hypot(dx, dy) / dt;
        }
        if (enemy.aiState === 'CHASE' || enemy.aiState === 'ATTACK') {
          const toLeaderX = leaderX - enemy.x;
          if (toLeaderX < -2) {
            entry.facingSign = -1;
          } else if (toLeaderX > 2) {
            entry.facingSign = 1;
          }
        } else {
          if (dx < -0.05) {
            entry.facingSign = -1;
          } else if (dx > 0.05) {
            entry.facingSign = 1;
          }
        }
        entry.lastX = enemy.x;
        entry.lastY = enemy.y;

        visual.root.position.set(enemy.x, enemy.y);
        visual.root.zIndex = enemy.y;

        if (entry.pendingHitCount === 0) {
          entry.displayedHp = enemy.hp;
        }
      }

      const hpRatio = Math.max(0, Math.min(1, entry.displayedHp / enemy.maxHp));
      if (hpRatio !== entry.lastHpRatio) {
        entry.lastHpRatio = hpRatio;
        visual.hpBarFill.scale.x = hpRatio;
      }
      const shownHp = Math.max(0, Math.ceil(entry.displayedHp));
      if (shownHp !== entry.lastHpText) {
        entry.lastHpText = shownHp;
        visual.hpText.text = String(shownHp);
      }

      const bleeding = !isPendingDeath && enemy.status.bleedTimer > 0;
      visual.bleedIndicator.visible = bleeding;
      if (bleeding) {
        visual.bleedIndicator.y = Math.sin(stateTime * 8 + i) * 2.5;
        visual.bleedIndicator.alpha = 0.75 + Math.sin(stateTime * 10 + i) * 0.25;
        entry.bleedTickTimer += dt;
        if (entry.bleedTickTimer >= BLEED_TICK_DISPLAY_INTERVAL) {
          entry.bleedTickTimer -= BLEED_TICK_DISPLAY_INTERVAL;
          const tickDamage = Math.max(
            1,
            Math.round(enemy.status.bleedDps * BLEED_TICK_DISPLAY_INTERVAL)
          );
          const dx = enemy.x - this.latestState.leader.x;
          const dy = enemy.y - this.latestState.leader.y;
          const dist = Math.hypot(dx, dy);
          const awayX = dist > 1e-3 ? dx / dist : 1;
          const awayY = dist > 1e-3 ? dy / dist : 0;
          const sideX = Math.abs(awayX) < 0.25 ? 14 : awayX * 16;
          const driftBiasX = Math.abs(awayX) < 0.25 ? 18 : awayX * 22;
          const offsetY = Math.abs(awayX) < 0.25 ? -18 : -16 + awayY * 4;

          this.vfxManager.spawnDamageNumber(
            enemy.x + sideX,
            enemy.y + offsetY,
            tickDamage,
            'bleed',
            driftBiasX
          );
        }
      } else {
        entry.bleedTickTimer = 0;
      }

      const stunned = !isPendingDeath && enemy.status.stunTimer > 0;
      const armorBroken = !isPendingDeath && enemy.status.armorBreakTimer > 0;
      visual.stunIndicator.visible = stunned;
      if (stunned) {
        visual.stunIndicator.x = armorBroken ? -11 : 0;
        visual.stunIndicator.rotation = Math.sin(stateTime * 5 + i) * 0.22;
        visual.stunIndicator.scale.x = Math.cos(stateTime * 6 + i) * 0.12 + 0.92;
      }

      visual.armorBreakIndicator.visible = armorBroken;
      if (armorBroken) {
        visual.armorBreakIndicator.x = stunned ? 11 : 0;
      }

      const slowed = !isPendingDeath && enemy.status.slowTimer > 0;
      visual.slowIndicator.visible = slowed;
      if (slowed) {
        visual.slowIndicator.alpha = 0.72 + Math.sin(stateTime * 6 + i) * 0.22;
      }

      if (entry.flashTimer > 0) {
        entry.flashTimer = Math.max(0, entry.flashTimer - dt);
        visual.flashOverlay.alpha = (entry.flashTimer / HIT_FLASH_DURATION) * 0.85;
      } else {
        visual.flashOverlay.alpha = 0;
      }

      let walkBobY = 0;
      let breath = 0;
      if (!isPendingDeath && moveSpeed > 4) {
        entry.walkPhase += dt * Math.min(12, Math.max(4, moveSpeed * 0.14));
        walkBobY = -Math.abs(Math.sin(entry.walkPhase)) * (entry.isBoss ? 2.6 : 2.2);
        visual.body.rotation = Math.sin(entry.walkPhase) * (entry.isBoss ? 0.035 : 0.055);
      } else {
        const rotDamp = 1 - Math.exp(-10 * dt);
        visual.body.rotation += (0 - visual.body.rotation) * rotDamp;
        if (!isPendingDeath) {
          breath = Math.sin(stateTime * 2.5 + i * 1.7) * 0.028;
        }
      }

      if (entry.jitterTimer > 0) {
        entry.jitterTimer = Math.max(0, entry.jitterTimer - dt);
        const strength = (entry.jitterTimer / HIT_JITTER_DURATION) * 5.5;
        const dir = entry.jitterSeed % 2 === 0 ? 1 : -1;
        const wave = Math.sin((HIT_JITTER_DURATION - entry.jitterTimer) * 90);
        visual.body.position.set(dir * wave * strength, walkBobY);
      } else {
        visual.body.position.set(0, walkBobY);
      }

      if (entry.squashTimer > 0) {
        entry.squashTimer = Math.max(0, entry.squashTimer - dt);
        const squash = Math.sin((entry.squashTimer / HIT_SQUASH_DURATION) * Math.PI);
        visual.body.scale.set(
          entry.facingSign * entry.baseScale * (1 + squash * 0.18 - breath * 0.5),
          entry.baseScale * (1 - squash * 0.16 + breath)
        );
      } else {
        visual.body.scale.set(
          entry.facingSign * entry.baseScale * (1 - breath * 0.5),
          entry.baseScale * (1 + breath)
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
      const companion = companions[i];
      this.seenCompanionIds.add(companion.id);

      let entry = this.companionEntries.get(companion.id);
      if (!entry) {
        const visual = createCompanionVisual(companion.typeId);
        this.worldEntityLayer.addChild(visual.root);
        entry = { visual, lastHpRatio: -1 };
        this.companionEntries.set(companion.id, entry);
      }

      const cfg = COMPANIONS[companion.typeId];
      const { visual } = entry;
      const active =
        cfg.isAirUnit || (companion.hp > 0 && companion.respawnTimer <= 0);
      visual.root.visible = active;
      if (!active) {
        continue;
      }

      visual.root.position.set(companion.x, companion.y);
      visual.root.zIndex = cfg.isAirUnit ? companion.y + 8 : companion.y;

      if (cfg.isAirUnit) {
        visual.body.rotation = companion.facingAngle;
        const diving =
          companion.aiState === 'LEAP' || companion.aiState === 'ATTACK';
        const wingPulse = Math.sin(stateTime * (diving ? 12 : 5.5)) * 0.08;
        const baseScale = diving ? 0.86 : 1.0;
        visual.body.scale.set(baseScale + wingPulse, baseScale - wingPulse);
      } else {
        const facingX = Math.cos(companion.facingAngle);
        if (facingX < -0.15) {
          visual.body.scale.x = -1;
        } else if (facingX > 0.15) {
          visual.body.scale.x = 1;
        }

        const moving =
          companion.aiState === 'LEAP' || companion.aiState === 'RETURN';
        visual.body.y = moving ? Math.abs(Math.sin(stateTime * 14 + i)) * -3.5 : 0;

        if (visual.hpBarFill) {
          const hpRatio = Math.max(
            0,
            Math.min(1, companion.hp / companion.maxHp)
          );
          if (hpRatio !== entry.lastHpRatio) {
            entry.lastHpRatio = hpRatio;
            visual.hpBarFill.scale.x = hpRatio;
          }
        }
      }
    }

    for (const [id, entry] of this.companionEntries) {
      if (!this.seenCompanionIds.has(id)) {
        this.worldEntityLayer.removeChild(entry.visual.root);
        entry.visual.root.destroy({ children: true });
        this.companionEntries.delete(id);
      }
    }
  }

  private syncLootDrops(drops: readonly LootDrop[]): void {
    this.seenLootIds.clear();

    for (let i = 0; i < drops.length; i++) {
      const drop = drops[i];
      this.seenLootIds.add(drop.id);

      let graphic = this.lootEntries.get(drop.id);
      if (!graphic) {
        graphic = createLootGraphic(drop.resourceType);
        this.worldEntityLayer.addChild(graphic);
        this.lootEntries.set(drop.id, graphic);
      }

      const bob = Math.sin(drop.age * 4.5 + i) * 2.2;
      graphic.position.set(drop.x, drop.y + bob);
      graphic.zIndex = drop.y - 2;
    }

    for (const [id, graphic] of this.lootEntries) {
      if (!this.seenLootIds.has(id)) {
        this.worldEntityLayer.removeChild(graphic);
        graphic.destroy({ children: true });
        this.lootEntries.delete(id);
      }
    }
  }

  private syncHumanUnit(unit: Readonly<HumanUnitState>, dt: number): void {
    this.seenUnitIds.add(unit.id);

    let entry = this.unitEntries.get(unit.id);
    if (!entry) {
      const view = new ModularUnitView(
        unit.leftHand.weaponId,
        unit.rightHand.weaponId,
        unit.roleId
      );
      const hpBar = createUnitHpBarVisual(unit.roleId === 'leader');
      this.worldEntityLayer.addChild(view.rootContainer, hpBar.root);
      entry = {
        view,
        hpBar,
        lastHpRatio: -1,
        lastHpText: -1,
      };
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
      entry.view.rootContainer.visible = fadeAlpha > 0.01;
      entry.view.rootContainer.zIndex = unit.y - 0.1;
      entry.hpBar.root.visible = false;
      return;
    }

    const alive = unit.hp > 0 && (unit.roleId === 'leader' || unit.respawnTimer <= 0);
    entry.view.rootContainer.visible = alive;
    entry.hpBar.root.visible = alive;
    if (!alive) {
      return;
    }

    if (unit.roleId === 'leader') {
      entry.view.clearDefeatedPose();
    }

    entry.view.setWeapons(unit.leftHand.weaponId, unit.rightHand.weaponId);
    const moveSpeed = Math.hypot(unit.vx, unit.vy);
    entry.view.setTransform(unit.x, unit.y, unit.facingAngle, moveSpeed);
    entry.view.update(dt);
    entry.view.rootContainer.zIndex = unit.y + (unit.roleId === 'leader' ? 0.25 : 0);

    entry.hpBar.root.position.set(unit.x, unit.y + LEADER_HP_BAR_OFFSET_Y);
    entry.hpBar.root.zIndex = entry.view.rootContainer.zIndex + 0.5;
    const hpRatio = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
    if (hpRatio !== entry.lastHpRatio) {
      entry.lastHpRatio = hpRatio;
      entry.hpBar.fill.scale.x = hpRatio;
    }
    const shownHp =
      unit.roleId === 'leader' && !this.latestState.isInCamp
        ? unit.hp <= 0
          ? 0
          : Math.ceil(unit.hp * 2 - 1e-9) / 2
        : Math.max(0, Math.ceil(unit.hp));
    if (shownHp !== entry.lastHpText) {
      entry.lastHpText = shownHp;
      entry.hpBar.hpText.text = Number.isInteger(shownHp)
        ? String(shownHp)
        : shownHp.toFixed(1);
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
        this.worldEntityLayer.removeChild(entry.view.rootContainer, entry.hpBar.root);
        entry.view.destroy();
        entry.hpBar.root.destroy({ children: true });
        this.unitEntries.delete(id);
      }
    }
  }

  public render(
    state: Readonly<GameState>,
    viewportWidth: number,
    viewportHeight: number,
    dt: number
  ): void {
    this.latestState = state;
    this.currentViewportW = viewportWidth;
    this.currentViewportH = viewportHeight;
    const safeDt = Math.max(dt, 0);
    const feedback = this.cameraFeedback.update(safeDt);
    const visualDt = feedback.visualDt;
    const { leader, cargo, campCenter, isInCamp } = state;

    if (!feedback.isHitStopped) {
      this.visualTime += visualDt;
      this.currentAttackRemainingTargets.length = 0;
      this.lastPendingHitDelayByEnemy.clear();

      this.flushPendingMeleeVfx(visualDt);
      this.flushPendingHits(visualDt);

      this.syncGates(state.gates, state.defeatedBosses);
      this.renderTelegraphs(state.enemies);
      this.syncEnemies(state.enemies, visualDt, state.time);
      this.syncCompanions(state.companions, state.time);
      this.syncUnits(leader, state.squadMembers, visualDt);
      this.syncLootDrops(state.lootDrops);

      const leaderDefeatedState = leader.hp <= 0 || leader.respawnTimer > 0;
      const showReturnArrow =
        cargo.currentLoad >= cargo.maxCapacity &&
        !isInCamp &&
        !leaderDefeatedState;
      this.returnArrow.visible = showReturnArrow;
      if (showReturnArrow) {
        const angleToCamp = Math.atan2(
          campCenter.y - leader.y,
          campCenter.x - leader.x
        );
        const pulse = 1 + Math.sin(state.time * 7) * 0.14;
        this.returnArrow.position.set(
          leader.x + Math.cos(angleToCamp) * RETURN_ARROW_ORBIT_RADIUS,
          leader.y + Math.sin(angleToCamp) * RETURN_ARROW_ORBIT_RADIUS
        );
        this.returnArrow.rotation = angleToCamp;
        this.returnArrow.scale.set(pulse);
      }

      this.updateCampfire(visualDt);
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
            this.leaderPanStartCamX +
            (campCenter.x - this.leaderPanStartCamX) * eased;
          this.camY =
            this.leaderPanStartCamY +
            (campCenter.y - this.leaderPanStartCamY) * eased;
        }
      } else {
        const alpha = 1 - Math.exp(-CAMERA_LERP_SPEED * visualDt);
        this.camX += (leader.x - this.camX) * alpha;
        this.camY += (leader.y - this.camY) * alpha;
      }

      this.updateObstacleCulling(viewportWidth, viewportHeight);
      this.updateAtmosphere(
        state.currentZone,
        viewportWidth,
        viewportHeight,
        visualDt
      );
    }

    this.worldContainer.position.set(
      viewportWidth * 0.5 - this.camX + feedback.offsetX,
      viewportHeight * 0.5 - this.camY + feedback.offsetY
    );

    this.syncFogTexture(state);
    this.syncWaypointVisuals(state, viewportWidth, viewportHeight);
  }

  public destroy(): void {
    for (let i = 0; i < this.unsubscribers.length; i++) {
      this.unsubscribers[i]();
    }
    this.unsubscribers.length = 0;
    this.gateEntries.clear();
    this.unitEntries.clear();
    this.seenUnitIds.clear();
    this.enemyEntries.clear();
    this.companionEntries.clear();
    this.seenCompanionIds.clear();
    this.lootEntries.clear();
    this.seenLootIds.clear();
    this.campfireSparks.length = 0;
    this.atmosphereParticles.length = 0;
    this.obstacleChunks.clear();
    this.pendingMeleeVfx.length = 0;
    this.pendingHits.length = 0;
    this.currentAttackRemainingTargets.length = 0;
    this.lastPendingHitDelayByEnemy.clear();
    this.vfxManager.destroy();
    this.worldContainer.destroy({ children: true });
    this.fogTexture.destroy(true);
  }
}
