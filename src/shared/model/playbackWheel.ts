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
  { id: "holdRate", label: N_("临时倍速"), group: speed },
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
  { id: "pip", label: N_("画中画"), group: playback },
  { id: "settings", label: N_("播放设置"), group: playback },
] as const;

export type WheelAction = (typeof WHEEL_ACTIONS)[number]["id"];
export type WheelSlot = { action: WheelAction | null; weight: number };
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
const actionIds = new Set<string>(WHEEL_ACTIONS.map(({ id }) => id));

function validWeight(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.max(0.1, Math.min(360, value))
    : 1;
}

export function normalizePlaybackWheel(value: unknown): WheelSlot[] {
  return DEFAULT_WHEEL_SLOTS.map((fallback, index) => {
    const saved: unknown = Array.isArray(value) ? value[index] : undefined;
    if (!saved || typeof saved !== "object") return { ...fallback };
    const { action, weight } = saved as { action?: unknown; weight?: unknown };
    if (action === "lockRate" || action === "unlockRate") return { action: null, weight: validWeight(weight) };
    if (action !== null && (typeof action !== "string" || !actionIds.has(action))) return { ...fallback };
    return { action: action as WheelAction | null, weight: validWeight(weight) };
  });
}

export function wheelSectors(slots: readonly WheelSlot[]): WheelSector[] {
  const bound = slots.flatMap(({ action, weight }, index) => action === null ? [] : [{ action, index, weight: validWeight(weight) }]);
  if (!bound.length) return [];

  // Redistribute the rest of the circle proportionally after reserving any
  // narrow sectors a minimum angle. Sorting weights makes this a single pass.
  let remainingAngle = 360;
  let remainingWeight = bound.reduce((total, { weight }) => total + weight, 0);
  const angles = new Map<number, number>();
  for (const { index, weight } of [...bound].sort((a, b) => a.weight - b.weight)) {
    if (remainingAngle * weight / remainingWeight >= MIN_WHEEL_SECTOR_ANGLE) break;
    angles.set(index, MIN_WHEEL_SECTOR_ANGLE);
    remainingAngle -= MIN_WHEEL_SECTOR_ANGLE;
    remainingWeight -= weight;
  }
  const widthOf = (entry: (typeof bound)[number]) => angles.get(entry.index) ?? remainingAngle * entry.weight / remainingWeight;
  const circleStart = bound[0].index * 45 - widthOf(bound[0]) / 2;
  let start = circleStart;
  return bound.map((entry, position) => {
    const end = position === bound.length - 1 ? circleStart + 360 : start + widthOf(entry);
    const sector = { index: entry.index, action: entry.action, start, end, angle: end - start };
    start = end;
    return sector;
  });
}

export function wheelSectorAt(sectors: readonly WheelSector[], angle: number): WheelSector | undefined {
  const first = sectors[0];
  if (!first || !Number.isFinite(angle)) return undefined;
  const offset = ((angle - first.start) % 360 + 360) % 360;
  return sectors.find(sector => first.start + offset < sector.end);
}

export function resizeWheelBoundary(slots: readonly WheelSlot[], slotIndex: number, deltaDegrees: number): WheelSlot[] {
  const sectors = wheelSectors(slots);
  const position = sectors.findIndex(sector => sector.index === slotIndex);
  if (position < 0 || sectors.length < 2 || !Number.isFinite(deltaDegrees)) return [...slots];
  const left = sectors[position];
  const right = sectors[(position + 1) % sectors.length];
  const delta = Math.max(MIN_WHEEL_SECTOR_ANGLE - left.angle, Math.min(right.angle - MIN_WHEEL_SECTOR_ANGLE, deltaDegrees));
  const weights = new Map(sectors.map(sector => [sector.index, sector.angle]));
  weights.set(left.index, left.angle + delta);
  weights.set(right.index, right.angle - delta);
  return slots.map((slot, index) => ({ ...slot, weight: weights.get(index) ?? slot.weight }));
}
