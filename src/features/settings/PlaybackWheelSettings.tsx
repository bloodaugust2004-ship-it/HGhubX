import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { N_, tr } from "../../shared/i18n";
import { getHapticLevel, triggerHaptic } from "../../shared/lib/haptics";
import {
  DEFAULT_WHEEL_SLOTS, WHEEL_ACTIONS, resetWheelWidths, resizeWheelBoundary,
  wheelBoundaryBounds, wheelSectors, wheelSlotAngle, type WheelSector, type WheelSlot,
} from "../../shared/model/playbackWheel";
import { MAX_WHEEL_TRANSPARENCY, type PlaybackWheelHaptics } from "../../shared/model/playbackWheelPreferences";
import { useStore } from "../../shared/model/store";
import { IBoltF, IChevR, IClose } from "../../shared/ui/icons";
import { Button, Input, SegmentedControl } from "../../shared/ui/ios/controls";
import { Sheet } from "../../shared/ui/ios/overlays";
import { Toggle } from "../../shared/ui/ui";
import PlaybackWheelDial, {
  WHEEL_DIAL_VIEWBOX, WHEEL_MID_RADIUS, WHEEL_OUTER_RADIUS, wheelDialPoint,
} from "../playback/PlaybackWheelDial";
import { SourceSelect } from "./SourceSelect";
import "../../styles/playback-wheel-settings.css";

const WHEEL_HAPTICS = [
  ["app", N_("跟随")], ["off", N_("关")], ["light", N_("轻")], ["medium", N_("中")], ["strong", N_("强")],
] as const satisfies readonly (readonly [PlaybackWheelHaptics, string])[];

function pointerAngle(event: PointerEvent, box: DOMRect) {
  return Math.atan2(event.clientX - box.left - box.width / 2, box.top + box.height / 2 - event.clientY) * 180 / Math.PI;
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
  const boundaryAngle = selected && canResize ? selected.end : null;
  const handle = boundaryAngle !== null ? wheelDialPoint(boundaryAngle, WHEEL_MID_RADIUS) : null;
  const emptyRadius = sectors.length === 0 ? WHEEL_MID_RADIUS : WHEEL_OUTER_RADIUS - 3;
  const updateDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state || state.pointer !== event.pointerId) return;
    const angle = pointerAngle(event, state.box);
    state.delta += (angle - state.lastAngle + 540) % 360 - 180;
    state.lastAngle = angle;
    onResize(state.base, state.index, state.delta);
  };
  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };

  return <div className="ios-wheel-settings-preview">
    <div className="ios-wheel-settings-dial" ref={dial} role="group" aria-label={tr("轮盘动作")}>
      <PlaybackWheelDial sectors={sectors} selectedIndex={index} transparency={transparency} onSelect={onSelect}
        activeBoundaryAngle={boundaryAngle}
        center={!selected ? (
          <>
            <strong>{tr("分区 {0}", String(index + 1))}</strong>
            <span>{tr("留空")}</span>
          </>
        ) : undefined}
        decorations={
          <>
            {slots.map((slot, slotIndex) => {
              if (slot.action !== null) return null;
              const point = wheelDialPoint(wheelSlotAngle(slotIndex), emptyRadius);
              return <Button key={`empty-${slotIndex}`} type="button" className="ios-wheel-settings-empty"
                aria-label={`${tr("分区 {0}", String(slotIndex + 1))} · ${tr("留空")}`}
                aria-pressed={index === slotIndex}
                style={{ left: `${100 * point.x / WHEEL_DIAL_VIEWBOX}%`, top: `${100 * point.y / WHEEL_DIAL_VIEWBOX}%` }}
                onClick={() => onSelect(slotIndex)}>
                <span aria-hidden="true">+</span>
              </Button>;
            })}
            {handle && boundaryAngle !== null && <Button type="button" className="ios-wheel-settings-boundary" data-no-haptic tabIndex={-1} aria-hidden="true"
              style={{
                left: `${100 * handle.x / WHEEL_DIAL_VIEWBOX}%`,
                top: `${100 * handle.y / WHEEL_DIAL_VIEWBOX}%`,
                "--boundary-angle": `${boundaryAngle}deg`,
              } as CSSProperties}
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
    playbackWheel, setPlaybackWheel,
    playbackWheelLandscape, setPlaybackWheelLandscape,
    playbackWheelSplit, setPlaybackWheelSplit,
    playbackWheelTransparency, setPlaybackWheelTransparency,
    playbackWheelHaptics, setPlaybackWheelHaptics,
  } = useStore();
  const [open, setOpen] = useState(false);
  const [orientation, setOrientation] = useState<"portrait" | "landscape">("portrait");
  const [draftPortrait, setDraftPortrait] = useState(playbackWheel);
  const [draftLandscape, setDraftLandscape] = useState(playbackWheelLandscape);
  const [split, setSplit] = useState(playbackWheelSplit);
  const [transparency, setTransparency] = useState(playbackWheelTransparency);
  const [haptics, setHaptics] = useState(playbackWheelHaptics);
  const [index, setIndex] = useState(0);

  // The editor is intentionally live: every draft change goes through the
  // store immediately, and the store's existing persistence effect writes it
  // to localStorage. Closing the sheet no longer discards an unsaved draft.
  useEffect(() => { setPlaybackWheel(draftPortrait); }, [draftPortrait, setPlaybackWheel]);
  useEffect(() => { setPlaybackWheelLandscape(draftLandscape); }, [draftLandscape, setPlaybackWheelLandscape]);
  useEffect(() => { setPlaybackWheelSplit(split); }, [split, setPlaybackWheelSplit]);
  useEffect(() => { setPlaybackWheelTransparency(transparency); }, [setPlaybackWheelTransparency, transparency]);
  useEffect(() => { setPlaybackWheelHaptics(haptics); }, [haptics, setPlaybackWheelHaptics]);

  // 联动时方向选择器隐藏，编辑统一落在竖屏草稿上。
  const draft = !split || orientation === "portrait" ? draftPortrait : draftLandscape;
  const setDraft = (updater: WheelSlot[] | ((previous: WheelSlot[]) => WheelSlot[])) => {
    // 联动时两个方向共用同一份草稿，编辑任意方向都同步到另一方。
    if (!split) {
      setDraftPortrait(typeof updater === "function" ? updater : () => updater);
      setDraftLandscape(typeof updater === "function" ? updater : () => updater);
    } else if (orientation === "portrait") {
      setDraftPortrait(typeof updater === "function" ? updater : () => updater);
    } else {
      setDraftLandscape(typeof updater === "function" ? updater : () => updater);
    }
  };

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
      setDraftPortrait(playbackWheel);
      setDraftLandscape(playbackWheelLandscape);
      setSplit(playbackWheelSplit);
      setTransparency(playbackWheelTransparency);
      setHaptics(playbackWheelHaptics);
      setIndex(0);
      setOrientation("portrait");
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

        {/* 默认横竖屏联动；拆开后才分别编辑两个方向 */}
        <div className="ios-wheel-settings-orientation">
          <div className="ios-wheel-settings-link">
            <span className="flex-1 text-[14px] text-on">{tr("横竖屏分开设置")}</span>
            <Toggle on={split} label={tr("横竖屏分开设置")} onChange={value => {
              setSplit(value);
              // 拆开或合并都以当前竖屏草稿为横屏起点，保证切换瞬间两屏一致。
              setDraftLandscape(draftPortrait);
              setIndex(0);
            }} />
          </div>
          {split && <SegmentedControl aria-label={tr("屏幕方向")} activeIndex={orientation === "portrait" ? 0 : 1}>
            <Button type="button" aria-pressed={orientation === "portrait"} onClick={() => { setOrientation("portrait"); setIndex(0); }}>
              {tr("竖屏配置")}
            </Button>
            <Button type="button" aria-pressed={orientation === "landscape"} onClick={() => { setOrientation("landscape"); setIndex(0); }}>
              {tr("横屏配置")}
            </Button>
          </SegmentedControl>}
        </div>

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
            <div className="ios-wheel-settings-field">
              <div className="ios-settings-slider-heading">{tr("分区 {0}", String(index + 1))}</div>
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
          <Button variant="secondary" disabled={sectors.length < 2} onClick={() => setDraft(resetWheelWidths)}>
            {tr("恢复等分")}
          </Button>
          <Button variant="secondary" onClick={() => {
            setDraft(DEFAULT_WHEEL_SLOTS.map(item => ({ ...item })));
          }}>
            {tr("恢复默认轮盘")}
          </Button>
        </footer>
      </div>
    </Sheet>
  </>;
}
