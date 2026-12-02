import { useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { N_, tr } from "../../shared/i18n";
import {
  DEFAULT_WHEEL_SLOTS, MIN_WHEEL_SECTOR_ANGLE, WHEEL_ACTIONS, resizeWheelBoundary, wheelSectors,
  type WheelAction, type WheelSector, type WheelSlot,
} from "../../shared/model/playbackWheel";
import { useStore } from "../../shared/model/store";
import { IBoltF, IChevR, IClose } from "../../shared/ui/icons";
import { Button, Input } from "../../shared/ui/ios/controls";
import { Sheet } from "../../shared/ui/ios/overlays";
import { SourceSelect } from "./SourceSelect";
import "../../styles/playback-wheel-settings.css";

const DIRECTIONS = [N_("上"), N_("右上"), N_("右"), N_("右下"), N_("下"), N_("左下"), N_("左"), N_("左上")] as const;
const DIRECTION_GLYPHS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];

function actionLabel(action: WheelAction | null) {
  const item = WHEEL_ACTIONS.find(entry => entry.id === action);
  return item ? tr(item.label) : tr("留空");
}

function polar(radius: number, degrees: number) {
  const angle = degrees * Math.PI / 180;
  return [100 + radius * Math.sin(angle), 100 - radius * Math.cos(angle)] as const;
}

function sectorPath(start: number, end: number) {
  const gap = Math.min(1, (end - start) / 8);
  const from = start + gap;
  const to = end - gap;
  const large = to - from > 180 ? 1 : 0;
  return `M ${polar(94, from).join(" ")} A 94 94 0 ${large} 1 ${polar(94, to).join(" ")} L ${polar(41, to).join(" ")} A 41 41 0 ${large} 0 ${polar(41, from).join(" ")} Z`;
}

function pointerAngle(event: PointerEvent, circle: SVGSVGElement) {
  const { left, top, width, height } = circle.getBoundingClientRect();
  return Math.atan2(event.clientX - left - width / 2, top + height / 2 - event.clientY) * 180 / Math.PI;
}

function WheelPreview({ sectors, index, onSelect, onResize }: {
  sectors: WheelSector[];
  index: number;
  onSelect: (index: number) => void;
  onResize: (index: number, delta: number) => void;
}) {
  const circle = useRef<SVGSVGElement>(null);
  const drag = useRef<{ index: number; pointer: number; angle: number; scale: number } | null>(null);
  const selected = sectors.find(sector => sector.index === index);
  const boundary = selected && sectors.length > 1 ? polar(92, selected.end) : null;
  const stopDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };

  return <svg ref={circle} viewBox="0 0 200 200" aria-hidden="true" className="ios-wheel-settings-preview"
    onPointerMove={event => {
      const state = drag.current;
      if (!state || state.pointer !== event.pointerId) return;
      const angle = pointerAngle(event, event.currentTarget);
      const change = (angle - state.angle + 540) % 360 - 180;
      state.angle = angle;
      if (change !== 0) onResize(state.index, change * state.scale);
    }}
    onPointerUp={stopDrag} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}>
    <circle cx="100" cy="100" r="98" className="ios-wheel-settings-rim" />
    {sectors.map(sector => {
      const [x, y] = polar(67, (sector.start + sector.end) / 2);
      const active = sector.index === index;
      return <g key={sector.index} data-active={active} className="ios-wheel-settings-sector" onClick={() => onSelect(sector.index)}>
        {sectors.length > 1
          ? <path d={sectorPath(sector.start, sector.end)} />
          : <circle cx="100" cy="100" r="94" />}
        <text x={x} y={y} textAnchor="middle" dominantBaseline="central">{DIRECTION_GLYPHS[sector.index]}</text>
      </g>;
    })}
    <circle cx="100" cy="100" r="40" className="ios-wheel-settings-center" />
    <text x="100" y="100" textAnchor="middle" dominantBaseline="central" className="ios-wheel-settings-angle">
      {selected ? `${Math.round(selected.angle)}°` : tr("留空")}
    </text>
    {selected && boundary && <g className="ios-wheel-settings-boundary" onPointerDown={event => {
      const svg = circle.current;
      if (!svg || drag.current || event.button !== 0) return;
      event.preventDefault();
      if (!svg.hasPointerCapture(event.pointerId)) {
        try { svg.setPointerCapture(event.pointerId); } catch { return; }
      }
      // The first sector stays centered at its configured direction. Its
      // adjacent boundaries each move half the change in its width.
      const anchorsFirst = selected === sectors[0] || selected === sectors[sectors.length - 1];
      drag.current = { index: selected.index, pointer: event.pointerId, angle: pointerAngle(event, svg), scale: anchorsFirst ? 2 : 1 };
    }}>
      <circle cx={boundary[0]} cy={boundary[1]} r="13" fill="transparent" />
      <circle cx={boundary[0]} cy={boundary[1]} r="5" />
    </g>}
  </svg>;
}

export default function PlaybackWheelSettings() {
  const { playbackWheel, setPlaybackWheel } = useStore();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(playbackWheel);
  const [index, setIndex] = useState(0);
  const rangeId = useId();
  const title = tr("播放轮盘");
  const slot = draft[index];
  const sectors = wheelSectors(draft);
  const position = sectors.findIndex(sector => sector.index === index);
  const selected = sectors[position];
  const adjacent = sectors[(position + 1) % sectors.length];
  const canResize = selected && sectors.length > 1;
  const minAngle = MIN_WHEEL_SECTOR_ANGLE;
  const maxAngle = canResize ? Math.floor(selected.angle + adjacent.angle - minAngle + 1e-6) : minAngle;
  const angle = selected ? Math.round(selected.angle) : 0;
  const chosenAngle = Math.max(minAngle, Math.min(maxAngle, angle));
  const groups = [
    { options: [{ value: "", label: tr("留空") }] },
    ...[...new Set(WHEEL_ACTIONS.map(item => item.group))].map(group => ({
      label: tr(group),
      options: WHEEL_ACTIONS.filter(item => item.group === group).map(item => ({ value: item.id, label: tr(item.label) })),
    })),
  ];
  const resize = (slotIndex: number, delta: number) => setDraft(previous => resizeWheelBoundary(previous, slotIndex, delta));
  const close = () => setOpen(false);

  return <>
    <Button className="ios-settings-row text-left pressable" aria-haspopup="dialog" aria-expanded={open} onClick={() => {
      setDraft(playbackWheel);
      setIndex(0);
      setOpen(true);
    }}>
      <span className="ios-setting-icon" aria-hidden="true"><IBoltF size={16} /></span>
      <span className="flex-1 text-[14px] text-on">{title}</span>
      <IChevR size={17} className="text-mut" aria-hidden="true" />
    </Button>
    <Sheet open={open} onClose={close} label={title}>
      <div className="ios-wheel-settings">
        <header className="ios-wheel-settings-header">
          <h2>{title}</h2>
          <Button className="ios-icon-button" aria-label={tr("关闭")} onClick={close}><IClose size={18} /></Button>
        </header>
        <WheelPreview sectors={sectors} index={index} onSelect={setIndex} onResize={resize} />
        <div className="ios-wheel-settings-directions" role="group" aria-label={tr("轮盘方向")}>
          {DIRECTIONS.map((direction, slotIndex) => <Button variant="secondary" key={direction}
            aria-label={`${tr(direction)} · ${actionLabel(draft[slotIndex]?.action ?? null)}`}
            aria-pressed={index === slotIndex} onClick={() => setIndex(slotIndex)}>{DIRECTION_GLYPHS[slotIndex]}</Button>)}
        </div>
        <SourceSelect value={slot?.action ?? ""} label={tr("轮盘动作")} groups={groups} onChange={value => {
          const action = WHEEL_ACTIONS.find(item => item.id === value)?.id ?? null;
          setDraft(previous => previous.map((item, slotIndex) => slotIndex === index ? { ...item, action } : item));
        }} />
        {canResize && <div className="ios-settings-slider">
          <div className="ios-settings-slider-heading">
            <label htmlFor={rangeId}>{tr("区域大小")}</label>
            <span aria-hidden="true">{angle}°</span>
          </div>
          <Input id={rangeId} type="range" min={minAngle} max={maxAngle} step={1} value={chosenAngle}
            disabled={minAngle >= maxAngle}
            aria-valuetext={`${angle}°`} className="ios-settings-range"
            style={{ "--settings-range-fill": `${100 * (chosenAngle - minAngle) / Math.max(1, maxAngle - minAngle)}%` } as CSSProperties}
            onChange={event => resize(index, event.currentTarget.valueAsNumber - selected.angle)} />
        </div>}
        <footer className="ios-wheel-settings-footer">
          <Button variant="secondary" disabled={sectors.length < 2} onClick={() => {
            setDraft(previous => previous.map(item => ({ ...item, weight: 1 })));
          }}>{tr("恢复等分")}</Button>
          <Button variant="secondary" onClick={() => setDraft(DEFAULT_WHEEL_SLOTS.map(item => ({ ...item })))}>{tr("恢复默认")}</Button>
          <Button variant="primary" onClick={() => { setPlaybackWheel(draft); close(); }}>{tr("保存")}</Button>
        </footer>
      </div>
    </Sheet>
  </>;
}
