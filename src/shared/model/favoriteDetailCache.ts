import type { Detail, Episode, Post } from "../api/types";
import { readStorage, STORAGE_KEYS } from "../storage/storage";

/* 「我的收藏」详情快照：按 sourceId 分桶持久化卡片/筛选/续播所需的紧凑字段，
 * 冷启动先渲染快照再后台重验。播放直链、简介、作者与账号互动态永不落盘。 */

type Snapshot = { videos: Record<number, Detail>; posts: Record<number, Post> };
type Store = { version: 1; sources: Record<string, Snapshot> };

const MAX_ENTRIES_PER_KIND = 600;
const MAX_SOURCES = 8;
const MAX_COVER_FALLBACKS = 4;
const MAX_TAGS = 32;

let memory: Store | null = null;
let lastWrite = 0;
let flushTimer: number | undefined;
/* boot 期间「我的」会随 accountScope/lineEpoch 整组件重挂载。把已加载详情即时合入
 * 内存分桶，重挂载后的首帧同步复用，不必再等网络；落盘仍走节流。 */

function load(): Store {
  if (memory) return memory;
  memory = { version: 1, sources: {} };
  try {
    const raw = readStorage(STORAGE_KEYS.favoriteDetails);
    if (!raw) return memory;
    const parsed = JSON.parse(raw) as Partial<Store> | null;
    if (!parsed || parsed.version !== 1 || !parsed.sources || typeof parsed.sources !== "object") return memory;
    for (const [sourceId, bucket] of Object.entries(parsed.sources)) {
      if (!bucket || typeof bucket !== "object") continue;
      const videos = sanitizeEntries((bucket as Partial<Snapshot>).videos, sanitizeVideo);
      const posts = sanitizeEntries((bucket as Partial<Snapshot>).posts, sanitizePost);
      if (Object.keys(videos).length || Object.keys(posts).length) memory.sources[sourceId] = { videos, posts };
    }
  } catch { /* 损坏快照按无缓存处理，下次成功写入时覆盖 */ }
  return memory;
}

function sanitizeEntries<T extends { id: number }>(raw: unknown, sanitize: (value: Record<string, unknown>) => T | null): Record<number, T> {
  const out: Record<number, T> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const value of Object.values(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const item = sanitize(value as Record<string, unknown>);
    if (item) out[item.id] = item;
  }
  return out;
}

function positiveId(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length > 0 ? value.slice(0, max) : undefined;
}

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function stamp(value: unknown): string | number | undefined {
  if (typeof value === "string") return text(value, 64);
  return finite(value);
}

function strings(value: unknown, max: number, itemMax: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.filter((item): item is string => typeof item === "string" && item.length > 0)
    .slice(0, max).map(item => item.slice(0, itemMax));
  return out.length ? out : undefined;
}

function episodeList(value: unknown): Episode[] {
  if (!Array.isArray(value)) return [];
  const out: Episode[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const ep = finite((item as Record<string, unknown>).ep_num);
    if (ep === undefined || ep <= 0) continue;
    out.push({ ep_num: ep, title: "", duration: 0, status: 0 });
    if (out.length >= 2000) break;
  }
  return out;
}

function compact(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

function sanitizeVideo(raw: Record<string, unknown>): Detail | null {
  const id = positiveId(raw.id);
  const title = text(raw.title, 512);
  if (id === null || !title) return null;
  return compact({
    id, title,
    cover: text(raw.cover, 2048) ?? "",
    cover_fallbacks: strings(raw.cover_fallbacks, MAX_COVER_FALLBACKS, 2048),
    tags: strings(raw.tags, MAX_TAGS, 64) ?? [],
    score: finite(raw.score) ?? 0,
    episode_count: finite(raw.episode_count) ?? 0,
    total_episodes: finite(raw.total_episodes) ?? 0,
    episodes: episodeList(raw.episodes),
    is_finished: raw.is_finished === true,
    is_original: finite(raw.is_original) ?? 0,
    created_at: text(raw.created_at, 64),
    updated_at: text(raw.updated_at, 64),
    last_ep_at: finite(raw.last_ep_at),
  }) as Detail;
}

function sanitizePost(raw: Record<string, unknown>): Post | null {
  const id = positiveId(raw.id);
  const title = text(raw.title, 512);
  if (id === null || !title) return null;
  return compact({
    id, title,
    cover: text(raw.cover, 2048) ?? "",
    cover_fallbacks: strings(raw.cover_fallbacks, MAX_COVER_FALLBACKS, 2048),
    tags: strings(raw.tags, MAX_TAGS, 64) ?? [],
    hot: finite(raw.hot) ?? 0,
    created_at: stamp(raw.created_at),
    updated_at: stamp(raw.updated_at),
    publish_time: stamp(raw.publish_time),
    published_at: stamp(raw.published_at),
    time: stamp(raw.time),
  }) as Post;
}

/** 只保留仍在收藏/历史列表里的条目，防止快照随取消收藏无限增长。 */
function pruneBucket(bucket: Snapshot, keepVideos: Set<number>, keepPosts: Set<number>): Snapshot {
  const videos: Record<number, Detail> = {};
  for (const id of keepVideos) if (bucket.videos[id]) videos[id] = bucket.videos[id];
  const posts: Record<number, Post> = {};
  for (const id of keepPosts) if (bucket.posts[id]) posts[id] = bucket.posts[id];
  return { videos, posts };
}

function capBucket(bucket: Snapshot): Snapshot {
  const cap = <T,>(entries: Record<number, T>): Record<number, T> => {
    const keys = Object.keys(entries).map(Number);
    if (keys.length <= MAX_ENTRIES_PER_KIND) return entries;
    const out: Record<number, T> = {};
    for (const id of keys.slice(-MAX_ENTRIES_PER_KIND)) out[id] = entries[id];
    return out;
  };
  return { videos: cap(bucket.videos), posts: cap(bucket.posts) };
}

export function readFavoriteSnapshot(sourceId: string | null | undefined): Snapshot {
  if (!sourceId) return { videos: {}, posts: {} };
  return load().sources[sourceId] ?? { videos: {}, posts: {} };
}

/** 合并一批已验证详情并按当前列表裁剪后写回；写入失败保留上次快照，本次内存态不受影响。 */
export function saveFavoriteSnapshot(
  sourceId: string | null | undefined,
  patch: { videos?: Record<number, Detail>; posts?: Record<number, Post> },
  keep: { videoIds: Iterable<number>; postIds: Iterable<number> },
): void {
  if (!sourceId) return;
  const store = load();
  const previous = store.sources[sourceId] ?? { videos: {}, posts: {} };
  const merged: Snapshot = {
    videos: { ...previous.videos },
    posts: { ...previous.posts },
  };
  for (const [id, detail] of Object.entries(patch.videos ?? {})) {
    const item = sanitizeVideo(detail as unknown as Record<string, unknown>);
    if (item) merged.videos[Number(id)] = item;
  }
  for (const [id, post] of Object.entries(patch.posts ?? {})) {
    const item = sanitizePost(post as unknown as Record<string, unknown>);
    if (item) merged.posts[Number(id)] = item;
  }
  const pruned = capBucket(pruneBucket(merged, new Set(keep.videoIds), new Set(keep.postIds)));
  // 新写入的源挪到末尾，超出上限时先淘汰最久未写的源。
  delete store.sources[sourceId];
  store.sources[sourceId] = pruned;
  const ids = Object.keys(store.sources);
  for (const stale of ids.slice(0, Math.max(0, ids.length - MAX_SOURCES))) delete store.sources[stale];
  // 批量重验每 6 条合并一次；落盘最多每 150ms 一次，尾批用定时器补写，避免大列表逐批全量序列化。
  const write = () => {
    lastWrite = performance.now();
    try {
      localStorage.setItem(STORAGE_KEYS.favoriteDetails, JSON.stringify(store));
    } catch { /* 配额不足时保留旧快照，列表仍用内存态 */ }
  };
  if (flushTimer !== undefined) { window.clearTimeout(flushTimer); flushTimer = undefined; }
  if (performance.now() - lastWrite >= 150) write();
  else flushTimer = window.setTimeout(() => { flushTimer = undefined; write(); }, 150);
}
