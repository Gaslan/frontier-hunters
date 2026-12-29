import { Application, type Ticker } from 'pixi.js';
import { FIXED_DT, MAX_FRAME_DT } from '../core/BalanceConfig';
import type { Simulation } from '../core/Simulation';
import { WorldRenderer, type EffectsQuality } from './WorldRenderer';

export type { EffectsQuality };

const BG_COLOR = 0x26251f;

export class PixiApp {
  private readonly app = new Application();
  private readonly simulation: Simulation;
  private readonly container: HTMLElement;

  private worldRenderer: WorldRenderer | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private accumulator = 0;
  private initialized = false;
  private destroyed = false;
  private paused = false;
  private effectsQuality: EffectsQuality;

  private readonly onTick = (ticker: Ticker): void => {
    if (this.destroyed || !this.worldRenderer) {
      return;
    }

    const frameDt = Math.min(ticker.deltaMS / 1000, MAX_FRAME_DT);

    if (!this.paused) {
      this.accumulator += frameDt;

      while (this.accumulator >= FIXED_DT) {
        this.simulation.step(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
    }

    this.worldRenderer.render(
      this.simulation.getState(),
      this.app.screen.width,
      this.app.screen.height,
      this.paused ? 0 : frameDt
    );
  };

  constructor(
    container: HTMLElement,
    simulation: Simulation,
    initialEffectsQuality: EffectsQuality = 'high'
  ) {
    this.container = container;
    this.simulation = simulation;
    this.effectsQuality = initialEffectsQuality;
    void this.init();
  }

  public setEffectsQuality(quality: EffectsQuality): void {
    this.effectsQuality = quality;
    if (this.worldRenderer) {
      this.worldRenderer.setEffectsQuality(quality);
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.accumulator = 0;
    }
  }

  private async init(): Promise<void> {
    await this.app.init({
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
      resizeTo: this.container,
      backgroundColor: BG_COLOR,
    });

    this.initialized = true;

    if (this.destroyed) {
      this.app.destroy(true, { children: true });
      return;
    }

    const canvas = this.app.canvas;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    this.container.appendChild(canvas);

    this.worldRenderer = new WorldRenderer(
      this.app.stage,
      this.simulation.getState(),
      this.simulation.events,
      this.simulation.getFogOfWar()
    );
    this.worldRenderer.setEffectsQuality(this.effectsQuality);
    this.worldRenderer.render(
      this.simulation.getState(),
      this.app.screen.width,
      this.app.screen.height,
      0
    );

    this.resizeObserver = new ResizeObserver(() => {
      if (!this.destroyed && this.initialized) {
        this.app.resize();
      }
    });
    this.resizeObserver.observe(this.container);

    this.app.ticker.add(this.onTick);
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (!this.initialized) {
      return;
    }

    this.app.ticker.remove(this.onTick);

    if (this.worldRenderer) {
      this.worldRenderer.destroy();
      this.worldRenderer = null;
    }

    this.app.destroy(true, { children: true });
  }
}
