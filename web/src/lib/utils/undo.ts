import type { NewTransactionInput, TransactionPatch } from "@/types/api";
import type { Transaction } from "@/types";

/**
 * Undo works without any server support, by putting back what was there. That is only honest for a plain
 * income, expense or transfer: a split, a payment or a refund is tied to other records (bills, matches,
 * the purchase it refunds) that a re-created copy would not be tied to, so those keep their confirm step
 * and get no Undo.
 */
export function isUndoable(t: Pick<Transaction, "type" | "status">): boolean {
  return (t.type === "income" || t.type === "expense" || t.type === "transfer") && t.status === "posted";
}

/** What to create to bring a deleted income, expense or transfer back (it gets a new id). */
export function inputFromTransaction(t: Transaction): NewTransactionInput {
  return {
    type: t.type,
    description: t.description,
    date: t.date,
    amount: t.amount,
    memo: t.memo,
    tags: t.tags,
    accountId: t.accountId,
    toAccountId: t.toAccountId,
    categoryId: t.categoryId,
  };
}

/** What to send to put an edited income, expense or transfer back the way it was. */
export function patchFromTransaction(t: Transaction): TransactionPatch {
  const { type: _type, ...rest } = inputFromTransaction(t);
  return rest;
}
