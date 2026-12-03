import type { CSSProperties, ReactNode } from "react";
import { tr } from "../../shared/i18n";
import { WHEEL_ACTIONS, type WheelAction, type WheelSector } from "../../shared/model/playbackWheel";
import {
  IBack, IBoltF, IChevR, IClock, IClose, IComment, IExpand, IEyeOff, IHeart, IList,
  ILockF, IRefresh, ISettings, IStar, IVertSwap, IVol, IVolMute,
} from "../../shared/ui/icons";
import "../../styles/playback-wheel.css";

const ACTION_ICONS = {
  volume: IVol,
  seek: IClock,
  rate: IBoltF,
  volumeUp: IVol,
  volumeDown: IVol,
  seekBack: IBack,
  seekForward: IChevR,
  rateDown: IBoltF,
  rateUp: IBoltF,
  episodePicker: IList,
  swipeEpisode: IVertSwap,
  mute: IVolMute,
  like: IHeart,
  favorite: IStar,
  comments: IComment,
  lockControls: ILockF,
  fullscreen: IExpand,
  clean: IEyeOff,
  settings: ISettings,
  replay: IRefresh,
} satisfies Record<WheelAction, typeof IVol>;

const STEP_MARKS: Partial<Record<WheelAction, string>> = {
  volumeUp: "+", volumeDown: "−", rateUp: "+", rateDown: "−",
};

const CONTINUOUS_ACTIONS: ReadonlySet<WheelAction> = new Set(["volume", "seek", "rate"]);
export const WHEEL_DIAL_VIEWBOX = 240;
const CENTER = WHEEL_DIAL_VIEWBOX / 2;
export const WHEEL_INNER_RADIUS = 41;
export const WHEEL_OUTER_RADIUS = 117;
export const WHEEL_MID_RADIUS = (WHEEL_INNER_RADIUS + WHEEL_OUTER_RADIUS) / 2;

export function wheelDialPoint(angle: number, radius: number) {
  const radians = angle * Math.PI / 180;
  return { x: CENTER + radius * Math.sin(radians), y: CENTER - radius * Math.cos(radians) };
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
  return (
    <span className="playback-wheel-glyph" aria-hidden="true">
      <Icon size={size} />
      {STEP_MARKS[action] && <span className="playback-wheel-step">{STEP_MARKS[action]}</span>}
    </span>
  );
}

type Props = {
  sectors: readonly WheelSector[];
  selectedIndex: number | null;
  transparency?: number;
  pointerAngle?: number | null;
  pointerProgress?: number | null;
  activeBoundaryAngle?: number | null;
  onSelect?: (index: number) => void;
  center?: ReactNode;
  decorations?: ReactNode;
};

/** Shared glass, sectors and action marks for the player and its editor. */
export default function PlaybackWheelDial({
  sectors,
  selectedIndex,
  transparency = 0,
  pointerAngle = null,
  pointerProgress = null,
  activeBoundaryAngle = null,
  onSelect,
  center,
  decorations,
}: Props) {
  const selected = sectors.find(sector => sector.index === selectedIndex);
  const label = selected ? wheelActionLabel(selected.action) : tr("取消");
  const style = { "--wheel-glass-opacity": Math.max(0, 1 - transparency / 100) } as CSSProperties;
  const boundaryInner = activeBoundaryAngle !== null ? wheelDialPoint(activeBoundaryAngle, WHEEL_INNER_RADIUS) : null;
  const boundaryOuter = activeBoundaryAngle !== null ? wheelDialPoint(activeBoundaryAngle, WHEEL_OUTER_RADIUS) : null;
  const pointerRadius = WHEEL_INNER_RADIUS + 4 + (pointerProgress ?? 0) * 14;
  const pointerOrigin = pointerAngle !== null ? wheelDialPoint(pointerAngle, WHEEL_INNER_RADIUS) : null;
  const pointer = pointerAngle !== null ? wheelDialPoint(pointerAngle, pointerRadius) : null;

  return (
    <div className="playback-wheel-dial-surface" data-high-transparency={transparency >= 90 || undefined} style={style}>
      <svg className="playback-wheel-sectors" viewBox={`0 0 ${WHEEL_DIAL_VIEWBOX} ${WHEEL_DIAL_VIEWBOX}`} aria-hidden="true">
        {sectors.map(sector => (
          <path
            key={sector.index}
            className="playback-wheel-sector"
            data-adjustment={CONTINUOUS_ACTIONS.has(sector.action)}
            data-selected={sector.index === selectedIndex}
            data-editable={onSelect ? true : undefined}
            onClick={onSelect ? () => onSelect(sector.index) : undefined}
            d={sectorPath(sector)}
          />
        ))}
        {sectors.map(sector => {
          if (!CONTINUOUS_ACTIONS.has(sector.action)) return null;
          const arc = rimArcPath(sector, WHEEL_OUTER_RADIUS - 4);
          if (!arc) return null;
          return (
            <path
              key={`arc-${sector.index}`}
              className="playback-wheel-zone-arc"
              data-selected={sector.index === selectedIndex}
              d={arc}
            />
          );
        })}
        {boundaryInner && boundaryOuter && (
          <line
            className="playback-wheel-boundary-line"
            x1={boundaryInner.x}
            y1={boundaryInner.y}
            x2={boundaryOuter.x}
            y2={boundaryOuter.y}
          />
        )}
        {pointerOrigin && pointer && (
          <>
            <line
              className="playback-wheel-pointer-ray"
              x1={pointerOrigin.x}
              y1={pointerOrigin.y}
              x2={pointer.x}
              y2={pointer.y}
            />
            <circle
              className="playback-wheel-pointer"
              cx={pointer.x}
              cy={pointer.y}
              r={3.5}
            />
          </>
        )}
      </svg>
      {sectors.map(sector => {
        const point = wheelDialPoint(sector.start + sector.angle / 2, WHEEL_MID_RADIUS);
        return (
          <span
            key={sector.index}
            className="playback-wheel-slot"
            data-selected={sector.index === selectedIndex}
            style={{ left: `${point.x / 2.4}%`, top: `${point.y / 2.4}%` }}
            aria-hidden="true"
          >
            <PlaybackWheelGlyph action={sector.action} size={18} />
            {sector.angle >= 40 && <span className="playback-wheel-slot-label">{wheelActionLabel(sector.action)}</span>}
          </span>
        );
      })}
      <span className="playback-wheel-center" data-active={Boolean(selected)} aria-hidden="true">
        {center ?? (
          <>
            {selected ? <PlaybackWheelGlyph action={selected.action} size={17} /> : <IClose size={17} />}
            <span>{label}</span>
          </>
        )}
      </span>
      {decorations}
    </div>
  );
}
