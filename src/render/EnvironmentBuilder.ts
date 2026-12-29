import * as THREE from 'three';
import { getZoneIdAt, pointToSegmentDistSq } from '../core/WorldMap';
import type { GameState, MapObstacle, RoadPolyline, ZoneGateState } from '../core/types';
import { toWorldSize, toWorldX, toWorldZ } from './RenderConstants';

const BUSH_TARGET_COUNT = 200;
const PEBBLE_TARGET_COUNT = 60;
const BORDER_MARGIN_PX = 160;
const CAMP_CLEARANCE_PX = 55;
const ROAD_CLEARANCE_PX = 36;
const GATE_CLEARANCE_PX = 140;
const OBSTACLE_CLEARANCE_PX = 26;

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createSculptedRockGeometry(
  baseGeo: THREE.BufferGeometry,
  seed: number,
  cragAmount: number
): THREE.BufferGeometry {
  const posAttr = baseGeo.getAttribute('position');
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);

    const n1 = Math.sin(x * 3.1 + seed) * Math.cos(y * 2.7 - seed * 0.4) * Math.sin(z * 2.9 + 1.3);
    const n2 = Math.cos(x * 5.2 - z * 4.1 + seed * 0.7) * 0.45;
    const disp = 1 + (n1 * 0.72 + n2 * 0.45) * cragAmount;

    let nx = x * disp;
    let ny = y * disp;
    let nz = z * disp;

    // Slight base flattening so rock walls seat solidly into terrain
    if (ny < -0.55) {
      ny = -0.55 + (ny + 0.55) * 0.35;
    }

    posAttr.setXYZ(i, nx, ny, nz);
  }
  posAttr.needsUpdate = true;
  baseGeo.computeVertexNormals();
  return baseGeo;
}

function jitterCanopyGeometry(
  baseGeo: THREE.BufferGeometry,
  seed: number,
  amount: number
): THREE.BufferGeometry {
  const posAttr = baseGeo.getAttribute('position');
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const radial = Math.hypot(x, z);
    if (radial < 0.05) {
      continue;
    }
    const noise = Math.sin(x * 4.3 + z * 3.7 + seed) * Math.cos(y * 5.1 - seed * 0.5);
    const scale = 1 + noise * amount;
    posAttr.setXYZ(i, x * scale, y, z * scale);
  }
  posAttr.needsUpdate = true;
  baseGeo.computeVertexNormals();
  return baseGeo;
}

function isDecorativeSpotClear(
  x: number,
  y: number,
  state: Readonly<GameState>,
  roads: readonly RoadPolyline[],
  gates: readonly ZoneGateState[],
  obstacles: readonly MapObstacle[]
): boolean {
  if (
    x < state.worldMinX + BORDER_MARGIN_PX ||
    x > state.worldMaxX - BORDER_MARGIN_PX ||
    y < state.worldMinY + BORDER_MARGIN_PX ||
    y > state.worldMaxY - BORDER_MARGIN_PX
  ) {
    return false;
  }

  const campClear = state.campRadius + CAMP_CLEARANCE_PX;
  const cdx = x - state.campCenter.x;
  const cdy = y - state.campCenter.y;
  if (cdx * cdx + cdy * cdy < campClear * campClear) {
    return false;
  }

  for (let r = 0; r < roads.length; r++) {
    const road = roads[r];
    const clear = road.width * 0.5 + ROAD_CLEARANCE_PX;
    const clearSq = clear * clear;
    const pts = road.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (pointToSegmentDistSq(x, y, a.x, a.y, b.x, b.y) < clearSq) {
        return false;
      }
    }
  }

  const gateClearSq = GATE_CLEARANCE_PX * GATE_CLEARANCE_PX;
  for (let g = 0; g < gates.length; g++) {
    const gate = gates[g];
    const dx = x - gate.x;
    const dy = y - gate.y;
    if (dx * dx + dy * dy < gateClearSq) {
      return false;
    }
  }

  for (let o = 0; o < obstacles.length; o++) {
    const obs = obstacles[o];
    const minDist = obs.radius + OBSTACLE_CLEARANCE_PX;
    const dx = x - obs.x;
    const dy = y - obs.y;
    if (dx * dx + dy * dy < minDist * minDist) {
      return false;
    }
  }

  return true;
}

export class EnvironmentBuilder {
  public readonly group = new THREE.Group();
  public readonly drawCallCount: number;
  public readonly rockCount: number;
  public readonly treeCount: number;
  public readonly bushCount: number;

  private readonly bushMesh: THREE.InstancedMesh | null = null;
  private readonly pebbleMesh: THREE.InstancedMesh | null = null;
  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  constructor(state: Readonly<GameState>) {
    const rocksA: MapObstacle[] = [];
    const rocksB: MapObstacle[] = [];
    const trees: MapObstacle[] = [];
    const rand = seededRandom(551122);

    for (let i = 0; i < state.obstacles.length; i++) {
      const obs = state.obstacles[i];
      if (obs.kind === 'rock_wall') {
        if ((i & 1) === 0) rocksA.push(obs);
        else rocksB.push(obs);
      } else if (obs.kind === 'tree') {
        trees.push(obs);
      }
    }

    this.rockCount = rocksA.length + rocksB.length;
    this.treeCount = trees.length;

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const euler = new THREE.Euler();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();

    let drawCalls = 0;

    // 1. High rock walls (2 sculpted low-poly InstancedMesh variants -> 2 draw calls)
    if (this.rockCount > 0) {
      const rockMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.91,
          metalness: 0.04,
          flatShading: true,
        })
      );

      const fillRockMesh = (
        list: readonly MapObstacle[],
        geo: THREE.BufferGeometry
      ): void => {
        if (list.length === 0) {
          geo.dispose();
          return;
        }
        this.disposableGeos.push(geo);
        const mesh = new THREE.InstancedMesh(geo, rockMat, list.length);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;

        for (let i = 0; i < list.length; i++) {
          const obs = list[i];
          const r = toWorldSize(obs.radius);
          const h = r * (obs.height ?? 1.8) * 0.72;
          const zone = getZoneIdAt(obs.x, obs.y);
          const baseColor =
            zone === 1
              ? 0x666a5e
              : zone === 2
                ? 0x5b5d61
                : zone === 3
                  ? 0x4d5654
                  : obs.y > 1750
                    ? 0x9aa9b5
                    : 0x825545;

          pos.set(toWorldX(obs.x), h * 0.42, toWorldZ(obs.y));
          euler.set((rand() - 0.5) * 0.16, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
          quat.setFromEuler(euler);
          scale.set(r * 1.05, h, r * 1.02);
          mat4.compose(pos, quat, scale);
          mesh.setMatrixAt(i, mat4);

          color.setHex(baseColor).offsetHSL((rand() - 0.5) * 0.02, 0, (rand() - 0.5) * 0.09);
          mesh.setColorAt(i, color);
        }

        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        this.group.add(mesh);
        drawCalls += 1;
      };

      fillRockMesh(
        rocksA,
        createSculptedRockGeometry(new THREE.IcosahedronGeometry(1, 1), 1.37, 0.24)
      );
      fillRockMesh(
        rocksB,
        createSculptedRockGeometry(new THREE.DodecahedronGeometry(1, 1), 4.91, 0.28)
      );
    }

    // 2. Layered pine trees (3 InstancedMesh draw calls: trunks, lower cones, upper cones)
    if (trees.length > 0) {
      const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.13, 0.24, 1.0, 7));
      const trunkMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0 })
      );
      const lowerGeo = this.trackGeo(
        jitterCanopyGeometry(new THREE.ConeGeometry(0.92, 1.65, 7), 2.1, 0.12)
      );
      const upperGeo = this.trackGeo(
        jitterCanopyGeometry(new THREE.ConeGeometry(0.64, 1.32, 7), 5.4, 0.14)
      );
      const foliageMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.88,
          metalness: 0.02,
          flatShading: true,
        })
      );

      const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
      const lowerMesh = new THREE.InstancedMesh(lowerGeo, foliageMat, trees.length);
      const upperMesh = new THREE.InstancedMesh(upperGeo, foliageMat, trees.length);
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      lowerMesh.castShadow = true;
      lowerMesh.receiveShadow = true;
      upperMesh.castShadow = true;
      upperMesh.receiveShadow = true;
      trunkMesh.frustumCulled = false;
      lowerMesh.frustumCulled = false;
      upperMesh.frustumCulled = false;

      for (let i = 0; i < trees.length; i++) {
        const obs = trees[i];
        const wx = toWorldX(obs.x);
        const wz = toWorldZ(obs.y);
        const s = 0.9 + (obs.radius / 18) * 0.55 + rand() * 0.25;
        const yaw = rand() * Math.PI * 2;
        const zone = getZoneIdAt(obs.x, obs.y);
        const foliageHex =
          zone === 1
            ? rand() < 0.16
              ? 0x61522d
              : 0x2f4d2c
            : zone === 2
              ? 0x4b5139
              : zone === 3
                ? 0x263f38
                : obs.y > 1750
                  ? 0x698287
                  : 0x564631;

        euler.set(0, yaw, 0);
        quat.setFromEuler(euler);

        pos.set(wx, 0.5 * s, wz);
        scale.set(s, s, s);
        mat4.compose(pos, quat, scale);
        trunkMesh.setMatrixAt(i, mat4);
        color.setHex(0x4e3723).offsetHSL(0, 0, (rand() - 0.5) * 0.06);
        trunkMesh.setColorAt(i, color);

        pos.set(wx, 1.56 * s, wz);
        scale.set(s, s, s);
        mat4.compose(pos, quat, scale);
        lowerMesh.setMatrixAt(i, mat4);

        pos.set(wx, 2.42 * s, wz);
        scale.set(s, s, s);
        mat4.compose(pos, quat, scale);
        upperMesh.setMatrixAt(i, mat4);

        color.setHex(foliageHex).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.08);
        lowerMesh.setColorAt(i, color);
        color.offsetHSL(0, 0, 0.06);
        upperMesh.setColorAt(i, color);
      }

      trunkMesh.instanceMatrix.needsUpdate = true;
      lowerMesh.instanceMatrix.needsUpdate = true;
      upperMesh.instanceMatrix.needsUpdate = true;
      if (trunkMesh.instanceColor) trunkMesh.instanceColor.needsUpdate = true;
      if (lowerMesh.instanceColor) lowerMesh.instanceColor.needsUpdate = true;
      if (upperMesh.instanceColor) upperMesh.instanceColor.needsUpdate = true;
      this.group.add(trunkMesh, lowerMesh, upperMesh);
      drawCalls += 3;
    }

    // 3. Collisionless decorative bushes & small ground stones (2 draw calls)
    const decoRand = seededRandom(884422);
    const bushSpots: { x: number; y: number }[] = [];
    let attempts = 0;
    while (bushSpots.length < BUSH_TARGET_COUNT && attempts < 3600) {
      attempts += 1;
      const x =
        state.worldMinX +
        BORDER_MARGIN_PX +
        decoRand() * (state.worldWidth - BORDER_MARGIN_PX * 2);
      const y =
        state.worldMinY +
        BORDER_MARGIN_PX +
        decoRand() * (state.worldHeight - BORDER_MARGIN_PX * 2);
      if (isDecorativeSpotClear(x, y, state, state.roads, state.gates, state.obstacles)) {
        bushSpots.push({ x, y });
      }
    }
    this.bushCount = bushSpots.length;

    if (bushSpots.length > 0) {
      const bushGeo = this.trackGeo(
        createSculptedRockGeometry(new THREE.DodecahedronGeometry(0.42, 0), 7.2, 0.22)
      );
      const bushMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.9,
          metalness: 0.01,
          flatShading: true,
        })
      );
      const bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, bushSpots.length);
      bushMesh.castShadow = false;
      bushMesh.receiveShadow = true;
      bushMesh.frustumCulled = false;

      for (let i = 0; i < bushSpots.length; i++) {
        const sp = bushSpots[i];
        const sx = 0.72 + decoRand() * 0.65;
        const sy = 0.55 + decoRand() * 0.45;
        const sz = 0.72 + decoRand() * 0.65;
        const zone = getZoneIdAt(sp.x, sp.y);
        const bushHex =
          zone === 1
            ? 0x3b5932
            : zone === 2
              ? 0x52573c
              : zone === 3
                ? 0x2f4b3e
                : sp.y > 1750
                  ? 0x76898d
                  : 0x624f38;

        pos.set(toWorldX(sp.x), sy * 0.22, toWorldZ(sp.y));
        euler.set((decoRand() - 0.5) * 0.2, decoRand() * Math.PI * 2, (decoRand() - 0.5) * 0.2);
        quat.setFromEuler(euler);
        scale.set(sx, sy, sz);
        mat4.compose(pos, quat, scale);
        bushMesh.setMatrixAt(i, mat4);

        color.setHex(bushHex).offsetHSL((decoRand() - 0.5) * 0.03, 0, (decoRand() - 0.5) * 0.08);
        bushMesh.setColorAt(i, color);
      }
      bushMesh.instanceMatrix.needsUpdate = true;
      if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;
      this.bushMesh = bushMesh;
      this.group.add(bushMesh);
      drawCalls += 1;
    }

    const pebbleSpots: { x: number; y: number }[] = [];
    attempts = 0;
    while (pebbleSpots.length < PEBBLE_TARGET_COUNT && attempts < 1400) {
      attempts += 1;
      const x =
        state.worldMinX +
        BORDER_MARGIN_PX +
        decoRand() * (state.worldWidth - BORDER_MARGIN_PX * 2);
      const y =
        state.worldMinY +
        BORDER_MARGIN_PX +
        decoRand() * (state.worldHeight - BORDER_MARGIN_PX * 2);
      if (isDecorativeSpotClear(x, y, state, state.roads, state.gates, state.obstacles)) {
        pebbleSpots.push({ x, y });
      }
    }

    if (pebbleSpots.length > 0) {
      const pebbleGeo = this.trackGeo(
        createSculptedRockGeometry(new THREE.IcosahedronGeometry(0.26, 0), 9.5, 0.25)
      );
      const pebbleMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.93,
          metalness: 0.03,
          flatShading: true,
        })
      );
      const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleSpots.length);
      pebbleMesh.castShadow = false;
      pebbleMesh.receiveShadow = true;
      pebbleMesh.frustumCulled = false;

      for (let i = 0; i < pebbleSpots.length; i++) {
        const sp = pebbleSpots[i];
        const sx = 0.7 + decoRand() * 0.9;
        const sy = 0.45 + decoRand() * 0.45;
        const sz = 0.7 + decoRand() * 0.9;
        const zone = getZoneIdAt(sp.x, sp.y);
        const stoneHex =
          zone === 1
            ? 0x6f7066
            : zone === 2
              ? 0x676561
              : zone === 3
                ? 0x58605d
                : sp.y > 1750
                  ? 0x9aa8b3
                  : 0x7e5a4a;

        pos.set(toWorldX(sp.x), sy * 0.12, toWorldZ(sp.y));
        euler.set((decoRand() - 0.5) * 0.3, decoRand() * Math.PI * 2, (decoRand() - 0.5) * 0.3);
        quat.setFromEuler(euler);
        scale.set(sx, sy, sz);
        mat4.compose(pos, quat, scale);
        pebbleMesh.setMatrixAt(i, mat4);

        color.setHex(stoneHex).offsetHSL(0, 0, (decoRand() - 0.5) * 0.08);
        pebbleMesh.setColorAt(i, color);
      }
      pebbleMesh.instanceMatrix.needsUpdate = true;
      if (pebbleMesh.instanceColor) pebbleMesh.instanceColor.needsUpdate = true;
      this.pebbleMesh = pebbleMesh;
      this.group.add(pebbleMesh);
      drawCalls += 1;
    }

    this.drawCallCount = drawCalls;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeos.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.disposableMats.push(mat);
    return mat;
  }

  public setHighQuality(high: boolean): void {
    if (this.bushMesh) {
      this.bushMesh.visible = high;
    }
    if (this.pebbleMesh) {
      this.pebbleMesh.visible = high;
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.disposableGeos.length; i++) {
      this.disposableGeos[i].dispose();
    }
    this.disposableGeos.length = 0;
    for (let i = 0; i < this.disposableMats.length; i++) {
      this.disposableMats[i].dispose();
    }
    this.disposableMats.length = 0;
  }
}
