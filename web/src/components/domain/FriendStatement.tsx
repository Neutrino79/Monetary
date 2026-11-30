import { Fragment, useState } from "react";
import { HandCoins, Plus } from "lucide-react";
import type { Friend } from "@/types";
import { useFriendBalances, useFriendBills, useFriendStatement, useTransaction, useUnassignedPayments } from "@/hooks/queries";
import { Drawer } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Avatar, EmptyState, ErrorState, SkeletonRows } from "@/components/ui/primitives";
import { SettleForm } from "@/components/domain/SettleForm";
import { LinkPaymentsDialog } from "@/components/domain/LinkPaymentsDialog";
import { ConnectBills } from "@/components/domain/ConnectBills";
import { TxnDetailDrawer } from "@/components/domain/TxnDetailDrawer";
import { TransactionForm } from "@/components/domain/TransactionForm";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { balanceSentence, describeStatementRow, groupByMonth, statementTotals } from "@/lib/utils/statement";

/**
 * The running account with one friend, like a bank statement: every shared expense and settlement, newest first,
 * with what each one did to the balance and what was owed after it. Tapping a line opens that transaction.
 */
export function FriendStatement({ friend, open, onOpenChange }: { friend: Friend | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const statement = useFriendStatement(open ? friend?.id : undefined);
  const { data: balances = [] } = useFriendBalances();
  const [openId, setOpenId] = useState<number | undefined>();
  const [settleOpen, setSettleOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const unassigned = useUnassignedPayments(open ? friend?.id : undefined);
  const openBills = useFriendBills(open ? friend?.id : undefined, true);
  const hasBills = (openBills.data?.length ?? 0) > 0;
  const bothWays = (openBills.data ?? []).some((b) => b.direction === "they_owe_you") && (openBills.data ?? []).some((b) => b.direction === "you_owe_them");
  const unlinked = (unassigned.data?.length ?? 0) > 0;
  const selected = useTransaction(openId);

  if (!friend) return null;
  const balance = balances.find((b) => b.friendId === friend.id)?.balance ?? 0;
  const rows = [...(statement.data ?? [])].reverse(); // newest first

  const totals = statementTotals(rows);
  const grand = totals.youPaid + totals.theyPaid;
  const months = groupByMonth(rows);

  const hero = (
    <div className="mx-5 mb-1 rounded-2xl border border-line bg-paper-sunken p-4">
      <div className="flex items-center gap-3">
        <Avatar name={friend.name} color={friend.color} size={40} />
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] text-ink-faint">{balance === 0 ? "Balance now" : balance > 0 ? "Owes you" : "You owe"}</div>
          <div className={`ledger-figure text-[28px] leading-tight ${balance > 0 ? "text-accent" : balance < 0 ? "text-negative" : ""}`}>{formatCurrency(Math.abs(balance), true)}</div>
        </div>
      </div>
      {grand > 0 && (
        <div className="mt-3 space-y-2.5">
          {[
            { label: "You paid for them", value: totals.youPaid, color: "bg-accent" },
            { label: `${friend.name} paid for you`, value: totals.theyPaid, color: "bg-warn" },
          ].map((bar) => (
            <div key={bar.label}>
              <div className="mb-1 flex justify-between text-[12px] text-ink-soft">
                <span>{bar.label}</span>
                <span className="ledger-figure font-semibold text-ink">{formatCurrency(bar.value, true)}</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
                <div className={`h-full rounded-full ${bar.color}`} style={{ width: `${Math.max(4, Math.round((bar.value / Math.max(totals.youPaid, totals.theyPaid, 1)) * 100))}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        title={`Statement with ${friend.name}`}
        subtitle={balanceSentence(balance, friend.name)}
        hero={hero}
        footer={
          <Button
            variant={balance < 0 ? "primary" : "secondary"}
            disabledReason={openBills.isLoading ? null : !hasBills && balance === 0 ? `Nothing is left to settle with ${friend.name}.` : unlinked ? `Link ${friend.name}'s earlier payments to their bills first.` : null}
            onClick={() => setSettleOpen(true)}
          >
            <HandCoins size={14} /> {balance < 0 ? `Pay back ${formatCurrency(-balance, true)}` : "Settle up"}
          </Button>
        }
      >
        {(unassigned.data?.length ?? 0) > 0 && (
          <div role="alert" className="mb-4 rounded-xl border border-warn/40 bg-warn/10 p-3 text-[13px]">
            {unassigned.data!.length} payment{unassigned.data!.length === 1 ? "" : "s"} with {friend.name} {unassigned.data!.length === 1 ? "is" : "are"} not tied to a bill yet. Link {unassigned.data!.length === 1 ? "it" : "them"} to the bills they paid before recording new payments.
            <div className="mt-2">
              <Button size="sm" variant="secondary" onClick={() => setLinkOpen(true)}>
                Link payment{unassigned.data!.length === 1 ? "" : "s"}
              </Button>
            </div>
          </div>
        )}
        <div className="mb-3 flex justify-end">
          <Button
            size="sm"
            variant="ghost"
            disabledReason={openBills.isLoading ? null : !bothWays ? `Connecting needs an open bill each way: something ${friend.name} owes you and something you owe ${friend.name}.` : null}
            onClick={() => setMatchOpen(true)}
          >
            Connect bills
          </Button>
        </div>
        {statement.isLoading ? (
          <SkeletonRows count={5} />
        ) : statement.isError ? (
          <ErrorState compact title="Couldn't load the statement" error={statement.error} onRetry={() => void statement.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState icon={HandCoins} title="Nothing shared yet" description="Split a bill or settle up and it will show here." action={{ label: "Add a split", icon: Plus, onClick: () => setAddOpen(true) }} />
        ) : (
          <ul aria-label={`Statement with ${friend.name}`}>
            {months.map((m) => (
              <Fragment key={m.key}>
                <li role="presentation" className="flex justify-between pb-1 pt-4 text-[11.5px] font-bold uppercase tracking-wide text-ink-faint first:pt-0">
                  <span>{m.label}</span>
                  <span className="ledger-figure normal-case">{`${m.net >= 0 ? "Net " : "Net −"}${formatCurrency(Math.abs(m.net), true)}`}</span>
                </li>
                {m.rows.map((r) => (
                  <li key={`${r.entryId}-${r.runningBalance}-${r.delta}`} className="border-t border-dashed border-line">
                    <button type="button" onClick={() => setOpenId(r.entryId)} className="flex min-h-14 w-full items-start gap-3 py-3 text-left hover:bg-paper-sunken">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.3px] font-semibold">{r.description}</div>
                        <div className="text-[12px] text-ink-faint">
                          {formatDate(r.date)} · {describeStatementRow(r, friend.name)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className={`ledger-figure text-[13.3px] ${r.delta > 0 ? "text-accent" : "text-negative"}`}>
                          {r.delta > 0 ? "+" : "−"}
                          {formatCurrency(Math.abs(r.delta), true)}
                        </div>
                        <div className="text-[11.5px] text-ink-faint">{r.runningBalance === 0 ? "Settled" : `Balance ${formatCurrency(Math.abs(r.runningBalance), true)} ${r.runningBalance > 0 ? "owed to you" : "owed by you"}`}</div>
                      </div>
                    </button>
                  </li>
                ))}
              </Fragment>
            ))}
          </ul>
        )}
      </Drawer>

      <SettleForm friend={friend} open={settleOpen} onOpenChange={setSettleOpen} />
      <LinkPaymentsDialog friend={friend} open={linkOpen} onOpenChange={setLinkOpen} />
      <ConnectBills friend={friend} open={matchOpen} onOpenChange={setMatchOpen} />
      <TransactionForm open={addOpen} onOpenChange={setAddOpen} initialType="split" />
      <TxnDetailDrawer txn={selected.data ?? null} open={openId != null && !!selected.data} onOpenChange={(o) => !o && setOpenId(undefined)} parent={{ label: `statement with ${friend.name}`, onCloseAll: () => onOpenChange(false) }} />
    </>
  );
}
