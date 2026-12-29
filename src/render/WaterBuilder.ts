import * as THREE from 'three';
import type { MapObstacle } from '../core/types';
import { toWorldSize, toWorldX, toWorldZ } from './RenderConstants';
import type { TextureRegistry } from './TextureRegistry';

const NORMAL_REPEAT = 3;
const SCROLL_SPEED_X = 0.035;
const SCROLL_SPEED_Y = 0.022;

export class WaterBuilder {
  public readonly group = new THREE.Group();
  public readonly lakeCount: number;

  private readonly discGeo: THREE.CircleGeometry | null = null;
  private readonly shoreMat: THREE.MeshStandardMaterial | null = null;
  private readonly waterMat: THREE.MeshStandardMaterial | null = null;
  private waterNormalTex: THREE.Texture;
  private highQuality = true;
  private unsubscribeNormal: (() => void) | null = null;

  constructor(obstacles: readonly MapObstacle[], textures: TextureRegistry) {
    this.waterNormalTex = textures.getTexture('waterNormal');
    this.waterNormalTex.repeat.set(NORMAL_REPEAT, NORMAL_REPEAT);

    const lakes: MapObstacle[] = [];
    for (let i = 0; i < obstacles.length; i++) {
      if (obstacles[i].kind === 'lake') {
        lakes.push(obstacles[i]);
      }
    }
    this.lakeCount = lakes.length;

    if (lakes.length === 0) {
      return;
    }

    const discGeo = new THREE.CircleGeometry(1, 28);
    discGeo.rotateX(-Math.PI * 0.5);
    this.discGeo = discGeo;

    const shoreMat = new THREE.MeshStandardMaterial({
      color: 0x5c5140,
      roughness: 0.94,
      metalness: 0.02,
    });
    this.shoreMat = shoreMat;

    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x1e5c68,
      roughness: 0.18,
      metalness: 0.1,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      normalMap: this.waterNormalTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
    });
    this.waterMat = waterMat;

    this.unsubscribeNormal = textures.onTextureUpdated('waterNormal', (nextTex) => {
      nextTex.repeat.set(NORMAL_REPEAT, NORMAL_REPEAT);
      nextTex.offset.copy(this.waterNormalTex.offset);
      this.waterNormalTex = nextTex;
      waterMat.normalMap = nextTex;
      waterMat.needsUpdate = true;
    });

    const shoreMesh = new THREE.InstancedMesh(discGeo, shoreMat, lakes.length);
    const waterMesh = new THREE.InstancedMesh(discGeo, waterMat, lakes.length);
    shoreMesh.receiveShadow = true;
    waterMesh.receiveShadow = true;
    shoreMesh.frustumCulled = false;
    waterMesh.frustumCulled = false;
    waterMesh.renderOrder = 1;

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();

    for (let i = 0; i < lakes.length; i++) {
      const obs = lakes[i];
      const r = toWorldSize(obs.radius);
      const wx = toWorldX(obs.x);
      const wz = toWorldZ(obs.y);

      pos.set(wx, 0.02, wz);
      scale.set(r * 1.12, 1, r * 1.12);
      mat4.compose(pos, quat, scale);
      shoreMesh.setMatrixAt(i, mat4);

      pos.set(wx, 0.05, wz);
      scale.set(r, 1, r);
      mat4.compose(pos, quat, scale);
      waterMesh.setMatrixAt(i, mat4);
    }

    shoreMesh.instanceMatrix.needsUpdate = true;
    waterMesh.instanceMatrix.needsUpdate = true;
    this.group.add(shoreMesh, waterMesh);
  }

  public setHighQuality(high: boolean): void {
    this.highQuality = high;
  }

  public update(dt: number, highQuality?: boolean): void {
    const animate = highQuality ?? this.highQuality;
    if (!animate || dt <= 0 || this.lakeCount === 0) {
      return;
    }
    this.waterNormalTex.offset.x = (this.waterNormalTex.offset.x + dt * SCROLL_SPEED_X) % 1;
    this.waterNormalTex.offset.y = (this.waterNormalTex.offset.y + dt * SCROLL_SPEED_Y) % 1;
  }

  public dispose(): void {
    if (this.unsubscribeNormal) {
      this.unsubscribeNormal();
      this.unsubscribeNormal = null;
    }
    this.discGeo?.dispose();
    this.shoreMat?.dispose();
    this.waterMat?.dispose();
  }
}
