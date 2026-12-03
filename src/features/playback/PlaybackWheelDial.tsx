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
const INNER_RADIUS = 41;
const OUTER_RADIUS = 117;

export function wheelDialPoint(angle: number, radius: number) {
  const radians = angle * Math.PI / 180;
  return { x: CENTER + radius * Math.sin(radians), y: CENTER - radius * Math.cos(radians) };
}

function sectorPath(sector: WheelSector) {
  const space = sector.angle >= 359.9 ? 0.03 : Math.min(1.2, sector.angle / 8);
  const start = sector.start + space;
  const end = sector.start + sector.angle - space;
  const outerStart = wheelDialPoint(start, OUTER_RADIUS);
  const outerEnd = wheelDialPoint(end, OUTER_RADIUS);
  const innerStart = wheelDialPoint(start, INNER_RADIUS);
  const innerEnd = wheelDialPoint(end, INNER_RADIUS);
  const largeArc = Number(end - start > 180);

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${INNER_RADIUS} ${INNER_RADIUS} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y}`,
    "Z",
  ].join(" ");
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
  onSelect?: (index: number) => void;
  center?: ReactNode;
  decorations?: ReactNode;
};

/** Shared glass, sectors and action marks for the player and its editor. */
export default function PlaybackWheelDial({ sectors, selectedIndex, transparency = 0, onSelect, center, decorations }: Props) {
  const selected = sectors.find(sector => sector.index === selectedIndex);
  const label = selected ? wheelActionLabel(selected.action) : tr("取消");
  const style = { "--wheel-glass-opacity": 1 - transparency / 100 } as CSSProperties;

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
    </svg>
    {sectors.map(sector => {
      const point = wheelDialPoint(sector.start + sector.angle / 2, 79);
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
    <span className="playback-wheel-center" aria-hidden="true">
      {center ?? <>
        {selected ? <PlaybackWheelGlyph action={selected.action} size={17} /> : <IClose size={17} />}
        <span>{label}</span>
      </>}
    </span>
    {decorations}
  </div>;
}
