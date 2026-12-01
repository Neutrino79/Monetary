import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Card } from "@/components/ui/primitives";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { FormField, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { useUiStore } from "@/store/uiStore";
import { usePersistedState } from "@/lib/preferences/usePersistedState";
import { usePreferenceStore } from "@/lib/preferences/store";
import { LANDING_KEY, LANDING_OPTIONS, LANDING_SPEC, type Landing } from "@/lib/preferences/navigation";
import { PAGE_SIZES, PAGE_SIZE_SPEC, TRANSACTION_VIEW_KEYS } from "@/components/domain/transactionView";

const SAVED_VIEWS: { label: string; keys: string[] }[] = [
  { label: "Transactions", keys: [TRANSACTION_VIEW_KEYS.transactions] },
  { label: "Income", keys: [TRANSACTION_VIEW_KEYS.income] },
  { label: "Expenses", keys: [TRANSACTION_VIEW_KEYS.expenses] },
  { label: "Transfers", keys: [TRANSACTION_VIEW_KEYS.transfers] },
  { label: "Shared", keys: [TRANSACTION_VIEW_KEYS.shared, "view.sharedPaidBy"] },
  { label: "Reports", keys: ["view.reports"] },
];

/** What the app remembers for this user: where it opens, how long lists are, and each screen's saved view. */
export function PreferencesCard() {
  const toast = useToast();
  const landing = usePersistedState(LANDING_KEY, LANDING_SPEC);
  const pageSize = usePersistedState("ui.pageSize", PAGE_SIZE_SPEC);
  const entries = usePreferenceStore((s) => s.entries);
  const [confirmAll, setConfirmAll] = useState(false);

  const hasAnything = Object.keys(entries).length > 0;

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

  return (
    <Card>
      <div className="mb-1 text-[14.5px] font-semibold">Preferences</div>
      <p className="mb-4 text-[12.8px] text-ink-faint">
        What the app remembers for you: where it opens and how each list was last set up. Search text, forms and passwords are never saved.
      </p>
      <div className="grid grid-cols-2 gap-4 max-[480px]:grid-cols-1">
        <FormField label="Open the app on" hint="Used when you open the app or sign in, not when you follow a link.">
          <Select aria-label="Open the app on" value={landing.value.landing} onChange={(e) => landing.set({ landing: e.target.value as Landing })}>
            {LANDING_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </FormField>
        <FormField label="Rows per page" hint="For the transaction lists.">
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
        </FormField>
      </div>

      <div className="mt-5 text-[13px] font-semibold">Saved list views</div>
      <ul className="mt-1 divide-y divide-line">
        {SAVED_VIEWS.map(({ label, keys }) => {
          const saved = keys.some((k) => entries[k]);
          return (
            <li key={label} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <div className="text-[13.3px]">{label}</div>
                <div className="text-[11.5px] text-ink-faint">{saved ? "Reopens as you left it" : "Nothing saved"}</div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Reset ${label} view`}
                disabled={!saved}
                onClick={() => {
                  keys.forEach((k) => usePreferenceStore.getState().remove(k));
                  toast.show(`${label} view reset.`, { variant: "success" });
                }}
              >
                <RotateCcw size={13} /> Reset
              </Button>
            </li>
          );
        })}
      </ul>

      <div className="mt-4">
        <Button variant="secondary" disabled={!hasAnything} onClick={() => setConfirmAll(true)}>
          Reset all preferences
        </Button>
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
