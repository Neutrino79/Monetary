import { useEffect, useMemo, useState } from "react";
import { InlineEmpty, SkeletonRows } from "@/components/ui/primitives";
import { Plus, X } from "lucide-react";
import type { Bill, Friend } from "@/types";
import type { SettlementPlanInput } from "@/types/api";
import { cn } from "@/lib/utils/cn";
import { useAccounts, useFriendBills, usePlanSettlement, useUnassignedPayments } from "@/hooks/queries";
import { useSettleFriend } from "@/hooks/mutations";
import { useUndo } from "@/hooks/useUndo";
import { transactionsService } from "@/lib/api/services/transactionsService";
import { ApiError } from "@/lib/api/errors";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Dialog";
import { Select, AmountInput, Textarea, FormField } from "@/components/ui/form";
import { DatePicker } from "@/components/ui/DatePicker";
import { LinkPaymentsDialog } from "@/components/domain/LinkPaymentsDialog";
import { BillPicker, PaidFrom } from "@/components/domain/BillPicker";
import { PairBoard, type BoardPair } from "@/components/domain/PairBoard";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { today } from "@/lib/utils/clock";
import { useFormErrors } from "@/lib/hooks/useFormErrors";

type Pair = { owedToMeId: number; owedByMeId: number; amount: number };

/** More chosen bills than this are folded into "+N more" so the screen stays on one page. */
const VISIBLE_ROWS = 4;

const cents = (n: number) => Math.round(n * 100);
const fromCents = (c: number) => (c / 100).toFixed(2);

/**
 * Settle up with a friend, "together", on one page. "Choose bills" opens a popup with the whole list (search,
 * filters, select all, quick pick); the screen itself only shows what was chosen, each with an editable amount.
 * Bills you owe are set against bills they owe (oldest first, always shown, editable with "Edit pairs"), so
 * only the difference is paid. The server works out the pairs and the net (`/settlements/plan`); this form only
 * shows it and sends it back, creating the connections and the payment in one step. `billId` pre-chooses one
 * bill. Whatever stops "Record" is said in words next to it (and as its tooltip), never just a dead button.
 */
export function SettleForm({ friend, open, onOpenChange, billId }: { friend: Friend | null; open: boolean; onOpenChange: (o: boolean) => void; billId?: number }) {
  const { data: accounts = [] } = useAccounts();
  const { data: allBills = [], isLoading } = useFriendBills(open ? friend?.id : undefined, true);
  const { data: unassigned = [] } = useUnassignedPayments(open ? friend?.id : undefined);
  const settle = useSettleFriend();
  const offerUndo = useUndo();
  const toast = useToast();
  const [picked, setPicked] = useState<Record<number, string>>({});
  /** Pairs the user chose by hand; null means "oldest first" as the server works it out. */
  const [custom, setCustom] = useState<Pair[] | null>(null);
  const [pairsOpen, setPairsOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [accountId, setAccountId] = useState<number | "">("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const { errors, setErrors } = useFormErrors({ account: accountId, amount: picked, "*": [accountId, picked, date] });

  const bills = useMemo(
    () => allBills.filter((b) => b.remaining > 0).sort((a, b) => a.date.localeCompare(b.date) || a.entryId - b.entryId),
    [allBills],
  );
  const byId = new Map(bills.map((b) => [b.entryId, b]));
  // The account must be one money can go into / come out of, in the currency of this friend's balance.
  const currency = bills[0]?.currency;
  const usable = accounts.filter((a) => a.isActive && (!currency || a.currency === currency));
  const firstAccountId = usable.find((a) => a.accountType !== "LIABILITY")?.id ?? usable[0]?.id ?? "";

  useEffect(() => {
    if (!open) return;
    setAccountId(firstAccountId);
    setDate(today());
    setNote("");
    setCustom(null);
    setPairsOpen(false);
    setExpanded(false);
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, friend?.id, firstAccountId]);

  // Pre-choose the given bill once the bills are in.
  useEffect(() => {
    if (!open || isLoading) return;
    const target = billId != null ? bills.find((b) => b.entryId === billId) : undefined;
    setPicked(target ? { [target.entryId]: fromCents(cents(target.remaining)) } : {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isLoading, friend?.id, billId, allBills.length]);

  const items = bills.filter((b) => b.entryId in picked).map((b) => ({ bill: b, amount: Number(picked[b.entryId]) }));
  const amountsOk = items.length > 0 && items.every(({ bill, amount }) => amount > 0 && cents(amount) <= cents(bill.remaining));
  // Stop planning while the payment is being saved: the save refreshes the bills, and re-planning the
  // old selection against them would only come back as a (harmless but noisy) conflict.
  const planInput: SettlementPlanInput | null = open && friend && amountsOk && !settle.isPending
    ? { friendId: friend.id, items: items.map(({ bill, amount }) => ({ billId: bill.entryId, amount })), pairs: custom ?? undefined }
    : null;
  const planQuery = usePlanSettlement(planInput);
  const plan = planInput ? planQuery.data : undefined;
  const planError = planInput && planQuery.isError ? (planQuery.error instanceof Error ? planQuery.error.message : "Could not work this out.") : null;
  const settled = plan != null && !planQuery.isPlaceholderData && !planQuery.isFetching && !planError;
  // A payment can't be dated before the bill it pays.
  const earliest = items.reduce((m, { bill }) => (bill.date > m ? bill.date : m), "");

  if (!friend) return null;

  const pairs: Pair[] = custom ?? plan?.pairs ?? [];
  const pickedAmount = (id: number) => cents(Number(picked[id]) || 0);
  const used = (id: number) => pairs.reduce((sum, p) => sum + (p.owedToMeId === id || p.owedByMeId === id ? cents(p.amount) : 0), 0);
  const freeOf = (b: Bill) => Math.max(0, pickedAmount(b.entryId) - used(b.entryId)) / 100;
  const money = (n: number) => formatCurrency(n, true);
  const name = (id: number) => byId.get(id)?.description ?? "bill";

  function addBills(ids: number[]) {
    setCustom(null);
    setPicked((p) => Object.fromEntries(ids.map((id) => [id, p[id] ?? fromCents(cents(byId.get(id)?.remaining ?? 0))])));
  }
  function removeBill(id: number) {
    setCustom(null);
    setPicked((p) => {
      const next = { ...p };
      delete next[id];
      return next;
    });
  }

  const boardBill = (b: Bill) => ({ id: b.entryId, description: b.description, date: b.date, capacity: freeOf(b) });
  const boardPairs: BoardPair[] = pairs.map((p, i) => ({ key: `${p.owedToMeId}-${p.owedByMeId}-${i}`, ...p }));
  const tickedTheirs = items.filter((i) => i.bill.direction === "they_owe_you").map((i) => i.bill);
  const tickedYours = items.filter((i) => i.bill.direction === "you_owe_them").map((i) => i.bill);
  const bothWays = tickedTheirs.length > 0 && tickedYours.length > 0;
  const sumOf = (list: Bill[]) => list.reduce((s, b) => s + cents(Number(picked[b.entryId]) || 0), 0) / 100;

  const receive = plan?.direction === "receive";
  const connectOnly = plan?.direction === "none";
  const blocked = unassigned.length > 0;

  /** The one reason "Record" is off, in words; null when it can be pressed. */
  const reason: string | null = blocked
    ? `${friend.name} has earlier payments that are not tied to a bill. Link them first.`
    : items.length === 0
      ? "Choose at least one bill."
      : !amountsOk
        ? "Check the amounts: each must be above 0 and at most what is left on the bill."
        : planError
          ? planError
          : !settled
            ? "Working out the payment…"
            : !connectOnly && accountId === ""
              ? "Select an account."
              : earliest && date < earliest
                ? `A payment can't be dated before its bill (${formatDate(earliest)}).`
                : null;

  async function submit() {
    if (!plan || reason) return;
    setSaving(true);
    try {
      const created = await settle.mutateAsync({
        friendId: friend!.id, accountId: accountId === "" ? usable[0]?.id ?? 0 : accountId, allocations: plan.allocations, matches: plan.pairs, note: note.trim() || null, date,
      });
      // Only a plain payment can be taken back this way; pairs set against each other are connections, not payments.
      if (plan.amount > 0 && plan.pairs.length === 0 && created.length > 0) {
        offerUndo("Payment recorded.", async () => {
          for (const t of created) await transactionsService.remove(t.id);
        });
      } else toast.show(plan.amount > 0 ? "Payment recorded." : "Bills connected.", { variant: "success" });
      onOpenChange(false);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Something went wrong.";
      if (ApiError.isApiError(e) && e.status < 500 && e.status !== 0) setErrors({ amount: message });
      toast.show(message, { variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  const label = !plan ? "Record payment" : connectOnly ? "Connect bills" : `Record ${money(plan.amount)}`;
  const shown = expanded ? items : items.slice(0, VISIBLE_ROWS);
  const hidden = items.length - shown.length;

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title={`Settle up with ${friend.name}`}
        subtitle={isLoading ? undefined : bills.length === 0 ? "Nothing left to settle" : "Choose the bills, check the amounts, record one payment"}
        size="lg"
        fullOnMobile
        footer={
          <>
            <div className="mr-auto min-w-0 self-center max-sm:order-first max-sm:basis-full" aria-live="polite">
              {reason && items.length > 0 ? (
                <p className="text-caption text-ink-soft">{reason}</p>
              ) : plan ? (
                <>
                  <div className="text-caption text-ink-faint">{connectOnly ? "Nothing to pay" : receive ? `${friend.name} pays you` : `You pay ${friend.name}`}</div>
                  <div className="flex flex-wrap items-baseline gap-x-2.5">
                    <span className="ledger-figure text-title leading-tight sm:text-heading">{money(plan.amount)}</span>
                    {bothWays && <span className="ledger-figure text-caption text-ink-faint">{money(plan.owedToMe)} − {money(plan.owedByMe)}</span>}
                  </div>
                </>
              ) : (
                <p className="text-caption text-ink-faint">{reason ?? "Nothing chosen yet."}</p>
              )}
            </div>
            <Button variant="ghost" className="max-sm:flex-1" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button className="max-sm:flex-[2]" onClick={submit} disabledReason={reason ?? (saving ? "Recording…" : null)}>
              {saving ? "Recording…" : label}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {blocked && (
            <div role="alert" className="rounded-panel border border-warn/40 bg-warn/10 p-3 text-callout">
              {friend.name} has {unassigned.length} earlier payment{unassigned.length === 1 ? "" : "s"} not tied to a bill yet. Link {unassigned.length === 1 ? "it" : "them"} first so each bill shows what is really left.
              <div className="mt-2">
                <Button size="sm" variant="secondary" onClick={() => setLinkOpen(true)}>
                  Link payments
                </Button>
              </div>
            </div>
          )}

          <FormField label="" error={errors.amount}>
            <div className="overflow-hidden rounded-panel border border-line bg-paper-raised">
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
                <span className="text-micro font-bold uppercase tracking-wide text-ink-soft">{items.length === 0 ? "Bills" : `Settling ${items.length} bill${items.length === 1 ? "" : "s"}`}</span>
                <Button size="sm" variant="secondary" className="min-h-9" disabledReason={isLoading ? "Loading bills…" : bills.length === 0 ? "There is nothing left to settle." : null} onClick={() => setPickerOpen(true)}>
                  <Plus size={14} aria-hidden="true" /> Choose bills
                </Button>
              </div>
              {items.length === 0 ? (
                isLoading ? <SkeletonRows count={2} className="p-4" /> : <InlineEmpty className="m-3">{bills.length === 0 ? "No open bills." : "No bills chosen yet. Choose the bills this payment is for."}</InlineEmpty>
              ) : (
                <ul className="divide-y divide-line">
                  {shown.map(({ bill: b }) => (
                    <li key={b.entryId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5">
                      <div className="min-w-[9rem] flex-1">
                        <div className="truncate text-callout font-semibold">{b.description}</div>
                        <div className="text-caption text-ink-faint">{formatDate(b.date)} · {money(b.remaining)} left</div>
                      </div>
                      <PaidFrom bill={b} friend={friend.name} className="max-sm:order-last max-sm:basis-auto" />
                      <div className="flex shrink-0 items-center gap-1">
                        <div className="w-28">
                          <AmountInput
                            value={picked[b.entryId]}
                            onChange={(e) => { setCustom(null); setPicked((p) => ({ ...p, [b.entryId]: e.target.value })); }}
                            aria-label={`Amount for ${b.description}`}
                            aria-invalid={!(Number(picked[b.entryId]) > 0) || cents(Number(picked[b.entryId])) > cents(b.remaining)}
                          />
                        </div>
                        <Button size="sm" variant="ghost" className="min-h-11 min-w-11" aria-label={`Remove ${b.description}`} onClick={() => removeBill(b.entryId)}>
                          <X size={16} aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {expanded && items.length > VISIBLE_ROWS && (
                <button type="button" className="min-h-11 w-full border-t border-line px-4 text-left text-callout font-semibold text-accent underline" onClick={() => setExpanded(false)}>
                  Show less
                </button>
              )}
              {hidden > 0 && (
                <button type="button" className="min-h-11 w-full border-t border-line px-4 text-left text-callout font-semibold text-accent underline" onClick={() => setExpanded(true)}>
                  +{hidden} more bill{hidden === 1 ? "" : "s"}, show all
                </button>
              )}
              {items.length > 0 && (
                <div className="flex flex-wrap justify-between gap-x-4 border-t border-line bg-paper-sunken px-4 py-2 text-caption text-ink-soft">
                  <span>{friend.name} owes you <b className="ledger-figure text-ink">{money(sumOf(tickedTheirs))}</b></span>
                  <span>You owe {friend.name} <b className="ledger-figure text-ink">{money(sumOf(tickedYours))}</b></span>
                </div>
              )}
            </div>
          </FormField>

          {planError && items.length > 0 && <p role="alert" className="rounded-panel bg-danger-soft p-3 text-callout text-danger">{planError}</p>}

          {plan && (pairs.length > 0 || bothWays) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-panel border border-line bg-paper-sunken p-3">
              {pairs.length > 0 && (
                <p className="min-w-0 flex-1 text-callout leading-snug sm:hidden">
                  <b>{pairs.length === 1 ? "1 pair" : `${pairs.length} pairs`} set against each other</b>
                  {plan.allocations.length > 0 ? `; ${money(plan.amount)} is paid.` : ", so no money moves."}
                </p>
              )}
              <p className={cn("min-w-0 flex-1 basis-64 text-callout leading-relaxed", pairs.length > 0 && "max-sm:hidden")}>
                {pairs.length > 0 && (
                  <>
                    <b>{pairs.map((p) => `${name(p.owedByMeId)} ${money(p.amount)} is set against ${name(p.owedToMeId)} ${money(p.amount)}`).join("; ")}</b>
                    {custom ? "" : " (oldest first)"}, so that part needs no payment.{" "}
                  </>
                )}
                {plan.allocations.length > 0 && <>The {money(plan.amount)} pays {plan.allocations.map((a) => `${name(a.billId)} ${money(a.amount)}`).join(" and ")}.</>}
              </p>
              {bothWays && (
                <Button size="sm" variant="ghost" className="min-h-11 underline" onClick={() => setPairsOpen(true)}>
                  Edit pairs
                </Button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <FormField label={receive ? "Deposit to account" : "Pay from account"} error={errors.account} hint={connectOnly ? "No money moves, so no account is needed." : undefined}>
              <Select value={accountId} onChange={(e) => setAccountId(e.target.value === "" ? "" : Number(e.target.value))} disabled={connectOnly}>
                <option value="" disabled>
                  Select account…
                </option>
                {usable.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Date" error={earliest && date < earliest ? `Not before ${formatDate(earliest)}` : undefined}>
              <DatePicker min={earliest || undefined} max={today()} value={date} onChange={setDate} />
            </FormField>
            <div className="col-span-2 sm:col-span-1">
              <FormField label="Note (optional)">
                <Textarea rows={1} value={note} disabled={connectOnly} onChange={(e) => setNote(e.target.value)} placeholder="UPI reference" />
              </FormField>
            </div>
          </div>
        </div>
      </Modal>

      <BillPicker open={pickerOpen} onOpenChange={setPickerOpen} friend={friend} bills={bills} selected={items.map((i) => i.bill.entryId)} onAdd={addBills} />

      <Modal
        nested
        open={pairsOpen}
        onOpenChange={setPairsOpen}
        title="Edit pairs"
        subtitle="Choose which bill you owe cancels which bill they owe. No money moves."
        size="xl"
        fullOnMobile
        footer={
          <>
            <Button variant="ghost" onClick={() => setCustom(null)}>
              Reset to oldest first
            </Button>
            <Button onClick={() => setPairsOpen(false)}>Done</Button>
          </>
        }
      >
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
        {planError && <p role="alert" className="mt-3 rounded-panel bg-danger-soft p-3 text-callout text-danger">{planError}</p>}
      </Modal>
      <LinkPaymentsDialog friend={friend} open={linkOpen} onOpenChange={setLinkOpen} />
    </>
  );
}
