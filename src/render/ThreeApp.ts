import * as THREE from 'three';
import { FIXED_DT, MAX_FRAME_DT } from '../core/BalanceConfig';
import type { Simulation } from '../core/Simulation';
import {
  CAMERA_FAR,
  CAMERA_FOV,
  CAMERA_NEAR,
  CAMERA_OFFSET_X,
  CAMERA_OFFSET_Y,
  CAMERA_OFFSET_Z,
  SHADOW_BIAS,
  SHADOW_FRUSTUM_HALF_SIZE,
  SHADOW_MAP_SIZE_HIGH,
  SHADOW_MAP_SIZE_LOW,
  SHADOW_NORMAL_BIAS,
  SUN_OFFSET_X,
  SUN_OFFSET_Y,
  SUN_OFFSET_Z,
  type EffectsQuality,
} from './RenderConstants';
import { ModelRegistry } from './ModelRegistry';
import { WorldRenderer3D, type PendingVisualRewards } from './WorldRenderer3D';

export type { EffectsQuality, PendingVisualRewards };

const BG_COLOR = 0x26251f;

export class ThreeApp {
  private readonly container: HTMLElement;
  private readonly simulation: Simulation;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly worldRenderer: WorldRenderer3D;
  private readonly resizeObserver: ResizeObserver;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private paused = false;
  private destroyed = false;
  private currentShadowMapSize = SHADOW_MAP_SIZE_HIGH;

  // Precomputed sun orthonormal basis for texel snapping (zero allocations in frame loop)
  private readonly sunOffsetVec = new THREE.Vector3(SUN_OFFSET_X, SUN_OFFSET_Y, SUN_OFFSET_Z);
  private readonly lightForward = new THREE.Vector3();
  private readonly lightRight = new THREE.Vector3();
  private readonly lightUp = new THREE.Vector3();
  private readonly camTarget = new THREE.Vector3();
  private readonly shakeOffset = new THREE.Vector2();
  private readonly snappedTarget = new THREE.Vector3();

  private readonly onFrame = (timestamp: number): void => {
    if (this.destroyed) {
      return;
    }

    if (this.lastTimestamp === 0) {
      this.lastTimestamp = timestamp;
    }
    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const frameDt = Math.min(Math.max(0, rawDt), MAX_FRAME_DT);

    if (!this.paused) {
      this.accumulator += frameDt;
      while (this.accumulator >= FIXED_DT) {
        this.simulation.step(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
    }

    this.worldRenderer.update(this.simulation.getState(), this.paused ? 0 : frameDt);
    this.updateCameraAndSun();
    this.renderer.render(this.scene, this.camera);

    this.rafId = window.requestAnimationFrame(this.onFrame);
  };

  constructor(
    container: HTMLElement,
    simulation: Simulation,
    initialEffectsQuality: EffectsQuality = 'high',
    onVisualLootCollected?: () => void
  ) {
    this.container = container;
    this.simulation = simulation;

    this.scene.background = new THREE.Color(BG_COLOR);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(
      CAMERA_FOV,
      width / height,
      CAMERA_NEAR,
      CAMERA_FAR
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      stencil: true,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(width, height, false);

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    // Precompute sun basis vectors
    const worldUp = new THREE.Vector3(0, 1, 0);
    this.lightForward.copy(this.sunOffsetVec).negate().normalize();
    this.lightRight.crossVectors(worldUp, this.lightForward).normalize();
    this.lightUp.crossVectors(this.lightForward, this.lightRight).normalize();

    // Lighting: warm hemisphere + single directional sun with moving shadow frustum
    const hemiLight = new THREE.HemisphereLight(0xfff1d6, 0x3b3528, 0.72);
    this.scene.add(hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4dc, 1.85);
    this.sunLight.castShadow = true;
    const sc = this.sunLight.shadow.camera;
    sc.left = -SHADOW_FRUSTUM_HALF_SIZE;
    sc.right = SHADOW_FRUSTUM_HALF_SIZE;
    sc.top = SHADOW_FRUSTUM_HALF_SIZE;
    sc.bottom = -SHADOW_FRUSTUM_HALF_SIZE;
    sc.near = 2;
    sc.far = 80;
    sc.updateProjectionMatrix();
    this.sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE_HIGH, SHADOW_MAP_SIZE_HIGH);
    this.sunLight.shadow.bias = SHADOW_BIAS;
    this.sunLight.shadow.normalBias = SHADOW_NORMAL_BIAS;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.worldRenderer = new WorldRenderer3D(
      this.scene,
      simulation.getState(),
      simulation.events,
      simulation.getFogOfWar(),
      onVisualLootCollected
    );

    this.setHighQuality(initialEffectsQuality === 'high');
    this.worldRenderer.update(simulation.getState(), 0);
    this.updateCameraAndSun();
    this.renderer.render(this.scene, this.camera);

    this.resizeObserver = new ResizeObserver(() => {
      if (this.destroyed) return;
      this.handleResize();
    });
    this.resizeObserver.observe(container);

    this.rafId = window.requestAnimationFrame(this.onFrame);
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private updateCameraAndSun(): void {
    this.worldRenderer.getCameraTarget(this.camTarget);
    this.worldRenderer.getShakeOffset(this.shakeOffset);

    const shakeX = this.shakeOffset.x;
    const shakeZ = this.shakeOffset.y;

    this.camera.position.set(
      this.camTarget.x + CAMERA_OFFSET_X + shakeX,
      CAMERA_OFFSET_Y,
      this.camTarget.z + CAMERA_OFFSET_Z + shakeZ
    );
    this.camera.lookAt(
      this.camTarget.x + shakeX,
      0.4,
      this.camTarget.z + shakeZ
    );

    // Moving shadow frustum with light-space texel snapping to eliminate shimmering
    const texelSize = (SHADOW_FRUSTUM_HALF_SIZE * 2) / this.currentShadowMapSize;
    const rightProj = this.camTarget.dot(this.lightRight);
    const upProj = this.camTarget.dot(this.lightUp);
    const fwdProj = this.camTarget.dot(this.lightForward);

    const snappedRight = Math.round(rightProj / texelSize) * texelSize;
    const snappedUp = Math.round(upProj / texelSize) * texelSize;

    this.snappedTarget
      .set(0, 0, 0)
      .addScaledVector(this.lightRight, snappedRight)
      .addScaledVector(this.lightUp, snappedUp)
      .addScaledVector(this.lightForward, fwdProj);

    this.sunLight.target.position.copy(this.snappedTarget);
    this.sunLight.position.copy(this.snappedTarget).add(this.sunOffsetVec);
    this.sunLight.target.updateMatrixWorld();
  }

  public setHighQuality(high: boolean): void {
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(Math.min(dpr, high ? 2 : 1.25));

    const targetSize = high ? SHADOW_MAP_SIZE_HIGH : SHADOW_MAP_SIZE_LOW;
    if (targetSize !== this.currentShadowMapSize) {
      this.currentShadowMapSize = targetSize;
      this.sunLight.shadow.mapSize.set(targetSize, targetSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }

    this.worldRenderer.setEffectsQuality(high ? 'high' : 'low');
    this.handleResize();
  }

  public setEffectsQuality(quality: EffectsQuality): void {
    this.setHighQuality(quality === 'high');
  }

  public getPendingVisualRewards(): Readonly<PendingVisualRewards> {
    return this.worldRenderer.getPendingVisualRewards();
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.accumulator = 0;
    } else {
      this.lastTimestamp = 0;
    }
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.resizeObserver.disconnect();
    this.worldRenderer.destroy();
    ModelRegistry.disposeAll();

    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }

    this.renderer.dispose();
    const canvas = this.renderer.domElement;
    if (canvas.parentNode === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
