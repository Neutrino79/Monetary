import { useState } from "react";
import { X } from "lucide-react";
import type { Bill, Friend } from "@/types";
import { useFriendBills } from "@/hooks/queries";
import { Button } from "@/components/ui/Button";
import { AmountInput } from "@/components/ui/form";
import { BillPicker } from "@/components/domain/BillPicker";
import { formatCurrency } from "@/lib/utils/format";

const cents = (n: number) => Math.round(n * 100);

/** Total connected in one offer, in major units (what the form checks against the new bill). */
export const connectedTotal = (value: Record<number, string>) => Object.values(value).reduce((s, v) => s + cents(Number(v) || 0), 0) / 100;

/**
 * Add-time card of the transaction form: "Net this against something Rahul owes you?". One short card with a
 * "Choose bills" button that opens the shared bill popup (only the friend's open bills the other way); what is
 * chosen shows as small tags with an editable amount. Entirely optional, and hidden when there is nothing to
 * connect to. `value` maps an open bill's id to the amount to connect.
 */
export function ConnectOffer({ friend, wanted, billAmount, value, onChange }: {
  friend: Friend;
  /** The direction of the bills to offer: they owe you (for a bill you owe) or you owe them (for a split). */
  wanted: Bill["direction"];
  /** What the new bill is for this friend. */
  billAmount: number;
  value: Record<number, string>;
  onChange: (next: Record<number, string>) => void;
}) {
  const { data: bills = [] } = useFriendBills(friend.id, true);
  const [open, setOpen] = useState(false);
  const offered = bills.filter((b) => b.direction === wanted && b.remaining > 0).sort((a, b) => a.date.localeCompare(b.date) || a.entryId - b.entryId);
  if (offered.length === 0) return null;

  const total = cents(connectedTotal(value));
  const over = total > cents(billAmount);
  const chosen = offered.filter((b) => b.entryId in value);
  const owed = offered.reduce((s, b) => s + b.remaining, 0);
  const left = Math.max(0, cents(billAmount) - total) / 100;
  const money = (n: number) => formatCurrency(n, true);

  function add(ids: number[]) {
    const next: Record<number, string> = {};
    let budget = cents(billAmount);
    for (const id of ids) {
      const b = offered.find((x) => x.entryId === id);
      if (!b) continue;
      const kept = value[id] != null ? cents(Number(value[id]) || 0) : Math.min(budget, cents(b.remaining));
      if (kept <= 0) continue;
      next[id] = (kept / 100).toFixed(2);
      budget -= kept;
    }
    onChange(next);
  }

  return (
    <div className="col-span-full overflow-hidden rounded-panel border border-line bg-paper-raised" data-testid="connect-offer">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-info-soft px-4 py-3">
        <div className="min-w-0 flex-1 basis-64">
          <div className="text-body font-semibold">
            Net this against something {friend.name} {wanted === "they_owe_you" ? "owes you" : "you owe"}?
          </div>
          <p className="mt-0.5 text-caption text-ink-soft">
            Optional. No money moves; {wanted === "they_owe_you" ? `you just pay ${friend.name} less later` : `${friend.name} just pays you less later`}. {friend.name} {wanted === "they_owe_you" ? "owes you" : "is owed"} {money(owed)} across {offered.length} bill{offered.length === 1 ? "" : "s"}.
          </p>
        </div>
        <Button size="sm" variant="secondary" className="min-h-11 bg-paper-raised" disabledReason={!(billAmount > 0) ? "Enter the amount first." : null} onClick={() => setOpen(true)}>
          Choose bills
        </Button>
      </div>
      {chosen.length > 0 && (
        <div className="border-t border-line">
          <ul className="divide-y divide-line">
            {chosen.map((b) => (
              <li key={b.entryId} className="flex items-center gap-2 px-4 py-1">
                <span className="min-w-0 flex-1 truncate text-callout font-medium">{b.description}</span>
                <span className="w-28 shrink-0">
                  <AmountInput
                    value={value[b.entryId]}
                    onChange={(e) => onChange({ ...value, [b.entryId]: e.target.value })}
                    aria-label={`Amount to connect to ${b.description}`}
                    aria-invalid={cents(Number(value[b.entryId])) > cents(b.remaining) || !(Number(value[b.entryId]) > 0)}
                  />
                </span>
                <Button size="sm" variant="ghost" className="min-h-11 min-w-11" aria-label={`Remove ${b.description}`} onClick={() => { const next = { ...value }; delete next[b.entryId]; onChange(next); }}>
                  <X size={14} aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          <p className={`border-t border-line bg-paper-sunken px-4 py-2 text-caption ${over ? "text-danger" : "text-ink-soft"}`} role={over ? "alert" : undefined}>
            {over
              ? `That is more than this bill (${money(billAmount)}).`
              : wanted === "they_owe_you"
                ? <>After this, you will owe {friend.name} <b className="ledger-figure text-ink">{money(left)}</b> on this bill</>
                : <>After this, {friend.name} will owe you <b className="ledger-figure text-ink">{money(left)}</b> on this split</>}
          </p>
        </div>
      )}
      <BillPicker
        open={open}
        onOpenChange={setOpen}
        friend={friend}
        bills={offered}
        selected={chosen.map((b) => b.entryId)}
        only={wanted}
        title={`Choose bills to net against`}
        subtitle={`Bills ${friend.name} ${wanted === "they_owe_you" ? "owes you" : "you owe"}. You can change the amounts after.`}
        onAdd={add}
      />
    </div>
  );
}
