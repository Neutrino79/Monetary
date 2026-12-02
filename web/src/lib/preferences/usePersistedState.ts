import { useCallback, useMemo } from "react";
import type { PreferenceValue } from "@/lib/api/services/preferencesService";
import { usePreferenceStore } from "./store";

/**
 * How one screen saves its state. Declare it once at module level (the object must be stable).
 *
 * `parse` receives whatever was stored and returns a valid value, dropping the parts that are no longer
 * valid; it returns null when nothing usable is left. Checks against live data (does this account still
 * exist?) happen later, in the screen, once that data has loaded.
 */
export interface PersistedSpec<T> {
  /** Bump when the stored shape changes; an older version goes through `migrate`, else it is ignored. */
  version: number;
  defaults: T;
  parse: (data: unknown) => T | null;
  migrate?: (data: unknown, fromVersion: number) => unknown;
}

export interface Persisted<T> {
  /** The saved value when there is a valid one, else the defaults. */
  value: T;
  /** A valid saved value exists (so the screen may be showing something the user set earlier). */
  saved: boolean;
}

export function readPersisted<T>(envelope: PreferenceValue | undefined, spec: PersistedSpec<T>): Persisted<T> {
  if (!envelope) return { value: spec.defaults, saved: false };
  try {
    const data = envelope.v === spec.version ? envelope.data : spec.migrate?.(envelope.data, envelope.v);
    const parsed = data === undefined || data === null ? null : spec.parse(data);
    if (parsed !== null) return { value: parsed, saved: true };
  } catch {
    /* a malformed value is treated like none */
  }
  return { value: spec.defaults, saved: false };
}

/** Like useState, but the value is remembered per user and restored next time (see lib/preferences/store.ts). */
export function usePersistedState<T>(key: string, spec: PersistedSpec<T>) {
  const envelope = usePreferenceStore((s) => s.entries[key]);
  const { value, saved } = useMemo(() => readPersisted(envelope, spec), [envelope, spec]);

  const set = useCallback(
    (next: T | ((previous: T) => T)) => {
      const store = usePreferenceStore.getState();
      const current = readPersisted(store.entries[key], spec).value;
      const resolved = typeof next === "function" ? (next as (previous: T) => T)(current) : next;
      if (JSON.stringify(resolved) === JSON.stringify(current) && store.entries[key]) return;
      store.set(key, { v: spec.version, data: resolved });
    },
    [key, spec],
  );

  const reset = useCallback(() => usePreferenceStore.getState().remove(key), [key]);

  return { value, saved, set, reset };
}
