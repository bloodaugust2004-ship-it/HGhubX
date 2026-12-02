import type { CSSProperties } from "react";
import { tr } from "../../shared/i18n";
import { WHEEL_ACTIONS, type WheelAction, type WheelSector } from "../../shared/model/playbackWheel";
import {
  IBack, IBoltF, IChevR, IClock, IClose, IComment, IExpand, IEyeOff, IHeart, IList,
  ILockF, INext, IPip, IPlayF, IRefresh, ISettings, IVertSwap, IVol, IVolMute,
} from "../../shared/ui/icons";
import "../../styles/playback-wheel.css";

type Props = {
  sectors: readonly WheelSector[];
  origin: { x: number; y: number };
  selectedIndex: number | null;
  adjustment?: { action: WheelAction; value: string; hint?: string };
};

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
  favorite: IHeart,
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
const CENTER = 120;
const INNER_RADIUS = 41;
const OUTER_RADIUS = 117;

function polarPoint(angle: number, radius: number) {
  const radians = angle * Math.PI / 180;
  return { x: CENTER + radius * Math.sin(radians), y: CENTER - radius * Math.cos(radians) };
}

function sectorPath(sector: WheelSector) {
  const space = sector.angle >= 359.9 ? 0.03 : Math.min(1.2, sector.angle / 8);
  const start = sector.start + space;
  const end = sector.start + sector.angle - space;
  const outerStart = polarPoint(start, OUTER_RADIUS);
  const outerEnd = polarPoint(end, OUTER_RADIUS);
  const innerStart = polarPoint(start, INNER_RADIUS);
  const innerEnd = polarPoint(end, INNER_RADIUS);
  const largeArc = Number(end - start > 180);

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 ${largeArc} 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${INNER_RADIUS} ${INNER_RADIUS} 0 ${largeArc} 0 ${innerStart.x} ${innerStart.y}`,
    "Z",
  ].join(" ");
}

function actionLabel(action: WheelAction) {
  return tr(WHEEL_ACTIONS.find(entry => entry.id === action)?.label ?? action);
}

function ActionGlyph({ action, size }: { action: WheelAction; size: number }) {
  const Icon = ACTION_ICONS[action];
  return <span
    className={action === "episodePrev" ? "playback-wheel-glyph playback-wheel-glyph--reverse" : "playback-wheel-glyph"}
    aria-hidden="true"
  >
    <Icon size={size} />
    {STEP_MARKS[action] && <span className="playback-wheel-step">{STEP_MARKS[action]}</span>}
  </span>;
}

export default function PlaybackWheelOverlay({ sectors, origin, selectedIndex, adjustment }: Props) {
  if (sectors.length === 0 && !adjustment) return null;

  const position = { "--wheel-x": `${origin.x}px`, "--wheel-y": `${origin.y}px` } as CSSProperties;
  const selected = sectors.find(sector => sector.index === selectedIndex);
  const label = selected ? actionLabel(selected.action) : tr("取消");

  return <div className="playback-wheel-overlay" style={position} data-playback-wheel={adjustment ? "adjust" : "choose"}>
    {adjustment ? (
      <div className="playback-wheel-adjustment" role="status" aria-label={actionLabel(adjustment.action)}>
        <ActionGlyph action={adjustment.action} size={19} />
        <strong>{adjustment.value}</strong>
        {adjustment.hint && <span className="playback-wheel-hint">{adjustment.hint}</span>}
      </div>
    ) : (
      <div className="playback-wheel-dial" role="status" aria-label={label}>
        <svg className="playback-wheel-sectors" viewBox="0 0 240 240" aria-hidden="true">
          {sectors.map(sector => <path
            key={sector.index}
            className="playback-wheel-sector"
            data-adjustment={CONTINUOUS_ACTIONS.has(sector.action)}
            data-selected={sector.index === selectedIndex}
            d={sectorPath(sector)}
          />)}
        </svg>
        {sectors.map(sector => {
          const point = polarPoint(sector.start + sector.angle / 2, 79);
          const label = actionLabel(sector.action);
          return <span
            key={sector.index}
            className="playback-wheel-slot"
            data-selected={sector.index === selectedIndex}
            style={{ left: `${point.x / 2.4}%`, top: `${point.y / 2.4}%` }}
            aria-hidden="true"
          >
            <ActionGlyph action={sector.action} size={18} />
            {sector.angle >= 37 && <span className="playback-wheel-slot-label">{label}</span>}
          </span>;
        })}
        <span className="playback-wheel-center" aria-hidden="true">
          {selected ? <ActionGlyph action={selected.action} size={17} /> : <IClose size={17} />}
          <span>{label}</span>
        </span>
      </div>
    )}
  </div>;
}
