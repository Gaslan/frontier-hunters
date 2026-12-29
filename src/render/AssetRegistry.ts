import { Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { ENEMIES } from '../core/BalanceConfig';
import type {
  CompanionId,
  EnemyTypeId,
  ResourceType,
  UnitRoleId,
  WeaponId,
  WorldObstacle,
  ZoneId,
} from '../core/types';

// Optional external PNG/sprite atlas registry (falls back to procedural 2.5D Graphics).
const textureRegistry = new Map<string, Texture>();

export function registerTexture(key: string, texture: Texture): void {
  textureRegistry.set(key, texture);
}

export function getRegisteredTexture(key: string): Texture | undefined {
  return textureRegistry.get(key);
}

export function hasRegisteredTexture(key: string): boolean {
  return textureRegistry.has(key);
}

export function clearRegisteredTextures(): void {
  textureRegistry.clear();
}

function createRegisteredSprite(
  key: string,
  anchorX = 0.5,
  anchorY = 0.5
): Sprite | null {
  const texture = textureRegistry.get(key);
  if (!texture) {
    return null;
  }
  const sprite = new Sprite(texture);
  sprite.anchor.set(anchorX, anchorY);
  return sprite;
}

const SHADOW_COLOR = 0x16140f;
const OUTLINE_COLOR = 0x201812;
const LEATHER_MAIN_COLOR = 0x624d39;
const LEATHER_DARK_COLOR = 0x433325;
const LEATHER_HIGHLIGHT_COLOR = 0x7d654d;
const LEATHER_STRAP_COLOR = 0x35261b;
const SKIN_GLOVE_COLOR = 0x4c3a2b;
const HOOD_COLOR = 0x3a2d22;
const HOOD_TRIM_COLOR = 0x564334;
const FACE_COLOR = 0xd6b798;
const SQUAD_CRIMSON_COLOR = 0xa62c2b;
const SQUAD_CRIMSON_LIGHT = 0xc93b39;
const SQUAD_CRIMSON_DARK = 0x741a19;

const WOOD_HANDLE_COLOR = 0x6e472b;
const WOOD_DARK_COLOR = 0x4a2f1a;
const WOOD_GRAIN_COLOR = 0x875c3b;
const BRASS_COLOR = 0xc8a156;
const BRASS_HIGHLIGHT = 0xe8c980;
const STEEL_BASE_COLOR = 0xbec8d2;
const STEEL_DARK_COLOR = 0x6e7884;
const STEEL_EDGE_COLOR = 0xf4f7fb;
const AXE_STEEL_COLOR = 0xb0bac5;
const RUST_IRON_COLOR = 0x6c4d3e;

// Enemy palette
const BOAR_FUR_MAIN = 0x5c3a21;
const BOAR_FUR_DARK = 0x3a2212;
const BOAR_SNOUT_COLOR = 0x7d573d;
const BOAR_TUSK_COLOR = 0xf5f0e6;

const BANDIT_RAG_MAIN = 0x3e454d;
const BANDIT_RAG_DARK = 0x272c32;
const BANDIT_HOOD_COLOR = 0x1f2328;
const BANDIT_FACE_COLOR = 0xc7b19b;
const BANDIT_CLUB_COLOR = 0x6b4d33;

// Loot palette
const LOOT_LEATHER_MAIN = 0x9c6638;
const LOOT_LEATHER_DARK = 0x6b4322;
const LOOT_LEATHER_LIGHT = 0xbf8450;
const LOOT_IRON_MAIN = 0x8b97a4;
const LOOT_IRON_DARK = 0x5a6570;
const LOOT_IRON_HIGHLIGHT = 0xd6e0e9;
const LOOT_GOLD_MAIN = 0xf4c430;
const LOOT_GOLD_RIM = 0xb8860b;
const LOOT_GOLD_SHINE = 0xfff5bd;

// Frontier-RPG HP bar palette (muted, grounded tones)
const HP_SHADOW_COLOR = 0x090705;
const HP_OUTER_FRAME_COLOR = 0x16120e;
const HP_TRACK_COLOR = 0x1b1612;
const HP_TICK_COLOR = 0x120d08;

const HP_LEADER_RIM = 0xa6854c;
const HP_LEADER_MAIN = 0x4d9c4b;
const HP_LEADER_DARK = 0x336e31;
const HP_LEADER_LIGHT = 0x7ac776;

const HP_SQUAD_RIM = 0x6b747d;
const HP_SQUAD_MAIN = 0x478f6d;
const HP_SQUAD_DARK = 0x2f634a;
const HP_SQUAD_LIGHT = 0x73bfa0;

const HP_ENEMY_RIM = 0x4a3e33;
const HP_ENEMY_MAIN = 0xb53c34;
const HP_ENEMY_DARK = 0x7d2520;
const HP_ENEMY_LIGHT = 0xd9665e;

const HP_BOSS_RIM = 0xc29346;
const HP_BOSS_MAIN = 0xc42d2d;
const HP_BOSS_DARK = 0x801c1c;
const HP_BOSS_LIGHT = 0xe35d5d;

const HP_COMPANION_RIM = 0x5c4f41;
const HP_COMPANION_MAIN = 0x3e8aa3;
const HP_COMPANION_DARK = 0x296073;
const HP_COMPANION_LIGHT = 0x6cb5cc;

// Companion palette
const HOUND_COAT_MAIN = 0xd9c29c;
const HOUND_COAT_DARK = 0xb89c72;
const HOUND_MUZZLE_COLOR = 0x362d26;
const WOLF_COAT_MAIN = 0x6f7882;
const WOLF_COAT_LIGHT = 0x9aa4ae;
const WOLF_COAT_DARK = 0x464d54;
const HAWK_SHADOW_COLOR = 0x14130f;

// Status effect palette
const BLEED_DROP_COLOR = 0xd92626;
const BLEED_DROP_DARK = 0x7f1111;
const STUN_YELLOW_COLOR = 0xfacc15;
const STUN_HIGHLIGHT_COLOR = 0xfef9c3;
const SLOW_RING_STROKE_COLOR = 0x7dd3fc;
const SLOW_RING_FILL_COLOR = 0x93c5fd;
const ARMOR_BREAK_FILL_COLOR = 0xf97316;
const ARMOR_BREAK_DARK_COLOR = 0x7c2d12;

// Squad role palettes
const ARCHER_CLOAK_MAIN = 0x3b5239;
const ARCHER_CLOAK_DARK = 0x263624;
const ARCHER_CLOAK_LIGHT = 0x4f6d4c;
const AXEMAN_FUR_COLOR = 0x7a6858;
const AXEMAN_FUR_LIGHT = 0x9b8875;
const AXEMAN_LEATHER_MAIN = 0x4f3a2a;
const TRAPPER_VEST_MAIN = 0x6e6248;
const TRAPPER_VEST_DARK = 0x473f2d;
const GUARD_STEEL_MAIN = 0x727d89;
const GUARD_STEEL_DARK = 0x424a54;
const GUARD_STEEL_LIGHT = 0xaab6c2;

export const ENEMY_HP_BAR_WIDTH = 44;
export const ENEMY_HP_BAR_HEIGHT = 8;
export const BOSS_HP_BAR_WIDTH = 76;
export const BOSS_HP_BAR_HEIGHT = 10.5;
export const LEADER_HP_BAR_WIDTH = 46;
export const LEADER_HP_BAR_HEIGHT = 8;
export const SQUAD_HP_BAR_WIDTH = 38;
export const SQUAD_HP_BAR_HEIGHT = 7;
export const COMPANION_HP_BAR_WIDTH = 26;
export const COMPANION_HP_BAR_HEIGHT = 4;

const HP_BAR_TEXT_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 8.5,
  fontWeight: '700',
  fill: 0xf3efe6,
  stroke: { color: 0x16120d, width: 2 },
  align: 'center',
});

const SQUAD_HP_BAR_TEXT_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 7.5,
  fontWeight: '700',
  fill: 0xeae6dc,
  stroke: { color: 0x16120d, width: 1.8 },
  align: 'center',
});

const BOSS_HP_BAR_TEXT_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 9.5,
  fontWeight: '800',
  fill: 0xf6ead0,
  stroke: { color: 0x16110c, width: 2.4 },
  align: 'center',
});

interface StyledHpBarOptions {
  width: number;
  height: number;
  y?: number;
  rimColor: number;
  rimWidth: number;
  fillMain: number;
  fillDark: number;
  fillLight: number;
  segments: number;
  radius: number;
  textStyle?: TextStyle;
}

function buildStyledHpBar(options: StyledHpBarOptions): {
  container: Container;
  fill: Graphics;
  hpText: Text | null;
} {
  const {
    width,
    height,
    y = 0,
    rimColor,
    rimWidth,
    fillMain,
    fillDark,
    fillLight,
    segments,
    radius,
    textStyle,
  } = options;
  const halfW = width * 0.5;
  const container = new Container();

  // Layer 1: Soft shadow + dark backing + recessed matte track
  const bg = new Graphics();
  bg.roundRect(
    -halfW - rimWidth,
    y - rimWidth + 0.9,
    width + rimWidth * 2,
    height + rimWidth * 2 + 0.4,
    radius + 0.8
  ).fill({ color: HP_SHADOW_COLOR, alpha: 0.3 });
  bg.roundRect(
    -halfW - rimWidth,
    y - rimWidth,
    width + rimWidth * 2,
    height + rimWidth * 2,
    radius + 0.5
  ).fill(HP_OUTER_FRAME_COLOR);
  bg.rect(-halfW, y, width, height).fill(HP_TRACK_COLOR);

  // Layer 2: Clean subtle 2-tone fill (left-anchored so scale.x shrinks cleanly)
  const fill = new Graphics();
  fill.rect(0, 0, width, height).fill(fillMain);
  fill
    .rect(0, height * 0.6, width, height * 0.4)
    .fill({ color: fillDark, alpha: 0.28 });
  fill
    .rect(0, 0, width, height * 0.35)
    .fill({ color: fillLight, alpha: 0.22 });
  fill.position.set(-halfW, y);

  // Layer 3: Thin clean muted rim + faint boss segment ticks
  const frame = new Graphics();
  if (segments > 1) {
    for (let i = 1; i < segments; i++) {
      const tx = -halfW + (width * i) / segments;
      frame
        .moveTo(tx, y + 0.6)
        .lineTo(tx, y + height - 0.6)
        .stroke({ width: 0.9, color: HP_TICK_COLOR, alpha: 0.2 });
    }
  }
  frame
    .roundRect(
      -halfW - rimWidth * 0.5,
      y - rimWidth * 0.5,
      width + rimWidth,
      height + rimWidth,
      radius
    )
    .stroke({ width: rimWidth, color: rimColor });
  frame
    .roundRect(
      -halfW - rimWidth - 0.3,
      y - rimWidth - 0.3,
      width + (rimWidth + 0.3) * 2,
      height + (rimWidth + 0.3) * 2,
      radius + 0.5
    )
    .stroke({ width: 0.75, color: OUTLINE_COLOR, alpha: 0.72 });

  let hpText: Text | null = null;
  container.addChild(bg, fill, frame);
  if (textStyle) {
    hpText = new Text({ text: '', style: textStyle });
    hpText.anchor.set(0.5, 0.5);
    hpText.position.set(0, y + height * 0.5);
    container.addChild(hpText);
  }

  return { container, fill, hpText };
}

const BOSS_NAME_STYLE = new TextStyle({
  fontFamily: 'system-ui, -apple-system, sans-serif',
  fontSize: 12,
  fontWeight: '800',
  fill: 0xfef3c7,
  stroke: { color: 0x1a120d, width: 3 },
});

export interface EnemyVisual {
  root: Container;
  body: Container;
  hpBarFill: Graphics;
  hpText: Text;
  flashOverlay: Graphics;
  bleedIndicator: Container;
  stunIndicator: Container;
  slowIndicator: Container;
  armorBreakIndicator: Container;
}

export interface CompanionVisual {
  root: Container;
  body: Container;
  hpBarContainer: Container | null;
  hpBarFill: Graphics | null;
}

export interface LeaderHpBarVisual {
  root: Container;
  fill: Graphics;
  hpText: Text;
}

export interface CampfirePropVisual {
  root: Container;
  halo: Graphics;
  flameOuter: Graphics;
  flameInner: Graphics;
}

export function createUnitShadow(
  radiusX = 18,
  radiusY = 9,
  isBoss = false
): Graphics {
  const shadow = new Graphics();
  // Outer soft penumbra
  shadow
    .ellipse(0, 0, radiusX, radiusY)
    .fill({ color: SHADOW_COLOR, alpha: isBoss ? 0.34 : 0.24 });
  // Grounded darker contact core
  shadow
    .ellipse(0, 0, radiusX * 0.72, radiusY * 0.68)
    .fill({ color: SHADOW_COLOR, alpha: isBoss ? 0.52 : 0.34 });
  return shadow;
}

export function createUnitBody(roleId: UnitRoleId): Container {
  const sprite = createRegisteredSprite(`unit:${roleId}`, 0.5, 0.72);
  if (sprite) {
    const wrapper = new Container();
    wrapper.addChild(sprite);
    return wrapper;
  }

  const body = new Container();

  const isArcher = roleId === 'archer';
  const isAxeman = roleId === 'axeman';
  const isTrapper = roleId === 'trapper';
  const isGuard = roleId === 'guard';

  // Flowing crimson squad scarf tail (shared squad identifier)
  const scarfTail = new Graphics();
  scarfTail
    .poly(
      isArcher
        ? [-5, -5, -18, -2, -14, 3, -19, 8, -6, 5]
        : [-6, -6, -20, -3, -16, 2.5, -22, 8, -7, 5]
    )
    .fill(SQUAD_CRIMSON_DARK)
    .stroke({ width: 1.3, color: OUTLINE_COLOR });
  scarfTail
    .moveTo(-7, -3)
    .lineTo(-17, -1)
    .stroke({ width: 1.2, color: SQUAD_CRIMSON_LIGHT, alpha: 0.65 });

  // Back accessory (quiver for archer/trapper)
  let backAccessory: Graphics | null = null;
  if (isArcher || isTrapper) {
    backAccessory = new Graphics();
    backAccessory
      .roundRect(-13, -13, 7, 17, 2)
      .fill(WOOD_DARK_COLOR)
      .stroke({ width: 1.3, color: OUTLINE_COLOR });
    backAccessory
      .moveTo(-11, -13)
      .lineTo(-11, -19)
      .moveTo(-8, -13)
      .lineTo(-8, -18)
      .stroke({ width: 1.4, color: STEEL_EDGE_COLOR });
    backAccessory
      .moveTo(-11, -18)
      .lineTo(-12.5, -16)
      .moveTo(-8, -17)
      .lineTo(-6.5, -15)
      .stroke({ width: 1.1, color: SQUAD_CRIMSON_COLOR });
  }

  // Layered leather/fur/steel pauldrons with subtle rim highlights
  const shoulders = new Graphics();
  if (isArcher) {
    shoulders
      .ellipse(0, 2, 13.5, 9.8)
      .fill(ARCHER_CLOAK_DARK)
      .stroke({ width: 1.8, color: OUTLINE_COLOR });
    shoulders
      .ellipse(-9, 1, 5, 4)
      .fill(LEATHER_MAIN_COLOR)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    shoulders
      .ellipse(9, 1, 5, 4)
      .fill(LEATHER_MAIN_COLOR)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    shoulders
      .arc(0, -1, 11, Math.PI * 1.12, Math.PI * 1.88)
      .stroke({ width: 1.2, color: ARCHER_CLOAK_LIGHT, alpha: 0.75 });
  } else if (isAxeman) {
    shoulders
      .ellipse(0, 1.5, 17.5, 12.2)
      .fill(AXEMAN_FUR_COLOR)
      .stroke({ width: 2, color: OUTLINE_COLOR });
    // Layered shaggy fur tufts
    shoulders
      .ellipse(-11, 0, 6.2, 4.6)
      .fill(AXEMAN_FUR_LIGHT)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    shoulders
      .ellipse(11, 0, 6.2, 4.6)
      .fill(AXEMAN_FUR_LIGHT)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    shoulders.circle(-11.5, -1, 1.2).fill(LEATHER_DARK_COLOR);
    shoulders.circle(11.5, -1, 1.2).fill(LEATHER_DARK_COLOR);
  } else if (isTrapper) {
    shoulders
      .ellipse(0, 2, 14.5, 10.2)
      .fill(TRAPPER_VEST_DARK)
      .stroke({ width: 1.9, color: OUTLINE_COLOR });
    shoulders
      .ellipse(-10, 1.5, 5.2, 4.2)
      .fill(AXEMAN_FUR_COLOR)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    shoulders
      .ellipse(10, 1.5, 5.2, 4.2)
      .fill(AXEMAN_FUR_COLOR)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
  } else if (isGuard) {
    shoulders
      .ellipse(0, 1.5, 18.5, 12.8)
      .fill(GUARD_STEEL_DARK)
      .stroke({ width: 2.1, color: OUTLINE_COLOR });
    shoulders
      .circle(-13.5, 1, 6.2)
      .fill(GUARD_STEEL_MAIN)
      .stroke({ width: 1.5, color: OUTLINE_COLOR });
    shoulders
      .circle(13.5, 1, 6.2)
      .fill(GUARD_STEEL_MAIN)
      .stroke({ width: 1.5, color: OUTLINE_COLOR });
    // Pauldron sheen & brass rivets
    shoulders
      .arc(-13.5, 1, 4, Math.PI * 1.1, Math.PI * 1.85)
      .stroke({ width: 1.3, color: STEEL_EDGE_COLOR, alpha: 0.78 });
    shoulders
      .arc(13.5, 1, 4, Math.PI * 1.1, Math.PI * 1.85)
      .stroke({ width: 1.3, color: STEEL_EDGE_COLOR, alpha: 0.78 });
    shoulders.circle(-13.5, 3, 1.1).fill(BRASS_COLOR);
    shoulders.circle(13.5, 3, 1.1).fill(BRASS_COLOR);
  } else {
    // Leader: layered frontier leather + fur-trimmed pauldrons
    shoulders
      .ellipse(0, 2, 16, 11.4)
      .fill(LEATHER_DARK_COLOR)
      .stroke({ width: 2, color: OUTLINE_COLOR });
    shoulders
      .ellipse(-11.5, 1.2, 6, 4.6)
      .fill(AXEMAN_FUR_COLOR)
      .stroke({ width: 1.3, color: OUTLINE_COLOR });
    shoulders
      .ellipse(11.5, 1.2, 6, 4.6)
      .fill(AXEMAN_FUR_COLOR)
      .stroke({ width: 1.3, color: OUTLINE_COLOR });
    shoulders
      .arc(-11.5, 1.2, 4, Math.PI * 1.1, Math.PI * 1.85)
      .stroke({ width: 1.1, color: AXEMAN_FUR_LIGHT, alpha: 0.75 });
    shoulders
      .arc(11.5, 1.2, 4, Math.PI * 1.1, Math.PI * 1.85)
      .stroke({ width: 1.1, color: AXEMAN_FUR_LIGHT, alpha: 0.75 });
  }

  // Torso with layered 2.5D shading, belt & buckle
  const torso = new Graphics();
  if (isArcher) {
    torso
      .roundRect(-8.8, -7, 17.6, 16.5, 5)
      .fill(ARCHER_CLOAK_MAIN)
      .stroke({ width: 1.8, color: OUTLINE_COLOR });
    torso
      .roundRect(-8.2, 4, 16.4, 5, 2)
      .fill(ARCHER_CLOAK_DARK);
    torso
      .moveTo(-7, -5)
      .lineTo(6.5, 7.5)
      .stroke({ width: 2.2, color: LEATHER_STRAP_COLOR });
    torso.rect(-8.5, 3, 17, 2.8).fill(LEATHER_DARK_COLOR);
    torso.rect(-1.8, 2.6, 3.6, 3.6).fill(BRASS_COLOR);
  } else if (isAxeman) {
    torso
      .roundRect(-11.8, -7.5, 23.6, 18.5, 6)
      .fill(AXEMAN_LEATHER_MAIN)
      .stroke({ width: 2, color: OUTLINE_COLOR });
    torso
      .roundRect(-10.5, -7, 21, 6.2, 3)
      .fill(AXEMAN_FUR_COLOR)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    torso.rect(-11, 4.5, 22, 3.6).fill(LEATHER_STRAP_COLOR);
    torso.roundRect(-3, 3.8, 6, 5, 1.2).fill(BRASS_COLOR).stroke({ width: 0.8, color: OUTLINE_COLOR });
    torso.circle(0, 6.3, 1.1).fill(BRASS_HIGHLIGHT);
  } else if (isTrapper) {
    torso
      .roundRect(-9.8, -7, 19.6, 17.5, 5)
      .fill(TRAPPER_VEST_MAIN)
      .stroke({ width: 1.9, color: OUTLINE_COLOR });
    torso
      .rect(-9.6, 3, 19.2, 4.2)
      .fill(LEATHER_STRAP_COLOR)
      .stroke({ width: 1, color: OUTLINE_COLOR });
    torso.roundRect(-7, 2.5, 4.8, 5.4, 1.2).fill(LEATHER_MAIN_COLOR).stroke({ width: 0.9, color: OUTLINE_COLOR });
    torso.roundRect(2.2, 2.5, 4.8, 5.4, 1.2).fill(LEATHER_MAIN_COLOR).stroke({ width: 0.9, color: OUTLINE_COLOR });
    torso.circle(-4.6, 4.2, 0.8).fill(BRASS_COLOR);
    torso.circle(4.6, 4.2, 0.8).fill(BRASS_COLOR);
  } else if (isGuard) {
    torso
      .roundRect(-12.2, -8, 24.4, 19.5, 5)
      .fill(GUARD_STEEL_MAIN)
      .stroke({ width: 2.1, color: OUTLINE_COLOR });
    // Lower cuirass shadow & steel breastplate highlight
    torso.roundRect(-11.2, 4.5, 22.4, 6, 3).fill(GUARD_STEEL_DARK);
    torso
      .moveTo(-8.5, -5)
      .lineTo(8.5, -5)
      .moveTo(0, -5)
      .lineTo(0, 8)
      .stroke({ width: 1.8, color: GUARD_STEEL_LIGHT, alpha: 0.78 });
    torso.circle(-7.5, -1, 1).fill(STEEL_EDGE_COLOR);
    torso.circle(7.5, -1, 1).fill(STEEL_EDGE_COLOR);
    torso.circle(0, 1.5, 2.4).fill(BRASS_COLOR).stroke({ width: 0.8, color: OUTLINE_COLOR });
  } else {
    torso
      .roundRect(-10.5, -7, 21, 17.5, 6)
      .fill(LEATHER_MAIN_COLOR)
      .stroke({ width: 2, color: OUTLINE_COLOR });
    // Subtle chest highlight & lower shadow
    torso.roundRect(-9.2, -6, 18.4, 5.5, 3).fill({ color: LEATHER_HIGHLIGHT_COLOR, alpha: 0.45 });
    torso.roundRect(-9.5, 4.5, 19, 5, 2.5).fill({ color: LEATHER_DARK_COLOR, alpha: 0.55 });
    // Crossed leather bandolier + brass clasp
    torso
      .moveTo(-8.5, -5)
      .lineTo(7.5, 8)
      .stroke({ width: 2.8, color: LEATHER_STRAP_COLOR });
    torso
      .circle(0, 1.5, 2.4)
      .fill(BRASS_COLOR)
      .stroke({ width: 0.8, color: OUTLINE_COLOR });
    torso.circle(-0.5, 1, 0.9).fill(BRASS_HIGHLIGHT);
  }

  // Prominent layered crimson/burgundy squad scarf around neck
  const scarfWidth = isGuard ? 25 : isAxeman ? 24 : isArcher ? 20 : 23;
  const scarf = new Graphics();
  scarf
    .roundRect(-scarfWidth * 0.5, -10.5, scarfWidth, 8.6, 4.2)
    .fill(SQUAD_CRIMSON_COLOR)
    .stroke({ width: 1.6, color: OUTLINE_COLOR });
  scarf
    .moveTo(-scarfWidth * 0.34, -8)
    .lineTo(scarfWidth * 0.34, -8)
    .stroke({ width: 1.5, color: SQUAD_CRIMSON_LIGHT, alpha: 0.82, cap: 'round' });
  scarf
    .moveTo(-scarfWidth * 0.25, -4.5)
    .lineTo(scarfWidth * 0.25, -4.5)
    .stroke({ width: 1.2, color: SQUAD_CRIMSON_DARK, alpha: 0.72, cap: 'round' });

  // Head & detailed headgear
  const head = new Graphics();
  head
    .circle(0, -14.2, isArcher ? 8 : 8.6)
    .fill(FACE_COLOR)
    .stroke({ width: 1.8, color: OUTLINE_COLOR });

  if (isArcher) {
    head
      .arc(0, -14.8, 8.8, Math.PI * 0.92, Math.PI * 2.08)
      .fill(ARCHER_CLOAK_DARK)
      .stroke({ width: 1.6, color: OUTLINE_COLOR });
    head
      .poly([-8, -16, -13, -21.5, -2, -21.5])
      .fill(ARCHER_CLOAK_DARK)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    // Small crimson ranger feather
    head
      .poly([5, -21, 11, -25, 7, -18])
      .fill(SQUAD_CRIMSON_LIGHT)
      .stroke({ width: 0.9, color: OUTLINE_COLOR });
  } else if (isAxeman) {
    head
      .arc(0, -14.8, 9.2, Math.PI * 0.94, Math.PI * 2.06)
      .fill(AXEMAN_FUR_COLOR)
      .stroke({ width: 1.6, color: OUTLINE_COLOR });
    head
      .arc(0, -15, 9.2, Math.PI * 1.15, Math.PI * 1.85)
      .stroke({ width: 2.1, color: AXEMAN_FUR_LIGHT });
    head
      .arc(0, -11.4, 6.4, 0.08 * Math.PI, 0.92 * Math.PI)
      .fill(WOOD_DARK_COLOR)
      .stroke({ width: 1.1, color: OUTLINE_COLOR });
  } else if (isTrapper) {
    head
      .ellipse(0, -19.2, 13, 3.8)
      .fill(TRAPPER_VEST_DARK)
      .stroke({ width: 1.5, color: OUTLINE_COLOR });
    head
      .roundRect(-6.8, -24.5, 13.6, 6.4, 3)
      .fill(TRAPPER_VEST_MAIN)
      .stroke({ width: 1.4, color: OUTLINE_COLOR });
    // Crimson hatband
    head.rect(-6.5, -19.5, 13, 2).fill(SQUAD_CRIMSON_COLOR);
  } else if (isGuard) {
    head
      .arc(0, -15.2, 9.8, Math.PI * 0.92, Math.PI * 2.08)
      .fill(GUARD_STEEL_MAIN)
      .stroke({ width: 1.8, color: OUTLINE_COLOR });
    head
      .arc(0, -15.2, 7.6, Math.PI * 1.15, Math.PI * 1.72)
      .stroke({ width: 1.6, color: STEEL_EDGE_COLOR, alpha: 0.72 });
    head
      .roundRect(-11.5, -17.2, 23, 3.4, 1.5)
      .fill(GUARD_STEEL_DARK)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    head
      .rect(-1.6, -23.5, 3.2, 8)
      .fill(SQUAD_CRIMSON_COLOR)
      .stroke({ width: 0.9, color: OUTLINE_COLOR });
  } else {
    head
      .arc(0, -14.8, 9.2, Math.PI * 0.94, Math.PI * 2.06)
      .fill(HOOD_COLOR)
      .stroke({ width: 1.7, color: OUTLINE_COLOR });
    head
      .arc(0, -14.8, 8.6, Math.PI * 1.05, Math.PI * 1.95)
      .stroke({ width: 1.6, color: HOOD_TRIM_COLOR });
  }

  head.circle(2.5, -13.6, 1.15).fill(OUTLINE_COLOR);
  head.circle(-1.2, -13.6, 1.15).fill(OUTLINE_COLOR);

  if (backAccessory) {
    body.addChild(backAccessory);
  }
  body.addChild(scarfTail, shoulders, torso, scarf, head);
  return body;
}

export function createLeaderBody(): Container {
  return createUnitBody('leader');
}

export function createUnitHpBarVisual(isLeader = true): LeaderHpBarVisual {
  const bar = isLeader
    ? buildStyledHpBar({
        width: LEADER_HP_BAR_WIDTH,
        height: LEADER_HP_BAR_HEIGHT,
        rimColor: HP_LEADER_RIM,
        rimWidth: 1,
        fillMain: HP_LEADER_MAIN,
        fillDark: HP_LEADER_DARK,
        fillLight: HP_LEADER_LIGHT,
        segments: 0,
        radius: 2,
        textStyle: HP_BAR_TEXT_STYLE,
      })
    : buildStyledHpBar({
        width: SQUAD_HP_BAR_WIDTH,
        height: SQUAD_HP_BAR_HEIGHT,
        rimColor: HP_SQUAD_RIM,
        rimWidth: 1,
        fillMain: HP_SQUAD_MAIN,
        fillDark: HP_SQUAD_DARK,
        fillLight: HP_SQUAD_LIGHT,
        segments: 0,
        radius: 1.8,
        textStyle: SQUAD_HP_BAR_TEXT_STYLE,
      });

  return {
    root: bar.container,
    fill: bar.fill,
    hpText: bar.hpText as Text,
  };
}

export function createLeaderHpBarVisual(): LeaderHpBarVisual {
  return createUnitHpBarVisual(true);
}

export function createGlovedHand(): Graphics {
  const hand = new Graphics();
  hand
    .circle(0, 0, 5.2)
    .fill(SKIN_GLOVE_COLOR)
    .stroke({ width: 1.6, color: OUTLINE_COLOR });
  hand.circle(-1.2, -1.2, 1.5).fill({ color: LEATHER_HIGHLIGHT_COLOR, alpha: 0.45 });
  return hand;
}

export function createHuntingKnifeGraphic(): Graphics {
  const knife = new Graphics();

  // Pommel + wrapped wood grip
  knife.circle(-8.6, 0, 2.2).fill(BRASS_COLOR).stroke({ width: 0.9, color: OUTLINE_COLOR });
  knife
    .roundRect(-8, -2.2, 10, 4.4, 1.5)
    .fill(WOOD_HANDLE_COLOR)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  knife
    .moveTo(-5, -2)
    .lineTo(-5, 2)
    .moveTo(-2, -2)
    .lineTo(-2, 2)
    .stroke({ width: 0.9, color: WOOD_DARK_COLOR });

  // Brass crossguard
  knife
    .roundRect(1.5, -4.8, 3.2, 9.6, 1)
    .fill(BRASS_COLOR)
    .stroke({ width: 1, color: OUTLINE_COLOR });

  // Beveled steel blade with metallic glint
  knife
    .poly([4.4, -3.1, 18.5, -1.8, 25.5, 0, 17, 3.1, 4.4, 2.8])
    .fill(STEEL_BASE_COLOR)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  knife
    .poly([4.6, -2.6, 18, -1.5, 24.5, 0, 4.6, 0])
    .fill({ color: STEEL_DARK_COLOR, alpha: 0.45 });
  knife
    .moveTo(5, 2)
    .lineTo(17, 2.3)
    .lineTo(24.5, 0.2)
    .stroke({ width: 1.3, color: STEEL_EDGE_COLOR, alpha: 0.98 });

  return knife;
}

export function createHandAxeGraphic(): Graphics {
  const axe = new Graphics();

  axe
    .roundRect(-6, -2.2, 34, 4.4, 1.8)
    .fill(WOOD_HANDLE_COLOR)
    .stroke({ width: 1.3, color: OUTLINE_COLOR });
  axe
    .moveTo(-2, -0.9)
    .lineTo(24, -0.9)
    .stroke({ width: 0.9, color: WOOD_GRAIN_COLOR, alpha: 0.7 });

  axe
    .roundRect(-7, -2.8, 6.2, 5.6, 1.5)
    .fill(WOOD_DARK_COLOR)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });

  // Forged bearded axe head
  axe
    .poly([
      19, -2.5,
      26.5, -3,
      29.5, -11.5,
      24, -15,
      15.8, -11.8,
      17.5, -2.5,
    ])
    .fill(AXE_STEEL_COLOR)
    .stroke({ width: 1.4, color: OUTLINE_COLOR });
  axe
    .poly([19.2, -3.5, 24.5, -4, 23, -10.5, 17.5, -9.2])
    .fill({ color: STEEL_DARK_COLOR, alpha: 0.38 });
  axe
    .moveTo(28.7, -11)
    .quadraticCurveTo(25.2, -15.4, 16.4, -11.4)
    .stroke({ width: 1.7, color: STEEL_EDGE_COLOR, alpha: 0.98 });

  // Brass collar band
  axe
    .rect(20.5, -3.4, 4.2, 6.8)
    .fill(BRASS_COLOR)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  axe.moveTo(21.4, -2.6).lineTo(21.4, 2.6).stroke({ width: 0.9, color: BRASS_HIGHLIGHT });

  return axe;
}

export function createShortBowGraphic(): Graphics {
  const bow = new Graphics();

  // Taut bowstring
  bow
    .moveTo(-2, -16.5)
    .lineTo(-5.5, 0)
    .lineTo(-2, 16.5)
    .stroke({ width: 1.2, color: 0xe8e1cc, alpha: 0.92 });

  // Recurve wooden stave + grain highlight
  bow
    .moveTo(-2, -16.5)
    .quadraticCurveTo(10.5, -8, 10.5, 0)
    .quadraticCurveTo(10.5, 8, -2, 16.5)
    .stroke({ width: 3.9, color: WOOD_HANDLE_COLOR, cap: 'round' });
  bow
    .moveTo(-2, -16.5)
    .quadraticCurveTo(10.5, -8, 10.5, 0)
    .quadraticCurveTo(10.5, 8, -2, 16.5)
    .stroke({ width: 1.3, color: OUTLINE_COLOR, cap: 'round', alpha: 0.65 });
  // Brass limb tips
  bow.circle(-2, -16.5, 1.8).fill(BRASS_COLOR).stroke({ width: 0.7, color: OUTLINE_COLOR });
  bow.circle(-2, 16.5, 1.8).fill(BRASS_COLOR).stroke({ width: 0.7, color: OUTLINE_COLOR });

  // Crimson grip wrap
  bow
    .roundRect(8.2, -4.2, 3.8, 8.4, 1)
    .fill(SQUAD_CRIMSON_COLOR)
    .stroke({ width: 0.9, color: OUTLINE_COLOR });

  // Nocked steel-tipped arrow along +X
  bow
    .moveTo(-5.5, 0)
    .lineTo(19.5, 0)
    .stroke({ width: 1.8, color: WOOD_DARK_COLOR });
  bow
    .poly([25, 0, 17, -3, 17, 3])
    .fill(STEEL_EDGE_COLOR)
    .stroke({ width: 0.9, color: OUTLINE_COLOR });
  bow
    .moveTo(-5.5, 0)
    .lineTo(-9.5, -2.8)
    .moveTo(-5.5, 0)
    .lineTo(-9.5, 2.8)
    .stroke({ width: 1.3, color: SQUAD_CRIMSON_LIGHT });

  return bow;
}

export function createHeavyAxeGraphic(): Graphics {
  const axe = new Graphics();

  // Long thick haft with pommel & leather grip
  axe.circle(-11, 0, 3).fill(BRASS_COLOR).stroke({ width: 1.1, color: OUTLINE_COLOR });
  axe
    .roundRect(-10, -2.8, 45, 5.6, 2)
    .fill(WOOD_DARK_COLOR)
    .stroke({ width: 1.4, color: OUTLINE_COLOR });
  axe.rect(-6, -2.8, 9, 5.6).fill(SQUAD_CRIMSON_DARK);
  axe
    .moveTo(4, -1.1)
    .lineTo(28, -1.1)
    .stroke({ width: 1, color: WOOD_GRAIN_COLOR, alpha: 0.65 });

  // Brass collar reinforcement
  axe
    .rect(21.5, -4, 5.5, 8)
    .fill(BRASS_COLOR)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });

  // Broad double-bitted steel blades
  axe
    .poly([21.5, -3.5, 30.5, -4.2, 34.8, -14.5, 27.5, -18.8, 16.5, -14.2, 19.2, -3.5])
    .fill(AXE_STEEL_COLOR)
    .stroke({ width: 1.5, color: OUTLINE_COLOR });
  axe
    .poly([21.5, 3.5, 30.5, 4.2, 34.8, 14.5, 27.5, 18.8, 16.5, 14.2, 19.2, 3.5])
    .fill(AXE_STEEL_COLOR)
    .stroke({ width: 1.5, color: OUTLINE_COLOR });
  // Inner bevel shadow
  axe.poly([21.5, -4.5, 28, -5, 26.5, -12, 20.2, -11]).fill({ color: STEEL_DARK_COLOR, alpha: 0.42 });
  axe.poly([21.5, 4.5, 28, 5, 26.5, 12, 20.2, 11]).fill({ color: STEEL_DARK_COLOR, alpha: 0.42 });

  // Gleaming sharpened edges
  axe
    .moveTo(33.8, -13.6)
    .quadraticCurveTo(27.5, -19, 17.4, -13.5)
    .moveTo(33.8, 13.6)
    .quadraticCurveTo(27.5, 19, 17.4, 13.5)
    .stroke({ width: 1.7, color: STEEL_EDGE_COLOR, alpha: 0.98 });

  return axe;
}

export function createIronMaceGraphic(): Graphics {
  const mace = new Graphics();

  // Iron-bound handle + grip wrap
  mace
    .roundRect(-8, -2.4, 30, 4.8, 1.8)
    .fill(WOOD_DARK_COLOR)
    .stroke({ width: 1.3, color: OUTLINE_COLOR });
  mace.rect(-4, -2.4, 7, 4.8).fill(LEATHER_MAIN_COLOR);
  mace
    .roundRect(-9, -3, 5.8, 6, 1.5)
    .fill(GUARD_STEEL_DARK)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  mace.rect(14, -3.2, 3.6, 6.4).fill(BRASS_COLOR).stroke({ width: 0.9, color: OUTLINE_COLOR });

  // Heavy flanged iron head + tempered spikes
  mace
    .circle(23, 0, 8.6)
    .fill(GUARD_STEEL_MAIN)
    .stroke({ width: 1.6, color: OUTLINE_COLOR });
  mace
    .circle(23, 0, 6.2)
    .fill(STEEL_DARK_COLOR);
  mace
    .poly([23, -13, 25.8, -7.2, 20.2, -7.2])
    .poly([23, 13, 25.8, 7.2, 20.2, 7.2])
    .poly([36.2, 0, 30.2, -2.7, 30.2, 2.7])
    .poly([32, -9, 29.4, -3.5, 25.8, -6.8])
    .poly([32, 9, 29.4, 3.5, 25.8, 6.8])
    .fill(STEEL_EDGE_COLOR)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  mace.circle(24.5, -2.4, 2.3).fill({ color: STEEL_EDGE_COLOR, alpha: 0.9 });

  return mace;
}

export function createHuntingSpearGraphic(): Graphics {
  const spear = new Graphics();

  // Butt cap + long ash shaft
  spear
    .poly([-17, 0, -13, -2.4, -13, 2.4])
    .fill(GUARD_STEEL_MAIN)
    .stroke({ width: 0.9, color: OUTLINE_COLOR });
  spear
    .roundRect(-14, -2, 46, 4, 1.6)
    .fill(WOOD_HANDLE_COLOR)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  spear
    .moveTo(-10, -0.8)
    .lineTo(24, -0.8)
    .stroke({ width: 0.8, color: WOOD_GRAIN_COLOR, alpha: 0.72 });

  // Crimson binding wrap + brass ferrule
  spear
    .rect(23, -2.9, 6.2, 5.8)
    .fill(SQUAD_CRIMSON_COLOR)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  spear
    .rect(29, -2.8, 2.6, 5.6)
    .fill(BRASS_COLOR)
    .stroke({ width: 0.9, color: OUTLINE_COLOR });

  // Leaf-shaped steel spearhead with crisp central ridge
  spear
    .poly([31, -2.8, 37, -5.6, 49.5, 0, 37, 5.6, 31, 2.8])
    .fill(STEEL_BASE_COLOR)
    .stroke({ width: 1.3, color: OUTLINE_COLOR });
  spear
    .poly([31, 0, 37, -5.1, 48.5, 0])
    .fill({ color: STEEL_DARK_COLOR, alpha: 0.36 });
  spear
    .moveTo(31.5, 0)
    .lineTo(47.5, 0)
    .stroke({ width: 1.4, color: STEEL_EDGE_COLOR, alpha: 0.98 });

  return spear;
}

export function createWeaponGraphic(weaponId: WeaponId): Container {
  const sprite = createRegisteredSprite(`weapon:${weaponId}`, 0.25, 0.5);
  if (sprite) {
    return sprite;
  }

  switch (weaponId) {
    case 'hunting_knife':
      return createHuntingKnifeGraphic();
    case 'hand_axe':
      return createHandAxeGraphic();
    case 'short_bow':
      return createShortBowGraphic();
    case 'heavy_axe':
      return createHeavyAxeGraphic();
    case 'iron_mace':
      return createIronMaceGraphic();
    case 'hunting_spear':
      return createHuntingSpearGraphic();
  }
}

function createWildBoarBody(): { body: Container; flashOverlay: Graphics } {
  const body = new Container();

  const boar = new Graphics();
  boar
    .roundRect(-12, 4, 5, 8, 2)
    .fill(BOAR_FUR_DARK)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  boar
    .roundRect(6, 4, 5, 8, 2)
    .fill(BOAR_FUR_DARK)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  boar
    .ellipse(-1, -2, 18.2, 12.2)
    .fill(BOAR_FUR_MAIN)
    .stroke({ width: 1.8, color: OUTLINE_COLOR });
  // Lower belly shading
  boar.ellipse(-1, 4, 14, 5).fill({ color: BOAR_FUR_DARK, alpha: 0.45 });
  boar
    .ellipse(-2, -9.2, 12.5, 4.6)
    .fill(BOAR_FUR_DARK)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  boar
    .poly([7, -12, 12, -16.5, 13.5, -10])
    .fill(BOAR_FUR_DARK)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  boar
    .ellipse(15.2, 0, 5.6, 4.6)
    .fill(BOAR_SNOUT_COLOR)
    .stroke({ width: 1.4, color: OUTLINE_COLOR });
  boar.circle(17, -1, 1).fill(OUTLINE_COLOR);
  boar.circle(17, 1.5, 1).fill(OUTLINE_COLOR);
  boar
    .poly([12, 3, 21.5, -2.5, 16, 5])
    .fill(BOAR_TUSK_COLOR)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  boar
    .poly([11, -4, 19.5, -8.5, 15, -3])
    .fill(BOAR_TUSK_COLOR)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  boar.circle(9.5, -5.5, 1.6).fill(OUTLINE_COLOR);

  const flashOverlay = new Graphics();
  flashOverlay.ellipse(-1, -2, 19, 13).fill(0xffffff);
  flashOverlay.alpha = 0;

  body.addChild(boar, flashOverlay);
  return { body, flashOverlay };
}

function createBanditRookieBody(): { body: Container; flashOverlay: Graphics } {
  const body = new Container();

  const bandit = new Graphics();
  bandit
    .ellipse(0, 2, 14.5, 10.2)
    .fill(BANDIT_RAG_DARK)
    .stroke({ width: 1.8, color: OUTLINE_COLOR });
  bandit
    .roundRect(-9.5, -7, 19, 17, 5)
    .fill(BANDIT_RAG_MAIN)
    .stroke({ width: 1.8, color: OUTLINE_COLOR });
  bandit
    .moveTo(-7.5, -5)
    .lineTo(7.5, 8)
    .stroke({ width: 2.3, color: RUST_IRON_COLOR });
  bandit
    .circle(0, -14, 8)
    .fill(BANDIT_FACE_COLOR)
    .stroke({ width: 1.6, color: OUTLINE_COLOR });
  bandit
    .arc(0, -14.5, 8.6, Math.PI * 0.9, Math.PI * 2.1)
    .fill(BANDIT_HOOD_COLOR)
    .stroke({ width: 1.4, color: OUTLINE_COLOR });
  bandit
    .roundRect(-6.5, -12, 13, 4.5, 2)
    .fill(BANDIT_RAG_DARK)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  bandit.circle(-2.2, -14, 1.1).fill(OUTLINE_COLOR);
  bandit.circle(2.4, -14, 1.1).fill(OUTLINE_COLOR);
  bandit
    .roundRect(10, -10, 4.6, 18, 2)
    .fill(BANDIT_CLUB_COLOR)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  bandit
    .circle(12.2, -10, 3.8)
    .fill(RUST_IRON_COLOR)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });

  const flashOverlay = new Graphics();
  flashOverlay.roundRect(-11, -8, 22, 20, 5).fill(0xffffff);
  flashOverlay.circle(0, -14, 9).fill(0xffffff);
  flashOverlay.alpha = 0;

  body.addChild(bandit, flashOverlay);
  return { body, flashOverlay };
}

function createQuadrupedBody(
  furMain: number,
  furDark: number,
  accent: number,
  scale: number,
  eyeColor = OUTLINE_COLOR,
  withMane = false,
  withRedStripe = false
): { body: Container; flashOverlay: Graphics } {
  const body = new Container();
  const g = new Graphics();

  g.moveTo(-16, -2)
    .lineTo(-25, -7.5)
    .stroke({ width: 3.8, color: furDark, cap: 'round' });

  g.roundRect(-13, 5, 5, 9, 2)
    .fill(furDark)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  g.roundRect(7, 5, 5, 9, 2)
    .fill(furDark)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });

  g.ellipse(-1, -1, 18.4, 12.2)
    .fill(furMain)
    .stroke({ width: 1.8, color: OUTLINE_COLOR });
  // Grounded belly shadow
  g.ellipse(-1, 5.2, 13.5, 4.4).fill({ color: furDark, alpha: 0.44 });

  if (withMane) {
    // Layered alpha wolf ruff/mane
    g.ellipse(8.2, -4, 11.5, 11.2)
      .fill(furDark)
      .stroke({ width: 1.5, color: OUTLINE_COLOR });
    g.poly([1, -13, 6, -18, 9, -11, 14, -17, 15, -9]).fill(furDark);
  }

  if (withRedStripe) {
    // Crimson dorsal ridge + battle scars for Redback Alpha Wolf
    g.poly([-16, -6, -4, -15, 10, -12.5, 13.5, -6, -2, -5])
      .fill(accent)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    g.moveTo(-8, -8).lineTo(-2, -11).moveTo(2, -7).lineTo(7, -10).stroke({ width: 1.1, color: 0xfca5a5, alpha: 0.65 });
  } else {
    g.ellipse(-2, -8.5, 11, 4.2)
      .fill(furDark)
      .stroke({ width: 1, color: OUTLINE_COLOR });
  }

  g.circle(13, -5, 8.6)
    .fill(furMain)
    .stroke({ width: 1.6, color: OUTLINE_COLOR });
  g.poly([9, -12, 12, -20.5, 16, -12])
    .fill(furDark)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  g.poly([14, -11, 19.5, -18.5, 20, -10])
    .fill(furDark)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });

  g.ellipse(20.2, -3, 5.6, 3.9)
    .fill(accent === 0xa62c2b ? furDark : accent)
    .stroke({ width: 1.3, color: OUTLINE_COLOR });
  g.circle(23.8, -3.5, 1.5).fill(OUTLINE_COLOR);

  if (withRedStripe) {
    // White fangs for Redback Boss
    g.poly([18, 0.2, 20, 4, 21.5, 0]).fill(BOAR_TUSK_COLOR);
  }

  g.circle(15.5, -6.8, 1.8).fill(eyeColor);

  const flashOverlay = new Graphics();
  flashOverlay.ellipse(0, -2, 22, 14).fill(0xffffff);
  flashOverlay.alpha = 0;

  body.addChild(g, flashOverlay);
  body.scale.set(scale);
  return { body, flashOverlay };
}

function createHumanoidEnemyBody(
  cloakMain: number,
  cloakDark: number,
  helmColor: number,
  weaponKind: 'club' | 'bow' | 'greataxe' | 'shield' | 'dualmace' | 'spear',
  scale: number,
  accentColor = BRASS_COLOR,
  bossDetail?: 'ironjaw' | 'juggernaut' | 'frost_warlord'
): { body: Container; flashOverlay: Graphics } {
  const body = new Container();
  const g = new Graphics();

  // Optional fur mantle behind boss shoulders
  if (bossDetail === 'frost_warlord') {
    g.ellipse(0, 1, 21, 13.5)
      .fill(0xcbd5e1)
      .stroke({ width: 1.8, color: OUTLINE_COLOR });
  } else if (bossDetail === 'ironjaw') {
    g.ellipse(0, 1.5, 19, 12.2)
      .fill(0x52453a)
      .stroke({ width: 1.8, color: OUTLINE_COLOR });
  }

  // Shoulders
  g.ellipse(0, 2, 15.2, 10.6)
    .fill(cloakDark)
    .stroke({ width: 1.9, color: OUTLINE_COLOR });

  // Spiked / layered boss pauldrons
  if (bossDetail) {
    const pColor = bossDetail === 'frost_warlord' ? 0x6b7f96 : bossDetail === 'juggernaut' ? 0x6d5243 : 0x525b66;
    g.circle(-13.5, 1, 6.2).fill(pColor).stroke({ width: 1.5, color: OUTLINE_COLOR });
    g.circle(13.5, 1, 6.2).fill(pColor).stroke({ width: 1.5, color: OUTLINE_COLOR });
    // Spikes
    g.poly([-18, -1, -22, -7, -14, -4]).fill(STEEL_BASE_COLOR).stroke({ width: 1, color: OUTLINE_COLOR });
    g.poly([18, -1, 22, -7, 14, -4]).fill(STEEL_BASE_COLOR).stroke({ width: 1, color: OUTLINE_COLOR });
  }

  // Torso armor/tunic
  g.roundRect(-10.6, -7.5, 21.2, 18.2, 5)
    .fill(cloakMain)
    .stroke({ width: 1.9, color: OUTLINE_COLOR });
  g.roundRect(-9.6, 5, 19.2, 5, 2.5).fill({ color: cloakDark, alpha: 0.6 });

  // Belt / sash
  g.moveTo(-8, -5)
    .lineTo(8, 8)
    .stroke({ width: 2.4, color: accentColor });

  // Head & helm/hood
  g.circle(0, -14.5, 8.2)
    .fill(BANDIT_FACE_COLOR)
    .stroke({ width: 1.6, color: OUTLINE_COLOR });
  g.arc(0, -15, 8.9, Math.PI * 0.9, Math.PI * 2.1)
    .fill(helmColor)
    .stroke({ width: 1.5, color: OUTLINE_COLOR });
  g.roundRect(-6.5, -12, 13, 4.5, 2)
    .fill(cloakDark)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  g.circle(-2.2, -14.5, 1.2).fill(bossDetail === 'frost_warlord' ? 0x38bdf8 : OUTLINE_COLOR);
  g.circle(2.4, -14.5, 1.2).fill(bossDetail === 'frost_warlord' ? 0x38bdf8 : OUTLINE_COLOR);

  if (bossDetail === 'juggernaut') {
    // Horned bronze canyon crest
    g.poly([-8, -19, -15, -26, -5, -21]).fill(0xb45309).stroke({ width: 1.1, color: OUTLINE_COLOR });
    g.poly([8, -19, 15, -26, 5, -21]).fill(0xb45309).stroke({ width: 1.1, color: OUTLINE_COLOR });
  }

  if (weaponKind === 'bow') {
    g.moveTo(11, -15)
      .quadraticCurveTo(19, -5, 11, 5)
      .stroke({ width: 2.8, color: WOOD_HANDLE_COLOR, cap: 'round' });
    g.moveTo(11, -15)
      .lineTo(11, 5)
      .stroke({ width: 1, color: 0xe5dec9 });
  } else if (weaponKind === 'shield') {
    g.roundRect(-19, -11, 9.2, 21.5, 3)
      .fill(GUARD_STEEL_MAIN)
      .stroke({ width: 1.6, color: OUTLINE_COLOR });
    g.circle(-14.4, -0.5, 2.3).fill(BRASS_COLOR);
    g.roundRect(10.5, -11, 4.2, 19, 1.5)
      .fill(STEEL_BASE_COLOR)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
  } else if (weaponKind === 'greataxe') {
    g.roundRect(11, -19.5, 5, 34, 2)
      .fill(WOOD_DARK_COLOR)
      .stroke({ width: 1.4, color: OUTLINE_COLOR });
    g.poly([13, -18.5, 26, -22.5, 28, -7, 13, -9])
      .fill(AXE_STEEL_COLOR)
      .stroke({ width: 1.5, color: OUTLINE_COLOR });
    g.moveTo(25.5, -21.5).lineTo(27.5, -7.8).stroke({ width: 1.4, color: STEEL_EDGE_COLOR });
    if (bossDetail === 'ironjaw') {
      g.roundRect(-7.8, -12.6, 15.6, 6.2, 2)
        .fill(GUARD_STEEL_MAIN)
        .stroke({ width: 1.3, color: OUTLINE_COLOR });
      g.circle(-4.2, -9.5, 0.9).fill(STEEL_EDGE_COLOR);
      g.circle(4.2, -9.5, 0.9).fill(STEEL_EDGE_COLOR);
    }
  } else if (weaponKind === 'dualmace') {
    g.roundRect(-16.5, -16, 4.2, 25, 1.6)
      .fill(WOOD_DARK_COLOR)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    g.circle(-14.4, -17, 5.8)
      .fill(GUARD_STEEL_MAIN)
      .stroke({ width: 1.4, color: OUTLINE_COLOR });
    g.roundRect(12.2, -16, 4.2, 25, 1.6)
      .fill(WOOD_DARK_COLOR)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    g.circle(14.3, -17, 5.8)
      .fill(GUARD_STEEL_MAIN)
      .stroke({ width: 1.4, color: OUTLINE_COLOR });
  } else if (weaponKind === 'spear') {
    g.roundRect(11.5, -27, 4.2, 46, 1.6)
      .fill(WOOD_HANDLE_COLOR)
      .stroke({ width: 1.3, color: OUTLINE_COLOR });
    g.poly([13.6, -40, 19.5, -25, 7.7, -25])
      .fill(0xe0f2fe)
      .stroke({ width: 1.4, color: OUTLINE_COLOR });
    g.poly([-8, -19, -16, -28.5, -4.5, -21])
      .fill(0xf1f5f9)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
    g.poly([8, -19, 16, -28.5, 4.5, -21])
      .fill(0xf1f5f9)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
  } else {
    g.roundRect(10, -10, 4.5, 18, 2)
      .fill(BANDIT_CLUB_COLOR)
      .stroke({ width: 1.2, color: OUTLINE_COLOR });
  }

  const flashOverlay = new Graphics();
  flashOverlay.roundRect(-12, -9, 24, 22, 5).fill(0xffffff);
  flashOverlay.circle(0, -14.5, 9.5).fill(0xffffff);
  flashOverlay.alpha = 0;

  body.addChild(g, flashOverlay);
  body.scale.set(scale);
  return { body, flashOverlay };
}

function createEnemyBodyByType(typeId: EnemyTypeId): {
  body: Container;
  flashOverlay: Graphics;
  shadowRx: number;
  shadowRy: number;
  shadowY: number;
  barY: number;
} {
  const sprite = createRegisteredSprite(`enemy:${typeId}`, 0.5, 0.72);
  if (sprite) {
    const body = new Container();
    const flashOverlay = new Graphics();
    flashOverlay.ellipse(0, -4, 20, 14).fill(0xffffff);
    flashOverlay.alpha = 0;
    body.addChild(sprite, flashOverlay);
    const cfg = ENEMIES[typeId];
    return {
      body,
      flashOverlay,
      shadowRx: cfg.radius * 1.05,
      shadowRy: cfg.radius * 0.48,
      shadowY: cfg.radius * 0.55,
      barY: -cfg.radius - 14,
    };
  }

  switch (typeId) {
    case 'wild_boar': {
      const { body, flashOverlay } = createWildBoarBody();
      return { body, flashOverlay, shadowRx: 20, shadowRy: 9, shadowY: 11, barY: -25 };
    }
    case 'bandit_rookie': {
      const { body, flashOverlay } = createBanditRookieBody();
      return { body, flashOverlay, shadowRx: 17, shadowRy: 8.5, shadowY: 14, barY: -34 };
    }
    case 'boss_redback': {
      const { body, flashOverlay } = createQuadrupedBody(
        0x5a5049,
        0x332a25,
        0xa62c2b,
        1.58,
        0xfef08a,
        true,
        true
      );
      return { body, flashOverlay, shadowRx: 35, shadowRy: 14.5, shadowY: 16, barY: -44 };
    }
    case 'swamp_bear': {
      const { body, flashOverlay } = createQuadrupedBody(
        0x4c4033,
        0x2a231b,
        0x6f5b48,
        1.22
      );
      return { body, flashOverlay, shadowRx: 25, shadowRy: 11, shadowY: 13, barY: -32 };
    }
    case 'poacher': {
      const { body, flashOverlay } = createHumanoidEnemyBody(
        0x444c3c,
        0x2b3025,
        0x2d241c,
        'bow',
        1.02,
        0x7c6244
      );
      return { body, flashOverlay, shadowRx: 17, shadowRy: 8.5, shadowY: 14, barY: -34 };
    }
    case 'boss_ironjaw': {
      const { body, flashOverlay } = createHumanoidEnemyBody(
        0x3b4147,
        0x22262b,
        0x525b66,
        'greataxe',
        1.6,
        0xb45309,
        'ironjaw'
      );
      return { body, flashOverlay, shadowRx: 34, shadowRy: 15, shadowY: 22, barY: -56 };
    }
    case 'canyon_puma': {
      const { body, flashOverlay } = createQuadrupedBody(
        0xa37349,
        0x6e4728,
        0xc79565,
        1.08,
        0xfef08a
      );
      return { body, flashOverlay, shadowRx: 21, shadowRy: 9.5, shadowY: 11, barY: -28 };
    }
    case 'shield_bandit': {
      const { body, flashOverlay } = createHumanoidEnemyBody(
        0x594438,
        0x382820,
        0x646e7a,
        'shield',
        1.1,
        0x9ca3af
      );
      return { body, flashOverlay, shadowRx: 20, shadowRy: 9.5, shadowY: 15, barY: -36 };
    }
    case 'boss_canyon_juggernaut': {
      const { body, flashOverlay } = createHumanoidEnemyBody(
        0x5e4135,
        0x36221b,
        0x47505c,
        'dualmace',
        1.68,
        0xd97706,
        'juggernaut'
      );
      return { body, flashOverlay, shadowRx: 37, shadowRy: 15.5, shadowY: 23, barY: -58 };
    }
    case 'white_wolf': {
      const { body, flashOverlay } = createQuadrupedBody(
        0xd8dfe6,
        0x8b98a5,
        0xb0bcc7,
        1.1,
        0x38bdf8
      );
      return { body, flashOverlay, shadowRx: 22, shadowRy: 10, shadowY: 11, barY: -29 };
    }
    case 'northern_raider': {
      const { body, flashOverlay } = createHumanoidEnemyBody(
        0x4f5b66,
        0x2e3740,
        0x8c9aa8,
        'greataxe',
        1.15,
        0x93c5fd
      );
      return { body, flashOverlay, shadowRx: 21, shadowRy: 10, shadowY: 16, barY: -38 };
    }
    case 'boss_frost_warlord': {
      const { body, flashOverlay } = createHumanoidEnemyBody(
        0x3b4d63,
        0x1f2b38,
        0x6b7f96,
        'spear',
        1.78,
        0x7dd3fc,
        'frost_warlord'
      );
      return { body, flashOverlay, shadowRx: 40, shadowRy: 17, shadowY: 24, barY: -64 };
    }
  }
}

export function createEnemyVisual(typeId: EnemyTypeId): EnemyVisual {
  const root = new Container();
  const cfg = ENEMIES[typeId];
  const isBoss = cfg.isBoss;

  const { body, flashOverlay, shadowRx, shadowRy, shadowY, barY } =
    createEnemyBodyByType(typeId);
  const shadow = createUnitShadow(shadowRx, shadowRy, isBoss);
  shadow.position.set(0, shadowY);

  const hpBar = isBoss
    ? buildStyledHpBar({
        width: BOSS_HP_BAR_WIDTH,
        height: BOSS_HP_BAR_HEIGHT,
        y: barY,
        rimColor: HP_BOSS_RIM,
        rimWidth: 1.3,
        fillMain: HP_BOSS_MAIN,
        fillDark: HP_BOSS_DARK,
        fillLight: HP_BOSS_LIGHT,
        segments: 4,
        radius: 2.4,
        textStyle: BOSS_HP_BAR_TEXT_STYLE,
      })
    : buildStyledHpBar({
        width: ENEMY_HP_BAR_WIDTH,
        height: ENEMY_HP_BAR_HEIGHT,
        y: barY,
        rimColor: HP_ENEMY_RIM,
        rimWidth: 1,
        fillMain: HP_ENEMY_MAIN,
        fillDark: HP_ENEMY_DARK,
        fillLight: HP_ENEMY_LIGHT,
        segments: 0,
        radius: 1.8,
        textStyle: HP_BAR_TEXT_STYLE,
      });
  const hpBarFill = hpBar.fill;
  const hpText = hpBar.hpText as Text;

  const bleedIndicator = new Container();
  const drops = new Graphics();
  drops
    .poly([12, -16, 15.5, -9, 12, -6.5, 8.5, -9])
    .fill(BLEED_DROP_COLOR)
    .stroke({ width: 0.9, color: BLEED_DROP_DARK });
  drops
    .poly([-11, -11, -8.5, -6, -11, -4, -13.5, -6])
    .fill(BLEED_DROP_COLOR)
    .stroke({ width: 0.8, color: BLEED_DROP_DARK });
  bleedIndicator.addChild(drops);
  bleedIndicator.visible = false;

  const stunIndicator = new Container();
  stunIndicator.position.set(0, barY - (isBoss ? 28 : 11));
  const stunRing = new Graphics();
  stunRing
    .ellipse(0, 0, isBoss ? 16 : 12, 4.5)
    .stroke({ width: 1.5, color: STUN_YELLOW_COLOR, alpha: 0.85 });
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const sx = Math.cos(angle) * (isBoss ? 16 : 12);
    const sy = Math.sin(angle) * 4.5;
    stunRing
      .circle(sx, sy, 2.4)
      .fill(STUN_YELLOW_COLOR)
      .stroke({ width: 0.8, color: STUN_HIGHLIGHT_COLOR });
  }
  stunIndicator.addChild(stunRing);
  stunIndicator.visible = false;

  const slowIndicator = new Container();
  slowIndicator.position.set(0, shadowY);
  const slowRing = new Graphics();
  slowRing
    .ellipse(0, 0, shadowRx + 4, shadowRy + 2.5)
    .fill({ color: SLOW_RING_FILL_COLOR, alpha: 0.14 })
    .stroke({ width: 2, color: SLOW_RING_STROKE_COLOR, alpha: 0.8 });
  slowIndicator.addChild(slowRing);
  slowIndicator.visible = false;

  const armorBreakIndicator = new Container();
  armorBreakIndicator.position.set(0, barY - (isBoss ? 28 : 11));
  const shield = new Graphics();
  shield
    .poly([-6, -6, 6, -6, 5, 1.5, 0, 6.5, -5, 1.5])
    .fill(ARMOR_BREAK_FILL_COLOR)
    .stroke({ width: 1.2, color: ARMOR_BREAK_DARK_COLOR });
  shield
    .moveTo(-1, -5.5)
    .lineTo(1.5, -1)
    .lineTo(-1.5, 1.5)
    .lineTo(0.8, 5.2)
    .stroke({ width: 1.3, color: OUTLINE_COLOR });
  armorBreakIndicator.addChild(shield);
  armorBreakIndicator.visible = false;

  root.addChild(
    shadow,
    slowIndicator,
    body,
    bleedIndicator,
    hpBar.container,
    stunIndicator,
    armorBreakIndicator
  );

  if (isBoss) {
    const label = new Text({ text: cfg.name, style: BOSS_NAME_STYLE });
    label.anchor.set(0.5, 1);
    label.position.set(0, barY - 5);
    root.addChild(label);
  }

  return {
    root,
    body,
    hpBarFill,
    hpText,
    flashOverlay,
    bleedIndicator,
    stunIndicator,
    slowIndicator,
    armorBreakIndicator,
  };
}

function createCompanionHpBar(offsetY: number): {
  container: Container;
  fill: Graphics;
} {
  const bar = buildStyledHpBar({
    width: COMPANION_HP_BAR_WIDTH,
    height: COMPANION_HP_BAR_HEIGHT,
    rimColor: HP_COMPANION_RIM,
    rimWidth: 0.9,
    fillMain: HP_COMPANION_MAIN,
    fillDark: HP_COMPANION_DARK,
    fillLight: HP_COMPANION_LIGHT,
    segments: 0,
    radius: 1.2,
  });
  bar.container.position.set(0, offsetY);
  return { container: bar.container, fill: bar.fill };
}

function createHoundBody(): Container {
  const body = new Container();
  const g = new Graphics();

  g.moveTo(-14, -2)
    .quadraticCurveTo(-22, -10, -17, -15)
    .stroke({ width: 3.5, color: HOUND_COAT_DARK, cap: 'round' });
  g.roundRect(-11, 3, 4.5, 8, 2)
    .fill(HOUND_COAT_DARK)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  g.roundRect(5, 3, 4.5, 8, 2)
    .fill(HOUND_COAT_DARK)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  g.ellipse(-1, -1, 14.5, 9.5)
    .fill(HOUND_COAT_MAIN)
    .stroke({ width: 1.6, color: OUTLINE_COLOR });
  g.ellipse(8, 0, 6.5, 7)
    .fill(HOUND_COAT_MAIN)
    .stroke({ width: 1.2, color: HOUND_COAT_DARK });
  g.roundRect(5, -7, 6, 13, 2.5)
    .fill(SQUAD_CRIMSON_COLOR)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  g.circle(9.5, 3.5, 1.8).fill(BRASS_COLOR);
  g.circle(12.5, -5.5, 6.8)
    .fill(HOUND_COAT_MAIN)
    .stroke({ width: 1.5, color: OUTLINE_COLOR });
  g.poly([7, -9, 10, -13, 12.5, -8.5])
    .fill(HOUND_MUZZLE_COLOR)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  g.ellipse(8.2, -3.5, 2.6, 4.2)
    .fill(HOUND_MUZZLE_COLOR)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  g.ellipse(17.5, -4, 4.5, 3.4)
    .fill(HOUND_MUZZLE_COLOR)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  g.circle(20.6, -4.4, 1.4).fill(OUTLINE_COLOR);
  g.circle(13.8, -7, 1.2).fill(OUTLINE_COLOR);

  body.addChild(g);
  return body;
}

function createWolfBody(): Container {
  const body = new Container();
  const g = new Graphics();

  g.poly([-12, -1, -24, -4, -22, 2, -12, 3])
    .fill(WOLF_COAT_DARK)
    .stroke({ width: 1.2, color: OUTLINE_COLOR });
  g.roundRect(-10, 3, 4, 8, 1.8)
    .fill(WOLF_COAT_DARK)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  g.roundRect(5, 3, 4, 8, 1.8)
    .fill(WOLF_COAT_DARK)
    .stroke({ width: 1, color: OUTLINE_COLOR });
  g.ellipse(-1, -1, 14, 8.2)
    .fill(WOLF_COAT_MAIN)
    .stroke({ width: 1.5, color: OUTLINE_COLOR });
  g.ellipse(-2, -4.5, 10, 3.4).fill({ color: WOLF_COAT_LIGHT, alpha: 0.75 });
  g.roundRect(5.5, -6.5, 5, 12, 2)
    .fill(SQUAD_CRIMSON_COLOR)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  g.circle(12.5, -5.5, 6.2)
    .fill(WOLF_COAT_MAIN)
    .stroke({ width: 1.5, color: OUTLINE_COLOR });
  g.poly([7.5, -10, 9.5, -16.5, 12.2, -10.5])
    .fill(WOLF_COAT_DARK)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  g.poly([11.5, -10.5, 14.2, -16.5, 16, -9.8])
    .fill(WOLF_COAT_DARK)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  g.poly([15.5, -7.2, 23, -4.2, 15.5, -2])
    .fill(WOLF_COAT_LIGHT)
    .stroke({ width: 1.1, color: OUTLINE_COLOR });
  g.circle(22.4, -4.2, 1.2).fill(OUTLINE_COLOR);
  g.circle(14, -6.8, 1.2).fill(0xeab308);

  body.addChild(g);
  return body;
}

function createHawkShadowBody(): Container {
  const body = new Container();
  const g = new Graphics();

  g.poly([
    15, 0,
    5, -4,
    -6, -24,
    -13, -20,
    -9, -5,
    -20, -6,
    -17, 0,
    -20, 6,
    -9, 5,
    -13, 20,
    -6, 24,
    5, 4,
  ]).fill({ color: HAWK_SHADOW_COLOR, alpha: 0.48 });

  g.ellipse(1, 0, 11, 3.8).fill({ color: HAWK_SHADOW_COLOR, alpha: 0.35 });
  g.moveTo(-6, -21)
    .lineTo(-9, -14)
    .moveTo(-6, 21)
    .lineTo(-9, 14)
    .stroke({ width: 1.6, color: SQUAD_CRIMSON_COLOR, alpha: 0.55, cap: 'round' });

  body.addChild(g);
  return body;
}

export function createCompanionVisual(typeId: CompanionId): CompanionVisual {
  const root = new Container();
  const sprite = createRegisteredSprite(`companion:${typeId}`, 0.5, 0.7);

  if (typeId === 'hawk') {
    const body = sprite ?? createHawkShadowBody();
    root.addChild(body);
    return {
      root,
      body,
      hpBarContainer: null,
      hpBarFill: null,
    };
  }

  const shadow = createUnitShadow(15, 7.5);
  shadow.position.set(0, 9.5);

  const body = sprite ?? (typeId === 'hound' ? createHoundBody() : createWolfBody());
  const hpBar = createCompanionHpBar(-22);

  root.addChild(shadow, body, hpBar.container);

  return {
    root,
    body,
    hpBarContainer: hpBar.container,
    hpBarFill: hpBar.fill,
  };
}

export function createLootGraphic(resourceType: ResourceType): Container {
  const container = new Container();
  const shadow = new Graphics();
  shadow.ellipse(0, 6, 8, 4).fill({ color: SHADOW_COLOR, alpha: 0.34 });

  const sprite = createRegisteredSprite(`loot:${resourceType}`, 0.5, 0.5);
  if (sprite) {
    container.addChild(shadow, sprite);
    return container;
  }

  const icon = new Graphics();
  if (resourceType === 'leather') {
    icon
      .roundRect(-8, -5, 16, 10, 3)
      .fill(LOOT_LEATHER_MAIN)
      .stroke({ width: 1.4, color: OUTLINE_COLOR });
    icon.roundRect(-6, -1, 12, 5, 2).fill(LOOT_LEATHER_DARK);
    icon.roundRect(-5.5, -4, 11, 2.2, 1).fill({ color: LOOT_LEATHER_LIGHT, alpha: 0.65 });
    icon
      .moveTo(-4, -5)
      .lineTo(-4, 5)
      .stroke({ width: 1.2, color: OUTLINE_COLOR, alpha: 0.7 });
  } else if (resourceType === 'iron') {
    icon
      .poly([-9.5, 4, -6.5, -4, 6.5, -4, 9.5, 4])
      .fill(LOOT_IRON_MAIN)
      .stroke({ width: 1.4, color: OUTLINE_COLOR });
    icon.poly([-6, -3.2, 6, -3.2, 7.2, 0.2, -7.2, 0.2]).fill(LOOT_IRON_HIGHLIGHT);
    icon.poly([-8.2, 3.2, 8.2, 3.2, 7.2, 1.2, -7.2, 1.2]).fill(LOOT_IRON_DARK);
  } else {
    icon
      .circle(0, 0, 6.6)
      .fill(LOOT_GOLD_MAIN)
      .stroke({ width: 1.4, color: LOOT_GOLD_RIM });
    icon.circle(0, 0, 4.4).stroke({ width: 0.9, color: LOOT_GOLD_RIM, alpha: 0.65 });
    icon.circle(-1.6, -1.6, 2.2).fill(LOOT_GOLD_SHINE);
  }

  container.addChild(shadow, icon);
  return container;
}

export function createReturnArrowGraphic(): Graphics {
  const arrow = new Graphics();
  arrow
    .poly([14, 0, -4, -9, 0, -3, -10, -3, -10, 3, 0, 3, -4, 9])
    .fill(0xf59e0b)
    .stroke({ width: 1.8, color: OUTLINE_COLOR });
  arrow.poly([9, 0, -1, -4.5, 1.5, 0, -1, 4.5]).fill(0xfef3c7);
  return arrow;
}

// --- 2.5D Y-Sorted Camp Station & Biome Landmark Props ---

export function createCampfireProp(): CampfirePropVisual {
  const root = new Container();

  const halo = new Graphics();
  halo.circle(0, -2, 46).fill({ color: 0xe67e22, alpha: 0.16 });
  halo.circle(0, -2, 28).fill({ color: 0xf59e0b, alpha: 0.18 });

  const base = new Graphics();
  base.ellipse(0, 2, 24, 15).fill({ color: 0x3b3022, alpha: 0.88 });
  const stoneCount = 8;
  for (let i = 0; i < stoneCount; i++) {
    const angle = (i / stoneCount) * Math.PI * 2;
    const sx = Math.cos(angle) * 20;
    const sy = Math.sin(angle) * 12.5 + 1;
    base
      .circle(sx, sy, 5)
      .fill(i % 2 === 0 ? 0x6e685e : 0x5c574e)
      .stroke({ width: 1.2, color: 0x2b2520 });
  }
  base
    .moveTo(-11, -4)
    .lineTo(11, 5)
    .moveTo(11, -4)
    .lineTo(-11, 5)
    .stroke({ width: 4, color: 0x4f301b, cap: 'round' });
  base.ellipse(0, 1, 10, 5.5).fill({ color: 0x9a3412, alpha: 0.72 });

  const flameOuter = new Graphics();
  flameOuter
    .poly([0, -22, -9, -5, -6, 3, 6, 3, 9, -5])
    .fill({ color: 0xea580c, alpha: 0.88 });
  flameOuter
    .poly([0, -17, -6.5, -4, -3.5, 2, 3.5, 2, 6.5, -4])
    .fill({ color: 0xf59e0b, alpha: 0.94 });

  const flameInner = new Graphics();
  flameInner
    .poly([0, -13, -3.8, -2, 0, 2, 3.8, -2])
    .fill({ color: 0xfef3c7, alpha: 0.96 });

  root.addChild(halo, base, flameOuter, flameInner);
  return { root, halo, flameOuter, flameInner };
}

export function createAnvilStationProp(): Container {
  const root = new Container();
  const g = new Graphics();

  // Grounded contact shadow
  g.ellipse(0, 12, 22, 9).fill({ color: SHADOW_COLOR, alpha: 0.36 });
  // Timber stump base
  g.roundRect(-12, 0, 24, 13, 3.5)
    .fill(0x5b3f28)
    .stroke({ width: 1.6, color: 0x241911 });
  g.moveTo(-7, 2).lineTo(-7, 11).moveTo(6, 2).lineTo(6, 11).stroke({ width: 1, color: 0x3b2818 });
  // Heavy iron anvil body & pointed horn
  g.poly([-17, -7, 10, -7, 20, -3.5, 10, 2, -13, 2])
    .fill(0x3a414a)
    .stroke({ width: 1.6, color: 0x16191d });
  g.moveTo(-14, -5.2)
    .lineTo(10, -5.2)
    .stroke({ width: 2.2, color: 0xaeb9c4, alpha: 0.9, cap: 'round' });
  // Small forging hammer resting at top
  g.moveTo(-14, -13)
    .lineTo(-4, -6)
    .stroke({ width: 2.4, color: WOOD_HANDLE_COLOR, cap: 'round' });
  g.roundRect(-17, -16, 7, 5, 1.2)
    .fill(GUARD_STEEL_MAIN)
    .stroke({ width: 1, color: OUTLINE_COLOR });

  root.addChild(g);
  return root;
}

export function createKennelStationProp(): Container {
  const root = new Container();
  const g = new Graphics();

  // Contact shadow
  g.ellipse(0, 14, 24, 9.5).fill({ color: SHADOW_COLOR, alpha: 0.34 });
  // Fence posts flanking hut
  g.roundRect(-24, 2, 4.5, 12, 1.2).fill(0x6b4728).stroke({ width: 1.2, color: OUTLINE_COLOR });
  g.roundRect(19.5, 2, 4.5, 12, 1.2).fill(0x6b4728).stroke({ width: 1.2, color: OUTLINE_COLOR });
  g.moveTo(-22, 6).lineTo(-13, 6).moveTo(13, 6).lineTo(22, 6).stroke({ width: 2.2, color: 0x7d5432 });
  // Wooden kennel hut
  g.roundRect(-14, -7, 28, 19, 2.5)
    .fill(0x7c5333)
    .stroke({ width: 1.6, color: 0x2e1c10 });
  g.moveTo(-13, -1).lineTo(13, -1).moveTo(-13, 5).lineTo(13, 5).stroke({ width: 0.9, color: 0x4e321d });
  // Pitched timber roof
  g.poly([-18, -6, 0, -21, 18, -6])
    .fill(0x9b6438)
    .stroke({ width: 1.6, color: 0x331f11 });
  g.moveTo(-12, -8).lineTo(0, -18).lineTo(12, -8).stroke({ width: 1.3, color: 0xb87b4a, alpha: 0.72 });
  // Dark arched doorway
  g.roundRect(-6, -1, 12, 13, 5).fill(0x1f150e);
  // Small crimson squad pennant above peak
  g.moveTo(0, -21).lineTo(0, -29).stroke({ width: 1.5, color: WOOD_DARK_COLOR });
  g.poly([0, -29, 10, -26, 0, -23]).fill(SQUAD_CRIMSON_COLOR).stroke({ width: 0.8, color: OUTLINE_COLOR });

  root.addChild(g);
  return root;
}

export function createBiomeLandmarkProp(
  zoneId: ZoneId,
  variant: number,
  scale = 1
): Container {
  const root = new Container();
  const g = new Graphics();
  const v = ((variant % 4) + 4) % 4;

  if (zoneId === 1) {
    if (v === 0) {
      // Layered shaded pine tree with trunk and contact shadow
      g.ellipse(2, 6, 20, 9).fill({ color: SHADOW_COLOR, alpha: 0.36 });
      g.roundRect(-4.5, -6, 9, 13, 2)
        .fill(0x4b3320)
        .stroke({ width: 1.2, color: 0x24180f });
      g.poly([0, -28, -20, -2, 20, -2])
        .fill(0x21361f)
        .stroke({ width: 1.4, color: 0x132011 });
      g.poly([0, -40, -16, -14, 16, -14])
        .fill(0x2c4727)
        .stroke({ width: 1.3, color: 0x162614 });
      g.poly([0, -52, -12, -26, 12, -26])
        .fill(0x3a5b32)
        .stroke({ width: 1.2, color: 0x1a2d17 });
      g.moveTo(1, -50).lineTo(10, -28).moveTo(2, -38).lineTo(14, -16).stroke({
        width: 1.3,
        color: 0x5c8048,
        alpha: 0.6,
      });
    } else if (v === 1) {
      // Broad leafy frontier oak tree
      g.ellipse(2, 7, 22, 9.5).fill({ color: SHADOW_COLOR, alpha: 0.34 });
      g.roundRect(-5, -10, 10, 17, 2.5)
        .fill(0x5a3b24)
        .stroke({ width: 1.3, color: 0x28190e });
      g.circle(-11, -18, 13).fill(0x2c4d27).stroke({ width: 1.3, color: 0x172b14 });
      g.circle(11, -17, 12.5).fill(0x33592d).stroke({ width: 1.3, color: 0x172b14 });
      g.circle(0, -28, 15.5).fill(0x3d6834).stroke({ width: 1.3, color: 0x1b3016 });
      g.circle(4, -31, 8).fill({ color: 0x5b8c49, alpha: 0.72 });
      g.circle(-5, -24, 5).fill({ color: 0x4c783d, alpha: 0.65 });
    } else if (v === 2) {
      // Lush berry bush & fern cluster
      g.ellipse(1, 5, 16, 6.5).fill({ color: SHADOW_COLOR, alpha: 0.28 });
      g.circle(-8, -1, 8.5).fill(0x2d4b26).stroke({ width: 1.2, color: 0x162912 });
      g.circle(7, -1, 8).fill(0x33562b).stroke({ width: 1.2, color: 0x162912 });
      g.circle(0, -6, 9.5).fill(0x416b35).stroke({ width: 1.2, color: 0x1b3116 });
      g.circle(-3, -7, 1.8).fill(0xc93b39);
      g.circle(4, -4, 1.6).fill(0xc93b39);
      g.circle(1, -1, 1.5).fill(0xe05250);
    } else {
      // Mossy fallen timber log with sprout
      g.ellipse(0, 5, 22, 6.5).fill({ color: SHADOW_COLOR, alpha: 0.3 });
      g.roundRect(-20, -5, 40, 11, 4.5)
        .fill(0x523925)
        .stroke({ width: 1.4, color: 0x24180f });
      g.ellipse(-19, 0.5, 4, 5.5).fill(0x75543a).stroke({ width: 1.1, color: 0x24180f });
      g.ellipse(-4, -3.5, 10, 3.2).fill({ color: 0x4e7341, alpha: 0.85 });
      g.moveTo(8, -5).lineTo(10, -13).moveTo(10, -13).lineTo(15, -10).stroke({
        width: 1.5,
        color: 0x628c4e,
        cap: 'round',
      });
    }
  } else if (zoneId === 2) {
    if (v === 0) {
      // Swamp cattail/reed clump
      g.ellipse(0, 3, 14, 6).fill({ color: SHADOW_COLOR, alpha: 0.28 });
      g.moveTo(-6, 3).lineTo(-9, -20).moveTo(0, 3).lineTo(1, -24).moveTo(6, 3).lineTo(9, -18).stroke({
        width: 2.2,
        color: 0x455a44,
        cap: 'round',
      });
      g.roundRect(-10.5, -18, 3.2, 8, 1.5).fill(0x523622);
      g.roundRect(-0.6, -22, 3.2, 8, 1.5).fill(0x523622);
      g.roundRect(7.4, -16, 3.2, 7.5, 1.5).fill(0x523622);
    } else if (v === 1) {
      // Mossy gnarled stump
      g.ellipse(2, 5, 16, 7).fill({ color: SHADOW_COLOR, alpha: 0.34 });
      g.roundRect(-11, -9, 22, 15, 4)
        .fill(0x3c3329)
        .stroke({ width: 1.4, color: 0x1e1a15 });
      g.ellipse(0, -9, 11, 5.2).fill(0x5a4c3b).stroke({ width: 1.2, color: 0x241f19 });
      g.ellipse(-3, -6, 6, 3).fill({ color: 0x4e6645, alpha: 0.72 });
    } else if (v === 2) {
      // Weeping swamp cypress tree
      g.ellipse(2, 7, 21, 9).fill({ color: SHADOW_COLOR, alpha: 0.34 });
      g.poly([-8, 7, -4, -16, 4, -16, 8, 7])
        .fill(0x3f372c)
        .stroke({ width: 1.3, color: 0x1e1913 });
      g.ellipse(0, -24, 18, 11).fill(0x2f4338).stroke({ width: 1.3, color: 0x19261f });
      g.ellipse(2, -31, 13, 8.5).fill(0x3b5446).stroke({ width: 1.1, color: 0x19261f });
      // Hanging moss strands
      g.moveTo(-12, -19).lineTo(-13, -7).moveTo(-4, -15).lineTo(-5, -4).moveTo(7, -15).lineTo(6, -5).moveTo(13, -20).lineTo(12, -9).stroke({
        width: 1.7,
        color: 0x5c7559,
        alpha: 0.8,
        cap: 'round',
      });
    } else {
      // Deadwood snag leaning over bog
      g.ellipse(1, 5, 13, 5.5).fill({ color: SHADOW_COLOR, alpha: 0.28 });
      g.moveTo(-2, 5).lineTo(-3, -26).moveTo(-3, -14).lineTo(-13, -22).moveTo(-2, -18).lineTo(9, -27).stroke({
        width: 4,
        color: 0x403830,
        cap: 'round',
      });
      g.moveTo(-2, 4).lineTo(-3, -25).moveTo(-3, -14).lineTo(-12, -21).stroke({
        width: 1.4,
        color: 0x62584d,
        alpha: 0.7,
        cap: 'round',
      });
    }
  } else if (zoneId === 3) {
    if (v === 0) {
      // Faceted red canyon rock spire
      g.ellipse(3, 6, 22, 9.5).fill({ color: 0x1d130e, alpha: 0.38 });
      g.poly([-18, 5, -14, -18, -2, -32, 12, -22, 19, 4])
        .fill(0x6e4733)
        .stroke({ width: 1.6, color: 0x311d13 });
      g.poly([-2, -32, 12, -22, 19, 4, 2, 4]).fill(0x88573d);
      g.poly([-14, -18, -2, -32, 2, -12, -10, -4]).fill({ color: 0x4e3022, alpha: 0.65 });
    } else if (v === 1) {
      // Small canyon mesa boulder cluster
      g.ellipse(2, 6, 18, 8).fill({ color: 0x1d130e, alpha: 0.34 });
      g.poly([-16, 5, -10, -14, 6, -16, 17, -4, 15, 6])
        .fill(0x66402e)
        .stroke({ width: 1.5, color: 0x2e1b12 });
      g.poly([-6, -13, 6, -16, 14, -5, 1, -2]).fill(0x8a5b42);
    } else if (v === 2) {
      // Dry twisted canyon tree / scrub
      g.ellipse(2, 6, 15, 6.5).fill({ color: 0x1d130e, alpha: 0.3 });
      g.moveTo(0, 5).lineTo(-2, -16).lineTo(-10, -25).moveTo(-1, -13).lineTo(9, -23).stroke({
        width: 3.4,
        color: 0x543828,
        cap: 'round',
      });
      g.circle(-11, -26, 6.5).fill(0x5c663a).stroke({ width: 1.1, color: 0x2b2e1b });
      g.circle(9, -24, 5.5).fill(0x697343).stroke({ width: 1.1, color: 0x2b2e1b });
    } else {
      // Desert agave / spiky scrub & weathered post
      g.ellipse(0, 4, 13, 5).fill({ color: 0x1d130e, alpha: 0.28 });
      g.poly([0, 2, -12, -8, -4, -1]).poly([0, 2, -6, -14, -1, -2]).poly([0, 2, 4, -15, 2, -2]).poly([0, 2, 12, -7, 5, -1]).fill(0x4e6646).stroke({ width: 1, color: 0x243320 });
    }
  } else {
    if (v === 0) {
      // Snow-laden northern pine
      g.ellipse(2, 6, 20, 9).fill({ color: 0x334155, alpha: 0.32 });
      g.roundRect(-4.5, -6, 9, 13, 2).fill(0x47362b).stroke({ width: 1.2, color: 0x231b15 });
      g.poly([0, -28, -19, -2, 19, -2]).fill(0x3a4d52).stroke({ width: 1.3, color: 0x1e293b });
      g.poly([0, -28, -11, -12, 11, -12]).fill(0xe2e8f0);
      g.poly([0, -42, -15, -16, 15, -16]).fill(0x475e63).stroke({ width: 1.2, color: 0x1e293b });
      g.poly([0, -42, -9, -24, 9, -24]).fill(0xf1f5f9);
      g.poly([0, -54, -10, -30, 10, -30]).fill(0xe2e8f0).stroke({ width: 1.1, color: 0x475569 });
    } else if (v === 1) {
      // Frosted boulder
      g.ellipse(2, 6, 18, 8).fill({ color: 0x334155, alpha: 0.3 });
      g.poly([-16, 5, -11, -12, 4, -18, 16, -6, 14, 6])
        .fill(0x64748b)
        .stroke({ width: 1.4, color: 0x334155 });
      g.poly([-10, -11, 4, -18, 13, -8, 0, -4]).fill(0xf1f5f9);
    } else if (v === 2) {
      // Tall narrow frosted spruce
      g.ellipse(2, 6, 15, 7).fill({ color: 0x334155, alpha: 0.3 });
      g.roundRect(-3.5, -5, 7, 12, 1.5).fill(0x47362b).stroke({ width: 1, color: 0x231b15 });
      g.poly([0, -46, -12, -4, 12, -4]).fill(0x2e424a).stroke({ width: 1.3, color: 0x1e293b });
      g.poly([0, -46, -7, -26, 7, -26]).fill(0xf1f5f9);
      g.poly([-9, -15, 0, -24, 9, -15, 0, -12]).fill(0xdce6f0);
    } else {
      // Frozen bush with icicle glint
      g.ellipse(0, 4, 13, 5.5).fill({ color: 0x334155, alpha: 0.25 });
      g.circle(-6, -1, 7).fill(0x64748b).stroke({ width: 1.1, color: 0x334155 });
      g.circle(6, -1, 6.5).fill(0x78889b).stroke({ width: 1.1, color: 0x334155 });
      g.circle(0, -5, 8).fill(0xe2e8f0).stroke({ width: 1, color: 0x475569 });
      g.circle(3, -7, 3).fill({ color: 0xbae6fd, alpha: 0.72 });
    }
  }

  root.addChild(g);
  root.scale.set(scale);
  return root;
}

export function createObstacleVisual(
  obstacle: Readonly<WorldObstacle>
): Container {
  const root = new Container();
  const g = new Graphics();
  const { kind, zoneId, variant } = obstacle;

  if (kind === 'rock') {
    const r = obstacle.radius ?? 30;
    const baseColor =
      zoneId === 1
        ? 0x676b66
        : zoneId === 2
          ? 0x46524e
          : zoneId === 3
            ? 0x7c4e36
            : 0x607080;
    const darkColor =
      zoneId === 1
        ? 0x454944
        : zoneId === 2
          ? 0x2c3532
          : zoneId === 3
            ? 0x523121
            : 0x3d4a57;
    const highlightColor =
      zoneId === 1
        ? 0x8d928c
        : zoneId === 2
          ? 0x6b7c77
          : zoneId === 3
            ? 0xa46b4c
            : 0xe2e8f0;
    const strokeColor =
      zoneId === 3 ? 0x2d190f : zoneId === 4 ? 0x1e293b : 0x1d201c;

    // Grounded shadow ellipse
    g.ellipse(2, r * 0.42, r * 1.04, r * 0.48).fill({
      color: zoneId === 4 ? 0x334155 : SHADOW_COLOR,
      alpha: 0.42,
    });

    // Multi-faceted 2.5D boulder matching circular collision radius
    const bulge = variant % 2 === 0 ? 1 : -1;
    g.poly([
      -r * 0.96, r * 0.12,
      -r * 0.78, -r * 0.56,
      -r * 0.12 * bulge, -r * 0.95,
      r * 0.68, -r * 0.64,
      r * 0.98, r * 0.08,
      r * 0.72, r * 0.56,
      -r * 0.2, r * 0.66,
      -r * 0.82, r * 0.48,
    ])
      .fill(baseColor)
      .stroke({ width: 2.2, color: strokeColor });

    // Lower shaded side
    g.poly([
      -r * 0.92, r * 0.12,
      -r * 0.2, r * 0.06,
      r * 0.7, r * 0.54,
      -r * 0.2, r * 0.64,
      -r * 0.8, r * 0.46,
    ]).fill({ color: darkColor, alpha: 0.72 });

    // Sunlit top facet
    g.poly([
      -r * 0.62, -r * 0.46,
      -r * 0.12 * bulge, -r * 0.84,
      r * 0.56, -r * 0.52,
      r * 0.12, -r * 0.14,
      -r * 0.44, -r * 0.16,
    ]).fill({ color: highlightColor, alpha: zoneId === 4 ? 0.94 : 0.7 });

    // Biome accent (moss cap / wet sheen / rock fracture / snow rim)
    if (zoneId === 1) {
      g.ellipse(-r * 0.18, -r * 0.54, r * 0.46, r * 0.22).fill({
        color: 0x4b703a,
        alpha: 0.82,
      });
    } else if (zoneId === 2) {
      g.ellipse(-r * 0.15, -r * 0.5, r * 0.42, r * 0.2).fill({
        color: 0x3b5944,
        alpha: 0.78,
      });
      g.moveTo(r * 0.28, -r * 0.48).lineTo(r * 0.46, r * 0.05).stroke({
        width: 1.6,
        color: 0x89a8a2,
        alpha: 0.45,
        cap: 'round',
      });
    } else if (zoneId === 3) {
      g.moveTo(-r * 0.5, -r * 0.1).lineTo(r * 0.4, -r * 0.2).lineTo(r * 0.62, r * 0.12).stroke({
        width: 1.6,
        color: 0x3d2215,
        alpha: 0.62,
      });
    } else {
      g.ellipse(0, -r * 0.58, r * 0.58, r * 0.26).fill({
        color: 0xf8fafc,
        alpha: 0.92,
      });
    }

    root.addChild(g);
    return root;
  }

  // kind === 'wall' (2.5D stone masonry wall matching rect footprint)
  const w = obstacle.width ?? 100;
  const h = obstacle.height ?? 26;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const wallHeight = 20;

  const topColor =
    zoneId === 1
      ? 0x777970
      : zoneId === 2
        ? 0x525e57
        : zoneId === 3
          ? 0x8f6249
          : 0xcbd5e1;
  const faceColor =
    zoneId === 1
      ? 0x52544d
      : zoneId === 2
        ? 0x363f3a
        : zoneId === 3
          ? 0x623f2c
          : 0x5b6b7a;
  const mortarColor = zoneId === 3 ? 0x351e12 : zoneId === 4 ? 0x293542 : 0x22241f;
  const strokeColor = zoneId === 3 ? 0x29170d : zoneId === 4 ? 0x1e293b : 0x181915;

  // Grounded contact shadow along base
  g.roundRect(-hw + 3, -hh + 6, w, h + 4, 4).fill({
    color: zoneId === 4 ? 0x334155 : SHADOW_COLOR,
    alpha: 0.4,
  });

  // Vertical stone front face
  g.roundRect(-hw, -hh - wallHeight + 8, w, h + wallHeight - 8, 3)
    .fill(faceColor)
    .stroke({ width: 2, color: strokeColor });

  // Horizontal mortar course lines
  const midFaceY = -hh + h * 0.4;
  g.moveTo(-hw + 2, midFaceY)
    .lineTo(hw - 2, midFaceY)
    .stroke({ width: 1.4, color: mortarColor, alpha: 0.75 });

  // Vertical masonry joints (adaptive for wide vs tall walls)
  if (w >= h) {
    const step = 24;
    for (let x = -hw + step; x < hw - 8; x += step) {
      g.moveTo(x, -hh).lineTo(x, midFaceY);
      const offsetX = x + step * 0.5;
      if (offsetX < hw - 6) {
        g.moveTo(offsetX, midFaceY).lineTo(offsetX, hh);
      }
    }
  } else {
    const step = 22;
    for (let y = -hh + step; y < hh - 6; y += step) {
      g.moveTo(-hw + 2, y).lineTo(hw - 2, y);
    }
  }
  g.stroke({ width: 1.3, color: mortarColor, alpha: 0.7 });

  // Raised top coping stone cap
  g.roundRect(-hw, -hh - wallHeight, w, h, 3)
    .fill(topColor)
    .stroke({ width: 1.8, color: strokeColor });

  // Coping stone dividers & rim highlight
  if (w >= h) {
    for (let x = -hw + 26; x < hw - 10; x += 26) {
      g.moveTo(x, -hh - wallHeight + 2).lineTo(x, hh - wallHeight - 2);
    }
    g.stroke({ width: 1.1, color: mortarColor, alpha: 0.55 });
    g.moveTo(-hw + 4, -hh - wallHeight + 2.5)
      .lineTo(hw - 4, -hh - wallHeight + 2.5)
      .stroke({ width: 1.6, color: zoneId === 4 ? 0xffffff : 0xd6d3d1, alpha: 0.45 });
  } else {
    for (let y = -hh - wallHeight + 24; y < hh - wallHeight - 8; y += 24) {
      g.moveTo(-hw + 2, y).lineTo(hw - 2, y);
    }
    g.stroke({ width: 1.1, color: mortarColor, alpha: 0.55 });
  }

  // Biome weathering on walls
  if (zoneId === 1 || zoneId === 2) {
    const mossX = variant % 2 === 0 ? -hw * 0.4 : hw * 0.3;
    g.ellipse(mossX, -hh - wallHeight + h * 0.35, Math.min(18, hw * 0.45), 5).fill({
      color: zoneId === 1 ? 0x4b703a : 0x3b5944,
      alpha: 0.75,
    });
  } else if (zoneId === 4) {
    g.roundRect(-hw + 3, -hh - wallHeight + 2, w - 6, Math.max(5, h * 0.45), 2).fill({
      color: 0xf8fafc,
      alpha: 0.85,
    });
  }

  root.addChild(g);
  return root;
}
