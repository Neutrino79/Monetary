import { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import type { Bill, Friend } from "@/types";
import type { SettlementPlanInput } from "@/types/api";
import { useAccounts, useFriendBills, usePlanSettlement, useUnassignedPayments } from "@/hooks/queries";
import { useSettleFriend } from "@/hooks/mutations";
import { ApiError } from "@/lib/api/errors";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Dialog";
import { Select, AmountInput, Textarea, FormField } from "@/components/ui/form";
import { DatePicker } from "@/components/ui/DatePicker";
import { LinkPaymentsDialog } from "@/components/domain/LinkPaymentsDialog";
import { PairBoard, type BoardPair } from "@/components/domain/PairBoard";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { today } from "@/lib/utils/clock";
import { useFormErrors } from "@/lib/hooks/useFormErrors";

type Pair = { owedToMeId: number; owedByMeId: number; amount: number };

const cents = (n: number) => Math.round(n * 100);
const fromCents = (c: number) => (c / 100).toFixed(2);

/**
 * Settle up with a friend, "together": tick every bill you want to clear, whichever way it goes. Bills you owe
 * are set against bills they owe (oldest first, always shown, editable with "Edit pairs"), so only the
 * difference is paid. The server works out the pairs and the net (`/settlements/plan`); this form only shows
 * it and sends it back, creating the connections and the payment in one step. `billId` pre-ticks one bill.
 */
export function SettleForm({ friend, open, onOpenChange, billId }: { friend: Friend | null; open: boolean; onOpenChange: (o: boolean) => void; billId?: number }) {
  const { data: accounts = [] } = useAccounts();
  const { data: allBills = [], isLoading } = useFriendBills(open ? friend?.id : undefined, true);
  const { data: unassigned = [] } = useUnassignedPayments(open ? friend?.id : undefined);
  const settle = useSettleFriend();
  const toast = useToast();
  const [picked, setPicked] = useState<Record<number, string>>({});
  /** Pairs the user chose by hand; null means "oldest first" as the server works it out. */
  const [custom, setCustom] = useState<Pair[] | null>(null);
  const [editPairs, setEditPairs] = useState(false);
  const [accountId, setAccountId] = useState<number | "">("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const { errors, setErrors } = useFormErrors({ account: accountId, amount: picked, "*": [accountId, picked, date] });

  const firstAccountId = accounts.find((a) => a.isActive && a.accountType !== "LIABILITY")?.id ?? "";
  const bills = useMemo(
    () => allBills.filter((b) => b.remaining > 0).sort((a, b) => a.date.localeCompare(b.date) || a.entryId - b.entryId),
    [allBills],
  );
  const theirs = bills.filter((b) => b.direction === "they_owe_you");
  const yours = bills.filter((b) => b.direction === "you_owe_them");
  const byId = new Map(bills.map((b) => [b.entryId, b]));

  // Reset when opened.
  useEffect(() => {
    if (!open) return;
    setAccountId(firstAccountId);
    setDate(today());
    setNote("");
    setCustom(null);
    setEditPairs(false);
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, friend?.id, firstAccountId]);

  // Pre-tick the chosen bill once the bills are in.
  useEffect(() => {
    if (!open || isLoading) return;
    const target = billId != null ? bills.find((b) => b.entryId === billId) : undefined;
    setPicked(target ? { [target.entryId]: fromCents(cents(target.remaining)) } : {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isLoading, friend?.id, billId, allBills.length]);

  const items = bills
    .filter((b) => b.entryId in picked)
    .map((b) => ({ bill: b, amount: Number(picked[b.entryId]) }));
  const valid = items.length > 0 && items.every(({ bill, amount }) => amount > 0 && cents(amount) <= cents(bill.remaining));
  const planInput: SettlementPlanInput | null = open && friend && valid
    ? { friendId: friend.id, items: items.map(({ bill, amount }) => ({ billId: bill.entryId, amount })), pairs: custom ?? undefined }
    : null;
  const planQuery = usePlanSettlement(planInput);
  const plan = planInput ? planQuery.data : undefined;
  const planError = planInput && planQuery.isError ? (planQuery.error instanceof Error ? planQuery.error.message : "Could not work this out.") : null;
  const settled = plan != null && !planQuery.isPlaceholderData && !planQuery.isFetching && !planError;

  if (!friend) return null;

  const pairs: Pair[] = custom ?? plan?.pairs ?? [];
  const pickedAmount = (id: number) => cents(Number(picked[id]) || 0);
  const used = (id: number) => pairs.reduce((sum, p) => sum + (p.owedToMeId === id || p.owedByMeId === id ? cents(p.amount) : 0), 0);
  const freeOf = (b: Bill) => Math.max(0, pickedAmount(b.entryId) - used(b.entryId)) / 100;

  function toggle(b: Bill) {
    setCustom(null);
    setPicked((p) => {
      const next = { ...p };
      if (b.entryId in next) delete next[b.entryId];
      else next[b.entryId] = fromCents(cents(b.remaining));
      return next;
    });
  }

  const boardBill = (b: Bill) => ({ id: b.entryId, description: b.description, date: b.date, capacity: freeOf(b) });
  const boardPairs: BoardPair[] = pairs.map((p, i) => ({ key: `${p.owedToMeId}-${p.owedByMeId}-${i}`, ...p }));
  const tickedTheirs = items.filter((i) => i.bill.direction === "they_owe_you").map((i) => i.bill);
  const tickedYours = items.filter((i) => i.bill.direction === "you_owe_them").map((i) => i.bill);
  const bothWays = tickedTheirs.length > 0 && tickedYours.length > 0;

  const name = (id: number) => byId.get(id)?.description ?? "bill";
  const money = (n: number) => formatCurrency(n, true);

  async function submit() {
    if (!plan) return;
    if (accountId === "") return setErrors({ account: "Select an account." });
    setSaving(true);
    try {
      await settle.mutateAsync({
        friendId: friend!.id, accountId, allocations: plan.allocations, matches: plan.pairs, note: note.trim() || null, date,
      });
      toast.show(plan.amount > 0 ? "Payment recorded." : "Bills connected.", { variant: "success" });
      onOpenChange(false);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Something went wrong.";
      if (ApiError.isApiError(e) && e.status < 500 && e.status !== 0) setErrors({ amount: message });
      toast.show(message, { variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  const blocked = unassigned.length > 0;
  const receive = plan?.direction === "receive";
  const connectOnly = plan?.direction === "none";
  const label = !plan ? "Record payment" : connectOnly ? "Connect bills" : `Record ${money(plan.amount)}`;

  const group = (title: string, list: Bill[], tone: "warn" | "accent") =>
    list.length === 0 ? null : (
      <div className="overflow-hidden rounded-xl border border-line">
        <div className={`flex justify-between gap-3 px-4 py-2.5 text-[11.5px] font-bold uppercase tracking-wide ${tone === "warn" ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent"}`}>
          <span>{title}</span>
          <span className="ledger-figure normal-case tracking-normal text-ink">{money(list.reduce((s, b) => s + b.remaining, 0))} open</span>
        </div>
        <ul className="divide-y divide-line">
          {list.map((b) => {
            const ticked = b.entryId in picked;
            return (
              <li key={b.entryId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5">
                <label className="flex min-h-11 min-w-0 flex-1 basis-48 cursor-pointer items-center gap-3">
                  <input type="checkbox" className="h-[18px] w-[18px] shrink-0" checked={ticked} onChange={() => toggle(b)} aria-label={`Settle ${b.description}`} />
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-semibold">{b.description}</span>
                    <span className="block text-[12px] text-ink-faint">
                      {formatDate(b.date)}{b.direction === "you_owe_them" ? " · they paid" : ""}
                      {b.paid + b.matched > 0 ? ` · ${money(b.remaining)} left of ${money(b.amount)}` : ""}
                    </span>
                  </span>
                </label>
                {ticked ? (
                  <div className="w-28 shrink-0">
                    <AmountInput
                      value={picked[b.entryId]}
                      onChange={(e) => { setCustom(null); setPicked((p) => ({ ...p, [b.entryId]: e.target.value })); }}
                      aria-label={`Amount for ${b.description}`}
                    />
                  </div>
                ) : (
                  <span className="ledger-figure shrink-0 text-[13.5px] font-bold text-ink-soft">{money(b.remaining)}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title={`Settle up with ${friend.name}`}
        subtitle={isLoading ? undefined : bills.length === 0 ? "Nothing left to settle" : "Tick what you are clearing today, whichever way it goes"}
        size="lg"
        fullOnMobile
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={saving || blocked || !settled}>
              {saving ? "Recording…" : label}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {blocked && (
            <div role="alert" className="rounded-xl border border-warn/40 bg-warn/10 p-3 text-[13px]">
              {friend.name} has {unassigned.length} earlier payment{unassigned.length === 1 ? "" : "s"} not tied to a bill yet. Link {unassigned.length === 1 ? "it" : "them"} first so each bill shows what is really left.
              <div className="mt-2">
                <Button size="sm" variant="secondary" onClick={() => setLinkOpen(true)}>
                  Link payments
                </Button>
              </div>
            </div>
          )}

          {isLoading ? (
            <p className="text-[13px] text-ink-faint">Loading bills…</p>
          ) : bills.length === 0 ? (
            <p className="text-[13px] text-ink-faint">No open bills.</p>
          ) : (
            <FormField label="Bills" error={errors.amount} hint="Bills in opposite directions are set against each other, so only the difference is paid.">
              <div className="flex flex-col gap-3">
                {group(`${friend.name} owes you`, theirs, "accent")}
                {group(`You owe ${friend.name}`, yours, "warn")}
              </div>
            </FormField>
          )}

          {plan && (
            <div className="rounded-2xl bg-ink px-5 py-4 text-paper" aria-live="polite">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <div className="text-[13px] opacity-80">{connectOnly ? "Nothing to pay" : receive ? `${friend.name} pays you` : `You pay ${friend.name}`}</div>
                  <div className="ledger-figure text-[30px] font-bold leading-tight">{money(plan.amount)}</div>
                </div>
                {bothWays && (
                  <div className="ledger-figure text-right text-[13px] leading-relaxed opacity-90">
                    {money(plan.owedToMe)} {friend.name} owes
                    <br />− {money(plan.owedByMe)} you owe
                    <br />
                    <b>= {money(Math.abs(plan.owedToMe - plan.owedByMe))} {plan.owedToMe >= plan.owedByMe ? "to receive" : "to pay"}</b>
                  </div>
                )}
              </div>
            </div>
          )}
          {planError && <p role="alert" className="rounded-xl bg-danger-soft p-3 text-[13px] text-danger">{planError}</p>}

          {plan && (pairs.length > 0 || bothWays) && (
            <div className="rounded-xl border border-line p-3">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-paper-sunken" aria-hidden="true">
                  <ArrowLeftRight size={15} />
                </span>
                <p className="min-w-0 flex-1 text-[13.5px] leading-relaxed">
                  {pairs.length > 0 && (
                    <>
                      <b>
                        {pairs.map((p) => `${name(p.owedByMeId)} ${money(p.amount)} is set against ${name(p.owedToMeId)} ${money(p.amount)}`).join("; ")}
                      </b>{" "}
                      (oldest first unless you change it), so no separate payment is needed for that part.{" "}
                    </>
                  )}
                  {plan.allocations.length > 0 && (
                    <>
                      The {money(plan.amount)} then pays {plan.allocations.map((a) => `${name(a.billId)} ${money(a.amount)}`).join(" and ")}.
                    </>
                  )}
                </p>
                {bothWays && (
                  <Button size="sm" variant="ghost" className="min-h-11 shrink-0" onClick={() => setEditPairs((v) => !v)} aria-expanded={editPairs}>
                    {editPairs ? "Hide pairs" : "Edit pairs"}
                  </Button>
                )}
              </div>
            </div>
          )}

          {bothWays && editPairs && (
            <div className="rounded-2xl border-2 border-accent bg-accent-soft/40 p-4">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <span className="text-[15px] font-bold">Pairs</span>
                <button type="button" className="min-h-11 text-[13px] font-semibold underline" onClick={() => setCustom(null)}>
                  Reset to oldest first
                </button>
              </div>
              <PairBoard
                friendName={friend.name}
                youOwe={tickedYours.map(boardBill)}
                theyOwe={tickedTheirs.map(boardBill)}
                pairs={boardPairs}
                maxFor={(p) => {
                  const toMe = byId.get(p.owedToMeId);
                  const byMe = byId.get(p.owedByMeId);
                  return p.amount + Math.min(toMe ? freeOf(toMe) : 0, byMe ? freeOf(byMe) : 0);
                }}
                onAdd={(toMe, byMe, amount) => setCustom([...pairs, { owedToMeId: toMe, owedByMeId: byMe, amount }])}
                onChange={(p, amount) => setCustom(pairs.map((x, i) => (`${x.owedToMeId}-${x.owedByMeId}-${i}` === p.key ? { ...x, amount } : x)))}
                onRemove={(p) => setCustom(pairs.filter((x, i) => `${x.owedToMeId}-${x.owedByMeId}-${i}` !== p.key))}
              />
            </div>
          )}

          {!connectOnly && (
            <FormField label={receive ? "Deposit to account" : "Pay from account"} error={errors.account}>
              <Select value={accountId} onChange={(e) => setAccountId(e.target.value === "" ? "" : Number(e.target.value))}>
                <option value="" disabled>
                  Select account…
                </option>
                {accounts.filter((a) => a.isActive).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
          <FormField label="Date">
            <DatePicker max={today()} value={date} onChange={setDate} />
          </FormField>
          {!connectOnly && (
            <FormField label="Note (optional)">
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </FormField>
          )}
        </div>
      </Modal>
      <LinkPaymentsDialog friend={friend} open={linkOpen} onOpenChange={setLinkOpen} />
    </>
  );
}
