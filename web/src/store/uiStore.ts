import { create } from "zustand";
import { usePreferenceStore } from "@/lib/preferences/store";

export type Theme = "light" | "dark";

/**
 * Look and layout. The theme and the sidebar are saved per user (preference keys `ui.theme` and
 * `ui.sidebarCollapsed`, see lib/preferences). The last theme is also kept per *device*, only so the
 * sign-in screen and the first paint match what this browser last showed; once signed in, the user's
 * own saved theme wins.
 */
export const THEME_KEY = "ui.theme";
export const SIDEBAR_KEY = "ui.sidebarCollapsed";
const DEVICE_KEY = "emx_device";
/** The key the theme and sidebar used before preferences moved to the server (one global value per browser). */
export const LEGACY_KEY = "emx_ui";

function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

function readStorage(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function deviceTheme(): Theme {
  const device = readStorage(DEVICE_KEY) as { theme?: unknown } | null;
  if (isTheme(device?.theme)) return device.theme;
  const legacy = readStorage(LEGACY_KEY) as { state?: { theme?: unknown } } | null;
  return isTheme(legacy?.state?.theme) ? legacy.state.theme : "light";
}

function rememberOnDevice(theme: Theme) {
  try {
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ theme }));
  } catch {
    /* storage unavailable: the theme just isn't remembered on the sign-in screen */
  }
}

/** The legacy theme and sidebar values, removed from the browser so they are moved to the server only once. */
export function takeLegacyUiState(): { theme?: Theme; sidebarCollapsed?: boolean } {
  const legacy = readStorage(LEGACY_KEY) as { state?: { theme?: unknown; sidebarCollapsed?: unknown } } | null;
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* ignore */
  }
  const state = legacy?.state;
  return {
    theme: isTheme(state?.theme) ? state.theme : undefined,
    sidebarCollapsed: typeof state?.sidebarCollapsed === "boolean" ? state.sidebarCollapsed : undefined,
  };
}

/** What to do with the saved envelope of `ui.theme` / `ui.sidebarCollapsed`; null when it is missing or invalid. */
export function parseTheme(data: unknown): Theme | null {
  const theme = (data as { theme?: unknown } | null)?.theme;
  return isTheme(theme) ? theme : null;
}
export function parseSidebar(data: unknown): boolean | null {
  const collapsed = (data as { collapsed?: unknown } | null)?.collapsed;
  return typeof collapsed === "boolean" ? collapsed : null;
}

function save(key: string, data: unknown) {
  const preferences = usePreferenceStore.getState();
  if (preferences.userId != null) preferences.set(key, { v: 1, data });
}

interface UiState {
  theme: Theme;
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  toggleSidebarCollapsed: () => void;
  setMobileNavOpen: (open: boolean) => void;
  /** Take a saved value without saving it again. */
  applySaved: (values: { theme?: Theme; sidebarCollapsed?: boolean }) => void;
}

export const useUiStore = create<UiState>()((set, get) => ({
  theme: deviceTheme(),
  sidebarCollapsed: false,
  mobileNavOpen: false,
  setTheme: (theme) => {
    rememberOnDevice(theme);
    set({ theme });
    save(THEME_KEY, { theme });
  },
  toggleTheme: () => get().setTheme(get().theme === "dark" ? "light" : "dark"),
  toggleSidebarCollapsed: () => {
    const collapsed = !get().sidebarCollapsed;
    set({ sidebarCollapsed: collapsed });
    save(SIDEBAR_KEY, { collapsed });
  },
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  applySaved: ({ theme, sidebarCollapsed }) => {
    if (theme !== undefined) {
      rememberOnDevice(theme);
      if (theme !== get().theme) set({ theme });
    }
    if (sidebarCollapsed !== undefined && sidebarCollapsed !== get().sidebarCollapsed) set({ sidebarCollapsed });
  },
}));
