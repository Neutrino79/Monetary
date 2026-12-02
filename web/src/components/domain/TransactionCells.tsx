import type { Transaction } from "@/types";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { TxnAmount, TxnBadge } from "./chips";
import { BILL_STYLE, DASH, accountText, billSummary, categoryText, friendNames, type Lookups } from "./transactionCellText";
import type { ColumnId } from "./transactionColumns";

const dash = <span className="text-ink-faint" aria-label="none">{DASH}</span>;

/** How a cell is drawn. `fixed`: the column has a set width, so long text is cut with "..." (the full text is its tooltip). */
export interface CellContext {
  lookups: Lookups;
  fixed: boolean;
  /** The Notes column is shown, so the description does not repeat the memo under it. */
  showsNotes: boolean;
}

function textCell(value: string, ctx: CellContext, className?: string) {
  return <span title={ctx.fixed ? value : undefined} className={cn(ctx.fixed && "block truncate", className)}>{value}</span>;
}

/** The category as its colour dot and name; transfers and settlements are neutral. */
function categoryCell(t: Transaction, ctx: CellContext) {
  const name = categoryText(t, ctx.lookups);
  if (name === DASH) return dash;
  const color = t.categoryId ? ctx.lookups.getCategory(t.categoryId)?.color : undefined;
  const valid = !!color && /^#[0-9a-f]{6}$/i.test(color);
  return (
    <span className="inline-flex max-w-full items-center gap-2" title={ctx.fixed ? name : undefined}>
      <span aria-hidden className="h-2 w-2 flex-none rounded-full" style={{ background: valid ? color : "var(--color-ink-faint)" }} />
      <span className={cn(ctx.fixed && "truncate")}>{name}</span>
    </span>
  );
}

/** The content of one cell. Every column answers for every transaction type: a dash where it does not apply. */
export function renderCell(id: ColumnId, t: Transaction, ctx: CellContext): React.ReactNode {
  switch (id) {
    case "date":
      return <span className="whitespace-nowrap text-ink-soft">{formatDate(t.date)}</span>;
    case "description":
      return (
        <div className="min-w-0">
          <div className={cn("font-semibold", ctx.fixed && "truncate")} title={ctx.fixed ? t.description : undefined}>{t.description}</div>
          {!ctx.showsNotes && t.memo && <div title={t.memo} className="truncate text-[12px] text-ink-soft">{t.memo.split(/\r?\n/)[0]}</div>}
        </div>
      );
    case "type":
      return <TxnBadge txn={t} />;
    case "category":
      return categoryCell(t, ctx);
    case "account":
      return textCell(accountText(t, ctx.lookups), ctx, "text-ink-soft");
    case "friend": {
      const names = friendNames(t, ctx.lookups);
      if (names.length === 0) return dash;
      const text = names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ");
      return <span title={names.join(", ")} className={cn("text-ink-soft", ctx.fixed && "block truncate")}>{text}</span>;
    }
    case "notes":
      return t.memo ? <span title={t.memo} className={cn("text-ink-soft", ctx.fixed ? "block truncate" : "line-clamp-2")}>{t.memo.replace(/\s*\r?\n\s*/g, " ")}</span> : dash;
    case "tags":
      return t.tags.length > 0 ? (
        <div className="flex flex-wrap gap-1" aria-label="Tags">
          {t.tags.map((tag) => (
            <span key={tag} className="rounded-full bg-paper-sunken px-2 py-px text-[11.5px] text-ink-soft">{tag}</span>
          ))}
        </div>
      ) : dash;
    case "yourShare":
      return t.type === "split" && t.yourShare != null ? <span className="ledger-figure">{formatCurrency(t.yourShare)}</span> : dash;
    case "billStatus": {
      const bill = billSummary(t);
      if (!bill) return dash;
      const style = BILL_STYLE[bill.tone];
      return (
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold", style.className)}>{style.label}</span>
          {bill.left > 0 && <span className="text-[11.5px] text-ink-soft">{formatCurrency(bill.left)} left</span>}
        </span>
      );
    }
    case "currency":
      return <span className="text-ink-soft">{t.currency}</span>;
    case "amount":
      return <TxnAmount txn={t} />;
  }
}

