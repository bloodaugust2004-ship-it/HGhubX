import { useRef, useState, type RefObject } from "react";
import { fmtTime } from "../../shared/api/api";
import { tr } from "../../shared/i18n";
import { wheelSectorAt, wheelSectors, type WheelAction, type WheelSector, type WheelSlot } from "../../shared/model/playbackWheel";
import type { PlaybackWheelHaptics } from "../../shared/model/playbackWheelPreferences";
import type { PlaybackClock, VideoHandle } from "../playback";
import { clampGestureSeek, HOLD_SPEED_STEPS, startSpeedHold, TAP_JUMP_SECS, trackSpeedDetent, type HoldPoint, type SpeedDetent } from "./mobileHold";
import { triggerHaptic, type HapticKind } from "../../shared/lib/haptics";

export type WheelPlaybackOptions = {
  slots: WheelSlot[];
  haptics: PlaybackWheelHaptics;
  setVolume: (volume: number) => void;
  setRate: (rate: number) => void;
  episode: number;
  episodes: readonly { ep_num: number }[];
  pickEpisode: (episode: number) => void;
  shortcuts: Partial<Record<WheelAction, () => void>>;
};

type Adjustment =
  | { action: "volume"; value: number; initial: number; muted: boolean; y: number }
  | { action: "seek"; value: number; initial: number; x: number }
  | { action: "episode"; value: number; x: number }
  | { action: "rate"; detent: SpeedDetent; rates: number[]; initialStep: number }
  | { action: "holdRate"; rate: number };

type Session = {
  origin: HoldPoint;
  sectors: WheelSector[];
  video: HTMLVideoElement;
  selectedIndex: number | null;
  pointerAngle: number | null;
  haptics: PlaybackWheelHaptics;
  lastPulse: number;
  adjustment?: Adjustment;
};

export type WheelDisplay = {
  sectors: WheelSector[];
  origin: HoldPoint;
  selectedIndex: number | null;
  pointerAngle?: number | null;
  adjustment?: { action: WheelAction; value: string };
};

const SELECT_DISTANCE = 15;
const ADJUST_DISTANCE = 36;
const WHEEL_HAPTIC_INTERVAL_MS = 55;
const RATE_STEPS = [0.75, 1, 1.25, ...HOLD_SPEED_STEPS];
const RATE_STEPS_DESCENDING = [...RATE_STEPS].reverse();
const clampVolume = (volume: number) => Math.max(0, Math.min(1, volume));

function feedback(session: Session, kind: HapticKind) {
  if (session.haptics === "off") return;
  const now = performance.now();
  if (now - session.lastPulse < WHEEL_HAPTIC_INTERVAL_MS) return;
  session.lastPulse = now;
  triggerHaptic(kind, session.haptics === "app" ? undefined : session.haptics);
}

function selectedSector(session: Session, point: HoldPoint) {
  const dx = point.x - session.origin.x;
  const dy = point.y - session.origin.y;
  return Math.hypot(dx, dy) >= SELECT_DISTANCE
    ? wheelSectorAt(session.sectors, Math.atan2(dx, -dy) * 180 / Math.PI)
    : undefined;
}

function adjacentEpisode(options: WheelPlaybackOptions, direction: number) {
  const index = options.episodes.findIndex(episode => episode.ep_num === options.episode);
  return index < 0 ? options.episode : options.episodes[index + direction]?.ep_num ?? options.episode;
}

export function usePlaybackWheelGesture(
  options: WheelPlaybackOptions | undefined,
  videoRef: RefObject<VideoHandle | null>,
  playbackClock: PlaybackClock,
  effectiveRate: number,
  setTemporaryRate: (rate: number) => void,
) {
  const latest = useRef(options);
  latest.current = options;
  const current = useRef<Session | null>(null);
  const [display, setDisplay] = useState<WheelDisplay | null>(null);

  const start = (origin: HoldPoint) => {
    const config = latest.current;
    const handle = videoRef.current;
    const video = handle?.el();
    if (!config || !video || !handle?.isActive()) return false;
    const sectors = wheelSectors(config.slots);
    if (!sectors.length) return false;
    const session: Session = { origin, sectors, video, selectedIndex: null, pointerAngle: null, haptics: config.haptics, lastPulse: -Infinity };
    current.current = session;
    setDisplay({ origin, sectors, selectedIndex: null, pointerAngle: null });
    feedback(session, "medium");
    return true;
  };

  const move = (point: HoldPoint) => {
    const session = current.current;
    const config = latest.current;
    if (!session || !config) return;
    const { origin, sectors, video } = session;
    if (!session.adjustment) {
      const dx = point.x - origin.x;
      const dy = point.y - origin.y;
      const distance = Math.hypot(dx, dy);
      const rawAngle = distance >= SELECT_DISTANCE ? Math.atan2(dx, -dy) * 180 / Math.PI : null;
      const sector = rawAngle !== null ? wheelSectorAt(sectors, rawAngle) : undefined;
      const selectedIndex = sector?.index ?? null;
      const pointerAngle = rawAngle !== null ? Math.round(rawAngle / 2) * 2 : null;
      if (selectedIndex !== session.selectedIndex || pointerAngle !== session.pointerAngle) {
        const changedSector = selectedIndex !== session.selectedIndex;
        session.selectedIndex = selectedIndex;
        session.pointerAngle = pointerAngle;
        setDisplay({ origin, sectors, selectedIndex, pointerAngle });
        if (changedSector && sector) feedback(session, "tick");
      }
      if (!sector || distance < ADJUST_DISTANCE) return;
      switch (sector.action) {
        case "volume":
          session.adjustment = { action: "volume", value: video.muted ? 0 : video.volume, initial: video.volume, muted: video.muted, y: point.y };
          break;
        case "seek":
          if (Number.isFinite(video.duration) && video.duration > 0) {
            session.adjustment = { action: "seek", value: video.currentTime, initial: video.currentTime, x: point.x };
          }
          break;
        case "episode":
          if (config.episodes.length > 1) session.adjustment = { action: "episode", value: config.episode, x: point.x };
          break;
        case "rate": {
          const rates = [...new Set([...RATE_STEPS, effectiveRate])].sort((a, b) => a - b);
          const step = rates.indexOf(effectiveRate);
          session.adjustment = { action: "rate", rates, initialStep: step, detent: { step, anchorX: point.x, extremeX: point.x, direction: 0 } };
          break;
        }
        case "holdRate":
          session.adjustment = { action: "holdRate", rate: HOLD_SPEED_STEPS[startSpeedHold(point, effectiveRate).step] };
          break;
      }
      if (session.adjustment) feedback(session, "tick");
    }

    const adjustment = session.adjustment;
    if (!adjustment) return;
    let value: string;
    switch (adjustment.action) {
      case "volume": {
        const next = clampVolume(adjustment.value + (adjustment.y - point.y) / Math.max(point.height * .6, 1));
        if (next !== adjustment.value) {
          video.volume = next;
          video.muted = next === 0;
        }
        adjustment.value = next;
        adjustment.y = point.y;
        value = `${Math.round(next * 100)}%`;
        break;
      }
      case "seek":
        if (Number.isFinite(video.duration) && video.duration > 0) {
          const offset = (point.x - adjustment.x) * Math.min(video.duration, 120) / Math.max(point.width, 1);
          adjustment.value = offset === 0 ? adjustment.initial : clampGestureSeek(adjustment.initial + offset, video.duration);
        }
        value = fmtTime(adjustment.value);
        break;
      case "episode": {
        const offset = point.x - adjustment.x;
        const next = Math.abs(offset) >= 24 ? adjacentEpisode(config, Math.sign(offset)) : config.episode;
        if (next !== adjustment.value) feedback(session, "tick");
        adjustment.value = next;
        value = tr("第 {0}集{1}", adjustment.value, "");
        break;
      }
      case "rate": {
        const previousStep = adjustment.detent.step;
        adjustment.detent = trackSpeedDetent(adjustment.detent, point.x, adjustment.rates.length - 1);
        if (adjustment.detent.step !== previousStep) feedback(session, "tick");
        const rate = adjustment.rates[adjustment.detent.step];
        setTemporaryRate(adjustment.detent.step === adjustment.initialStep ? 0 : rate);
        value = `${rate}×`;
        break;
      }
      case "holdRate":
        setTemporaryRate(adjustment.rate);
        value = `${adjustment.rate}×`;
        break;
    }
    setDisplay(previous => previous?.adjustment?.value === value
      ? previous : { origin, sectors, selectedIndex: null, adjustment: { action: adjustment.action, value } });
  };

  const finish = (cancelled: boolean, point?: HoldPoint) => {
    const session = current.current;
    if (!session) return;
    const config = latest.current;
    const handle = videoRef.current;
    const video = session.video;
    const sameVideo = video === handle?.el();
    const commit = !cancelled && config && handle?.isActive() && sameVideo && !document.hidden;
    if (commit && point && session.adjustment) move(point);
    const adjustment = session.adjustment;
    current.current = null;
    setDisplay(null);
    if (adjustment?.action === "volume") {
      if (commit && adjustment.value !== (adjustment.muted ? 0 : adjustment.initial)) {
        config.setVolume(adjustment.value);
      } else if (sameVideo) {
        video.volume = adjustment.initial;
        video.muted = adjustment.muted;
      }
    }
    if (adjustment?.action === "rate" || adjustment?.action === "holdRate") {
      if (commit && adjustment.action === "rate" && adjustment.detent.step !== adjustment.initialStep) {
        config.setRate(adjustment.rates[adjustment.detent.step]);
      }
      setTemporaryRate(0);
    }
    if (!commit || !handle) return;
    const seek = (time: number) => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) return;
      const target = clampGestureSeek(time, video.duration);
      if (Math.abs(target - video.currentTime) < 0.05) return;
      try { handle.seek(target, "mobile_wheel"); } catch { return; }
      playbackClock.publish(target);
    };
    if (adjustment) {
      if (adjustment.action === "seek" && Math.abs(adjustment.value - adjustment.initial) >= 0.05) seek(adjustment.value);
      if (adjustment.action === "episode" && adjustment.value !== config.episode) config.pickEpisode(adjustment.value);
      return;
    }

    const action = point && selectedSector(session, point)?.action;
    if (!action) return;
    switch (action) {
      case "volumeUp":
      case "volumeDown": {
        const volume = video.muted ? 0 : video.volume;
        const next = clampVolume(volume + (action === "volumeUp" ? .05 : -.05));
        if (next !== volume) config.setVolume(next);
        break;
      }
      case "seekBack": seek(video.currentTime - TAP_JUMP_SECS); break;
      case "seekForward": seek(video.currentTime + TAP_JUMP_SECS); break;
      case "replay": seek(0); break;
      case "rateDown":
      case "rateUp": {
        const next = action === "rateUp"
          ? RATE_STEPS.find(rate => rate > effectiveRate)
          : RATE_STEPS_DESCENDING.find(rate => rate < effectiveRate);
        if (next !== undefined) {
          config.setRate(next);
        }
        break;
      }
      case "episodePrev":
      case "episodeNext": {
        const target = adjacentEpisode(config, action === "episodePrev" ? -1 : 1);
        if (target !== config.episode) config.pickEpisode(target);
        break;
      }
      default: config.shortcuts[action]?.();
    }
  };

  return { display, start, move, finish };
}
