import type { CSSProperties } from "react";
import { tr } from "../../shared/i18n";
import PlaybackWheelDial, { PlaybackWheelGlyph, wheelActionLabel } from "../playback/PlaybackWheelDial";
import type { WheelDisplay } from "./usePlaybackWheelGesture";

type Props = WheelDisplay & { transparency?: number };

export default function PlaybackWheelOverlay({
  sectors,
  dialCenter,
  wheelSize,
  safeInsets,
  stageSize,
  selectedIndex,
  pointerAngle,
  pointerProgress,
  adjustment,
  transparency = 0,
}: Props) {
  if (sectors.length === 0 && !adjustment) return null;

  const wheelHalf = wheelSize / 2;
  const placeBelow = dialCenter.y - wheelHalf - 22 < safeInsets.top + 52;
  const minPillX = safeInsets.left + 96;
  const maxPillX = stageSize.width - safeInsets.right - 96;
  const pillX = minPillX <= maxPillX
    ? Math.max(minPillX, Math.min(maxPillX, dialCenter.x))
    : (safeInsets.left + stageSize.width - safeInsets.right) / 2;
  const rawPillY = placeBelow ? dialCenter.y + wheelHalf + 22 : dialCenter.y - wheelHalf - 22;
  const minPillY = safeInsets.top + 32;
  const maxPillY = stageSize.height - safeInsets.bottom - 32;
  const pillY = minPillY <= maxPillY
    ? Math.max(minPillY, Math.min(maxPillY, rawPillY))
    : (safeInsets.top + stageSize.height - safeInsets.bottom) / 2;

  const position = {
    ...(stageSize.width > 0 && stageSize.height > 0
      ? { width: `${stageSize.width}px`, height: `${stageSize.height}px`, right: "auto", bottom: "auto" }
      : {}),
    "--wheel-x": `${dialCenter.x}px`,
    "--wheel-y": `${dialCenter.y}px`,
    "--wheel-size": `${wheelSize}px`,
    "--wheel-safe-top": `${safeInsets.top}px`,
    "--wheel-safe-right": `${safeInsets.right}px`,
    "--wheel-safe-bottom": `${safeInsets.bottom}px`,
    "--wheel-safe-left": `${safeInsets.left}px`,
    "--wheel-pill-x": `${pillX}px`,
    "--wheel-pill-y": `${pillY}px`,
    "--wheel-glass-opacity": Math.max(0, 1 - transparency / 100),
  } as CSSProperties;

  const selected = sectors.find(sector => sector.index === selectedIndex);
  const label = selected ? wheelActionLabel(selected.action) : tr("取消");

  return (
    <div
      className="playback-wheel-overlay"
      style={position}
      data-playback-wheel={adjustment ? "adjust" : "choose"}
    >
      {/* 进入二级调节区后隐藏主圆盘面板，避免阻挡画面并防止拉回圆盘 */}
      {!adjustment && sectors.length > 0 && (
        <div className="playback-wheel-dial" role="status" aria-label={label}>
          <span className="sr-only">{label}</span>
          <PlaybackWheelDial
            sectors={sectors}
            selectedIndex={selectedIndex}
            pointerAngle={pointerAngle}
            pointerProgress={pointerProgress}
            transparency={transparency}
          />
        </div>
      )}

      {adjustment && (
        <div
          className="playback-wheel-adjustment"
          role="status"
          aria-label={wheelActionLabel(adjustment.action)}
          data-armed={adjustment.armed}
          data-pill-placement={placeBelow ? "below" : "above"}
        >
          <span className="sr-only">{wheelActionLabel(adjustment.action)}</span>
          <PlaybackWheelGlyph action={adjustment.action} size={20} />
          <strong aria-hidden="true">{adjustment.value}</strong>
          {!adjustment.armed && (
            <span className="playback-wheel-deadzone-hint" aria-hidden="true">{tr("滑动调节")}</span>
          )}
        </div>
      )}
    </div>
  );
}
