export const TRAUMA_DECAY_PER_SEC = 2.8;
export const MAX_SHAKE_OFFSET = 14;
export const HIT_STOP_COOLDOWN = 0.25;

export const TRAUMA_HEAVY_WEAPON = 0.18;
export const TRAUMA_ENEMY_DEATH = 0.12;
export const TRAUMA_LEADER_HIT = 0.28;
export const TRAUMA_BOSS_SLAM = 0.65;

export const HIT_STOP_HEAVY_WEAPON = 0.04;
export const HIT_STOP_BOSS_SLAM = 0.055;

export interface CameraFeedbackStep {
  readonly visualDt: number;
  readonly isHitStopped: boolean;
  readonly offsetX: number;
  readonly offsetY: number;
}

export class CameraFeedback {
  private trauma = 0;
  private shakeTime = 0;
  private shakeEnabled = true;
  private hitStopTimer = 0;
  private hitStopCooldown = 0;

  private readonly stepOut = {
    visualDt: 0,
    isHitStopped: false,
    offsetX: 0,
    offsetY: 0,
  };

  public setShakeEnabled(enabled: boolean): void {
    this.shakeEnabled = enabled;
    if (!enabled) {
      this.trauma = 0;
      this.stepOut.offsetX = 0;
      this.stepOut.offsetY = 0;
    }
  }

  public isShakeEnabled(): boolean {
    return this.shakeEnabled;
  }

  public getTrauma(): number {
    return this.trauma;
  }

  public isHitStopped(): boolean {
    return this.hitStopTimer > 0;
  }

  public addTrauma(amount: number): void {
    if (!this.shakeEnabled || amount <= 0) {
      return;
    }
    this.trauma = Math.min(1, this.trauma + amount);
  }

  public triggerHitStop(durationSeconds: number): boolean {
    if (this.hitStopCooldown > 0 || durationSeconds <= 0) {
      return false;
    }
    this.hitStopTimer = Math.max(this.hitStopTimer, durationSeconds);
    this.hitStopCooldown = HIT_STOP_COOLDOWN;
    return true;
  }

  public update(dt: number): Readonly<CameraFeedbackStep> {
    const safeDt = dt > 0 ? dt : 0;

    this.hitStopCooldown = Math.max(0, this.hitStopCooldown - safeDt);

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - safeDt);
    }
    if (this.hitStopTimer > 0) {
      this.stepOut.isHitStopped = true;
      this.stepOut.visualDt = 0;
    } else {
      this.stepOut.isHitStopped = false;
      this.stepOut.visualDt = safeDt;
    }

    this.trauma = Math.max(0, this.trauma - safeDt * TRAUMA_DECAY_PER_SEC);
    const shake = this.trauma * this.trauma;

    if (this.shakeEnabled && shake > 1e-4) {
      this.shakeTime += safeDt;
      const t = this.shakeTime;
      const amp = MAX_SHAKE_OFFSET * shake;
      this.stepOut.offsetX =
        (Math.sin(t * 53.7) * 0.65 + Math.cos(t * 97.3) * 0.35) * amp;
      this.stepOut.offsetY =
        (Math.cos(t * 61.1) * 0.65 + Math.sin(t * 89.9) * 0.35) * amp;
    } else {
      this.stepOut.offsetX = 0;
      this.stepOut.offsetY = 0;
    }

    return this.stepOut;
  }
}
