import { useRef, useState, type RefObject } from "react";
import { fmtTime } from "../../shared/api/api";
import { tr } from "../../shared/i18n";
import type { WheelAction, WheelSector, WheelSlot } from "../../shared/model/playbackWheel";
import type { PlaybackWheelHaptics } from "../../shared/model/playbackWheelPreferences";
import type { PlaybackClock, VideoHandle } from "../playback";
import { clampGestureSeek, HOLD_SPEED_STEPS, type HoldPoint } from "./mobileHold";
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
  startY: number;
  lastNotch: number;
};

type SeekAdjustment = {
  action: "seek";
  value: number;
  initial: number;
  startX: number;
};

type RateAdjustment = {
  action: "rate";
  rates: number[];
  initialStep: number;
  currentStep: number;
  startY: number;
};

type AdjustmentState = VolumeAdjustment | SeekAdjustment | RateAdjustment;

type Session = {
  origin: HoldPoint;
  side: "left" | "right";
  sectors: WheelSector[];
  video: HTMLVideoElement;
  selectedIndex: number | null;
  pointerAngle: number | null;
  haptics: PlaybackWheelHaptics;
  lastPulse: number;
  adjustment?: AdjustmentState;
};

export type WheelDisplay = {
  sectors: WheelSector[];
  origin: HoldPoint;
  side: "left" | "right";
  selectedIndex: number | null;
  pointerAngle?: number | null;
  adjustment?: { action: WheelAction; value: string };
};

const DEAD_ZONE_RADIUS = 16;
const WHEEL_HAPTIC_INTERVAL_MS = 60;
const RATE_STEPS = [0.75, 1, 1.25, ...HOLD_SPEED_STEPS];
const clampVolume = (volume: number) => Math.max(0, Math.min(1, volume));

function feedback(session: Session, kind: HapticKind) {
  if (session.haptics === "off") return;
  const now = performance.now();
  if (now - session.lastPulse < WHEEL_HAPTIC_INTERVAL_MS) return;
  session.lastPulse = now;
  triggerHaptic(kind, session.haptics === "app" ? undefined : session.haptics);
}

const DEFAULT_CRESCENT_ACTIONS: WheelAction[] = ["volume", "seek", "rate"];

export function resolveCrescentSectors(slots: WheelSlot[]): WheelSector[] {
  const chosen: WheelAction[] = [];
  for (let i = 0; i < Math.min(3, slots.length); i++) {
    const act = slots[i]?.action;
    if (act) chosen.push(act);
  }
  if (chosen.length === 0) {
    chosen.push(...DEFAULT_CRESCENT_ACTIONS);
  } else {
    while (chosen.length < 3) {
      const fallback = DEFAULT_CRESCENT_ACTIONS.find(a => !chosen.includes(a)) ?? "volume";
      chosen.push(fallback);
    }
  }
  const angles = [
    { start: -72, end: -24 },
    { start: -24, end: 24 },
    { start: 24, end: 72 },
  ];
  return chosen.slice(0, 3).map((action, index) => ({
    index,
    action,
    start: angles[index].start,
    end: angles[index].end,
    angle: angles[index].end - angles[index].start,
  }));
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

  const start = (origin: HoldPoint, forcedSide?: "left" | "right") => {
    const config = latest.current;
    const handle = videoRef.current;
    const video = handle?.el();
    if (!config || !video || !handle?.isActive()) return false;
    const side: "left" | "right" = forcedSide ?? origin.side ?? (origin.x <= (origin.width || 360) / 2 ? "left" : "right");
    const sectors = resolveCrescentSectors(config.slots);
    if (!sectors.length) return false;
    const session: Session = {
      origin,
      side,
      sectors,
      video,
      selectedIndex: null,
      pointerAngle: null,
      haptics: config.haptics,
      lastPulse: -Infinity,
    };
    current.current = session;
    setDisplay({ origin, side, sectors, selectedIndex: null, pointerAngle: null });
    feedback(session, "medium");
    return true;
  };

  const move = (point: HoldPoint) => {
    const session = current.current;
    const config = latest.current;
    if (!session || !config) return;
    const { origin, side, sectors, video } = session;

    const dx = side === "right" ? (origin.x - point.x) : (point.x - origin.x);
    const dy = point.y - origin.y;
    const distance = Math.hypot(dx, dy);

    if (distance < DEAD_ZONE_RADIUS) {
      if (session.selectedIndex !== null) {
        session.selectedIndex = null;
        if (session.adjustment?.action === "volume") {
          video.volume = session.adjustment.initial;
          video.muted = session.adjustment.muted;
        } else if (session.adjustment?.action === "rate") {
          setTemporaryRate(0);
        }
        session.adjustment = undefined;
        setDisplay({ origin, side, sectors, selectedIndex: null, pointerAngle: null });
      }
      return;
    }

    const angleDeg = Math.atan2(dy, Math.max(0.1, dx)) * 180 / Math.PI;
    const sector = sectors.find(s => angleDeg >= s.start && angleDeg < s.end)
      ?? (angleDeg < sectors[0].start ? sectors[0] : sectors[sectors.length - 1]);

    if (sector.index !== session.selectedIndex) {
      const prevAdj = session.adjustment;
      if (prevAdj?.action === "volume") {
        video.volume = prevAdj.initial;
        video.muted = prevAdj.muted;
      } else if (prevAdj?.action === "rate") {
        setTemporaryRate(0);
      }
      session.selectedIndex = sector.index;
      feedback(session, "tick");

      if (sector.action === "volume") {
        session.adjustment = {
          action: "volume",
          value: video.muted ? 0 : video.volume,
          initial: video.volume,
          muted: video.muted,
          startY: point.y,
          lastNotch: Math.round((video.muted ? 0 : video.volume) * 10),
        };
      } else if (sector.action === "seek") {
        session.adjustment = {
          action: "seek",
          value: video.currentTime,
          initial: video.currentTime,
          startX: point.x,
        };
      } else if (sector.action === "rate") {
        const step = RATE_STEPS.indexOf(effectiveRate) >= 0 ? RATE_STEPS.indexOf(effectiveRate) : 1;
        session.adjustment = {
          action: "rate",
          rates: RATE_STEPS,
          initialStep: step,
          currentStep: step,
          startY: point.y,
        };
      }
    }

    const adjustment = session.adjustment;
    if (!adjustment) return;
    let valueStr = "";

    if (adjustment.action === "volume") {
      const deltaY = adjustment.startY - point.y;
      const nextVol = clampVolume(adjustment.initial + deltaY / 160);
      if (nextVol !== adjustment.value) {
        video.volume = nextVol;
        video.muted = nextVol === 0;
        adjustment.value = nextVol;
      }
      const notch = Math.round(nextVol * 10);
      if (notch !== adjustment.lastNotch) {
        adjustment.lastNotch = notch;
        feedback(session, "tick");
      }
      valueStr = `${Math.round(nextVol * 100)}%`;
    } else if (adjustment.action === "seek") {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      if (duration > 0) {
        const deltaX = side === "right" ? (adjustment.startX - point.x) : (point.x - adjustment.startX);
        const span = Math.min(duration, 160);
        const offset = (deltaX / 120) * span;
        const target = clampGestureSeek(adjustment.initial + offset, duration);
        adjustment.value = target;
        const diff = Math.round(target - adjustment.initial);
        const diffStr = diff > 0 ? `+${diff}s` : diff < 0 ? `${diff}s` : "";
        valueStr = diffStr ? `${fmtTime(target)} (${diffStr})` : fmtTime(target);
      } else {
        valueStr = fmtTime(adjustment.value);
      }
    } else if (adjustment.action === "rate") {
      const deltaStep = Math.round((adjustment.startY - point.y) / 28);
      const nextStep = Math.max(0, Math.min(adjustment.rates.length - 1, adjustment.initialStep + deltaStep));
      if (nextStep !== adjustment.currentStep) {
        adjustment.currentStep = nextStep;
        feedback(session, "tick");
      }
      const r = adjustment.rates[adjustment.currentStep];
      setTemporaryRate(r);
      valueStr = `${r}×`;
    }

    setDisplay({
      origin,
      side,
      sectors,
      selectedIndex: sector.index,
      pointerAngle: Math.round(angleDeg),
      adjustment: { action: adjustment.action, value: valueStr },
    });
  };

  const finish = (cancelled: boolean, point?: HoldPoint) => {
    const session = current.current;
    if (!session) return;
    const config = latest.current;
    const handle = videoRef.current;
    const video = session.video;
    const sameVideo = video === handle?.el();
    const commit = !cancelled && config && handle?.isActive() && sameVideo && !document.hidden && session.selectedIndex !== null;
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
    } else if (adjustment?.action === "rate") {
      if (commit && adjustment.currentStep !== adjustment.initialStep) {
        config.setRate(adjustment.rates[adjustment.currentStep]);
      }
      setTemporaryRate(0);
    } else if (adjustment?.action === "seek") {
      if (commit && handle && Math.abs(adjustment.value - adjustment.initial) >= 0.05) {
        try {
          handle.seek(adjustment.value, "mobile_wheel");
          playbackClock.publish(adjustment.value);
        } catch { /* ignore */ }
      }
    }
  };

  return { display, start, move, finish };
}
