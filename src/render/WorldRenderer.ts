import { Container, Graphics, Text, TextStyle } from 'pixi.js';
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
  ZONES,
  ZONE_IDS,
} from '../core/BalanceConfig';
import type { EventBus } from '../core/EventBus';
import { isPointNearObstacle } from '../core/ObstacleSystem';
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
  createBiomeLandmarkProp,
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
  private readonly campGraphics = new Graphics();
  private readonly gatesLayer = new Container();
  private readonly telegraphLayer = new Container();
  private readonly telegraphGraphics = new Graphics();
  private readonly worldEntityLayer = new Container();
  private readonly atmosphereLayer = new Container();
  private readonly returnArrow: Graphics;

  private readonly vfxManager = new VfxManager();
  private readonly cameraFeedback = new CameraFeedback();
  private readonly campfireProp: CampfirePropVisual;
  private readonly campfireSparks: CampfireSparkSlot[] = [];
  private readonly atmosphereParticles: AtmosphereParticleSlot[] = [];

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
    events: EventBus<CoreEventMap>
  ) {
    this.latestState = initialState;
    this.campCenterX = initialState.campCenter.x;
    this.campCenterY = initialState.campCenter.y;
    this.worldEntityLayer.sortableChildren = true;

    this.buildGround(initialState);
    this.buildCamp(initialState);
    this.campfireProp = this.buildCampStations(initialState);
    this.buildObstacles(initialState);
    this.buildBiomeLandmarks(initialState);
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

    this.worldContainer.addChild(
      this.groundGraphics,
      this.campGraphics,
      this.gatesLayer,
      this.telegraphLayer,
      this.worldEntityLayer,
      this.returnArrow,
      this.vfxManager.layer,
      this.atmosphereLayer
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
    const { worldWidth, worldHeight, gates } = state;

    g.rect(-24, -24, worldWidth + 48, worldHeight + 48).fill(
      WORLD_BORDER_OUTER_COLOR
    );

    for (let i = 0; i < ZONE_IDS.length; i++) {
      const zone = ZONES[ZONE_IDS[i]];
      g.rect(0, zone.minY, worldWidth, zone.maxY - zone.minY).fill(
        zone.groundColor
      );
      if (zone.minY > 0) {
        g.rect(0, zone.minY - 24, worldWidth, 48).fill({
          color: 0x26231d,
          alpha: 0.3,
        });
      }
    }

    for (let x = GRID_SIZE; x < worldWidth; x += GRID_SIZE) {
      g.moveTo(x, 0).lineTo(x, worldHeight);
    }
    for (let y = GRID_SIZE; y < worldHeight; y += GRID_SIZE) {
      g.moveTo(0, y).lineTo(worldWidth, y);
    }
    g.stroke({ width: 1, color: WORLD_GRID_COLOR, alpha: 0.12 });

    // Central north-south worn dirt trail with subtle edge wear & cobblestone pebbles
    g.rect(state.campCenter.x - 46, 180, 92, worldHeight - 360).fill({
      color: 0x4b3d2d,
      alpha: 0.22,
    });
    g.rect(state.campCenter.x - 30, 180, 60, worldHeight - 360).fill({
      color: 0x61503c,
      alpha: 0.26,
    });

    // Branching curved side dirt paths leading east/west into each biome clearing
    const sideBranchYs = [4210, 3980, 3140, 2940, 1940, 1740, 740, 540];
    for (let b = 0; b < sideBranchYs.length; b++) {
      const by = sideBranchYs[b];
      const curveOffset = b % 2 === 0 ? -18 : 18;
      g.moveTo(state.campCenter.x - 32, by)
        .quadraticCurveTo(state.campCenter.x - 240, by + curveOffset, 210, by - curveOffset * 0.5)
        .moveTo(state.campCenter.x + 32, by)
        .quadraticCurveTo(state.campCenter.x + 240, by - curveOffset, worldWidth - 210, by + curveOffset * 0.5)
        .stroke({ width: 34, color: 0x4b3d2d, alpha: 0.16, cap: 'round' });
      g.moveTo(state.campCenter.x - 32, by)
        .quadraticCurveTo(state.campCenter.x - 240, by + curveOffset, 210, by - curveOffset * 0.5)
        .moveTo(state.campCenter.x + 32, by)
        .quadraticCurveTo(state.campCenter.x + 240, by - curveOffset, worldWidth - 210, by + curveOffset * 0.5)
        .stroke({ width: 18, color: 0x61503c, alpha: 0.2, cap: 'round' });
    }

    const roadRand = seededRandom(112233);
    for (let y = 220; y < worldHeight - 200; y += 64) {
      for (let s = 0; s < 3; s++) {
        const px = state.campCenter.x + (roadRand() - 0.5) * 76;
        const py = y + (roadRand() - 0.5) * 44;
        g.ellipse(px, py, 3 + roadRand() * 4.5, 2 + roadRand() * 2.5).fill({
          color: 0x7c6a53,
          alpha: 0.26,
        });
      }
    }

    const rand = seededRandom(20261228);
    const campX = state.campCenter.x;
    const campY = state.campCenter.y;
    const campKeepoutSq = (state.campRadius + 30) * (state.campRadius + 30);

    const isNearGate = (py: number): boolean => {
      for (let k = 0; k < gates.length; k++) {
        if (Math.abs(py - gates[k].gateY) < 90) {
          return true;
        }
      }
      return false;
    };

    // Ground-level biome details (flat puddles, lush grass tufts, wildflowers, stones, snowdrifts, cracks)
    for (let z = 0; z < ZONE_IDS.length; z++) {
      const zone = ZONES[ZONE_IDS[z]];
      const count = 180;

      for (let i = 0; i < count; i++) {
        const px = 40 + rand() * (worldWidth - 80);
        const py = zone.minY + 40 + rand() * (zone.maxY - zone.minY - 80);
        const dx = px - campX;
        const dy = py - campY;
        if (
          dx * dx + dy * dy < campKeepoutSq ||
          isNearGate(py) ||
          isPointNearObstacle(px, py, state.obstacles, 10)
        ) {
          continue;
        }
        if (Math.abs(px - campX) < 70 && rand() < 0.78) {
          continue;
        }

        if (zone.id === 1) {
          if (i % 5 === 0) {
            // Subtle shaded moss patch
            g.ellipse(px, py, 14 + rand() * 14, 7 + rand() * 6).fill({
              color: zone.accentColor,
              alpha: 0.34,
            });
          } else if (i % 7 === 0) {
            // Tiny wildflower cluster
            const petalColor = i % 14 === 0 ? 0xfde68a : 0xf1f5f9;
            g.circle(px - 4, py, 1.8).fill({ color: petalColor, alpha: 0.85 });
            g.circle(px + 3, py - 2, 1.6).fill({ color: petalColor, alpha: 0.8 });
            g.circle(px + 1, py + 3, 1.4).fill({ color: 0xfca5a5, alpha: 0.75 });
          } else if (i % 3 === 0) {
            g.circle(px, py, 2.5 + rand() * 3.5).fill({
              color: 0x5d5b4d,
              alpha: 0.56,
            });
          } else {
            const h = 6 + rand() * 6;
            g.moveTo(px - 3.5, py)
              .lineTo(px - 5.5, py - h)
              .moveTo(px, py)
              .lineTo(px + 1, py - h * 1.15)
              .moveTo(px + 3.5, py)
              .lineTo(px + 5.5, py - h * 0.92)
              .stroke({ width: 1.5, color: 0x566b3d, alpha: 0.54 });
          }
        } else if (zone.id === 2) {
          if (i % 3 === 0) {
            const rx = 20 + rand() * 30;
            const ry = 10 + rand() * 14;
            g.ellipse(px, py, rx, ry)
              .fill({ color: zone.accentColor, alpha: 0.68 })
              .stroke({ width: 1.5, color: 0x3b4d4a, alpha: 0.48 });
            g.ellipse(px - rx * 0.25, py - ry * 0.2, rx * 0.35, ry * 0.25).fill({
              color: 0x607d79,
              alpha: 0.22,
            });
            if (i % 6 === 0) {
              g.circle(px + rx * 0.2, py + ry * 0.1, 3.6).fill({ color: 0x4b6e4b, alpha: 0.78 });
            }
          } else {
            const h = 8 + rand() * 6;
            g.moveTo(px - 2, py)
              .lineTo(px - 4, py - h)
              .moveTo(px + 2, py)
              .lineTo(px + 4, py - h * 0.9)
              .stroke({ width: 1.5, color: 0x50614c, alpha: 0.58 });
          }
        } else if (zone.id === 3) {
          if (i % 3 === 0) {
            const rx = 7 + rand() * 11;
            const ry = 5 + rand() * 7;
            g.ellipse(px + 2, py + 3, rx, ry).fill({
              color: 0x241913,
              alpha: 0.28,
            });
            g.ellipse(px, py, rx, ry)
              .fill({ color: zone.accentColor, alpha: 0.7 })
              .stroke({ width: 1.2, color: 0x3d281d, alpha: 0.6 });
          } else if (i % 5 === 0) {
            // Dry canyon scrub tuft
            g.moveTo(px, py).lineTo(px - 5, py - 7).moveTo(px, py).lineTo(px + 5, py - 6).stroke({
              width: 1.6,
              color: 0x6b6a44,
              alpha: 0.62,
              cap: 'round',
            });
          } else {
            const len = 14 + rand() * 18;
            g.moveTo(px, py)
              .lineTo(px + len * 0.6, py + 5)
              .lineTo(px + len, py - 2)
              .stroke({ width: 1.4, color: 0x312018, alpha: 0.46 });
          }
        } else {
          if (i % 2 === 0) {
            g.ellipse(px, py, 20 + rand() * 26, 9 + rand() * 11).fill({
              color: 0xe2e8f0,
              alpha: 0.38,
            });
          } else if (i % 5 === 0) {
            g.poly([px - 4, py, px, py - 6, px + 4, py, px, py + 2]).fill({
              color: 0xbae6fd,
              alpha: 0.45,
            });
          } else {
            g.circle(px, py, 3.5 + rand() * 4.5)
              .fill({ color: 0x5c6873, alpha: 0.6 })
              .stroke({ width: 1, color: 0x333c45, alpha: 0.48 });
          }
        }
      }
    }

    g.rect(0, 0, worldWidth, worldHeight).stroke({
      width: 6,
      color: WORLD_BORDER_INNER_COLOR,
      alpha: 0.9,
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

  private buildObstacles(state: Readonly<GameState>): void {
    const { obstacles } = state;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const visual = createObstacleVisual(obs);
      visual.position.set(obs.x, obs.y);
      visual.zIndex =
        obs.y +
        (obs.shape === 'rect'
          ? (obs.height ?? 26) * 0.42
          : (obs.radius ?? 28) * 0.42);
      this.worldEntityLayer.addChild(visual);
    }
  }

  private buildBiomeLandmarks(state: Readonly<GameState>): void {
    const { worldWidth, gates, campCenter, campRadius, obstacles, enemies } = state;
    const rand = seededRandom(884217);
    const keepoutSq = (campRadius + 58) * (campRadius + 58);

    const isNearGate = (py: number): boolean => {
      for (let k = 0; k < gates.length; k++) {
        if (Math.abs(py - gates[k].gateY) < 110) {
          return true;
        }
      }
      return false;
    };

    const isNearEnemySpawn = (px: number, py: number): boolean => {
      for (let e = 0; e < enemies.length; e++) {
        const dx = px - enemies[e].spawnX;
        const dy = py - enemies[e].spawnY;
        const minR = enemies[e].radius + 32;
        if (dx * dx + dy * dy < minR * minR) {
          return true;
        }
      }
      return false;
    };

    for (let z = 0; z < ZONE_IDS.length; z++) {
      const zone = ZONES[ZONE_IDS[z]];
      const targetCount = 24;
      let placed = 0;
      let attempts = 0;

      while (placed < targetCount && attempts < 180) {
        attempts++;
        const side = placed % 2 === 0 ? -1 : 1;
        const spread = 110 + rand() * (worldWidth * 0.5 - 160);
        const px = campCenter.x + side * spread;
        const py = zone.minY + 80 + rand() * (zone.maxY - zone.minY - 160);

        const dx = px - campCenter.x;
        const dy = py - campCenter.y;
        if (
          dx * dx + dy * dy < keepoutSq ||
          isNearGate(py) ||
          isPointNearObstacle(px, py, obstacles, 36) ||
          isNearEnemySpawn(px, py)
        ) {
          continue;
        }

        const prop = createBiomeLandmarkProp(zone.id, placed, 0.88 + rand() * 0.34);
        prop.position.set(px, py);
        prop.zIndex = py;
        this.worldEntityLayer.addChild(prop);
        placed++;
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
    const { worldWidth, gates } = state;
    const centerX = worldWidth * 0.5;

    for (let i = 0; i < gates.length; i++) {
      const gate = gates[i];
      const root = new Container();
      root.position.set(0, gate.gateY);

      const pillars = new Graphics();
      const pillarOffsets = [centerX - 88, centerX + 88];
      for (let p = 0; p < pillarOffsets.length; p++) {
        const px = pillarOffsets[p];
        pillars
          .roundRect(px - 14, -22, 28, 44, 5)
          .fill(0x4b463f)
          .stroke({ width: 2, color: 0x1e1b17 });
        pillars
          .roundRect(px - 10, -18, 20, 12, 3)
          .fill(0x6e665c)
          .stroke({ width: 1, color: 0x2b2620 });
      }

      const barricade = new Graphics();
      barricade
        .rect(0, -10, worldWidth, 20)
        .fill(0x5b3b24)
        .stroke({ width: 2, color: 0x24160d });
      barricade
        .rect(0, -3, worldWidth, 6)
        .fill(0x3a414a)
        .stroke({ width: 1, color: 0x1a1e24 });
      for (let x = 28; x < worldWidth; x += 64) {
        barricade
          .roundRect(x - 6, -15, 12, 30, 2)
          .fill(0x70492d)
          .stroke({ width: 1.5, color: 0x26180f });
      }

      const lockPlaque = new Container();
      lockPlaque.position.set(centerX, -36);
      const plaqueBg = new Graphics();
      plaqueBg
        .roundRect(-142, -26, 284, 50, 8)
        .fill({ color: 0x1b1915, alpha: 0.9 })
        .stroke({ width: 2, color: 0xc88b47 });
      const labelText = new Text({ text: '', style: GATE_LABEL_STYLE });
      labelText.anchor.set(0.5, 0.5);
      labelText.position.set(0, -1);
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
          ? `Bölge ${gate.zoneToUnlock} Kapısı\n${costStr}`
          : `Bölge ${gate.zoneToUnlock}: Önce ${bossName}\n${costStr}`;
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
    this.pendingMeleeVfx.length = 0;
    this.pendingHits.length = 0;
    this.currentAttackRemainingTargets.length = 0;
    this.lastPendingHitDelayByEnemy.clear();
    this.vfxManager.destroy();
    this.worldContainer.destroy({ children: true });
  }
}
