import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  WORLD_HEIGHT,
  WORLD_MAX_X,
  WORLD_MAX_Y,
  WORLD_MIN_X,
  WORLD_MIN_Y,
  WORLD_WIDTH,
  ZONES,
} from '../core/BalanceConfig';
import type { Simulation } from '../core/Simulation';
import type { GameState } from '../core/types';

interface MinimapWidgetProps {
  simulation: Simulation;
  onPausedChange?: (paused: boolean) => void;
}

const BAKED_MAP_SIZE = 512;
const BAKED_SCALE = BAKED_MAP_SIZE / WORLD_WIDTH;
const RADAR_SIZE = 90;
const RADAR_RADIUS = RADAR_SIZE * 0.5;
const RADAR_VIEW_RADIUS = 1600;
const RADAR_EDGE_CLAMP_RADIUS = 37;
const RADAR_INTERVAL_MS = 80; // 12.5 Hz

const FULL_MAP_CANVAS_SIZE = 512;

const FOG_UNEXPLORED_R = 14;
const FOG_UNEXPLORED_G = 18;
const FOG_UNEXPLORED_B = 22;
const FOG_UNEXPLORED_A = 216;

function hexToCss(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

const ZONE_FILL_COLORS: Readonly<Record<number, string>> = {
  1: hexToCss(ZONES[1].groundColor),
  2: hexToCss(ZONES[2].groundColor),
  3: hexToCss(ZONES[3].groundColor),
  4: hexToCss(ZONES[4].groundColor),
};

function bakeStaticMapCanvas(state: Readonly<GameState>): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = BAKED_MAP_SIZE;
  canvas.height = BAKED_MAP_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  const toX = (wx: number): number => (wx - WORLD_MIN_X) * BAKED_SCALE;
  const toY = (wy: number): number => (wy - WORLD_MIN_Y) * BAKED_SCALE;

  // Base backdrop
  ctx.fillStyle = '#181612';
  ctx.fillRect(0, 0, BAKED_MAP_SIZE, BAKED_MAP_SIZE);

  const cx0 = toX(0);
  const cy0 = toY(0);

  const drawQuadrant = (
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
  };

  drawQuadrant(0, 0, BAKED_MAP_SIZE, 0, 1); // North
  drawQuadrant(BAKED_MAP_SIZE, 0, BAKED_MAP_SIZE, BAKED_MAP_SIZE, 2); // East
  drawQuadrant(0, BAKED_MAP_SIZE, 0, 0, 3); // West
  drawQuadrant(BAKED_MAP_SIZE, BAKED_MAP_SIZE, 0, BAKED_MAP_SIZE, 4); // South

  // Subtle snow dusting in deep south of Zone 4
  ctx.beginPath();
  ctx.moveTo(toX(0), toY(1750));
  ctx.lineTo(BAKED_MAP_SIZE, toY(2400));
  ctx.lineTo(BAKED_MAP_SIZE, BAKED_MAP_SIZE);
  ctx.lineTo(0, BAKED_MAP_SIZE);
  ctx.lineTo(0, toY(2400));
  ctx.closePath();
  ctx.fillStyle = 'rgba(154, 168, 179, 0.36)';
  ctx.fill();

  // Dirt roads
  for (let r = 0; r < state.roads.length; r++) {
    const road = state.roads[r];
    if (road.points.length < 2) {
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(toX(road.points[0].x), toY(road.points[0].y));
    for (let i = 1; i < road.points.length; i++) {
      ctx.lineTo(toX(road.points[i].x), toY(road.points[i].y));
    }
    ctx.strokeStyle = 'rgba(130, 108, 80, 0.85)';
    ctx.lineWidth = Math.max(3, road.width * BAKED_SCALE);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Obstacles: lakes, rock walls, trees
  const { obstacles } = state;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const ox = toX(obs.x);
    const oy = toY(obs.y);
    const or = Math.max(1.2, obs.radius * BAKED_SCALE);

    ctx.beginPath();
    ctx.arc(ox, oy, or, 0, Math.PI * 2);
    if (obs.kind === 'lake') {
      ctx.fillStyle = '#245d66';
    } else if (obs.kind === 'rock_wall') {
      ctx.fillStyle = '#64748b';
    } else {
      ctx.fillStyle = '#2d4a2b';
    }
    ctx.fill();
  }

  // Ana Kamp circle
  const campX = toX(state.campCenter.x);
  const campY = toY(state.campCenter.y);
  const campR = Math.max(8, state.campRadius * BAKED_SCALE);
  ctx.beginPath();
  ctx.arc(campX, campY, campR, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(200, 139, 71, 0.38)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#e3b26f';
  ctx.stroke();

  // Subtle world border
  ctx.strokeStyle = 'rgba(242, 232, 207, 0.32)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, BAKED_MAP_SIZE - 2, BAKED_MAP_SIZE - 2);

  return canvas;
}

function drawHomeMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#ea580c';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#fef3c7';
  ctx.stroke();

  // Tiny roof/flame triangle inside
  const s = radius * 0.55;
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s * 0.85, s * 0.45);
  ctx.lineTo(-s * 0.85, s * 0.45);
  ctx.closePath();
  ctx.fillStyle = '#fef08a';
  ctx.fill();
  ctx.restore();
}

function drawWaypointPin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Outer glow ring
  ctx.beginPath();
  ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
  ctx.fill();

  // Diamond pin
  ctx.beginPath();
  ctx.moveTo(0, -5.5);
  ctx.lineTo(4.2, 0);
  ctx.lineTo(0, 5.5);
  ctx.lineTo(-4.2, 0);
  ctx.closePath();
  ctx.fillStyle = '#fde68a';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#0ea5e9';
  ctx.stroke();
  ctx.restore();
}

function drawBossDiamond(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.85, 0);
  ctx.lineTo(0, size);
  ctx.lineTo(-size * 0.85, 0);
  ctx.closePath();
  ctx.fillStyle = '#dc2626';
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#fef3c7';
  ctx.stroke();
  ctx.restore();
}

export function MinimapWidget({
  simulation,
  onPausedChange,
}: MinimapWidgetProps) {
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullMapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bakedMapRef = useRef<HTMLCanvasElement | null>(null);
  const fogCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fogCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const fogImageDataRef = useRef<ImageData | null>(null);
  const lastFogVersionRef = useRef<number>(-1);
  const isFullscreenRef = useRef<boolean>(false);

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [hasWaypoint, setHasWaypoint] = useState<boolean>(
    () => simulation.getState().waypoint !== null
  );

  // Sync paused flag with parent and cleanup on unmount
  useEffect(() => {
    isFullscreenRef.current = isFullscreen;
    onPausedChange?.(isFullscreen);
    if (isFullscreen) {
      simulation.setInput({ moveX: 0, moveY: 0 });
    }
  }, [isFullscreen, onPausedChange, simulation]);

  useEffect(() => {
    return () => {
      onPausedChange?.(false);
    };
  }, [onPausedChange]);

  // Listen for waypoint changes to update the "İşareti Kaldır" button cleanly
  useEffect(() => {
    setHasWaypoint(simulation.getState().waypoint !== null);
    return simulation.events.on('waypoint:changed', (event) => {
      setHasWaypoint(event.waypoint !== null);
    });
  }, [simulation]);

  // Helper: sync 64x64 fog canvas only when fogVersion changes
  const syncFogCanvas = useCallback((): HTMLCanvasElement | null => {
    const state = simulation.getState();
    const fogOfWar = simulation.getFogOfWar();

    if (!fogCanvasRef.current) {
      const canvas = document.createElement('canvas');
      canvas.width = fogOfWar.gridSize;
      canvas.height = fogOfWar.gridSize;
      const ctx = canvas.getContext('2d');
      fogCanvasRef.current = canvas;
      fogCtxRef.current = ctx;
      fogImageDataRef.current = ctx
        ? ctx.createImageData(fogOfWar.gridSize, fogOfWar.gridSize)
        : null;
      lastFogVersionRef.current = -1;
    }

    if (state.fogVersion !== lastFogVersionRef.current) {
      lastFogVersionRef.current = state.fogVersion;
      const ctx = fogCtxRef.current;
      const img = fogImageDataRef.current;
      if (ctx && img) {
        const grid = fogOfWar.getGrid();
        const data = img.data;
        const len = grid.length;
        for (let i = 0; i < len; i++) {
          const p = i << 2;
          if (grid[i] === 1) {
            data[p] = 0;
            data[p + 1] = 0;
            data[p + 2] = 0;
            data[p + 3] = 0;
          } else {
            data[p] = FOG_UNEXPLORED_R;
            data[p + 1] = FOG_UNEXPLORED_G;
            data[p + 2] = FOG_UNEXPLORED_B;
            data[p + 3] = FOG_UNEXPLORED_A;
          }
        }
        ctx.putImageData(img, 0, 0);
      }
    }

    return fogCanvasRef.current;
  }, [simulation]);

  // Bake static map once per simulation instance
  useEffect(() => {
    bakedMapRef.current = bakeStaticMapCanvas(simulation.getState());
    lastFogVersionRef.current = -1;
    syncFogCanvas();
  }, [simulation, syncFogCanvas]);

  // Draw Tier 2 Fullscreen World Map
  const drawFullMap = useCallback((): void => {
    const canvas = fullMapCanvasRef.current;
    const baked = bakedMapRef.current;
    if (!canvas || !baked) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const state = simulation.getState();
    const fogOfWar = simulation.getFogOfWar();
    const fogCanvas = syncFogCanvas();
    const size = FULL_MAP_CANVAS_SIZE;
    const scale = size / WORLD_WIDTH;

    const toX = (wx: number): number => (wx - WORLD_MIN_X) * scale;
    const toY = (wy: number): number => (wy - WORLD_MIN_Y) * scale;

    ctx.clearRect(0, 0, size, size);

    // 1. Pre-baked static terrain
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(baked, 0, 0, size, size);

    // 2. Fog-of-war overlay
    if (fogCanvas) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(fogCanvas, 0, 0, size, size);
    }

    // 3. Directional gates
    for (let i = 0; i < state.gates.length; i++) {
      const gate = state.gates[i];
      const gx = toX(gate.x) - gate.width * 0.5 * scale;
      const gy = toY(gate.y) - gate.height * 0.5 * scale;
      const gw = Math.max(6, gate.width * scale);
      const gh = Math.max(6, gate.height * scale);
      ctx.fillStyle = gate.isUnlocked ? '#34d399' : '#f59e0b';
      ctx.fillRect(gx, gy, gw, gh);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#18120c';
      ctx.strokeRect(gx, gy, gw, gh);
    }

    // 4. Alive Boss markers (always shown subtly, brighter when explored)
    for (let i = 0; i < state.enemies.length; i++) {
      const enemy = state.enemies[i];
      if (!enemy.isBoss || enemy.aiState === 'DEAD' || enemy.hp <= 0) {
        continue;
      }
      const explored = fogOfWar.isExplored(enemy.x, enemy.y);
      ctx.save();
      ctx.globalAlpha = explored ? 1 : 0.72;
      drawBossDiamond(ctx, toX(enemy.x), toY(enemy.y), 9);
      ctx.restore();
    }

    // 5. Ana Kamp marker
    drawHomeMarker(ctx, toX(state.campCenter.x), toY(state.campCenter.y), 9);

    // 6. Dashed guide line + active Waypoint pin
    if (state.waypoint) {
      const lx = toX(state.leader.x);
      const ly = toY(state.leader.y);
      const wx = toX(state.waypoint.x);
      const wy = toY(state.waypoint.y);

      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(wx, wy);
      ctx.stroke();
      ctx.restore();

      drawWaypointPin(ctx, wx, wy, 1.8);
    }

    // 7. Leader marker + facing arrow
    const lx = toX(state.leader.x);
    const ly = toY(state.leader.y);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(state.leader.facingAngle);
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-6, -6.5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, 6.5);
    ctx.closePath();
    ctx.fillStyle = '#86efac';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#0c120d';
    ctx.stroke();
    ctx.restore();
  }, [simulation, syncFogCanvas]);

  // Draw fullscreen map when opened
  useEffect(() => {
    if (isFullscreen) {
      drawFullMap();
    }
  }, [isFullscreen, drawFullMap]);

  // Close fullscreen map with Escape key
  useEffect(() => {
    if (!isFullscreen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  // Tier 1 Compact Radar loop (12.5 Hz, no React state churn)
  useEffect(() => {
    const canvas = radarCanvasRef.current;
    if (!canvas) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(RADAR_SIZE * dpr);
    canvas.height = Math.round(RADAR_SIZE * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const scale = RADAR_RADIUS / RADAR_VIEW_RADIUS;
    const viewRadiusSq = (RADAR_VIEW_RADIUS + 80) * (RADAR_VIEW_RADIUS + 80);

    const drawRadar = (): void => {
      const baked = bakedMapRef.current;
      if (!baked) {
        return;
      }

      const state = simulation.getState();
      const { leader } = state;
      const fogOfWar = simulation.getFogOfWar();
      const fogCanvas = syncFogCanvas();

      const toX = (wx: number): number =>
        RADAR_RADIUS + (wx - leader.x) * scale;
      const toY = (wy: number): number =>
        RADAR_RADIUS + (wy - leader.y) * scale;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);

      // Circular radar clip
      ctx.beginPath();
      ctx.arc(RADAR_RADIUS, RADAR_RADIUS, RADAR_RADIUS, 0, Math.PI * 2);
      ctx.clip();

      // Backdrop outside world bounds
      ctx.fillStyle = '#12110e';
      ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);

      // 1. Pre-baked 512x512 map slice aligned around leader
      const worldDrawX = toX(WORLD_MIN_X);
      const worldDrawY = toY(WORLD_MIN_Y);
      const worldDrawW = WORLD_WIDTH * scale;
      const worldDrawH = WORLD_HEIGHT * scale;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(baked, worldDrawX, worldDrawY, worldDrawW, worldDrawH);

      // 2. Fog-of-war mask
      if (fogCanvas) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(fogCanvas, worldDrawX, worldDrawY, worldDrawW, worldDrawH);
      }

      // 3. Nearby locked / unlocked gates
      for (let i = 0; i < state.gates.length; i++) {
        const gate = state.gates[i];
        const dx = gate.x - leader.x;
        const dy = gate.y - leader.y;
        if (dx * dx + dy * dy > viewRadiusSq) {
          continue;
        }
        const gx = toX(gate.x) - gate.width * 0.5 * scale;
        const gy = toY(gate.y) - gate.height * 0.5 * scale;
        ctx.fillStyle = gate.isUnlocked
          ? 'rgba(52, 211, 153, 0.85)'
          : 'rgba(245, 158, 11, 0.95)';
        ctx.fillRect(
          gx,
          gy,
          Math.max(3, gate.width * scale),
          Math.max(3, gate.height * scale)
        );
      }

      // 4. Explored alive Boss icons
      for (let i = 0; i < state.enemies.length; i++) {
        const enemy = state.enemies[i];
        if (!enemy.isBoss || enemy.aiState === 'DEAD' || enemy.hp <= 0) {
          continue;
        }
        const dx = enemy.x - leader.x;
        const dy = enemy.y - leader.y;
        if (dx * dx + dy * dy > viewRadiusSq) {
          continue;
        }
        if (!fogOfWar.isExplored(enemy.x, enemy.y)) {
          continue;
        }
        drawBossDiamond(ctx, toX(enemy.x), toY(enemy.y), 4.6);
      }

      // 5. Alive squad members
      for (let i = 0; i < state.squadMembers.length; i++) {
        const member = state.squadMembers[i];
        if (member.hp <= 0 || member.respawnTimer > 0) {
          continue;
        }
        const dx = member.x - leader.x;
        const dy = member.y - leader.y;
        if (dx * dx + dy * dy > viewRadiusSq) {
          continue;
        }
        ctx.beginPath();
        ctx.arc(toX(member.x), toY(member.y), 2.1, 0, Math.PI * 2);
        ctx.fillStyle = '#7dd3fc';
        ctx.fill();
      }

      // 6. Subtle inner vignette rim
      const vignette = ctx.createRadialGradient(
        RADAR_RADIUS,
        RADAR_RADIUS,
        RADAR_RADIUS * 0.68,
        RADAR_RADIUS,
        RADAR_RADIUS,
        RADAR_RADIUS
      );
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(1, 'rgba(10, 9, 7, 0.52)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);

      // 7. Leader center facing arrow
      ctx.save();
      ctx.translate(RADAR_RADIUS, RADAR_RADIUS);
      ctx.rotate(leader.facingAngle);
      ctx.beginPath();
      ctx.moveTo(6.2, 0);
      ctx.lineTo(-3.2, -3.4);
      ctx.lineTo(-1.4, 0);
      ctx.lineTo(-3.2, 3.4);
      ctx.closePath();
      ctx.fillStyle = '#86efac';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#0c120d';
      ctx.stroke();
      ctx.restore();

      // 8. Edge-clamped Ana Kamp marker
      {
        const dx = (state.campCenter.x - leader.x) * scale;
        const dy = (state.campCenter.y - leader.y) * scale;
        const dist = Math.hypot(dx, dy);
        if (dist > 6) {
          const clampedDist = Math.min(dist, RADAR_EDGE_CLAMP_RADIUS);
          const hx = RADAR_RADIUS + (dx / dist) * clampedDist;
          const hy = RADAR_RADIUS + (dy / dist) * clampedDist;
          drawHomeMarker(ctx, hx, hy, 5.2);
        }
      }

      // 9. Edge-clamped active Waypoint pin
      if (state.waypoint) {
        const dx = (state.waypoint.x - leader.x) * scale;
        const dy = (state.waypoint.y - leader.y) * scale;
        const dist = Math.hypot(dx, dy);
        const clampedDist =
          dist > RADAR_EDGE_CLAMP_RADIUS ? RADAR_EDGE_CLAMP_RADIUS : dist;
        const wx =
          dist > 1e-3 ? RADAR_RADIUS + (dx / dist) * clampedDist : RADAR_RADIUS;
        const wy =
          dist > 1e-3 ? RADAR_RADIUS + (dy / dist) * clampedDist : RADAR_RADIUS;
        drawWaypointPin(ctx, wx, wy, 1.0);
      }

      ctx.restore();
    };

    drawRadar();
    const intervalId = window.setInterval(drawRadar, RADAR_INTERVAL_MS);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [simulation, syncFogCanvas]);

  const handleOpenMap = useCallback(() => {
    setIsFullscreen(true);
  }, []);

  const handleCloseMap = useCallback(() => {
    setIsFullscreen(false);
  }, []);

  const handleClearWaypoint = useCallback(() => {
    simulation.setWaypoint(null);
    setHasWaypoint(false);
    drawFullMap();
  }, [simulation, drawFullMap]);

  const handleFullMapPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      event.stopPropagation();
      const canvas = fullMapCanvasRef.current;
      if (!canvas) {
        return;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }

      const normX = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      const normY = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
      const worldX = WORLD_MIN_X + normX * WORLD_WIDTH;
      const worldY = WORLD_MIN_Y + normY * WORLD_HEIGHT;

      simulation.setWaypoint({
        x: Math.max(WORLD_MIN_X, Math.min(WORLD_MAX_X, Math.round(worldX))),
        y: Math.max(WORLD_MIN_Y, Math.min(WORLD_MAX_Y, Math.round(worldY))),
      });
      setHasWaypoint(true);
      drawFullMap();
    },
    [simulation, drawFullMap]
  );

  return (
    <>
      {/* Tier 1: Compact Circular Radar (Top-Right) */}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={handleOpenMap}
        aria-label="Tam ekran haritayı aç"
        title="Dünya Haritası (Dokun)"
        className="pointer-events-auto relative shrink-0 cursor-pointer rounded-full border-2 border-[#e3b26f]/70 bg-[#12110e]/85 p-0.5 shadow-[0_4px_14px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,244,214,0.28)] backdrop-blur-xs transition-transform active:scale-95"
      >
        <canvas
          ref={radarCanvasRef}
          className="block rounded-full"
          style={{ width: `${RADAR_SIZE}px`, height: `${RADAR_SIZE}px` }}
        />
        <span
          aria-hidden="true"
          className="game-text-shadow absolute left-1/2 -top-1.5 -translate-x-1/2 rounded-full border border-[#e3b26f]/75 bg-[#1a140e] px-1.5 py-[1px] text-[8px] font-black leading-none text-[#f6d39c] shadow"
        >
          K
        </span>
      </button>

      {/* Tier 2: Fullscreen World Map Modal */}
      {isFullscreen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Dünya Haritası"
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute inset-0 z-40 flex flex-col justify-between bg-[#100e0c]/95 px-3 py-3 backdrop-blur-sm"
          style={{
            paddingTop: 'max(0.85rem, env(safe-area-inset-top))',
            paddingBottom: 'max(0.95rem, env(safe-area-inset-bottom))',
          }}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="game-text-shadow text-sm font-black tracking-wide text-[#f6ead0]">
                Dünya Haritası
              </h2>
              <p className="text-[11px] font-medium text-[#c9bfa8]">
                Hedef işareti koymak için haritaya dokun
              </p>
            </div>
            <span className="rounded-full border border-[#38bdf8]/50 bg-[#0c4a6e]/40 px-2.5 py-0.5 text-[10px] font-extrabold text-[#bae6fd]">
              Duraklatıldı
            </span>
          </div>

          {/* Square Full World Map with 4-Direction Biome Labels */}
          <div className="relative my-auto flex w-full items-center justify-center">
            <div className="relative aspect-square w-full max-w-[440px] overflow-hidden rounded-2xl border-2 border-[#e3b26f]/70 bg-[#12110e] shadow-2xl">
              <canvas
                ref={fullMapCanvasRef}
                width={FULL_MAP_CANVAS_SIZE}
                height={FULL_MAP_CANVAS_SIZE}
                onPointerDown={handleFullMapPointerDown}
                className="block h-full w-full cursor-crosshair touch-none"
              />

              {/* North Biome Label */}
              <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded-full border border-[#a3b18a]/50 bg-[#181612]/82 px-2 py-0.5 text-center shadow">
                <span className="game-text-shadow whitespace-nowrap text-[10px] font-extrabold text-[#ecfccb]">
                  Kuzey: Sınır Ormanı (Deri)
                </span>
              </div>

              {/* South Biome Label */}
              <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-[#cbd5e1]/50 bg-[#181612]/82 px-2 py-0.5 text-center shadow">
                <span className="game-text-shadow whitespace-nowrap text-[10px] font-extrabold text-[#e2e8f0]">
                  Güney: Kanyon &amp; Zirve (Elit)
                </span>
              </div>

              {/* West Biome Label */}
              <div className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 rounded-lg border border-[#38bdf8]/45 bg-[#181612]/82 px-1.5 py-1 text-center shadow">
                <span className="game-text-shadow block text-[9px] font-extrabold leading-tight text-[#bae6fd]">
                  Batı
                </span>
                <span className="block text-[8px] font-bold leading-tight text-[#fde68a]">
                  Göl &amp; Bataklık
                </span>
                <span className="block text-[8px] font-semibold leading-tight text-[#fde68a]/90">
                  (Altın)
                </span>
              </div>

              {/* East Biome Label */}
              <div className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg border border-[#d6d3d1]/45 bg-[#181612]/82 px-1.5 py-1 text-center shadow">
                <span className="game-text-shadow block text-[9px] font-extrabold leading-tight text-[#f5f5f4]">
                  Doğu
                </span>
                <span className="block text-[8px] font-bold leading-tight text-[#e7e5e4]">
                  Taş Ocağı
                </span>
                <span className="block text-[8px] font-semibold leading-tight text-[#cbd5e1]">
                  (Demir)
                </span>
              </div>
            </div>
          </div>

          {/* Legend + Bottom Controls */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] font-bold text-[#d6cbb5]">
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-full border border-[#fef3c7] bg-[#ea580c]" />
                Ana Kamp
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rotate-45 border border-[#fef3c7] bg-[#dc2626]" />
                Boss
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#f59e0b]" />
                Kilitli Kapı
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rotate-45 border border-[#0ea5e9] bg-[#fde68a]" />
                Hedef
              </span>
            </div>

            <div className="flex items-center gap-2">
              {hasWaypoint && (
                <button
                  type="button"
                  onClick={handleClearWaypoint}
                  className="game-btn-crimson flex-1 rounded-xl py-2.5 text-xs font-black uppercase tracking-wide"
                >
                  İşareti Kaldır
                </button>
              )}
              <button
                type="button"
                onClick={handleCloseMap}
                className="game-btn-gold flex-1 rounded-xl py-2.5 text-xs font-black uppercase tracking-wide"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
