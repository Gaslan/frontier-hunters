import {
  CAMP_RADIUS,
  ENEMIES,
  GATE_PASS_WIDTH,
  GATE_RING_DISTANCE,
  GATE_THICKNESS,
  WORLD_MAP_SEED,
  WORLD_MAX_X,
  WORLD_MAX_Y,
  WORLD_MIN_X,
  WORLD_MIN_Y,
  ZONES,
} from './BalanceConfig';
import type {
  EnemySpawnSpec,
  MapObstacle,
  RoadPolyline,
  Vec2,
  ZoneGateState,
} from './types';
import { pointToSegmentDistSq } from './WorldMap';

export interface WorldMapLayoutData {
  readonly roads: RoadPolyline[];
  readonly gates: ZoneGateState[];
  readonly obstacles: MapObstacle[];
  readonly enemySpawns: EnemySpawnSpec[];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distToAnyRoad(x: number, y: number, roads: readonly RoadPolyline[]): number {
  let minEdgeDist = Infinity;
  for (let r = 0; r < roads.length; r++) {
    const road = roads[r];
    const pts = road.points;
    const halfW = road.width * 0.5;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const d = Math.sqrt(pointToSegmentDistSq(x, y, a.x, a.y, b.x, b.y)) - halfW;
      if (d < minEdgeDist) {
        minEdgeDist = d;
      }
    }
  }
  return minEdgeDist;
}

function createRoads(): RoadPolyline[] {
  // Start each road slightly beyond CAMP_RADIUS + width/2 so rounded endcaps touch
  // the camp rim visually while keeping the camp interior strictly off-road.
  return [
    {
      id: 'road_north',
      width: 104,
      points: [
        { x: 0, y: -(CAMP_RADIUS + 52) },
        { x: 0, y: -GATE_RING_DISTANCE },
        { x: -35, y: -960 },
        { x: 35, y: -1420 },
        { x: 0, y: -1850 },
        { x: 0, y: -2550 },
      ],
    },
    {
      id: 'road_east',
      width: 100,
      points: [
        { x: CAMP_RADIUS + 50, y: 0 },
        { x: GATE_RING_DISTANCE, y: 0 },
        { x: 980, y: 45 },
        { x: 1540, y: -40 },
        { x: 2100, y: 0 },
        { x: 2650, y: 0 },
      ],
    },
    {
      id: 'road_west',
      width: 100,
      points: [
        { x: -(CAMP_RADIUS + 50), y: 0 },
        { x: -GATE_RING_DISTANCE, y: 0 },
        { x: -980, y: -45 },
        { x: -1560, y: 50 },
        { x: -2250, y: 0 },
        { x: -2680, y: 0 },
      ],
    },
    {
      id: 'road_south',
      width: 104,
      points: [
        { x: 0, y: CAMP_RADIUS + 52 },
        { x: 0, y: GATE_RING_DISTANCE },
        { x: 45, y: 1020 },
        { x: -40, y: 1660 },
        { x: 0, y: 2220 },
        { x: 0, y: 2650 },
      ],
    },
  ];
}

export function createInitialGates(): ZoneGateState[] {
  return [
    {
      id: 'gate_east',
      zoneToUnlock: 2,
      name: 'Kaya Göçüğü',
      x: GATE_RING_DISTANCE,
      y: 0,
      width: GATE_THICKNESS,
      height: GATE_PASS_WIDTH,
      orientation: 'vertical',
      requiredBossId: ZONES[1].bossId,
      cost: { ...ZONES[2].gateCost },
      isUnlocked: false,
    },
    {
      id: 'gate_west',
      zoneToUnlock: 3,
      name: 'Yıkık Köprü',
      x: -GATE_RING_DISTANCE,
      y: 0,
      width: GATE_THICKNESS,
      height: GATE_PASS_WIDTH,
      orientation: 'vertical',
      requiredBossId: ZONES[2].bossId,
      cost: { ...ZONES[3].gateCost },
      isUnlocked: false,
    },
    {
      id: 'gate_south',
      zoneToUnlock: 4,
      name: 'Demir Barikat',
      x: 0,
      y: GATE_RING_DISTANCE,
      width: GATE_PASS_WIDTH,
      height: GATE_THICKNESS,
      orientation: 'horizontal',
      requiredBossId: ZONES[3].bossId,
      cost: { ...ZONES[4].gateCost },
      isUnlocked: false,
    },
  ];
}

const BOSS_ARENAS: readonly Vec2[] = [
  { x: 0, y: -1850 },   // Zone 1 — Kızıl Sırt (North)
  { x: 2100, y: 0 },    // Zone 2 — Demir Çene (East)
  { x: -2250, y: 0 },   // Zone 3 — Kanyon Zırhlısı (West)
  { x: 0, y: 2600 },    // Zone 4 — Buzul Savaş Beyi (South)
];

const RAW_ENEMY_SPAWNS: readonly EnemySpawnSpec[] = [
  // Zone 1 — North (Sınır Ormanı, Leather focus)
  { typeId: 'wild_boar', x: -160, y: -740 },
  { typeId: 'wild_boar', x: 170, y: -780 },
  { typeId: 'wild_boar', x: -280, y: -1020 },
  { typeId: 'wild_boar', x: 270, y: -1090 },
  { typeId: 'wild_boar', x: -190, y: -1360 },
  { typeId: 'wild_boar', x: 220, y: -1460 },
  { typeId: 'wild_boar', x: 150, y: -2280 },

  { typeId: 'bandit_rookie', x: 150, y: -880 },
  { typeId: 'bandit_rookie', x: -180, y: -1160 },
  { typeId: 'bandit_rookie', x: 250, y: -1290 },
  { typeId: 'bandit_rookie', x: -260, y: -1580 },
  { typeId: 'bandit_rookie', x: 220, y: -1620 },
  { typeId: 'bandit_rookie', x: -180, y: -2300 },

  { typeId: 'boss_redback', x: 0, y: -1850 },

  // Zone 2 — East (Eski Taş Ocağı, Iron focus)
  { typeId: 'poacher', x: 760, y: -150 },
  { typeId: 'poacher', x: 840, y: 180 },
  { typeId: 'poacher', x: 1120, y: -210 },
  { typeId: 'poacher', x: 1280, y: 200 },
  { typeId: 'poacher', x: 1560, y: -180 },
  { typeId: 'poacher', x: 1740, y: 170 },
  { typeId: 'poacher', x: 2480, y: -190 },

  { typeId: 'swamp_bear', x: 960, y: -260 },
  { typeId: 'swamp_bear', x: 1180, y: 280 },
  { typeId: 'swamp_bear', x: 1480, y: 260 },
  { typeId: 'swamp_bear', x: 1760, y: -240 },
  { typeId: 'swamp_bear', x: 2460, y: 210 },

  { typeId: 'boss_ironjaw', x: 2100, y: 0 },

  // Zone 3 — West (Göl Kıyısı & Bataklık, Gold focus)
  { typeId: 'shield_bandit', x: -780, y: 160 },
  { typeId: 'shield_bandit', x: -940, y: -170 },
  { typeId: 'shield_bandit', x: -1280, y: 190 },
  { typeId: 'shield_bandit', x: -1560, y: -160 },
  { typeId: 'shield_bandit', x: -1820, y: 190 },
  { typeId: 'shield_bandit', x: -2540, y: -180 },

  { typeId: 'canyon_puma', x: -860, y: -240 },
  { typeId: 'canyon_puma', x: -1180, y: -240 },
  { typeId: 'canyon_puma', x: -1460, y: 260 },
  { typeId: 'canyon_puma', x: -1790, y: -230 },
  { typeId: 'canyon_puma', x: -2010, y: 210 },
  { typeId: 'canyon_puma', x: -2560, y: 210 },

  { typeId: 'boss_canyon_juggernaut', x: -2250, y: 0 },

  // Zone 4 — South (Kızıl Kanyon & Karlı Zirve, Mixed high-tier)
  { typeId: 'white_wolf', x: -190, y: 820 },
  { typeId: 'white_wolf', x: 210, y: 960 },
  { typeId: 'white_wolf', x: -260, y: 1340 },
  { typeId: 'white_wolf', x: 250, y: 1620 },
  { typeId: 'white_wolf', x: -220, y: 1980 },
  { typeId: 'white_wolf', x: 260, y: 2260 },

  { typeId: 'northern_raider', x: 180, y: 840 },
  { typeId: 'northern_raider', x: -200, y: 1120 },
  { typeId: 'northern_raider', x: 230, y: 1360 },
  { typeId: 'northern_raider', x: -240, y: 1680 },
  { typeId: 'northern_raider', x: 220, y: 2020 },
  { typeId: 'northern_raider', x: -240, y: 2320 },

  { typeId: 'boss_frost_warlord', x: 0, y: 2600 },
];

export function createWorldMapLayout(seed: number = WORLD_MAP_SEED): WorldMapLayoutData {
  const rand = mulberry32(seed);
  const roads = createRoads();
  const gates = createInitialGates();
  const obstacles: MapObstacle[] = [];
  let seq = 0;

  const pushObstacle = (
    prefix: string,
    kind: MapObstacle['kind'],
    x: number,
    y: number,
    radius: number,
    height?: number
  ): void => {
    seq += 1;
    obstacles.push({
      id: `${prefix}_${seq}`,
      kind,
      x: Math.round(x),
      y: Math.round(y),
      radius: Math.round(radius),
      height,
      blocksAir: false,
      blocksProjectiles: kind === 'rock_wall',
    });
  };

  const addRockChain = (
    prefix: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    step: number,
    minRadius: number,
    maxRadius: number
  ): void => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const count = Math.max(1, Math.ceil(len / step));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const r = minRadius + rand() * (maxRadius - minRadius);
      const h = 1.6 + rand() * 0.9;
      pushObstacle(prefix, 'rock_wall', x1 + dx * t, y1 + dy * t, r, Number(h.toFixed(2)));
    }
  };

  // 1. Sealing rock-wall corners around Ana Kamp between the four 220px passes.
  // Each corner seals flush against the gate outer edges (±110) with overlapping rock_wall circles.
  const corners: readonly { sx: number; sy: number; label: string }[] = [
    { sx: 1, sy: -1, label: 'ring_ne' },
    { sx: -1, sy: -1, label: 'ring_nw' },
    { sx: 1, sy: 1, label: 'ring_se' },
    { sx: -1, sy: 1, label: 'ring_sw' },
  ];

  for (let c = 0; c < corners.length; c++) {
    const { sx, sy, label } = corners[c];
    const startAngle = Math.atan2(180, GATE_RING_DISTANCE);
    const endAngle = Math.PI * 0.5 - startAngle;
    const segs = 7;
    for (let i = 0; i <= segs; i++) {
      const a = startAngle + ((endAngle - startAngle) * i) / segs;
      const rx = sx * Math.cos(a) * GATE_RING_DISTANCE;
      const ry = sy * Math.sin(a) * GATE_RING_DISTANCE;
      const r = 72 + rand() * 10;
      const h = 1.9 + rand() * 0.6;
      pushObstacle(label, 'rock_wall', rx, ry, r, Number(h.toFixed(2)));
    }
    // Plug the exact shoulder between the gate ends (±110) and the corner ring
    pushObstacle(`${label}_g1`, 'rock_wall', sx * 500, sy * 184, 74, 2.2);
    pushObstacle(`${label}_g2`, 'rock_wall', sx * 184, sy * 500, 74, 2.2);
  }

  // 2. Four diagonal rock-wall dividers separating the 4 biomes from ring to world border.
  for (let c = 0; c < corners.length; c++) {
    const { sx, sy, label } = corners[c];
    addRockChain(
      `div_${label}`,
      sx * 355,
      sy * 355,
      sx * 3160,
      sy * 3160,
      82,
      82,
      96
    );
  }

  // 3. Hand-crafted interior natural features (lakes & rock ridges, clear of roads/boss arenas)
  // Zone 1 — North (Sınır Ormanı)
  pushObstacle('z1_lake_w', 'lake', -500, -1300, 108);
  pushObstacle('z1_lake_e', 'lake', 560, -1140, 96);
  addRockChain('z1_ridge_w', -480, -820, -390, -930, 62, 46, 56);
  addRockChain('z1_ridge_e', 440, -1580, 560, -1690, 62, 48, 58);

  // Zone 2 — East (Eski Taş Ocağı)
  pushObstacle('z2_lake_pit', 'lake', 1360, -480, 102);
  addRockChain('z2_ridge_n', 920, -440, 1100, -400, 66, 52, 62);
  addRockChain('z2_ridge_s', 1340, 440, 1560, 410, 66, 50, 62);
  addRockChain('z2_ridge_e', 1860, -430, 2000, -520, 64, 48, 58);

  // Zone 3 — West (Göl Kıyısı & Bataklık — prominent marsh lakes!)
  pushObstacle('z3_lake_1', 'lake', -960, 420, 128);
  pushObstacle('z3_lake_2', 'lake', -1440, -460, 140);
  pushObstacle('z3_lake_3', 'lake', -1820, 480, 120);
  pushObstacle('z3_lake_4', 'lake', -2160, -490, 132);
  pushObstacle('z3_lake_5', 'lake', -1160, -520, 96);

  // Zone 4 — South (Kızıl Kanyon & Karlı Zirve)
  pushObstacle('z4_lake_glacial', 'lake', 540, 1980, 112);
  addRockChain('z4_ridge_w1', -500, 980, -420, 1160, 66, 52, 64);
  addRockChain('z4_ridge_e1', 500, 1240, 420, 1440, 66, 52, 64);
  addRockChain('z4_ridge_w2', -540, 1860, -460, 2060, 68, 54, 66);

  // Validate enemy spawns so none sit inside a rock_wall or lake
  const enemySpawns: EnemySpawnSpec[] = [];
  for (let i = 0; i < RAW_ENEMY_SPAWNS.length; i++) {
    const spec = RAW_ENEMY_SPAWNS[i];
    const er = ENEMIES[spec.typeId].radius;
    let sx = spec.x;
    let sy = spec.y;

    for (let pass = 0; pass < 3; pass++) {
      for (let j = 0; j < obstacles.length; j++) {
        const obs = obstacles[j];
        const minDist = er + obs.radius + 12;
        const dx = sx - obs.x;
        const dy = sy - obs.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq) || 1;
          sx = obs.x + (dx / dist) * minDist;
          sy = obs.y + (dy / dist) * minDist;
        }
      }
    }
    enemySpawns.push({ typeId: spec.typeId, x: Math.round(sx), y: Math.round(sy) });
  }

  // 4. Deterministic procedural trees & small decorative rocks across all 4 zones
  const isSpotClear = (x: number, y: number, r: number): boolean => {
    // Keep inside world border
    if (
      x < WORLD_MIN_X + r + 80 ||
      x > WORLD_MAX_X - r - 80 ||
      y < WORLD_MIN_Y + r + 80 ||
      y > WORLD_MAX_Y - r - 80
    ) {
      return false;
    }

    // Keep clear of camp
    const minCampDist = CAMP_RADIUS + r + 90;
    if (x * x + y * y < minCampDist * minCampDist) {
      return false;
    }

    // Keep clear of roads
    if (distToAnyRoad(x, y, roads) < r + 34) {
      return false;
    }

    // Keep clear of gates
    for (let g = 0; g < gates.length; g++) {
      const gate = gates[g];
      const dx = x - gate.x;
      const dy = y - gate.y;
      if (dx * dx + dy * dy < 175 * 175) {
        return false;
      }
    }

    // Keep clear of boss arenas
    for (let b = 0; b < BOSS_ARENAS.length; b++) {
      const arena = BOSS_ARENAS[b];
      const dx = x - arena.x;
      const dy = y - arena.y;
      if (dx * dx + dy * dy < 195 * 195) {
        return false;
      }
    }

    // Keep clear of enemy spawns
    for (let e = 0; e < enemySpawns.length; e++) {
      const spawn = enemySpawns[e];
      const er = ENEMIES[spawn.typeId].radius;
      const minEnemyDist = r + er + 32;
      const dx = x - spawn.x;
      const dy = y - spawn.y;
      if (dx * dx + dy * dy < minEnemyDist * minEnemyDist) {
        return false;
      }
    }

    // Keep minimum corridor width between obstacles so units never wedge
    for (let o = 0; o < obstacles.length; o++) {
      const obs = obstacles[o];
      const minObsDist = r + obs.radius + 64;
      const dx = x - obs.x;
      const dy = y - obs.y;
      if (dx * dx + dy * dy < minObsDist * minObsDist) {
        return false;
      }
    }

    return true;
  };

  // Scatter ~220 trees and ~60 small rocks across the playable annulus (r = 560..2950)
  let treesPlaced = 0;
  let attempts = 0;
  while (treesPlaced < 220 && attempts < 3000) {
    attempts += 1;
    const x = WORLD_MIN_X + 160 + rand() * (WORLD_MAX_X - WORLD_MIN_X - 320);
    const y = WORLD_MIN_Y + 160 + rand() * (WORLD_MAX_Y - WORLD_MIN_Y - 320);
    const r = 15 + rand() * 5;
    if (!isSpotClear(x, y, r)) {
      continue;
    }
    pushObstacle('tree', 'tree', x, y, r);
    treesPlaced += 1;
  }

  let rocksPlaced = 0;
  attempts = 0;
  while (rocksPlaced < 60 && attempts < 1400) {
    attempts += 1;
    const x = WORLD_MIN_X + 180 + rand() * (WORLD_MAX_X - WORLD_MIN_X - 360);
    const y = WORLD_MIN_Y + 180 + rand() * (WORLD_MAX_Y - WORLD_MIN_Y - 360);
    const r = 26 + rand() * 14;
    if (!isSpotClear(x, y, r)) {
      continue;
    }
    const h = 1.5 + rand() * 0.6;
    pushObstacle('boulder', 'rock_wall', x, y, r, Number(h.toFixed(2)));
    rocksPlaced += 1;
  }

  return {
    roads,
    gates,
    obstacles,
    enemySpawns,
  };
}
