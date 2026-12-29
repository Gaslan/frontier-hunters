import { useEffect, useRef } from 'react';
import {
  HUD_UPDATE_INTERVAL_MS,
  WORLD_HEIGHT,
  WORLD_MAX_X,
  WORLD_MAX_Y,
  WORLD_MIN_X,
  WORLD_MIN_Y,
  WORLD_WIDTH,
  ZONES,
} from '../core/BalanceConfig';
import type { Simulation } from '../core/Simulation';
import {
  FOG_CELL_SIZE,
  FOG_REVEAL_RADIUS,
  MinimapFogGrid,
} from '../storage/MinimapFog';

interface MinimapProps {
  simulation: Simulation;
}

const MINIMAP_SIZE = 104;
const MINIMAP_RADIUS = MINIMAP_SIZE * 0.5;
const MINIMAP_VIEW_RADIUS = 760;
const FOG_CANVAS_SCALE = 0.1;
const FOG_SAVE_INTERVAL_MS = 2000;
const FOG_STAMP_MOVE_SQ = 18 * 18;

function hexToCss(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

const ZONE_FILL_COLORS: Readonly<Record<number, string>> = {
  1: hexToCss(ZONES[1].groundColor),
  2: hexToCss(ZONES[2].groundColor),
  3: hexToCss(ZONES[3].groundColor),
  4: hexToCss(ZONES[4].groundColor),
};

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function buildCloudWorldCanvas(): HTMLCanvasElement {
  const width = Math.round(WORLD_WIDTH * FOG_CANVAS_SCALE);
  const height = Math.round(WORLD_HEIGHT * FOG_CANVAS_SCALE);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  // Base misty slate-cream cloud blanket
  ctx.fillStyle = '#b7c0c9';
  ctx.fillRect(0, 0, width, height);

  const rand = createSeededRandom(20261230);

  // Layer 1: soft underside shadow puffs
  ctx.fillStyle = 'rgba(143, 155, 168, 0.45)';
  for (let i = 0; i < 240; i++) {
    const cx = rand() * width;
    const cy = rand() * height;
    const rx = 10 + rand() * 16;
    const ry = 8 + rand() * 12;
    ctx.beginPath();
    ctx.ellipse(cx + 2, cy + 2.5, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Layer 2: main rounded cloud bodies
  ctx.fillStyle = 'rgba(213, 220, 226, 0.65)';
  for (let i = 0; i < 280; i++) {
    const cx = rand() * width;
    const cy = rand() * height;
    const r = 7 + rand() * 13;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Layer 3: sunlit cream highlights offset up-left
  ctx.fillStyle = 'rgba(240, 242, 245, 0.55)';
  for (let i = 0; i < 220; i++) {
    const cx = rand() * width;
    const cy = rand() * height;
    const r = 4.5 + rand() * 8.5;
    ctx.beginPath();
    ctx.arc(cx - 1.5, cy - 1.8, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

export function Minimap({ simulation }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(MINIMAP_SIZE * dpr);
    canvas.height = Math.round(MINIMAP_SIZE * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const fog = new MinimapFogGrid(
      WORLD_WIDTH,
      WORLD_HEIGHT,
      undefined,
      undefined,
      WORLD_MIN_X,
      WORLD_MIN_Y
    );
    fog.load();

    const fogWorldCanvas = buildCloudWorldCanvas();
    const fogCtx = fogWorldCanvas.getContext('2d');

    const punchFogHole = (
      worldX: number,
      worldY: number,
      worldRadius: number
    ): void => {
      if (!fogCtx) {
        return;
      }
      const x = (worldX - WORLD_MIN_X) * FOG_CANVAS_SCALE;
      const y = (worldY - WORLD_MIN_Y) * FOG_CANVAS_SCALE;
      const r = worldRadius * FOG_CANVAS_SCALE;

      fogCtx.save();
      fogCtx.globalCompositeOperation = 'destination-out';
      const grad = fogCtx.createRadialGradient(x, y, r * 0.62, x, y, r);
      grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
      grad.addColorStop(0.62, 'rgba(0, 0, 0, 1)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      fogCtx.fillStyle = grad;
      fogCtx.beginPath();
      fogCtx.arc(x, y, r, 0, Math.PI * 2);
      fogCtx.fill();
      fogCtx.restore();
    };

    // Replay previously persisted exploration cells onto the cloud canvas
    fog.forEachExploredCell((cx, cy) => {
      punchFogHole(cx, cy, FOG_CELL_SIZE * 1.15);
    });

    const initialState = simulation.getState();
    let fogDirty = fog.revealCircle(
      initialState.leader.x,
      initialState.leader.y,
      FOG_REVEAL_RADIUS
    );
    if (initialState.isInCamp) {
      if (
        fog.revealCircle(
          initialState.campCenter.x,
          initialState.campCenter.y,
          FOG_REVEAL_RADIUS
        )
      ) {
        fogDirty = true;
      }
      punchFogHole(
        initialState.campCenter.x,
        initialState.campCenter.y,
        FOG_REVEAL_RADIUS
      );
    }
    punchFogHole(
      initialState.leader.x,
      initialState.leader.y,
      FOG_REVEAL_RADIUS
    );

    let lastStampX = initialState.leader.x;
    let lastStampY = initialState.leader.y;
    let lastSaveTime = Date.now();

    const scale = MINIMAP_RADIUS / MINIMAP_VIEW_RADIUS;
    const viewCulledRadiusSq =
      (MINIMAP_VIEW_RADIUS + 40) * (MINIMAP_VIEW_RADIUS + 40);

    const draw = (): void => {
      const state = simulation.getState();
      const { leader } = state;

      // Update explored fog grid & stamp cloud cutout as leader moves
      const newlyExplored = fog.revealCircle(
        leader.x,
        leader.y,
        FOG_REVEAL_RADIUS
      );
      if (newlyExplored) {
        fogDirty = true;
      }
      const dxStamp = leader.x - lastStampX;
      const dyStamp = leader.y - lastStampY;
      if (newlyExplored || dxStamp * dxStamp + dyStamp * dyStamp >= FOG_STAMP_MOVE_SQ) {
        punchFogHole(leader.x, leader.y, FOG_REVEAL_RADIUS);
        lastStampX = leader.x;
        lastStampY = leader.y;
      }

      if (fogDirty) {
        const now = Date.now();
        if (now - lastSaveTime >= FOG_SAVE_INTERVAL_MS) {
          fog.save();
          fogDirty = false;
          lastSaveTime = now;
        }
      }

      const toX = (wx: number): number =>
        MINIMAP_RADIUS + (wx - leader.x) * scale;
      const toY = (wy: number): number =>
        MINIMAP_RADIUS + (wy - leader.y) * scale;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);

      // Circular radar clip
      ctx.beginPath();
      ctx.arc(MINIMAP_RADIUS, MINIMAP_RADIUS, MINIMAP_RADIUS, 0, Math.PI * 2);
      ctx.clip();

      // Out-of-world backdrop
      ctx.fillStyle = '#12110e';
      ctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);

      // 1. 4-way radial biome quadrants across [-3200, +3200]
      const cx0 = toX(0);
      const cy0 = toY(0);
      const xMin = toX(WORLD_MIN_X);
      const xMax = toX(WORLD_MAX_X);
      const yMin = toY(WORLD_MIN_Y);
      const yMax = toY(WORLD_MAX_Y);

      const drawTri = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        zoneId: number
      ): void => {
        ctx.beginPath();
        ctx.moveTo(cx0, cy0);
        ctx.lineTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.closePath();
        ctx.fillStyle = ZONE_FILL_COLORS[zoneId];
        ctx.fill();
        if (!state.unlockedZones.includes(zoneId as 1 | 2 | 3 | 4)) {
          ctx.fillStyle = 'rgba(10, 9, 7, 0.42)';
          ctx.fill();
        }
      };

      drawTri(xMin, yMin, xMax, yMin, 1); // North
      drawTri(xMax, yMin, xMax, yMax, 2); // East
      drawTri(xMin, yMax, xMin, yMin, 3); // West
      drawTri(xMax, yMax, xMin, yMax, 4); // South

      // Mathematical dirt roads
      const { roads } = state;
      for (let r = 0; r < roads.length; r++) {
        const road = roads[r];
        if (road.points.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(toX(road.points[0].x), toY(road.points[0].y));
        for (let i = 1; i < road.points.length; i++) {
          ctx.lineTo(toX(road.points[i].x), toY(road.points[i].y));
        }
        ctx.strokeStyle = 'rgba(130, 108, 80, 0.72)';
        ctx.lineWidth = Math.max(2, road.width * scale);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      // Thin world boundary outline
      ctx.strokeStyle = 'rgba(242, 232, 207, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(
        xMin,
        yMin,
        WORLD_WIDTH * scale,
        WORLD_HEIGHT * scale
      );

      // 2. Directional zone gates
      const { gates } = state;
      for (let i = 0; i < gates.length; i++) {
        const gate = gates[i];
        if (gate.isUnlocked) continue;
        const gx = toX(gate.x) - gate.width * 0.5 * scale;
        const gy = toY(gate.y) - gate.height * 0.5 * scale;
        ctx.fillStyle = 'rgba(245, 158, 11, 0.92)';
        ctx.fillRect(
          gx,
          gy,
          Math.max(2, gate.width * scale),
          Math.max(2, gate.height * scale)
        );
      }

      // 3. Camp safe zone circle
      const campX = toX(state.campCenter.x);
      const campY = toY(state.campCenter.y);
      const campR = Math.max(4, state.campRadius * scale);
      ctx.beginPath();
      ctx.arc(campX, campY, campR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(200, 139, 71, 0.32)';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#e3b26f';
      ctx.stroke();

      // 3.5. Solid world obstacles (under cloudy fog layer)
      const { obstacles } = state;
      for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        const odx = obs.x - leader.x;
        const ody = obs.y - leader.y;
        if (odx * odx + ody * ody > (MINIMAP_VIEW_RADIUS + obs.radius + 40) ** 2) {
          continue;
        }
        const ox = toX(obs.x);
        const oy = toY(obs.y);
        const or = Math.max(1.6, obs.radius * scale);
        ctx.beginPath();
        ctx.arc(ox, oy, or, 0, Math.PI * 2);
        ctx.fillStyle =
          obs.kind === 'lake'
            ? '#245d66'
            : obs.kind === 'tree'
              ? '#365433'
              : '#64748b';
        ctx.fill();
      }

      // 4. Alive enemies inside explored regions (hidden under unexplored clouds)
      const { enemies } = state;
      for (let i = 0; i < enemies.length; i++) {
        const enemy = enemies[i];
        if (enemy.aiState === 'DEAD' || enemy.hp <= 0) {
          continue;
        }
        const edx = enemy.x - leader.x;
        const edy = enemy.y - leader.y;
        if (edx * edx + edy * edy > viewCulledRadiusSq) {
          continue;
        }
        if (!fog.isExplored(enemy.x, enemy.y)) {
          continue;
        }
        const ex = toX(enemy.x);
        const ey = toY(enemy.y);
        ctx.beginPath();
        ctx.arc(ex, ey, enemy.isBoss ? 3.4 : 2.2, 0, Math.PI * 2);
        ctx.fillStyle = enemy.isBoss ? '#ff2e2e' : '#ef4444';
        ctx.fill();
        if (enemy.isBoss) {
          ctx.lineWidth = 1;
          ctx.strokeStyle = '#fef3c7';
          ctx.stroke();
        }
      }

      // 5. Cloudy fog-of-war overlay positioned in world space
      ctx.drawImage(
        fogWorldCanvas,
        MINIMAP_RADIUS + (WORLD_MIN_X - leader.x) * scale,
        MINIMAP_RADIUS + (WORLD_MIN_Y - leader.y) * scale,
        WORLD_WIDTH * scale,
        WORLD_HEIGHT * scale
      );

      // 6. Alive squad members
      const { squadMembers } = state;
      for (let i = 0; i < squadMembers.length; i++) {
        const member = squadMembers[i];
        if (member.hp <= 0 || member.respawnTimer > 0) {
          continue;
        }
        const mdx = member.x - leader.x;
        const mdy = member.y - leader.y;
        if (mdx * mdx + mdy * mdy > viewCulledRadiusSq) {
          continue;
        }
        ctx.beginPath();
        ctx.arc(toX(member.x), toY(member.y), 2, 0, Math.PI * 2);
        ctx.fillStyle = '#7dd3fc';
        ctx.fill();
      }

      // 7. Leader marker at radar center + facing wedge
      ctx.save();
      ctx.translate(MINIMAP_RADIUS, MINIMAP_RADIUS);
      ctx.rotate(leader.facingAngle);
      ctx.beginPath();
      ctx.moveTo(6.2, 0);
      ctx.lineTo(1.5, -2.7);
      ctx.lineTo(1.5, 2.7);
      ctx.closePath();
      ctx.fillStyle = '#fef3c7';
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(MINIMAP_RADIUS, MINIMAP_RADIUS, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#86efac';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#111111';
      ctx.stroke();

      // Subtle inner vignette rim
      const vignette = ctx.createRadialGradient(
        MINIMAP_RADIUS,
        MINIMAP_RADIUS,
        MINIMAP_RADIUS * 0.72,
        MINIMAP_RADIUS,
        MINIMAP_RADIUS,
        MINIMAP_RADIUS
      );
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(1, 'rgba(10, 9, 7, 0.55)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);

      ctx.restore();
    };

    draw();
    const intervalId = window.setInterval(draw, HUD_UPDATE_INTERVAL_MS);
    return () => {
      window.clearInterval(intervalId);
      if (fogDirty) {
        fog.save();
      }
    };
  }, [simulation]);

  return (
    <div
      className="pointer-events-none relative shrink-0 rounded-full border-2 border-[#e3b26f]/65 bg-[#12110e]/92 p-1 shadow-[0_4px_14px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,244,214,0.3)] backdrop-blur-xs"
      aria-label="Harita radarı"
    >
      <canvas
        ref={canvasRef}
        className="block rounded-full"
        style={{ width: `${MINIMAP_SIZE}px`, height: `${MINIMAP_SIZE}px` }}
      />
      <span
        aria-hidden="true"
        className="game-text-shadow absolute left-1/2 -top-1 -translate-x-1/2 rounded-full border border-[#e3b26f]/70 bg-[#1a140e] px-1.5 py-[1px] text-[8px] font-black leading-none text-[#f6d39c] shadow"
      >
        N
      </span>
    </div>
  );
}
