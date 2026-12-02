import type { TransactionGroupBy } from "@/types/api";
import { currentMonthRange, type DateRange } from "@/lib/utils/dateRange";
import type { PersistedSpec } from "@/lib/preferences/usePersistedState";

/**
 * What a transaction list remembers between visits: its filters (with the exact date range), sorting and
 * grouping. Search text is deliberately not saved, so a list never reopens looking empty because of an old query.
 */
export type SortKey = "date" | "description" | "amount" | "category" | "account";
export type SortDir = "asc" | "desc";
export type GroupChoice = "none" | TransactionGroupBy;

export interface TransactionView {
  range: DateRange;
  accountId: string;
  categoryId: string;
  type: string;
  friendId: string;
  tag: string;
  groupBy: GroupChoice;
  sortKey: SortKey;
  sortDir: SortDir;
}

export const SORT_KEYS: SortKey[] = ["date", "description", "amount", "category", "account"];
export const GROUP_CHOICES: GroupChoice[] = ["none", "date", "month", "category", "account", "type", "tag"];
const TYPES = ["income", "expense", "transfer", "split", "fronted", "refund", "adjustment", "settlement"];

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{0,12}$/.test(v);

export function defaultTransactionView(): TransactionView {
  return {
    range: currentMonthRange(), accountId: "", categoryId: "", type: "", friendId: "", tag: "",
    groupBy: "none", sortKey: "date", sortDir: "desc",
  };
}

/** The saved date range if it still makes sense, else null (the default month is used instead). */
function parseRange(value: unknown): DateRange | null {
  const r = value as { mode?: unknown; month?: unknown; from?: unknown; to?: unknown } | null;
  if (!r || typeof r !== "object") return null;
  if (r.mode === "all") return { mode: "all" };
  if (r.mode === "month") return typeof r.month === "string" && MONTH.test(r.month) ? { mode: "month", month: r.month } : null;
  if (r.mode === "custom") {
    const from = r.from === "" || r.from == null ? "" : r.from;
    const to = r.to === "" || r.to == null ? "" : r.to;
    if (typeof from !== "string" || typeof to !== "string") return null;
    if ((from && !DAY.test(from)) || (to && !DAY.test(to))) return null;
    if (from && to && from > to) return null;
    return { mode: "custom", from, to };
  }
  return null;
}

/** Keeps every saved field that is still valid and falls back to the default for the rest. */
export function parseTransactionView(data: unknown): TransactionView | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  const base = defaultTransactionView();
  return {
    range: parseRange(d.range) ?? base.range,
    accountId: isId(d.accountId) ? d.accountId : "",
    categoryId: isId(d.categoryId) ? d.categoryId : "",
    type: typeof d.type === "string" && TYPES.includes(d.type) ? d.type : "",
    friendId: isId(d.friendId) ? d.friendId : "",
    tag: typeof d.tag === "string" && d.tag.length <= 60 ? d.tag : "",
    groupBy: GROUP_CHOICES.includes(d.groupBy as GroupChoice) ? (d.groupBy as GroupChoice) : "none",
    sortKey: SORT_KEYS.includes(d.sortKey as SortKey) ? (d.sortKey as SortKey) : "date",
    sortDir: d.sortDir === "asc" ? "asc" : "desc",
  };
}

/** True when nothing differs from a fresh list (the current month, no filters, newest first, no grouping). */
export function isDefaultView(v: TransactionView): boolean {
  const d = defaultTransactionView();
  return (
    JSON.stringify(v.range) === JSON.stringify(d.range) &&
    v.accountId === d.accountId && v.categoryId === d.categoryId && v.type === d.type &&
    v.friendId === d.friendId && v.tag === d.tag &&
    v.groupBy === d.groupBy && v.sortKey === d.sortKey && v.sortDir === d.sortDir
  );
}

export const TRANSACTION_VIEW: PersistedSpec<TransactionView> = {
  version: 1,
  // a getter: "the current month" must be the month it is when the list opens, not when the app loaded
  get defaults() {
    return defaultTransactionView();
  },
  parse: parseTransactionView,
};

/** Preference keys of the lists built on the transaction table, one per screen. */
export const TRANSACTION_VIEW_KEYS = {
  transactions: "view.transactions",
  income: "view.income",
  expenses: "view.expenses",
  transfers: "view.transfers",
  shared: "view.shared",
} as const;
export type TransactionViewKey = (typeof TRANSACTION_VIEW_KEYS)[keyof typeof TRANSACTION_VIEW_KEYS];

/** The page-size choice in Settings (`ui.pageSize`); without one each list uses its own default. */
export const PAGE_SIZES = [12, 25, 50, 100];
export const PAGE_SIZE_SPEC: PersistedSpec<{ size: number }> = {
  version: 1,
  defaults: { size: 12 },
  parse: (d) => {
    const size = (d as { size?: unknown } | null)?.size;
    return typeof size === "number" && PAGE_SIZES.includes(size) ? { size } : null;
  },
};
