import { useEffect, type ReactNode } from "react";
import { useAuthStore } from "@/store/authStore";
import {
  SIDEBAR_KEY,
  THEME_KEY,
  parseSidebar,
  parseTheme,
  takeLegacyUiState,
  useUiStore,
} from "@/store/uiStore";
import { usePreferenceStore } from "./store";

/**
 * Loads the signed-in user's preferences once and keeps them synced. Mount it inside the signed-in routes:
 * it binds the store to the user, applies the saved theme and sidebar, moves the old browser-wide theme to
 * the user's own settings once, and sends pending changes when the tab is hidden or the network is back.
 */
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const ready = usePreferenceStore((s) => s.ready);
  const hasCache = usePreferenceStore((s) => s.hasCache);
  const theme = usePreferenceStore((s) => s.entries[THEME_KEY]);
  const sidebar = usePreferenceStore((s) => s.entries[SIDEBAR_KEY]);

  useEffect(() => {
    if (userId == null) return;
    void usePreferenceStore.getState().bind(userId);
    return () => usePreferenceStore.getState().unbind();
  }, [userId]);

  useEffect(() => {
    const flush = () => void usePreferenceStore.getState().flush({ keepalive: true });
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("online", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", flush);
    };
  }, []);

  // the first time this user's settings are known: carry over the old browser-wide theme if they have none
  useEffect(() => {
    if (!ready) return;
    const { entries, set } = usePreferenceStore.getState();
    const legacy = takeLegacyUiState();
    if (!entries[THEME_KEY] && legacy.theme) set(THEME_KEY, { v: 1, data: { theme: legacy.theme } });
    if (!entries[SIDEBAR_KEY] && legacy.sidebarCollapsed !== undefined) {
      set(SIDEBAR_KEY, { v: 1, data: { collapsed: legacy.sidebarCollapsed } });
    }
  }, [ready]);

  // whatever is saved (from the cache, the server, or another tab's change) shows in the app
  useEffect(() => {
    const savedTheme = theme && theme.v === 1 ? parseTheme(theme.data) : null;
    const savedSidebar = sidebar && sidebar.v === 1 ? parseSidebar(sidebar.data) : null;
    useUiStore.getState().applySaved({ theme: savedTheme ?? undefined, sidebarCollapsed: savedSidebar ?? undefined });
  }, [theme, sidebar]);

  if (userId != null && !ready && !hasCache) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper">
        <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-line-strong border-t-ink" aria-label="Loading your settings…" />
      </div>
    );
  }
  return <>{children}</>;
}
