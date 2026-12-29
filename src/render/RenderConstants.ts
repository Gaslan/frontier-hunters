export type EffectsQuality = 'high' | 'low';

/**
 * Fixed scale mapping from 2D core coordinates (px) to Three.js world units (m).
 * 50 core px = 1 Three.js meter (6400x6400 px -> 128x128 m).
 */
export const WORLD_SCALE = 0.02;

export const CAMERA_FOV = 38;
export const CAMERA_NEAR = 0.5;
export const CAMERA_FAR = 220;
export const CAMERA_OFFSET_X = 0;
export const CAMERA_OFFSET_Y = 22;
export const CAMERA_OFFSET_Z = 17;

export const SHADOW_FRUSTUM_HALF_SIZE = 18;
export const SHADOW_MAP_SIZE_HIGH = 1024;
export const SHADOW_MAP_SIZE_LOW = 512;
export const SHADOW_BIAS = -0.0005;
export const SHADOW_NORMAL_BIAS = 0.02;

export const SUN_OFFSET_X = 14;
export const SUN_OFFSET_Y = 26;
export const SUN_OFFSET_Z = 12;

export const FOG_PLANE_Y = 6.5;
export const HAWK_CRUISE_Y = 1.8;

export function toWorldX(coreX: number): number {
  return coreX * WORLD_SCALE;
}

export function toWorldZ(coreY: number): number {
  return coreY * WORLD_SCALE;
}

export function toWorldSize(coreLen: number): number {
  return coreLen * WORLD_SCALE;
}

/**
 * Converts a 2D core facing angle (radians, 0 = +X East, +pi/2 = +Y South)
 * to Three.js Y-axis rotation for models authored with local forward = +Z.
 *
 * Local +Z rotated by yaw around +Y becomes (sin(yaw), 0, cos(yaw)).
 * With yaw = pi/2 - coreAngle:
 *   sin(yaw) = cos(coreAngle) -> +X East
 *   cos(yaw) = sin(coreAngle) -> +Z South
 */
export function coreAngleToWorldYaw(coreAngle: number): number {
  return Math.PI * 0.5 - coreAngle;
}
