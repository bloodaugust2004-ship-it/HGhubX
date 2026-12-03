import { N_ } from "../i18n";

const volume = N_("音量");
const progress = N_("播放进度");
const speed = N_("倍速");
const episodes = N_("选集");
const playback = N_("播放");

export const WHEEL_ACTIONS = [
  { id: "volume", label: N_("音量区"), group: volume },
  { id: "volumeUp", label: N_("提高音量"), group: volume },
  { id: "volumeDown", label: N_("降低音量"), group: volume },
  { id: "seek", label: N_("进度区"), group: progress },
  { id: "seekBack", label: N_("后退 10 秒"), group: progress },
  { id: "seekForward", label: N_("前进 10 秒"), group: progress },
  { id: "replay", label: N_("重播本集"), group: progress },
  { id: "rate", label: N_("倍速区"), group: speed },
  { id: "rateDown", label: N_("降低倍速"), group: speed },
  { id: "rateUp", label: N_("提高倍速"), group: speed },
  { id: "episode", label: N_("切集区"), group: episodes },
  { id: "episodePrev", label: N_("上一集"), group: episodes },
  { id: "episodeNext", label: N_("下一集"), group: episodes },
  { id: "episodePicker", label: N_("打开选集"), group: episodes },
  { id: "swipeEpisode", label: N_("上下划切集"), group: episodes },
  { id: "playPause", label: N_("播放／暂停"), group: playback },
  { id: "mute", label: N_("静音／恢复"), group: playback },
  { id: "like", label: N_("点赞"), group: playback },
  { id: "favorite", label: N_("收藏"), group: playback },
  { id: "comments", label: N_("评论"), group: playback },
  { id: "lockControls", label: N_("锁定屏幕"), group: playback },
  { id: "fullscreen", label: N_("全屏／退出全屏"), group: playback },
  { id: "clean", label: N_("清屏／恢复控件"), group: playback },
  { id: "settings", label: N_("播放设置"), group: playback },
] as const;

export type WheelAction = (typeof WHEEL_ACTIONS)[number]["id"];
type WheelBoundary = { next: number; end: number };
export type WheelSlot = { action: WheelAction | null; weight: number; boundary?: WheelBoundary };
/** Clockwise degrees with 0 at the top. angle is the sector width. */
export type WheelSector = { index: number; action: WheelAction; start: number; end: number; angle: number };

export const DEFAULT_WHEEL_SLOTS: WheelSlot[] = (
  ["volume", "favorite", "seek", "lockControls", "mute", "playPause", "episode", "rate"] satisfies WheelAction[]
).map(action => ({ action, weight: 1 }));

/** Feed buttons that can be kept on the screen, moved to the wheel, or both. */
export const PLAYBACK_BUTTONS = [
  { id: "like", label: N_("点赞") },
  { id: "favorite", label: N_("收藏") },
  { id: "comments", label: N_("评论") },
  { id: "mute", label: N_("静音") },
  { id: "episodePicker", label: N_("选集") },
  { id: "swipeEpisode", label: N_("上下划切集") },
  { id: "fullscreen", label: N_("全屏") },
  { id: "rate", label: N_("倍速") },
  { id: "playPause", label: N_("播放／暂停") },
  { id: "settings", label: N_("更多") },
  { id: "lockControls", label: N_("锁定屏幕") },
] as const satisfies ReadonlyArray<{ id: WheelAction; label: string }>;
export type PlaybackButton = (typeof PLAYBACK_BUTTONS)[number]["id"];

export const MIN_WHEEL_SECTOR_ANGLE = 24;
/** Keep every adjustable area usable without letting one area swallow the wheel. */
export const MAX_WHEEL_SECTOR_ANGLE = 180;
// Keeping each anchor this far from either boundary guarantees the minimum
// sector width, even when both neighbors are directly adjacent slots.
const ANCHOR_CLEARANCE = MIN_WHEEL_SECTOR_ANGLE / 2;
const actionIds = new Set<string>(WHEEL_ACTIONS.map(({ id }) => id));

export const wheelSlotAngle = (index: number): number => index * 45;
function wrapAngle(angle: number): number {
  const remainder = angle % 360;
  return remainder < 0 ? remainder + 360 : remainder;
}
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function validWeight(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.max(0.1, Math.min(360, value))
    : 1;
}

function normalizeWheelBoundary(raw: unknown): WheelBoundary | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { next, end } = raw as { next?: unknown; end?: unknown };
  return typeof next === "number" && Number.isInteger(next) && next >= 0 && next < DEFAULT_WHEEL_SLOTS.length
    && typeof end === "number" && Number.isFinite(end) && end >= 0 && end < 360
    ? { next, end } : undefined;
}

export function normalizePlaybackWheel(value: unknown): WheelSlot[] {
  return DEFAULT_WHEEL_SLOTS.map((fallback, index) => {
    const saved: unknown = Array.isArray(value) ? value[index] : undefined;
    if (!saved || typeof saved !== "object") return { ...fallback };
    const { action: savedAction, weight, boundary: rawBoundary } = saved as { action?: unknown; weight?: unknown; boundary?: unknown };
    const action = savedAction === "holdRate" ? "rate" : savedAction;
    if (action === "lockRate" || action === "unlockRate" || action === "pip") return { action: null, weight: validWeight(weight) };
    if (action !== null && (typeof action !== "string" || !actionIds.has(action))) return { ...fallback };
    const boundary = action === null ? undefined : normalizeWheelBoundary(rawBoundary);
    return { action: action as WheelAction | null, weight: validWeight(weight), ...(boundary ? { boundary } : {}) };
  });
}

function boundsBetween(index: number, next: number) {
  return {
    min: wheelSlotAngle(index) + ANCHOR_CLEARANCE,
    max: wheelSlotAngle(next) + (next <= index ? 360 : 0) - ANCHOR_CLEARANCE,
  };
}

export function wheelSectors(slots: readonly WheelSlot[]): WheelSector[] {
  const bound = slots.flatMap(({ action, weight, boundary }, index) =>
    action === null ? [] : [{ action, index, weight: validWeight(weight), boundary }]);
  const count = bound.length;
  if (!count) return [];
  if (count === 1) {
    const { index, action } = bound[0];
    const anchor = wheelSlotAngle(index);
    return [{ index, action, start: anchor - 180, end: anchor + 180, angle: 360 }];
  }

  // Once a user has moved a boundary, every active slot carries an explicit
  // clockwise edge.  Those edges are the source of truth: they intentionally
  // are not re-clamped to the eight directional anchors, so a boundary can be
  // dragged through an anchor instead of getting stuck in a narrow gap.
  const explicitEnds = bound.map((slot, position) => {
    const next = bound[(position + 1) % count].index;
    return slot.boundary?.next === next && typeof slot.boundary.end === "number"
      ? wrapAngle(slot.boundary.end) : undefined;
  });
  if (explicitEnds.every((end): end is number => end !== undefined)) {
    const unwrappedEnds: number[] = [explicitEnds[0]];
    for (let i = 1; i < explicitEnds.length; i++) {
      let end = explicitEnds[i];
      while (end <= unwrappedEnds[i - 1]) end += 360;
      unwrappedEnds.push(end);
    }
    const firstStart = unwrappedEnds[count - 1] - 360;
    const explicit = bound.map(({ index, action }, position) => {
      const start = position === 0 ? firstStart : unwrappedEnds[position - 1];
      const end = unwrappedEnds[position];
      return { index, action, start, end, angle: end - start };
    });
    if (unwrappedEnds[count - 1] - unwrappedEnds[0] <= 360 + 1e-4
      && explicit.every(sector => sector.angle >= MIN_WHEEL_SECTOR_ANGLE - 1e-4)) {
      return explicit;
    }
  }

  const totalWeight = bound.reduce((sum, slot) => sum + slot.weight, 0);
  const targets = bound.map(slot => slot.weight * 360 / totalWeight);
  const edges = bound.map((slot, position) => {
    const next = bound[(position + 1) % count].index;
    const { min, max } = boundsBetween(slot.index, next);
    const saved = slot.boundary?.next === next ? slot.boundary.end : undefined;
    const unwrapped = saved !== undefined && saved < min ? saved + 360 : saved;
    const fixed = unwrapped !== undefined && unwrapped >= min && unwrapped <= max;
    const end = fixed ? unwrapped : (min + max) / 2;
    return { min, max, fixed, end };
  });

  // Fit the requested widths as evenly/proportionally as the fixed directional
  // anchors allow. Moving one edge changes only the two adjacent widths, so
  // their least-squares optimum has a closed form, then clamps to the safe gap.
  for (let pass = 0; pass < 80; pass++) {
    let change = 0;
    for (let i = 0; i < count; i++) {
      const edge = edges[i];
      if (edge.fixed) continue;
      const nextIndex = (i + 1) % count;
      const previousEnd = i === 0 ? edges[count - 1].end - 360 : edges[i - 1].end;
      const nextEnd = edges[nextIndex].end + (nextIndex === 0 ? 360 : 0);
      const end = clamp((previousEnd + targets[i] + nextEnd - targets[nextIndex]) / 2, edge.min, edge.max);
      change = Math.max(change, Math.abs(end - edge.end));
      edge.end = end;
    }
    if (change < 1e-6) break;
  }

  // Shifting all free edges together does not change any widths; among such
  // layouts prefer the one closest to the midpoints of the physical gaps.
  if (edges.every(edge => !edge.fixed)) {
    const minShift = Math.max(...edges.map(edge => edge.min - edge.end));
    const maxShift = Math.min(...edges.map(edge => edge.max - edge.end));
    const balancedShift = edges.reduce((sum, edge) => sum + (edge.min + edge.max) / 2 - edge.end, 0) / count;
    const shift = clamp(balancedShift, minShift, maxShift);
    for (const edge of edges) edge.end += shift;
  }

  return bound.map(({ index, action }, position) => {
    const start = position === 0 ? edges[count - 1].end - 360 : edges[position - 1].end;
    const end = edges[position].end;
    return { index, action, start, end, angle: end - start };
  });
}

export function wheelSectorAt(sectors: readonly WheelSector[], angle: number): WheelSector | undefined {
  const first = sectors[0];
  if (!first || !Number.isFinite(angle)) return undefined;
  const offset = wrapAngle(angle - first.start);
  return sectors.find(sector => first.start + offset < sector.end) ?? first;
}

/** Unwrapped angle limits of the boundary clockwise from the selected slot. */
export function wheelBoundaryBounds(sectors: readonly WheelSector[], slotIndex: number): { min: number; max: number } | undefined {
  const position = sectors.findIndex(sector => sector.index === slotIndex);
  if (position < 0 || sectors.length < 2) return undefined;
  const selected = sectors[position];
  const maxAngle = Math.min(MAX_WHEEL_SECTOR_ANGLE, 360 - MIN_WHEEL_SECTOR_ANGLE * (sectors.length - 1));
  return { min: selected.start + MIN_WHEEL_SECTOR_ANGLE, max: selected.start + maxAngle };
}

/** Reset active areas to strict equal shares of the wheel. */
export function resetWheelWidths(slots: readonly WheelSlot[]): WheelSlot[] {
  const active = slots.flatMap((slot, index) => slot.action === null ? [] : [{ index, action: slot.action }]);
  const base = slots.map(({ action }) => ({ action, weight: 1 }));
  if (active.length < 2) return base;
  const angle = 360 / active.length;
  const start = wheelSlotAngle(active[0].index) - angle / 2;
  const settings = new Map<number, { weight: number; boundary: WheelBoundary }>();
  active.forEach((entry, position) => {
    const end = start + angle * (position + 1);
    const next = active[(position + 1) % active.length].index;
    settings.set(entry.index, { weight: angle, boundary: { next, end: wrapAngle(end) } });
  });
  return base.map((slot, index) => ({ ...slot, ...(settings.get(index) ?? {}) }));
}

export function resizeWheelBoundary(slots: readonly WheelSlot[], slotIndex: number, deltaDegrees: number): WheelSlot[] {
  const sectors = wheelSectors(slots);
  const position = sectors.findIndex(sector => sector.index === slotIndex);
  if (position < 0 || sectors.length < 2 || !Number.isFinite(deltaDegrees)) return [...slots];
  const selected = sectors[position];
  const maxAngle = Math.min(MAX_WHEEL_SECTOR_ANGLE, 360 - MIN_WHEEL_SECTOR_ANGLE * (sectors.length - 1));
  const target = clamp(selected.angle + deltaDegrees, MIN_WHEEL_SECTOR_ANGLE, maxAngle);
  if (Math.abs(target - selected.angle) < 1e-6) return [...slots];

  // Keep the dragged area under direct control and redistribute the remaining
  // degrees over every other area.  This makes the slider a real 24°–180°
  // control instead of a proxy for the distance to the next fixed anchor.
  const other = sectors.filter((_, index) => index !== position);
  const remaining = 360 - target;
  const available = remaining - other.length * MIN_WHEEL_SECTOR_ANGLE;
  const extras = other.map(sector => Math.max(0, sector.angle - MIN_WHEEL_SECTOR_ANGLE));
  const extraSum = extras.reduce((sum, value) => sum + value, 0);
  const redistributed = new Map<number, number>();
  if (available <= 0) {
    other.forEach(sector => redistributed.set(sector.index, MIN_WHEEL_SECTOR_ANGLE));
  } else if (extraSum <= 1e-6) {
    const each = available / other.length;
    other.forEach(sector => redistributed.set(sector.index, MIN_WHEEL_SECTOR_ANGLE + each));
  } else {
    other.forEach((sector, index) => redistributed.set(
      sector.index,
      MIN_WHEEL_SECTOR_ANGLE + available * extras[index] / extraSum,
    ));
  }

  const angles = sectors.map((sector, index) => index === position ? target : redistributed.get(sector.index) ?? MIN_WHEEL_SECTOR_ANGLE);
  // Anchor the reconstruction at the dragged region's start so its end edge
  // (the visible handle) moves exactly with the finger; the compensation is
  // absorbed by every other region's shared edges instead.
  const circleStart = selected.start;
  let cursor = circleStart;
  const settings = new Map<number, { weight: number; boundary: WheelBoundary }>();
  for (let step = 0; step < sectors.length; step++) {
    const index = (position + step) % sectors.length;
    const sector = sectors[index];
    const end = step === sectors.length - 1 ? circleStart + 360 : cursor + angles[index];
    const next = sectors[(index + 1) % sectors.length].index;
    settings.set(sector.index, { weight: angles[index], boundary: { next, end: wrapAngle(end) } });
    cursor = end;
  }
  return slots.map((slot, index) => ({ ...slot, ...settings.get(index) }));
}
