import type { Bill } from "@/types";
import { useFriendBills } from "@/hooks/queries";
import { AmountInput } from "@/components/ui/form";
import { formatCurrency, formatDate } from "@/lib/utils/format";

const cents = (n: number) => Math.round(n * 100);

/**
 * Add-time section of the transaction form: "Connect to something Rahul owes you?". Lists the friend's open bills
 * in the opposite direction; ticking one fills in the most that can be set against the new bill. Entirely
 * optional (nothing ticked = add without connecting) and hidden when there is nothing to connect to.
 * `value` maps an open bill's id to the amount to connect.
 */
export function ConnectOffer({ friendId, friendName, wanted, billAmount, value, onChange }: {
  friendId: number; friendName: string;
  /** The direction of the bills to offer: they owe you (for a bill you owe) or you owe them (for a split). */
  wanted: Bill["direction"];
  /** What the new bill is for this friend. */
  billAmount: number;
  value: Record<number, string>;
  onChange: (next: Record<number, string>) => void;
}) {
  const { data: bills = [] } = useFriendBills(friendId, true);
  const open = bills.filter((b) => b.direction === wanted && b.remaining > 0).sort((a, b) => a.date.localeCompare(b.date) || a.entryId - b.entryId);
  if (open.length === 0 || !(billAmount > 0)) return null;

  const used = Object.values(value).reduce((s, v) => s + cents(Number(v) || 0), 0);
  const budget = Math.max(0, cents(billAmount) - used);

  function toggle(b: Bill) {
    const next = { ...value };
    if (b.entryId in next) delete next[b.entryId];
    else next[b.entryId] = (Math.min(budget, cents(b.remaining)) / 100).toFixed(2);
    onChange(next);
  }

  return (
    <div className="col-span-full rounded-xl border-2 border-accent bg-accent-soft/40 p-3" data-testid="connect-offer">
      <div className="text-[13.5px] font-semibold">
        Connect to something {friendName} {wanted === "they_owe_you" ? "owes you" : "you owe"}?
      </div>
      <p className="mt-0.5 text-[12.5px] text-ink-soft">
        {wanted === "they_owe_you"
          ? `Each bill you pick cancels part of this one, so you only pay ${friendName} the difference.`
          : `This split cancels part of what you owe ${friendName}, so they only pay you the difference.`}{" "}
        No money moves. Leave everything unticked to add without connecting.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {open.map((b) => {
          const ticked = b.entryId in value;
          const blocked = !ticked && budget <= 0;
          return (
            <li key={b.entryId} className="flex flex-wrap items-center gap-x-3 py-0.5">
              <label className={`flex min-h-11 min-w-0 flex-1 basis-44 items-center gap-3 ${blocked ? "opacity-50" : "cursor-pointer"}`}>
                <input type="checkbox" className="h-[18px] w-[18px] shrink-0" checked={ticked} disabled={blocked} onChange={() => toggle(b)} aria-label={`Connect to ${b.description}`} />
                <span className="min-w-0">
                  <span className="block truncate text-[13.3px] font-semibold">{b.description}</span>
                  <span className="block text-[12px] text-ink-faint">{formatDate(b.date)} · {formatCurrency(b.remaining, true)} left</span>
                </span>
              </label>
              {ticked && (
                <div className="w-28 shrink-0">
                  <AmountInput value={value[b.entryId]} onChange={(e) => onChange({ ...value, [b.entryId]: e.target.value })} aria-label={`Amount to connect to ${b.description}`} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
