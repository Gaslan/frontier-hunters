import { Container, Graphics } from 'pixi.js';
import {
  WEAPON_THRUST_DURATION,
  WEAPON_THRUST_IMPACT_RATIO,
  WEAPONS,
} from '../core/BalanceConfig';
import type {
  HandSlot,
  UnitRoleId,
  WeaponAnimType,
  WeaponId,
} from '../core/types';
import {
  createGlovedHand,
  createUnitBody,
  createUnitShadow,
  createWeaponGraphic,
} from './AssetRegistry';

interface HandAnimState {
  active: boolean;
  weaponId: WeaponId;
  animType: WeaponAnimType;
  elapsed: number;
  duration: number;
  impactRatio: number;
  targetAngle: number;
}

const HAND_SIDE_OFFSET = 18;
const HAND_FORWARD_OFFSET = 6;
const HAND_VERTICAL_BIAS = -1;
const SWING_WINDUP_ANGLE = 1.25;
const SWING_FOLLOW_ANGLE = -1.2;
const SWING_REACH = 22;
const WALK_BOB_SPEED = 8.5;
const WALK_BOB_HEIGHT = 2.6;
const WALK_SWAY_RAD = 0.06;

function createIdleAnimState(weaponId: WeaponId): HandAnimState {
  return {
    active: false,
    weaponId,
    animType: 'thrust',
    elapsed: 0,
    duration: WEAPON_THRUST_DURATION,
    impactRatio: WEAPON_THRUST_IMPACT_RATIO,
    targetAngle: 0,
  };
}

function applyWeaponHandOrientation(
  graphic: Container,
  hand: HandSlot,
  weaponId: WeaponId
): void {
  graphic.position.set(2, -1);
  // Single-bladed hand_axe has its sharp edge on -Y; mirror in left hand so the cutting edge always faces inward.
  graphic.scale.y = hand === 'left' && weaponId === 'hand_axe' ? -1 : 1;
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) * (-2 * t + 2)) / 2;
}

export class ModularUnitView {
  public readonly rootContainer = new Container();

  private readonly shadow: Graphics;
  private readonly bodyContainer = new Container();
  private readonly leftHandContainer = new Container();
  private readonly rightHandContainer = new Container();

  private leftWeaponGraphic: Container | null = null;
  private rightWeaponGraphic: Container | null = null;
  private leftWeaponId: WeaponId | null;
  private rightWeaponId: WeaponId | null;

  private readonly leftAnim: HandAnimState;
  private readonly rightAnim: HandAnimState;

  private facingAngle = 0;
  private moveSpeed = 0;
  private bodyFlipX = 1;
  private walkPhase = 0;
  private defeatedActive = false;
  private respawnAnimTimer = 0;

  constructor(
    leftWeaponId: WeaponId | null,
    rightWeaponId: WeaponId | null,
    roleId: UnitRoleId = 'leader'
  ) {
    this.leftWeaponId = leftWeaponId;
    this.rightWeaponId = rightWeaponId;
    this.leftAnim = createIdleAnimState(leftWeaponId ?? 'hunting_knife');
    this.rightAnim = createIdleAnimState(rightWeaponId ?? 'hand_axe');

    this.shadow = createUnitShadow(
      roleId === 'archer' ? 16 : roleId === 'guard' ? 20 : 18,
      roleId === 'archer' ? 8 : 9.5
    );
    this.shadow.position.set(0, 14);

    const body = createUnitBody(roleId);
    this.bodyContainer.addChild(body);

    const leftHand = createGlovedHand();
    if (leftWeaponId !== null) {
      this.leftWeaponGraphic = createWeaponGraphic(leftWeaponId);
      applyWeaponHandOrientation(this.leftWeaponGraphic, 'left', leftWeaponId);
      this.leftHandContainer.addChild(this.leftWeaponGraphic, leftHand);
    } else {
      this.leftHandContainer.addChild(leftHand);
    }

    const rightHand = createGlovedHand();
    if (rightWeaponId !== null) {
      this.rightWeaponGraphic = createWeaponGraphic(rightWeaponId);
      applyWeaponHandOrientation(this.rightWeaponGraphic, 'right', rightWeaponId);
      this.rightHandContainer.addChild(this.rightWeaponGraphic, rightHand);
    } else {
      this.rightHandContainer.addChild(rightHand);
    }

    this.rootContainer.addChild(
      this.shadow,
      this.bodyContainer,
      this.leftHandContainer,
      this.rightHandContainer
    );

    this.applyHandPose('left', this.leftHandContainer, this.leftAnim);
    this.applyHandPose('right', this.rightHandContainer, this.rightAnim);
  }

  public setHandWeapon(hand: HandSlot, weaponId: WeaponId | null): void {
    if (hand === 'left') {
      if (this.leftWeaponId === weaponId) {
        return;
      }
      this.leftWeaponId = weaponId;
      if (this.leftWeaponGraphic !== null) {
        this.leftHandContainer.removeChild(this.leftWeaponGraphic);
        this.leftWeaponGraphic.destroy();
        this.leftWeaponGraphic = null;
      }
      if (weaponId !== null) {
        this.leftWeaponGraphic = createWeaponGraphic(weaponId);
        applyWeaponHandOrientation(this.leftWeaponGraphic, 'left', weaponId);
        this.leftHandContainer.addChildAt(this.leftWeaponGraphic, 0);
      } else {
        this.leftAnim.active = false;
        this.leftAnim.elapsed = 0;
      }
      return;
    }

    if (this.rightWeaponId === weaponId) {
      return;
    }
    this.rightWeaponId = weaponId;
    if (this.rightWeaponGraphic !== null) {
      this.rightHandContainer.removeChild(this.rightWeaponGraphic);
      this.rightWeaponGraphic.destroy();
      this.rightWeaponGraphic = null;
    }
    if (weaponId !== null) {
      this.rightWeaponGraphic = createWeaponGraphic(weaponId);
      applyWeaponHandOrientation(this.rightWeaponGraphic, 'right', weaponId);
      this.rightHandContainer.addChildAt(this.rightWeaponGraphic, 0);
    } else {
      this.rightAnim.active = false;
      this.rightAnim.elapsed = 0;
    }
  }

  public setWeapons(
    leftWeaponId: WeaponId | null,
    rightWeaponId: WeaponId | null
  ): void {
    this.setHandWeapon('left', leftWeaponId);
    this.setHandWeapon('right', rightWeaponId);
  }

  public setTransform(
    x: number,
    y: number,
    facingAngle: number,
    moveSpeed: number
  ): void {
    this.rootContainer.position.set(x, y);
    this.facingAngle = facingAngle;
    this.moveSpeed = moveSpeed;

    const cosA = Math.cos(facingAngle);
    if (cosA < -0.15) {
      this.bodyFlipX = -1;
    } else if (cosA > 0.15) {
      this.bodyFlipX = 1;
    }
  }

  public triggerAttackAnimation(
    hand: HandSlot,
    weaponId: WeaponId,
    animType: WeaponAnimType,
    targetAngle: number
  ): void {
    const cfg = WEAPONS[weaponId];
    const state = hand === 'left' ? this.leftAnim : this.rightAnim;
    state.active = true;
    state.weaponId = weaponId;
    state.animType = animType;
    state.elapsed = 0;
    state.duration = cfg.animDuration;
    state.impactRatio = cfg.impactRatio;
    state.targetAngle = targetAngle;
  }

  public setDefeatedPose(collapseProgress: number, alpha: number): void {
    this.defeatedActive = true;
    this.leftAnim.active = false;
    this.leftAnim.elapsed = 0;
    this.rightAnim.active = false;
    this.rightAnim.elapsed = 0;

    const c = Math.max(0, Math.min(1, collapseProgress));
    const eased = easeOutCubic(c);
    const a = Math.max(0, Math.min(1, alpha));

    this.bodyContainer.x = -this.bodyFlipX * 3 * eased;
    this.bodyContainer.y = 9 * eased;
    this.bodyContainer.rotation = this.bodyFlipX * -1.42 * eased;
    this.bodyContainer.scale.set(this.bodyFlipX, 1 - 0.1 * eased);

    this.shadow.scale.set(1 + 0.25 * eased, 1 + 0.08 * eased);

    this.leftHandContainer.position.set(
      -HAND_SIDE_OFFSET * (1 - 0.15 * eased),
      HAND_VERTICAL_BIAS + 9 * eased
    );
    this.leftHandContainer.rotation = -0.45 * eased;
    this.leftHandContainer.scale.set(1, 1);

    this.rightHandContainer.position.set(
      HAND_SIDE_OFFSET * (1 - 0.15 * eased),
      HAND_VERTICAL_BIAS + 10 * eased
    );
    this.rightHandContainer.rotation = 0.55 * eased;
    this.rightHandContainer.scale.set(1, 1);

    this.rootContainer.alpha = a;
    this.rootContainer.scale.set(1, 1);
  }

  public clearDefeatedPose(): void {
    if (!this.defeatedActive && this.respawnAnimTimer <= 0) {
      return;
    }
    if (!this.defeatedActive) {
      return;
    }
    this.defeatedActive = false;
    this.bodyContainer.x = 0;
    this.bodyContainer.y = 0;
    this.bodyContainer.rotation = 0;
    this.bodyContainer.scale.set(this.bodyFlipX, 1);
    this.shadow.scale.set(1, 1);
    this.rootContainer.alpha = 1;
    this.rootContainer.scale.set(1, 1);
  }

  public triggerRespawnAnimation(): void {
    this.defeatedActive = false;
    this.respawnAnimTimer = 0.45;
    this.bodyContainer.x = 0;
    this.bodyContainer.y = 0;
    this.bodyContainer.rotation = 0;
    this.bodyContainer.scale.set(this.bodyFlipX, 1);
    this.shadow.scale.set(1, 1);
    this.rootContainer.alpha = 0;
    this.rootContainer.scale.set(0.35, 0.35);
  }

  public update(dt: number): void {
    const safeDt = dt > 0 ? dt : 0;
    if (this.defeatedActive) {
      return;
    }

    if (this.respawnAnimTimer > 0) {
      this.respawnAnimTimer = Math.max(0, this.respawnAnimTimer - safeDt);
      const t = 1 - this.respawnAnimTimer / 0.45;
      const scale =
        t < 0.7
          ? 0.35 + easeOutCubic(t / 0.7) * 0.73
          : 1.08 - easeInOutQuad((t - 0.7) / 0.3) * 0.08;
      this.rootContainer.scale.set(scale, scale);
      this.rootContainer.alpha = Math.min(1, t / 0.45);
      if (this.respawnAnimTimer <= 0) {
        this.rootContainer.scale.set(1, 1);
        this.rootContainer.alpha = 1;
      }
    }

    const isMoving = this.moveSpeed > 5;

    this.advanceHandAnim(this.leftAnim, safeDt);
    this.advanceHandAnim(this.rightAnim, safeDt);

    // Subtle body lunge/lean composited with walk bob/sway
    let bodyOffsetX = 0;
    let bodyOffsetY = 0;
    let bodyTilt = 0;

    let activeAnim: HandAnimState | null = null;
    let activeHandSign = 0;
    if (this.rightAnim.active && !this.leftAnim.active) {
      activeAnim = this.rightAnim;
      activeHandSign = 1;
    } else if (this.leftAnim.active && !this.rightAnim.active) {
      activeAnim = this.leftAnim;
      activeHandSign = -1;
    } else if (this.leftAnim.active && this.rightAnim.active) {
      // Pick the hand closer to its strike moment
      if (this.leftAnim.elapsed <= this.rightAnim.elapsed) {
        activeAnim = this.leftAnim;
        activeHandSign = -1;
      } else {
        activeAnim = this.rightAnim;
        activeHandSign = 1;
      }
    }

    if (activeAnim !== null) {
      const p = Math.min(1, activeAnim.elapsed / Math.max(activeAnim.duration, 1e-4));
      const impact = activeAnim.impactRatio;
      const cosT = Math.cos(activeAnim.targetAngle);
      const sinT = Math.sin(activeAnim.targetAngle);

      if (activeAnim.animType === 'thrust') {
        const lungeMag = activeAnim.weaponId === 'hunting_spear' ? 5.5 : 3.5;
        const thrustWave =
          p < 0.24
            ? -0.35 * (p / 0.24)
            : p < impact
              ? -0.35 + 1.35 * easeOutCubic((p - 0.24) / Math.max(impact - 0.24, 1e-4))
              : 1 - easeInOutQuad((p - impact) / Math.max(1 - impact, 1e-4));
        bodyOffsetX = cosT * thrustWave * lungeMag;
        bodyOffsetY = sinT * thrustWave * lungeMag;
        bodyTilt = activeHandSign * thrustWave * 0.05;
      } else if (activeAnim.animType === 'chop') {
        const isHeavy = activeAnim.weaponId === 'heavy_axe';
        const lungeMag = isHeavy ? 7.0 : 5.0;
        const twistEnd = 0.36;
        const strikeEnd = 0.58;
        if (p < twistEnd) {
          const wp = easeOutCubic(p / twistEnd);
          bodyOffsetX = cosT * (-2.2 * wp);
          bodyOffsetY = sinT * (-2.2 * wp);
          bodyTilt = activeHandSign * 0.09 * wp;
        } else if (p < strikeEnd) {
          const sp = easeInOutQuad((p - twistEnd) / (strikeEnd - twistEnd));
          const fwd = -2.2 + (lungeMag + 2.2) * sp;
          bodyOffsetX = cosT * fwd;
          bodyOffsetY = sinT * fwd;
          bodyTilt = activeHandSign * (0.09 - 0.22 * sp);
        } else {
          const rp = easeOutCubic((p - strikeEnd) / Math.max(1 - strikeEnd, 1e-4));
          const fwd = lungeMag * (1 - rp);
          bodyOffsetX = cosT * fwd;
          bodyOffsetY = sinT * fwd;
          bodyTilt = -activeHandSign * 0.13 * (1 - rp);
        }
      } else if (activeAnim.animType === 'swing') {
        const wave =
          p < 0.34
            ? -0.4 * easeOutCubic(p / 0.34)
            : p < 0.64
              ? -0.4 + 1.4 * easeInOutQuad((p - 0.34) / 0.3)
              : 1 - easeOutCubic((p - 0.64) / 0.36);
        bodyOffsetX = cosT * wave * 4.5;
        bodyOffsetY = sinT * wave * 4.5;
        bodyTilt = activeHandSign * wave * 0.11;
      } else if (activeAnim.animType === 'shoot') {
        const wave =
          p < impact
            ? -0.5 * easeOutCubic(p / Math.max(impact, 1e-4))
            : -0.5 * (1 - easeOutCubic((p - impact) / Math.max(1 - impact, 1e-4)));
        bodyOffsetX = cosT * wave * 3;
        bodyOffsetY = sinT * wave * 3;
      }
    }

    if (isMoving) {
      this.walkPhase += safeDt * WALK_BOB_SPEED;
      const bob = Math.abs(Math.sin(this.walkPhase)) * WALK_BOB_HEIGHT;
      const sway = Math.sin(this.walkPhase) * WALK_SWAY_RAD;
      const damp = 1 - Math.exp(-18 * safeDt);
      this.bodyContainer.x += (bodyOffsetX - this.bodyContainer.x) * damp;
      this.bodyContainer.y = -bob + bodyOffsetY;
      this.bodyContainer.rotation = sway + bodyTilt;
    } else {
      const damp = 1 - Math.exp(-14 * safeDt);
      this.bodyContainer.x += (bodyOffsetX - this.bodyContainer.x) * damp;
      this.bodyContainer.y += (bodyOffsetY - this.bodyContainer.y) * damp;
      this.bodyContainer.rotation += (bodyTilt - this.bodyContainer.rotation) * damp;
    }

    const scaleDamp = 1 - Math.exp(-18 * safeDt);
    this.bodyContainer.scale.x +=
      (this.bodyFlipX - this.bodyContainer.scale.x) * scaleDamp;

    this.applyHandPose('left', this.leftHandContainer, this.leftAnim);
    this.applyHandPose('right', this.rightHandContainer, this.rightAnim);
  }

  private advanceHandAnim(state: HandAnimState, dt: number): void {
    if (!state.active) {
      return;
    }
    state.elapsed += dt;
    if (state.elapsed >= state.duration) {
      state.active = false;
      state.elapsed = 0;
    }
  }

  private applyHandPose(
    hand: HandSlot,
    container: Container,
    state: HandAnimState
  ): void {
    const sideSign = hand === 'left' ? -1 : 1;
    const cosF = Math.cos(this.facingAngle);
    const sinF = Math.sin(this.facingAngle);

    // Perpendicular vector relative to facing direction
    const perpX = -sinF * sideSign;
    const perpY = cosF * sideSign;

    const swingWalk =
      this.moveSpeed > 5 ? Math.sin(this.walkPhase + (hand === 'left' ? 0 : Math.PI)) * 2.5 : 0;

    const restX = perpX * HAND_SIDE_OFFSET + cosF * (HAND_FORWARD_OFFSET + swingWalk);
    const restY =
      perpY * HAND_SIDE_OFFSET +
      sinF * (HAND_FORWARD_OFFSET + swingWalk) +
      HAND_VERTICAL_BIAS;

    if (!state.active) {
      container.position.set(restX, restY);
      container.rotation = this.facingAngle + sideSign * 0.12;
      container.scale.set(1, 1);
      return;
    }

    const progress = Math.min(1, state.elapsed / Math.max(state.duration, 1e-4));
    const impact = state.impactRatio;
    const cosT = Math.cos(state.targetAngle);
    const sinT = Math.sin(state.targetAngle);

    if (state.animType === 'thrust') {
      // Crisp 4-phase forward stab: chamber back, explosive lunge, brief hold, smooth retract
      const isSpear = state.weaponId === 'hunting_spear';
      const pullBack = isSpear ? 13 : 7;
      const lungeDist = isSpear ? 36 : 26;
      const windupEnd = 0.24;
      const holdEnd = Math.min(0.85, impact + 0.08);

      let offset = 0;
      let centerPull = 0;
      if (progress < windupEnd) {
        const p = easeOutCubic(progress / windupEnd);
        offset = -pullBack * p;
        centerPull = 0.22 * p;
      } else if (progress < impact) {
        const p = easeOutCubic((progress - windupEnd) / Math.max(impact - windupEnd, 1e-4));
        offset = -pullBack + (lungeDist + pullBack) * p;
        centerPull = 0.22 + 0.23 * p;
      } else if (progress < holdEnd) {
        offset = lungeDist;
        centerPull = 0.45;
      } else {
        const p = easeInOutQuad((progress - holdEnd) / Math.max(1 - holdEnd, 1e-4));
        offset = lungeDist * (1 - p);
        centerPull = 0.45 * (1 - p);
      }

      const baseX = restX - perpX * HAND_SIDE_OFFSET * centerPull;
      const baseY = restY - perpY * HAND_SIDE_OFFSET * centerPull;
      container.position.set(baseX + cosT * offset, baseY + sinT * offset);
      container.rotation = state.targetAngle;
      container.scale.set(1, 1);
      return;
    }

    if (state.animType === 'chop') {
      // Blade-first outside-to-inside axe cleave along a circular shoulder arc.
      // Works identically in all 360 degrees for both right (counter-clockwise) and left (clockwise) hands.
      const isHeavy = state.weaponId === 'heavy_axe';
      const outX = -sinT * sideSign;
      const outY = cosT * sideSign;

      const windupAngle = sideSign * (isHeavy ? 1.56 : 1.42);
      const impactBladeOffset = sideSign * (isHeavy ? 0.24 : 0.3);
      const followAngle = -sideSign * (isHeavy ? 1.24 : 1.06);
      const settleAngle = -sideSign * (isHeavy ? 1.32 : 1.14);
      const peakForward = isHeavy ? 28 : 23;
      const backPull = isHeavy ? 11 : 8;
      const scaleBoost = isHeavy ? 0.14 : 0.08;

      const windupEnd = 0.36;
      const cleaveEnd = Math.min(0.64, impact + 0.08);
      const settleEnd = Math.min(0.76, cleaveEnd + 0.12);
      const cleaveSpan = Math.max(cleaveEnd - windupEnd, 1e-4);

      const impactRawT = Math.max(0, Math.min(1, (impact - windupEnd) / cleaveSpan));
      const impactP = impactRawT * impactRawT * (2.2 - 1.2 * impactRawT);
      const rawAtImpact = windupAngle + (followAngle - windupAngle) * impactP;
      const impactCorrection = rawAtImpact - impactBladeOffset;

      const endSin = Math.sin(Math.PI * 0.72);
      const endForward = -backPull + (peakForward + backPull) * endSin;
      const settleForward = endForward * 0.85;

      let lateralMul = 1;
      let forward = HAND_FORWARD_OFFSET;
      let angleOffset = 0;
      let scale = 1;

      if (progress < windupEnd) {
        // Phase 1: Chamber wide outside shoulder with sharp inward edge aimed at enemy
        const p = easeOutCubic(progress / windupEnd);
        lateralMul = 1 + 0.38 * p;
        forward = HAND_FORWARD_OFFSET - (HAND_FORWARD_OFFSET + backPull) * p;
        angleOffset = windupAngle * p;
        scale = 1 + scaleBoost * p;
      } else if (progress < cleaveEnd) {
        // Phase 2: Explosive blade-first outside-to-inside cleave across centerline
        const rawT = (progress - windupEnd) / cleaveSpan;
        const p = rawT * rawT * (2.2 - 1.2 * rawT);
        lateralMul = 1.38 - 2.02 * p;
        forward = -backPull + (peakForward + backPull) * Math.sin(p * Math.PI * 0.72);
        angleOffset =
          windupAngle +
          (followAngle - windupAngle) * p -
          impactCorrection * Math.sin(p * Math.PI);
        scale = 1 + scaleBoost * (1 - p * 0.85);
      } else if (progress < settleEnd) {
        // Phase 3: Weighty follow-through settle inside
        const p = easeOutCubic((progress - cleaveEnd) / Math.max(settleEnd - cleaveEnd, 1e-4));
        lateralMul = -0.64 - 0.08 * p;
        forward = endForward + (settleForward - endForward) * p;
        angleOffset = followAngle + (settleAngle - followAngle) * p;
        scale = 1 + scaleBoost * 0.15 * (1 - p);
      } else {
        // Phase 4: Smooth recovery back to guard pose
        const p = easeInOutQuad((progress - settleEnd) / Math.max(1 - settleEnd, 1e-4));
        lateralMul = -0.72 + 1.72 * p;
        forward = settleForward + (HAND_FORWARD_OFFSET - settleForward) * p;
        angleOffset = settleAngle * (1 - p);
        scale = 1;
      }

      const arcX = outX * (HAND_SIDE_OFFSET * lateralMul) + cosT * forward;
      const arcY =
        outY * (HAND_SIDE_OFFSET * lateralMul) + sinT * forward + HAND_VERTICAL_BIAS;
      const blend =
        progress < 0.1 ? progress / 0.1 : progress > 0.88 ? (1 - progress) / 0.12 : 1;

      container.position.set(
        restX + (arcX - restX) * blend,
        restY + (arcY - restY) * blend
      );
      container.rotation = state.targetAngle + angleOffset;
      container.scale.set(scale, scale);
      return;
    }

    if (state.animType === 'shoot') {
      // Clear bow draw-back to impactRatio, crisp release snap & recoil, smooth return
      const recoilEnd = Math.min(0.75, Math.max(impact + 0.14, 0.58));
      let offset = 0;
      let centerPull = 0;

      if (progress < impact) {
        const p = easeOutCubic(progress / Math.max(impact, 1e-4));
        offset = -6 * p;
        centerPull = 0.25 * p;
      } else if (progress < recoilEnd) {
        const rawT = (progress - impact) / Math.max(recoilEnd - impact, 1e-4);
        if (rawT < 0.32) {
          const p = easeOutCubic(rawT / 0.32);
          offset = -6 + 10 * p;
        } else {
          const p = easeOutCubic((rawT - 0.32) / 0.68);
          offset = 4 - 12 * p;
        }
        centerPull = 0.25 * (1 - rawT * 0.5);
      } else {
        const p = easeInOutQuad((progress - recoilEnd) / Math.max(1 - recoilEnd, 1e-4));
        offset = -8 * (1 - p);
        centerPull = 0.125 * (1 - p);
      }

      const baseX = restX - perpX * HAND_SIDE_OFFSET * centerPull;
      const baseY = restY - perpY * HAND_SIDE_OFFSET * centerPull;
      container.position.set(baseX + cosT * offset, baseY + sinT * offset);
      container.rotation = state.targetAngle;
      container.scale.set(1, 1);
      return;
    }

    // Wide horizontal swing animation (iron_mace): wind-up (0..0.34), smash arc (0.34..0.64), recover (0.64..1.0)
    const dir = hand === 'right' ? 1 : -1;
    const windupAngle = dir * SWING_WINDUP_ANGLE;
    const followAngle = dir * SWING_FOLLOW_ANGLE;
    const windupEnd = 0.34;
    const slashEnd = 0.64;
    const slashSpan = slashEnd - windupEnd;
    const impactP = easeInOutQuad(Math.max(0, Math.min(1, (impact - windupEnd) / slashSpan)));
    const impactAngle = windupAngle + (followAngle - windupAngle) * impactP;

    let swingAngleOffset = 0;
    let reach = 0;
    let centerPull = 0;
    let scale = 1;

    if (progress < windupEnd) {
      const p = easeOutCubic(progress / windupEnd);
      swingAngleOffset = windupAngle * p;
      reach = -6 * p;
      scale = 1 + 0.06 * p;
    } else if (progress < slashEnd) {
      const p = easeInOutQuad((progress - windupEnd) / slashSpan);
      // Offset so exact impact ratio aims straight at targetAngle.
      swingAngleOffset =
        windupAngle + (followAngle - windupAngle) * p - impactAngle * Math.sin(p * Math.PI);
      const wave = Math.sin(p * Math.PI);
      reach = wave * SWING_REACH;
      centerPull = wave * 0.6;
      scale = 1 + 0.08 * wave;
    } else {
      const p = easeOutCubic((progress - slashEnd) / (1 - slashEnd));
      swingAngleOffset = followAngle * (1 - p);
      reach = 0;
      scale = 1;
    }

    const baseOffsetX = restX - perpX * HAND_SIDE_OFFSET * centerPull;
    const baseOffsetY = restY - perpY * HAND_SIDE_OFFSET * centerPull;
    const currentAngle = state.targetAngle + swingAngleOffset;
    container.position.set(
      baseOffsetX + Math.cos(currentAngle) * reach + cosT * Math.max(0, reach * 0.4),
      baseOffsetY + Math.sin(currentAngle) * reach + sinT * Math.max(0, reach * 0.4)
    );
    container.rotation = currentAngle;
    container.scale.set(scale, scale);
  }

  public destroy(): void {
    this.rootContainer.destroy({ children: true });
  }
}
