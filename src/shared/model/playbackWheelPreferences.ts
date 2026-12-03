import { HAPTIC_LEVELS, type HapticLevel } from "../lib/haptics";

export type PlaybackWheelHaptics = "app" | HapticLevel;
export const DEFAULT_WHEEL_TRANSPARENCY = 70;
export const MAX_WHEEL_TRANSPARENCY = 100;

export function normalizeWheelTransparency(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(MAX_WHEEL_TRANSPARENCY, Math.round(value)))
    : DEFAULT_WHEEL_TRANSPARENCY;
}

export function normalizeWheelHaptics(value: unknown): PlaybackWheelHaptics {
  return HAPTIC_LEVELS.find(level => level === value) ?? "app";
}
