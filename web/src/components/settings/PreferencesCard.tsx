import { useState } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { Card } from "@/components/ui/primitives";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { useUiStore } from "@/store/uiStore";
import { usePersistedState } from "@/lib/preferences/usePersistedState";
import { usePreferenceStore } from "@/lib/preferences/store";
import { LANDING_KEY, LANDING_OPTIONS, LANDING_SPEC, type Landing } from "@/lib/preferences/navigation";
import { PAGE_SIZES, PAGE_SIZE_SPEC, TRANSACTION_VIEW_KEYS } from "@/components/domain/transactionView";
import { columnsKey } from "@/components/domain/transactionColumns";

/** One row per screen: the keys holding its saved list view and its saved table layout (Reports has no table). */
const SCREENS: { label: string; view: string[]; layout?: string[] }[] = [
  { label: "Transactions", view: [TRANSACTION_VIEW_KEYS.transactions], layout: [columnsKey(TRANSACTION_VIEW_KEYS.transactions)] },
  { label: "Income", view: [TRANSACTION_VIEW_KEYS.income], layout: [columnsKey(TRANSACTION_VIEW_KEYS.income)] },
  { label: "Expenses", view: [TRANSACTION_VIEW_KEYS.expenses], layout: [columnsKey(TRANSACTION_VIEW_KEYS.expenses)] },
  { label: "Transfers", view: [TRANSACTION_VIEW_KEYS.transfers], layout: [columnsKey(TRANSACTION_VIEW_KEYS.transfers)] },
  { label: "Shared", view: [TRANSACTION_VIEW_KEYS.shared, "view.sharedPaidBy"], layout: [columnsKey(TRANSACTION_VIEW_KEYS.shared)] },
  { label: "Reports", view: ["view.reports"] },
];

/** What the app remembers for this user: where it opens, how long lists are, and each screen's saved view. */
export function PreferencesCard() {
  const toast = useToast();
  const landing = usePersistedState(LANDING_KEY, LANDING_SPEC);
  const pageSize = usePersistedState("ui.pageSize", PAGE_SIZE_SPEC);
  const entries = usePreferenceStore((s) => s.entries);
  const [confirmAll, setConfirmAll] = useState(false);

  const hasAnything = Object.keys(entries).length > 0;

  function reset(label: string, keys: string[], noun: string) {
    keys.forEach((k) => usePreferenceStore.getState().remove(k));
    toast.show(`${label} ${noun} reset.`, { variant: "success" });
  }

  async function resetAll() {
    setConfirmAll(false);
    try {
      await usePreferenceStore.getState().removeAll();
      useUiStore.getState().applySaved({ theme: "light", sidebarCollapsed: false }); // back to the defaults, on screen too
      toast.show("All preferences reset.", { variant: "success" });
    } catch (e) {
      toast.show(e instanceof Error ? e.message : "Couldn't reset your preferences.", { variant: "error" });
    }
  }

  const savedCount = SCREENS.reduce((n, r) => n + (r.view.some((k) => entries[k]) ? 1 : 0) + (r.layout?.some((k) => entries[k]) ? 1 : 0), 0);

  return (
    <Card className="p-0">
      <div className="flex items-start gap-3 border-b border-line p-5">
        <span aria-hidden className="mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-[10px] bg-paper-sunken text-ink-soft">
          <SlidersHorizontal size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] font-semibold">Preferences</div>
          <p className="mt-0.5 text-[12.8px] text-ink-faint">What the app remembers for you. Search text, forms and passwords are never saved.</p>
        </div>
        <Button variant="secondary" size="sm" disabled={!hasAnything} onClick={() => setConfirmAll(true)} aria-label="Reset all preferences">
          <RotateCcw size={13} /> Reset all
        </Button>
      </div>

      <div className="divide-y divide-line px-5">
        <SettingRow label="Open the app on" hint="Used when you open the app or sign in, not when you follow a link.">
          <Select aria-label="Open the app on" value={landing.value.landing} onChange={(e) => landing.set({ landing: e.target.value as Landing })}>
            {LANDING_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </SettingRow>
        <SettingRow label="Rows per page" hint="For the transaction lists.">
          <Select
            aria-label="Rows per page"
            value={String(pageSize.saved ? pageSize.value.size : "")}
            onChange={(e) => (e.target.value ? pageSize.set({ size: Number(e.target.value) }) : pageSize.reset())}
          >
            <option value="">Standard</option>
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </Select>
        </SettingRow>
      </div>

      <div className="border-t border-line p-5">
        <div className="flex items-baseline justify-between gap-3">
          <div className="text-[13px] font-semibold">Saved per screen</div>
          <div className="text-[12px] text-ink-faint">{savedCount === 0 ? "Nothing saved yet" : `${savedCount} saved`}</div>
        </div>
        <p className="mt-0.5 text-[12px] text-ink-faint">A view is a list&apos;s filters, sorting and grouping. A layout is its columns, order and widths.</p>
        <div className="mt-3 overflow-hidden rounded-[12px] border border-line">
          <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-2 bg-paper-sunken px-3 py-2 text-[11.5px] font-semibold uppercase tracking-wide text-ink-faint sm:grid-cols-[1fr_8.5rem_8.5rem]">
            <span>Screen</span>
            <span>View</span>
            <span>Layout</span>
          </div>
          <ul className="divide-y divide-line">
            {SCREENS.map((r) => (
              <li key={r.label} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-2 px-3 py-1.5 sm:grid-cols-[1fr_8.5rem_8.5rem]">
                <span className="min-w-0 truncate text-[13.3px]">{r.label}</span>
                <SavedChip label={`Reset ${r.label} view`} saved={r.view.some((k) => entries[k])} onReset={() => reset(r.label, r.view, "view")} />
                {r.layout ? (
                  <SavedChip label={`Reset ${r.label} layout`} saved={r.layout.some((k) => entries[k])} onReset={() => reset(r.label, r.layout!, "layout")} />
                ) : (
                  <span aria-hidden className="px-2 text-[12px] text-ink-faint">—</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title="Reset all preferences?"
        message="Theme, landing page and every saved list view go back to their defaults. Your transactions are not touched."
        confirmLabel="Reset all"
        onConfirm={() => void resetAll()}
      />
    </Card>
  );
}

/** A setting: what it is on the left, its control on the right (stacked on a phone). */
function SettingRow({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <div className="text-[13.3px] font-medium">{label}</div>
        <div className="text-[12px] text-ink-faint">{hint}</div>
      </div>
      <div className="sm:w-52 sm:flex-none">{children}</div>
    </div>
  );
}

/** "Saved" with a small reset button, or a quiet "Default" when nothing is saved. */
function SavedChip({ label, saved, onReset }: { label: string; saved: boolean; onReset: () => void }) {
  if (!saved) {
    return (
      <span className="inline-flex h-7 items-center gap-1.5 px-2 text-[12px] text-ink-faint">
        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-line-strong" /> Default
        <button type="button" aria-label={label} disabled className="sr-only" />
      </span>
    );
  }
  return (
    <span className="inline-flex h-7 items-center gap-1 justify-self-start rounded-full bg-accent-soft pl-2.5 pr-1 text-[12px] font-medium text-accent">
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-accent" /> Saved
      <button type="button" aria-label={label} title="Reset" onClick={onReset} className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring">
        <RotateCcw size={11} aria-hidden />
      </button>
    </span>
  );
}
