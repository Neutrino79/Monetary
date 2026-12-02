import type { PersistedSpec } from "@/lib/preferences/usePersistedState";
import type { SortKey } from "./transactionView";

/**
 * The columns a transaction list can show. Only columns that mean something to the person are offered (no
 * ids or audit timestamps). Each screen saves its own layout: which columns, in what order, how wide.
 */
export type ColumnId =
  | "date" | "description" | "type" | "category" | "account" | "friend" | "notes" | "tags"
  | "yourShare" | "billStatus" | "currency" | "amount";

export interface ColumnDef {
  id: ColumnId;
  label: string;
  /** What the column is, for the Columns menu. */
  hint: string;
  align?: "right";
  /** Present only for columns the server can sort by. */
  sortKey?: SortKey;
  /** Always shown: a list without a description or an amount is not a list of transactions. */
  required?: boolean;
  defaultVisible: boolean;
  /** Width in px when the layout is sized by hand. */
  defaultWidth: number;
  minWidth: number;
}

/** In their default left-to-right order. */
export const COLUMNS: ColumnDef[] = [
  { id: "date", label: "Date", hint: "When it happened", sortKey: "date", defaultVisible: true, defaultWidth: 120, minWidth: 90 },
  { id: "description", label: "Description", hint: "What it was", sortKey: "description", required: true, defaultVisible: true, defaultWidth: 280, minWidth: 140 },
  { id: "type", label: "Type", hint: "Expense, income, split, transfer...", defaultVisible: true, defaultWidth: 120, minWidth: 90 },
  { id: "category", label: "Category", hint: "Its category", sortKey: "category", defaultVisible: true, defaultWidth: 180, minWidth: 110 },
  { id: "account", label: "Account", hint: "The account it moved (or who paid)", sortKey: "account", defaultVisible: true, defaultWidth: 200, minWidth: 110 },
  { id: "friend", label: "Friend", hint: "Who a split, friend-paid expense or settlement involves", defaultVisible: false, defaultWidth: 170, minWidth: 100 },
  { id: "notes", label: "Notes", hint: "The memo you added", defaultVisible: false, defaultWidth: 260, minWidth: 120 },
  { id: "tags", label: "Tags", hint: "Its labels", defaultVisible: true, defaultWidth: 200, minWidth: 100 },
  { id: "yourShare", label: "Your share", hint: "Your part of a split", align: "right", defaultVisible: false, defaultWidth: 130, minWidth: 100 },
  { id: "billStatus", label: "Bill status", hint: "Paid, partly paid or unpaid, and what is left", defaultVisible: false, defaultWidth: 190, minWidth: 130 },
  { id: "currency", label: "Currency", hint: "The currency it was recorded in", defaultVisible: false, defaultWidth: 100, minWidth: 80 },
  { id: "amount", label: "Amount", hint: "How much", align: "right", sortKey: "amount", required: true, defaultVisible: true, defaultWidth: 140, minWidth: 100 },
];

const BY_ID = new Map<string, ColumnDef>(COLUMNS.map((c) => [c.id, c]));
export const columnDef = (id: ColumnId): ColumnDef => BY_ID.get(id) as ColumnDef;
const MAX_WIDTH = 900;

export interface ColumnLayout {
  /** Every column, visible or not, in display order. */
  order: ColumnId[];
  hidden: ColumnId[];
  /** Pixel widths; empty means "let the table size itself" (the default). Present means sized by hand. */
  widths: Partial<Record<ColumnId, number>>;
}

export function defaultColumnLayout(): ColumnLayout {
  return { order: COLUMNS.map((c) => c.id), hidden: COLUMNS.filter((c) => !c.defaultVisible).map((c) => c.id), widths: {} };
}

/**
 * Keeps what is still valid: unknown columns are dropped, a column added to the app since is placed after
 * the one before it in the default order (hidden unless it is shown by default), the required columns can
 * never be hidden, and widths are kept within sensible limits.
 */
export function parseColumnLayout(data: unknown): ColumnLayout | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as { order?: unknown; hidden?: unknown; widths?: unknown };
  const fallback = defaultColumnLayout();

  const order: ColumnId[] = [];
  if (Array.isArray(d.order)) for (const id of d.order) if (typeof id === "string" && BY_ID.has(id) && !order.includes(id as ColumnId)) order.push(id as ColumnId);
  const known = new Set(order);
  const added: ColumnId[] = [];
  COLUMNS.forEach((c, i) => {
    if (known.has(c.id)) return;
    added.push(c.id);
    // after the nearest earlier column of the default order that is already placed
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const pos = order.indexOf(COLUMNS[j].id);
      if (pos >= 0) { at = pos + 1; break; }
    }
    order.splice(at, 0, c.id);
  });

  const hidden = new Set<ColumnId>();
  if (Array.isArray(d.hidden)) for (const id of d.hidden) if (typeof id === "string" && BY_ID.has(id)) hidden.add(id as ColumnId);
  for (const id of added) if (!columnDef(id).defaultVisible) hidden.add(id);
  for (const c of COLUMNS) if (c.required) hidden.delete(c.id);

  const widths: ColumnLayout["widths"] = {};
  if (typeof d.widths === "object" && d.widths !== null) {
    for (const [id, w] of Object.entries(d.widths as Record<string, unknown>)) {
      if (BY_ID.has(id) && typeof w === "number" && Number.isFinite(w)) widths[id as ColumnId] = clampWidth(id as ColumnId, w);
    }
  }
  return { order: order.length ? order : fallback.order, hidden: COLUMNS.map((c) => c.id).filter((id) => hidden.has(id)), widths };
}

export function clampWidth(id: ColumnId, width: number): number {
  return Math.round(Math.min(MAX_WIDTH, Math.max(columnDef(id).minWidth, width)));
}

export const COLUMN_LAYOUT: PersistedSpec<ColumnLayout> = {
  version: 1,
  get defaults() {
    return defaultColumnLayout();
  },
  parse: parseColumnLayout,
};

/** Columns about friends and bills only make sense where split and friend-paid entries are listed. */
const SHARED_COLUMNS: ColumnId[] = ["friend", "yourShare", "billStatus"];

/**
 * The columns a screen offers: Transactions and Shared have them all; Income and Expenses leave out the
 * shared-bill ones, and Transfers also the category. The saved layout still lists every column, so nothing
 * is lost if a screen's set ever changes.
 */
export function availableColumnIds(viewKey: string): ColumnId[] {
  const screen = viewKey.replace(/^view\./, "");
  const left: ColumnId[] = screen === "income" || screen === "expenses" ? SHARED_COLUMNS : screen === "transfers" ? [...SHARED_COLUMNS, "category"] : [];
  return COLUMNS.map((c) => c.id).filter((id) => !left.includes(id));
}

const ALL_IDS: ColumnId[] = COLUMNS.map((c) => c.id);

/** The columns to draw, left to right (only those the screen offers). */
export function visibleColumns(layout: ColumnLayout, available: ColumnId[] = ALL_IDS): ColumnDef[] {
  const hidden = new Set(layout.hidden);
  return layout.order.filter((id) => available.includes(id) && !hidden.has(id)).map(columnDef);
}

/** The Columns menu's two groups: the shown columns in display order, then the hidden ones. */
export function menuGroups(layout: ColumnLayout, available: ColumnId[] = ALL_IDS): { shown: ColumnId[]; off: ColumnId[] } {
  const hidden = new Set(layout.hidden);
  const mine = layout.order.filter((id) => available.includes(id));
  return { shown: mine.filter((id) => !hidden.has(id)), off: mine.filter((id) => hidden.has(id)) };
}

/**
 * Moves a shown column to position `to` among the shown ones. Hidden columns and columns of other screens
 * keep their places in the saved order, so an arrow press always changes what the table looks like.
 */
export function moveShown(layout: ColumnLayout, available: ColumnId[], id: ColumnId, to: number): ColumnLayout {
  const { shown } = menuGroups(layout, available);
  const from = shown.indexOf(id);
  if (from < 0 || to < 0 || to >= shown.length || from === to) return layout;
  const next = [...shown];
  next.splice(from, 1);
  next.splice(to, 0, id);
  const slots = new Set(shown);
  let i = 0;
  return { ...layout, order: layout.order.map((c) => (slots.has(c) ? next[i++] : c)) };
}

/** True once any width was set by hand: the table is then laid out with fixed widths. */
export const isSized = (layout: ColumnLayout) => Object.keys(layout.widths).length > 0;

export function isDefaultLayout(layout: ColumnLayout, available: ColumnId[] = ALL_IDS): boolean {
  const d = defaultColumnLayout();
  const mine = (ids: ColumnId[]) => JSON.stringify(ids.filter((id) => available.includes(id)));
  return mine(layout.order) === mine(d.order) && mine(layout.hidden) === mine(d.hidden) && !isSized(layout);
}

/** Each list screen saves its layout under its own key: `view.income` -> `cols.income`. */
export const columnsKey = (viewKey: string) => viewKey.replace(/^view\./, "cols.");
