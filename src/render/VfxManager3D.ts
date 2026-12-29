import * as THREE from 'three';
import {
  ARROW_VFX_DURATION,
  ATTACK_VFX_DURATION,
  BOSS_SLAM_VFX_DURATION,
  COMPANION_VFX_DURATION,
  FLOATING_TEXT_DURATION,
  LOOT_FLY_DURATION,
  WEAPONS,
} from '../core/BalanceConfig';
import type {
  BossSlamEvent,
  CampDeliveredEvent,
  CompanionAttackEvent,
  LeaderBonusStatType,
  LootCollectedEvent,
  ResourceType,
  WeaponAttackEvent,
} from '../core/types';
import { formatStatRewardAmount, type AssetLibrary3D } from './ProceduralAssets3D';
import {
  coreAngleToWorldYaw,
  toWorldSize,
  toWorldX,
  toWorldZ,
} from './RenderConstants';

const TRAIL_POOL_SIZE = 44;
const PARTICLE_POOL_SIZE = 120;
const DAMAGE_TEXT_POOL_SIZE = 24;
const DELIVERY_TEXT_POOL_SIZE = 6;
const STAT_GAIN_POOL_SIZE = 6;
const FLYING_LOOT_POOL_SIZE = 24;

export const STAT_GAIN_IN_DURATION = 0.25;
export const STAT_GAIN_HOLD_END = 1.5;
export const STAT_GAIN_OUT_DURATION = 0.4;
export const STAT_GAIN_TOTAL_DURATION = STAT_GAIN_HOLD_END + STAT_GAIN_OUT_DURATION;
const STAT_GAIN_OFFSET_X = 0.95;
const STAT_GAIN_BASE_Y = 2.35;
const STAT_GAIN_STACK_STEP_Y = 0.72;
const STAT_GAIN_SLIDE_IN_Y = 0.38;
const STAT_GAIN_SLIDE_OUT_Y = 0.55;

const LOOT_ARC_HEIGHT = 1.15;
const DAMAGE_TEXT_DURATION = 0.72;
const BLEED_TEXT_DURATION = 0.58;
const GRAVITY = 9.2;

export type DamageTextKind =
  | 'normal'
  | 'heavy'
  | 'synergy'
  | 'bleed'
  | 'leader_damage';

interface TrailSlot {
  root: THREE.Group;
  arcMesh: THREE.Mesh;
  arcMat: THREE.MeshBasicMaterial;
  thrustMesh: THREE.Mesh;
  thrustMat: THREE.MeshBasicMaterial;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  crossGroup: THREE.Group;
  crossMat: THREE.MeshBasicMaterial;
  arrowGroup: THREE.Group;
  active: boolean;
  elapsed: number;
  duration: number;
  kind: 'static' | 'arrow' | 'shockwave' | 'ring';
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  baseScale: number;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  drag: number;
  elapsed: number;
  duration: number;
  startScale: number;
  endScale: number;
  color: number;
}

interface DamageTextSlot {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
  material: THREE.SpriteMaterial;
  active: boolean;
  kind: DamageTextKind;
  startX: number;
  startY: number;
  startZ: number;
  driftX: number;
  elapsed: number;
  duration: number;
}

interface DeliveryTextSlot {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
  material: THREE.SpriteMaterial;
  active: boolean;
  startY: number;
  elapsed: number;
  duration: number;
}

interface StatGainPopupSlot {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
  material: THREE.SpriteMaterial;
  active: boolean;
  baseY: number;
  elapsed: number;
}

interface FlyingLootSlot {
  root: THREE.Group;
  leather: THREE.Group;
  iron: THREE.Group;
  gold: THREE.Group;
  active: boolean;
  fromX: number;
  fromZ: number;
  elapsed: number;
  duration: number;
}

function easeOutQuad(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv;
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

export class VfxManager3D {
  public readonly group = new THREE.Group();

  private readonly trails: TrailSlot[] = [];
  private readonly particles: ParticleSlot[] = [];
  private readonly damageTexts: DamageTextSlot[] = [];
  private readonly deliveryTexts: DeliveryTextSlot[] = [];
  private readonly statGainPopups: StatGainPopupSlot[] = [];
  private readonly flyingLoots: FlyingLootSlot[] = [];
  private readonly deliveryParts: string[] = [];

  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particleGeo: THREE.BoxGeometry;
  private readonly particleMat: THREE.MeshBasicMaterial;
  private readonly arcGeo: THREE.RingGeometry;
  private readonly thrustGeo: THREE.ConeGeometry;
  private readonly ringGeo: THREE.RingGeometry;
  private readonly crossBarGeo: THREE.BoxGeometry;
  private readonly arrowShaftGeo: THREE.CylinderGeometry;
  private readonly arrowTipGeo: THREE.ConeGeometry;
  private readonly arrowShaftMat: THREE.MeshBasicMaterial;
  private readonly arrowTipMat: THREE.MeshBasicMaterial;
  private readonly arrowTrailMat: THREE.MeshBasicMaterial;

  // Scratch objects (zero allocations in update)
  private readonly scratchMatrix = new THREE.Matrix4();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchColor = new THREE.Color();

  private lowQuality = false;
  private rngState = 0x5f3759df;

  constructor(assets: AssetLibrary3D) {
    this.arcGeo = new THREE.RingGeometry(0.68, 1.0, 20, 1, -Math.PI * 0.42, Math.PI * 0.84);
    this.thrustGeo = new THREE.ConeGeometry(0.18, 1.0, 6);
    this.thrustGeo.rotateX(Math.PI * 0.5);
    this.ringGeo = new THREE.RingGeometry(0.76, 1.0, 28);
    this.crossBarGeo = new THREE.BoxGeometry(0.9, 0.08, 0.12);
    this.arrowShaftGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.62, 6);
    this.arrowShaftGeo.rotateX(Math.PI * 0.5);
    this.arrowTipGeo = new THREE.ConeGeometry(0.075, 0.18, 6);
    this.arrowTipGeo.rotateX(Math.PI * 0.5);

    this.arrowShaftMat = new THREE.MeshBasicMaterial({ color: 0xe5dec9 });
    this.arrowTipMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    this.arrowTrailMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });

    // 1. Pooled weapon trails, arrows & shockwaves
    for (let i = 0; i < TRAIL_POOL_SIZE; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const arcMat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const arcMesh = new THREE.Mesh(this.arcGeo, arcMat);
      arcMesh.rotation.x = -Math.PI * 0.5;
      arcMesh.rotation.z = -Math.PI * 0.5; // center arc toward +Z
      arcMesh.visible = false;
      arcMesh.renderOrder = 8;

      const thrustMat = new THREE.MeshBasicMaterial({
        color: 0xf8fafc,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      const thrustMesh = new THREE.Mesh(this.thrustGeo, thrustMat);
      thrustMesh.visible = false;
      thrustMesh.renderOrder = 8;

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
      ringMesh.rotation.x = -Math.PI * 0.5;
      ringMesh.visible = false;
      ringMesh.renderOrder = 7;

      const crossMat = new THREE.MeshBasicMaterial({
        color: 0xdc2626,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      const crossGroup = new THREE.Group();
      const barA = new THREE.Mesh(this.crossBarGeo, crossMat);
      barA.rotation.y = Math.PI * 0.25;
      const barB = new THREE.Mesh(this.crossBarGeo, crossMat);
      barB.rotation.y = -Math.PI * 0.25;
      crossGroup.add(barA, barB);
      crossGroup.visible = false;
      crossGroup.renderOrder = 9;

      const arrowGroup = new THREE.Group();
      const shaft = new THREE.Mesh(this.arrowShaftGeo, this.arrowShaftMat);
      const tip = new THREE.Mesh(this.arrowTipGeo, this.arrowTipMat);
      tip.position.set(0, 0, 0.36);
      const streak = new THREE.Mesh(this.arrowShaftGeo, this.arrowTrailMat);
      streak.scale.set(0.85, 0.85, 1.35);
      streak.position.set(0, 0, -0.35);
      arrowGroup.add(streak, shaft, tip);
      arrowGroup.visible = false;

      root.add(arcMesh, thrustMesh, ringMesh, crossGroup, arrowGroup);
      this.group.add(root);

      this.trails.push({
        root,
        arcMesh,
        arcMat,
        thrustMesh,
        thrustMat,
        ringMesh,
        ringMat,
        crossGroup,
        crossMat,
        arrowGroup,
        active: false,
        elapsed: 0,
        duration: ATTACK_VFX_DURATION,
        kind: 'static',
        startX: 0,
        startZ: 0,
        endX: 0,
        endZ: 0,
        baseScale: 1,
      });
    }

    // 2. Single InstancedMesh for all 3D particles
    this.particleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    this.particleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(
      this.particleGeo,
      this.particleMat,
      PARTICLE_POOL_SIZE
    );
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    this.scratchScale.set(0, 0, 0);
    this.scratchMatrix.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
    this.scratchColor.setHex(0xffffff);
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particleMesh.setMatrixAt(i, this.scratchMatrix);
      this.particleMesh.setColorAt(i, this.scratchColor);
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        drag: 5,
        elapsed: 0,
        duration: 0.3,
        startScale: 1,
        endScale: 0.1,
        color: 0xffffff,
      });
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.particleMesh);

    // 3. Pooled floating damage sprites
    for (let i = 0; i < DAMAGE_TEXT_POOL_SIZE; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 48;
      const ctx = canvas.getContext('2d');
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 30;
      this.group.add(sprite);

      this.damageTexts.push({
        sprite,
        canvas,
        ctx,
        texture,
        material,
        active: false,
        kind: 'normal',
        startX: 0,
        startY: 0,
        startZ: 0,
        driftX: 0,
        elapsed: 0,
        duration: DAMAGE_TEXT_DURATION,
      });
    }

    // 4. Pooled camp delivery sprites
    for (let i = 0; i < DELIVERY_TEXT_POOL_SIZE; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 52;
      const ctx = canvas.getContext('2d');
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.scale.set(4.4, 0.72, 1);
      sprite.visible = false;
      sprite.renderOrder = 32;
      this.group.add(sprite);

      this.deliveryTexts.push({
        sprite,
        canvas,
        ctx,
        texture,
        material,
        active: false,
        startY: 2.0,
        elapsed: 0,
        duration: FLOATING_TEXT_DURATION,
      });
    }

    // 4b. Pooled hero-anchored stat gain popups
    for (let i = 0; i < STAT_GAIN_POOL_SIZE; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 420;
      canvas.height = 96;
      const ctx = canvas.getContext('2d');
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.center.set(0, 0.5);
      sprite.scale.set(4.2, 0.96, 1);
      sprite.visible = false;
      sprite.renderOrder = 33;
      this.group.add(sprite);

      this.statGainPopups.push({
        sprite,
        canvas,
        ctx,
        texture,
        material,
        active: false,
        baseY: STAT_GAIN_BASE_Y,
        elapsed: 0,
      });
    }

    // 5. Pooled flying 3D loot meshes
    for (let i = 0; i < FLYING_LOOT_POOL_SIZE; i++) {
      const root = new THREE.Group();
      const leather = assets.createLootMesh('leather');
      const iron = assets.createLootMesh('iron');
      const gold = assets.createLootMesh('gold');
      leather.visible = false;
      iron.visible = false;
      gold.visible = false;
      root.add(leather, iron, gold);
      root.visible = false;
      this.group.add(root);

      this.flyingLoots.push({
        root,
        leather,
        iron,
        gold,
        active: false,
        fromX: 0,
        fromZ: 0,
        elapsed: 0,
        duration: LOOT_FLY_DURATION,
      });
    }
  }

  private nextRand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  public setLowQuality(low: boolean): void {
    this.lowQuality = low;
  }

  private scaledCount(baseCount: number): number {
    if (!this.lowQuality) {
      return baseCount;
    }
    return Math.max(1, Math.ceil(baseCount * 0.45));
  }

  private resetTrailMeshes(slot: TrailSlot): void {
    slot.arcMesh.visible = false;
    slot.thrustMesh.visible = false;
    slot.ringMesh.visible = false;
    slot.crossGroup.visible = false;
    slot.arrowGroup.visible = false;
    slot.root.rotation.set(0, 0, 0);
    slot.root.scale.setScalar(1);
  }

  private acquireTrail(): TrailSlot {
    for (let i = 0; i < this.trails.length; i++) {
      if (!this.trails[i].active) {
        return this.trails[i];
      }
    }
    let oldest = this.trails[0];
    for (let i = 1; i < this.trails.length; i++) {
      if (this.trails[i].elapsed > oldest.elapsed) {
        oldest = this.trails[i];
      }
    }
    return oldest;
  }

  private acquireParticle(): ParticleSlot {
    for (let i = 0; i < this.particles.length; i++) {
      if (!this.particles[i].active) {
        return this.particles[i];
      }
    }
    let oldest = this.particles[0];
    for (let i = 1; i < this.particles.length; i++) {
      if (this.particles[i].elapsed > oldest.elapsed) {
        oldest = this.particles[i];
      }
    }
    return oldest;
  }

  private acquireDamageText(): DamageTextSlot {
    for (let i = 0; i < this.damageTexts.length; i++) {
      if (!this.damageTexts[i].active) {
        return this.damageTexts[i];
      }
    }
    let oldestBleed: DamageTextSlot | null = null;
    let oldestAny = this.damageTexts[0];
    for (let i = 1; i < this.damageTexts.length; i++) {
      const slot = this.damageTexts[i];
      if (slot.elapsed > oldestAny.elapsed) {
        oldestAny = slot;
      }
      if (
        slot.kind === 'bleed' &&
        (oldestBleed === null || slot.elapsed > oldestBleed.elapsed)
      ) {
        oldestBleed = slot;
      }
    }
    return oldestBleed ?? oldestAny;
  }

  private acquireDeliveryText(): DeliveryTextSlot {
    for (let i = 0; i < this.deliveryTexts.length; i++) {
      if (!this.deliveryTexts[i].active) {
        return this.deliveryTexts[i];
      }
    }
    let oldest = this.deliveryTexts[0];
    for (let i = 1; i < this.deliveryTexts.length; i++) {
      if (this.deliveryTexts[i].elapsed > oldest.elapsed) {
        oldest = this.deliveryTexts[i];
      }
    }
    return oldest;
  }

  private acquireFlyingLoot(): FlyingLootSlot {
    for (let i = 0; i < this.flyingLoots.length; i++) {
      if (!this.flyingLoots[i].active) {
        return this.flyingLoots[i];
      }
    }
    let oldest = this.flyingLoots[0];
    for (let i = 1; i < this.flyingLoots.length; i++) {
      if (this.flyingLoots[i].elapsed > oldest.elapsed) {
        oldest = this.flyingLoots[i];
      }
    }
    return oldest;
  }

  private spawnBurst(
    wx: number,
    wy: number,
    wz: number,
    count: number,
    speedMin: number,
    speedMax: number,
    colorA: number,
    colorB: number,
    durMin: number,
    durMax: number,
    startScale = 1,
    vyBoost = 2.8
  ): void {
    const actualCount = this.scaledCount(count);
    for (let i = 0; i < actualCount; i++) {
      const slot = this.acquireParticle();
      const angle = this.nextRand() * Math.PI * 2;
      const spd = speedMin + this.nextRand() * (speedMax - speedMin);
      slot.active = true;
      slot.x = wx;
      slot.y = wy;
      slot.z = wz;
      slot.vx = Math.cos(angle) * spd;
      slot.vz = Math.sin(angle) * spd;
      slot.vy = vyBoost * (0.5 + this.nextRand() * 0.8);
      slot.drag = 4.2;
      slot.elapsed = 0;
      slot.duration = durMin + this.nextRand() * (durMax - durMin);
      slot.startScale = startScale * (0.75 + this.nextRand() * 0.55);
      slot.endScale = 0.08;
      slot.color = i % 2 === 0 ? colorA : colorB;
    }
  }

  private spawnShockRingWorld(
    wx: number,
    wz: number,
    radiusMeters: number,
    color: number,
    duration: number,
    y = 0.09
  ): void {
    const slot = this.acquireTrail();
    this.resetTrailMeshes(slot);
    slot.ringMesh.visible = true;
    slot.ringMat.color.setHex(color);
    slot.ringMat.opacity = 0.92;
    slot.root.position.set(wx, y, wz);
    slot.baseScale = radiusMeters;
    slot.root.scale.setScalar(radiusMeters * 0.35);
    slot.root.visible = true;
    slot.kind = 'ring';
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = duration;
  }

  public spawnWeaponAttack(
    event: WeaponAttackEvent,
    targetCoreX: number,
    targetCoreY: number
  ): void {
    const weapon = WEAPONS[event.weaponId];
    const ox = toWorldX(event.originX);
    const oz = toWorldZ(event.originY);
    const tx = toWorldX(targetCoreX);
    const tz = toWorldZ(targetCoreY);
    const yaw = coreAngleToWorldYaw(event.angle);

    const slot = this.acquireTrail();
    this.resetTrailMeshes(slot);

    if (event.weaponId === 'short_bow') {
      slot.arrowGroup.visible = true;
      slot.root.position.set(ox, 0.85, oz);
      slot.root.rotation.y = yaw;
      slot.root.visible = true;
      slot.kind = 'arrow';
      slot.startX = ox;
      slot.startZ = oz;
      slot.endX = tx;
      slot.endZ = tz;
      slot.baseScale = 1;
      slot.active = true;
      slot.elapsed = 0;
      slot.duration = ARROW_VFX_DURATION;
      return;
    }

    if (event.weaponId === 'hunting_knife' || event.weaponId === 'hunting_spear') {
      const isSpear = event.weaponId === 'hunting_spear';
      const len = toWorldSize(weapon.range * (isSpear ? 0.98 : 0.78));
      slot.thrustMesh.visible = true;
      slot.thrustMat.color.setHex(isSpear ? 0xe2e8f0 : 0xf8fafc);
      slot.thrustMat.opacity = 0.9;
      slot.thrustMesh.scale.set(isSpear ? 1.15 : 0.75, 0.55, len);
      slot.thrustMesh.position.set(0, 0, len * 0.5 + 0.25);

      slot.root.position.set(ox, 0.78, oz);
      slot.root.rotation.y = yaw;
      slot.root.visible = true;
      slot.kind = 'static';
      slot.baseScale = 1;
      slot.active = true;
      slot.elapsed = 0;
      slot.duration = ATTACK_VFX_DURATION;

      this.spawnBurst(tx, 0.75, tz, isSpear ? 5 : 3, 1.5, 3.2, 0xf8fafc, 0xcbd5e1, 0.14, 0.24, 0.8, 2.0);
      return;
    }

    // Arc slashes: hand_axe, iron_mace, heavy_axe
    const isHeavy = event.weaponId === 'heavy_axe';
    const isMace = event.weaponId === 'iron_mace';
    const arcRadius = toWorldSize(weapon.range * 0.72);
    slot.arcMesh.visible = true;
    slot.arcMat.color.setHex(isHeavy ? 0xf59e0b : isMace ? 0xf97316 : 0xfef3c7);
    slot.arcMat.opacity = 0.88;
    slot.arcMesh.position.set(0, 0, 0);
    slot.root.position.set(ox, 0.72, oz);
    slot.root.rotation.y = yaw;
    slot.baseScale = arcRadius;
    slot.root.scale.setScalar(arcRadius);
    slot.root.visible = true;
    slot.kind = 'static';
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = isHeavy ? ATTACK_VFX_DURATION + 0.08 : ATTACK_VFX_DURATION;

    if (isMace) {
      this.spawnShockRingWorld(tx, tz, 0.72, 0xf97316, 0.24);
      this.spawnBurst(tx, 0.6, tz, 6, 1.8, 3.8, 0xfacc15, 0xf97316, 0.18, 0.32, 1.0, 2.6);
    } else if (isHeavy) {
      this.spawnShockRingWorld(tx, tz, 0.85, 0xb91c1c, 0.28);
      this.spawnBurst(tx, 0.5, tz, 8, 1.6, 3.6, 0x8c6d4f, 0xf59e0b, 0.22, 0.42, 1.15, 3.1);
    } else {
      this.spawnBurst(tx, 0.65, tz, 4, 1.4, 2.9, 0xfef3c7, 0xf59e0b, 0.14, 0.26, 0.85, 2.2);
    }
  }

  public spawnCompanionAttack(event: CompanionAttackEvent): void {
    const wx = toWorldX(event.x);
    const wz = toWorldZ(event.y);

    if (event.effect === 'taunt') {
      this.spawnShockRingWorld(wx, wz, 0.62, 0xa62c2b, COMPANION_VFX_DURATION, 0.1);
      return;
    }

    const slot = this.acquireTrail();
    this.resetTrailMeshes(slot);
    slot.crossGroup.visible = true;
    slot.crossMat.color.setHex(event.effect === 'bleed' ? 0xdc2626 : 0xfacc15);
    slot.crossMat.opacity = 0.94;
    slot.root.position.set(wx, 0.75, wz);
    slot.root.visible = true;
    slot.baseScale = 1;
    slot.kind = 'static';
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = COMPANION_VFX_DURATION;
  }

  public spawnBossSlam(event: BossSlamEvent): void {
    const wx = toWorldX(event.x);
    const wz = toWorldZ(event.y);
    const r = toWorldSize(event.radius);

    const slot = this.acquireTrail();
    this.resetTrailMeshes(slot);
    slot.ringMesh.visible = true;
    slot.ringMat.color.setHex(0xef4444);
    slot.ringMat.opacity = 0.95;
    slot.root.position.set(wx, 0.11, wz);
    slot.baseScale = r;
    slot.root.scale.setScalar(r * 0.45);
    slot.root.visible = true;
    slot.kind = 'shockwave';
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = BOSS_SLAM_VFX_DURATION;

    this.spawnBurst(wx, 0.35, wz, 14, 2.2, 5.2, 0x8c6d4f, 0xf59e0b, 0.28, 0.5, 1.3, 4.2);
  }

  public spawnHitParticles(coreX: number, coreY: number, emphasized: boolean): void {
    const wx = toWorldX(coreX);
    const wz = toWorldZ(coreY);
    if (emphasized) {
      this.spawnBurst(wx, 0.75, wz, 6, 1.6, 3.6, 0xfacc15, 0xf59e0b, 0.18, 0.32, 1.0, 2.6);
    } else {
      this.spawnBurst(wx, 0.7, wz, 3, 1.2, 2.4, 0xf8fafc, 0xd6c7b2, 0.14, 0.24, 0.75, 2.0);
    }
  }

  public spawnDeathBurst(coreX: number, coreY: number, isBoss: boolean): void {
    const wx = toWorldX(coreX);
    const wz = toWorldZ(coreY);
    if (isBoss) {
      this.spawnShockRingWorld(wx, wz, 1.8, 0xf59e0b, 0.42);
      this.spawnBurst(wx, 1.15, wz, 20, 1.8, 5.0, 0x8c6d4f, 0xdc2626, 0.32, 0.58, 1.4, 4.0);
    } else {
      this.spawnBurst(wx, 0.85, wz, 10, 1.2, 3.2, 0x8c6d4f, 0xd6c7b2, 0.24, 0.42, 1.0, 2.9);
    }
  }

  public spawnLeaderDeathBurst(coreX: number, coreY: number): void {
    const wx = toWorldX(coreX);
    const wz = toWorldZ(coreY);
    this.spawnShockRingWorld(wx, wz, 1.15, 0xef4444, 0.44);
    this.spawnBurst(wx, 0.6, wz, 14, 1.4, 3.6, 0x8c6d4f, 0xdc2626, 0.28, 0.56, 1.2, 3.4);
  }

  public spawnLeaderRespawnBurst(coreX: number, coreY: number): void {
    const wx = toWorldX(coreX);
    const wz = toWorldZ(coreY);
    this.spawnShockRingWorld(wx, wz, 1.3, 0xf59e0b, 0.5);
    this.spawnBurst(wx, 0.6, wz, 14, 1.0, 3.0, 0xfef3c7, 0xf59e0b, 0.28, 0.5, 1.0, 3.6);
  }

  public spawnEnemyRespawnBurst(coreX: number, coreY: number, isBoss: boolean): void {
    const wx = toWorldX(coreX);
    const wz = toWorldZ(coreY);
    if (isBoss) {
      this.spawnShockRingWorld(wx, wz, 1.8, 0xef4444, 0.48);
      this.spawnBurst(wx, 1.1, wz, 16, 1.1, 3.4, 0xfef3c7, 0xef4444, 0.28, 0.52, 1.1, 3.4);
    } else {
      this.spawnShockRingWorld(wx, wz, 1.15, 0xf59e0b, 0.36);
      this.spawnBurst(wx, 0.8, wz, 8, 0.9, 2.4, 0xfef3c7, 0xf59e0b, 0.22, 0.4, 0.9, 2.4);
    }
  }

  public spawnDamageNumber(
    coreX: number,
    coreY: number,
    amount: number,
    kind: DamageTextKind,
    driftBiasX = 0
  ): void {
    const slot = this.acquireDamageText();
    const ctx = slot.ctx;
    if (!ctx) {
      return;
    }

    const rounded = Math.max(1, Math.round(amount));
    const text =
      kind === 'leader_damage'
        ? `-${rounded}`
        : kind === 'synergy'
          ? `${rounded}!`
          : `${rounded}`;

    const fill =
      kind === 'leader_damage'
        ? '#ff4d4d'
        : kind === 'synergy'
          ? '#a3e635'
          : kind === 'heavy'
            ? '#86efac'
            : kind === 'bleed'
              ? '#22c55e'
              : '#4ade80';
    const stroke =
      kind === 'leader_damage' ? '#2a0808' : '#091f12';
    const fontSize =
      kind === 'synergy'
        ? 30
        : kind === 'heavy'
          ? 28
          : kind === 'leader_damage'
            ? 26
            : kind === 'bleed'
              ? 20
              : 24;

    ctx.clearRect(0, 0, slot.canvas.width, slot.canvas.height);
    ctx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = stroke;
    ctx.strokeText(text, slot.canvas.width * 0.5, slot.canvas.height * 0.5);
    ctx.fillStyle = fill;
    ctx.fillText(text, slot.canvas.width * 0.5, slot.canvas.height * 0.5);
    slot.texture.needsUpdate = true;

    const scatter = driftBiasX !== 0 ? 0.16 : 0.36;
    slot.kind = kind;
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = kind === 'bleed' ? BLEED_TEXT_DURATION : DAMAGE_TEXT_DURATION;
    slot.startX = toWorldX(coreX) + (this.nextRand() - 0.5) * scatter;
    slot.startY = 1.6 + (this.nextRand() - 0.5) * 0.25;
    slot.startZ = toWorldZ(coreY);
    slot.driftX =
      driftBiasX !== 0
        ? toWorldSize(driftBiasX) + (this.nextRand() - 0.5) * 0.16
        : (this.nextRand() - 0.5) * 0.4;

    slot.sprite.position.set(slot.startX, slot.startY, slot.startZ);
    const scaleBase = kind === 'synergy' ? 1.55 : kind === 'heavy' || kind === 'leader_damage' ? 1.42 : kind === 'bleed' ? 1.05 : 1.25;
    slot.sprite.scale.set(scaleBase * 1.15, scaleBase * 0.44, 1);
    slot.material.opacity = 1;
    slot.sprite.visible = true;
  }

  public spawnFlyingLoot(event: LootCollectedEvent): void {
    const slot = this.acquireFlyingLoot();
    const type: ResourceType = event.resourceType;
    slot.leather.visible = type === 'leather';
    slot.iron.visible = type === 'iron';
    slot.gold.visible = type === 'gold';
    slot.fromX = toWorldX(event.fromX);
    slot.fromZ = toWorldZ(event.fromY);
    slot.elapsed = 0;
    slot.duration = LOOT_FLY_DURATION;
    slot.active = true;
    slot.root.position.set(slot.fromX, 0.25, slot.fromZ);
    slot.root.scale.setScalar(1);
    slot.root.visible = true;
  }

  public spawnCampDeliveryText(
    coreX: number,
    coreY: number,
    event: CampDeliveredEvent
  ): void {
    this.deliveryParts.length = 0;
    if (event.delivered.leather > 0) {
      this.deliveryParts.push(`+${event.delivered.leather} Deri`);
    }
    if (event.delivered.iron > 0) {
      this.deliveryParts.push(`+${event.delivered.iron} Demir`);
    }
    if (event.delivered.gold > 0) {
      this.deliveryParts.push(`+${event.delivered.gold} Altın`);
    }
    if (this.deliveryParts.length === 0) {
      return;
    }

    const slot = this.acquireDeliveryText();
    const ctx = slot.ctx;
    if (!ctx) {
      return;
    }

    const label = this.deliveryParts.join(' / ');
    ctx.clearRect(0, 0, slot.canvas.width, slot.canvas.height);
    ctx.font = '800 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#1b1915';
    ctx.strokeText(label, slot.canvas.width * 0.5, slot.canvas.height * 0.5);
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(label, slot.canvas.width * 0.5, slot.canvas.height * 0.5);
    slot.texture.needsUpdate = true;

    slot.startY = 2.2;
    slot.elapsed = 0;
    slot.duration = FLOATING_TEXT_DURATION;
    slot.active = true;
    slot.sprite.position.set(toWorldX(coreX), slot.startY, toWorldZ(coreY));
    slot.material.opacity = 1;
    slot.sprite.visible = true;
  }

  private acquireStatGainPopup(): StatGainPopupSlot {
    for (let i = 0; i < this.statGainPopups.length; i++) {
      if (!this.statGainPopups[i].active) {
        return this.statGainPopups[i];
      }
    }
    let oldest = this.statGainPopups[0];
    for (let i = 1; i < this.statGainPopups.length; i++) {
      if (this.statGainPopups[i].elapsed > oldest.elapsed) {
        oldest = this.statGainPopups[i];
      }
    }
    return oldest;
  }

  public spawnStatGainText(
    leaderCoreX: number,
    leaderCoreY: number,
    stat: LeaderBonusStatType,
    amount: number
  ): void {
    // Bump active popups upward so rapid gains stack cleanly beside the hero
    for (let i = 0; i < this.statGainPopups.length; i++) {
      const existing = this.statGainPopups[i];
      if (existing.active) {
        existing.baseY += STAT_GAIN_STACK_STEP_Y;
      }
    }

    const slot = this.acquireStatGainPopup();
    slot.active = true;
    slot.elapsed = 0;
    slot.baseY = STAT_GAIN_BASE_Y;
    slot.sprite.position.set(
      toWorldX(leaderCoreX) + STAT_GAIN_OFFSET_X,
      slot.baseY - STAT_GAIN_SLIDE_IN_Y,
      toWorldZ(leaderCoreY)
    );
    slot.material.opacity = 0;
    slot.sprite.visible = true;

    const ctx = slot.ctx;
    if (!ctx) {
      return;
    }

    const amountText = formatStatRewardAmount(amount);
    const statName =
      stat === 'hp'
        ? 'Dayanıklılık'
        : stat === 'regen'
          ? 'Yenilenme'
          : 'Hız';
    const fill =
      stat === 'hp' ? '#ffe4e6' : stat === 'regen' ? '#dcfce7' : '#fef9c3';

    ctx.clearRect(0, 0, slot.canvas.width, slot.canvas.height);

    // Enlarged outlined stat icon centered at (38, 48) — no background box
    ctx.save();
    ctx.translate(38, 48);
    ctx.scale(1.6, 1.6);
    if (stat === 'hp' || stat === 'regen') {
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.bezierCurveTo(-16, 4, -16, -13, -6.5, -13);
      ctx.bezierCurveTo(-1.8, -13, 0, -8.5, 0, -6.5);
      ctx.bezierCurveTo(0, -8.5, 1.8, -13, 6.5, -13);
      ctx.bezierCurveTo(16, -13, 16, 4, 0, 14);
      ctx.closePath();
      ctx.fillStyle = stat === 'hp' ? '#ef4444' : '#22c55e';
      ctx.fill();
      ctx.lineWidth = 3.2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0d0d0d';
      ctx.stroke();

      if (stat === 'hp') {
        ctx.beginPath();
        ctx.arc(-5.5, -5.5, 2.3, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 228, 230, 0.8)';
        ctx.fill();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-2.2, -6.8, 4.4, 12.6);
        ctx.fillRect(-6.3, -2.7, 12.6, 4.4);
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(2.5, -15);
      ctx.lineTo(-11, 2);
      ctx.lineTo(-1, 2);
      ctx.lineTo(-3.5, 15);
      ctx.lineTo(11, -3);
      ctx.lineTo(1, -3);
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 3.2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0d0d0d';
      ctx.stroke();
    }
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = '#0d0d0d';
    ctx.fillStyle = fill;

    ctx.font = "900 40px 'Trebuchet MS', 'Segoe UI', Roboto, sans-serif";
    ctx.lineWidth = 7.5;
    ctx.strokeText(amountText, 76, 49);
    ctx.fillText(amountText, 76, 49);

    const amountWidth = ctx.measureText(amountText).width;
    ctx.font = "900 32px 'Trebuchet MS', 'Segoe UI', Roboto, sans-serif";
    ctx.lineWidth = 6.5;
    ctx.strokeText(statName, 76 + amountWidth + 10, 50);
    ctx.fillText(statName, 76 + amountWidth + 10, 50);
    slot.texture.needsUpdate = true;
  }

  public update(dt: number, leaderCoreX: number, leaderCoreY: number): void {
    const leaderX = toWorldX(leaderCoreX);
    const leaderZ = toWorldZ(leaderCoreY);

    // 1. Trails, arrows & shockwaves
    for (let i = 0; i < this.trails.length; i++) {
      const slot = this.trails[i];
      if (!slot.active) {
        continue;
      }

      slot.elapsed += dt;
      if (slot.elapsed >= slot.duration) {
        const wasArrow = slot.kind === 'arrow';
        const endX = slot.endX;
        const endZ = slot.endZ;
        slot.active = false;
        slot.root.visible = false;
        if (wasArrow) {
          this.spawnShockRingWorld(endX, endZ, 0.36, 0x7dd3fc, 0.16);
          this.spawnBurst(endX, 0.65, endZ, 3, 0.8, 1.8, 0xd6c7b2, 0x7dd3fc, 0.14, 0.24, 0.7, 1.6);
        }
        continue;
      }

      const progress = slot.elapsed / slot.duration;
      if (slot.kind === 'arrow') {
        slot.root.position.set(
          slot.startX + (slot.endX - slot.startX) * progress,
          0.85,
          slot.startZ + (slot.endZ - slot.startZ) * progress
        );
      } else if (slot.kind === 'shockwave') {
        slot.ringMat.opacity = 1 - progress;
        slot.root.scale.setScalar(slot.baseScale * (0.45 + easeOutQuad(progress) * 0.68));
      } else if (slot.kind === 'ring') {
        slot.ringMat.opacity = 1 - progress;
        slot.root.scale.setScalar(slot.baseScale * (0.35 + easeOutCubic(progress) * 0.95));
      } else {
        const alpha = 1 - progress;
        slot.arcMat.opacity = alpha * 0.88;
        slot.thrustMat.opacity = alpha * 0.95;
        slot.crossMat.opacity = alpha * 0.94;
        slot.root.scale.setScalar(slot.baseScale * (1 + progress * 0.12));
      }
    }

    // 2. Instanced 3D particles
    let anyParticleDirty = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) {
        continue;
      }
      anyParticleDirty = true;
      p.elapsed += dt;
      if (p.elapsed >= p.duration) {
        p.active = false;
        this.scratchPos.set(0, -10, 0);
        this.scratchScale.set(0, 0, 0);
        this.scratchMatrix.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
        this.particleMesh.setMatrixAt(i, this.scratchMatrix);
        continue;
      }

      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vz *= damping;
      p.vy -= GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.05) {
        p.y = 0.05;
        p.vy = -p.vy * 0.25;
      }

      const progress = p.elapsed / p.duration;
      const sc = p.startScale + (p.endScale - p.startScale) * progress;
      this.scratchPos.set(p.x, p.y, p.z);
      this.scratchScale.set(sc, sc, sc);
      this.scratchMatrix.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
      this.particleMesh.setMatrixAt(i, this.scratchMatrix);
      this.scratchColor.setHex(p.color);
      this.particleMesh.setColorAt(i, this.scratchColor);
    }
    if (anyParticleDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }

    // 3. Damage sprites
    for (let i = 0; i < this.damageTexts.length; i++) {
      const item = this.damageTexts[i];
      if (!item.active) {
        continue;
      }
      item.elapsed += dt;
      if (item.elapsed >= item.duration) {
        item.active = false;
        item.sprite.visible = false;
        continue;
      }
      const progress = item.elapsed / item.duration;
      const lift = item.kind === 'bleed' ? 0.65 : item.kind === 'normal' ? 0.95 : 1.25;
      item.sprite.position.set(
        item.startX + item.driftX * progress,
        item.startY + easeOutCubic(progress) * lift,
        item.startZ
      );
      item.material.opacity = progress < 0.6 ? 1 : 1 - (progress - 0.6) / 0.4;
    }

    // 4. Camp delivery sprites
    for (let i = 0; i < this.deliveryTexts.length; i++) {
      const item = this.deliveryTexts[i];
      if (!item.active) {
        continue;
      }
      item.elapsed += dt;
      if (item.elapsed >= item.duration) {
        item.active = false;
        item.sprite.visible = false;
        continue;
      }
      const progress = item.elapsed / item.duration;
      item.sprite.position.y = item.startY + easeOutQuad(progress) * 1.45;
      item.material.opacity = progress < 0.65 ? 1 : 1 - (progress - 0.65) / 0.35;
    }

    // 5. Flying 3D loot arcs
    for (let i = 0; i < this.flyingLoots.length; i++) {
      const item = this.flyingLoots[i];
      if (!item.active) {
        continue;
      }
      item.elapsed += dt;
      if (item.elapsed >= item.duration) {
        item.active = false;
        item.root.visible = false;
        continue;
      }
      const t = easeOutQuad(item.elapsed / item.duration);
      const x = item.fromX + (leaderX - item.fromX) * t;
      const z = item.fromZ + (leaderZ - item.fromZ) * t;
      const y = 0.25 + 0.6 * t + Math.sin(t * Math.PI) * LOOT_ARC_HEIGHT;
      item.root.position.set(x, y, z);
      item.root.rotation.y += dt * 7;
      item.root.scale.setScalar(1 - t * 0.35);
    }

    // 6. Hero-anchored stat gain popups (slide-up fade-in -> hold 1.5s -> slide-up fade-out)
    for (let i = 0; i < this.statGainPopups.length; i++) {
      const item = this.statGainPopups[i];
      if (!item.active) {
        continue;
      }
      item.elapsed += dt;
      if (item.elapsed >= STAT_GAIN_TOTAL_DURATION) {
        item.active = false;
        item.sprite.visible = false;
        continue;
      }

      let opacity = 1;
      let yOffset = 0;
      if (item.elapsed < STAT_GAIN_IN_DURATION) {
        const t = easeOutCubic(item.elapsed / STAT_GAIN_IN_DURATION);
        opacity = t;
        yOffset = -STAT_GAIN_SLIDE_IN_Y * (1 - t);
      } else if (item.elapsed >= STAT_GAIN_HOLD_END) {
        const t = easeOutQuad(
          (item.elapsed - STAT_GAIN_HOLD_END) / STAT_GAIN_OUT_DURATION
        );
        opacity = 1 - t;
        yOffset = STAT_GAIN_SLIDE_OUT_Y * t;
      }

      item.sprite.position.set(
        leaderX + STAT_GAIN_OFFSET_X,
        item.baseY + yOffset,
        leaderZ
      );
      item.material.opacity = opacity;
    }
  }

  public dispose(): void {
    this.arcGeo.dispose();
    this.thrustGeo.dispose();
    this.ringGeo.dispose();
    this.crossBarGeo.dispose();
    this.arrowShaftGeo.dispose();
    this.arrowTipGeo.dispose();
    this.arrowShaftMat.dispose();
    this.arrowTipMat.dispose();
    this.arrowTrailMat.dispose();
    this.particleGeo.dispose();
    this.particleMat.dispose();

    for (let i = 0; i < this.trails.length; i++) {
      this.trails[i].arcMat.dispose();
      this.trails[i].thrustMat.dispose();
      this.trails[i].ringMat.dispose();
      this.trails[i].crossMat.dispose();
    }
    for (let i = 0; i < this.damageTexts.length; i++) {
      this.damageTexts[i].texture.dispose();
      this.damageTexts[i].material.dispose();
    }
    for (let i = 0; i < this.deliveryTexts.length; i++) {
      this.deliveryTexts[i].texture.dispose();
      this.deliveryTexts[i].material.dispose();
    }
    for (let i = 0; i < this.statGainPopups.length; i++) {
      this.statGainPopups[i].texture.dispose();
      this.statGainPopups[i].material.dispose();
    }

    this.trails.length = 0;
    this.particles.length = 0;
    this.damageTexts.length = 0;
    this.deliveryTexts.length = 0;
    this.statGainPopups.length = 0;
    this.flyingLoots.length = 0;
  }
}
