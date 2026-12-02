import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { usePersistedState, type PersistedSpec } from "./usePersistedState";

/**
 * Where the app opens. The landing choice is a setting (`ui.landing`); "last visited" follows the section
 * the user was last on (`nav.lastVisited`). It applies only when the app is opened at `/` (and right after
 * signing in): a link to a specific page, or a reload of the page you are on, is never redirected.
 */
export const LANDING_KEY = "ui.landing";
export const LAST_VISITED_KEY = "nav.lastVisited";

export type Landing = "dashboard" | "transactions" | "last";
export const LANDING_OPTIONS: { value: Landing; label: string }[] = [
  { value: "dashboard", label: "Dashboard" },
  { value: "transactions", label: "Transactions" },
  { value: "last", label: "Last visited page" },
];

/** The sections "last visited" may return to. Settings, the admin area and anything else are never remembered. */
export const REMEMBERED_PATHS = [
  "/dashboard", "/transactions", "/income", "/expenses", "/transfers", "/shared", "/friends", "/accounts", "/categories", "/reports",
];

export const LANDING_SPEC: PersistedSpec<{ landing: Landing }> = {
  version: 1,
  defaults: { landing: "dashboard" },
  parse: (d) => {
    const landing = (d as { landing?: unknown } | null)?.landing;
    return LANDING_OPTIONS.some((o) => o.value === landing) ? { landing: landing as Landing } : null;
  },
};

export const LAST_VISITED_SPEC: PersistedSpec<{ path: string }> = {
  version: 1,
  defaults: { path: "/dashboard" },
  parse: (d) => {
    const path = (d as { path?: unknown } | null)?.path;
    return typeof path === "string" && REMEMBERED_PATHS.includes(path) ? { path } : null;
  },
};

export function landingPath(landing: Landing, lastVisited: string): string {
  if (landing === "transactions") return "/transactions";
  if (landing === "last" && REMEMBERED_PATHS.includes(lastVisited)) return lastVisited;
  return "/dashboard";
}

/** Remembers the section being viewed (call once, in the app shell). */
export function useRecordLastVisited() {
  const { pathname } = useLocation();
  const { value, set } = usePersistedState(LAST_VISITED_KEY, LAST_VISITED_SPEC);
  const known = value.path;
  useEffect(() => {
    if (REMEMBERED_PATHS.includes(pathname) && pathname !== known) set({ path: pathname });
  }, [pathname, known, set]);
}
