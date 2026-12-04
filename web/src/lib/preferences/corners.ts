import type { PersistedSpec } from "./usePersistedState";
import { usePersistedState } from "./usePersistedState";

/**
 * The corner styles a user can pick (Settings > Appearance). Each one is a radius scale plus a curve; the
 * CSS for them is the `data-corners` block in styles/index.css (keep the ids in sync). The default is "squircle".
 */
export type CornerStyleId = "round" | "squircle" | "squircle-large" | "soft" | "crisp" | "pill";

export interface CornerStyle {
  id: CornerStyleId;
  name: string;
  description: string;
  /** chip, control, panel, card, sheet, in px: only to draw the preview. */
  radii: [number, number, number, number, number];
  squircle: boolean;
}

export const CORNER_STYLES: CornerStyle[] = [
  { id: "squircle", name: "Smooth", description: "Apple-style continuous curve (default)", radii: [6, 10, 14, 18, 24], squircle: true },
  { id: "squircle-large", name: "Smooth, larger", description: "Rounder, like iOS widgets", radii: [8, 12, 18, 24, 32], squircle: true },
  { id: "pill", name: "Pill controls", description: "Rounded buttons and inputs, smooth cards", radii: [6, 20, 14, 20, 28], squircle: true },
  { id: "round", name: "Classic round", description: "Ordinary circular corners", radii: [6, 10, 14, 18, 24], squircle: false },
  { id: "soft", name: "Soft round", description: "Large circular corners", radii: [8, 12, 18, 24, 32], squircle: false },
  { id: "crisp", name: "Crisp", description: "Small corners, compact and dense", radii: [4, 6, 8, 10, 14], squircle: false },
];

export const DEFAULT_CORNER_STYLE: CornerStyleId = "squircle";
export const CORNERS_KEY = "ui.corners";

export function parseCornerStyle(data: unknown): CornerStyleId | null {
  return CORNER_STYLES.some((c) => c.id === data) ? (data as CornerStyleId) : null;
}

const SPEC: PersistedSpec<CornerStyleId> = { version: 1, defaults: DEFAULT_CORNER_STYLE, parse: parseCornerStyle };

/** The saved corner style (per user) and a setter. Saved as the style id under `ui.corners`. */
export function useCornerStyle() {
  return usePersistedState<CornerStyleId>(CORNERS_KEY, SPEC);
}

/** Puts the style on the page; the returned function undoes it. */
export function applyCornerStyle(id: CornerStyleId): () => void {
  const root = document.documentElement;
  if (id === DEFAULT_CORNER_STYLE) delete root.dataset.corners;
  else root.dataset.corners = id;
  return () => {
    delete root.dataset.corners;
  };
}
