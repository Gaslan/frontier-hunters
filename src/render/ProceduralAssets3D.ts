import * as THREE from 'three';
import { ENEMIES } from '../core/BalanceConfig';
import type {
  CompanionId,
  EnemyStatReward,
  EnemyTypeId,
  ResourceType,
  UnitRoleId,
  WeaponId,
} from '../core/types';
import { CHARACTER_VISUAL_SCALE } from './ModelRegistry';
import { toWorldSize } from './RenderConstants';

export const ENEMY_VISUAL_SCALE = CHARACTER_VISUAL_SCALE;

// Optional external texture registry (V2.5 model/texture hook)
const textureRegistry = new Map<string, THREE.Texture>();

export function registerTexture(key: string, texture: THREE.Texture): void {
  textureRegistry.set(key, texture);
}

export function getRegisteredTexture(key: string): THREE.Texture | undefined {
  return textureRegistry.get(key);
}

export function hasRegisteredTexture(key: string): boolean {
  return textureRegistry.has(key);
}

export function clearRegisteredTextures(): void {
  textureRegistry.clear();
}

export type HpBarVariant = 'leader' | 'squad' | 'enemy' | 'boss' | 'companion';

export interface HpBarOptions {
  width: number;
  height: number;
  canvasWidth: number;
  canvasHeight: number;
  fillColor: string;
  bgColor?: string;
  borderColor?: string;
  textColor?: string;
  isBoss?: boolean;
  variant?: HpBarVariant;
}

interface HpBarPalette {
  readonly fillTop: string;
  readonly fillMid: string;
  readonly fillBot: string;
  readonly trackTop: string;
  readonly trackBot: string;
}

const HP_BAR_PALETTES: Readonly<Record<HpBarVariant, HpBarPalette>> = {
  leader: {
    fillTop: '#7dff75',
    fillMid: '#2ce040',
    fillBot: '#15a629',
    trackTop: '#0d2b14',
    trackBot: '#174020',
  },
  squad: {
    fillTop: '#7ee3ff',
    fillMid: '#1cb4ff',
    fillBot: '#0977bd',
    trackTop: '#0a2033',
    trackBot: '#11334f',
  },
  enemy: {
    fillTop: '#ff6e7f',
    fillMid: '#e61c34',
    fillBot: '#9e0b1f',
    trackTop: '#2e080d',
    trackBot: '#470f16',
  },
  boss: {
    fillTop: '#ff8a5c',
    fillMid: '#ef2630',
    fillBot: '#990b19',
    trackTop: '#2b070b',
    trackBot: '#450d13',
  },
  companion: {
    fillTop: '#86ff7e',
    fillMid: '#34e048',
    fillBot: '#18a82b',
    trackTop: '#0e2b14',
    trackBot: '#174020',
  },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class HpBarSprite3D {
  public readonly sprite: THREE.Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.SpriteMaterial;
  private readonly opts: HpBarOptions;
  private lastRatioQuant = -1;
  private lastLabel = '';

  constructor(opts: HpBarOptions) {
    this.opts = opts;
    this.canvas = document.createElement('canvas');
    this.canvas.width = opts.canvasWidth;
    this.canvas.height = opts.canvasHeight;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;

    this.material = new THREE.SpriteMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,
    });

    this.sprite = new THREE.Sprite(this.material);
    this.sprite.scale.set(opts.width, opts.height, 1);
    this.sprite.renderOrder = 20;
    this.update(1, '');
  }

  public update(hpRatio: number, label: string): void {
    const clamped = hpRatio < 0 ? 0 : hpRatio > 1 ? 1 : hpRatio;
    const quant = Math.round(clamped * 200);
    if (quant === this.lastRatioQuant && label === this.lastLabel) {
      return;
    }
    this.lastRatioQuant = quant;
    this.lastLabel = label;

    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const cw = this.opts.canvasWidth;
    const ch = this.opts.canvasHeight;
    const variant: HpBarVariant =
      this.opts.variant ?? (this.opts.isBoss ? 'boss' : 'enemy');
    const palette = HP_BAR_PALETTES[variant];
    const hasLabel = label.length > 0;

    ctx.clearRect(0, 0, cw, ch);

    // Leave subtle vertical room so centered HP digits can crisp-overlap the pill edge
    const padX = Math.max(4, Math.round(cw * 0.03));
    const barW = Math.max(16, cw - padX * 2);
    const barH = hasLabel
      ? Math.round(ch * 0.62)
      : Math.round(ch * 0.72);
    const barX = Math.round((cw - barW) * 0.5);
    const barY = Math.round((ch - barH) * 0.5);
    const outerRadius = Math.max(4, barH * 0.28);
    const outlineW = Math.max(3, Math.round(barH * 0.14));

    const innerX = barX + outlineW;
    const innerY = barY + outlineW;
    const innerW = Math.max(4, barW - outlineW * 2);
    const innerH = Math.max(4, barH - outlineW * 2);
    const innerRadius = Math.max(2, outerRadius - outlineW * 0.65);

    // 1. Thick solid black outer pill outline
    drawRoundedRect(ctx, barX, barY, barW, barH, outerRadius);
    ctx.fillStyle = '#0d0d0d';
    ctx.fill();

    // 2. Color-tinted dark empty track
    drawRoundedRect(ctx, innerX, innerY, innerW, innerH, innerRadius);
    const trackGrad = ctx.createLinearGradient(0, innerY, 0, innerY + innerH);
    trackGrad.addColorStop(0, palette.trackTop);
    trackGrad.addColorStop(1, palette.trackBot);
    ctx.fillStyle = trackGrad;
    ctx.fill();

    // 3. Vibrant glossy HP fill clipped to the inner rounded pill
    if (clamped > 0) {
      ctx.save();
      drawRoundedRect(ctx, innerX, innerY, innerW, innerH, innerRadius);
      ctx.clip();

      const fillW = Math.max(innerH * 0.4, innerW * clamped);
      const fillGrad = ctx.createLinearGradient(0, innerY, 0, innerY + innerH);
      fillGrad.addColorStop(0, palette.fillTop);
      fillGrad.addColorStop(0.45, palette.fillMid);
      fillGrad.addColorStop(1, palette.fillBot);

      drawRoundedRect(ctx, innerX, innerY, fillW, innerH, innerRadius);
      ctx.fillStyle = fillGrad;
      ctx.fill();

      // Glossy top specular band
      const sheenH = innerH * 0.44;
      const sheenGrad = ctx.createLinearGradient(0, innerY, 0, innerY + sheenH);
      sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
      sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0.04)');
      ctx.fillStyle = sheenGrad;
      ctx.fillRect(innerX, innerY, fillW, sheenH);

      ctx.restore();
    }

    // 4. Crisp white black-outlined HP numeral centered directly over the bar
    if (hasLabel) {
      const fontSize = Math.round(ch * 0.62);
      ctx.font = `800 ${fontSize}px 'Trebuchet MS', 'Segoe UI', Roboto, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      const textY = barY + barH * 0.5 + ch * 0.025;
      ctx.lineWidth = Math.max(5, Math.round(fontSize * 0.24));
      ctx.strokeStyle = '#0d0d0d';
      ctx.strokeText(label, cw * 0.5, textY);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, cw * 0.5, textY);
    }

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}

export class TextPlaqueSprite3D {
  public readonly sprite: THREE.Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.SpriteMaterial;
  private lastText = '';

  constructor(width = 5.4, height = 1.65) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 320;
    this.canvas.height = 96;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;

    this.material = new THREE.SpriteMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,
    });

    this.sprite = new THREE.Sprite(this.material);
    this.sprite.scale.set(width, height, 1);
    this.sprite.renderOrder = 22;
  }

  public setText(line1: string, line2: string): void {
    const combined = `${line1}\n${line2}`;
    if (combined === this.lastText) {
      return;
    }
    this.lastText = combined;

    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Dark rounded plaque background with bronze border
    const r = 12;
    ctx.beginPath();
    ctx.moveTo(r + 4, 4);
    ctx.lineTo(w - r - 4, 4);
    ctx.quadraticCurveTo(w - 4, 4, w - 4, r + 4);
    ctx.lineTo(w - 4, h - r - 4);
    ctx.quadraticCurveTo(w - 4, h - 4, w - r - 4, h - 4);
    ctx.lineTo(r + 4, h - 4);
    ctx.quadraticCurveTo(4, h - 4, 4, h - r - 4);
    ctx.lineTo(4, r + 4);
    ctx.quadraticCurveTo(4, 4, r + 4, 4);
    ctx.closePath();
    ctx.fillStyle = 'rgba(24, 21, 17, 0.92)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#c88b47';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 20px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(line1, w * 0.5, 34, w - 26);

    ctx.font = '700 17px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#e7cfa0';
    ctx.fillText(line2, w * 0.5, 65, w - 26);

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}

export class RespawnTimerSprite3D {
  public readonly sprite: THREE.Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.SpriteMaterial;
  private lastArcQuant = -1;
  private lastSec = -1;
  private lastIsBoss = false;
  private lastUrgent = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 128;
    this.canvas.height = 128;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;

    this.material = new THREE.SpriteMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,
    });

    this.sprite = new THREE.Sprite(this.material);
    this.sprite.renderOrder = 21;
  }

  public update(remainingSec: number, totalSec: number, isBoss: boolean): void {
    const clampedRemaining = Math.max(0, remainingSec);
    const displaySec = Math.max(1, Math.ceil(clampedRemaining));
    const ratio = totalSec > 0 ? Math.max(0, Math.min(1, clampedRemaining / totalSec)) : 0;
    const arcQuant = Math.round(ratio * 48);
    const urgent = clampedRemaining <= 3;

    if (
      arcQuant === this.lastArcQuant &&
      displaySec === this.lastSec &&
      isBoss === this.lastIsBoss &&
      urgent === this.lastUrgent
    ) {
      return;
    }

    this.lastArcQuant = arcQuant;
    this.lastSec = displaySec;
    this.lastIsBoss = isBoss;
    this.lastUrgent = urgent;

    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const cx = 64;
    const cy = 64;
    ctx.clearRect(0, 0, 128, 128);

    // 1. Dark outer border circle & translucent interior
    ctx.beginPath();
    ctx.arc(cx, cy, 56, 0, Math.PI * 2);
    ctx.fillStyle = '#0d0d0d';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 51, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(18, 15, 12, 0.88)';
    ctx.fill();

    // 2. Track ring
    ctx.beginPath();
    ctx.arc(cx, cy, 44, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 8;
    ctx.stroke();

    // 3. Radial countdown arc
    if (ratio > 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, 44, -Math.PI * 0.5, -Math.PI * 0.5 + ratio * Math.PI * 2);
      ctx.strokeStyle = isBoss
        ? urgent
          ? '#fca5a5'
          : '#ef4444'
        : urgent
          ? '#fde047'
          : '#f59e0b';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // 4. Centered crisp numeric countdown label
    const fontSize = displaySec >= 100 ? 30 : 34;
    ctx.font = `800 ${fontSize}px 'Trebuchet MS', 'Segoe UI', Roboto, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    const label = `${displaySec}s`;
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#0d0d0d';
    ctx.strokeText(label, cx, cy + 1);
    ctx.fillStyle = urgent ? '#fef08a' : '#ffffff';
    ctx.fillText(label, cx, cy + 1);

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}

export function formatStatRewardAmount(amount: number): string {
  return Number.isInteger(amount) ? `+${amount}` : `+${Number(amount.toFixed(2))}`;
}

const STAT_BADGE_COLORS: Readonly<
  Record<EnemyStatReward['stat'], { border: string; text: string; hex: number }>
> = {
  hp: { border: '#ef4444', text: '#ffe4e6', hex: 0xef4444 },
  regen: { border: '#22c55e', text: '#dcfce7', hex: 0x22c55e },
  speed: { border: '#f59e0b', text: '#fef9c3', hex: 0xf59e0b },
};

export class StatRewardBadgeSprite3D {
  public readonly sprite: THREE.Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.SpriteMaterial;

  constructor(reward: EnemyStatReward) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 192;
    this.canvas.height = 64;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;

    this.material = new THREE.SpriteMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,
    });

    this.sprite = new THREE.Sprite(this.material);
    this.sprite.scale.set(1.5, 0.5, 1);
    this.sprite.renderOrder = 22;

    this.draw(reward);
  }

  private draw(reward: EnemyStatReward): void {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const style = STAT_BADGE_COLORS[reward.stat];
    const label = formatStatRewardAmount(reward.amount);
    ctx.clearRect(0, 0, 192, 64);

    // Measure icon + label pair and center horizontally with transparent background
    ctx.font = "900 34px 'Trebuchet MS', 'Segoe UI', Roboto, sans-serif";
    const iconW = 32;
    const gap = 8;
    const textW = ctx.measureText(label).width;
    const startX = (192 - (iconW + gap + textW)) * 0.5;
    const iconCenterX = startX + iconW * 0.5;
    const textCenterX = startX + iconW + gap + textW * 0.5;

    // 1. Crisp outlined stat icon (no background box)
    ctx.save();
    ctx.translate(iconCenterX, 32);
    if (reward.stat === 'hp' || reward.stat === 'regen') {
      // Heart silhouette
      ctx.beginPath();
      ctx.moveTo(0, 15);
      ctx.bezierCurveTo(-18, 5, -18, -14, -7, -14);
      ctx.bezierCurveTo(-2, -14, 0, -9, 0, -7);
      ctx.bezierCurveTo(0, -9, 2, -14, 7, -14);
      ctx.bezierCurveTo(18, -14, 18, 5, 0, 15);
      ctx.closePath();
      ctx.fillStyle = reward.stat === 'hp' ? '#ef4444' : '#22c55e';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0d0d0d';
      ctx.stroke();

      if (reward.stat === 'hp') {
        // Specular highlight
        ctx.beginPath();
        ctx.arc(-6, -6, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 228, 230, 0.8)';
        ctx.fill();
      } else {
        // Bold white plus cross
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-2.5, -7.5, 5, 14);
        ctx.fillRect(-7, -3, 14, 5);
      }
    } else {
      // Golden lightning/speed bolt
      ctx.beginPath();
      ctx.moveTo(3, -16);
      ctx.lineTo(-12, 2);
      ctx.lineTo(-1, 2);
      ctx.lineTo(-4, 16);
      ctx.lineTo(12, -3);
      ctx.lineTo(1, -3);
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0d0d0d';
      ctx.stroke();
    }
    ctx.restore();

    // 2. Bold outlined numeric label
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#0d0d0d';
    ctx.strokeText(label, textCenterX, 34);
    ctx.fillStyle = style.text;
    ctx.fillText(label, textCenterX, 34);

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}

export interface CompanionVisual3D {
  root: THREE.Group;
  body: THREE.Group;
  wings: [THREE.Object3D, THREE.Object3D] | null;
  hpBar: HpBarSprite3D | null;
  isAirUnit: boolean;
}

export interface EnemyVisual3D {
  root: THREE.Group;
  body: THREE.Group;
  flashMaterials: THREE.MeshStandardMaterial[];
  hpBar: HpBarSprite3D;
  statBadge: StatRewardBadgeSprite3D | null;
  bleedIndicator: THREE.Group;
  slowIndicator: THREE.Mesh;
  armorBreakIndicator: THREE.Mesh;
  stunIndicator: THREE.Group;
  bodyHeight: number;
  baseScale: number;
  isBoss: boolean;
}

export interface CampStationsVisual3D {
  campfireRoot: THREE.Group;
  flameOuter: THREE.Mesh;
  flameInner: THREE.Mesh;
  fireLight: THREE.PointLight;
  sparks: THREE.Mesh[];
  anvilRoot: THREE.Group;
  kennelRoot: THREE.Group;
}

export interface RolePalette {
  tunic: number;
  armor: number;
  trim: number;
  helm: number;
  skin: number;
  boots: number;
  scale: number;
}

const ROLE_PALETTES: Readonly<Record<UnitRoleId, RolePalette>> = {
  leader: {
    tunic: 0x5c4331,
    armor: 0x7c8691,
    trim: 0xa62c2b,
    helm: 0x453528,
    skin: 0xd9b08c,
    boots: 0x2d2119,
    scale: 1.04,
  },
  archer: {
    tunic: 0x3b4d34,
    armor: 0x5f4a37,
    trim: 0x992626,
    helm: 0x2c3b27,
    skin: 0xd6ae8a,
    boots: 0x2b2219,
    scale: 0.94,
  },
  axeman: {
    tunic: 0x4d3d35,
    armor: 0x626b73,
    trim: 0x8f2424,
    helm: 0x4a5259,
    skin: 0xd2a47e,
    boots: 0x251d17,
    scale: 1.08,
  },
  trapper: {
    tunic: 0x594a36,
    armor: 0x463a2a,
    trim: 0xb0302e,
    helm: 0x3e3223,
    skin: 0xd7ae88,
    boots: 0x292018,
    scale: 0.97,
  },
  guard: {
    tunic: 0x3f434a,
    armor: 0x8a95a0,
    trim: 0x7f1d1d,
    helm: 0x68727c,
    skin: 0xd0a27c,
    boots: 0x232528,
    scale: 1.12,
  },
};

export class AssetLibrary3D {
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Shared primitive geometries
  public readonly unitBox: THREE.BoxGeometry;
  public readonly unitCylinder: THREE.CylinderGeometry;
  public readonly unitCone: THREE.ConeGeometry;
  public readonly unitSphere: THREE.SphereGeometry;
  public readonly unitCapsule: THREE.CapsuleGeometry;
  public readonly unitDodeca: THREE.DodecahedronGeometry;
  public readonly unitOcta: THREE.OctahedronGeometry;
  public readonly unitTorus: THREE.TorusGeometry;
  public readonly unitRing: THREE.RingGeometry;
  public readonly unitDisc: THREE.CircleGeometry;

  // Shared materials
  public readonly matFactionRed: THREE.MeshStandardMaterial;
  public readonly matFactionDark: THREE.MeshStandardMaterial;
  public readonly matSteel: THREE.MeshStandardMaterial;
  public readonly matDarkIron: THREE.MeshStandardMaterial;
  public readonly matWood: THREE.MeshStandardMaterial;
  public readonly matLeather: THREE.MeshStandardMaterial;
  public readonly matGold: THREE.MeshStandardMaterial;
  public readonly matStone: THREE.MeshStandardMaterial;
  public readonly matStoneDark: THREE.MeshStandardMaterial;
  public readonly matEmber: THREE.MeshStandardMaterial;
  public readonly matFlameOuter: THREE.MeshBasicMaterial;
  public readonly matFlameInner: THREE.MeshBasicMaterial;
  public readonly matSpark: THREE.MeshBasicMaterial;
  public readonly matBleed: THREE.MeshBasicMaterial;
  public readonly matSlowRing: THREE.MeshBasicMaterial;
  public readonly matArmorBreak: THREE.MeshBasicMaterial;
  public readonly matStunGold: THREE.MeshBasicMaterial;
  public readonly matUnitSilhouette: THREE.MeshBasicMaterial;

  private readonly customMatCache = new Map<string, THREE.MeshStandardMaterial>();

  constructor() {
    this.unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    this.unitCylinder = this.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 10));
    this.unitCone = this.trackGeo(new THREE.ConeGeometry(0.5, 1, 8));
    this.unitSphere = this.trackGeo(new THREE.SphereGeometry(0.5, 10, 8));
    this.unitCapsule = this.trackGeo(new THREE.CapsuleGeometry(0.5, 1, 6, 10));
    this.unitDodeca = this.trackGeo(new THREE.DodecahedronGeometry(0.5, 0));
    this.unitOcta = this.trackGeo(new THREE.OctahedronGeometry(0.5, 0));
    this.unitTorus = this.trackGeo(new THREE.TorusGeometry(0.5, 0.08, 6, 16));
    this.unitRing = this.trackGeo(new THREE.RingGeometry(0.76, 1, 24));
    this.unitDisc = this.trackGeo(new THREE.CircleGeometry(1, 18));

    this.matFactionRed = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xa62c2b, roughness: 0.72, metalness: 0.08 })
    );
    this.matFactionDark = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.78, metalness: 0.08 })
    );
    this.matSteel = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xd0d7df, roughness: 0.3, metalness: 0.8 })
    );
    this.matDarkIron = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3f464e, roughness: 0.45, metalness: 0.72 })
    );
    this.matWood = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.88, metalness: 0.02 })
    );
    this.matLeather = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x9c6638, roughness: 0.82, metalness: 0.04 })
    );
    this.matGold = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe6b43d, roughness: 0.32, metalness: 0.85 })
    );
    this.matStone = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7a7368,
        roughness: 0.92,
        metalness: 0.04,
        flatShading: true,
      })
    );
    this.matStoneDark = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b463f,
        roughness: 0.94,
        metalness: 0.04,
        flatShading: true,
      })
    );
    this.matEmber = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3a1c10,
        emissive: 0xd9480f,
        emissiveIntensity: 1.4,
        roughness: 0.9,
      })
    );
    this.matFlameOuter = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.88 })
    );
    this.matFlameInner = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.94 })
    );
    this.matSpark = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    this.matBleed = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xdc2626 }));
    this.matSlowRing = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.matArmorBreak = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xf97316 }));
    this.matStunGold = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
    this.matUnitSilhouette = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd9383a,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        depthFunc: THREE.GreaterDepth,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.KeepStencilOp,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
  }

  public trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  public trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  public getStdMat(
    color: number,
    roughness = 0.78,
    metalness = 0.08,
    flatShading = false
  ): THREE.MeshStandardMaterial {
    const key = `${color}_${roughness.toFixed(2)}_${metalness.toFixed(2)}_${flatShading ? 1 : 0}`;
    let mat = this.customMatCache.get(key);
    if (!mat) {
      mat = this.trackMat(
        new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading })
      );
      this.customMatCache.set(key, mat);
    }
    return mat;
  }

  public cloneEnemyMat(
    color: number,
    roughness = 0.78,
    metalness = 0.08,
    flatShading = false
  ): THREE.MeshStandardMaterial {
    return this.trackMat(
      new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading })
    );
  }

  private createMesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    castShadow = true,
    receiveShadow = false
  ): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = castShadow;
    m.receiveShadow = receiveShadow;
    return m;
  }

  public createGlovedHand(): THREE.Mesh {
    const hand = this.createMesh(this.unitSphere, this.getStdMat(0x4b382a, 0.85, 0.05));
    hand.scale.set(0.19, 0.19, 0.21);
    return hand;
  }

  /**
   * All weapons are authored with local handle at origin (0,0,0) and striking/aiming end along +Z.
   */
  public createWeaponMesh(weaponId: WeaponId): THREE.Group {
    const g = new THREE.Group();

    if (weaponId === 'hunting_knife') {
      const grip = this.createMesh(this.unitBox, this.matWood);
      grip.scale.set(0.07, 0.08, 0.2);
      grip.position.set(0, 0, -0.02);

      const guard = this.createMesh(this.unitBox, this.matDarkIron);
      guard.scale.set(0.18, 0.06, 0.05);
      guard.position.set(0, 0, 0.09);

      const blade = this.createMesh(this.unitCone, this.matSteel);
      blade.rotation.x = Math.PI * 0.5;
      blade.scale.set(0.07, 0.42, 0.03);
      blade.position.set(0, 0, 0.31);

      g.add(grip, guard, blade);
      return g;
    }

    if (weaponId === 'hand_axe') {
      const haft = this.createMesh(this.unitCylinder, this.matWood);
      haft.rotation.x = Math.PI * 0.5;
      haft.scale.set(0.065, 0.68, 0.065);
      haft.position.set(0, 0, 0.22);

      const head = this.createMesh(this.unitBox, this.matSteel);
      head.scale.set(0.24, 0.09, 0.22);
      head.position.set(0.11, 0, 0.44);

      const edge = this.createMesh(this.unitBox, this.matSteel);
      edge.scale.set(0.06, 0.07, 0.3);
      edge.position.set(0.22, 0, 0.45);

      g.add(haft, head, edge);
      return g;
    }

    if (weaponId === 'short_bow') {
      const bowArc = new THREE.Group();
      const topLimb = this.createMesh(this.unitBox, this.matWood);
      topLimb.scale.set(0.05, 0.38, 0.06);
      topLimb.position.set(0, 0.2, 0.22);
      topLimb.rotation.x = -0.35;

      const botLimb = this.createMesh(this.unitBox, this.matWood);
      botLimb.scale.set(0.05, 0.38, 0.06);
      botLimb.position.set(0, -0.2, 0.22);
      botLimb.rotation.x = 0.35;

      const grip = this.createMesh(this.unitBox, this.matLeather);
      grip.scale.set(0.065, 0.16, 0.075);
      grip.position.set(0, 0, 0.29);

      const bowString = this.createMesh(
        this.unitCylinder,
        this.getStdMat(0xe5dec9, 0.85, 0.02),
        false
      );
      bowString.scale.set(0.016, 0.72, 0.016);
      bowString.position.set(0, 0, 0.11);

      const arrowShaft = this.createMesh(this.unitCylinder, this.getStdMat(0xd6c7b2, 0.8, 0));
      arrowShaft.rotation.x = Math.PI * 0.5;
      arrowShaft.scale.set(0.022, 0.58, 0.022);
      arrowShaft.position.set(0, 0, 0.36);

      const arrowTip = this.createMesh(this.unitCone, this.matSteel);
      arrowTip.rotation.x = Math.PI * 0.5;
      arrowTip.scale.set(0.055, 0.12, 0.04);
      arrowTip.position.set(0, 0, 0.68);

      bowArc.add(topLimb, botLimb, grip, bowString, arrowShaft, arrowTip);
      g.add(bowArc);
      return g;
    }

    if (weaponId === 'hunting_spear') {
      const pole = this.createMesh(this.unitCylinder, this.matWood);
      pole.rotation.x = Math.PI * 0.5;
      pole.scale.set(0.055, 1.55, 0.055);
      pole.position.set(0, 0, 0.42);

      const collar = this.createMesh(this.unitCylinder, this.matDarkIron);
      collar.rotation.x = Math.PI * 0.5;
      collar.scale.set(0.085, 0.14, 0.085);
      collar.position.set(0, 0, 1.15);

      const tip = this.createMesh(this.unitCone, this.matSteel);
      tip.rotation.x = Math.PI * 0.5;
      tip.scale.set(0.11, 0.44, 0.06);
      tip.position.set(0, 0, 1.42);

      g.add(pole, collar, tip);
      return g;
    }

    if (weaponId === 'iron_mace') {
      const shaft = this.createMesh(this.unitCylinder, this.matDarkIron);
      shaft.rotation.x = Math.PI * 0.5;
      shaft.scale.set(0.065, 0.78, 0.065);
      shaft.position.set(0, 0, 0.28);

      const head = this.createMesh(this.unitDodeca, this.matDarkIron);
      head.scale.set(0.28, 0.28, 0.3);
      head.position.set(0, 0, 0.7);

      const flangeA = this.createMesh(this.unitBox, this.matSteel);
      flangeA.scale.set(0.36, 0.08, 0.18);
      flangeA.position.set(0, 0, 0.7);

      const flangeB = this.createMesh(this.unitBox, this.matSteel);
      flangeB.scale.set(0.08, 0.36, 0.18);
      flangeB.position.set(0, 0, 0.7);

      g.add(shaft, head, flangeA, flangeB);
      return g;
    }

    // heavy_axe — double-bladed battleaxe
    const haft = this.createMesh(this.unitCylinder, this.matWood);
    haft.rotation.x = Math.PI * 0.5;
    haft.scale.set(0.08, 1.12, 0.08);
    haft.position.set(0, 0, 0.42);

    const collar = this.createMesh(this.unitBox, this.matDarkIron);
    collar.scale.set(0.16, 0.14, 0.24);
    collar.position.set(0, 0, 0.8);

    const bladeL = this.createMesh(this.unitBox, this.matDarkIron);
    bladeL.scale.set(0.26, 0.08, 0.38);
    bladeL.position.set(0.19, 0, 0.8);

    const edgeL = this.createMesh(this.unitBox, this.matSteel);
    edgeL.scale.set(0.07, 0.06, 0.46);
    edgeL.position.set(0.33, 0, 0.8);

    const bladeR = this.createMesh(this.unitBox, this.matDarkIron);
    bladeR.scale.set(0.26, 0.08, 0.38);
    bladeR.position.set(-0.19, 0, 0.8);

    const edgeR = this.createMesh(this.unitBox, this.matSteel);
    edgeR.scale.set(0.07, 0.06, 0.46);
    edgeR.position.set(-0.33, 0, 0.8);

    const spike = this.createMesh(this.unitCone, this.matSteel);
    spike.rotation.x = Math.PI * 0.5;
    spike.scale.set(0.09, 0.24, 0.06);
    spike.position.set(0, 0, 1.05);

    g.add(haft, collar, bladeL, edgeL, bladeR, edgeR, spike);
    return g;
  }

  public createHumanBody(roleId: UnitRoleId): THREE.Group {
    const p = ROLE_PALETTES[roleId];
    const body = new THREE.Group();

    const tunicMat = this.getStdMat(p.tunic, 0.84, 0.05);
    const armorMat = this.getStdMat(p.armor, 0.48, 0.55);
    const trimMat = this.getStdMat(p.trim, 0.72, 0.08);
    const helmMat = this.getStdMat(p.helm, 0.62, 0.25);
    const skinMat = this.getStdMat(p.skin, 0.76, 0.02);
    const bootMat = this.getStdMat(p.boots, 0.88, 0.04);

    // Legs / boots
    const legL = this.createMesh(this.unitCylinder, bootMat);
    legL.scale.set(0.2, 0.38, 0.22);
    legL.position.set(0.14, 0.19, 0);

    const legR = this.createMesh(this.unitCylinder, bootMat);
    legR.scale.set(0.2, 0.38, 0.22);
    legR.position.set(-0.14, 0.19, 0);

    // Torso
    const torso = this.createMesh(this.unitCylinder, tunicMat);
    torso.scale.set(0.56, 0.66, 0.42);
    torso.position.set(0, 0.68, 0);

    // Chest armor / belt
    const vest = this.createMesh(this.unitBox, armorMat);
    vest.scale.set(0.52, 0.42, 0.38);
    vest.position.set(0, 0.74, 0.02);

    const belt = this.createMesh(this.unitBox, bootMat);
    belt.scale.set(0.56, 0.1, 0.4);
    belt.position.set(0, 0.48, 0);

    // Pauldrons / shoulders
    const pauldronSize = roleId === 'guard' || roleId === 'axeman' ? 0.28 : 0.21;
    const shL = this.createMesh(this.unitSphere, armorMat);
    shL.scale.set(pauldronSize, pauldronSize * 0.82, pauldronSize * 0.95);
    shL.position.set(0.32, 0.9, 0);

    const shR = this.createMesh(this.unitSphere, armorMat);
    shR.scale.set(pauldronSize, pauldronSize * 0.82, pauldronSize * 0.95);
    shR.position.set(-0.32, 0.9, 0);

    // Crimson/burgundy faction scarf + cape trailing toward -Z
    const scarf = this.createMesh(this.unitCylinder, trimMat);
    scarf.scale.set(0.46, 0.16, 0.44);
    scarf.position.set(0, 0.98, 0);

    const cape = this.createMesh(this.unitBox, trimMat);
    cape.scale.set(0.48, 0.64, 0.08);
    cape.position.set(0, 0.66, -0.24);
    cape.rotation.x = 0.2;

    // Head facing +Z
    const head = this.createMesh(this.unitSphere, skinMat);
    head.scale.set(0.4, 0.42, 0.4);
    head.position.set(0, 1.24, 0.02);

    // Eyes / visor accent so facing direction reads immediately
    const visor = this.createMesh(
      this.unitBox,
      this.getStdMat(roleId === 'guard' ? 0x1e2124 : 0x2a2018, 0.65, 0.2),
      false
    );
    visor.scale.set(0.24, 0.06, 0.06);
    visor.position.set(0, 1.25, 0.2);

    // Distinct headgear per role
    if (roleId === 'leader') {
      const hood = this.createMesh(this.unitSphere, helmMat);
      hood.scale.set(0.44, 0.28, 0.44);
      hood.position.set(0, 1.34, -0.02);
      const crest = this.createMesh(this.unitBox, this.matFactionRed);
      crest.scale.set(0.08, 0.16, 0.34);
      crest.position.set(0, 1.48, -0.02);
      body.add(hood, crest);
    } else if (roleId === 'archer') {
      const hood = this.createMesh(this.unitCone, helmMat);
      hood.scale.set(0.44, 0.38, 0.46);
      hood.position.set(0, 1.44, -0.04);
      hood.rotation.x = -0.24;
      body.add(hood);
    } else if (roleId === 'guard') {
      const helm = this.createMesh(this.unitCylinder, helmMat);
      helm.scale.set(0.42, 0.32, 0.42);
      helm.position.set(0, 1.32, 0.01);
      const brim = this.createMesh(this.unitBox, armorMat);
      brim.scale.set(0.46, 0.05, 0.16);
      brim.position.set(0, 1.32, 0.18);
      body.add(helm, brim);
    } else {
      const cap = this.createMesh(this.unitSphere, helmMat);
      cap.scale.set(0.43, 0.25, 0.43);
      cap.position.set(0, 1.36, 0);
      body.add(cap);
    }

    body.add(legL, legR, torso, vest, belt, shL, shR, scarf, cape, head, visor);
    body.scale.setScalar(p.scale);
    return body;
  }

  public createCompanionVisual(typeId: CompanionId): CompanionVisual3D {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    if (typeId === 'hawk') {
      const featherMat = this.getStdMat(0x6b4f35, 0.82, 0.04);
      const breastMat = this.getStdMat(0xc8b28d, 0.8, 0.02);
      const beakMat = this.getStdMat(0xf59e0b, 0.55, 0.1);

      const torso = this.createMesh(this.unitSphere, featherMat);
      torso.scale.set(0.32, 0.24, 0.58);

      const chest = this.createMesh(this.unitSphere, breastMat);
      chest.scale.set(0.24, 0.18, 0.34);
      chest.position.set(0, -0.04, 0.12);

      const head = this.createMesh(this.unitSphere, featherMat);
      head.scale.set(0.22, 0.2, 0.24);
      head.position.set(0, 0.06, 0.3);

      const beak = this.createMesh(this.unitCone, beakMat);
      beak.rotation.x = Math.PI * 0.5;
      beak.scale.set(0.08, 0.18, 0.08);
      beak.position.set(0, 0.04, 0.46);

      const tail = this.createMesh(this.unitBox, featherMat);
      tail.scale.set(0.3, 0.04, 0.36);
      tail.position.set(0, 0.02, -0.38);

      const leftWingPivot = new THREE.Group();
      leftWingPivot.position.set(0.14, 0.04, 0.02);
      const leftWing = this.createMesh(this.unitBox, featherMat);
      leftWing.scale.set(0.76, 0.05, 0.34);
      leftWing.position.set(0.36, 0, -0.04);
      leftWingPivot.add(leftWing);

      const rightWingPivot = new THREE.Group();
      rightWingPivot.position.set(-0.14, 0.04, 0.02);
      const rightWing = this.createMesh(this.unitBox, featherMat);
      rightWing.scale.set(0.76, 0.05, 0.34);
      rightWing.position.set(-0.36, 0, -0.04);
      rightWingPivot.add(rightWing);

      body.add(torso, chest, head, beak, tail, leftWingPivot, rightWingPivot);
      return {
        root,
        body,
        wings: [leftWingPivot, rightWingPivot],
        hpBar: null,
        isAirUnit: true,
      };
    }

    // Quadrupeds: hound (Kangal) or wolf (Bozkurt)
    const isHound = typeId === 'hound';
    const furMain = this.getStdMat(isHound ? 0xc2a278 : 0x6f7578, 0.88, 0.02);
    const furAccent = this.getStdMat(isHound ? 0x3a3028 : 0x43484b, 0.9, 0.02);

    const torso = this.createMesh(this.unitBox, furMain);
    torso.scale.set(0.36, 0.34, 0.72);
    torso.position.set(0, 0.36, 0);

    const head = this.createMesh(this.unitBox, isHound ? furAccent : furMain);
    head.scale.set(0.28, 0.24, 0.3);
    head.position.set(0, 0.52, 0.42);

    const snout = this.createMesh(this.unitBox, furAccent);
    snout.scale.set(0.16, 0.14, 0.2);
    snout.position.set(0, 0.47, 0.6);

    const earL = this.createMesh(this.unitCone, furAccent);
    earL.scale.set(0.1, 0.16, 0.1);
    earL.position.set(0.1, 0.68, 0.38);

    const earR = this.createMesh(this.unitCone, furAccent);
    earR.scale.set(0.1, 0.16, 0.1);
    earR.position.set(-0.1, 0.68, 0.38);

    const collar = this.createMesh(this.unitCylinder, this.matFactionRed);
    collar.rotation.x = Math.PI * 0.5;
    collar.scale.set(0.34, 0.09, 0.34);
    collar.position.set(0, 0.47, 0.31);

    const tail = this.createMesh(this.unitBox, furMain);
    tail.scale.set(0.1, 0.1, 0.36);
    tail.position.set(0, 0.48, -0.46);
    tail.rotation.x = 0.5;

    const legCoords: readonly [number, number][] = [
      [0.12, 0.24],
      [-0.12, 0.24],
      [0.12, -0.24],
      [-0.12, -0.24],
    ];
    for (let i = 0; i < legCoords.length; i++) {
      const leg = this.createMesh(this.unitBox, furMain);
      leg.scale.set(0.1, 0.26, 0.1);
      leg.position.set(legCoords[i][0], 0.13, legCoords[i][1]);
      body.add(leg);
    }

    body.add(torso, head, snout, earL, earR, collar, tail);

    const hpBar = new HpBarSprite3D({
      width: 0.9,
      height: 0.22,
      canvasWidth: 128,
      canvasHeight: 32,
      fillColor: '#2ce040',
      variant: 'companion',
    });
    hpBar.sprite.position.set(0, 0.98, 0);
    root.add(hpBar.sprite);

    return {
      root,
      body,
      wings: null,
      hpBar,
      isAirUnit: false,
    };
  }

  public createEnemyVisual(
    typeId: EnemyTypeId,
    statReward: EnemyStatReward | null = null,
    powerScale = 1
  ): EnemyVisual3D {
    const cfg = ENEMIES[typeId];
    const r = toWorldSize(cfg.radius);
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const flashMaterials: THREE.MeshStandardMaterial[] = [];
    let bodyHeight = r * 2.4 + 0.4;

    const addFlashMat = (
      color: number,
      roughness = 0.82,
      metalness = 0.06,
      flatShading = false
    ): THREE.MeshStandardMaterial => {
      const m = this.cloneEnemyMat(color, roughness, metalness, flatShading);
      flashMaterials.push(m);
      return m;
    };

    const isHumanoid =
      typeId === 'bandit_rookie' ||
      typeId === 'poacher' ||
      typeId === 'boss_ironjaw' ||
      typeId === 'shield_bandit' ||
      typeId === 'boss_canyon_juggernaut' ||
      typeId === 'northern_raider' ||
      typeId === 'boss_frost_warlord';

    if (isHumanoid) {
      let bodyColor = 0x574838;
      let armorColor = 0x454a4f;
      let accentColor = 0x8f332c;
      if (typeId === 'poacher') {
        bodyColor = 0x3b493a;
        armorColor = 0x594734;
        accentColor = 0x9b5a2e;
      } else if (typeId === 'boss_ironjaw') {
        bodyColor = 0x3c342f;
        armorColor = 0x5f6870;
        accentColor = 0xc2410c;
      } else if (typeId === 'shield_bandit') {
        bodyColor = 0x523b2c;
        armorColor = 0x6c655c;
        accentColor = 0xa16207;
      } else if (typeId === 'boss_canyon_juggernaut') {
        bodyColor = 0x4b2f26;
        armorColor = 0x7a5c47;
        accentColor = 0xea580c;
      } else if (typeId === 'northern_raider') {
        bodyColor = 0x3e4c59;
        armorColor = 0x66788a;
        accentColor = 0x38bdf8;
      } else if (typeId === 'boss_frost_warlord') {
        bodyColor = 0x2f3f52;
        armorColor = 0x93b2cc;
        accentColor = 0x0ea5e9;
      }

      const scaleFactor = (cfg.isBoss ? 1.55 : r / 0.4) * ENEMY_VISUAL_SCALE * powerScale;
      const bodyMat = addFlashMat(bodyColor, 0.84, 0.08);
      const armorMat = addFlashMat(armorColor, 0.46, 0.56);
      const accentMat = addFlashMat(accentColor, 0.65, 0.2);
      const skinMat = addFlashMat(0xc59a78, 0.78, 0.02);

      const torso = this.createMesh(this.unitCylinder, bodyMat);
      torso.scale.set(0.56, 0.68, 0.42);
      torso.position.set(0, 0.66, 0);

      const chest = this.createMesh(this.unitBox, armorMat);
      chest.scale.set(0.58, 0.44, 0.42);
      chest.position.set(0, 0.74, 0.02);

      const legL = this.createMesh(this.unitBox, armorMat);
      legL.scale.set(0.2, 0.36, 0.22);
      legL.position.set(0.15, 0.18, 0);

      const legR = this.createMesh(this.unitBox, armorMat);
      legR.scale.set(0.2, 0.36, 0.22);
      legR.position.set(-0.15, 0.18, 0);

      const head = this.createMesh(this.unitSphere, skinMat);
      head.scale.set(0.38, 0.4, 0.38);
      head.position.set(0, 1.24, 0.02);

      const helm = this.createMesh(
        cfg.isBoss ? this.unitDodeca : this.unitSphere,
        cfg.isBoss ? armorMat : accentMat
      );
      helm.scale.set(0.46, 0.32, 0.46);
      helm.position.set(0, 1.36, 0);

      const weaponArm = this.createMesh(this.unitBox, armorMat);
      weaponArm.scale.set(0.16, 0.16, 0.68);
      weaponArm.position.set(-0.4, 0.74, 0.24);

      body.add(torso, chest, legL, legR, head, helm, weaponArm);

      if (typeId === 'shield_bandit' || typeId === 'boss_canyon_juggernaut') {
        const shield = this.createMesh(this.unitBox, armorMat);
        shield.scale.set(0.12, 0.74, 0.56);
        shield.position.set(0.42, 0.66, 0.2);
        body.add(shield);
      }

      if (cfg.isBoss) {
        const shL = this.createMesh(this.unitDodeca, accentMat);
        shL.scale.set(0.36, 0.3, 0.34);
        shL.position.set(0.42, 0.96, 0);
        const shR = this.createMesh(this.unitDodeca, accentMat);
        shR.scale.set(0.36, 0.3, 0.34);
        shR.position.set(-0.42, 0.96, 0);
        const crownL = this.createMesh(this.unitCone, this.matGold);
        crownL.scale.set(0.12, 0.32, 0.12);
        crownL.position.set(0.16, 1.6, 0.02);
        const crownR = this.createMesh(this.unitCone, this.matGold);
        crownR.scale.set(0.12, 0.32, 0.12);
        crownR.position.set(-0.16, 1.6, 0.02);
        body.add(shL, shR, crownL, crownR);
      }

      body.scale.setScalar(scaleFactor);
      bodyHeight = (cfg.isBoss ? 1.78 : 1.52) * scaleFactor;
    } else {
      // Beast enemies: wild_boar, boss_redback, swamp_bear, canyon_puma, white_wolf
      let furHex = 0x5c4033;
      let accentHex = 0x3b2820;
      if (typeId === 'boss_redback') {
        furHex = 0x4b2421;
        accentHex = 0xb91c1c;
      } else if (typeId === 'swamp_bear') {
        furHex = 0x3d3326;
        accentHex = 0x262018;
      } else if (typeId === 'canyon_puma') {
        furHex = 0xb5834a;
        accentHex = 0x7d552c;
      } else if (typeId === 'white_wolf') {
        furHex = 0xdbe4ea;
        accentHex = 0x8ea1ad;
      }

      const furMat = addFlashMat(furHex, 0.88, 0.02, true);
      const accMat = addFlashMat(accentHex, 0.9, 0.02, true);

      const scaleFactor = (cfg.isBoss ? 1.65 : r / 0.42) * ENEMY_VISUAL_SCALE * powerScale;
      const isBulky = typeId === 'swamp_bear' || typeId === 'wild_boar';

      const torso = this.createMesh(this.unitDodeca, furMat);
      torso.scale.set(isBulky ? 0.78 : 0.56, isBulky ? 0.62 : 0.46, isBulky ? 0.96 : 0.92);
      torso.position.set(0, 0.48, 0);

      const head = this.createMesh(this.unitDodeca, isBulky ? furMat : accMat);
      head.scale.set(0.42, 0.36, 0.44);
      head.position.set(0, 0.56, 0.52);

      const snout = this.createMesh(this.unitBox, accMat);
      snout.scale.set(0.22, 0.16, 0.24);
      snout.position.set(0, 0.49, 0.74);

      if (typeId === 'wild_boar') {
        const tuskL = this.createMesh(this.unitCone, this.matSteel);
        tuskL.scale.set(0.06, 0.22, 0.06);
        tuskL.position.set(0.14, 0.48, 0.78);
        tuskL.rotation.x = Math.PI * 0.38;
        const tuskR = this.createMesh(this.unitCone, this.matSteel);
        tuskR.scale.set(0.06, 0.22, 0.06);
        tuskR.position.set(-0.14, 0.48, 0.78);
        tuskR.rotation.x = Math.PI * 0.38;
        body.add(tuskL, tuskR);
      }

      if (typeId === 'boss_redback') {
        const ridge = this.createMesh(this.unitBox, accMat);
        ridge.scale.set(0.22, 0.24, 0.86);
        ridge.position.set(0, 0.76, -0.02);
        body.add(ridge);
      }

      const legPositions: readonly [number, number][] = [
        [0.2, 0.28],
        [-0.2, 0.28],
        [0.2, -0.28],
        [-0.2, -0.28],
      ];
      for (let i = 0; i < legPositions.length; i++) {
        const leg = this.createMesh(this.unitBox, accMat);
        leg.scale.set(0.15, 0.32, 0.15);
        leg.position.set(legPositions[i][0], 0.16, legPositions[i][1]);
        body.add(leg);
      }

      body.add(torso, head, snout);
      body.scale.setScalar(scaleFactor);
      bodyHeight = (cfg.isBoss ? 1.15 : 0.92) * scaleFactor;
    }

    // Status indicators
    const scaledR = r * ENEMY_VISUAL_SCALE * powerScale;
    const bleedIndicator = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const drop = new THREE.Mesh(this.unitSphere, this.matBleed);
      drop.scale.setScalar(0.12 * ENEMY_VISUAL_SCALE * 0.75);
      const a = (i / 3) * Math.PI * 2;
      drop.position.set(
        Math.cos(a) * (scaledR + 0.16),
        bodyHeight * 0.55,
        Math.sin(a) * (scaledR + 0.16)
      );
      bleedIndicator.add(drop);
    }
    bleedIndicator.visible = false;

    const slowIndicator = new THREE.Mesh(this.unitRing, this.matSlowRing);
    slowIndicator.rotation.x = -Math.PI * 0.5;
    slowIndicator.position.set(0, 0.06, 0);
    slowIndicator.scale.setScalar(scaledR + 0.24);
    slowIndicator.visible = false;

    const armorBreakIndicator = new THREE.Mesh(this.unitOcta, this.matArmorBreak);
    armorBreakIndicator.scale.set(0.34, 0.42, 0.2);
    armorBreakIndicator.position.set(0, bodyHeight + 0.26, 0);
    armorBreakIndicator.visible = false;

    const stunIndicator = new THREE.Group();
    const stunRing = new THREE.Mesh(this.unitTorus, this.matStunGold);
    stunRing.rotation.x = Math.PI * 0.5;
    stunRing.scale.setScalar(scaledR * 0.8 + 0.22);
    const starA = new THREE.Mesh(this.unitOcta, this.matStunGold);
    starA.scale.setScalar(0.19);
    starA.position.set(scaledR * 0.4 + 0.12, 0.04, 0);
    const starB = new THREE.Mesh(this.unitOcta, this.matStunGold);
    starB.scale.setScalar(0.19);
    starB.position.set(-(scaledR * 0.4 + 0.12), 0.04, 0);
    stunIndicator.add(stunRing, starA, starB);
    stunIndicator.position.set(0, bodyHeight + 0.18, 0);
    stunIndicator.visible = false;

    const hpBar = new HpBarSprite3D({
      width: cfg.isBoss ? 2.15 : 1.55,
      height: cfg.isBoss ? 0.45 : 0.36,
      canvasWidth: cfg.isBoss ? 256 : 192,
      canvasHeight: cfg.isBoss ? 60 : 52,
      fillColor: cfg.isBoss ? '#ef2630' : '#e61c34',
      textColor: '#ffffff',
      isBoss: cfg.isBoss,
      variant: cfg.isBoss ? 'boss' : 'enemy',
    });
    hpBar.sprite.position.set(0, bodyHeight + (cfg.isBoss ? 0.52 : 0.42), 0);

    root.add(bleedIndicator, slowIndicator, armorBreakIndicator, stunIndicator, hpBar.sprite);

    let statBadge: StatRewardBadgeSprite3D | null = null;
    if (statReward !== null) {
      statBadge = new StatRewardBadgeSprite3D(statReward);
      statBadge.sprite.position.set(0, bodyHeight + (cfg.isBoss ? 0.95 : 0.82), 0);
      const auraMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: STAT_BADGE_COLORS[statReward.stat].hex,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      const auraRing = new THREE.Mesh(this.unitRing, auraMat);
      auraRing.rotation.x = -Math.PI * 0.5;
      auraRing.position.set(0, 0.05, 0);
      auraRing.scale.setScalar(scaledR + 0.14);
      auraRing.renderOrder = 4;
      root.add(auraRing, statBadge.sprite);
    }

    return {
      root,
      body,
      flashMaterials,
      hpBar,
      statBadge,
      bleedIndicator,
      slowIndicator,
      armorBreakIndicator,
      stunIndicator,
      bodyHeight,
      baseScale: body.scale.y,
      isBoss: cfg.isBoss,
    };
  }

  public createCampStations(): CampStationsVisual3D {
    // 1. Campfire
    const campfireRoot = new THREE.Group();
    const stoneCount = 8;
    for (let i = 0; i < stoneCount; i++) {
      const a = (i / stoneCount) * Math.PI * 2;
      const st = this.createMesh(this.unitDodeca, this.matStone, true, true);
      st.scale.set(0.28, 0.18, 0.24);
      st.position.set(Math.cos(a) * 0.62, 0.08, Math.sin(a) * 0.62);
      st.rotation.y = a;
      campfireRoot.add(st);
    }

    const logA = this.createMesh(this.unitCylinder, this.matWood, true, true);
    logA.scale.set(0.14, 0.9, 0.14);
    logA.rotation.z = Math.PI * 0.44;
    logA.position.set(0, 0.12, 0);

    const logB = this.createMesh(this.unitCylinder, this.matWood, true, true);
    logB.scale.set(0.14, 0.9, 0.14);
    logB.rotation.z = -Math.PI * 0.44;
    logB.rotation.y = Math.PI * 0.5;
    logB.position.set(0, 0.12, 0);

    const embers = this.createMesh(this.unitDisc, this.matEmber, false, false);
    embers.rotation.x = -Math.PI * 0.5;
    embers.scale.setScalar(0.45);
    embers.position.set(0, 0.04, 0);

    const flameOuter = this.createMesh(this.unitCone, this.matFlameOuter, false, false);
    flameOuter.scale.set(0.56, 0.85, 0.56);
    flameOuter.position.set(0, 0.46, 0);

    const flameInner = this.createMesh(this.unitCone, this.matFlameInner, false, false);
    flameInner.scale.set(0.3, 0.52, 0.3);
    flameInner.position.set(0, 0.36, 0);

    const fireLight = new THREE.PointLight(0xff8c32, 2.8, 12, 1.5);
    fireLight.position.set(0, 1.35, 0);

    const sparks: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const sp = this.createMesh(this.unitSphere, this.matSpark, false, false);
      sp.scale.setScalar(i % 2 === 0 ? 0.07 : 0.05);
      sp.position.set(0, 0.5, 0);
      campfireRoot.add(sp);
      sparks.push(sp);
    }

    campfireRoot.add(logA, logB, embers, flameOuter, flameInner, fireLight);

    // 2. Blacksmith Anvil
    const anvilRoot = new THREE.Group();
    const stump = this.createMesh(this.unitCylinder, this.matWood, true, true);
    stump.scale.set(0.68, 0.42, 0.68);
    stump.position.set(0, 0.21, 0);

    const anvilBase = this.createMesh(this.unitBox, this.matDarkIron, true, true);
    anvilBase.scale.set(0.52, 0.16, 0.34);
    anvilBase.position.set(0, 0.49, 0);

    const anvilTop = this.createMesh(this.unitBox, this.matDarkIron, true, true);
    anvilTop.scale.set(0.68, 0.2, 0.3);
    anvilTop.position.set(0, 0.67, 0);

    const anvilHorn = this.createMesh(this.unitCone, this.matSteel, true, false);
    anvilHorn.rotation.z = -Math.PI * 0.5;
    anvilHorn.scale.set(0.18, 0.34, 0.2);
    anvilHorn.position.set(0.46, 0.67, 0);

    const hammerHandle = this.createMesh(this.unitCylinder, this.matWood, true, false);
    hammerHandle.rotation.z = Math.PI * 0.5;
    hammerHandle.scale.set(0.05, 0.45, 0.05);
    hammerHandle.position.set(-0.08, 0.82, 0.04);

    const hammerHead = this.createMesh(this.unitBox, this.matSteel, true, false);
    hammerHead.scale.set(0.18, 0.12, 0.12);
    hammerHead.position.set(0.12, 0.82, 0.04);

    anvilRoot.add(stump, anvilBase, anvilTop, anvilHorn, hammerHandle, hammerHead);

    // 3. Animal Kennel
    const kennelRoot = new THREE.Group();
    const deck = this.createMesh(this.unitBox, this.matWood, true, true);
    deck.scale.set(1.25, 0.1, 1.05);
    deck.position.set(0, 0.05, 0);

    const wallBack = this.createMesh(this.unitBox, this.matWood, true, true);
    wallBack.scale.set(1.18, 0.62, 0.1);
    wallBack.position.set(0, 0.38, -0.44);

    const wallL = this.createMesh(this.unitBox, this.matWood, true, true);
    wallL.scale.set(0.1, 0.62, 0.92);
    wallL.position.set(0.54, 0.38, 0);

    const wallR = this.createMesh(this.unitBox, this.matWood, true, true);
    wallR.scale.set(0.1, 0.62, 0.92);
    wallR.position.set(-0.54, 0.38, 0);

    const roofMat = this.getStdMat(0x7c3e26, 0.86, 0.04);
    const roofL = this.createMesh(this.unitBox, roofMat, true, true);
    roofL.scale.set(0.86, 0.09, 1.18);
    roofL.position.set(0.32, 0.82, 0);
    roofL.rotation.z = -0.48;

    const roofR = this.createMesh(this.unitBox, roofMat, true, true);
    roofR.scale.set(0.86, 0.09, 1.18);
    roofR.position.set(-0.32, 0.82, 0);
    roofR.rotation.z = 0.48;

    const hay = this.createMesh(
      this.unitDisc,
      this.getStdMat(0xd4a957, 0.95, 0),
      false,
      true
    );
    hay.rotation.x = -Math.PI * 0.5;
    hay.scale.setScalar(0.36);
    hay.position.set(0, 0.12, 0.08);

    kennelRoot.add(deck, wallBack, wallL, wallR, roofL, roofR, hay);

    return {
      campfireRoot,
      flameOuter,
      flameInner,
      fireLight,
      sparks,
      anvilRoot,
      kennelRoot,
    };
  }

  public createLootMesh(type: ResourceType): THREE.Group {
    const g = new THREE.Group();
    if (type === 'leather') {
      const roll = this.createMesh(this.unitCylinder, this.matLeather, true, false);
      roll.rotation.z = Math.PI * 0.5;
      roll.scale.set(0.22, 0.44, 0.22);
      const strap = this.createMesh(this.unitCylinder, this.matWood, false, false);
      strap.rotation.z = Math.PI * 0.5;
      strap.scale.set(0.24, 0.07, 0.24);
      g.add(roll, strap);
      return g;
    }

    if (type === 'iron') {
      const ore = this.createMesh(this.unitDodeca, this.matDarkIron, true, false);
      ore.scale.set(0.32, 0.28, 0.34);
      const glint = this.createMesh(this.unitOcta, this.matSteel, false, false);
      glint.scale.set(0.16, 0.16, 0.16);
      glint.position.set(0.08, 0.08, 0.06);
      g.add(ore, glint);
      return g;
    }

    // gold
    const coinA = this.createMesh(this.unitCylinder, this.matGold, true, false);
    coinA.scale.set(0.3, 0.09, 0.3);
    coinA.position.set(0, -0.04, 0);
    const coinB = this.createMesh(this.unitCylinder, this.matGold, true, false);
    coinB.scale.set(0.26, 0.09, 0.26);
    coinB.position.set(0.06, 0.06, -0.03);
    g.add(coinA, coinB);
    return g;
  }

  public dispose(): void {
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i].dispose();
    }
    this.geometries.length = 0;
    for (let i = 0; i < this.materials.length; i++) {
      this.materials[i].dispose();
    }
    this.materials.length = 0;
    this.customMatCache.clear();
  }
}
