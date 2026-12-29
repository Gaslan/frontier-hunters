import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { SquadMemberId, UnitRoleId, WeaponId } from '../core/types';

export const CHARACTER_VISUAL_SCALE = 2.0;
export const TARGET_HUMAN_HEIGHT = 1.85 * CHARACTER_VISUAL_SCALE;

const REFERENCE_HUMAN_HEIGHT = 1.8;
const GLB_MAGIC_UINT32 = 0x46546c67; // 'glTF' little-endian
const OPEN_BRACE_BYTE = 0x7b; // '{'

const WEAPON_MIN_EXTENT_M = 0.12;
const WEAPON_MAX_EXTENT_M = 3.5;

const ROLE_TEMPLATE_SCALES: Readonly<Record<UnitRoleId, number>> = {
  leader: 1.0,
  archer: 0.94,
  axeman: 1.06,
  trapper: 0.97,
  guard: 1.1,
};

const ROLE_ACCENT_COLORS: Readonly<Record<UnitRoleId, number>> = {
  leader: 0xa62c2b,
  archer: 0x3b6e38,
  axeman: 0x9a5b32,
  trapper: 0xb47834,
  guard: 0x8fa0b3,
};

const TARGET_WEAPON_LENGTHS_M: Readonly<Record<WeaponId, number>> = {
  hunting_knife: 0.48,
  hand_axe: 0.68,
  short_bow: 0.82,
  hunting_spear: 1.65,
  iron_mace: 0.82,
  heavy_axe: 1.12,
};

export interface LoadedModelAsset {
  readonly roleId: UnitRoleId;
  readonly sourceRoleId: UnitRoleId;
  readonly gltf: GLTF;
  readonly scene: THREE.Group;
  readonly animations: readonly THREE.AnimationClip[];
  readonly usesFallbackTemplate: boolean;
}

export interface CharacterInstance {
  /** Outer wrapper added to unit view; scaled & grounded so height ~1.85m and feet sit at y = 0 */
  readonly container: THREE.Group;
  /** Cloned gltf.scene (from SkeletonUtils.clone) — pass this to AnimationMixer! */
  readonly modelRoot: THREE.Object3D;
  readonly animations: readonly THREE.AnimationClip[];
  readonly normalizationScale: number;
  readonly usesFallbackTemplate: boolean;
  readonly ownedGeometries: readonly THREE.BufferGeometry[];
  readonly ownedMaterials: readonly THREE.Material[];
}

export interface ModelRegistryOptions {
  readonly modelsBasePath?: string;
  readonly dracoDecoderPath?: string;
  readonly customGltfResolver?: (url: string) => Promise<GLTF | null>;
}

function isValidGltfBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength >= 12) {
    const magic = new DataView(buffer).getUint32(0, true);
    if (magic === GLB_MAGIC_UINT32) {
      return true;
    }
  }
  const bytes = new Uint8Array(buffer);
  const limit = Math.min(bytes.length, 64);
  for (let i = 0; i < limit; i++) {
    const b = bytes[i];
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) {
      continue;
    }
    return b === OPEN_BRACE_BYTE;
  }
  return false;
}

function getResourceDirectory(url: string): string {
  const slashIdx = url.lastIndexOf('/');
  return slashIdx >= 0 ? url.slice(0, slashIdx + 1) : '';
}

function disposeMaterialAndTextures(
  material: THREE.Material,
  disposedTextures: Set<THREE.Texture>,
  disposedMaterials: Set<THREE.Material>
): void {
  if (disposedMaterials.has(material)) {
    return;
  }
  disposedMaterials.add(material);

  const record = material as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const value = record[key];
    if (value instanceof THREE.Texture && !disposedTextures.has(value)) {
      disposedTextures.add(value);
      value.dispose();
    }
  }

  material.dispose();
}

function disposeGltfResources(gltf: GLTF): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();

  const roots = gltf.scenes && gltf.scenes.length > 0 ? gltf.scenes : [gltf.scene];
  for (let i = 0; i < roots.length; i++) {
    const root = roots[i];
    if (!root) continue;
    root.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh) {
        obj.skeleton.dispose();
      }
      if (obj instanceof THREE.Mesh) {
        if (!disposedGeometries.has(obj.geometry)) {
          disposedGeometries.add(obj.geometry);
          obj.geometry.dispose();
        }
        const mat = obj.material;
        if (Array.isArray(mat)) {
          for (let m = 0; m < mat.length; m++) {
            disposeMaterialAndTextures(mat[m], disposedTextures, disposedMaterials);
          }
        } else if (mat) {
          disposeMaterialAndTextures(mat, disposedTextures, disposedMaterials);
        }
      }
    });
  }
}

function isLoadedModelAsset(
  source: LoadedModelAsset | Pick<GLTF, 'scene' | 'animations'>
): source is LoadedModelAsset {
  return 'usesFallbackTemplate' in source;
}

export class ModelRegistry {
  public static readonly shared = new ModelRegistry();

  private readonly modelsBasePath: string;
  private readonly dracoDecoderPath: string;
  private readonly customGltfResolver: ((url: string) => Promise<GLTF | null>) | null;

  private readonly gltfCache = new Map<string, Promise<GLTF | null>>();
  private readonly loadedGltfs = new Set<GLTF>();

  private dracoLoader: DRACOLoader | null = null;
  private gltfLoader: GLTFLoader | null = null;
  private generation = 0;
  private loggedFallbackInfo = false;

  constructor(options: ModelRegistryOptions = {}) {
    this.modelsBasePath = (options.modelsBasePath ?? '/assets/models').replace(/\/+$/, '');
    this.dracoDecoderPath = options.dracoDecoderPath ?? '/draco/';
    this.customGltfResolver = options.customGltfResolver ?? null;
  }

  public static loadHumanModel(
    roleId: 'leader' | SquadMemberId
  ): Promise<LoadedModelAsset | null> {
    return ModelRegistry.shared.loadHumanModel(roleId);
  }

  public static loadWeaponModel(weaponId: WeaponId): Promise<THREE.Object3D | null> {
    return ModelRegistry.shared.loadWeaponModel(weaponId);
  }

  public static instantiateCharacter(
    source: LoadedModelAsset | Pick<GLTF, 'scene' | 'animations'>,
    roleId?: UnitRoleId
  ): CharacterInstance {
    return ModelRegistry.shared.instantiateCharacter(source, roleId);
  }

  public static disposeCharacterInstance(instance: CharacterInstance): void {
    ModelRegistry.shared.disposeCharacterInstance(instance);
  }

  public static disposeAll(): void {
    ModelRegistry.shared.disposeAll();
  }

  private ensureLoaders(): GLTFLoader {
    if (this.gltfLoader === null) {
      this.dracoLoader = new DRACOLoader();
      this.dracoLoader.setDecoderPath(this.dracoDecoderPath);
      this.gltfLoader = new GLTFLoader();
      this.gltfLoader.setDRACOLoader(this.dracoLoader);
    }
    return this.gltfLoader;
  }

  private fetchAndParseGltf(url: string, gen: number): Promise<GLTF | null> {
    if (this.customGltfResolver !== null) {
      return this.customGltfResolver(url)
        .then((gltf) => {
          if (gltf === null) {
            return null;
          }
          if (gen !== this.generation) {
            disposeGltfResources(gltf);
            return null;
          }
          this.loadedGltfs.add(gltf);
          return gltf;
        })
        .catch(() => null);
    }

    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      return Promise.resolve(null);
    }

    return (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          return null;
        }
        const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
        // Vite SPA dev server returns 200 OK text/html (index.html) for missing public files.
        if (contentType.includes('text/html')) {
          return null;
        }
        const buffer = await res.arrayBuffer();
        if (!isValidGltfBuffer(buffer)) {
          return null;
        }
        if (gen !== this.generation) {
          return null;
        }
        const loader = this.ensureLoaders();
        const gltf = await loader.parseAsync(buffer, getResourceDirectory(url));
        if (gen !== this.generation) {
          disposeGltfResources(gltf);
          return null;
        }
        this.loadedGltfs.add(gltf);
        return gltf;
      } catch {
        return null;
      }
    })();
  }

  private loadGltfCached(url: string): Promise<GLTF | null> {
    const existing = this.gltfCache.get(url);
    if (existing !== undefined) {
      return existing;
    }
    const gen = this.generation;
    const promise = this.fetchAndParseGltf(url, gen);
    this.gltfCache.set(url, promise);
    return promise;
  }

  private logProceduralFallbackOnce(): void {
    if (this.loggedFallbackInfo) {
      return;
    }
    this.loggedFallbackInfo = true;
    console.info(
      '[ModelRegistry] External .glb character models not found; using procedural 3D fallback.'
    );
  }

  public async loadHumanModel(
    roleId: 'leader' | SquadMemberId
  ): Promise<LoadedModelAsset | null> {
    const roleUrl = `${this.modelsBasePath}/${roleId}.glb`;
    const primary = await this.loadGltfCached(roleUrl);
    if (primary !== null) {
      return {
        roleId,
        sourceRoleId: roleId,
        gltf: primary,
        scene: primary.scene,
        animations: primary.animations,
        usesFallbackTemplate: false,
      };
    }

    if (roleId !== 'leader') {
      const leaderUrl = `${this.modelsBasePath}/leader.glb`;
      const leaderGltf = await this.loadGltfCached(leaderUrl);
      if (leaderGltf !== null) {
        return {
          roleId,
          sourceRoleId: 'leader',
          gltf: leaderGltf,
          scene: leaderGltf.scene,
          animations: leaderGltf.animations,
          usesFallbackTemplate: true,
        };
      }
    }

    this.logProceduralFallbackOnce();
    return null;
  }

  public async loadWeaponModel(weaponId: WeaponId): Promise<THREE.Object3D | null> {
    const url = `${this.modelsBasePath}/weapons/${weaponId}.glb`;
    const gltf = await this.loadGltfCached(url);
    if (gltf === null) {
      return null;
    }

    const wrapper = new THREE.Group();
    const cloned = gltf.scene.clone(true);
    cloned.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
      }
    });

    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    if (!box.isEmpty()) {
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxExtent = Math.max(size.x, size.y, size.z);
      if (
        maxExtent > 1e-5 &&
        (maxExtent < WEAPON_MIN_EXTENT_M || maxExtent > WEAPON_MAX_EXTENT_M)
      ) {
        const target = TARGET_WEAPON_LENGTHS_M[weaponId];
        cloned.scale.multiplyScalar(target / maxExtent);
      }
    }

    wrapper.add(cloned);
    return wrapper;
  }

  public instantiateCharacter(
    source: LoadedModelAsset | Pick<GLTF, 'scene' | 'animations'>,
    roleId?: UnitRoleId
  ): CharacterInstance {
    const effectiveRole: UnitRoleId =
      roleId ?? (isLoadedModelAsset(source) ? source.roleId : 'leader');
    const usesFallbackTemplate = isLoadedModelAsset(source)
      ? source.usesFallbackTemplate
      : false;

    const modelRoot = SkeletonUtils.clone(source.scene);
    modelRoot.updateMatrixWorld(true);

    modelRoot.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh) {
        obj.skeleton.update();
        obj.boundingBox = null;
      }
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        // Render after rocks/trees (renderOrder 0) and mark visible character pixels
        // in the stencil buffer so the GreaterDepth silhouette never bleeds over self.
        obj.renderOrder = 2;
        const markStencil = (mat: THREE.Material): void => {
          mat.stencilWrite = true;
          mat.stencilRef = 1;
          mat.stencilFunc = THREE.AlwaysStencilFunc;
          mat.stencilFail = THREE.KeepStencilOp;
          mat.stencilZFail = THREE.KeepStencilOp;
          mat.stencilZPass = THREE.ReplaceStencilOp;

          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.metalness = Math.min(mat.metalness, 0.15);
            mat.roughness = Math.max(mat.roughness, 0.42);
            mat.envMapIntensity = 1.35;
            if (mat.map !== null) {
              mat.map.colorSpace = THREE.SRGBColorSpace;
            }
            mat.needsUpdate = true;
          }
        };
        if (Array.isArray(obj.material)) {
          for (let m = 0; m < obj.material.length; m++) {
            markStencil(obj.material[m]);
          }
        } else if (obj.material) {
          markStencil(obj.material);
        }
      }
    });

    const box = new THREE.Box3().setFromObject(modelRoot);
    if (box.isEmpty()) {
      const pos = new THREE.Vector3();
      modelRoot.traverse((obj) => {
        obj.getWorldPosition(pos);
        box.expandByPoint(pos);
      });
    }

    const rawHeight = box.isEmpty() ? REFERENCE_HUMAN_HEIGHT : box.max.y - box.min.y;
    const normalizationScale =
      rawHeight > 1e-5 ? TARGET_HUMAN_HEIGHT / rawHeight : 1.0;

    const roleScale =
      usesFallbackTemplate && effectiveRole !== 'leader'
        ? ROLE_TEMPLATE_SCALES[effectiveRole]
        : 1.0;
    const finalScale = normalizationScale * roleScale;

    const minY = box.isEmpty() ? 0 : box.min.y;
    const normalizedGroup = new THREE.Group();
    normalizedGroup.scale.setScalar(finalScale);
    normalizedGroup.position.set(0, -minY * finalScale, 0);
    normalizedGroup.add(modelRoot);

    const container = new THREE.Group();
    container.add(normalizedGroup);

    const ownedGeometries: THREE.BufferGeometry[] = [];
    const ownedMaterials: THREE.Material[] = [];

    if (usesFallbackTemplate && effectiveRole !== 'leader') {
      const scarfGeo = new THREE.TorusGeometry(
        0.18 * CHARACTER_VISUAL_SCALE,
        0.045 * CHARACTER_VISUAL_SCALE,
        6,
        14
      );
      const scarfMat = new THREE.MeshStandardMaterial({
        color: ROLE_ACCENT_COLORS[effectiveRole],
        roughness: 0.78,
        metalness: 0.08,
      });
      const scarf = new THREE.Mesh(scarfGeo, scarfMat);
      scarf.rotation.x = Math.PI * 0.5;
      scarf.position.set(0, 1.42 * CHARACTER_VISUAL_SCALE * roleScale, 0);
      scarf.castShadow = true;
      scarf.receiveShadow = true;
      container.add(scarf);
      ownedGeometries.push(scarfGeo);
      ownedMaterials.push(scarfMat);
    }

    return {
      container,
      modelRoot,
      animations: source.animations,
      normalizationScale,
      usesFallbackTemplate,
      ownedGeometries,
      ownedMaterials,
    };
  }

  public disposeCharacterInstance(instance: CharacterInstance): void {
    instance.modelRoot.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh) {
        obj.skeleton.dispose();
      }
    });
    for (let i = 0; i < instance.ownedGeometries.length; i++) {
      instance.ownedGeometries[i].dispose();
    }
    for (let i = 0; i < instance.ownedMaterials.length; i++) {
      instance.ownedMaterials[i].dispose();
    }
  }

  public disposeAll(): void {
    this.generation += 1;
    this.loggedFallbackInfo = false;

    if (this.dracoLoader !== null) {
      this.dracoLoader.dispose();
      this.dracoLoader = null;
    }
    this.gltfLoader = null;

    for (const gltf of this.loadedGltfs) {
      disposeGltfResources(gltf);
    }
    this.loadedGltfs.clear();
    this.gltfCache.clear();
  }
}
