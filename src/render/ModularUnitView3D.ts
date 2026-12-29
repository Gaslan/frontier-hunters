import * as THREE from 'three';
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
  CharacterAnimator3D,
  extractCanonicalBoneName,
} from './CharacterAnimator3D';
import {
  CHARACTER_VISUAL_SCALE,
  ModelRegistry,
  TARGET_HUMAN_HEIGHT,
  type CharacterInstance,
} from './ModelRegistry';
import {
  AssetLibrary3D,
  HpBarSprite3D,
} from './ProceduralAssets3D';
import {
  coreAngleToWorldYaw,
  toWorldX,
  toWorldZ,
} from './RenderConstants';

interface HandAnimState {
  active: boolean;
  weaponId: WeaponId;
  animType: WeaponAnimType;
  elapsed: number;
  duration: number;
  impactRatio: number;
  localTargetYaw: number;
}

export interface WeaponSocketTransform {
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number];
  readonly scale: readonly [number, number, number];
}

/**
 * Calibration table for attaching weapons (both .glb and procedural fallback)
 * into Mixamo hand bone sockets in normalized 1-meter socket space.
 */
export const WEAPON_SOCKET_TRANSFORMS: Readonly<
  Record<WeaponId, Readonly<Record<HandSlot, WeaponSocketTransform>>>
> = {
  hunting_knife: {
    left: { position: [0.02, 0.04, 0.02], rotation: [0, -Math.PI * 0.5, 0], scale: [1, 1, 1] },
    right: { position: [-0.02, 0.04, 0.02], rotation: [0, Math.PI * 0.5, 0], scale: [1, 1, 1] },
  },
  hand_axe: {
    left: {
      position: [0.02, 0.05, 0.03],
      rotation: [0, -Math.PI * 0.5, -Math.PI * 0.5],
      scale: [1, 1, 1],
    },
    right: {
      position: [-0.02, 0.05, 0.03],
      rotation: [0, Math.PI * 0.5, Math.PI * 0.5],
      scale: [1, 1, 1],
    },
  },
  short_bow: {
    left: { position: [0.0, 0.02, -0.18], rotation: [0, -Math.PI * 0.5, 0], scale: [1, 1, 1] },
    right: { position: [0.0, 0.02, -0.18], rotation: [0, Math.PI * 0.5, 0], scale: [1, 1, 1] },
  },
  hunting_spear: {
    left: { position: [0.02, 0.04, -0.25], rotation: [0, -Math.PI * 0.5, 0], scale: [1, 1, 1] },
    right: { position: [-0.02, 0.04, -0.25], rotation: [0, Math.PI * 0.5, 0], scale: [1, 1, 1] },
  },
  iron_mace: {
    left: { position: [0.02, 0.05, 0.04], rotation: [0, -Math.PI * 0.5, 0], scale: [1, 1, 1] },
    right: { position: [-0.02, 0.05, 0.04], rotation: [0, Math.PI * 0.5, 0], scale: [1, 1, 1] },
  },
  heavy_axe: {
    left: {
      position: [0.02, 0.06, -0.04],
      rotation: [0, -Math.PI * 0.5, -Math.PI * 0.5],
      scale: [1, 1, 1],
    },
    right: {
      position: [-0.02, 0.06, -0.04],
      rotation: [0, Math.PI * 0.5, Math.PI * 0.5],
      scale: [1, 1, 1],
    },
  },
};

/**
 * Mixamo glTF characters are exported facing +Z, matching coreAngleToWorldYaw().
 * Adjust here if a future rig uses a different forward axis.
 */
export const GLB_FACING_OFFSET_Y = 0;

const LEFT_HAND_NAMES = new Set<string>(['lefthand', 'handl', 'lhand']);
const RIGHT_HAND_NAMES = new Set<string>(['righthand', 'handr', 'rhand']);

/**
 * Finds the left or right hand bone on a cloned Mixamo/glTF character skeleton.
 * Ignores finger bones (e.g. mixamorigLeftHandIndex1) and prefers THREE.Bone nodes.
 */
export function findHandBone(
  root: THREE.Object3D,
  hand: HandSlot
): THREE.Object3D | null {
  const targets = hand === 'left' ? LEFT_HAND_NAMES : RIGHT_HAND_NAMES;
  let fallbackMatch: THREE.Object3D | null = null;
  let exactBoneMatch: THREE.Bone | null = null;

  root.traverse((node) => {
    if (exactBoneMatch !== null) {
      return;
    }
    const canonical = extractCanonicalBoneName(node.name);
    if (!targets.has(canonical)) {
      return;
    }
    if (node instanceof THREE.Bone) {
      exactBoneMatch = node;
    } else if (fallbackMatch === null) {
      fallbackMatch = node;
    }
  });

  return exactBoneMatch ?? fallbackMatch;
}

const HAND_SIDE_OFFSET = 0.38;
const HAND_HEIGHT_OFFSET = 0.78;
const HAND_FORWARD_OFFSET = 0.18;
const WALK_BOB_SPEED = 9.0;
const WALK_BOB_HEIGHT = 0.09;
const WALK_SWAY_RAD = 0.065;

function createIdleAnimState(weaponId: WeaponId): HandAnimState {
  return {
    active: false,
    weaponId,
    animType: 'thrust',
    elapsed: 0,
    duration: WEAPON_THRUST_DURATION,
    impactRatio: WEAPON_THRUST_IMPACT_RATIO,
    localTargetYaw: 0,
  };
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) * (-2 * t + 2)) / 2;
}

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function safeInverseScale(s: number): number {
  return Math.abs(s) > 1e-6 ? 1 / s : 1;
}

function applySocketTransform(
  socket: THREE.Group,
  weaponId: WeaponId,
  hand: HandSlot
): void {
  const t = WEAPON_SOCKET_TRANSFORMS[weaponId][hand];
  socket.position.set(t.position[0], t.position[1], t.position[2]);
  socket.rotation.set(t.rotation[0], t.rotation[1], t.rotation[2]);
  socket.scale.set(t.scale[0], t.scale[1], t.scale[2]);
}

function buildScaleCompensatedSocket(
  handBone: THREE.Object3D,
  stopAncestor: THREE.Object3D
): { compGroup: THREE.Group; socket: THREE.Group } {
  const accum = new THREE.Matrix4().identity();
  let cur: THREE.Object3D | null = handBone;
  while (cur !== null && cur !== stopAncestor) {
    cur.updateMatrix();
    accum.premultiply(cur.matrix);
    cur = cur.parent;
  }

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  accum.decompose(pos, quat, scale);

  const compGroup = new THREE.Group();
  compGroup.scale.set(
    safeInverseScale(scale.x) * CHARACTER_VISUAL_SCALE,
    safeInverseScale(scale.y) * CHARACTER_VISUAL_SCALE,
    safeInverseScale(scale.z) * CHARACTER_VISUAL_SCALE
  );

  const socket = new THREE.Group();
  compGroup.add(socket);
  handBone.add(compGroup);

  return { compGroup, socket };
}

/**
 * Hybrid modular 3D human unit: renders immediately with procedural 3D fallback,
 * then seamlessly swaps in a cloned Mixamo .glb rig with upper/lower body animation
 * blending and bone-socketed dual weapons when available via ModelRegistry.
 * Authored with local forward = +Z, left = +X, right = -X, up = +Y.
 */
export class ModularUnitView3D {
  public readonly rootGroup = new THREE.Group();

  private readonly assets: AssetLibrary3D;
  private readonly modelRegistry: ModelRegistry;
  private readonly roleId: UnitRoleId;

  private readonly proceduralGroup = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly leftHandGroup = new THREE.Group();
  private readonly rightHandGroup = new THREE.Group();

  private readonly glbModelGroup = new THREE.Group();
  private readonly silhouetteMesh: THREE.Mesh;
  private readonly hpBar: HpBarSprite3D;

  private leftProceduralWeapon: THREE.Object3D | null = null;
  private rightProceduralWeapon: THREE.Object3D | null = null;
  private leftGlbWeapon: THREE.Object3D | null = null;
  private rightGlbWeapon: THREE.Object3D | null = null;

  private leftWeaponSocket: THREE.Group | null = null;
  private rightWeaponSocket: THREE.Group | null = null;
  private leftScaleCompGroup: THREE.Group | null = null;
  private rightScaleCompGroup: THREE.Group | null = null;

  private characterInstance: CharacterInstance | null = null;
  private animator: CharacterAnimator3D | null = null;
  private isGlbActive = false;

  private leftWeaponId: WeaponId | null;
  private rightWeaponId: WeaponId | null;
  private leftWeaponReqId = 0;
  private rightWeaponReqId = 0;

  private readonly leftAnim: HandAnimState;
  private readonly rightAnim: HandAnimState;

  private facingAngle = 0;
  private moveSpeed = 0;
  private walkPhase = 0;
  private defeatedActive = false;
  private respawnAnimTimer = 0;
  private lastBodyAlpha = 1;
  private disposed = false;

  constructor(
    assets: AssetLibrary3D,
    leftWeaponId: WeaponId | null,
    rightWeaponId: WeaponId | null,
    roleId: UnitRoleId = 'leader',
    modelRegistry: ModelRegistry = ModelRegistry.shared
  ) {
    this.assets = assets;
    this.modelRegistry = modelRegistry;
    this.roleId = roleId;
    this.leftWeaponId = leftWeaponId;
    this.rightWeaponId = rightWeaponId;
    this.leftAnim = createIdleAnimState(leftWeaponId ?? 'hunting_knife');
    this.rightAnim = createIdleAnimState(rightWeaponId ?? 'hand_axe');

    const body = assets.createHumanBody(roleId);
    this.bodyGroup.add(body);

    const leftGlove = assets.createGlovedHand();
    this.leftHandGroup.add(leftGlove);

    const rightGlove = assets.createGlovedHand();
    this.rightHandGroup.add(rightGlove);

    this.proceduralGroup.add(this.bodyGroup, this.leftHandGroup, this.rightHandGroup);

    this.glbModelGroup.rotation.y = GLB_FACING_OFFSET_Y;
    this.glbModelGroup.visible = false;

    // GreaterDepth crimson silhouette lives directly under rootGroup so hiding
    // proceduralGroup when .glb loads preserves rock-occlusion visibility.
    const silScale = roleId === 'guard' || roleId === 'axeman' ? 0.8 : 0.74;
    this.silhouetteMesh = new THREE.Mesh(assets.unitCapsule, assets.matUnitSilhouette);
    this.silhouetteMesh.position.set(0, 0.8, 0);
    this.silhouetteMesh.scale.set(silScale, silScale, silScale);
    this.silhouetteMesh.castShadow = false;
    this.silhouetteMesh.receiveShadow = false;
    this.silhouetteMesh.renderOrder = 50;

    const isLeader = roleId === 'leader';
    this.hpBar = new HpBarSprite3D({
      width: isLeader ? 1.38 : 1.24,
      height: isLeader ? 0.34 : 0.3,
      canvasWidth: 192,
      canvasHeight: 52,
      fillColor: isLeader ? '#2ce040' : '#1cb4ff',
      textColor: '#ffffff',
      variant: isLeader ? 'leader' : 'squad',
    });
    this.hpBar.sprite.position.set(0, roleId === 'guard' ? 2.25 : 2.08, 0);

    this.rootGroup.add(
      this.proceduralGroup,
      this.glbModelGroup,
      this.silhouetteMesh,
      this.hpBar.sprite
    );

    if (leftWeaponId !== null) {
      this.attachWeaponToSlot('left', leftWeaponId);
    }
    if (rightWeaponId !== null) {
      this.attachWeaponToSlot('right', rightWeaponId);
    }

    this.applyHandPose('left', this.leftHandGroup, this.leftAnim);
    this.applyHandPose('right', this.rightHandGroup, this.rightAnim);

    void this.loadExternalCharacter();
  }

  private async loadExternalCharacter(): Promise<void> {
    const asset = await this.modelRegistry.loadHumanModel(this.roleId);
    if (this.disposed || asset === null) {
      return;
    }

    const instance = this.modelRegistry.instantiateCharacter(asset, this.roleId);
    if (this.disposed) {
      this.modelRegistry.disposeCharacterInstance(instance);
      return;
    }

    this.characterInstance = instance;
    this.glbModelGroup.add(instance.container);
    this.glbModelGroup.visible = true;
    this.proceduralGroup.visible = false;
    this.isGlbActive = true;

    this.silhouetteMesh.position.set(0, TARGET_HUMAN_HEIGHT * 0.45, 0);
    this.silhouetteMesh.scale.set(
      0.45 * CHARACTER_VISUAL_SCALE,
      0.78 * CHARACTER_VISUAL_SCALE,
      0.45 * CHARACTER_VISUAL_SCALE
    );
    this.hpBar.sprite.position.set(0, TARGET_HUMAN_HEIGHT + 0.55, 0);

    const leftBone = findHandBone(instance.modelRoot, 'left');
    if (leftBone !== null) {
      const built = buildScaleCompensatedSocket(leftBone, instance.container);
      this.leftScaleCompGroup = built.compGroup;
      this.leftWeaponSocket = built.socket;
    } else {
      const fallbackSocket = new THREE.Group();
      fallbackSocket.position.set(HAND_SIDE_OFFSET, HAND_HEIGHT_OFFSET, HAND_FORWARD_OFFSET);
      this.glbModelGroup.add(fallbackSocket);
      this.leftWeaponSocket = fallbackSocket;
    }

    const rightBone = findHandBone(instance.modelRoot, 'right');
    if (rightBone !== null) {
      const built = buildScaleCompensatedSocket(rightBone, instance.container);
      this.rightScaleCompGroup = built.compGroup;
      this.rightWeaponSocket = built.socket;
    } else {
      const fallbackSocket = new THREE.Group();
      fallbackSocket.position.set(-HAND_SIDE_OFFSET, HAND_HEIGHT_OFFSET, HAND_FORWARD_OFFSET);
      this.glbModelGroup.add(fallbackSocket);
      this.rightWeaponSocket = fallbackSocket;
    }

    this.animator = new CharacterAnimator3D(
      instance.modelRoot,
      instance.animations,
      instance.container
    );
    this.animator.update(0, this.moveSpeed, this.defeatedActive);

    if (this.leftWeaponId !== null) {
      this.attachWeaponToGlbSocket('left', this.leftWeaponId);
    }
    if (this.rightWeaponId !== null) {
      this.attachWeaponToGlbSocket('right', this.rightWeaponId);
    }
  }

  public isUsingGlbModel(): boolean {
    return this.isGlbActive;
  }

  public getAnimator(): CharacterAnimator3D | null {
    return this.animator;
  }

  public getWeaponSocket(hand: HandSlot): THREE.Group | null {
    return hand === 'left' ? this.leftWeaponSocket : this.rightWeaponSocket;
  }

  public getHandWeaponId(hand: HandSlot): WeaponId | null {
    return hand === 'left' ? this.leftWeaponId : this.rightWeaponId;
  }

  private createOrientedWeapon(weaponId: WeaponId, hand: HandSlot): THREE.Group {
    const mesh = this.assets.createWeaponMesh(weaponId);
    // Single-bladed hand_axe edge faces inward (toward centerline) on both hands
    if (weaponId === 'hand_axe') {
      mesh.scale.x = hand === 'left' ? -1 : 1;
    }
    return mesh;
  }

  private clearSlotWeaponMeshes(hand: HandSlot): void {
    if (hand === 'left') {
      if (this.leftProceduralWeapon !== null) {
        this.leftHandGroup.remove(this.leftProceduralWeapon);
        this.leftProceduralWeapon = null;
      }
      if (this.leftGlbWeapon !== null && this.leftWeaponSocket !== null) {
        this.leftWeaponSocket.remove(this.leftGlbWeapon);
      }
      this.leftGlbWeapon = null;
      return;
    }

    if (this.rightProceduralWeapon !== null) {
      this.rightHandGroup.remove(this.rightProceduralWeapon);
      this.rightProceduralWeapon = null;
    }
    if (this.rightGlbWeapon !== null && this.rightWeaponSocket !== null) {
      this.rightWeaponSocket.remove(this.rightGlbWeapon);
    }
    this.rightGlbWeapon = null;
  }

  private attachWeaponToGlbSocket(hand: HandSlot, weaponId: WeaponId): void {
    const socket = hand === 'left' ? this.leftWeaponSocket : this.rightWeaponSocket;
    if (socket === null) {
      return;
    }

    if (hand === 'left' && this.leftGlbWeapon !== null) {
      socket.remove(this.leftGlbWeapon);
      this.leftGlbWeapon = null;
    } else if (hand === 'right' && this.rightGlbWeapon !== null) {
      socket.remove(this.rightGlbWeapon);
      this.rightGlbWeapon = null;
    }

    applySocketTransform(socket, weaponId, hand);
    const immediateFallback = this.createOrientedWeapon(weaponId, hand);
    socket.add(immediateFallback);
    if (hand === 'left') {
      this.leftGlbWeapon = immediateFallback;
    } else {
      this.rightGlbWeapon = immediateFallback;
    }
  }

  private attachWeaponToSlot(hand: HandSlot, weaponId: WeaponId): void {
    const reqId = hand === 'left' ? ++this.leftWeaponReqId : ++this.rightWeaponReqId;

    // Immediate synchronous procedural weapon attachment (zero frame delay)
    const procWeapon = this.createOrientedWeapon(weaponId, hand);
    if (hand === 'left') {
      this.leftProceduralWeapon = procWeapon;
      this.leftHandGroup.add(procWeapon);
    } else {
      this.rightProceduralWeapon = procWeapon;
      this.rightHandGroup.add(procWeapon);
    }

    if (this.isGlbActive) {
      this.attachWeaponToGlbSocket(hand, weaponId);
    }

    // Async upgrade to external .glb weapon model when available
    void this.modelRegistry.loadWeaponModel(weaponId).then((loadedWeapon) => {
      if (this.disposed || loadedWeapon === null) {
        return;
      }
      const latestReqId = hand === 'left' ? this.leftWeaponReqId : this.rightWeaponReqId;
      const currentWeaponId = hand === 'left' ? this.leftWeaponId : this.rightWeaponId;
      if (reqId !== latestReqId || currentWeaponId !== weaponId) {
        return;
      }

      if (this.isGlbActive) {
        const socket = hand === 'left' ? this.leftWeaponSocket : this.rightWeaponSocket;
        if (socket !== null) {
          const prev = hand === 'left' ? this.leftGlbWeapon : this.rightGlbWeapon;
          if (prev !== null) {
            socket.remove(prev);
          }
          applySocketTransform(socket, weaponId, hand);
          socket.add(loadedWeapon);
          if (hand === 'left') {
            this.leftGlbWeapon = loadedWeapon;
          } else {
            this.rightGlbWeapon = loadedWeapon;
          }
        }
      } else {
        const handGroup = hand === 'left' ? this.leftHandGroup : this.rightHandGroup;
        const prev =
          hand === 'left' ? this.leftProceduralWeapon : this.rightProceduralWeapon;
        if (prev !== null) {
          handGroup.remove(prev);
        }
        handGroup.add(loadedWeapon);
        if (hand === 'left') {
          this.leftProceduralWeapon = loadedWeapon;
        } else {
          this.rightProceduralWeapon = loadedWeapon;
        }
      }
    });
  }

  public setHandWeapon(hand: HandSlot, weaponId: WeaponId | null): void {
    if (hand === 'left') {
      if (this.leftWeaponId === weaponId) {
        return;
      }
      this.leftWeaponId = weaponId;
      this.clearSlotWeaponMeshes('left');
      if (weaponId !== null) {
        this.attachWeaponToSlot('left', weaponId);
      } else {
        this.leftWeaponReqId += 1;
        this.leftAnim.active = false;
        this.leftAnim.elapsed = 0;
      }
      return;
    }

    if (this.rightWeaponId === weaponId) {
      return;
    }
    this.rightWeaponId = weaponId;
    this.clearSlotWeaponMeshes('right');
    if (weaponId !== null) {
      this.attachWeaponToSlot('right', weaponId);
    } else {
      this.rightWeaponReqId += 1;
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
    coreX: number,
    coreY: number,
    facingAngle: number,
    moveSpeed: number
  ): void {
    this.rootGroup.position.set(toWorldX(coreX), 0, toWorldZ(coreY));
    this.facingAngle = facingAngle;
    this.moveSpeed = moveSpeed;
    this.rootGroup.rotation.y = coreAngleToWorldYaw(facingAngle);
  }

  public updateHpBar(hpRatio: number, label: string, visible: boolean): void {
    this.hpBar.sprite.visible = visible;
    if (visible) {
      this.hpBar.update(hpRatio, label);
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
    // yaw delta in local space (since yaw = pi/2 - coreAngle -> dYaw = coreFacing - targetAngle)
    state.localTargetYaw = wrapAngle(this.facingAngle - targetAngle);

    if (this.animator !== null) {
      this.animator.playAttack(hand, animType, cfg.cooldown);
    }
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
    this.lastBodyAlpha = a;

    if (this.isGlbActive && this.animator !== null && this.animator.hasClip('death')) {
      this.glbModelGroup.position.set(0, 0, 0);
      this.glbModelGroup.rotation.set(0, GLB_FACING_OFFSET_Y, 0);
    } else if (this.isGlbActive) {
      this.glbModelGroup.position.set(0, 0.24 * eased, -0.2 * eased);
      this.glbModelGroup.rotation.set(-1.42 * eased, GLB_FACING_OFFSET_Y, 0.25 * eased);
    }

    this.bodyGroup.position.set(0, 0.24 * eased, -0.2 * eased);
    this.bodyGroup.rotation.set(-1.42 * eased, 0, 0.25 * eased);

    this.leftHandGroup.position.set(
      HAND_SIDE_OFFSET * (1 + 0.25 * eased),
      HAND_HEIGHT_OFFSET * (1 - 0.72 * eased),
      0.1 * (1 - eased)
    );
    this.leftHandGroup.rotation.set(-0.6 * eased, 0.4 * eased, 0);

    this.rightHandGroup.position.set(
      -HAND_SIDE_OFFSET * (1 + 0.25 * eased),
      HAND_HEIGHT_OFFSET * (1 - 0.72 * eased),
      0.1 * (1 - eased)
    );
    this.rightHandGroup.rotation.set(-0.6 * eased, -0.4 * eased, 0);

    this.rootGroup.scale.setScalar(1);
    this.rootGroup.visible = a > 0.01;
    this.silhouetteMesh.visible = false;
    this.hpBar.sprite.visible = false;
  }

  public clearDefeatedPose(): void {
    if (!this.defeatedActive) {
      return;
    }
    this.defeatedActive = false;
    this.lastBodyAlpha = 1;
    this.bodyGroup.position.set(0, 0, 0);
    this.bodyGroup.rotation.set(0, 0, 0);
    this.glbModelGroup.position.set(0, 0, 0);
    this.glbModelGroup.rotation.set(0, GLB_FACING_OFFSET_Y, 0);
    this.rootGroup.scale.setScalar(1);
    this.silhouetteMesh.visible = true;
    this.rootGroup.visible = true;
  }

  public triggerRespawnAnimation(): void {
    this.defeatedActive = false;
    this.respawnAnimTimer = 0.45;
    this.lastBodyAlpha = 1;
    this.bodyGroup.position.set(0, 0, 0);
    this.bodyGroup.rotation.set(0, 0, 0);
    this.glbModelGroup.position.set(0, 0, 0);
    this.glbModelGroup.rotation.set(0, GLB_FACING_OFFSET_Y, 0);
    this.rootGroup.scale.setScalar(0.35);
    this.silhouetteMesh.visible = true;
    this.rootGroup.visible = true;
  }

  public getAlpha(): number {
    return this.lastBodyAlpha;
  }

  public update(
    dt: number,
    speed: number = this.moveSpeed,
    isDead: boolean = this.defeatedActive
  ): void {
    const safeDt = dt > 0 ? dt : 0;
    this.moveSpeed = speed;

    if (this.respawnAnimTimer > 0 && !isDead) {
      this.respawnAnimTimer = Math.max(0, this.respawnAnimTimer - safeDt);
      const t = 1 - this.respawnAnimTimer / 0.45;
      const scale =
        t < 0.7
          ? 0.35 + easeOutCubic(t / 0.7) * 0.73
          : 1.08 - easeInOutQuad((t - 0.7) / 0.3) * 0.08;
      this.rootGroup.scale.setScalar(scale);
      if (this.respawnAnimTimer <= 0) {
        this.rootGroup.scale.setScalar(1);
      }
    }

    if (this.isGlbActive && this.animator !== null) {
      this.animator.update(safeDt, speed, isDead);
      return;
    }

    if (this.defeatedActive || isDead) {
      return;
    }

    const isMoving = this.moveSpeed > 5;
    this.advanceHandAnim(this.leftAnim, safeDt);
    this.advanceHandAnim(this.rightAnim, safeDt);

    // Subtle body lunge/twist composited with walk bob/sway
    let lungeZ = 0;
    let bodyYaw = 0;
    let bodyPitch = 0;
    let activeAnim: HandAnimState | null = null;
    let activeSign = 0;

    if (this.rightAnim.active && !this.leftAnim.active) {
      activeAnim = this.rightAnim;
      activeSign = -1;
    } else if (this.leftAnim.active && !this.rightAnim.active) {
      activeAnim = this.leftAnim;
      activeSign = 1;
    } else if (this.leftAnim.active && this.rightAnim.active) {
      if (this.leftAnim.elapsed <= this.rightAnim.elapsed) {
        activeAnim = this.leftAnim;
        activeSign = 1;
      } else {
        activeAnim = this.rightAnim;
        activeSign = -1;
      }
    }

    if (activeAnim !== null) {
      const p = Math.min(1, activeAnim.elapsed / Math.max(activeAnim.duration, 1e-4));
      const impact = activeAnim.impactRatio;
      if (activeAnim.animType === 'thrust') {
        const wave =
          p < 0.24
            ? -0.3 * (p / 0.24)
            : p < impact
              ? -0.3 + 1.3 * easeOutCubic((p - 0.24) / Math.max(impact - 0.24, 1e-4))
              : 1 - easeInOutQuad((p - impact) / Math.max(1 - impact, 1e-4));
        lungeZ = wave * (activeAnim.weaponId === 'hunting_spear' ? 0.14 : 0.08);
        bodyPitch = wave * 0.08;
        bodyYaw = activeSign * wave * 0.12;
      } else if (activeAnim.animType === 'chop') {
        const wave =
          p < 0.36
            ? -0.4 * easeOutCubic(p / 0.36)
            : p < 0.58
              ? -0.4 + 1.4 * easeInOutQuad((p - 0.36) / 0.22)
              : 1 - easeOutCubic((p - 0.58) / 0.42);
        lungeZ = wave * (activeAnim.weaponId === 'heavy_axe' ? 0.16 : 0.1);
        bodyPitch = wave * 0.11;
        bodyYaw = -activeSign * wave * 0.2;
      } else if (activeAnim.animType === 'swing') {
        const wave =
          p < 0.34
            ? -0.4 * easeOutCubic(p / 0.34)
            : p < 0.64
              ? -0.4 + 1.4 * easeInOutQuad((p - 0.34) / 0.3)
              : 1 - easeOutCubic((p - 0.64) / 0.36);
        lungeZ = wave * 0.12;
        bodyYaw = -activeSign * wave * 0.24;
      } else if (activeAnim.animType === 'shoot') {
        const wave =
          p < impact
            ? -0.5 * easeOutCubic(p / Math.max(impact, 1e-4))
            : -0.5 * (1 - easeOutCubic((p - impact) / Math.max(1 - impact, 1e-4)));
        lungeZ = wave * 0.08;
      }
    }

    if (isMoving) {
      this.walkPhase += safeDt * WALK_BOB_SPEED;
      const bob = Math.abs(Math.sin(this.walkPhase)) * WALK_BOB_HEIGHT;
      const sway = Math.sin(this.walkPhase) * WALK_SWAY_RAD;
      const damp = 1 - Math.exp(-16 * safeDt);
      this.bodyGroup.position.y = bob;
      this.bodyGroup.position.z += (lungeZ - this.bodyGroup.position.z) * damp;
      this.bodyGroup.rotation.z = sway;
      this.bodyGroup.rotation.x += (bodyPitch - this.bodyGroup.rotation.x) * damp;
      this.bodyGroup.rotation.y += (bodyYaw - this.bodyGroup.rotation.y) * damp;
    } else {
      const damp = 1 - Math.exp(-14 * safeDt);
      this.bodyGroup.position.y += (0 - this.bodyGroup.position.y) * damp;
      this.bodyGroup.position.z += (lungeZ - this.bodyGroup.position.z) * damp;
      this.bodyGroup.rotation.z += (0 - this.bodyGroup.rotation.z) * damp;
      this.bodyGroup.rotation.x += (bodyPitch - this.bodyGroup.rotation.x) * damp;
      this.bodyGroup.rotation.y += (bodyYaw - this.bodyGroup.rotation.y) * damp;
    }

    this.silhouetteMesh.position.y = 0.8 + this.bodyGroup.position.y;

    this.applyHandPose('left', this.leftHandGroup, this.leftAnim);
    this.applyHandPose('right', this.rightHandGroup, this.rightAnim);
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
    group: THREE.Group,
    state: HandAnimState
  ): void {
    // In local space (+Z forward), left hand = +X, right hand = -X
    const sideSign = hand === 'left' ? 1 : -1;
    const walkSwing =
      this.moveSpeed > 5
        ? Math.sin(this.walkPhase + (hand === 'left' ? 0 : Math.PI)) * 0.08
        : 0;

    const restX = sideSign * HAND_SIDE_OFFSET;
    const restY = HAND_HEIGHT_OFFSET;
    const restZ = HAND_FORWARD_OFFSET + walkSwing;

    if (!state.active) {
      group.position.set(restX, restY, restZ);
      group.rotation.set(0.08, -sideSign * 0.1, 0);
      group.scale.setScalar(1);
      return;
    }

    const p = Math.min(1, state.elapsed / Math.max(state.duration, 1e-4));
    const impact = state.impactRatio;
    const aimYaw = state.localTargetYaw;

    if (state.animType === 'thrust') {
      const isSpear = state.weaponId === 'hunting_spear';
      const pullBack = isSpear ? 0.34 : 0.2;
      const lungeDist = isSpear ? 0.78 : 0.56;
      const windupEnd = 0.24;
      const holdEnd = Math.min(0.85, impact + 0.08);

      let fwd = 0;
      let centerPull = 0;
      if (p < windupEnd) {
        const k = easeOutCubic(p / windupEnd);
        fwd = -pullBack * k;
        centerPull = 0.22 * k;
      } else if (p < impact) {
        const k = easeOutCubic((p - windupEnd) / Math.max(impact - windupEnd, 1e-4));
        fwd = -pullBack + (lungeDist + pullBack) * k;
        centerPull = 0.22 + 0.28 * k;
      } else if (p < holdEnd) {
        fwd = lungeDist;
        centerPull = 0.5;
      } else {
        const k = easeInOutQuad((p - holdEnd) / Math.max(1 - holdEnd, 1e-4));
        fwd = lungeDist * (1 - k);
        centerPull = 0.5 * (1 - k);
      }

      const sinT = Math.sin(aimYaw);
      const cosT = Math.cos(aimYaw);
      group.position.set(
        restX * (1 - centerPull) + sinT * fwd,
        restY + (isSpear ? 0.04 : 0),
        restZ + cosT * fwd
      );
      group.rotation.set(0.05, aimYaw, 0);
      group.scale.setScalar(1);
      return;
    }

    if (state.animType === 'chop') {
      const isHeavy = state.weaponId === 'heavy_axe';
      const windupEnd = 0.36;
      const strikeEnd = Math.min(0.64, impact + 0.08);

      let liftY = 0;
      let fwdZ = 0;
      let latX = restX;
      let pitchX = 0;
      let sweepY = 0;
      let scale = 1;

      if (p < windupEnd) {
        const k = easeOutCubic(p / windupEnd);
        liftY = (isHeavy ? 0.55 : 0.42) * k;
        fwdZ = -(isHeavy ? 0.24 : 0.16) * k;
        latX = restX * (1 + 0.28 * k);
        pitchX = -(isHeavy ? 1.1 : 0.92) * k;
        sweepY = sideSign * 0.45 * k;
        scale = 1 + (isHeavy ? 0.12 : 0.06) * k;
      } else if (p < strikeEnd) {
        const k = easeInOutQuad((p - windupEnd) / Math.max(strikeEnd - windupEnd, 1e-4));
        liftY = (isHeavy ? 0.55 : 0.42) * (1 - k) - 0.18 * k;
        fwdZ = -(isHeavy ? 0.24 : 0.16) + (isHeavy ? 0.8 : 0.64) * k;
        latX = restX * (1.28 - 1.55 * k);
        pitchX = -(isHeavy ? 1.1 : 0.92) + (isHeavy ? 1.95 : 1.72) * k;
        sweepY = sideSign * (0.45 - 1.25 * k);
        scale = 1 + (isHeavy ? 0.12 : 0.06) * (1 - k * 0.6);
      } else {
        const k = easeOutCubic((p - strikeEnd) / Math.max(1 - strikeEnd, 1e-4));
        liftY = -0.18 * (1 - k);
        fwdZ = (isHeavy ? 0.56 : 0.48) * (1 - k);
        latX = restX * (-0.27 + 1.27 * k);
        pitchX = 0.85 * (1 - k);
        sweepY = -sideSign * 0.8 * (1 - k);
        scale = 1;
      }

      group.position.set(latX, restY + liftY, restZ + fwdZ);
      group.rotation.set(pitchX, aimYaw + sweepY, sideSign * 0.15);
      group.scale.setScalar(scale);
      return;
    }

    if (state.animType === 'shoot') {
      const recoilEnd = Math.min(0.75, Math.max(impact + 0.14, 0.58));
      let fwd = 0;
      let centerPull = 0;
      if (p < impact) {
        const k = easeOutCubic(p / Math.max(impact, 1e-4));
        fwd = 0.2 * k;
        centerPull = 0.35 * k;
      } else if (p < recoilEnd) {
        const k = easeOutCubic((p - impact) / Math.max(recoilEnd - impact, 1e-4));
        fwd = 0.2 - 0.32 * k;
        centerPull = 0.35 * (1 - k * 0.5);
      } else {
        const k = easeInOutQuad((p - recoilEnd) / Math.max(1 - recoilEnd, 1e-4));
        fwd = -0.12 * (1 - k);
        centerPull = 0.175 * (1 - k);
      }

      group.position.set(restX * (1 - centerPull), restY + 0.08, restZ + fwd);
      group.rotation.set(0, aimYaw, 0);
      group.scale.setScalar(1);
      return;
    }

    // Wide horizontal swing (iron_mace)
    const windupEnd = 0.34;
    const slashEnd = 0.64;
    let sweepY = 0;
    let reachZ = 0;
    let latX = restX;
    let liftY = 0;

    if (p < windupEnd) {
      const k = easeOutCubic(p / windupEnd);
      sweepY = sideSign * 1.15 * k;
      reachZ = -0.15 * k;
      latX = restX * (1 + 0.32 * k);
      liftY = 0.16 * k;
    } else if (p < slashEnd) {
      const k = easeInOutQuad((p - windupEnd) / (slashEnd - windupEnd));
      sweepY = sideSign * (1.15 - 2.3 * k);
      const wave = Math.sin(k * Math.PI);
      reachZ = wave * 0.58;
      latX = restX * (1.32 - 1.65 * k);
      liftY = 0.16 * (1 - k);
    } else {
      const k = easeOutCubic((p - slashEnd) / (1 - slashEnd));
      sweepY = -sideSign * 1.15 * (1 - k);
      latX = restX * (-0.33 + 1.33 * k);
    }

    group.position.set(latX, restY + liftY, restZ + reachZ);
    group.rotation.set(0.2, aimYaw + sweepY, sideSign * 0.35);
    group.scale.setScalar(1);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.clearSlotWeaponMeshes('left');
    this.clearSlotWeaponMeshes('right');

    if (this.animator !== null) {
      this.animator.dispose();
      this.animator = null;
    }

    if (this.leftScaleCompGroup !== null && this.leftScaleCompGroup.parent !== null) {
      this.leftScaleCompGroup.parent.remove(this.leftScaleCompGroup);
    }
    this.leftScaleCompGroup = null;
    this.leftWeaponSocket = null;

    if (this.rightScaleCompGroup !== null && this.rightScaleCompGroup.parent !== null) {
      this.rightScaleCompGroup.parent.remove(this.rightScaleCompGroup);
    }
    this.rightScaleCompGroup = null;
    this.rightWeaponSocket = null;

    if (this.characterInstance !== null) {
      this.glbModelGroup.remove(this.characterInstance.container);
      this.modelRegistry.disposeCharacterInstance(this.characterInstance);
      this.characterInstance = null;
    }

    this.hpBar.dispose();
  }
}
