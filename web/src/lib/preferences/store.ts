/**
 * The preference store: what the user has saved (theme, landing page, filters, sorting), kept in memory,
 * mirrored to a per-user cache in the browser, and synced to the server in the background.
 *
 * - Reads are instant: the cache (keyed by user id, so a shared browser never mixes people up) is loaded
 *   first, then the server's copy replaces it unless a local change is still waiting to be sent.
 * - Writes are debounced and flushed when the tab is hidden. A change that cannot be sent stays in the
 *   cache (also across reloads) and is retried; the UI is never blocked by it. Last write wins per key.
 * - Nothing here knows what a value means: each screen validates what it restores (usePersistedState).
 */
import { create } from "zustand";
import { ApiError } from "@/lib/api/errors";
import { preferencesService, type PreferenceValue } from "@/lib/api/services/preferencesService";

type Pending = "save" | "delete";
type Entries = Record<string, PreferenceValue>;
type PendingMap = Record<string, Pending>;

const DEBOUNCE_MS = 500;
const RETRY_MS = 15_000;
const cacheKey = (userId: number) => `emx_prefs:${userId}`;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;

function isEnvelope(value: unknown): value is PreferenceValue {
  return typeof value === "object" && value !== null && typeof (value as PreferenceValue).v === "number" && "data" in value;
}

function readCache(userId: number): { entries: Entries; pending: PendingMap } {
  const empty = { entries: {}, pending: {} };
  try {
    const raw = localStorage.getItem(cacheKey(userId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as { entries?: Record<string, unknown>; pending?: Record<string, unknown> };
    const entries: Entries = {};
    for (const [key, value] of Object.entries(parsed.entries ?? {})) if (isEnvelope(value)) entries[key] = value;
    const pending: PendingMap = {};
    for (const [key, value] of Object.entries(parsed.pending ?? {})) if (value === "save" || value === "delete") pending[key] = value;
    return { entries, pending };
  } catch {
    return empty;
  }
}

function writeCache(userId: number | null, entries: Entries, pending: PendingMap): void {
  if (userId == null) return;
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify({ entries, pending }));
  } catch {
    /* storage may be unavailable or full: the server copy still works */
  }
}

/** A 4xx other than "sign in again / slow down" means the server will never accept this value: don't retry it. */
function isPermanentFailure(err: unknown): boolean {
  return ApiError.isApiError(err) && err.status >= 400 && err.status < 500 && ![401, 408, 429].includes(err.status);
}

interface PreferenceState {
  /** The signed-in user the entries belong to; null while nobody is bound (login screen, tests). */
  userId: number | null;
  /** The server's copy has been merged in, or could not be fetched (then the cache is all there is). */
  ready: boolean;
  /** The browser already had a cache for this user, so screens can render before the server answers. */
  hasCache: boolean;
  entries: Entries;
  pending: PendingMap;
  bind: (userId: number) => Promise<void>;
  unbind: () => void;
  set: (key: string, value: PreferenceValue) => void;
  remove: (key: string) => void;
  /** Forget everything, on the server first so a failure leaves nothing half-reset. */
  removeAll: () => Promise<void>;
  flush: (options?: { keepalive?: boolean }) => Promise<void>;
}

function clearTimers() {
  if (debounceTimer) clearTimeout(debounceTimer);
  if (retryTimer) clearTimeout(retryTimer);
  debounceTimer = retryTimer = null;
}

export const usePreferenceStore = create<PreferenceState>((set, get) => {
  const persist = () => {
    const { userId, entries, pending } = get();
    writeCache(userId, entries, pending);
  };
  const scheduleFlush = () => {
    if (get().userId == null) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => void get().flush(), DEBOUNCE_MS);
  };

  return {
    userId: null,
    ready: false,
    hasCache: false,
    entries: {},
    pending: {},

    bind: async (userId) => {
      if (get().userId === userId) return;
      clearTimers();
      const cached = readCache(userId);
      set({ userId, ready: false, hasCache: Object.keys(cached.entries).length > 0, entries: cached.entries, pending: cached.pending });
      try {
        const items = await preferencesService.list();
        if (get().userId !== userId) return; // signed out or switched while waiting
        const { pending } = get();
        const entries: Entries = {};
        for (const item of items) if (isEnvelope(item.value) && !pending[item.key]) entries[item.key] = item.value;
        // what is still waiting to be sent is newer than the server's copy
        for (const key of Object.keys(pending)) if (pending[key] === "save" && get().entries[key]) entries[key] = get().entries[key];
        set({ entries, ready: true });
        persist();
        if (Object.keys(get().pending).length > 0) void get().flush();
      } catch {
        if (get().userId !== userId) return;
        set({ ready: true }); // work from the cache; the next change or visit syncs again
        if (Object.keys(get().pending).length > 0) retryTimer = setTimeout(() => void get().flush(), RETRY_MS);
      }
    },

    unbind: () => {
      clearTimers();
      set({ userId: null, ready: false, hasCache: false, entries: {}, pending: {} });
    },

    set: (key, value) => {
      const bound = get().userId != null;
      set({ entries: { ...get().entries, [key]: value }, pending: bound ? { ...get().pending, [key]: "save" } : get().pending });
      persist();
      scheduleFlush();
    },

    remove: (key) => {
      const { [key]: _gone, ...rest } = get().entries;
      const bound = get().userId != null;
      set({ entries: rest, pending: bound ? { ...get().pending, [key]: "delete" } : get().pending });
      persist();
      scheduleFlush();
    },

    removeAll: async () => {
      if (get().userId != null) await preferencesService.resetAll();
      clearTimers();
      set({ entries: {}, pending: {} });
      persist();
    },

    flush: async (options) => {
      const userId = get().userId;
      if (userId == null || flushing) return;
      const keys = Object.keys(get().pending);
      if (keys.length === 0) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (retryTimer) clearTimeout(retryTimer);
      debounceTimer = retryTimer = null;
      flushing = true;
      let failed = false;
      try {
        for (const key of keys) {
          const action = get().pending[key];
          const sent = get().entries[key];
          try {
            if (action === "delete" || !sent) await preferencesService.reset(key, options?.keepalive);
            else await preferencesService.save(key, sent, options?.keepalive);
          } catch (err) {
            if (!isPermanentFailure(err)) {
              failed = true;
              continue;
            }
          }
          if (get().userId !== userId) return;
          // a newer change to the same key while this one was in flight must still be sent
          const unchanged = action === "delete" ? !(key in get().entries) : get().entries[key] === sent;
          if (unchanged) {
            const { [key]: _done, ...rest } = get().pending;
            set({ pending: rest });
          }
        }
      } finally {
        flushing = false;
      }
      persist();
      if (get().userId !== userId) return;
      if (failed) retryTimer = setTimeout(() => void get().flush(), RETRY_MS);
      else if (Object.keys(get().pending).length > 0) scheduleFlush();
    },
  };
});
