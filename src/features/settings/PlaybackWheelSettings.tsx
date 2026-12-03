import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { N_, tr } from "../../shared/i18n";
import { getHapticLevel, triggerHaptic } from "../../shared/lib/haptics";
import {
  DEFAULT_WHEEL_SLOTS, WHEEL_ACTIONS, resetWheelWidths, resizeWheelBoundary, wheelBoundaryBounds, wheelSectors, wheelSlotAngle,
  type WheelAction, type WheelSector, type WheelSlot,
} from "../../shared/model/playbackWheel";
import {
  DEFAULT_WHEEL_TRANSPARENCY, MAX_WHEEL_TRANSPARENCY, type PlaybackWheelHaptics,
} from "../../shared/model/playbackWheelPreferences";
import { useStore } from "../../shared/model/store";
import { IBoltF, IChevR, IClose } from "../../shared/ui/icons";
import { Button, Input, SegmentedControl } from "../../shared/ui/ios/controls";
import { Sheet } from "../../shared/ui/ios/overlays";
import PlaybackWheelDial, { wheelDialPoint, WHEEL_DIAL_VIEWBOX } from "../playback/PlaybackWheelDial";
import { SourceSelect } from "./SourceSelect";
import "../../styles/playback-wheel-settings.css";

const DIRECTIONS = [N_("上"), N_("右上"), N_("右"), N_("右下"), N_("下"), N_("左下"), N_("左"), N_("左上")] as const;
const DIRECTION_GLYPHS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
const DIRECTION_GRID = [7, 0, 1, 6, null, 2, 5, 4, 3] as const;
const WHEEL_HAPTICS = [
  ["app", N_("跟随")], ["off", N_("关")], ["light", N_("轻")], ["medium", N_("中")], ["strong", N_("强")],
] as const satisfies readonly (readonly [PlaybackWheelHaptics, string])[];

function actionLabel(action: WheelAction | null) {
  const item = WHEEL_ACTIONS.find(entry => entry.id === action);
  return item ? tr(item.label) : tr("留空");
}

function pointerAngle(event: PointerEvent, box: DOMRect) {
  return Math.atan2(event.clientX - box.left - box.width / 2, box.top + box.height / 2 - event.clientY) * 180 / Math.PI;
}

function DirectionGrid({ slots, index, onSelect }: {
  slots: readonly WheelSlot[];
  index: number;
  onSelect: (index: number) => void;
}) {
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const offset = ({ ArrowUp: -3, ArrowDown: 3, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key];
    if (!offset) return;
    const cell = DIRECTION_GRID.findIndex(slot => slot === index);
    let next = cell + offset;
    if (DIRECTION_GRID[next] === null) next += offset;
    const target = DIRECTION_GRID[next];
    if (target == null || (Math.abs(offset) === 1 && Math.floor(next / 3) !== Math.floor(cell / 3))) return;
    event.preventDefault();
    onSelect(target);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-direction="${target}"]`)?.focus();
  };

  return <div className="ios-wheel-settings-directions" role="group" aria-label={tr("轮盘方向")} onKeyDown={navigate}>
    {DIRECTION_GRID.map((slotIndex, gridIndex) => {
      if (slotIndex === null) return <span key="center" aria-hidden="true" />;
      const action = slots[slotIndex]?.action ?? null;
      return <Button variant="secondary" key={slotIndex} type="button"
        aria-label={`${tr(DIRECTIONS[slotIndex])} · ${actionLabel(action)}`}
        data-direction={slotIndex} data-empty={action === null || undefined}
        aria-pressed={index === slotIndex} tabIndex={index === slotIndex ? 0 : -1}
        style={{ gridColumn: gridIndex % 3 + 1, gridRow: Math.floor(gridIndex / 3) + 1 }}
        onClick={() => onSelect(slotIndex)}>{DIRECTION_GLYPHS[slotIndex]}</Button>;
    })}
  </div>;
}

function WheelPreview({ slots, sectors, index, transparency, canResize, onSelect, onResize }: {
  slots: WheelSlot[];
  sectors: WheelSector[];
  index: number;
  transparency: number;
  canResize: boolean;
  onSelect: (index: number) => void;
  onResize: (base: WheelSlot[], index: number, delta: number) => void;
}) {
  const dial = useRef<HTMLDivElement>(null);
  const drag = useRef<{ base: WheelSlot[]; index: number; pointer: number; box: DOMRect; lastAngle: number; delta: number } | null>(null);
  const selected = sectors.find(sector => sector.index === index);
  const anchor = wheelDialPoint(wheelSlotAngle(index), 118);
  const handle = selected && canResize ? wheelDialPoint(selected.end, 111) : null;
  const updateDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state || state.pointer !== event.pointerId) return;
    const angle = pointerAngle(event, state.box);
    // Unwrap around ±180°, but always apply total travel to the starting
    // layout. A clamped boundary stays put until the finger returns in range.
    state.delta += (angle - state.lastAngle + 540) % 360 - 180;
    state.lastAngle = angle;
    onResize(state.base, state.index, state.delta);
  };
  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };

  return <div className="ios-wheel-settings-preview">
    <div className="ios-wheel-settings-dial" ref={dial}>
      <PlaybackWheelDial sectors={sectors} selectedIndex={index} transparency={transparency} onSelect={onSelect}
        center={!selected ? <span>{tr("留空")}</span> : undefined}
        decorations={
          <>
            <span className="ios-wheel-settings-anchor" aria-hidden="true"
              style={{ left: `${100 * anchor.x / WHEEL_DIAL_VIEWBOX}%`, top: `${100 * anchor.y / WHEEL_DIAL_VIEWBOX}%` }} />
            {handle && <Button type="button" className="ios-wheel-settings-boundary" data-no-haptic tabIndex={-1} aria-hidden="true"
              style={{ left: `${100 * handle.x / WHEEL_DIAL_VIEWBOX}%`, top: `${100 * handle.y / WHEEL_DIAL_VIEWBOX}%` }}
              onPointerDown={event => {
                if (!dial.current || drag.current || !event.isPrimary || event.button !== 0) return;
                event.preventDefault();
                try { event.currentTarget.setPointerCapture(event.pointerId); } catch { return; }
                const box = dial.current.getBoundingClientRect();
                drag.current = { base: slots, index, pointer: event.pointerId, box, lastAngle: pointerAngle(event, box), delta: 0 };
              }}
              onPointerMove={updateDrag} onPointerUp={event => { updateDrag(event); endDrag(event); }}
              onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
              <span />
            </Button>}
          </>
        } />
    </div>
  </div>;
}

const actionGroups = [
  { options: [{ value: "", label: N_("留空") }] },
  ...[...new Set(WHEEL_ACTIONS.map(item => item.group))].map(group => ({
    label: group,
    options: WHEEL_ACTIONS.filter(item => item.group === group).map(item => ({ value: item.id, label: item.label })),
  })),
];

export default function PlaybackWheelSettings() {
  const {
    playbackWheel, setPlaybackWheel, playbackWheelTransparency, setPlaybackWheelTransparency,
    playbackWheelHaptics, setPlaybackWheelHaptics,
  } = useStore();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(playbackWheel);
  const [transparency, setTransparency] = useState(playbackWheelTransparency);
  const [haptics, setHaptics] = useState(playbackWheelHaptics);
  const [index, setIndex] = useState(0);
  const rangeId = useId();
  const transparencyId = useId();
  const hapticsId = useId();
  const title = tr("播放轮盘");
  const sectors = wheelSectors(draft);
  const selected = sectors.find(sector => sector.index === index);
  const bounds = wheelBoundaryBounds(sectors, index);
  const minimum = bounds && selected ? bounds.min - selected.start : 0;
  const maximum = bounds && selected ? bounds.max - selected.start : 0;
  const canResize = maximum - minimum > 0.000001;
  const minAngle = Math.ceil(minimum - 0.000001);
  const maxAngle = Math.floor(maximum + 0.000001);
  const angle = selected ? Math.round(selected.angle) : 0;
  const chosenAngle = Math.max(minAngle, Math.min(maxAngle, angle));
  const close = () => setOpen(false);

  return <>
    <Button className="ios-settings-row text-left pressable" aria-haspopup="dialog" aria-expanded={open} onClick={() => {
      setDraft(playbackWheel);
      setTransparency(playbackWheelTransparency);
      setHaptics(playbackWheelHaptics);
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
        <div className="ios-wheel-settings-editor">
          <div className="ios-wheel-settings-visual">
            <WheelPreview slots={draft} sectors={sectors} index={index} transparency={transparency} canResize={canResize}
              onSelect={setIndex} onResize={(base, slotIndex, delta) => setDraft(delta === 0 ? base : resizeWheelBoundary(base, slotIndex, delta))} />
            <div className="ios-settings-slider ios-wheel-settings-transparency">
              <div className="ios-settings-slider-heading">
                <label htmlFor={transparencyId}>{tr("轮盘透明度")}</label>
                <span aria-hidden="true">{transparency}%</span>
              </div>
              <Input id={transparencyId} type="range" min={0} max={MAX_WHEEL_TRANSPARENCY} step={1} value={transparency}
                aria-valuetext={`${transparency}%`} className="ios-settings-range"
                style={{ "--settings-range-fill": `${100 * transparency / MAX_WHEEL_TRANSPARENCY}%` } as CSSProperties}
                onChange={event => setTransparency(event.currentTarget.valueAsNumber)} />
            </div>
          </div>
          <div className="ios-wheel-settings-fields">
            <DirectionGrid slots={draft} index={index} onSelect={setIndex} />
            <div className="ios-wheel-settings-field">
              <div className="ios-settings-slider-heading">{tr(DIRECTIONS[index])}</div>
              <SourceSelect value={draft[index]?.action ?? ""} label={tr("轮盘动作")}
                groups={actionGroups.map(group => ({
                  label: "label" in group && group.label ? tr(group.label) : undefined,
                  options: group.options.map(item => ({ value: item.value, label: tr(item.label) })),
                }))}
                onChange={value => {
                  const action = WHEEL_ACTIONS.find(item => item.id === value)?.id ?? null;
                  setDraft(previous => previous.map((item, slotIndex) => slotIndex === index ? { ...item, action } : item));
                }} />
            </div>
            {selected && sectors.length > 1 && <div className="ios-settings-slider">
              <div className="ios-settings-slider-heading">
                <label htmlFor={rangeId}>{tr("区域大小")}</label>
                <span aria-hidden="true">{angle}°</span>
              </div>
              <Input id={rangeId} type="range" min={minAngle} max={Math.max(minAngle, maxAngle)} step={1} value={chosenAngle}
                disabled={minAngle >= maxAngle} aria-valuetext={`${angle}°`} className="ios-settings-range"
                style={{ "--settings-range-fill": `${100 * (chosenAngle - minAngle) / Math.max(1, maxAngle - minAngle)}%` } as CSSProperties}
                onChange={event => {
                  const next = event.currentTarget.valueAsNumber;
                  if (!Number.isFinite(next)) return;
                  setDraft(previous => {
                    const current = wheelSectors(previous).find(sector => sector.index === index);
                    return current ? resizeWheelBoundary(previous, index, next - current.angle) : previous;
                  });
                }} />
            </div>}
            <div className="ios-wheel-settings-field ios-wheel-settings-haptics">
              <div id={hapticsId} className="ios-settings-slider-heading">{tr("轮盘震感")}</div>
              <SegmentedControl aria-labelledby={hapticsId} activeIndex={WHEEL_HAPTICS.findIndex(([level]) => level === haptics)}>
                {WHEEL_HAPTICS.map(([level, label]) => <Button key={level} type="button" data-no-haptic aria-pressed={level === haptics}
                  aria-label={level === "app" ? tr("跟随应用") : undefined}
                  onClick={() => {
                    setHaptics(level);
                    triggerHaptic("medium", level === "app" ? getHapticLevel() : level);
                  }}>{tr(label)}</Button>)}
              </SegmentedControl>
            </div>
          </div>
        </div>
        <footer className="ios-wheel-settings-footer">
          <Button variant="secondary" disabled={sectors.length < 2} onClick={() => setDraft(resetWheelWidths)}>{tr("恢复等分")}</Button>
          <Button variant="secondary" onClick={() => {
            setDraft(DEFAULT_WHEEL_SLOTS.map(item => ({ ...item })));
            setTransparency(DEFAULT_WHEEL_TRANSPARENCY);
            setHaptics("app");
          }}>{tr("恢复默认")}</Button>
          <Button variant="primary" onClick={() => {
            setPlaybackWheel(draft);
            setPlaybackWheelTransparency(transparency);
            setPlaybackWheelHaptics(haptics);
            close();
          }}>{tr("保存")}</Button>
        </footer>
      </div>
    </Sheet>
  </>;
}
