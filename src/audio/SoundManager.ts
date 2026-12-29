import type { EventBus } from '../core/EventBus';
import type { CompanionId, CoreEventMap, WeaponId } from '../core/types';

export const MUTE_STORAGE_KEY = 'frontier_hunters_muted';
export const RATE_LIMIT_SECONDS = 0.06;
export const LOOT_COMBO_WINDOW_SECONDS = 0.6;

export type SoundCategory =
  | 'light_weapon'
  | 'heavy_weapon'
  | 'bow'
  | 'companion'
  | 'loot'
  | 'camp_deliver'
  | 'upgrade'
  | 'boss_slam'
  | 'zone_unlock';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

interface WindowWithWebkitAudio extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

export interface SoundManagerOptions {
  storage?: StorageLike | null;
  nowProvider?: () => number;
}

const MASTER_VOLUME = 0.65;
const MAX_LOOT_COMBO = 10;
const LOOT_PITCH_STEP = 1.07;
const NOISE_BUFFER_DURATION = 0.5;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as WindowWithWebkitAudio;
  if (typeof win.AudioContext === 'function') {
    return win.AudioContext;
  }
  if (typeof win.webkitAudioContext === 'function') {
    return win.webkitAudioContext;
  }
  return null;
}

export class SoundManager {
  private readonly storage: StorageLike | null;
  private readonly nowProvider: () => number;
  private readonly lastPlayed = new Map<SoundCategory, number>();
  private readonly unsubscribers: (() => void)[] = [];

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private lastLootTime = -Infinity;
  private lootComboCount = 0;
  private unlockListenersAttached = false;
  private destroyed = false;

  private readonly handleUserGesture = (): void => {
    this.unlock();
  };

  constructor(options?: SoundManagerOptions) {
    this.storage =
      options && 'storage' in options
        ? (options.storage ?? null)
        : getDefaultStorage();
    this.nowProvider =
      options?.nowProvider ??
      (() => {
        if (this.ctx) {
          return this.ctx.currentTime;
        }
        return typeof performance !== 'undefined'
          ? performance.now() / 1000
          : Date.now() / 1000;
      });

    this.muted = this.readMutedFromStorage();
    this.attachUnlockListeners();
  }

  private readMutedFromStorage(): boolean {
    if (!this.storage) {
      return false;
    }
    try {
      return this.storage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private writeMutedToStorage(muted: boolean): void {
    if (!this.storage) {
      return;
    }
    try {
      this.storage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
    } catch {
      // Ignore storage quota or sandbox restrictions.
    }
  }

  private attachUnlockListeners(): void {
    if (this.unlockListenersAttached || typeof window === 'undefined') {
      return;
    }
    window.addEventListener('pointerdown', this.handleUserGesture, {
      passive: true,
    });
    window.addEventListener('keydown', this.handleUserGesture, {
      passive: true,
    });
    this.unlockListenersAttached = true;
  }

  private detachUnlockListeners(): void {
    if (!this.unlockListenersAttached || typeof window === 'undefined') {
      return;
    }
    window.removeEventListener('pointerdown', this.handleUserGesture);
    window.removeEventListener('keydown', this.handleUserGesture);
    this.unlockListenersAttached = false;
  }

  public unlock(): void {
    if (this.destroyed) {
      return;
    }
    if (!this.ctx) {
      const AudioCtor = getAudioContextConstructor();
      if (!AudioCtor) {
        return;
      }
      try {
        const ctx = new AudioCtor();
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : MASTER_VOLUME;
        master.connect(ctx.destination);

        this.ctx = ctx;
        this.masterGain = master;
        this.noiseBuffer = this.buildNoiseBuffer(ctx);
      } catch {
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Autoplay policy rejected resume; will retry on next gesture.
      });
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * NOISE_BUFFER_DURATION));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.writeMutedToStorage(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(
        muted ? 0 : MASTER_VOLUME,
        this.ctx.currentTime
      );
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public canPlayCategory(category: SoundCategory, now?: number): boolean {
    const t = now ?? this.nowProvider();
    const prev = this.lastPlayed.get(category);
    if (prev !== undefined && t - prev < RATE_LIMIT_SECONDS) {
      return false;
    }
    this.lastPlayed.set(category, t);
    return true;
  }

  public computeLootPitchMultiplier(now?: number): number {
    const t = now ?? this.nowProvider();
    if (t - this.lastLootTime <= LOOT_COMBO_WINDOW_SECONDS) {
      this.lootComboCount = Math.min(MAX_LOOT_COMBO, this.lootComboCount + 1);
    } else {
      this.lootComboCount = 0;
    }
    this.lastLootTime = t;
    return Math.pow(LOOT_PITCH_STEP, this.lootComboCount);
  }

  public attach(
    events: EventBus<CoreEventMap>,
    options?: { deferLootSound?: boolean }
  ): () => void {
    const unsubs: (() => void)[] = [
      events.on('weapon:attack', (event) => {
        if (
          event.weaponId === 'hunting_knife' ||
          event.weaponId === 'hunting_spear'
        ) {
          this.playLightWeapon();
        } else if (event.weaponId === 'short_bow') {
          this.playBow();
        } else {
          this.playHeavyWeapon(event.weaponId);
        }
      }),
      events.on('companion:attack', (event) => {
        this.playCompanionAttack(event.typeId);
      }),
      events.on('camp:delivered', () => {
        this.playCampDelivered();
      }),
      events.on('upgrade:purchased', () => {
        this.playUpgradePurchased();
      }),
      events.on('weapon:unlocked', () => {
        this.playUpgradePurchased();
      }),
      events.on('companion:unlocked', () => {
        this.playUpgradePurchased();
      }),
      events.on('squad:recruited', () => {
        this.playUpgradePurchased();
      }),
      events.on('boss:slam', () => {
        this.playBossSlam();
      }),
      events.on('zone:unlocked', () => {
        this.playZoneUnlocked();
      }),
    ];

    if (!options?.deferLootSound) {
      unsubs.push(
        events.on('loot:collected', () => {
          this.playLootCollected();
        })
      );
    }

    for (let i = 0; i < unsubs.length; i++) {
      this.unsubscribers.push(unsubs[i]);
    }

    return () => {
      for (let i = 0; i < unsubs.length; i++) {
        unsubs[i]();
      }
    };
  }

  private getReadyAudio(): { ctx: AudioContext; master: GainNode } | null {
    if (this.muted || this.destroyed) {
      return null;
    }
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') {
      return null;
    }
    return { ctx: this.ctx, master: this.masterGain };
  }

  private playFilteredNoise(
    ctx: AudioContext,
    destination: AudioNode,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    peakGain: number,
    duration: number,
    startTime: number
  ): void {
    if (!this.noiseBuffer) {
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(startFreq, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(20, endFreq),
      startTime + duration
    );
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(destination);

    source.start(startTime);
    source.stop(startTime + duration + 0.02);
  }

  private playTone(
    ctx: AudioContext,
    destination: AudioNode,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    peakGain: number,
    duration: number,
    startTime: number,
    attack = 0.006
  ): void {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        startTime + duration
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(destination);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  public playLightWeapon(): void {
    if (!this.canPlayCategory('light_weapon')) {
      return;
    }
    const ready = this.getReadyAudio();
    if (!ready) {
      return;
    }
    const { ctx, master } = ready;
    const now = ctx.currentTime;

    this.playFilteredNoise(ctx, master, 'bandpass', 3600, 1500, 2.2, 0.22, 0.075, now);
    this.playTone(ctx, master, 'triangle', 780, 320, 0.08, 0.065, now);
  }

  public playHeavyWeapon(weaponId: WeaponId): void {
    if (!this.canPlayCategory('heavy_weapon')) {
      return;
    }
    const ready = this.getReadyAudio();
    if (!ready) {
      return;
    }
    const { ctx, master } = ready;
    const now = ctx.currentTime;

    const isHeavyAxe = weaponId === 'heavy_axe';
    const isMace = weaponId === 'iron_mace';

    const baseStart = isHeavyAxe ? 128 : isMace ? 155 : 145;
    const baseEnd = isHeavyAxe ? 42 : isMace ? 52 : 48;
    const dur = isHeavyAxe ? 0.145 : 0.125;

    this.playTone(ctx, master, 'sine', baseStart, baseEnd, isHeavyAxe ? 0.34 : 0.26, dur, now);
    this.playFilteredNoise(
      ctx,
      master,
      'bandpass',
      isMace ? 1400 : 980,
      360,
      1.3,
      isHeavyAxe ? 0.26 : 0.2,
      dur,
      now
    );

    if (isMace) {
      this.playTone(ctx, master, 'triangle', 920, 620, 0.09, 0.09, now, 0.004);
    } else if (isHeavyAxe) {
      this.playTone(ctx, master, 'sawtooth', 420, 210, 0.06, 0.085, now, 0.004);
    } else {
      this.playTone(ctx, master, 'triangle', 560, 290, 0.06, 0.07, now, 0.004);
    }
  }

  public playBow(): void {
    if (!this.canPlayCategory('bow')) {
      return;
    }
    const ready = this.getReadyAudio();
    if (!ready) {
      return;
    }
    const { ctx, master } = ready;
    const now = ctx.currentTime;

    this.playTone(ctx, master, 'triangle', 260, 195, 0.18, 0.11, now, 0.003);
    this.playFilteredNoise(ctx, master, 'highpass', 2400, 1200, 1.5, 0.1, 0.045, now);
  }

  public playCompanionAttack(typeId: CompanionId): void {
    if (!this.canPlayCategory('companion')) {
      return;
    }
    const ready = this.getReadyAudio();
    if (!ready) {
      return;
    }
    const { ctx, master } = ready;
    const now = ctx.currentTime;

    if (typeId === 'hawk') {
      this.playFilteredNoise(ctx, master, 'bandpass', 2600, 900, 2.0, 0.16, 0.09, now);
      this.playTone(ctx, master, 'sine', 960, 480, 0.06, 0.07, now);
    } else {
      this.playFilteredNoise(ctx, master, 'bandpass', 1100, 380, 1.6, 0.15, 0.08, now);
      this.playTone(ctx, master, 'triangle', 210, 105, 0.12, 0.075, now);
    }
  }

  public playLootCollected(): void {
    if (!this.canPlayCategory('loot')) {
      return;
    }
    const pitchMult = this.computeLootPitchMultiplier();
    const ready = this.getReadyAudio();
    if (!ready) {
      return;
    }
    const { ctx, master } = ready;
    const now = ctx.currentTime;

    this.playTone(
      ctx,
      master,
      'triangle',
      540 * pitchMult,
      780 * pitchMult,
      0.16,
      0.075,
      now,
      0.003
    );
    this.playTone(
      ctx,
      master,
      'sine',
      1080 * pitchMult,
      1240 * pitchMult,
      0.06,
      0.055,
      now + 0.01,
      0.003
    );
  }

  public playCampDelivered(): void {
    if (!this.canPlayCategory('camp_deliver')) {
      return;
    }
    const ready = this.getReadyAudio();
    if (!ready) {
      return;
    }
    const { ctx, master } = ready;
    const now = ctx.currentTime;

    // Warm C5 -> G5 chime
    this.playTone(ctx, master, 'triangle', 523.25, 523.25, 0.18, 0.2, now, 0.008);
    this.playTone(ctx, master, 'triangle', 783.99, 783.99, 0.2, 0.24, now + 0.09, 0.008);
  }

  public playUpgradePurchased(): void {
    if (!this.canPlayCategory('upgrade')) {
      return;
    }
    const ready = this.getReadyAudio();
    if (!ready) {
      return;
    }
    const { ctx, master } = ready;
    const now = ctx.currentTime;

    // Confirming E5 -> A5 chime
    this.playTone(ctx, master, 'triangle', 659.25, 659.25, 0.18, 0.18, now, 0.006);
    this.playTone(ctx, master, 'triangle', 880.0, 880.0, 0.2, 0.24, now + 0.08, 0.006);
  }

  public playBossSlam(): void {
    if (!this.canPlayCategory('boss_slam')) {
      return;
    }
    const ready = this.getReadyAudio();
    if (!ready) {
      return;
    }
    const { ctx, master } = ready;
    const now = ctx.currentTime;

    this.playTone(ctx, master, 'sine', 95, 28, 0.48, 0.34, now, 0.006);
    this.playFilteredNoise(ctx, master, 'lowpass', 520, 90, 0.8, 0.34, 0.32, now);
  }

  public playZoneUnlocked(): void {
    if (!this.canPlayCategory('zone_unlock')) {
      return;
    }
    const ready = this.getReadyAudio();
    if (!ready) {
      return;
    }
    const { ctx, master } = ready;
    const now = ctx.currentTime;

    // Gate boom + resonant 3-note horn echo (D4 -> A4 -> D5)
    this.playTone(ctx, master, 'sine', 110, 42, 0.32, 0.28, now, 0.01);
    this.playTone(ctx, master, 'triangle', 293.66, 293.66, 0.16, 0.32, now + 0.06, 0.02);
    this.playTone(ctx, master, 'triangle', 440.0, 440.0, 0.16, 0.34, now + 0.16, 0.02);
    this.playTone(ctx, master, 'triangle', 587.33, 587.33, 0.18, 0.44, now + 0.26, 0.02);
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.detachUnlockListeners();

    for (let i = 0; i < this.unsubscribers.length; i++) {
      this.unsubscribers[i]();
    }
    this.unsubscribers.length = 0;
    this.lastPlayed.clear();

    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore close errors in restricted environments.
      });
      this.ctx = null;
    }
    this.masterGain = null;
    this.noiseBuffer = null;
  }
}
