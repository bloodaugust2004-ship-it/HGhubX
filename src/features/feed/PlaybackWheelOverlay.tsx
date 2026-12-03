import type { CSSProperties } from "react";
import { tr } from "../../shared/i18n";
import PlaybackWheelDial, { PlaybackWheelGlyph, wheelActionLabel } from "../playback/PlaybackWheelDial";
import type { WheelDisplay } from "./usePlaybackWheelGesture";

type Props = WheelDisplay & { transparency?: number };

export default function PlaybackWheelOverlay({
  sectors,
  origin,
  side,
  selectedIndex,
  pointerAngle,
  adjustment,
  transparency = 0,
}: Props) {
  if (sectors.length === 0 && !adjustment) return null;

  const position = {
    "--wheel-x": `${origin.x}px`,
    "--wheel-y": `${origin.y}px`,
    "--wheel-glass-opacity": 1 - transparency / 100,
  } as CSSProperties;
  const selected = sectors.find(sector => sector.index === selectedIndex);
  const label = selected ? wheelActionLabel(selected.action) : tr("取消");

  return (
    <div
      className="playback-wheel-overlay"
      style={position}
      data-playback-wheel={adjustment ? "adjust" : "choose"}
      data-side={side}
    >
      <div
        className={`playback-wheel-dial playback-wheel-dial--crescent playback-wheel-dial--${side}`}
        role="status"
        aria-label={label}
      >
        <PlaybackWheelDial
          sectors={sectors}
          selectedIndex={selectedIndex}
          pointerAngle={pointerAngle}
          transparency={transparency}
          side={side}
        />
      </div>

      {adjustment && (
        <div
          className={`playback-wheel-adjustment playback-wheel-adjustment--crescent playback-wheel-adjustment--${side}`}
          role="status"
          aria-label={wheelActionLabel(adjustment.action)}
        >
          <PlaybackWheelGlyph action={adjustment.action} size={19} />
          <strong>{adjustment.value}</strong>
        </div>
      )}
    </div>
  );
}
