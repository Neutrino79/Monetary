import { Link } from "react-router-dom";
import { Fragment, useEffect, useState } from "react";
import type { Transaction } from "@/types";
import { Drawer, ConfirmDialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Avatar, ProgressBar } from "@/components/ui/primitives";
import { AccountChip, CategoryChip, IncomeSourceChip, TxnBadge, TxnAmount, TxnIconChip } from "./chips";
import { useAccounts, useCategories, useFriendBalances, useFriends, useIncomeSources, useTransaction, useTransactions } from "@/hooks/queries";
import { ApiError } from "@/lib/api/errors";
import { useDeleteTransaction, useEditPaymentNote } from "@/hooks/mutations";
import { useFriendBills, useUnassignedPayments } from "@/hooks/queries";
import { useAuthStore } from "@/store/authStore";
import { useToast } from "@/components/ui/Toast";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { TransactionForm } from "./TransactionForm";
import { SettleForm } from "./SettleForm";
import { ConnectBills } from "./ConnectBills";
import { LinkPaymentsDialog } from "./LinkPaymentsDialog";
import { Textarea } from "@/components/ui/form";
import { ArrowLeft, ChevronRight, Trash2 } from "lucide-react";
import { RefundEditForm, RefundForm } from "./RefundForms";
import { summariseRefunds } from "@/lib/utils/refunds";

interface ReceiptRow {
  label: string;
  value: React.ReactNode;
}

/** Label-left, value-right lines, like the itemised part of a receipt. */
function ReceiptRows({ rows }: { rows: ReceiptRow[] }) {
  return (
    <dl>
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-4 border-t border-dashed border-line px-5 py-2.5 text-[13.3px] first:border-t-0">
          <dt className="flex-none text-ink-faint">{r.label}</dt>
          <dd className="min-w-0 text-right font-medium">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-5 last:mb-0">
      <div className="mb-3 text-[11.5px] font-bold uppercase tracking-wide text-ink-faint">{title}</div>
      {children}
    </div>
  );
}

/** The cut between the headline of a receipt and its itemised lines: a dashed rule with a notch at each edge. */
function Perforation() {
  return (
    <div className="relative h-0 border-t border-dashed border-line-strong" aria-hidden="true">
      <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full border border-line bg-paper-raised" />
      <span className="absolute -right-3 -top-3 h-6 w-6 rounded-full border border-line bg-paper-raised" />
    </div>
  );
}
/** One row of "go to that transaction": a refund's purchase, a purchase's refund, a correction. */
function LinkedTxnRow({ t, hint, onOpen }: { t: Transaction; hint?: string; onOpen: (t: Transaction) => void }) {
  return (
    <button type="button" onClick={() => onOpen(t)} className="flex w-full items-center gap-3 rounded-[10px] px-2 py-2.5 text-left transition-colors hover:bg-paper-sunken focus-visible:bg-paper-sunken">
      <TxnIconChip txn={t} size={32} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.3px] font-semibold">{t.description}</div>
        <div className="text-[12px] text-ink-faint">{formatDate(t.date)}{hint ? ` · ${hint}` : ""}</div>
      </div>
      <TxnAmount txn={t} />
      <ChevronRight size={16} className="flex-none text-ink-faint" aria-hidden="true" />
    </button>
  );
}

/**
 * `parent` is set when this drawer was opened from another one (a friend statement, an account's activity): Back then
 * returns to it, and Cancel closes both through `onCloseAll`.
 */
export function TxnDetailDrawer({ txn: base, open, onOpenChange, parent }: {
  txn: Transaction | null; open: boolean; onOpenChange: (open: boolean) => void;
  parent?: { label: string; onCloseAll: () => void };
}) {
  // Following a link (a refund's purchase, a purchase's refund) stacks transactions on top of the one first opened.
  const [trail, setTrail] = useState<Transaction[]>([]);
  useEffect(() => setTrail([]), [base?.id, open]);
  const txn = trail.length ? trail[trail.length - 1]! : base;
  const previous = trail.length > 1 ? trail[trail.length - 2]! : base;
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories();
  const { data: friends = [] } = useFriends();
  const { data: incomeSources = [] } = useIncomeSources();
  const { data: balances = [] } = useFriendBalances();
  // The purchase a refund belongs to, and every refund recorded against a purchase (seen from either side).
  const purchaseId = txn?.type === "expense" ? txn.id : txn?.type === "refund" ? txn.refundOfId : undefined;
  const refundsQuery = useTransactions({ type: ["refund"], refundOfId: purchaseId, limit: 200 }, purchaseId != null);
  const refundOf = useTransaction(txn?.refundOfId);
  const correctionOf = useTransaction(txn?.correctionOf);
  const replacedBy = useTransaction(txn?.replacedBy);
  const paysBill = useTransaction(txn?.settlesEntryId);
  const editNote = useEditPaymentNote();
  const ledgerMode = useAuthStore((s) => s.user?.ledgerMode ?? "DIRECT");
  const deleteTxn = useDeleteTransaction();
  const toast = useToast();

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundEditOpen, setRefundEditOpen] = useState(false);
  const [settleOpen, setSettleOpen] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  /** A payment's note is the only thing about it that can change. */
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  /** Changing or deleting a bill that payments / matches rest on needs an explicit OK: they are deleted with it. */
  const [dependency, setDependency] = useState<string | null>(null);
  const [reenter, setReenter] = useState(false);
  const [confirmReenter, setConfirmReenter] = useState(false);
  const [settleFriendId, setSettleFriendId] = useState<number | null>(null);

  if (!txn) return null;

  const account = accounts.find((a) => a.id === txn.accountId);
  const toAccount = accounts.find((a) => a.id === txn.toAccountId);
  const category = [...categories, ...incomeSources].find((c) => c.id === txn.categoryId);
  const friend = friends.find((f) => f.id === txn.friendId);
  const settleFriend = friends.find((f) => f.id === (settleFriendId ?? txn.bill?.[0]?.friendId ?? txn.friendId));
  // Linked transactions, fetched by id / by link rather than filtered out of a full in-browser list.
  const refunds = refundsQuery.data?.items ?? [];
  const purchase = txn.type === "expense" ? txn : refundOf.data;
  const summary = purchase ? summariseRefunds(purchase.amount, refunds) : null;
  const otherRefunds = refunds.filter((r) => r.id !== txn.id);
  const corrections = [correctionOf.data, replacedBy.data].filter((t): t is Transaction => !!t && t.id !== txn.id);
  // Opening something already on the path goes back to it instead of stacking a loop (purchase -> refund -> purchase ...).
  const openLinked = (t: Transaction) =>
    setTrail((prev) => {
      if (base && t.id === base.id) return [];
      const at = prev.findIndex((x) => x.id === t.id);
      return at >= 0 ? prev.slice(0, at + 1) : [...prev, t];
    });
  // Back goes one step: to the transaction we came from, or (at the start of the trail) to the drawer that opened this one.
  const backTarget = trail.length > 0 && previous ? previous.description : (parent?.label ?? null);
  const backLabel = backTarget ? `Back to ${backTarget}` : "";
  const goBack = () => (trail.length > 0 ? setTrail((prev) => prev.slice(0, -1)) : onOpenChange(false));
  const cancelAll = () => {
    onOpenChange(false);
    parent?.onCloseAll();
  };

  const editable = ["income", "expense", "transfer", "split", "fronted"].includes(txn.type) && txn.status === "posted";
  const isRefund = txn.type === "refund" && txn.status === "posted";

  // settlements are delete-only: undoing one makes the friend owe (or you owe) that amount again
  const deletable = editable || isRefund || (txn.type === "settlement" && txn.status === "posted");

  async function handleDelete(removeLinked = false, thenReenter = false) {
    if (!txn) return;
    try {
      await deleteTxn.mutateAsync({ id: txn.id, opts: removeLinked ? { removeLinked: true } : undefined });
      toast.show("Transaction deleted.", { variant: "success" });
      if (thenReenter) {
        setReenter(true);
        return;
      }
      onOpenChange(false);
    } catch (e) {
      if (ApiError.isApiError(e) && e.isBillDependency) {
        setDependency(e.message);
      } else {
        toast.show(e instanceof Error ? e.message : "Something went wrong.", { variant: "error" });
      }
    }
  }

  const unpaidText = txn.unpaid == null ? "—" : txn.unpaid === 0 ? "Yes, fully paid back" : `Not yet: ${formatCurrency(txn.unpaid, true)} still owed`;
  const rows: ReceiptRow[] = [{ label: "Date", value: formatDate(txn.date, "long") }];
  if (txn.type === "transfer") {
    rows.push({ label: "From account", value: account?.name ?? "—" }, { label: "To account", value: toAccount?.name ?? "—" }, { label: "Amount moved", value: formatCurrency(txn.amount) });
  } else if (txn.type === "split") {
    rows.push(
      { label: "Category", value: category?.name ?? "—" },
      { label: "Paid from", value: account?.name ?? "—" },
      { label: "Total bill", value: formatCurrency(txn.amount, true) },
      { label: "Your share", value: formatCurrency(txn.yourShare ?? 0, true) },
    );
  } else if (txn.type === "fronted") {
    rows.push(
      { label: "Paid by", value: friend?.name ?? "—" },
      { label: "Category", value: category?.name ?? "—" },
      { label: "Your share (you owe them)", value: formatCurrency(txn.amount, true) },
      { label: "Paid back", value: unpaidText },
    );
  } else if (txn.type === "settlement") {
    rows.push({ label: "Account", value: account?.name ?? "—" }, { label: "Direction", value: txn.direction === "receive" ? "Received from friend" : "Paid to friend" });
  } else if (txn.type === "refund") {
    rows.push({ label: "Refunded to", value: account?.name ?? "—" }, { label: "Category", value: category?.name ?? "—" });
    if (refundOf.data) {
      rows.push({
        label: "Refund of",
        value: (
          <button type="button" onClick={() => openLinked(refundOf.data!)} className="inline-flex max-w-full items-center gap-1 font-medium text-accent hover:underline">
            <span className="truncate">{refundOf.data.description} ({formatCurrency(refundOf.data.amount)})</span>
            <ChevronRight size={14} className="flex-none" aria-hidden="true" />
          </button>
        ),
      });
    }
  } else if (txn.type === "adjustment") {
    rows.push(
      { label: "Account", value: account?.name ?? "—" },
      { label: "Direction", value: txn.direction === "increase" ? "Balance increased" : "Balance decreased" },
      { label: "Posted against", value: "Adjustments (system account)" },
    );
  } else {
    rows.push({ label: "Category", value: category?.name ?? "—" }, { label: txn.type === "income" ? "Deposited to" : "Paid from", value: account?.name ?? "—" });
  }
  const catRow = categories.find((c) => c.id === txn.categoryId);
  const srcRow = incomeSources.find((c) => c.id === txn.categoryId);
  const flowCategory = catRow ? { name: catRow.name, chip: <CategoryChip category={catRow} size={44} /> } : srcRow ? { name: srcRow.name, chip: <IncomeSourceChip source={srcRow} size={44} /> } : null;
  const resting = (txn.bill ?? []).reduce((n, b) => n + b.paid + b.matched, 0);
  const dependentNote = (txn.type === "split" || txn.type === "fronted") && resting > 0
    ? "Payments or connections rest on this bill; changing or deleting it also removes them, and you will be asked first."
    : null;
  const canRefund = txn.type === "expense" && txn.status === "posted";
  const fullyRefunded = canRefund && !!summary && summary.complete && summary.count > 0;
  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        title={txn.description}
        hideTitle
        eyebrow="Transaction"
        footer={
          backTarget || editable || isRefund || canRefund || deletable ? (
            <div className="flex w-full flex-wrap items-center gap-x-1 gap-y-2">
              {backTarget && (
                <div className="flex gap-1 [&>*]:min-h-11 [&>*]:px-3">
                  <Button variant="ghost" aria-label={backLabel} title={backLabel} onClick={goBack}>
                    <ArrowLeft size={15} aria-hidden="true" /> Back
                  </Button>
                  <Button variant="ghost" onClick={cancelAll}>
                    Cancel
                  </Button>
                </div>
              )}
              {(editable || isRefund || canRefund || deletable) && (
                <div className="ml-auto flex min-w-0 flex-1 gap-2 [&>*]:min-h-11 [&>*]:flex-1 sm:flex-none sm:[&>*]:flex-none">
                  {(editable || isRefund) && <Button title={dependentNote ?? undefined} onClick={() => (isRefund ? setRefundEditOpen(true) : setEditOpen(true))}>{isRefund ? "Edit refund" : "Edit"}</Button>}
                  {canRefund && (
                    <Button variant="secondary" disabled={fullyRefunded} onClick={() => setRefundOpen(true)}>
                      {fullyRefunded ? "Fully refunded" : "Record refund"}
                    </Button>
                  )}
                  {deletable && (
                    <Button
                      variant="secondary"
                      aria-label="Delete"
                      title={dependentNote ? `Delete. ${dependentNote}` : "Delete"}
                      disabledReason={txn.type === "expense" && refunds.length > 0 ? `Delete its ${refunds.length === 1 ? "refund" : `${refunds.length} refunds`} first (open one from the Refunds list), then delete the purchase.` : null}
                      className="flex-none! w-11 px-0 text-danger"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 size={17} />
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="mb-5 overflow-hidden rounded-2xl border border-line bg-paper-sunken">
          <div className="flex flex-col items-center px-5 pb-6 pt-6 text-center">
            <TxnIconChip txn={txn} size={52} />
            <div className="mt-3 max-w-full break-words text-[15px] font-semibold leading-snug">{txn.description}</div>
            <div className="mt-1 leading-tight">
              <TxnAmount txn={txn} className="text-[38px]" />
            </div>
            <div className="mt-3">
              <TxnBadge txn={txn} />
            </div>
          </div>
          <Perforation />
          <div className="pb-1 pt-1">
            <ReceiptRows rows={rows} />
          </div>
        </div>

        {(txn.type === "income" || txn.type === "expense") && account && (
          <DetailSection title={txn.type === "income" ? "Where it came from" : "Where it went"}>
            <div className="flex items-center gap-3 rounded-[10px] border border-line bg-paper-sunken p-4">
              {[txn.type === "income" ? flowCategory : { name: account.name, chip: <AccountChip account={account} size={44} /> }, txn.type === "income" ? { name: account.name, chip: <AccountChip account={account} size={44} /> } : flowCategory].map((end, i) => (
                <Fragment key={i}>
                  {i === 1 && <div className="h-0.5 flex-1 bg-line-strong" />}
                  <div className="flex flex-1 flex-col items-center gap-1.5 text-center text-[12px] text-ink-soft">
                    {end?.chip ?? <span className="h-11 w-11 rounded-[10px] bg-line" />}
                    <span className="max-w-full truncate">{end?.name ?? "Uncategorised"}</span>
                  </div>
                </Fragment>
              ))}
            </div>
          </DetailSection>
        )}

        {txn.type === "transfer" && account && toAccount && (
          <DetailSection title="Transfer">
            <div className="rounded-[10px] border border-line bg-paper-sunken p-4">
              <div className="flex items-center gap-3">
                <div className="flex flex-1 flex-col items-center gap-1.5 text-center text-[12px] text-ink-soft">
                  <AccountChip account={account} size={44} />
                  <span className="truncate">{account.name}</span>
                </div>
                <div className="h-0.5 flex-1 bg-line-strong" />
                <div className="flex flex-1 flex-col items-center gap-1.5 text-center text-[12px] text-ink-soft">
                  <AccountChip account={toAccount} size={44} />
                  <span className="truncate">{toAccount.name}</span>
                </div>
              </div>
            </div>
          </DetailSection>
        )}

        {txn.type === "split" && txn.splits && (
          <DetailSection title="Participants">
            <div className="rounded-[10px] border border-line bg-paper-sunken px-4">
              {txn.splits.map((sp) => {
                const f = friends.find((x) => x.id === sp.friendId);
                if (!f) return null;
                const overall = balances.find((b) => b.friendId === sp.friendId)?.balance ?? 0;
                return (
                  <div key={sp.friendId} className="flex items-center gap-3 border-b border-line py-3 last:border-b-0">
                    <Avatar name={f.name} color={f.color} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.3px] font-semibold">{f.name}</div>
                      <div className="text-[12px] text-ink-faint">Share {formatCurrency(sp.share, true)}</div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${overall === 0 ? "bg-accent-soft text-accent" : overall > 0 ? "bg-danger-soft text-danger" : "bg-info-soft text-info"}`}
                      title="Their running balance with you across all transactions"
                    >
                      {overall === 0 ? "Settled up" : overall > 0 ? `Owes you ${formatCurrency(overall, true)}` : `You owe ${formatCurrency(-overall, true)}`}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="mt-2 text-[11.5px] text-ink-faint">Balances are each friend's overall running balance with you across every bill.</p>
          </DetailSection>
        )}

        {(txn.type === "split" || txn.type === "fronted") && txn.bill && txn.bill.length > 0 && (
          <DetailSection title={txn.type === "split" ? "Settlement status" : "Paying back"}>
            <div className="rounded-[10px] border border-line bg-paper-sunken px-4">
              {txn.bill.map((b) => {
                const f = friends.find((x) => x.id === b.friendId);
                return (
                  <div key={b.friendId} className="border-b border-line py-3 last:border-b-0">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[13.3px] font-semibold">{f?.name ?? "Friend"}</span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${b.status === "paid" ? "bg-accent-soft text-accent" : b.status === "partial" ? "bg-info-soft text-info" : "bg-danger-soft text-danger"}`}>
                        {b.status === "paid" ? "Settled" : b.status === "partial" ? "Partly settled" : "Unpaid"}
                      </span>
                    </div>
                    <div
                      className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-line"
                      role="img"
                      aria-label={`${formatCurrency(b.paid, true)} paid, ${formatCurrency(b.matched, true)} connected, ${formatCurrency(b.remaining, true)} left`}
                    >
                      <i className="stripe-connected" style={{ width: `${b.amount > 0 ? (b.matched / b.amount) * 100 : 0}%` }} />
                      <i className="bg-accent" style={{ width: `${b.amount > 0 ? (b.paid / b.amount) * 100 : 0}%` }} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-faint">
                      <span className="flex items-center gap-1.5"><i className="stripe-connected inline-block h-2 w-4 rounded-full" />Connected <b className="ledger-figure text-ink">{formatCurrency(b.matched, true)}</b></span>
                      <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-4 rounded-full bg-accent" />Paid <b className="ledger-figure text-ink">{formatCurrency(b.paid, true)}</b></span>
                      <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-4 rounded-full bg-line" />Left <b className="ledger-figure text-ink">{formatCurrency(b.remaining, true)}</b></span>
                    </div>
                    {b.remaining > 0 && f && (
                      <BillActions
                        friendId={f.id}
                        friendName={f.name}
                        direction={txn.type === "split" ? "they_owe_you" : "you_owe_them"}
                        payLabel={txn.type === "split" ? "Record payment" : `Pay back ${f.name}`}
                        onPay={() => { setSettleFriendId(f.id); setSettleOpen(true); }}
                        onConnect={() => { setSettleFriendId(f.id); setMatchOpen(true); }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {dependentNote && <p className="mt-2 text-[11.5px] text-ink-faint">{dependentNote}</p>}
          </DetailSection>
        )}

        {txn.type === "settlement" && friend && (
          <DetailSection title="Settlement">
            <div className="flex items-center gap-3 rounded-[10px] border border-line bg-paper-sunken p-4">
              <Avatar name={friend.name} color={friend.color} size={44} />
              <div>
                <div className="text-[13.3px] font-semibold">{friend.name}</div>
                <div className="text-[12px] text-ink-faint">{txn.direction === "receive" ? "Paid you back" : "You paid them back"}</div>
              </div>
            </div>
            {txn.settlesEntryId == null ? (
              <div className="mt-3 rounded-[10px] border border-warn/40 bg-warn/10 p-3 text-[12.5px]">
                This payment was recorded before bills were settled one by one, so it is not tied to a bill.
                <div className="mt-2">
                  <Button size="sm" variant="secondary" onClick={() => setLinkOpen(true)}>
                    Link to bills
                  </Button>
                </div>
              </div>
            ) : (
              paysBill.data && (
                <div className="mt-3">
                  <div className="mb-1 text-[11.5px] text-ink-faint">Pays</div>
                  <LinkedTxnRow t={paysBill.data} onOpen={openLinked} />
                </div>
              )
            )}
            {txn.status === "posted" && (
              <div className="mt-3">
                {noteDraft === null ? (
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setNoteDraft(txn.memo ?? "")}>
                      Edit note
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmReenter(true)}>
                      Delete and re-enter
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <Textarea rows={2} value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} aria-label="Note" />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={async () => {
                          try {
                            await editNote.mutateAsync({ id: txn.id, note: noteDraft.trim() || null });
                            setNoteDraft(null);
                            onOpenChange(false);
                          } catch (e) {
                            toast.show(e instanceof Error ? e.message : "Something went wrong.", { variant: "error" });
                          }
                        }}
                      >
                        Save note
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setNoteDraft(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
                <p className="mt-2 text-[11.5px] text-ink-faint">A payment's amount and bills can't be edited. Delete it and record it again to change them.</p>
              </div>
            )}
          </DetailSection>
        )}

        {txn.tags.length > 0 && (
          <DetailSection title="Tags">
            <div className="flex flex-wrap gap-1.5">
              {txn.tags.map((tag) => (
                <Link key={tag} to={`/transactions?tag=${encodeURIComponent(tag)}`} className="inline-flex min-h-8 items-center rounded-full bg-paper-sunken px-3 text-[12.5px] text-ink-soft hover:text-ink">
                  {tag}
                </Link>
              ))}
            </div>
          </DetailSection>
        )}

        {txn.memo && (
          <DetailSection title="Memo">
            <p className="text-[13.3px] leading-relaxed text-ink-soft">{txn.memo}</p>
          </DetailSection>
        )}

        {summary && summary.count > 0 && (
          <DetailSection title="Refunds">
            <div className="mb-2 rounded-[10px] border border-line bg-paper-sunken p-4">
              <div className="mb-2 flex items-baseline justify-between gap-3 text-[13.3px]">
                <span className="font-semibold">{formatCurrency(summary.refunded, true)} of {formatCurrency(summary.original, true)} refunded</span>
                <span className="text-ink-faint">{summary.count} refund{summary.count === 1 ? "" : "s"}</span>
              </div>
              <ProgressBar pct={summary.pct} />
              <div className="mt-2 text-[12px] text-ink-soft">
                {summary.complete ? "Nothing left to refund." : `${formatCurrency(summary.remaining, true)} can still be refunded.`} Net cost {formatCurrency(summary.net, true)}.
              </div>
            </div>
            {txn.type === "expense" && refunds.map((r) => <LinkedTxnRow key={r.id} t={r} onOpen={openLinked} />)}
            {txn.type === "refund" && otherRefunds.length > 0 && (
              <>
                <div className="mb-1 mt-3 text-[12px] text-ink-faint">Other refunds on this purchase</div>
                {otherRefunds.map((r) => <LinkedTxnRow key={r.id} t={r} onOpen={openLinked} />)}
              </>
            )}
          </DetailSection>
        )}

        {corrections.length > 0 && (
          <DetailSection title="Related transactions">
            {corrections.map((r) => <LinkedTxnRow key={r.id} t={r} hint={r.id === txn.correctionOf ? "Replaced by this" : "Replaced this"} onOpen={openLinked} />)}
          </DetailSection>
        )}

        <DetailSection title="Record">
          <div className="rounded-[10px] border border-line bg-paper-sunken py-1">
            <ReceiptRows
              rows={[
                { label: "Recorded", value: formatDate(txn.createdAt, "long") },
                ...(txn.correctionOf ? [{ label: "Replaces", value: `#${txn.correctionOf} (reversed by this correction)` }] : []),
                ...(txn.updatedAt && txn.updatedAt !== txn.createdAt ? [{ label: "Last updated", value: formatDate(txn.updatedAt, "long") }] : []),
                {
                  label: "Status",
                  value:
                    txn.status === "reversed" ? (
                      <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-danger">Reversed</span>
                    ) : (
                      <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-accent">Posted</span>
                    ),
                },
              ]}
            />
          </div>
        </DetailSection>
      </Drawer>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={txn.type === "settlement" ? "Delete this settlement?" : txn.type === "refund" ? "Delete this refund?" : "Delete this transaction?"}
        message={
          txn.type === "refund"
            ? `The ${formatCurrency(txn.amount, true)} refund is removed: ${account?.name ?? "the account"} is reduced by that amount and it can be refunded again on the purchase. ${ledgerMode === "STRICT" ? "A reversal stays in history." : "It is removed permanently."}`
            : txn.type === "settlement"
            ? `${friend?.name ?? "This friend"}'s balance goes back to what it was before this ${txn.direction === "receive" ? "payment" : "repayment"}, and ${account?.name ?? "the account"} is ${txn.direction === "receive" ? "reduced" : "increased"} by ${formatCurrency(txn.amount, true)}. ${ledgerMode === "STRICT" ? "A reversal stays in history." : "It is removed permanently."}`
            : ledgerMode === "STRICT"
            ? "In STRICT mode this posts a reversal — the original stays in history but no longer affects balances."
            : "In DIRECT mode this permanently removes the entry with no trace left behind."
        }
        confirmLabel="Delete"
        onConfirm={() => handleDelete()}
      />
      <ConfirmDialog
        open={confirmReenter}
        onOpenChange={setConfirmReenter}
        variant="primary"
        title="Delete and re-enter this payment?"
        message="The payment is deleted so the bill shows its amount as unpaid again, then the payment form opens so you can record it correctly."
        confirmLabel="Delete and re-enter"
        onConfirm={() => handleDelete(false, true)}
      />
      <ConfirmDialog
        open={dependency !== null}
        onOpenChange={(o) => !o && setDependency(null)}
        title="Payments rest on this bill"
        message={`${dependency ?? ""} Delete them together with this bill?`}
        confirmLabel="Delete payments and bill"
        onConfirm={() => {
          setDependency(null);
          handleDelete(true);
        }}
      />

      {editable && <TransactionForm open={editOpen} onOpenChange={setEditOpen} editingTxn={txn} onSaved={() => onOpenChange(false)} />}

      {(txn.type === "split" || txn.type === "fronted") && friends.length > 0 && (
        <>
          <SettleForm friend={settleFriend ?? null} open={settleOpen} onOpenChange={setSettleOpen} billId={txn.id} />
          <ConnectBills friend={settleFriend ?? null} open={matchOpen} onOpenChange={setMatchOpen} />
        </>
      )}
      {txn.type === "settlement" && friend && (
        <>
          <LinkPaymentsDialog friend={friend} open={linkOpen} onOpenChange={setLinkOpen} />
          <SettleForm friend={friend} open={reenter} onOpenChange={setReenter} billId={txn.settlesEntryId} />
        </>
      )}
      {txn.type === "expense" && summary && <RefundForm original={txn} summary={summary} open={refundOpen} onOpenChange={setRefundOpen} />}
      {isRefund && purchase && summary && <RefundEditForm refund={txn} original={purchase} summary={summary} open={refundEditOpen} onOpenChange={setRefundEditOpen} onSaved={() => onOpenChange(false)} />}
    </>
  );
}


/** Record / Connect for one bill, each off with its reason in words when it can't be used right now. */
function BillActions({ friendId, friendName, direction, payLabel, onPay, onConnect }: {
  friendId: number; friendName: string; direction: "they_owe_you" | "you_owe_them"; payLabel: string; onPay: () => void; onConnect: () => void;
}) {
  const bills = useFriendBills(friendId, true);
  const unassigned = useUnassignedPayments(friendId);
  const unlinked = (unassigned.data?.length ?? 0) > 0;
  const hasOther = (bills.data ?? []).some((x) => x.direction !== direction && x.remaining > 0);
  const payReason = unlinked ? `Link ${friendName}'s earlier payments to their bills first (open the friend's statement).` : null;
  const connectReason = !bills.isLoading && !hasOther ? `${friendName} has no open bill the other way to connect this to.` : null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" disabledReason={payReason} onClick={onPay}>
        {payLabel}
      </Button>
      <Button size="sm" variant="ghost" disabledReason={connectReason} onClick={onConnect}>
        Connect
      </Button>
      {(payReason || connectReason) && <p className="basis-full text-[11.5px] text-ink-faint">{payReason ?? connectReason}</p>}
    </div>
  );
}
