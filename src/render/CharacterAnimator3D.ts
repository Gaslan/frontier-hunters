import * as THREE from 'three';
import { LEADER_BASE_SPEED } from '../core/BalanceConfig';
import type { HandSlot, WeaponAnimType } from '../core/types';
import { WORLD_SCALE } from './RenderConstants';

export type CharacterClipKind =
  | 'idle'
  | 'run'
  | 'attack_right'
  | 'attack_left'
  | 'bow_shoot'
  | 'death';

export type UpperBodyFilterMode = 'right' | 'left' | 'both';

export type ResolvedCharacterClips = Record<CharacterClipKind, THREE.AnimationClip | null>;

const RUN_SPEED_THRESHOLD = 15;
const RUN_TIMESCALE_MIN = 0.35;
const RUN_TIMESCALE_MAX = 2.5;
const IDLE_TO_RUN_FADE = 0.14;
const RUN_TO_IDLE_FADE = 0.18;
const ATTACK_FADE_IN = 0.06;
const ATTACK_FADE_OUT = 0.1;
const DEATH_FADE_IN = 0.12;
const UPPER_BODY_ATTACK_WEIGHT = 7.0;

const LOWER_BODY_EXACT = new Set<string>(['hips', 'pelvis', 'root']);
const ROOT_MOTION_BONES = new Set<string>(['hips', 'pelvis']);
const UPPER_TORSO_EXACT = new Set<string>([
  'spine',
  'spine1',
  'spine2',
  'spine3',
  'chest',
  'upperchest',
  'neck',
  'head',
  'headtopend',
]);
const RIGHT_ARM_EXACT = new Set<string>([
  'rightshoulder',
  'rightarm',
  'rightforearm',
  'righthand',
]);
const LEFT_ARM_EXACT = new Set<string>([
  'leftshoulder',
  'leftarm',
  'leftforearm',
  'lefthand',
]);

const BONES_BRACKET_RE = /\.bones\[([^\]]+)\]/i;
const PROPERTY_SUFFIX_RE =
  /\.(position|quaternion|rotation|scale|morphTargetInfluences|visible)(\[[^\]]+\])?$/i;
const POSITION_SUFFIX_RE = /\.position$/i;
const MIXAMO_PREFIX_RE = /^mixamorig\d*[:_.]?/i;

/**
 * Normalizes Mixamo and generic bone/track names into a lowercase alphanumeric key.
 * Examples:
 * - "mixamorigRightHand.quaternion" -> "righthand"
 * - "mixamorig:RightHand" -> "righthand"
 * - "mixamorig1LeftForeArm.position" -> "leftforearm"
 * - ".bones[mixamorig:Spine1].quaternion" -> "spine1"
 */
export function extractCanonicalBoneName(trackOrBoneName: string): string {
  const bracketMatch = BONES_BRACKET_RE.exec(trackOrBoneName);
  let raw = bracketMatch !== null
    ? bracketMatch[1]
    : trackOrBoneName.replace(PROPERTY_SUFFIX_RE, '');

  const slashIdx = raw.lastIndexOf('/');
  if (slashIdx >= 0) {
    raw = raw.slice(slashIdx + 1);
  }

  raw = raw.replace(MIXAMO_PREFIX_RE, '');
  return raw.replace(/[:_.\-\s]+/g, '').toLowerCase();
}

export function isUpperBodyBone(
  canonicalBoneName: string,
  mode: UpperBodyFilterMode
): boolean {
  if (
    LOWER_BODY_EXACT.has(canonicalBoneName) ||
    canonicalBoneName.includes('upleg') ||
    canonicalBoneName.includes('leg') ||
    canonicalBoneName.includes('foot') ||
    canonicalBoneName.includes('toe')
  ) {
    return false;
  }

  if (UPPER_TORSO_EXACT.has(canonicalBoneName)) {
    return true;
  }

  if (mode === 'right' || mode === 'both') {
    if (
      RIGHT_ARM_EXACT.has(canonicalBoneName) ||
      canonicalBoneName.startsWith('righthand')
    ) {
      return true;
    }
  }

  if (mode === 'left' || mode === 'both') {
    if (
      LEFT_ARM_EXACT.has(canonicalBoneName) ||
      canonicalBoneName.startsWith('lefthand')
    ) {
      return true;
    }
  }

  return false;
}

export function filterUpperBodyClip(
  clip: THREE.AnimationClip,
  mode: UpperBodyFilterMode,
  suffix: string
): THREE.AnimationClip {
  const filteredTracks: THREE.KeyframeTrack[] = [];
  for (let i = 0; i < clip.tracks.length; i++) {
    const track = clip.tracks[i];
    const canonical = extractCanonicalBoneName(track.name);
    if (isUpperBodyBone(canonical, mode)) {
      filteredTracks.push(track.clone());
    }
  }
  return new THREE.AnimationClip(`${clip.name}_${suffix}`, clip.duration, filteredTracks);
}

interface HipsParentFrame {
  readonly localUp: THREE.Vector3;
  readonly worldScale: number;
}

/**
 * Computes the local up-axis vector and accumulated world scale inside the hips bone's
 * parent space up to `scaleRoot` (inclusive), supporting both Blender +90° X Armatures
 * and standard Y-up rigs.
 */
function computeHipsParentFrame(
  root: THREE.Object3D,
  scaleRoot: THREE.Object3D
): HipsParentFrame {
  let hipsNode: THREE.Object3D | null = null;
  root.traverse((node) => {
    if (hipsNode !== null) {
      return;
    }
    if (ROOT_MOTION_BONES.has(extractCanonicalBoneName(node.name))) {
      hipsNode = node;
    }
  });

  if (hipsNode === null) {
    return { localUp: new THREE.Vector3(0, 1, 0), worldScale: 1 };
  }
  const foundHips = hipsNode as THREE.Object3D;
  if (foundHips.parent === null) {
    return { localUp: new THREE.Vector3(0, 1, 0), worldScale: 1 };
  }

  const accum = new THREE.Matrix4().identity();
  let cur: THREE.Object3D | null = foundHips.parent;
  while (cur !== null) {
    cur.updateMatrix();
    accum.premultiply(cur.matrix);
    if (cur === scaleRoot) {
      break;
    }
    cur = cur.parent;
  }

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  accum.decompose(pos, quat, scale);

  const localUp = new THREE.Vector3(0, 1, 0).applyQuaternion(quat.invert());
  if (localUp.lengthSq() < 1e-6) {
    localUp.set(0, 1, 0);
  } else {
    localUp.normalize();
  }

  const avgScale = (Math.abs(scale.x) + Math.abs(scale.y) + Math.abs(scale.z)) / 3;
  const worldScale = Number.isFinite(avgScale) && avgScale > 1e-6 ? avgScale : 1;

  return { localUp, worldScale };
}

/**
 * Measures the total horizontal displacement (perpendicular to `localUpAxis`) of the
 * hips/pelvis `.position` track in Three.js world meters.
 */
export function measureClipHorizontalStride(
  clip: THREE.AnimationClip,
  localUpAxis: THREE.Vector3,
  parentWorldScale: number
): number {
  const up = localUpAxis.clone();
  if (up.lengthSq() < 1e-6) {
    up.set(0, 1, 0);
  } else {
    up.normalize();
  }

  for (let i = 0; i < clip.tracks.length; i++) {
    const track = clip.tracks[i];
    if (
      !(track instanceof THREE.VectorKeyframeTrack) ||
      !POSITION_SUFFIX_RE.test(track.name) ||
      !ROOT_MOTION_BONES.has(extractCanonicalBoneName(track.name))
    ) {
      continue;
    }

    const values = track.values;
    if (values.length < 6) {
      continue;
    }

    const last = values.length - 3;
    const dx = values[last] - values[0];
    const dy = values[last + 1] - values[1];
    const dz = values[last + 2] - values[2];
    const verticalProj = dx * up.x + dy * up.y + dz * up.z;
    const hx = dx - up.x * verticalProj;
    const hy = dy - up.y * verticalProj;
    const hz = dz - up.z * verticalProj;
    const safeScale =
      Number.isFinite(parentWorldScale) && parentWorldScale > 0 ? parentWorldScale : 0;
    return Math.hypot(hx, hy, hz) * safeScale;
  }

  return 0;
}

/**
 * Returns a cloned AnimationClip with horizontal hips/pelvis root motion locked
 * to the first frame (preserving vertical bounce along `localUpAxis`) and
 * optional trimming of leading non-zero start times (e.g. Blender frame 1 = 0.0333s).
 */
export function makeClipInPlace(
  clip: THREE.AnimationClip,
  localUpAxis: THREE.Vector3,
  trimLeadingTime = true
): THREE.AnimationClip {
  const cloned = clip.clone();

  if (trimLeadingTime) {
    let minStart = Infinity;
    for (let i = 0; i < cloned.tracks.length; i++) {
      const times = cloned.tracks[i].times;
      if (times.length > 0 && times[0] < minStart) {
        minStart = times[0];
      }
    }
    if (Number.isFinite(minStart) && minStart > 1e-4) {
      for (let i = 0; i < cloned.tracks.length; i++) {
        const times = cloned.tracks[i].times;
        for (let k = 0; k < times.length; k++) {
          const shifted = times[k] - minStart;
          times[k] = shifted > 0 ? shifted : 0;
        }
      }
      cloned.resetDuration();
    }
  }

  const up = localUpAxis.clone();
  if (up.lengthSq() < 1e-6) {
    up.set(0, 1, 0);
  } else {
    up.normalize();
  }

  for (let i = 0; i < cloned.tracks.length; i++) {
    const track = cloned.tracks[i];
    if (
      !(track instanceof THREE.VectorKeyframeTrack) ||
      !POSITION_SUFFIX_RE.test(track.name) ||
      !ROOT_MOTION_BONES.has(extractCanonicalBoneName(track.name))
    ) {
      continue;
    }

    const values = track.values;
    const times = track.times;
    if (values.length < 6 || times.length < 2) {
      continue;
    }

    // Subtract only the constant-velocity horizontal net drift (last - first)
    // so natural lateral pelvis weight shift and vertical bounce stay intact.
    const lastOffset = values.length - 3;
    const netDx = values[lastOffset] - values[0];
    const netDy = values[lastOffset + 1] - values[1];
    const netDz = values[lastOffset + 2] - values[2];
    const verticalProj = netDx * up.x + netDy * up.y + netDz * up.z;
    const driftX = netDx - up.x * verticalProj;
    const driftY = netDy - up.y * verticalProj;
    const driftZ = netDz - up.z * verticalProj;

    const t0 = times[0];
    const totalDuration = times[times.length - 1] - t0;
    const invDuration = totalDuration > 1e-6 ? 1 / totalDuration : 0;

    const count = Math.min(times.length, Math.floor(values.length / 3));
    for (let idx = 1; idx < count; idx++) {
      const alpha = (times[idx] - t0) * invDuration;
      const k = idx * 3;
      values[k] -= driftX * alpha;
      values[k + 1] -= driftY * alpha;
      values[k + 2] -= driftZ * alpha;
    }
  }

  return cloned;
}

function normalizeClipName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function findMatchingClip(
  entries: readonly { clip: THREE.AnimationClip; norm: string }[],
  exact: readonly string[],
  includes: readonly string[]
): THREE.AnimationClip | null {
  for (let e = 0; e < exact.length; e++) {
    const target = exact[e];
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].norm === target) {
        return entries[i].clip;
      }
    }
  }
  for (let s = 0; s < includes.length; s++) {
    const sub = includes[s];
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].norm.includes(sub)) {
        return entries[i].clip;
      }
    }
  }
  return null;
}

export function resolveCharacterClips(
  animations: readonly THREE.AnimationClip[]
): ResolvedCharacterClips {
  const entries = animations.map((clip) => ({
    clip,
    norm: normalizeClipName(clip.name),
  }));

  const idle = findMatchingClip(
    entries,
    ['idle', 'standing_idle', 'combat_idle', 'breathing_idle'],
    ['idle']
  );

  const run = findMatchingClip(
    entries,
    ['run', 'running', 'sword_and_shield_run', 'fast_run', 'sprint', 'jog', 'walk'],
    ['run', 'walk']
  );

  const rawAttackRight = findMatchingClip(
    entries,
    [
      'attack_right',
      'melee_right',
      'slash_right',
      'right_attack',
      'right_slash',
      'sword_and_shield_slash',
      'attack',
      'melee',
      'slash',
      'strike',
    ],
    ['attack_right', 'melee_right', 'slash_right', 'slash', 'attack', 'melee']
  );

  const dedicatedAttackLeft = findMatchingClip(
    entries,
    ['attack_left', 'melee_left', 'slash_left', 'left_attack', 'left_slash'],
    ['attack_left', 'melee_left', 'slash_left']
  );
  const rawAttackLeft = dedicatedAttackLeft ?? rawAttackRight;

  const dedicatedBowShoot = findMatchingClip(
    entries,
    ['bow_shoot', 'shoot', 'standing_draw_arrow', 'standing_aim_recoil', 'archery'],
    ['bow', 'shoot']
  );
  const rawBowShoot = dedicatedBowShoot ?? rawAttackRight;

  const death = findMatchingClip(
    entries,
    ['death', 'die', 'dying', 'dead', 'defeat'],
    ['death', 'die']
  );

  const attackRight = rawAttackRight
    ? filterUpperBodyClip(rawAttackRight, 'right', 'upper_right')
    : null;

  let attackLeft: THREE.AnimationClip | null = null;
  if (rawAttackLeft !== null) {
    const filteredLeft = filterUpperBodyClip(rawAttackLeft, 'left', 'upper_left');
    if (dedicatedAttackLeft === null && filteredLeft.tracks.length === 0) {
      attackLeft = filterUpperBodyClip(rawAttackLeft, 'right', 'upper_left');
    } else {
      attackLeft = filteredLeft;
    }
  }

  const bowShoot = rawBowShoot
    ? filterUpperBodyClip(rawBowShoot, 'both', 'upper_bow')
    : null;

  return {
    idle,
    run,
    attack_right: attackRight,
    attack_left: attackLeft,
    bow_shoot: bowShoot,
    death,
  };
}

interface MixerFinishedEvent {
  action: THREE.AnimationAction;
  direction: number;
}

export class CharacterAnimator3D {
  private readonly root: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips: ResolvedCharacterClips;

  private readonly idleAction: THREE.AnimationAction | null;
  private readonly runAction: THREE.AnimationAction | null;
  private readonly attackRightAction: THREE.AnimationAction | null;
  private readonly attackLeftAction: THREE.AnimationAction | null;
  private readonly bowShootAction: THREE.AnimationAction | null;
  private readonly deathAction: THREE.AnimationAction | null;

  private readonly authoredRunWorldSpeed: number;
  private currentLocomotion: 'idle' | 'run' | null = null;
  private isDeadState = false;
  private disposed = false;

  private readonly onActionFinished = (event: MixerFinishedEvent): void => {
    const action = event.action;
    if (
      action === this.attackRightAction ||
      action === this.attackLeftAction ||
      action === this.bowShootAction
    ) {
      action.fadeOut(ATTACK_FADE_OUT);
    }
  };

  constructor(
    root: THREE.Object3D,
    animations: readonly THREE.AnimationClip[],
    scaleRoot: THREE.Object3D = root
  ) {
    this.root = root;
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = resolveCharacterClips(animations);

    const frame = computeHipsParentFrame(root, scaleRoot);
    const idleClip = this.clips.idle
      ? makeClipInPlace(this.clips.idle, frame.localUp, true)
      : null;
    const runClip = this.clips.run
      ? makeClipInPlace(this.clips.run, frame.localUp, true)
      : null;

    if (this.clips.run !== null && runClip !== null && runClip.duration > 0.05) {
      const strideMeters = measureClipHorizontalStride(
        this.clips.run,
        frame.localUp,
        frame.worldScale
      );
      this.authoredRunWorldSpeed =
        strideMeters > 0.1
          ? strideMeters / runClip.duration
          : LEADER_BASE_SPEED * WORLD_SCALE;
    } else {
      this.authoredRunWorldSpeed = LEADER_BASE_SPEED * WORLD_SCALE;
    }

    this.idleAction = idleClip ? this.mixer.clipAction(idleClip) : null;
    this.runAction = runClip ? this.mixer.clipAction(runClip) : null;
    this.attackRightAction = this.clips.attack_right
      ? this.configureUpperBodyAction(this.mixer.clipAction(this.clips.attack_right))
      : null;
    this.attackLeftAction = this.clips.attack_left
      ? this.configureUpperBodyAction(this.mixer.clipAction(this.clips.attack_left))
      : null;
    this.bowShootAction = this.clips.bow_shoot
      ? this.configureUpperBodyAction(this.mixer.clipAction(this.clips.bow_shoot))
      : null;
    this.deathAction = this.clips.death
      ? this.configureOneShotAction(this.mixer.clipAction(this.clips.death))
      : null;

    if (this.idleAction !== null) {
      this.idleAction.setLoop(THREE.LoopRepeat, Infinity);
    }
    if (this.runAction !== null) {
      this.runAction.setLoop(THREE.LoopRepeat, Infinity);
    }

    this.mixer.addEventListener('finished', this.onActionFinished);
  }

  private configureOneShotAction(action: THREE.AnimationAction): THREE.AnimationAction {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  }

  private configureUpperBodyAction(action: THREE.AnimationAction): THREE.AnimationAction {
    this.configureOneShotAction(action);
    action.setEffectiveWeight(0);
    return action;
  }

  public hasClip(kind: CharacterClipKind): boolean {
    return this.clips[kind] !== null;
  }

  public getCurrentLocomotion(): 'idle' | 'run' | 'dead' | null {
    return this.isDeadState ? 'dead' : this.currentLocomotion;
  }

  public getAuthoredRunWorldSpeed(): number {
    return this.authoredRunWorldSpeed;
  }

  public getAction(kind: CharacterClipKind): THREE.AnimationAction | null {
    switch (kind) {
      case 'idle':
        return this.idleAction;
      case 'run':
        return this.runAction;
      case 'attack_right':
        return this.attackRightAction;
      case 'attack_left':
        return this.attackLeftAction;
      case 'bow_shoot':
        return this.bowShootAction;
      case 'death':
        return this.deathAction;
    }
  }

  public update(dt: number, speed: number, isDead: boolean): void {
    if (this.disposed) {
      return;
    }
    const safeDt = dt > 0 ? dt : 0;

    if (isDead) {
      if (!this.isDeadState) {
        this.isDeadState = true;
        this.currentLocomotion = null;
        this.attackRightAction?.stop();
        this.attackLeftAction?.stop();
        this.bowShootAction?.stop();
        this.idleAction?.stop();
        this.runAction?.stop();

        if (this.deathAction !== null) {
          this.deathAction.stopFading();
          this.deathAction.reset();
          this.deathAction.setLoop(THREE.LoopOnce, 1);
          this.deathAction.clampWhenFinished = true;
          this.deathAction.setEffectiveWeight(1);
          this.deathAction.fadeIn(DEATH_FADE_IN);
          this.deathAction.play();
        }
      }
      this.mixer.update(safeDt);
      return;
    }

    if (this.isDeadState) {
      this.isDeadState = false;
      this.deathAction?.stop();
      this.currentLocomotion = null;
    }

    const shouldRun = speed > RUN_SPEED_THRESHOLD;
    const rawRatio = (speed * WORLD_SCALE) / this.authoredRunWorldSpeed;
    const runTimeScale =
      rawRatio < RUN_TIMESCALE_MIN
        ? RUN_TIMESCALE_MIN
        : rawRatio > RUN_TIMESCALE_MAX
          ? RUN_TIMESCALE_MAX
          : rawRatio;

    if (shouldRun && this.runAction !== null) {
      this.runAction.setEffectiveTimeScale(runTimeScale);
      if (this.currentLocomotion !== 'run') {
        const prevIdle = this.currentLocomotion === 'idle' ? this.idleAction : null;
        this.runAction.stopFading();
        this.runAction.enabled = true;
        this.runAction.setEffectiveWeight(1);
        this.runAction.play();
        if (prevIdle !== null) {
          prevIdle.crossFadeTo(this.runAction, IDLE_TO_RUN_FADE, false);
        }
        this.currentLocomotion = 'run';
      }
    } else if (this.idleAction !== null) {
      if (this.currentLocomotion !== 'idle') {
        const prevRun = this.currentLocomotion === 'run' ? this.runAction : null;
        this.idleAction.stopFading();
        this.idleAction.enabled = true;
        this.idleAction.setEffectiveTimeScale(1);
        this.idleAction.setEffectiveWeight(1);
        this.idleAction.play();
        if (prevRun !== null) {
          prevRun.crossFadeTo(this.idleAction, RUN_TO_IDLE_FADE, false);
        }
        this.currentLocomotion = 'idle';
      }
    } else if (this.runAction !== null) {
      this.runAction.setEffectiveTimeScale(runTimeScale);
      if (this.currentLocomotion !== 'run') {
        this.runAction.enabled = true;
        this.runAction.setEffectiveWeight(1);
        this.runAction.play();
        this.currentLocomotion = 'run';
      }
    }

    this.mixer.update(safeDt);
  }

  public playAttack(
    hand: HandSlot,
    animType: WeaponAnimType,
    cooldownSec: number
  ): void {
    if (this.disposed || this.isDeadState) {
      return;
    }

    const action =
      animType === 'shoot'
        ? this.bowShootAction
        : hand === 'left'
          ? this.attackLeftAction
          : this.attackRightAction;

    if (action === null) {
      return;
    }

    const safeCooldown = Math.max(0.25, cooldownSec);
    const desiredDuration = Math.max(
      0.28,
      Math.min(safeCooldown * 0.82, 0.22 + safeCooldown * 0.48)
    );
    const clipDuration = action.getClip().duration;
    const rawScale = clipDuration > 1e-4 ? clipDuration / desiredDuration : 1.0;
    const timeScale = rawScale < 0.55 ? 0.55 : rawScale > 3.0 ? 3.0 : rawScale;

    action.stopFading();
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.setEffectiveTimeScale(timeScale);
    action.setEffectiveWeight(UPPER_BODY_ATTACK_WEIGHT);
    action.fadeIn(ATTACK_FADE_IN);
    action.play();
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.mixer.removeEventListener('finished', this.onActionFinished);
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}
