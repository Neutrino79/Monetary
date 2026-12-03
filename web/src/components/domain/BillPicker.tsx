import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Bill, Friend } from "@/types";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Dialog";
import { Checkbox } from "@/components/ui/Checkbox";
import { Input } from "@/components/ui/form";
import { cn } from "@/lib/utils/cn";
import { formatCurrency, formatDate } from "@/lib/utils/format";

type Filter = "all" | "they_owe_you" | "you_owe_them";

/** Where a bill was paid from, as one short label: the account for a split, the friend for their expense. */
export function PaidFrom({ bill, friend, className }: { bill: Bill; friend: string; className?: string }) {
  const you = bill.direction === "they_owe_you";
  const label = you ? (bill.paidFromAccountName ?? "Your account") : `${friend} paid`;
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-paper-sunken px-2 py-0.5 text-caption text-ink-soft", className)} title={you ? `You paid this from ${label}` : `${friend} paid this bill`}>
      <i className={cn("inline-block h-2 w-2 shrink-0 rounded-full", you ? "bg-info" : "bg-negative")} />
      <span className="truncate">{label}</span>
    </span>
  );
}

/**
 * "Choose bills": the long list lives in this popup so the screen behind it never has to scroll. Search, filter by
 * direction, "select all" per side and a quick pick (oldest bills until an amount). Nothing is applied until
 * "Add"; the caller then edits amounts on its own screen. `only` limits the list to one direction.
 */
export function BillPicker({ open, onOpenChange, friend, bills, selected, only, onAdd, title = "Choose bills", subtitle = "Tick every bill you want to clear. You can change the amounts after." }: {
  open: boolean; onOpenChange: (o: boolean) => void; friend: Friend;
  /** Bills that can be picked (open ones), any order. */
  bills: Bill[];
  /** Ids already chosen on the caller's screen. */
  selected: number[];
  only?: Bill["direction"];
  onAdd: (ids: number[]) => void;
  title?: string; subtitle?: string;
}) {
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    if (!open) return;
    setTicked(new Set(selected));
    setQuery("");
    setFilter(only ?? "all");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const ordered = useMemo(
    () => bills.filter((b) => b.remaining > 0 && (!only || b.direction === only)).sort((a, b) => a.date.localeCompare(b.date) || a.entryId - b.entryId),
    [bills, only],
  );
  const q = query.trim().toLowerCase();
  const visible = ordered.filter((b) => (filter === "all" || b.direction === filter) && (!q || b.description.toLowerCase().includes(q)));
  const sections = (["they_owe_you", "you_owe_them"] as const)
    .map((d) => ({ dir: d, list: visible.filter((b) => b.direction === d) }))
    .filter((s) => s.list.length > 0);

  const picked = ordered.filter((b) => ticked.has(b.entryId));
  const sum = (d: Bill["direction"]) => picked.filter((b) => b.direction === d).reduce((s, b) => s + b.remaining, 0);

  function toggle(id: number) {
    setTicked((t) => {
      const next = new Set(t);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSide(list: Bill[]) {
    setTicked((t) => {
      const next = new Set(t);
      const all = list.every((b) => next.has(b.entryId));
      list.forEach((b) => (all ? next.delete(b.entryId) : next.add(b.entryId)));
      return next;
    });
  }

  const count = ticked.size;
  const filters: { value: Filter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "they_owe_you", label: "Owed to you" },
    { value: "you_owe_them", label: "You owe" },
  ];

  return (
    <Modal
      nested
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      subtitle={subtitle}
      size="lg"
      fullOnMobile
      footer={
        <>
          <div className="mr-auto min-w-0 self-center text-caption text-ink-soft" aria-live="polite">
            <b className="text-ink">{count} selected</b>
            {sum("they_owe_you") > 0 && <> · <span className="ledger-figure">{formatCurrency(sum("they_owe_you"), true)}</span> owed to you</>}
            {sum("you_owe_them") > 0 && <> · <span className="ledger-figure">{formatCurrency(sum("you_owe_them"), true)}</span> you owe</>}
          </div>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabledReason={count === 0 && selected.length === 0 ? "Tick at least one bill." : null} onClick={() => { onAdd(ordered.filter((b) => ticked.has(b.entryId)).map((b) => b.entryId)); onOpenChange(false); }}>
            {count === 0 ? "Done" : `Add ${count} bill${count === 1 ? "" : "s"}`}
          </Button>
        </>
      }
    >
      <div className="-m-5 flex flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
          <label className="relative min-w-0 flex-1 basis-48">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search bills"
              aria-label="Search bills"
              className="pl-9"
            />
          </label>
          {!only && (
            <div className="flex gap-1.5" role="group" aria-label="Show">
              {filters.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={cn("min-h-11 rounded-full border px-3.5 text-caption font-medium", filter === f.value ? "border-ink bg-ink text-paper dark:border-accent dark:bg-accent dark:text-accent-ink" : "border-line bg-paper-sunken text-ink-soft")}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {sections.length === 0 ? (
          <p className="px-5 py-8 text-center text-callout text-ink-faint">{ordered.length === 0 ? "No open bills." : "No bills match."}</p>
        ) : (
          sections.map(({ dir, list }) => {
            const allTicked = list.every((b) => ticked.has(b.entryId));
            const tone = dir === "they_owe_you" ? "text-info bg-info-soft" : "text-negative bg-negative-soft";
            return (
              <section key={dir} aria-label={dir === "they_owe_you" ? `${friend.name} owes you` : `You owe ${friend.name}`}>
                <div className={cn("flex items-center justify-between gap-3 border-b border-line px-5 py-1.5", tone)}>
                  <span className="text-micro font-bold uppercase tracking-wide">{dir === "they_owe_you" ? `${friend.name} owes you` : `You owe ${friend.name}`}</span>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-caption text-ink-soft">
                    <Checkbox checked={allTicked} indeterminate={!allTicked && list.some((b) => ticked.has(b.entryId))} onChange={() => toggleSide(list)} aria-label={`Select all ${dir === "they_owe_you" ? "owed to you" : "you owe"}`} />
                    Select all
                  </label>
                </div>
                <ul>
                  {list.map((b) => (
                    <li key={b.entryId} className={cn("border-b border-line", ticked.has(b.entryId) && "bg-paper-sunken")}>
                      <label className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2">
                        <Checkbox checked={ticked.has(b.entryId)} onChange={() => toggle(b.entryId)} aria-label={`Choose ${b.description}`} />
                        <span className="min-w-[9rem] flex-1">
                          <span className="block truncate text-callout font-semibold">{b.description}</span>
                          <span className="block text-caption text-ink-faint">
                            {formatDate(b.date)}{b.paid + b.matched > 0 ? ` · ${formatCurrency(b.amount, true)} total` : ""}
                          </span>
                        </span>
                        <PaidFrom bill={b} friend={friend.name} className="max-sm:order-last max-sm:ml-8" />
                        <span className="ledger-figure w-24 shrink-0 text-right text-callout">{formatCurrency(b.remaining, true)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </Modal>
  );
}
