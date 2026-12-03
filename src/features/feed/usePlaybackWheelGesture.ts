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

type VolumeAdjustment = {
  action: "volume";
  value: number;
  initial: number;
  muted: boolean;
  latchPoint: HoldPoint;
  anchorPoint: HoldPoint;
  armed: boolean;
  lastTickStep: number;
};

type SeekAdjustment = {
  action: "seek";
  value: number;
  initial: number;
  latchPoint: HoldPoint;
  anchorPoint: HoldPoint;
  armed: boolean;
  lastTickStep: number;
};

type RateAdjustment = {
  action: "rate";
  detent: SpeedDetent;
  rates: number[];
  initialStep: number;
  latchPoint: HoldPoint;
  armed: boolean;
};

type EpisodeAdjustment = {
  action: "episode";
  value: number;
  initial: number;
  latchPoint: HoldPoint;
  anchorPoint: HoldPoint;
  armed: boolean;
};

type HoldRateAdjustment = {
  action: "holdRate";
  rate: number;
};

type Adjustment =
  | VolumeAdjustment
  | SeekAdjustment
  | RateAdjustment
  | EpisodeAdjustment
  | HoldRateAdjustment;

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
  adjustment?: { action: WheelAction; value: string; armed: boolean };
};

const SELECT_DISTANCE = 16;
const LATCH_DISTANCE = 38;
const DEADZONE_PIXELS = 18;
const CANCEL_DISTANCE = 22;
const WHEEL_HAPTIC_INTERVAL_MS = 45;
const RATE_STEPS = [0.75, 1, 1.25, ...HOLD_SPEED_STEPS];
const RATE_STEPS_DESCENDING = [...RATE_STEPS].reverse();
const CONTINUOUS_ACTIONS = new Set<WheelAction>(["volume", "seek", "rate", "episode"]);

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
    const session: Session = {
      origin,
      sectors,
      video,
      selectedIndex: null,
      pointerAngle: null,
      haptics: config.haptics,
      lastPulse: -Infinity,
    };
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
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const distance = Math.hypot(dx, dy);

    // If an adjustment is active, check whether the user backed out towards center
    if (session.adjustment) {
      if (distance < CANCEL_DISTANCE) {
        // Dragged back to center: cancel adjustment and restore initial state
        const adj = session.adjustment;
        if (adj.action === "volume") {
          video.volume = adj.initial;
          video.muted = adj.muted;
        } else if (adj.action === "rate") {
          setTemporaryRate(0);
        }
        session.adjustment = undefined;
        session.selectedIndex = null;
        session.pointerAngle = null;
        feedback(session, "tick");
        setDisplay({ origin, sectors, selectedIndex: null, pointerAngle: null });
        return;
      }
    } else {
      // Not yet in an adjustment: track sector selection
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

      // Enter continuous control sector when passing LATCH_DISTANCE
      if (sector && CONTINUOUS_ACTIONS.has(sector.action) && distance >= LATCH_DISTANCE) {
        switch (sector.action) {
          case "volume":
            session.adjustment = {
              action: "volume",
              value: video.muted ? 0 : video.volume,
              initial: video.volume,
              muted: video.muted,
              latchPoint: point,
              anchorPoint: point,
              armed: false,
              lastTickStep: Math.round((video.muted ? 0 : video.volume) * 20),
            };
            break;
          case "seek":
            if (Number.isFinite(video.duration) && video.duration > 0) {
              session.adjustment = {
                action: "seek",
                value: video.currentTime,
                initial: video.currentTime,
                latchPoint: point,
                anchorPoint: point,
                armed: false,
                lastTickStep: Math.floor(video.currentTime / 5),
              };
            }
            break;
          case "episode":
            if (config.episodes.length > 1) {
              session.adjustment = {
                action: "episode",
                value: config.episode,
                initial: config.episode,
                latchPoint: point,
                anchorPoint: point,
                armed: false,
              };
            }
            break;
          case "rate": {
            const rates = [...new Set([...RATE_STEPS, effectiveRate])].sort((a, b) => a - b);
            const step = rates.indexOf(effectiveRate);
            session.adjustment = {
              action: "rate",
              rates,
              initialStep: step,
              detent: { step, anchorX: point.x, extremeX: point.x, direction: 0 },
              latchPoint: point,
              armed: false,
            };
            break;
          }
          case "holdRate":
            session.adjustment = {
              action: "holdRate",
              rate: HOLD_SPEED_STEPS[startSpeedHold(point, effectiveRate).step],
            };
            break;
        }

        if (session.adjustment) {
          // Distinct tactile feedback when entering the adjustment zone
          feedback(session, "medium");
        }
      }
    }

    const adjustment = session.adjustment;
    if (!adjustment) return;

    let value: string;
    let armed = false;

    switch (adjustment.action) {
      case "volume": {
        if (!adjustment.armed) {
          const moveDist = Math.abs(point.y - adjustment.latchPoint.y);
          if (moveDist >= DEADZONE_PIXELS) {
            adjustment.armed = true;
            adjustment.anchorPoint = point;
            feedback(session, "tick");
          }
        }
        armed = adjustment.armed;
        if (adjustment.armed) {
          const deltaY = adjustment.anchorPoint.y - point.y;
          const rangePx = Math.max(180, Math.min(point.height * 0.45, 260));
          const next = clampVolume(adjustment.initial + deltaY / rangePx);
          if (next !== adjustment.value) {
            video.volume = next;
            video.muted = next === 0;
            adjustment.value = next;
            const step = Math.round(next * 20); // 5% ticks
            if (step !== adjustment.lastTickStep) {
              adjustment.lastTickStep = step;
              feedback(session, "tick");
            }
          }
        }
        value = `${Math.round(adjustment.value * 100)}%`;
        break;
      }
      case "seek": {
        if (!adjustment.armed) {
          const moveDist = Math.abs(point.x - adjustment.latchPoint.x);
          if (moveDist >= DEADZONE_PIXELS) {
            adjustment.armed = true;
            adjustment.anchorPoint = point;
            feedback(session, "tick");
          }
        }
        armed = adjustment.armed;
        if (adjustment.armed && Number.isFinite(video.duration) && video.duration > 0) {
          const deltaX = point.x - adjustment.anchorPoint.x;
          const spanWidth = Math.max(point.width * 0.75, 200);
          const maxOffsetSec = Math.min(Math.max(video.duration, 30), 180);
          const offset = deltaX * maxOffsetSec / spanWidth;
          const target = clampGestureSeek(adjustment.initial + offset, video.duration);
          adjustment.value = target;
          const step = Math.floor(target / 5);
          if (step !== adjustment.lastTickStep) {
            adjustment.lastTickStep = step;
            feedback(session, "tick");
          }
        }
        value = fmtTime(adjustment.value);
        break;
      }
      case "episode": {
        if (!adjustment.armed) {
          const moveDist = Math.abs(point.x - adjustment.latchPoint.x);
          if (moveDist >= DEADZONE_PIXELS) {
            adjustment.armed = true;
            adjustment.anchorPoint = point;
            feedback(session, "tick");
          }
        }
        armed = adjustment.armed;
        if (adjustment.armed) {
          const offset = point.x - adjustment.anchorPoint.x;
          const next = Math.abs(offset) >= 28 ? adjacentEpisode(config, Math.sign(offset)) : adjustment.initial;
          if (next !== adjustment.value) {
            feedback(session, "tick");
            adjustment.value = next;
          }
        }
        value = tr("第 {0}集{1}", adjustment.value, "");
        break;
      }
      case "rate": {
        if (!adjustment.armed) {
          const moveDist = Math.abs(point.x - adjustment.latchPoint.x);
          if (moveDist >= DEADZONE_PIXELS) {
            adjustment.armed = true;
            adjustment.detent = { ...adjustment.detent, anchorX: point.x, extremeX: point.x };
            feedback(session, "tick");
          }
        }
        armed = adjustment.armed;
        if (adjustment.armed) {
          const prevStep = adjustment.detent.step;
          adjustment.detent = trackSpeedDetent(adjustment.detent, point.x, adjustment.rates.length - 1);
          if (adjustment.detent.step !== prevStep) feedback(session, "tick");
          const rate = adjustment.rates[adjustment.detent.step];
          setTemporaryRate(adjustment.detent.step === adjustment.initialStep ? 0 : rate);
          value = `${rate}×`;
        } else {
          const currentRate = adjustment.rates[adjustment.initialStep] ?? effectiveRate;
          value = `${currentRate}×`;
        }
        break;
      }
      case "holdRate":
        setTemporaryRate(adjustment.rate);
        value = `${adjustment.rate}×`;
        armed = true;
        break;
    }

    setDisplay(prev => {
      if (prev?.adjustment?.value === value && prev.adjustment.armed === armed && prev.selectedIndex === session.selectedIndex) {
        return prev;
      }
      return {
        origin,
        sectors,
        selectedIndex: session.selectedIndex,
        adjustment: { action: adjustment.action, value, armed },
      };
    });
  };

  const finish = (cancelled: boolean, point?: HoldPoint) => {
    const session = current.current;
    if (!session) return;
    const config = latest.current;
    const handle = videoRef.current;
    const video = session.video;
    const sameVideo = video === handle?.el();
    const commit = !cancelled && config && handle?.isActive() && sameVideo && !document.hidden;

    if (commit && point && session.adjustment) {
      move(point);
    }

    const adjustment = session.adjustment;
    current.current = null;
    setDisplay(null);

    if (adjustment?.action === "volume") {
      if (commit && adjustment.armed && adjustment.value !== (adjustment.muted ? 0 : adjustment.initial)) {
        config.setVolume(adjustment.value);
        feedback(session, "medium");
      } else if (sameVideo) {
        video.volume = adjustment.initial;
        video.muted = adjustment.muted;
      }
    }

    if (adjustment?.action === "rate" || adjustment?.action === "holdRate") {
      if (commit && adjustment.action === "rate" && adjustment.armed && adjustment.detent.step !== adjustment.initialStep) {
        config.setRate(adjustment.rates[adjustment.detent.step]);
        feedback(session, "medium");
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
      if (adjustment.action === "seek" && adjustment.armed && Math.abs(adjustment.value - adjustment.initial) >= 0.05) {
        seek(adjustment.value);
        feedback(session, "medium");
      }
      if (adjustment.action === "episode" && adjustment.armed && adjustment.value !== config.episode) {
        config.pickEpisode(adjustment.value);
        feedback(session, "medium");
      }
      return;
    }

    const action = point && selectedSector(session, point)?.action;
    if (!action) return;
    feedback(session, "medium");

    switch (action) {
      case "volumeUp":
      case "volumeDown": {
        const volume = video.muted ? 0 : video.volume;
        const next = clampVolume(volume + (action === "volumeUp" ? 0.05 : -0.05));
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
        if (next !== undefined) config.setRate(next);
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
