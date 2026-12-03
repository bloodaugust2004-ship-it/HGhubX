import type { CSSProperties, ReactNode } from "react";
import { tr } from "../../shared/i18n";
import { WHEEL_ACTIONS, type WheelAction, type WheelSector } from "../../shared/model/playbackWheel";
import {
  IBack, IBoltF, IChevR, IClock, IClose, IComment, IExpand, IEyeOff, IHeart, IList,
  ILockF, INext, IPip, IPlayF, IRefresh, ISettings, IStar, IVertSwap, IVol, IVolMute,
} from "../../shared/ui/icons";
import "../../styles/playback-wheel.css";

const ACTION_ICONS = {
  volume: IVol,
  seek: IClock,
  rate: IBoltF,
  episode: IList,
  volumeUp: IVol,
  volumeDown: IVol,
  seekBack: IBack,
  seekForward: IChevR,
  rateDown: IBoltF,
  rateUp: IBoltF,
  holdRate: IBoltF,
  episodePrev: INext,
  episodeNext: INext,
  episodePicker: IList,
  swipeEpisode: IVertSwap,
  playPause: IPlayF,
  mute: IVolMute,
  like: IHeart,
  favorite: IStar,
  comments: IComment,
  lockControls: ILockF,
  fullscreen: IExpand,
  clean: IEyeOff,
  pip: IPip,
  settings: ISettings,
  replay: IRefresh,
} satisfies Record<WheelAction, typeof IVol>;

const STEP_MARKS: Partial<Record<WheelAction, string>> = {
  volumeUp: "+", volumeDown: "−", rateUp: "+", rateDown: "−",
};

const CONTINUOUS_ACTIONS: ReadonlySet<WheelAction> = new Set(["volume", "seek", "rate", "episode"]);
export const WHEEL_DIAL_VIEWBOX = 240;
const CENTER = WHEEL_DIAL_VIEWBOX / 2;
export const WHEEL_INNER_RADIUS = 41;
export const WHEEL_OUTER_RADIUS = 117;
export const WHEEL_MID_RADIUS = (WHEEL_INNER_RADIUS + WHEEL_OUTER_RADIUS) / 2;

// Crescent constants
const CRESCENT_WIDTH = 130;
const CRESCENT_HEIGHT = 240;
const CRESCENT_CY = 120;
const CRESCENT_OUTER_R = 118;
const CRESCENT_INNER_R = 52;
const CRESCENT_MID_R = (CRESCENT_OUTER_R + CRESCENT_INNER_R) / 2;

export function wheelDialPoint(angle: number, radius: number) {
  const radians = angle * Math.PI / 180;
  return { x: CENTER + radius * Math.sin(radians), y: CENTER - radius * Math.cos(radians) };
}

function crescentPoint(side: "left" | "right", angleDeg: number, radius: number) {
  const rad = angleDeg * Math.PI / 180;
  const cx = side === "right" ? CRESCENT_WIDTH : 0;
  return {
    x: side === "right" ? cx - radius * Math.cos(rad) : cx + radius * Math.cos(rad),
    y: CRESCENT_CY + radius * Math.sin(rad),
  };
}

function sectorPath(sector: WheelSector) {
  const space = sector.angle >= 359.9 ? 0.03 : Math.min(1.2, sector.angle / 8);
  const start = sector.start + space;
  const end = sector.start + sector.angle - space;
  const outerStart = wheelDialPoint(start, WHEEL_OUTER_RADIUS);
  const outerEnd = wheelDialPoint(end, WHEEL_OUTER_RADIUS);
  const innerStart = wheelDialPoint(start, WHEEL_INNER_RADIUS);
  const innerEnd = wheelDialPoint(end, WHEEL_INNER_RADIUS);
  const largeArc = Number(end - start > 180);

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${WHEEL_OUTER_RADIUS} ${WHEEL_OUTER_RADIUS} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${WHEEL_INNER_RADIUS} ${WHEEL_INNER_RADIUS} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y}`,
    "Z",
  ].join(" ");
}

function crescentSectorPath(side: "left" | "right", sector: WheelSector) {
  const space = 1.2;
  const start = sector.start + space;
  const end = sector.end - space;
  const outerStart = crescentPoint(side, start, CRESCENT_OUTER_R);
  const outerEnd = crescentPoint(side, end, CRESCENT_OUTER_R);
  const innerEnd = crescentPoint(side, end, CRESCENT_INNER_R);
  const innerStart = crescentPoint(side, start, CRESCENT_INNER_R);

  const outerSweep = side === "left" ? 1 : 0;
  const innerSweep = side === "left" ? 0 : 1;

  return [
    `M ${outerStart.x.toFixed(1)} ${outerStart.y.toFixed(1)}`,
    `A ${CRESCENT_OUTER_R} ${CRESCENT_OUTER_R} 0 0 ${outerSweep} ${outerEnd.x.toFixed(1)} ${outerEnd.y.toFixed(1)}`,
    `L ${innerEnd.x.toFixed(1)} ${innerEnd.y.toFixed(1)}`,
    `A ${CRESCENT_INNER_R} ${CRESCENT_INNER_R} 0 0 ${innerSweep} ${innerStart.x.toFixed(1)} ${innerStart.y.toFixed(1)}`,
    "Z",
  ].join(" ");
}

function rimArcPath(sector: WheelSector, radius: number) {
  const inset = sector.angle >= 359.9 ? 0.03 : Math.min(4.5, sector.angle / 5);
  const start = sector.start + inset;
  const end = sector.start + sector.angle - inset;
  if (end <= start) return "";
  const from = wheelDialPoint(start, radius);
  const to = wheelDialPoint(end, radius);
  const largeArc = Number(end - start > 180);
  return `M ${from.x} ${from.y} A ${radius} ${radius} 0 ${largeArc} 1 ${to.x} ${to.y}`;
}

export function wheelActionLabel(action: WheelAction) {
  return tr(WHEEL_ACTIONS.find(entry => entry.id === action)?.label ?? action);
}

export function PlaybackWheelGlyph({ action, size }: { action: WheelAction; size: number }) {
  const Icon = ACTION_ICONS[action];
  return <span
    className={action === "episodePrev" ? "playback-wheel-glyph playback-wheel-glyph--reverse" : "playback-wheel-glyph"}
    aria-hidden="true"
  >
    <Icon size={size} />
    {STEP_MARKS[action] && <span className="playback-wheel-step">{STEP_MARKS[action]}</span>}
  </span>;
}

type Props = {
  sectors: readonly WheelSector[];
  selectedIndex: number | null;
  transparency?: number;
  pointerAngle?: number | null;
  activeBoundaryAngle?: number | null;
  onSelect?: (index: number) => void;
  center?: ReactNode;
  decorations?: ReactNode;
  side?: "left" | "right";
};

/** Shared glass, sectors and action marks for the player and its editor. */
export default function PlaybackWheelDial({
  sectors, selectedIndex, transparency = 0, pointerAngle = null, activeBoundaryAngle = null, onSelect, center, decorations, side,
}: Props) {
  const selected = sectors.find(sector => sector.index === selectedIndex);
  const label = selected ? wheelActionLabel(selected.action) : tr("取消");
  const style = { "--wheel-glass-opacity": 1 - transparency / 100 } as CSSProperties;

  // Crescent Dial Mode
  if (side) {
    return <div className={`playback-wheel-dial-surface playback-wheel-crescent playback-wheel-crescent--${side}`} style={style}>
      <svg className="playback-wheel-sectors" viewBox={`0 0 ${CRESCENT_WIDTH} ${CRESCENT_HEIGHT}`} aria-hidden="true">
        {sectors.map(sector => <path
          key={sector.index}
          className="playback-wheel-sector"
          data-selected={sector.index === selectedIndex}
          d={crescentSectorPath(side, sector)}
          onClick={() => onSelect?.(sector.index)}
          style={{ cursor: onSelect ? "pointer" : "default" }}
        />)}
      </svg>
      {sectors.map(sector => {
        const midAngle = (sector.start + sector.end) / 2;
        const pt = crescentPoint(side, midAngle, CRESCENT_MID_R);
        return <span
          key={sector.index}
          className="playback-wheel-slot playback-wheel-crescent-slot"
          data-selected={sector.index === selectedIndex}
          onClick={() => onSelect?.(sector.index)}
          style={{
            left: `${(pt.x / CRESCENT_WIDTH) * 100}%`,
            top: `${(pt.y / CRESCENT_HEIGHT) * 100}%`,
            cursor: onSelect ? "pointer" : "default",
            pointerEvents: onSelect ? "auto" : "none",
          }}
          aria-hidden="true"
        >
          <PlaybackWheelGlyph action={sector.action} size={19} />
          <span className="playback-wheel-slot-label">{wheelActionLabel(sector.action)}</span>
        </span>;
      })}
      <div className="playback-wheel-crescent-edge-anchor" aria-hidden="true" />
      {decorations}
    </div>;
  }

  // Full Circle Mode (Settings / legacy fallback)
  const boundaryInner = activeBoundaryAngle !== null ? wheelDialPoint(activeBoundaryAngle, WHEEL_INNER_RADIUS) : null;
  const boundaryOuter = activeBoundaryAngle !== null ? wheelDialPoint(activeBoundaryAngle, WHEEL_OUTER_RADIUS) : null;
  const pointer = pointerAngle !== null ? wheelDialPoint(pointerAngle, WHEEL_INNER_RADIUS + 4) : null;

  return <div className="playback-wheel-dial-surface" style={style}>
    <svg className="playback-wheel-sectors" viewBox={`0 0 ${WHEEL_DIAL_VIEWBOX} ${WHEEL_DIAL_VIEWBOX}`} aria-hidden="true">
      {sectors.map(sector => <path
        key={sector.index}
        className="playback-wheel-sector"
        data-adjustment={CONTINUOUS_ACTIONS.has(sector.action)}
        data-selected={sector.index === selectedIndex}
        data-editable={onSelect ? true : undefined}
        onClick={onSelect ? () => onSelect(sector.index) : undefined}
        d={sectorPath(sector)}
      />)}
      {sectors.map(sector => {
        if (!CONTINUOUS_ACTIONS.has(sector.action)) return null;
        const arc = rimArcPath(sector, WHEEL_OUTER_RADIUS - 4);
        if (!arc) return null;
        return <path
          key={`arc-${sector.index}`}
          className="playback-wheel-zone-arc"
          data-selected={sector.index === selectedIndex}
          d={arc}
        />;
      })}
      {boundaryInner && boundaryOuter && <line
        className="playback-wheel-boundary-line"
        x1={boundaryInner.x} y1={boundaryInner.y}
        x2={boundaryOuter.x} y2={boundaryOuter.y}
      />}
      {pointer && <circle
        className="playback-wheel-pointer"
        cx={pointer.x} cy={pointer.y} r={3.2}
      />}
    </svg>
    {sectors.map(sector => {
      const point = wheelDialPoint(sector.start + sector.angle / 2, WHEEL_MID_RADIUS);
      return <span
        key={sector.index}
        className="playback-wheel-slot"
        data-selected={sector.index === selectedIndex}
        style={{ left: `${point.x / 2.4}%`, top: `${point.y / 2.4}%` }}
        aria-hidden="true"
      >
        <PlaybackWheelGlyph action={sector.action} size={18} />
        {sector.angle >= 37 && <span className="playback-wheel-slot-label">{wheelActionLabel(sector.action)}</span>}
      </span>;
    })}
    <span className="playback-wheel-center" data-active={Boolean(selected)} aria-hidden="true">
      {center ?? <>
        {selected ? <PlaybackWheelGlyph action={selected.action} size={17} /> : <IClose size={17} />}
        <span>{label}</span>
      </>}
    </span>
    {decorations}
  </div>;
}
