import type { CSSProperties } from "react";
import { tr } from "../../shared/i18n";
import PlaybackWheelDial, { PlaybackWheelGlyph, wheelActionLabel } from "../playback/PlaybackWheelDial";
import type { WheelDisplay } from "./usePlaybackWheelGesture";

type Props = WheelDisplay & { transparency?: number };

export default function PlaybackWheelOverlay({ sectors, origin, selectedIndex, pointerAngle, adjustment, transparency = 0 }: Props) {
  if (sectors.length === 0 && !adjustment) return null;

  const position = {
    "--wheel-x": `${origin.x}px`,
    "--wheel-y": `${origin.y}px`,
    "--wheel-glass-opacity": 1 - transparency / 100,
  } as CSSProperties;
  const selected = sectors.find(sector => sector.index === selectedIndex);
  const label = selected ? wheelActionLabel(selected.action) : tr("取消");

  return <div className="playback-wheel-overlay" style={position} data-playback-wheel={adjustment ? "adjust" : "choose"}>
    {adjustment ? (
      <div className="playback-wheel-adjustment" role="status" aria-label={wheelActionLabel(adjustment.action)}>
        <PlaybackWheelGlyph action={adjustment.action} size={19} />
        <strong>{adjustment.value}</strong>
      </div>
    ) : (
      <div className="playback-wheel-dial" role="status" aria-label={label}>
        <PlaybackWheelDial sectors={sectors} selectedIndex={selectedIndex} pointerAngle={pointerAngle} transparency={transparency} />
      </div>
    )}
  </div>;
}
