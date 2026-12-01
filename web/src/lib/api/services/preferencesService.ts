import { http } from "@/lib/api/http";

/** What the web app stores under a key: its own version plus the data (the server never reads inside). */
export interface PreferenceValue {
  v: number;
  data: unknown;
}

export interface StoredPreference {
  key: string;
  value: PreferenceValue;
  updatedAt: string;
}

export const preferencesService = {
  /** Every saved preference of the signed-in user's ledger. */
  async list(): Promise<StoredPreference[]> {
    const res = await http.get<{ items: StoredPreference[] }>("/preferences");
    return res.items;
  },
  /** Create or replace one preference. */
  async save(key: string, value: PreferenceValue, keepalive = false): Promise<void> {
    await http.put(`/preferences/${key}`, { value }, { keepalive });
  },
  /** Forget one preference (also fine when it was never saved). */
  async reset(key: string, keepalive = false): Promise<void> {
    await http.delete(`/preferences/${key}`, undefined, { keepalive });
  },
  /** Forget every preference. */
  async resetAll(): Promise<void> {
    await http.delete("/preferences");
  },
};
