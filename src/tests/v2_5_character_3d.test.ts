import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { WEAPON_IDS, WEAPONS } from '../core/BalanceConfig';
import type { WeaponId } from '../core/types';
import {
  CharacterAnimator3D,
  extractCanonicalBoneName,
  filterUpperBodyClip,
  makeClipInPlace,
  measureClipHorizontalStride,
  resolveCharacterClips,
} from '../render/CharacterAnimator3D';
import {
  CHARACTER_VISUAL_SCALE,
  ModelRegistry,
  TARGET_HUMAN_HEIGHT,
} from '../render/ModelRegistry';
import {
  ModularUnitView3D,
  WEAPON_SOCKET_TRANSFORMS,
  findHandBone,
} from '../render/ModularUnitView3D';
import { AssetLibrary3D } from '../render/ProceduralAssets3D';

function buildSyntheticMixamoRig(opts: {
  height?: number;
  armScale?: number;
  useColonPrefix?: boolean;
  includeLeftHandBone?: boolean;
  includeRightHandBone?: boolean;
} = {}): {
  scene: THREE.Group;
  skinnedMesh: THREE.SkinnedMesh;
  bones: Record<string, THREE.Bone>;
} {
  const height = opts.height ?? 1.85;
  const armScale = opts.armScale ?? 1;
  const prefix = opts.useColonPrefix ? 'mixamorig:' : 'mixamorig';

  const scene = new THREE.Group();
  scene.name = 'RootScene';

  const hips = new THREE.Bone();
  hips.name = `${prefix}Hips`;
  hips.position.set(0, height * 0.5, 0);

  const spine = new THREE.Bone();
  spine.name = `${prefix}Spine`;
  spine.position.set(0, height * 0.12, 0);
  hips.add(spine);

  const spine1 = new THREE.Bone();
  spine1.name = `${prefix}Spine1`;
  spine1.position.set(0, height * 0.12, 0);
  spine.add(spine1);

  const neck = new THREE.Bone();
  neck.name = `${prefix}Neck`;
  neck.position.set(0, height * 0.15, 0);
  spine1.add(neck);

  const leftShoulder = new THREE.Bone();
  leftShoulder.name = `${prefix}LeftShoulder`;
  leftShoulder.position.set(height * 0.08, height * 0.1, 0);
  spine1.add(leftShoulder);

  const leftArm = new THREE.Bone();
  leftArm.name = `${prefix}LeftArm`;
  leftArm.position.set(height * 0.1, 0, 0);
  leftArm.scale.setScalar(armScale);
  leftShoulder.add(leftArm);

  const leftHand = new THREE.Bone();
  leftHand.name = `${prefix}LeftHand`;
  leftHand.position.set(height * 0.25, 0, 0);
  if (opts.includeLeftHandBone !== false) {
    leftArm.add(leftHand);
  }

  const leftFinger = new THREE.Bone();
  leftFinger.name = `${prefix}LeftHandIndex1`;
  leftHand.add(leftFinger);

  const rightShoulder = new THREE.Bone();
  rightShoulder.name = `${prefix}RightShoulder`;
  rightShoulder.position.set(-height * 0.08, height * 0.1, 0);
  spine1.add(rightShoulder);

  const rightArm = new THREE.Bone();
  rightArm.name = `${prefix}RightArm`;
  rightArm.position.set(-height * 0.1, 0, 0);
  rightArm.scale.setScalar(armScale);
  rightShoulder.add(rightArm);

  const rightHand = new THREE.Bone();
  rightHand.name = `${prefix}RightHand`;
  rightHand.position.set(-height * 0.25, 0, 0);
  if (opts.includeRightHandBone !== false) {
    rightArm.add(rightHand);
  }

  const leftUpLeg = new THREE.Bone();
  leftUpLeg.name = `${prefix}LeftUpLeg`;
  leftUpLeg.position.set(height * 0.07, 0, 0);
  hips.add(leftUpLeg);

  const leftLeg = new THREE.Bone();
  leftLeg.name = `${prefix}LeftLeg`;
  leftLeg.position.set(0, -height * 0.25, 0);
  leftUpLeg.add(leftLeg);

  const leftFoot = new THREE.Bone();
  leftFoot.name = `${prefix}LeftFoot`;
  leftFoot.position.set(0, -height * 0.25, 0);
  leftLeg.add(leftFoot);

  const rightUpLeg = new THREE.Bone();
  rightUpLeg.name = `${prefix}RightUpLeg`;
  rightUpLeg.position.set(-height * 0.07, 0, 0);
  hips.add(rightUpLeg);

  const rightLeg = new THREE.Bone();
  rightLeg.name = `${prefix}RightLeg`;
  rightLeg.position.set(0, -height * 0.25, 0);
  rightUpLeg.add(rightLeg);

  const rightFoot = new THREE.Bone();
  rightFoot.name = `${prefix}RightFoot`;
  rightFoot.position.set(0, -height * 0.25, 0);
  rightLeg.add(rightFoot);

  // Simple skinned box spanning [0, height] in Y
  const geo = new THREE.BoxGeometry(height * 0.3, height, height * 0.2);
  geo.translate(0, height * 0.5, 0);
  const posAttr = geo.attributes.position;
  const skinIndices = new Uint16Array(posAttr.count * 4);
  const skinWeights = new Float32Array(posAttr.count * 4);
  for (let i = 0; i < posAttr.count; i++) {
    skinIndices[i * 4] = 0;
    skinWeights[i * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
  const skinnedMesh = new THREE.SkinnedMesh(geo, mat);
  skinnedMesh.name = 'BodyMesh';
  skinnedMesh.add(hips);

  const boneList = [
    hips,
    spine,
    spine1,
    neck,
    leftShoulder,
    leftArm,
    leftHand,
    leftFinger,
    rightShoulder,
    rightArm,
    rightHand,
    leftUpLeg,
    leftLeg,
    leftFoot,
    rightUpLeg,
    rightLeg,
    rightFoot,
  ];
  const skeleton = new THREE.Skeleton(boneList);
  skinnedMesh.bind(skeleton);
  scene.add(skinnedMesh);

  return {
    scene,
    skinnedMesh,
    bones: {
      hips,
      spine,
      spine1,
      neck,
      leftShoulder,
      leftArm,
      leftHand,
      rightShoulder,
      rightArm,
      rightHand,
      leftUpLeg,
      leftLeg,
      leftFoot,
      rightUpLeg,
      rightLeg,
      rightFoot,
    },
  };
}

function makeQuatTrack(
  boneName: string,
  duration: number,
  angleZEnd: number
): THREE.QuaternionKeyframeTrack {
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, angleZEnd));
  return new THREE.QuaternionKeyframeTrack(
    `${boneName}.quaternion`,
    [0, duration],
    [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w]
  );
}

function makeFullMixamoClip(
  name: string,
  duration: number,
  angle = 0.6,
  prefix = 'mixamorig'
): THREE.AnimationClip {
  return new THREE.AnimationClip(name, duration, [
    makeQuatTrack(`${prefix}Hips`, duration, angle),
    makeQuatTrack(`${prefix}LeftUpLeg`, duration, angle),
    makeQuatTrack(`${prefix}LeftLeg`, duration, angle),
    makeQuatTrack(`${prefix}LeftFoot`, duration, angle),
    makeQuatTrack(`${prefix}RightUpLeg`, duration, angle),
    makeQuatTrack(`${prefix}RightLeg`, duration, angle),
    makeQuatTrack(`${prefix}RightFoot`, duration, angle),
    makeQuatTrack(`${prefix}Spine`, duration, angle),
    makeQuatTrack(`${prefix}Spine1`, duration, angle),
    makeQuatTrack(`${prefix}Neck`, duration, angle),
    makeQuatTrack(`${prefix}LeftShoulder`, duration, angle),
    makeQuatTrack(`${prefix}LeftArm`, duration, angle),
    makeQuatTrack(`${prefix}LeftHand`, duration, angle),
    makeQuatTrack(`${prefix}RightShoulder`, duration, angle),
    makeQuatTrack(`${prefix}RightArm`, duration, angle),
    makeQuatTrack(`${prefix}RightHand`, duration, angle),
  ]);
}

function makeFakeGltf(scene: THREE.Group, animations: THREE.AnimationClip[] = []): GLTF {
  return {
    scene,
    scenes: [scene],
    animations,
    cameras: [],
    asset: { version: '2.0' },
    parser: {} as GLTF['parser'],
    userData: {},
  };
}

function withStubDocument<T>(fn: () => Promise<T>): Promise<T> {
  const prevDocument = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => null,
    }),
  };
  return fn().finally(() => {
    if (prevDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  });
}

async function flushMicrotasks(count = 6): Promise<void> {
  for (let i = 0; i < count; i++) {
    await Promise.resolve();
  }
}

describe('V2.5 — Offline Draco, ModelRegistry, CharacterAnimator3D & Bone Sockets', () => {
  it('silently ignores Vite SPA HTML 200 fallback responses for missing .glb files', async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevFetch = (globalThis as { fetch?: unknown }).fetch;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'text/html; charset=utf-8' },
      arrayBuffer: async () => new TextEncoder().encode('<!doctype html><html></html>').buffer,
    }));

    (globalThis as { window?: unknown }).window = {};
    (globalThis as { fetch?: unknown }).fetch = fetchMock;

    const registry = new ModelRegistry();
    try {
      const result = await registry.loadHumanModel('leader');
      expect(result).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith('/assets/models/leader.glb');
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      registry.disposeAll();
      infoSpy.mockRestore();
      errorSpy.mockRestore();
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
      if (prevFetch === undefined) {
        delete (globalThis as { fetch?: unknown }).fetch;
      } else {
        (globalThis as { fetch?: unknown }).fetch = prevFetch;
      }
    }
  });

  it('caches .glb requests, falls back squad members to leader.glb, and silently returns null when absent', async () => {
    const fetchedUrls: string[] = [];
    const leaderRig = buildSyntheticMixamoRig({ height: 1.85 });
    const leaderGltf = makeFakeGltf(leaderRig.scene, [makeFullMixamoClip('Idle', 1)]);

    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const registry = new ModelRegistry({
      customGltfResolver: async (url) => {
        fetchedUrls.push(url);
        if (url.endsWith('/leader.glb')) {
          return leaderGltf;
        }
        return null;
      },
    });

    try {
      const [a, b, archer] = await Promise.all([
        registry.loadHumanModel('leader'),
        registry.loadHumanModel('leader'),
        registry.loadHumanModel('archer'),
      ]);

      expect(a).not.toBeNull();
      expect(b).not.toBeNull();
      expect(archer).not.toBeNull();
      expect(archer?.usesFallbackTemplate).toBe(true);
      expect(archer?.sourceRoleId).toBe('leader');

      const leaderFetches = fetchedUrls.filter((u) => u.endsWith('/leader.glb'));
      expect(leaderFetches.length).toBe(1);
      expect(errorSpy).not.toHaveBeenCalled();

      // Missing registry logs at most one info message, never console.error
      const emptyRegistry = new ModelRegistry({
        customGltfResolver: async () => null,
      });
      const r1 = await emptyRegistry.loadHumanModel('leader');
      const r2 = await emptyRegistry.loadHumanModel('guard');
      expect(r1).toBeNull();
      expect(r2).toBeNull();
      expect(infoSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).not.toHaveBeenCalled();
      emptyRegistry.disposeAll();
    } finally {
      registry.disposeAll();
      infoSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('clones independent skeletons, configures shadows/culling, normalizes 180cm and 0.018m rigs, and disposes cleanly', async () => {
    const cmRig = buildSyntheticMixamoRig({ height: 180 });
    const tinyRig = buildSyntheticMixamoRig({ height: 0.018 });

    const cmGltf = makeFakeGltf(cmRig.scene);
    const tinyGltf = makeFakeGltf(tinyRig.scene);

    const registry = new ModelRegistry({
      customGltfResolver: async (url) => {
        if (url.endsWith('/leader.glb')) return cmGltf;
        if (url.endsWith('/archer.glb')) return tinyGltf;
        return null;
      },
    });

    try {
      const leaderAsset = await registry.loadHumanModel('leader');
      const archerAsset = await registry.loadHumanModel('archer');
      expect(leaderAsset).not.toBeNull();
      expect(archerAsset).not.toBeNull();

      const instA = registry.instantiateCharacter(leaderAsset!);
      const instB = registry.instantiateCharacter(leaderAsset!);
      const instTiny = registry.instantiateCharacter(archerAsset!);

      let skelA: THREE.Skeleton | null = null;
      let skelB: THREE.Skeleton | null = null;
      instA.modelRoot.traverse((obj) => {
        if (obj instanceof THREE.SkinnedMesh) {
          skelA = obj.skeleton;
          expect(obj.castShadow).toBe(true);
          expect(obj.receiveShadow).toBe(true);
          expect(obj.frustumCulled).toBe(false);
        }
      });
      instB.modelRoot.traverse((obj) => {
        if (obj instanceof THREE.SkinnedMesh) {
          skelB = obj.skeleton;
        }
      });
      expect(skelA).not.toBeNull();
      expect(skelB).not.toBeNull();
      expect(skelA).not.toBe(skelB);

      const boxA = new THREE.Box3().setFromObject(instA.container);
      const sizeA = new THREE.Vector3();
      boxA.getSize(sizeA);
      expect(sizeA.y).toBeCloseTo(TARGET_HUMAN_HEIGHT, 2);
      expect(boxA.min.y).toBeCloseTo(0, 2);

      const boxTiny = new THREE.Box3().setFromObject(instTiny.container);
      const sizeTiny = new THREE.Vector3();
      boxTiny.getSize(sizeTiny);
      expect(sizeTiny.y).toBeCloseTo(TARGET_HUMAN_HEIGHT, 2);
      expect(boxTiny.min.y).toBeCloseTo(0, 2);

      registry.disposeCharacterInstance(instA);
      registry.disposeCharacterInstance(instB);
      registry.disposeCharacterInstance(instTiny);
      registry.disposeAll();

      // Re-use after disposeAll works cleanly
      const reloaded = await registry.loadHumanModel('leader');
      expect(reloaded).not.toBeNull();
    } finally {
      registry.disposeAll();
    }
  });

  it('strips horizontal root motion in Blender +90X and Y-up spaces while preserving vertical bounce and trimming frame-1 offset', () => {
    const startOffset = 0.0333;
    const times = [startOffset, startOffset + 0.5, startOffset + 1.0];

    // Blender +90° X Armature: Y is forward drift (0.83 -> 130.49), Z is vertical bounce (-92 -> -89 -> -92)
    const blenderHips = new THREE.VectorKeyframeTrack(
      'mixamorigHips.position',
      times,
      [
        0.02, 0.83, -92.0,
        10.5, 67.6, -89.0,
        0.01, 130.49, -92.0,
      ]
    );
    const blenderClip = new THREE.AnimationClip('Run', startOffset + 1.0, [blenderHips]);
    const blenderFixed = makeClipInPlace(blenderClip, new THREE.Vector3(0, 0, -1), true);
    const bTrack = blenderFixed.tracks[0] as THREE.VectorKeyframeTrack;

    // Leading 0.0333s trimmed so animation begins at t = 0
    expect(bTrack.times[0]).toBeCloseTo(0, 5);
    expect(bTrack.times[bTrack.times.length - 1]).toBeCloseTo(1.0, 5);
    expect(blenderFixed.duration).toBeCloseTo(1.0, 5);

    // Mid-cycle lateral pelvis weight shift (X = 10.5) & vertical bounce (Z = -89) preserved;
    // linear forward net drift subtracted so last frame closes cleanly onto frame 0
    expect(bTrack.values[3]).toBeCloseTo(10.505, 2);
    expect(bTrack.values[4]).toBeCloseTo(67.6 - (130.49 - 0.83) * 0.5, 2);
    expect(bTrack.values[5]).toBeCloseTo(-89.0, 4);
    expect(bTrack.values[6]).toBeCloseTo(0.02, 4);
    expect(bTrack.values[7]).toBeCloseTo(0.83, 4);
    expect(bTrack.values[8]).toBeCloseTo(-92.0, 4);

    // Original clip is never mutated
    expect(blenderHips.times[0]).toBeCloseTo(startOffset, 5);
    expect(blenderHips.values[7]).toBeCloseTo(130.49, 4);

    // Standard Y-up rig: Z is forward drift, Y is vertical bounce, X is lateral shift
    const yUpHips = new THREE.VectorKeyframeTrack(
      'mixamorigHips.position',
      [0, 0.5, 1.0],
      [
        0.0, 0.9, 0.0,
        0.2, 1.05, 0.65,
        0.0, 0.9, 1.3,
      ]
    );
    const yUpClip = new THREE.AnimationClip('RunYUp', 1.0, [yUpHips]);
    const yUpFixed = makeClipInPlace(yUpClip, new THREE.Vector3(0, 1, 0), true);
    const yTrack = yUpFixed.tracks[0] as THREE.VectorKeyframeTrack;
    expect(yTrack.values[3]).toBeCloseTo(0.2, 4);
    expect(yTrack.values[4]).toBeCloseTo(1.05, 4);
    expect(yTrack.values[5]).toBeCloseTo(0.0, 4);
    expect(yTrack.values[8]).toBeCloseTo(0.0, 4);
  });

  it('normalizes Mixamo bone names across naming conventions', () => {
    expect(extractCanonicalBoneName('mixamorigRightHand')).toBe('righthand');
    expect(extractCanonicalBoneName('mixamorig:RightHand')).toBe('righthand');
    expect(extractCanonicalBoneName('mixamorig1RightHand')).toBe('righthand');
    expect(extractCanonicalBoneName('RightHand')).toBe('righthand');
    expect(extractCanonicalBoneName('mixamorig:LeftHand.quaternion')).toBe('lefthand');
    expect(extractCanonicalBoneName('.bones[mixamorig:Spine1].quaternion')).toBe('spine1');
  });

  it('resolves clips case-insensitively with fallbacks and strips lower-body tracks from attacks', () => {
    const idle = makeFullMixamoClip('Standing Idle', 1.0);
    const run = makeFullMixamoClip('Sword And Shield Run', 0.8);
    const attackRight = makeFullMixamoClip('ATTACK_RIGHT', 0.7);
    const death = makeFullMixamoClip('Die', 1.2);

    const resolved = resolveCharacterClips([idle, run, attackRight, death]);
    expect(resolved.idle).toBe(idle);
    expect(resolved.run).toBe(run);
    expect(resolved.attack_right).not.toBeNull();
    // attack_left & bow_shoot fall back to attack_right when absent
    expect(resolved.attack_left).not.toBeNull();
    expect(resolved.bow_shoot).not.toBeNull();
    expect(resolved.death).toBe(death);

    const rightOnly = filterUpperBodyClip(attackRight, 'right', 'upper_right');
    const rightTrackBones = rightOnly.tracks.map((t) => extractCanonicalBoneName(t.name));
    expect(rightTrackBones).toContain('spine');
    expect(rightTrackBones).toContain('righthand');
    expect(rightTrackBones).not.toContain('lefthand');
    expect(rightTrackBones).not.toContain('hips');
    expect(rightTrackBones).not.toContain('leftupleg');
    expect(rightTrackBones).not.toContain('leftleg');
    expect(rightTrackBones).not.toContain('leftfoot');
    expect(rightTrackBones).not.toContain('rightupleg');
    expect(rightTrackBones).not.toContain('rightleg');
    expect(rightTrackBones).not.toContain('rightfoot');

    const leftOnly = filterUpperBodyClip(attackRight, 'left', 'upper_left');
    const leftTrackBones = leftOnly.tracks.map((t) => extractCanonicalBoneName(t.name));
    expect(leftTrackBones).toContain('lefthand');
    expect(leftTrackBones).not.toContain('righthand');
    expect(leftTrackBones).not.toContain('hips');

    const both = filterUpperBodyClip(attackRight, 'both', 'upper_bow');
    const bothTrackBones = both.tracks.map((t) => extractCanonicalBoneName(t.name));
    expect(bothTrackBones).toContain('lefthand');
    expect(bothTrackBones).toContain('righthand');
    expect(bothTrackBones).not.toContain('hips');
  });

  it('blends upper-body attacks over running legs and syncs run/attack timeScale and death clip', () => {
    const rig = buildSyntheticMixamoRig({ height: 1.85 });
    const idle = makeFullMixamoClip('Idle', 1.0, 0.05);
    const run = makeFullMixamoClip('Run', 0.8, 0.85);
    const attackRight = makeFullMixamoClip('Attack_Right', 0.6, 1.2);
    const attackLeft = makeFullMixamoClip('Attack_Left', 0.6, -1.2);
    const bowShoot = makeFullMixamoClip('Bow_Shoot', 0.7, 0.9);
    const death = makeFullMixamoClip('Death', 0.9, 1.5);

    const animator = new CharacterAnimator3D(rig.scene, [
      idle,
      run,
      attackRight,
      attackLeft,
      bowShoot,
      death,
    ]);

    try {
      animator.update(0.05, 0, false);
      expect(animator.getCurrentLocomotion()).toBe('idle');

      // Threshold speed > 15 switches to run and scales timeScale to [0.35, 2.5]
      animator.update(0.05, 110, false);
      expect(animator.getCurrentLocomotion()).toBe('run');
      expect(animator.getAction('run')?.timeScale).toBeCloseTo(1.0, 3);

      animator.update(0.05, 25, false);
      expect(animator.getAction('run')?.timeScale).toBeCloseTo(0.35, 3);

      animator.update(0.05, 260, false);
      expect(animator.getAction('run')?.timeScale).toBeCloseTo(2.364, 2);

      animator.update(0.05, 400, false);
      expect(animator.getAction('run')?.timeScale).toBeCloseTo(2.5, 3);

      // Simultaneous attack scales faster for hunting_knife than heavy_axe
      animator.playAttack('right', 'thrust', WEAPONS.hunting_knife.cooldown);
      const knifeScale = animator.getAction('attack_right')?.timeScale ?? 0;
      animator.playAttack('right', 'chop', WEAPONS.heavy_axe.cooldown);
      const heavyAxeScale = animator.getAction('attack_right')?.timeScale ?? 0;
      expect(knifeScale).toBeGreaterThan(heavyAxeScale);

      // Leg bone keeps updating from Run while right attack runs
      const legQuatBefore = rig.bones.leftUpLeg.quaternion.clone();
      animator.update(0.15, 110, false);
      expect(rig.bones.leftUpLeg.quaternion.equals(legQuatBefore)).toBe(false);

      // Attack finishes and fades back down without disabling locomotion
      animator.update(1.0, 110, false);
      expect(animator.getCurrentLocomotion()).toBe('run');

      // Death plays LoopOnce + clampWhenFinished
      animator.update(0.05, 0, true);
      expect(animator.getCurrentLocomotion()).toBe('dead');
      const deathAction = animator.getAction('death');
      expect(deathAction?.loop).toBe(THREE.LoopOnce);
      expect(deathAction?.clampWhenFinished).toBe(true);
    } finally {
      animator.dispose();
    }
  });

  it('synchronizes Run timeScale to measured horizontal stride speed in scaled Blender +90X rigs', () => {
    const scaleRoot = new THREE.Group();
    const normGroup = new THREE.Group();
    normGroup.scale.setScalar(2.146);
    scaleRoot.add(normGroup);

    const armature = new THREE.Group();
    armature.name = 'Armature';
    armature.scale.setScalar(0.01);
    armature.rotation.x = Math.PI * 0.5;
    normGroup.add(armature);

    const hips = new THREE.Bone();
    hips.name = 'mixamorigHips';
    armature.add(hips);

    const startOffset = 0.0333;
    const rawDuration = 1.4666;
    const runClip = new THREE.AnimationClip('Run', rawDuration, [
      new THREE.VectorKeyframeTrack(
        'mixamorigHips.position',
        [startOffset, startOffset + 0.71665, rawDuration],
        [
          0.02, 0.83, -92.25,
          10.6, 67.63, -92.35,
          0.01, 130.49, -92.25,
        ]
      ),
    ]);

    const expectedStride = measureClipHorizontalStride(
      runClip,
      new THREE.Vector3(0, 0, -1),
      0.02146
    );
    expect(expectedStride).toBeCloseTo(2.7825, 2);

    const animator = new CharacterAnimator3D(armature, [runClip], scaleRoot);
    try {
      const expectedAuthored = expectedStride / (rawDuration - startOffset);
      expect(animator.getAuthoredRunWorldSpeed()).toBeCloseTo(expectedAuthored, 2);
      expect(animator.getAuthoredRunWorldSpeed()).toBeCloseTo(1.941, 2);

      // At core base speed 110 px/s -> 2.20 m/s world velocity -> timeScale ≈ 2.20 / 1.941 ≈ 1.133
      animator.update(0.05, 110, false);
      expect(animator.getAction('run')?.timeScale).toBeCloseTo(2.2 / 1.941, 2);
    } finally {
      animator.dispose();
    }
  });

  it('upgrades ModularUnitView3D to .glb with scale-compensated bone sockets, all 6 weapons, and GreaterDepth silhouette', async () => {
    await withStubDocument(async () => {
      const rig = buildSyntheticMixamoRig({
        height: 180,
        armScale: 1,
        useColonPrefix: true,
      });
      const gltf = makeFakeGltf(rig.scene, [
        makeFullMixamoClip('Idle', 1.0, 0.05, 'mixamorig:'),
        makeFullMixamoClip('Run', 0.8, 0.8, 'mixamorig:'),
        makeFullMixamoClip('Attack_Right', 0.6, 1.0, 'mixamorig:'),
        makeFullMixamoClip('Attack_Left', 0.6, -1.0, 'mixamorig:'),
        makeFullMixamoClip('Bow_Shoot', 0.7, 0.9, 'mixamorig:'),
        makeFullMixamoClip('Death', 1.0, 1.4, 'mixamorig:'),
      ]);

      const registry = new ModelRegistry({
        customGltfResolver: async (url) => {
          if (url.endsWith('/leader.glb')) {
            return gltf;
          }
          if (url.endsWith('/weapons/short_bow.glb')) {
            const bowGroup = new THREE.Group();
            const mesh = new THREE.Mesh(
              new THREE.BoxGeometry(0.2, 0.8, 0.2),
              new THREE.MeshStandardMaterial({ color: 0x8b5a2b })
            );
            bowGroup.add(mesh);
            return makeFakeGltf(bowGroup);
          }
          return null;
        },
      });

      const assets = new AssetLibrary3D();
      const view = new ModularUnitView3D(
        assets,
        'hunting_knife',
        'hand_axe',
        'leader',
        registry
      );

      try {
        // Initially procedural fallback
        expect(view.isUsingGlbModel()).toBe(false);

        await flushMicrotasks(12);
        expect(view.isUsingGlbModel()).toBe(true);

        const leftBone = findHandBone(view.rootGroup, 'left');
        const rightBone = findHandBone(view.rootGroup, 'right');
        expect(leftBone).not.toBeNull();
        expect(rightBone).not.toBeNull();
        expect(leftBone?.name).toBe('mixamorig:LeftHand');
        expect(rightBone?.name).toBe('mixamorig:RightHand');

        // Verify 0.01cm rig bone scale compensation scales socket world scale to CHARACTER_VISUAL_SCALE
        const leftSocket = view.getWeaponSocket('left');
        const rightSocket = view.getWeaponSocket('right');
        expect(leftSocket).not.toBeNull();
        expect(rightSocket).not.toBeNull();

        view.rootGroup.updateMatrixWorld(true);
        const worldScale = new THREE.Vector3();
        leftSocket!.getWorldScale(worldScale);
        expect(worldScale.x).toBeCloseTo(CHARACTER_VISUAL_SCALE, 2);
        expect(worldScale.y).toBeCloseTo(CHARACTER_VISUAL_SCALE, 2);
        expect(worldScale.z).toBeCloseTo(CHARACTER_VISUAL_SCALE, 2);

        // GreaterDepth silhouette remains visible in .glb mode with stencil masking
        // to prevent self-occlusion red bleed on the character's head/shoulders
        let silMesh: THREE.Mesh | null = null;
        view.rootGroup.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material === assets.matUnitSilhouette) {
            silMesh = obj;
          }
          if (obj instanceof THREE.SkinnedMesh) {
            expect(obj.renderOrder).toBe(2);
            const charMat = obj.material as THREE.Material;
            expect(charMat.stencilWrite).toBe(true);
            expect(charMat.stencilRef).toBe(1);
            expect(charMat.stencilZPass).toBe(THREE.ReplaceStencilOp);
          }
        });
        expect(silMesh).not.toBeNull();
        expect(silMesh!.renderOrder).toBe(50);
        const silMat = silMesh!.material as THREE.MeshBasicMaterial;
        expect(silMat.depthFunc).toBe(THREE.GreaterDepth);
        expect(silMat.stencilFunc).toBe(THREE.NotEqualStencilFunc);
        expect(silMat.stencilRef).toBe(1);
        expect(silMesh!.visible).toBe(true);

        // Swap across all 6 weapons cleanly
        for (const weaponId of WEAPON_IDS as readonly WeaponId[]) {
          view.setHandWeapon('left', weaponId);
          expect(view.getHandWeaponId('left')).toBe(weaponId);
          const expected = WEAPON_SOCKET_TRANSFORMS[weaponId].left.position;
          expect(leftSocket!.position.x).toBeCloseTo(expected[0], 4);
          expect(leftSocket!.position.y).toBeCloseTo(expected[1], 4);
          expect(leftSocket!.position.z).toBeCloseTo(expected[2], 4);
          expect(leftSocket!.children.length).toBe(1);
        }

        // Async external .glb weapon hot-swap (short_bow)
        view.setHandWeapon('right', 'short_bow');
        await flushMicrotasks(8);
        expect(rightSocket!.children.length).toBe(1);

        // Trigger attack and advance animation loop
        view.triggerAttackAnimation('left', 'heavy_axe', 'chop', 0);
        view.update(0.05, 110, false);
        expect(view.getAnimator()?.getCurrentLocomotion()).toBe('run');

        // Defeated pose hides silhouette, clear restores it
        view.setDefeatedPose(1, 0);
        expect(silMesh!.visible).toBe(false);
        view.update(0.05, 0, true);
        expect(view.getAnimator()?.getCurrentLocomotion()).toBe('dead');
        view.clearDefeatedPose();
        expect(silMesh!.visible).toBe(true);
      } finally {
        view.dispose();
        registry.disposeAll();
        assets.dispose();
      }
    });
  });
});
