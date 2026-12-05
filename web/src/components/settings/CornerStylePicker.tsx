import type { CSSProperties } from "react";
import { CORNER_STYLES, useCornerStyle, type CornerStyle } from "@/lib/preferences/corners";
import { cn } from "@/lib/utils/cn";

/** A small drawing of a card holding a button and a field, using the style's own radii (not the live ones). */
function Preview({ style }: { style: CornerStyle }) {
  const [, control, , card] = style.radii;
  const shape: CSSProperties = { cornerShape: style.squircle ? "squircle" : "round" } as CSSProperties;
  return (
    <div aria-hidden className="flex h-[68px] flex-col justify-center gap-1.5 border border-line bg-paper-sunken p-2.5" style={{ borderRadius: card, ...shape }}>
      <div className="h-3 bg-line-strong" style={{ borderRadius: Math.min(control, 6), ...shape, width: "55%" }} />
      <div className="flex gap-1.5">
        <div className="h-5 flex-1 border border-line-strong bg-paper-raised" style={{ borderRadius: Math.min(control, 10), ...shape }} />
        <div className="h-5 w-9 bg-accent" style={{ borderRadius: Math.min(control, 10), ...shape }} />
      </div>
    </div>
  );
}

/** Settings > Appearance: one choice that changes the corners of every card, button, input, popover and dialog. */
export function CornerStylePicker() {
  const { value, set } = useCornerStyle();
  return (
    <div>
      <div className="text-callout font-semibold">Corners</div>
      <p className="mt-0.5 text-caption text-ink-faint">Applies to every card, button, input, menu and dialog. The smooth curve needs Chrome or Edge; other browsers show it as round.</p>
      <div role="radiogroup" aria-label="Corner style" className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {CORNER_STYLES.map((style) => {
          const selected = style.id === value;
          return (
            <button
              key={style.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => set(style.id)}
              className={cn(
                "flex flex-col gap-2 rounded-panel border p-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                selected ? "border-accent bg-accent-soft" : "border-line hover:bg-paper-sunken",
              )}
            >
              <Preview style={style} />
              <span className="px-0.5">
                <span className="block text-callout font-semibold">{style.name}</span>
                <span className="block text-micro text-ink-faint">{style.description}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
