import type { Transaction, TransactionType } from "@/types";
import type { useLookups } from "@/hooks/useLookups";

export type Lookups = ReturnType<typeof useLookups>;
export const DASH = "\u2014";

export function categoryText(t: Transaction, lookups: Lookups): string {
  if (t.type === "transfer") return "Transfer";
  if (t.type === "settlement") return "Settlement";
  return t.categoryId ? lookups.getCategory(t.categoryId)?.name ?? DASH : DASH;
}

export function accountText(t: Transaction, lookups: Lookups): string {
  if (t.type === "transfer") return `${lookups.getAccount(t.accountId)?.name} → ${lookups.getAccount(t.toAccountId)?.name}`;
  if (t.type === "fronted") return `${lookups.getFriend(t.friendId)?.name ?? "A friend"} paid`;
  return lookups.getAccount(t.accountId)?.name ?? DASH;
}

/** The friends a transaction involves: the people in a split, the friend who paid, or the one settled with. */
export function friendNames(t: Transaction, lookups: Lookups): string[] {
  const ids: (number | undefined)[] =
    t.type === "split" ? (t.splits ?? []).map((s) => s.friendId) : t.type === "fronted" || t.type === "settlement" ? [t.friendId] : [];
  return ids.filter((id): id is number => id != null).map((id) => lookups.getFriend(id)?.name ?? "A friend");
}

export type BillTone = "paid" | "partial" | "unpaid";
/** Paid, partly paid or unpaid across everyone in a split or friend-paid bill, and what is still left. */
export function billSummary(t: Transaction): { tone: BillTone; left: number } | null {
  if ((t.type !== "split" && t.type !== "fronted") || !t.bill || t.bill.length === 0) return null;
  const left = t.bill.reduce((sum, b) => sum + b.remaining, 0);
  if (t.bill.every((b) => b.status === "paid")) return { tone: "paid", left: 0 };
  const touched = t.bill.some((b) => b.status !== "unpaid");
  return { tone: touched ? "partial" : "unpaid", left };
}
export const BILL_STYLE: Record<BillTone, { label: string; className: string }> = {
  paid: { label: "Settled", className: "bg-accent-soft text-accent" },
  partial: { label: "Partly settled", className: "bg-info-soft text-info" },
  unpaid: { label: "Unpaid", className: "bg-danger-soft text-danger" },
};


export const ALL_TYPES: TransactionType[] = ["income", "expense", "transfer", "split", "fronted", "settlement", "refund", "adjustment"];
