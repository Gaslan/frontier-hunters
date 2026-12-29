import { Container, Graphics, Text, TextStyle } from 'pixi.js';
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
  LootCollectedEvent,
  ResourceType,
  WeaponAttackEvent,
} from '../core/types';
import { createLootGraphic } from './AssetRegistry';

const TRAIL_POOL_SIZE = 44;
const PARTICLE_POOL_SIZE = 72;
const DAMAGE_TEXT_POOL_SIZE = 24;
const DELIVERY_TEXT_POOL_SIZE = 6;
const FLYING_LOOT_POOL_SIZE = 24;

const LOOT_ARC_HEIGHT = 38;
const DAMAGE_TEXT_DURATION = 0.72;
const BLEED_TEXT_DURATION = 0.58;

// Weapon & companion VFX palette
const KNIFE_VFX_GLOW = 0xcbd5e1;
const KNIFE_VFX_CORE = 0xf8fafc;
const AXE_VFX_SILVER = 0xe2e8f0;
const AXE_VFX_AMBER = 0xf59e0b;
const AXE_VFX_CORE = 0xfef3c7;
const ARROW_SHAFT_COLOR = 0xe5dec9;
const ARROW_FLETCH_COLOR = 0xa62c2b;
const ARROW_FROST_COLOR = 0x7dd3fc;
const SPEAR_VFX_GLOW = 0xcbd5e1;
const SPEAR_VFX_CORE = 0xf8fafc;
const MACE_VFX_OUTER = 0xf97316;
const MACE_VFX_INNER = 0xfacc15;
const HEAVY_AXE_CRIMSON = 0xb91c1c;
const HEAVY_AXE_AMBER = 0xf59e0b;
const HEAVY_AXE_CORE = 0xfef3c7;
const DUST_BROWN = 0x8c6d4f;
const DUST_LIGHT = 0xd6c7b2;

const TAUNT_VFX_OUTER = 0xa62c2b;
const TAUNT_VFX_INNER = 0xf59e0b;
const BLEED_VFX_COLOR = 0xdc2626;
const BLEED_VFX_CORE = 0xfca5a5;
const STUN_VFX_COLOR = 0xfacc15;
const STUN_VFX_CORE = 0xfef9c3;
const SLAM_VFX_OUTER = 0xef4444;
const SLAM_VFX_INNER = 0xf59e0b;

const DAMAGE_NORMAL_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 14,
  fontWeight: '800',
  fill: 0x4ade80,
  stroke: { color: 0x091f12, width: 3.2 },
});

const DAMAGE_HEAVY_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 17,
  fontWeight: '900',
  fill: 0x86efac,
  stroke: { color: 0x071d10, width: 3.6 },
});

const DAMAGE_SYNERGY_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 18,
  fontWeight: '900',
  fill: 0xa3e635,
  stroke: { color: 0x0d2108, width: 3.8 },
});

const DAMAGE_BLEED_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 11,
  fontWeight: '800',
  fill: 0x22c55e,
  stroke: { color: 0x091f12, width: 2.6 },
});

const DAMAGE_LEADER_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 15,
  fontWeight: '900',
  fill: 0xff4d4d,
  stroke: { color: 0x2a0808, width: 3.5 },
});

const DELIVERY_TEXT_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 15,
  fontWeight: '700',
  fill: 0xfef3c7,
  stroke: { color: 0x1b1915, width: 3.5 },
});

export type DamageTextKind =
  | 'normal'
  | 'heavy'
  | 'synergy'
  | 'bleed'
  | 'leader_damage';

interface TrailSlot {
  graphics: Graphics;
  active: boolean;
  elapsed: number;
  duration: number;
  kind: 'static' | 'arrow' | 'shockwave' | 'ring';
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  onCompleteDust: boolean;
}

interface ParticleSlot {
  graphics: Graphics;
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  elapsed: number;
  duration: number;
  startScale: number;
  endScale: number;
}

interface DamageTextSlot {
  text: Text;
  active: boolean;
  kind: DamageTextKind;
  startX: number;
  startY: number;
  driftX: number;
  elapsed: number;
  duration: number;
}

interface DeliveryTextSlot {
  text: Text;
  active: boolean;
  startY: number;
  elapsed: number;
  duration: number;
}

interface FlyingLootSlot {
  container: Container;
  leatherIcon: Container;
  ironIcon: Container;
  goldIcon: Container;
  active: boolean;
  fromX: number;
  fromY: number;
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

export class VfxManager {
  public readonly layer = new Container();

  private readonly trails: TrailSlot[] = [];
  private readonly particles: ParticleSlot[] = [];
  private readonly damageTexts: DamageTextSlot[] = [];
  private readonly deliveryTexts: DeliveryTextSlot[] = [];
  private readonly flyingLoots: FlyingLootSlot[] = [];
  private readonly deliveryParts: string[] = [];

  private lowQuality = false;
  private rngState = 0x5f3759df;

  constructor() {
    for (let i = 0; i < TRAIL_POOL_SIZE; i++) {
      const graphics = new Graphics();
      graphics.visible = false;
      this.layer.addChild(graphics);
      this.trails.push({
        graphics,
        active: false,
        elapsed: 0,
        duration: ATTACK_VFX_DURATION,
        kind: 'static',
        startX: 0,
        startY: 0,
        endX: 0,
        endY: 0,
        onCompleteDust: false,
      });
    }

    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const graphics = new Graphics();
      graphics.visible = false;
      this.layer.addChild(graphics);
      this.particles.push({
        graphics,
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        drag: 5,
        elapsed: 0,
        duration: 0.3,
        startScale: 1,
        endScale: 0.2,
      });
    }

    for (let i = 0; i < DAMAGE_TEXT_POOL_SIZE; i++) {
      const text = new Text({ text: '', style: DAMAGE_NORMAL_STYLE });
      text.anchor.set(0.5, 0.5);
      text.visible = false;
      this.layer.addChild(text);
      this.damageTexts.push({
        text,
        active: false,
        kind: 'normal',
        startX: 0,
        startY: 0,
        driftX: 0,
        elapsed: 0,
        duration: DAMAGE_TEXT_DURATION,
      });
    }

    for (let i = 0; i < DELIVERY_TEXT_POOL_SIZE; i++) {
      const text = new Text({ text: '', style: DELIVERY_TEXT_STYLE });
      text.anchor.set(0.5, 0.5);
      text.visible = false;
      this.layer.addChild(text);
      this.deliveryTexts.push({
        text,
        active: false,
        startY: 0,
        elapsed: 0,
        duration: FLOATING_TEXT_DURATION,
      });
    }

    for (let i = 0; i < FLYING_LOOT_POOL_SIZE; i++) {
      const container = new Container();
      const leatherIcon = createLootGraphic('leather');
      const ironIcon = createLootGraphic('iron');
      const goldIcon = createLootGraphic('gold');
      leatherIcon.visible = false;
      ironIcon.visible = false;
      goldIcon.visible = false;
      container.addChild(leatherIcon, ironIcon, goldIcon);
      container.visible = false;
      this.layer.addChild(container);
      this.flyingLoots.push({
        container,
        leatherIcon,
        ironIcon,
        goldIcon,
        active: false,
        fromX: 0,
        fromY: 0,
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
    // Prefer recycling oldest bleed tick text before heavy/normal hits
    let oldestBleed: DamageTextSlot | null = null;
    let oldestAny = this.damageTexts[0];
    for (let i = 0; i < this.damageTexts.length; i++) {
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

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    radius: number,
    color: number,
    duration: number,
    drag = 5.5,
    startScale = 1,
    endScale = 0.15,
    isSpark = false
  ): void {
    const slot = this.acquireParticle();
    const g = slot.graphics;
    g.clear();
    if (isSpark) {
      g.moveTo(-radius * 1.4, 0)
        .lineTo(radius * 1.4, 0)
        .stroke({ width: Math.max(1.5, radius * 0.7), color, cap: 'round' });
      g.rotation = Math.atan2(vy, vx);
    } else {
      g.circle(0, 0, radius).fill(color);
      g.rotation = 0;
    }
    g.position.set(x, y);
    g.alpha = 1;
    g.scale.set(startScale);
    g.visible = true;

    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.drag = drag;
    slot.elapsed = 0;
    slot.duration = duration;
    slot.startScale = startScale;
    slot.endScale = endScale;
  }

  private spawnShockRing(
    x: number,
    y: number,
    radius: number,
    outerColor: number,
    innerColor: number,
    lineWidth: number,
    duration: number,
    fillAlpha = 0
  ): void {
    const slot = this.acquireTrail();
    const g = slot.graphics;
    g.clear();
    if (fillAlpha > 0) {
      g.circle(0, 0, radius).fill({ color: outerColor, alpha: fillAlpha });
    }
    g.circle(0, 0, radius).stroke({
      width: lineWidth,
      color: outerColor,
      alpha: 0.9,
    });
    g.circle(0, 0, radius * 0.72).stroke({
      width: Math.max(1.6, lineWidth * 0.45),
      color: innerColor,
      alpha: 0.88,
    });
    g.position.set(x, y);
    g.rotation = 0;
    g.alpha = 1;
    g.scale.set(0.35);
    g.visible = true;

    slot.kind = 'ring';
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = duration;
    slot.onCompleteDust = false;
  }

  private spawnRadialBurst(
    x: number,
    y: number,
    count: number,
    speedMin: number,
    speedMax: number,
    radiusMin: number,
    radiusMax: number,
    colorA: number,
    colorB: number,
    durMin: number,
    durMax: number,
    isSpark = false
  ): void {
    const actualCount = this.scaledCount(count);
    for (let i = 0; i < actualCount; i++) {
      const angle = this.nextRand() * Math.PI * 2;
      const speed = speedMin + this.nextRand() * (speedMax - speedMin);
      const radius = radiusMin + this.nextRand() * (radiusMax - radiusMin);
      const dur = durMin + this.nextRand() * (durMax - durMin);
      const color = i % 2 === 0 ? colorA : colorB;
      this.spawnParticle(
        x,
        y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        radius,
        color,
        dur,
        isSpark ? 7 : 4.5,
        1,
        0.15,
        isSpark
      );
    }
  }

  public spawnWeaponAttack(
    event: WeaponAttackEvent,
    targetX: number,
    targetY: number
  ): void {
    const weapon = WEAPONS[event.weaponId];
    const slot = this.acquireTrail();
    const g = slot.graphics;
    g.clear();
    slot.onCompleteDust = false;

    if (event.weaponId === 'short_bow') {
      g.moveTo(-26, 0)
        .lineTo(-2, 0)
        .stroke({ width: 2.4, color: ARROW_FROST_COLOR, alpha: 0.56, cap: 'round' });
      g.moveTo(-14, 0)
        .lineTo(10, 0)
        .stroke({ width: 2.1, color: ARROW_SHAFT_COLOR, alpha: 0.96, cap: 'round' });
      g.poly([16, 0, 7, -3.2, 7, 3.2]).fill({ color: KNIFE_VFX_CORE, alpha: 0.98 });
      g.moveTo(-13, 0)
        .lineTo(-17.5, -3)
        .moveTo(-13, 0)
        .lineTo(-17.5, 3)
        .stroke({ width: 1.5, color: ARROW_FLETCH_COLOR, alpha: 0.95 });

      g.position.set(event.originX, event.originY);
      g.rotation = event.angle;
      g.alpha = 1;
      g.scale.set(1);
      g.visible = true;

      slot.kind = 'arrow';
      slot.startX = event.originX;
      slot.startY = event.originY;
      slot.endX = targetX;
      slot.endY = targetY;
      slot.active = true;
      slot.elapsed = 0;
      slot.duration = ARROW_VFX_DURATION;
      return;
    }

    if (event.weaponId === 'hunting_knife') {
      const startR = 16;
      const endR = weapon.range * 0.78;
      g.moveTo(startR, 0)
        .lineTo(endR, 0)
        .stroke({ width: 4.5, color: KNIFE_VFX_GLOW, alpha: 0.48, cap: 'round' });
      g.moveTo(startR + 6, 0)
        .lineTo(endR + 2, 0)
        .stroke({ width: 2.1, color: KNIFE_VFX_CORE, alpha: 0.98, cap: 'round' });
      g.poly([endR + 8, 0, endR - 8, -3.8, endR - 8, 3.8]).fill({
        color: KNIFE_VFX_CORE,
        alpha: 0.92,
      });

      const tipX = event.originX + Math.cos(event.angle) * endR;
      const tipY = event.originY + Math.sin(event.angle) * endR;
      this.spawnRadialBurst(tipX, tipY, 3, 55, 115, 2.5, 4, KNIFE_VFX_CORE, KNIFE_VFX_GLOW, 0.12, 0.2, true);
    } else if (event.weaponId === 'hunting_spear') {
      const startR = 16;
      const endR = weapon.range;
      g.moveTo(startR, 0)
        .lineTo(endR, 0)
        .stroke({ width: 7.5, color: SPEAR_VFX_GLOW, alpha: 0.5, cap: 'round' });
      g.moveTo(startR + 4, 0)
        .lineTo(endR + 4, 0)
        .stroke({ width: 2.8, color: SPEAR_VFX_CORE, alpha: 0.98, cap: 'round' });
      g.poly([endR + 14, 0, endR - 16, -6, endR - 16, 6]).fill({
        color: SPEAR_VFX_CORE,
        alpha: 0.96,
      });

      const tipX = event.originX + Math.cos(event.angle) * endR * 0.92;
      const tipY = event.originY + Math.sin(event.angle) * endR * 0.92;
      this.spawnRadialBurst(tipX, tipY, 4, 70, 140, 3, 4.5, SPEAR_VFX_CORE, AXE_VFX_SILVER, 0.14, 0.22, true);
    } else if (event.weaponId === 'iron_mace') {
      const halfArc = weapon.arcAngle * 0.58;
      const arcRadius = weapon.range * 0.68;
      g.arc(0, 0, arcRadius, -halfArc, halfArc).stroke({
        width: 12,
        color: MACE_VFX_OUTER,
        alpha: 0.5,
        cap: 'round',
      });
      g.arc(0, 0, arcRadius + 2, -halfArc * 0.84, halfArc * 0.84).stroke({
        width: 4.2,
        color: MACE_VFX_INNER,
        alpha: 0.94,
        cap: 'round',
      });

      this.spawnShockRing(targetX, targetY, 34, MACE_VFX_OUTER, MACE_VFX_INNER, 4.5, 0.24, 0.16);
      this.spawnRadialBurst(
        targetX,
        targetY,
        6,
        80,
        165,
        3.2,
        5,
        MACE_VFX_INNER,
        MACE_VFX_OUTER,
        0.18,
        0.3,
        true
      );
    } else if (event.weaponId === 'heavy_axe') {
      // Directional outside-to-inside heavy crescent cleave (leading edge concentrated toward inside tip)
      const dir = event.hand === 'right' ? 1 : -1;
      const halfArc = weapon.arcAngle * 0.58;
      const arcRadius = weapon.range * 0.68;
      const outerA = dir * halfArc;
      const midA = dir * halfArc * 0.22;
      const innerTipA = -dir * halfArc * 0.95;

      g.arc(
        0,
        0,
        arcRadius - 2,
        Math.min(outerA, innerTipA),
        Math.max(outerA, innerTipA)
      ).stroke({
        width: 22,
        color: HEAVY_AXE_CRIMSON,
        alpha: 0.42,
        cap: 'round',
      });
      g.arc(
        0,
        0,
        arcRadius + 1,
        Math.min(outerA * 0.72, innerTipA),
        Math.max(outerA * 0.72, innerTipA)
      ).stroke({
        width: 11,
        color: HEAVY_AXE_AMBER,
        alpha: 0.72,
        cap: 'round',
      });
      g.arc(
        0,
        0,
        arcRadius + 4,
        Math.min(midA, innerTipA),
        Math.max(midA, innerTipA)
      ).stroke({
        width: 4.8,
        color: HEAVY_AXE_CORE,
        alpha: 0.96,
        cap: 'round',
      });

      // Dirt & dust burst at impact point
      this.spawnShockRing(targetX, targetY, 38, DUST_BROWN, HEAVY_AXE_AMBER, 4, 0.26, 0.12);
      this.spawnRadialBurst(
        targetX,
        targetY,
        7,
        50,
        130,
        3,
        6.5,
        DUST_BROWN,
        DUST_LIGHT,
        0.24,
        0.42,
        false
      );
    } else {
      // hand_axe: crisp outside-to-inside crescent cleave matching the attacking hand
      const dir = event.hand === 'right' ? 1 : -1;
      const halfArc = weapon.arcAngle * 0.52;
      const arcRadius = weapon.range * 0.66;
      const outerA = dir * halfArc;
      const midA = dir * halfArc * 0.2;
      const innerTipA = -dir * halfArc * 0.92;

      g.arc(
        0,
        0,
        arcRadius - 1,
        Math.min(outerA, innerTipA),
        Math.max(outerA, innerTipA)
      ).stroke({
        width: 12,
        color: AXE_VFX_AMBER,
        alpha: 0.44,
        cap: 'round',
      });
      g.arc(
        0,
        0,
        arcRadius + 2,
        Math.min(outerA * 0.68, innerTipA),
        Math.max(outerA * 0.68, innerTipA)
      ).stroke({
        width: 4.6,
        color: AXE_VFX_SILVER,
        alpha: 0.92,
        cap: 'round',
      });
      g.arc(
        0,
        0,
        arcRadius + 4,
        Math.min(midA, innerTipA),
        Math.max(midA, innerTipA)
      ).stroke({
        width: 2.4,
        color: AXE_VFX_CORE,
        alpha: 0.97,
        cap: 'round',
      });

      this.spawnRadialBurst(
        targetX,
        targetY,
        4,
        55,
        120,
        2.4,
        4,
        AXE_VFX_CORE,
        AXE_VFX_AMBER,
        0.14,
        0.24,
        true
      );
    }

    g.position.set(event.originX, event.originY);
    g.rotation = event.angle;
    g.alpha = 1;
    g.scale.set(1);
    g.visible = true;

    slot.kind = 'static';
    slot.active = true;
    slot.elapsed = 0;
    slot.duration =
      event.weaponId === 'heavy_axe'
        ? ATTACK_VFX_DURATION + 0.06
        : ATTACK_VFX_DURATION;
  }

  public spawnCompanionAttack(event: CompanionAttackEvent): void {
    const slot = this.acquireTrail();
    const g = slot.graphics;
    g.clear();
    slot.onCompleteDust = false;

    if (event.effect === 'taunt') {
      g.circle(0, 0, 26).stroke({ width: 4, color: TAUNT_VFX_OUTER, alpha: 0.85 });
      g.circle(0, 0, 18).stroke({ width: 2.2, color: TAUNT_VFX_INNER, alpha: 0.9 });
    } else if (event.effect === 'bleed') {
      g.moveTo(-16, -14)
        .lineTo(14, 14)
        .moveTo(-8, -18)
        .lineTo(20, 8)
        .moveTo(-20, -6)
        .lineTo(6, 18)
        .stroke({ width: 4, color: BLEED_VFX_COLOR, alpha: 0.88, cap: 'round' });
      g.moveTo(-14, -12)
        .lineTo(12, 12)
        .moveTo(-6, -16)
        .lineTo(18, 6)
        .stroke({ width: 1.6, color: BLEED_VFX_CORE, alpha: 0.92, cap: 'round' });
    } else {
      g.moveTo(-18, -16)
        .lineTo(18, 16)
        .moveTo(18, -16)
        .lineTo(-18, 16)
        .stroke({ width: 4.5, color: STUN_VFX_COLOR, alpha: 0.88, cap: 'round' });
      g.moveTo(-16, -14)
        .lineTo(16, 14)
        .moveTo(16, -14)
        .lineTo(-16, 14)
        .stroke({ width: 1.8, color: STUN_VFX_CORE, alpha: 0.96, cap: 'round' });
    }

    g.position.set(event.x, event.y);
    g.rotation = 0;
    g.alpha = 1;
    g.scale.set(1);
    g.visible = true;

    slot.kind = 'static';
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = COMPANION_VFX_DURATION;
  }

  public spawnBossSlam(event: BossSlamEvent): void {
    const slot = this.acquireTrail();
    const g = slot.graphics;
    g.clear();
    g.circle(0, 0, event.radius).fill({ color: SLAM_VFX_OUTER, alpha: 0.25 });
    g.circle(0, 0, event.radius).stroke({
      width: 8.5,
      color: SLAM_VFX_OUTER,
      alpha: 0.92,
    });
    g.circle(0, 0, event.radius * 0.72).stroke({
      width: 3.5,
      color: SLAM_VFX_INNER,
      alpha: 0.88,
    });
    g.position.set(event.x, event.y);
    g.rotation = 0;
    g.alpha = 1;
    g.scale.set(0.55);
    g.visible = true;

    slot.kind = 'shockwave';
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = BOSS_SLAM_VFX_DURATION;
    slot.onCompleteDust = false;

    this.spawnRadialBurst(
      event.x,
      event.y,
      12,
      90,
      210,
      3.5,
      7,
      DUST_BROWN,
      SLAM_VFX_INNER,
      0.28,
      0.48,
      false
    );
  }

  public spawnHitParticles(x: number, y: number, emphasized: boolean): void {
    if (emphasized) {
      this.spawnRadialBurst(x, y, 5, 65, 145, 2.8, 4.8, MACE_VFX_INNER, HEAVY_AXE_AMBER, 0.16, 0.28, true);
    } else {
      this.spawnRadialBurst(x, y, 3, 45, 95, 2, 3.6, KNIFE_VFX_CORE, DUST_LIGHT, 0.12, 0.22, true);
    }
  }

  public spawnDeathBurst(x: number, y: number, isBoss: boolean): void {
    if (isBoss) {
      this.spawnShockRing(x, y, 58, HEAVY_AXE_AMBER, AXE_VFX_CORE, 5.5, 0.38, 0.2);
      this.spawnRadialBurst(x, y, 18, 70, 210, 4, 8, DUST_BROWN, BLEED_VFX_COLOR, 0.3, 0.56, false);
    } else {
      this.spawnRadialBurst(x, y, 10, 45, 130, 2.8, 5.8, DUST_BROWN, DUST_LIGHT, 0.22, 0.42, false);
    }
  }

  public spawnLeaderDeathBurst(x: number, y: number): void {
    this.spawnShockRing(x, y, 48, SLAM_VFX_OUTER, AXE_VFX_AMBER, 4.5, 0.42, 0.16);
    this.spawnRadialBurst(x, y, 14, 48, 135, 3, 6.2, DUST_BROWN, BLEED_VFX_COLOR, 0.28, 0.58, false);
  }

  public spawnLeaderRespawnBurst(x: number, y: number): void {
    this.spawnShockRing(x, y, 54, AXE_VFX_AMBER, AXE_VFX_CORE, 4.5, 0.48, 0.18);
    this.spawnRadialBurst(x, y, 14, 38, 118, 2.6, 5, AXE_VFX_CORE, AXE_VFX_AMBER, 0.28, 0.52, true);
  }

  public spawnDamageNumber(
    x: number,
    y: number,
    amount: number,
    kind: DamageTextKind,
    driftBiasX = 0
  ): void {
    const slot = this.acquireDamageText();
    const rounded = Math.max(1, Math.round(amount));
    const scatterX = driftBiasX !== 0 ? 8 : 18;
    slot.kind = kind;
    slot.active = true;
    slot.elapsed = 0;
    slot.duration = kind === 'bleed' ? BLEED_TEXT_DURATION : DAMAGE_TEXT_DURATION;
    slot.startX = x + (this.nextRand() - 0.5) * scatterX;
    slot.startY = y + (this.nextRand() - 0.5) * 6;
    slot.driftX =
      driftBiasX !== 0
        ? driftBiasX + (this.nextRand() - 0.5) * 8
        : (this.nextRand() - 0.5) * 20;

    slot.text.text =
      kind === 'leader_damage'
        ? `-${rounded}`
        : kind === 'synergy'
          ? `${rounded}!`
          : `${rounded}`;
    slot.text.style =
      kind === 'leader_damage'
        ? DAMAGE_LEADER_STYLE
        : kind === 'synergy'
          ? DAMAGE_SYNERGY_STYLE
          : kind === 'heavy'
            ? DAMAGE_HEAVY_STYLE
            : kind === 'bleed'
              ? DAMAGE_BLEED_STYLE
              : DAMAGE_NORMAL_STYLE;
    slot.text.position.set(slot.startX, slot.startY);
    slot.text.alpha = 1;
    slot.text.scale.set(
      kind === 'synergy'
        ? 1.2
        : kind === 'heavy' || kind === 'leader_damage'
          ? 1.12
          : 1
    );
    slot.text.visible = true;
  }

  public spawnFlyingLoot(event: LootCollectedEvent): void {
    const slot = this.acquireFlyingLoot();
    const type: ResourceType = event.resourceType;
    slot.leatherIcon.visible = type === 'leather';
    slot.ironIcon.visible = type === 'iron';
    slot.goldIcon.visible = type === 'gold';
    slot.fromX = event.fromX;
    slot.fromY = event.fromY;
    slot.elapsed = 0;
    slot.duration = LOOT_FLY_DURATION;
    slot.active = true;
    slot.container.position.set(event.fromX, event.fromY);
    slot.container.scale.set(1);
    slot.container.visible = true;
  }

  public spawnCampDeliveryText(
    x: number,
    y: number,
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
    slot.text.text = this.deliveryParts.join(' / ');
    slot.startY = y;
    slot.elapsed = 0;
    slot.duration = FLOATING_TEXT_DURATION;
    slot.active = true;
    slot.text.position.set(x, y);
    slot.text.alpha = 1;
    slot.text.visible = true;
  }

  public update(dt: number, leaderX: number, leaderY: number): void {
    // 1. Weapon trails, arrows & shockwaves
    for (let i = 0; i < this.trails.length; i++) {
      const slot = this.trails[i];
      if (!slot.active) {
        continue;
      }

      slot.elapsed += dt;
      if (slot.elapsed >= slot.duration) {
        const wasArrow = slot.kind === 'arrow';
        const endX = slot.endX;
        const endY = slot.endY;
        slot.active = false;
        slot.graphics.visible = false;
        slot.graphics.alpha = 0;
        if (wasArrow) {
          // Arrow arrival dust ring + subtle puff
          this.spawnShockRing(endX, endY, 16, DUST_LIGHT, ARROW_FROST_COLOR, 2.2, 0.16, 0.08);
          this.spawnRadialBurst(endX, endY, 3, 28, 65, 2, 3.6, DUST_LIGHT, ARROW_FROST_COLOR, 0.14, 0.24, false);
        }
        continue;
      }

      const progress = slot.elapsed / slot.duration;
      if (slot.kind === 'arrow') {
        slot.graphics.position.set(
          slot.startX + (slot.endX - slot.startX) * progress,
          slot.startY + (slot.endY - slot.startY) * progress
        );
        slot.graphics.alpha = progress < 0.85 ? 1 : 1 - (progress - 0.85) / 0.15;
        slot.graphics.scale.set(1);
      } else if (slot.kind === 'shockwave') {
        slot.graphics.alpha = 1 - progress;
        slot.graphics.scale.set(0.55 + easeOutQuad(progress) * 0.58);
      } else if (slot.kind === 'ring') {
        slot.graphics.alpha = 1 - progress;
        slot.graphics.scale.set(0.35 + easeOutCubic(progress) * 0.95);
      } else {
        slot.graphics.alpha = 1 - progress;
        slot.graphics.scale.set(1 + progress * 0.09);
      }
    }

    // 2. Pooled particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) {
        continue;
      }

      p.elapsed += dt;
      if (p.elapsed >= p.duration) {
        p.active = false;
        p.graphics.visible = false;
        continue;
      }

      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      const progress = p.elapsed / p.duration;
      const scale = p.startScale + (p.endScale - p.startScale) * progress;
      p.graphics.position.set(p.x, p.y);
      p.graphics.scale.set(scale);
      p.graphics.alpha = 1 - progress;
    }

    // 3. Pooled floating damage numbers (max 24)
    for (let i = 0; i < this.damageTexts.length; i++) {
      const item = this.damageTexts[i];
      if (!item.active) {
        continue;
      }

      item.elapsed += dt;
      if (item.elapsed >= item.duration) {
        item.active = false;
        item.text.visible = false;
        continue;
      }

      const progress = item.elapsed / item.duration;
      const lift =
        item.kind === 'bleed'
          ? 22
          : item.kind === 'normal'
            ? 32
            : item.kind === 'leader_damage'
              ? 34
              : 40;
      item.text.x = item.startX + item.driftX * progress;
      item.text.y = item.startY - easeOutCubic(progress) * lift;
      item.text.alpha = progress < 0.6 ? 1 : 1 - (progress - 0.6) / 0.4;

      if (
        item.kind === 'heavy' ||
        item.kind === 'synergy' ||
        item.kind === 'leader_damage'
      ) {
        const pop = progress < 0.18 ? 1.24 - (progress / 0.18) * 0.24 : 1;
        item.text.scale.set(pop);
      }
    }

    // 4. Pooled delivery texts
    for (let i = 0; i < this.deliveryTexts.length; i++) {
      const item = this.deliveryTexts[i];
      if (!item.active) {
        continue;
      }

      item.elapsed += dt;
      if (item.elapsed >= item.duration) {
        item.active = false;
        item.text.visible = false;
        continue;
      }

      const progress = item.elapsed / item.duration;
      item.text.y = item.startY - easeOutQuad(progress) * 48;
      item.text.alpha = progress < 0.65 ? 1 : 1 - (progress - 0.65) / 0.35;
    }

    // 5. Pooled flying loots
    for (let i = 0; i < this.flyingLoots.length; i++) {
      const item = this.flyingLoots[i];
      if (!item.active) {
        continue;
      }

      item.elapsed += dt;
      if (item.elapsed >= item.duration) {
        item.active = false;
        item.container.visible = false;
        continue;
      }

      const t = easeOutQuad(item.elapsed / item.duration);
      const x = item.fromX + (leaderX - item.fromX) * t;
      const y =
        item.fromY +
        (leaderY - item.fromY) * t -
        Math.sin(t * Math.PI) * LOOT_ARC_HEIGHT;

      item.container.position.set(x, y);
      item.container.scale.set(1 - t * 0.35);
    }
  }

  public destroy(): void {
    this.trails.length = 0;
    this.particles.length = 0;
    this.damageTexts.length = 0;
    this.deliveryTexts.length = 0;
    this.flyingLoots.length = 0;
    this.layer.destroy({ children: true });
  }
}
