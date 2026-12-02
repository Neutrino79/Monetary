import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Plus, RotateCcw, Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import type { Transaction, TransactionType } from "@/types";
import { useAccounts, useCategories, useFriends, useTags, useTransactionGroups, useTransactions } from "@/hooks/queries";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useLookups } from "@/hooks/useLookups";
import { formatDate, clamp } from "@/lib/utils/format";
import { monthLabel, rangeLabel, rangeToFilters, type DateRange } from "@/lib/utils/dateRange";
import { TXN_TYPE_META } from "@/lib/utils/entityVisuals";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/form";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/ui/primitives";
import { ControlStrip, FilterField, StripDate, StripFilters, StripGroup, StripSearch, type GroupOption } from "@/components/list/ControlStrip";
import { TxnBadge, TxnAmount } from "./chips";
import { ColumnsMenu } from "@/components/list/ColumnsMenu";
import { cn } from "@/lib/utils/cn";
import { usePersistedState } from "@/lib/preferences/usePersistedState";
import { TransactionForm } from "./TransactionForm";
import { renderCell } from "./TransactionCells";
import { accountText as cellAccountText, categoryText as cellCategoryText } from "./transactionCellText";
import {
  COLUMN_LAYOUT,
  clampWidth,
  columnDef,
  columnsKey,
  isSized,
  visibleColumns,
  type ColumnId,
  type ColumnLayout,
} from "./transactionColumns";
import {
  PAGE_SIZE_SPEC,
  TRANSACTION_VIEW,
  defaultTransactionView,
  isDefaultView,
  type GroupChoice,
  type SortDir,
  type SortKey,
  type TransactionView,
  type TransactionViewKey,
} from "./transactionView";
import { TxnDetailDrawer } from "./TxnDetailDrawer";

interface FilterState {
  search: string;
  range: DateRange;
  accountId: string;
  categoryId: string;
  type: string;
  friendId: string;
  tag: string;
}

const GROUP_OPTIONS: (GroupOption & { value: GroupChoice })[] = [
  { value: "none", label: "None" },
  { value: "date", label: "Day" },
  { value: "month", label: "Month" },
  { value: "category", label: "Category" },
  { value: "account", label: "Account" },
  { value: "type", label: "Type" },
  { value: "tag", label: "Tag" },
];

const selectLook = "w-full";

/** The link parameters that open a list on a specific filter. */
const LINK_PARAMS = ["category", "month", "tag", "from", "to", "date"];

type TableProps = React.ComponentProps<typeof TransactionTableInner>;

/** Opens on the filters in the link (`?category=`, `?month=`, `?date=`, `?tag=`); following another such link starts afresh. */
export function TransactionTable(props: TableProps) {
  const [params] = useSearchParams();
  return <TransactionTableInner key={params.toString()} {...props} />;
}

function TransactionTableInner({
  viewKey,
  allowedTypes,
  title,
  description,
  showTypeFilter = true,
  showCategoryFilter = true,
  showAccountFilter = true,
  showFriendFilter = false,
  addType = "expense",
  emptyTitle = "No transactions found",
  emptyDescription = "Try adjusting your filters, or add a new transaction.",
  pageSize: defaultPageSize = 12,
  headerExtra,
}: {
  /** Where this list saves its filters, sorting and grouping (one key per screen). */
  viewKey: TransactionViewKey;
  allowedTypes: TransactionType[];
  title: string;
  description: string;
  showTypeFilter?: boolean;
  showCategoryFilter?: boolean;
  showAccountFilter?: boolean;
  showFriendFilter?: boolean;
  addType?: TransactionType;
  emptyTitle?: string;
  emptyDescription?: string;
  pageSize?: number;
  /** Page-specific controls shown between the title and the toolbar (e.g. Shared's "Paid by"). */
  headerExtra?: React.ReactNode;
}) {
  const accountsQuery = useAccounts();
  const categoriesQuery = useCategories();
  const friendsQuery = useFriends();
  const tagsQuery = useTags();
  const { data: accounts = [] } = accountsQuery;
  const { data: categories = [] } = categoriesQuery;
  const { data: friends = [] } = friendsQuery;
  const { data: allTags = [] } = tagsQuery;
  const lookups = useLookups();
  const isPhone = useMediaQuery("(max-width: 640px)");

  // The date filter starts on the current month; "All time" is a deliberate choice in the filters.
  // Links from elsewhere (a budget on the Dashboard) can open the list on a category and month.
  const [params] = useSearchParams();
  // Without a link, the list reopens as the user last left it (see transactionView.ts); a link always wins
  // and is never saved over their view until they change something themselves.
  const persisted = usePersistedState(viewKey, TRANSACTION_VIEW);
  const [opening] = useState(() => {
    const fromSaved = !LINK_PARAMS.some((k) => params.has(k)) && persisted.saved;
    const view = fromSaved ? persisted.value : defaultTransactionView();
    return { view, restored: fromSaved && !isDefaultView(view) };
  });
  const [rawFilters, setFilters] = useState<FilterState>(() => {
    const { view } = opening;
    const f: FilterState = { search: "", range: view.range, accountId: view.accountId, categoryId: view.categoryId, type: view.type, friendId: view.friendId, tag: view.tag };
    const category = params.get("category");
    const month = params.get("month");
    const tag = params.get("tag");
    if (tag) {
      f.tag = tag;
      if (!month) f.range = { mode: "all" };      // a tag link is about the tag, not this month
    }
    if (category && /^\d+$/.test(category)) f.categoryId = category;
    if (month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) f.range = { mode: "month", month };
    // a run of months, from the Reports page: ?from=2026-05&to=2026-10 (the last month stops at today)
    const from = params.get("from");
    const to = params.get("to");
    const isMonth = (v: string | null): v is string => !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
    if (isMonth(from) && isMonth(to) && from <= to) {
      const r = rangeToFilters({ mode: "month", month: to });
      f.range = { mode: "custom", from: `${from}-01`, to: r.dateTo ?? `${to}-01` };
    }
    const date = params.get("date");
    if (date && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) f.range = { mode: "custom", from: date, to: date };   // one day, from the pace chart
    return f;
  });
  const [groupBy, setGroupBy] = useState<GroupChoice>(opening.view.groupBy);
  const [sortKey, setSortKey] = useState<SortKey>(opening.view.sortKey);
  const [sortDir, setSortDir] = useState<SortDir>(opening.view.sortDir);
  const pageSizePreference = usePersistedState("ui.pageSize", PAGE_SIZE_SPEC);
  const pageSize = pageSizePreference.saved ? pageSizePreference.value.size : defaultPageSize;
  /** "Filters restored" is shown until the user changes something or resets. */
  const [restoredNote, setRestoredNote] = useState(opening.restored);
  /** Only the user's own changes are saved, never a list that merely opened (from a link, or from the saved view). */
  const touched = useRef(false);

  // A saved account, category, friend or tag may have been deleted since. Hold the first request until
  // those lists are known, then leave out what no longer exists instead of asking for it.
  const refsToCheck = opening.restored && !!(rawFilters.accountId || rawFilters.categoryId || rawFilters.friendId || rawFilters.tag);
  const listsSettled = ![accountsQuery, categoriesQuery, friendsQuery, tagsQuery].some((q) => q.isPending);
  const verified = !refsToCheck || listsSettled;
  const filters = useMemo(() => {
    if (!verified || !opening.restored) return rawFilters; // a link is taken as it is; only a saved view is checked
    const next = { ...rawFilters };
    if (accountsQuery.isSuccess && next.accountId && !accounts.some((a) => String(a.id) === next.accountId)) next.accountId = "";
    if (categoriesQuery.isSuccess && next.categoryId && !categories.some((c) => String(c.id) === next.categoryId)) next.categoryId = "";
    if (friendsQuery.isSuccess && next.friendId && !friends.some((x) => String(x.id) === next.friendId)) next.friendId = "";
    if (tagsQuery.isSuccess && next.tag && !allTags.some((t) => t.name === next.tag)) next.tag = "";
    return JSON.stringify(next) === JSON.stringify(rawFilters) ? rawFilters : next;
  }, [verified, opening.restored, rawFilters, accountsQuery.isSuccess, categoriesQuery.isSuccess, friendsQuery.isSuccess, tagsQuery.isSuccess, accounts, categories, friends, allTags]);
  const skipped = opening.restored && filters !== rawFilters;
  const [page, setPage] = useState(1);
  const [addOpen, setAddOpen] = useState(false);
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);
  /** Group headers the user has folded away (this page of results only). */
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  // Wait for typing to pause before asking the server to search.
  const [search, setSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearch(filters.search.trim()), 300);
    return () => clearTimeout(t);
  }, [filters.search]);

  // Filtering, sorting, grouping and paging all happen on the server.
  const baseFilters = {
    type: filters.type && allowedTypes.includes(filters.type as TransactionType) ? [filters.type as TransactionType] : allowedTypes,
    search: search || undefined,
    ...rangeToFilters(filters.range),
    accountId: filters.accountId ? Number(filters.accountId) : undefined,
    categoryId: filters.categoryId ? Number(filters.categoryId) : undefined,
    friendId: filters.friendId ? Number(filters.friendId) : undefined,
    tag: filters.tag ? [filters.tag] : undefined,
  };
  const grouped = groupBy !== "none";
  const query = useTransactions({
    ...baseFilters,
    sort: sortKey,
    direction: sortDir,
    groupBy: grouped ? groupBy : undefined,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  }, verified);
  const groupsQuery = useTransactionGroups({ ...baseFilters, direction: sortKey === "date" ? sortDir : "desc", groupBy: grouped ? groupBy : undefined }, verified);
  const groupsByKey = new Map((groupsQuery.data ?? []).map((g) => [g.key, g]));

  const pageRows = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = clamp(page, 1, totalPages);

  // e.g. after deleting the only row on the last page
  useEffect(() => {
    if (query.data && page > totalPages) setPage(totalPages);
  }, [query.data, page, totalPages]);

  // a different set of allowed types (e.g. Shared's "Paid by") starts again from page 1
  const typesKey = allowedTypes.join(",");
  useEffect(() => setPage(1), [typesKey]);

  // Save the view after the user's own changes (the hook skips a write that changes nothing).
  const { range, accountId, categoryId, type, friendId, tag } = filters;
  const savePersisted = persisted.set;
  useEffect(() => {
    if (!touched.current) return;
    savePersisted({ range, accountId, categoryId, type, friendId, tag, groupBy, sortKey, sortDir });
  }, [savePersisted, range, accountId, categoryId, type, friendId, tag, groupBy, sortKey, sortDir]);

  function userChanged() {
    touched.current = true;
    setRestoredNote(false);
  }

  function updateFilter<K extends keyof FilterState>(key: K, value: FilterState[K]) {
    if (key !== "search") userChanged();
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  }

  /** Back to a fresh list: the current month, no filters, newest first, no grouping; and forget the saved view. */
  function resetView() {
    const fresh: TransactionView = defaultTransactionView();
    touched.current = false;
    setRestoredNote(false);
    setFilters((f) => ({ ...f, range: fresh.range, accountId: "", categoryId: "", type: "", friendId: "", tag: "" }));
    setGroupBy("none");
    setSortKey("date");
    setSortDir("desc");
    setCollapsed(new Set());
    setPage(1);
    persisted.reset();
  }

  function toggleSort(key: SortKey) {
    userChanged();
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      // numbers and dates start high-to-low, names start A-Z
      setSortDir(key === "date" || key === "amount" ? "desc" : "asc");
    }
    setPage(1);
  }

  function toggleGroup(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // The date lives in the strip, so the Filters badge counts only the rest.
  const filterCount = [filters.type, filters.accountId, filters.categoryId, filters.friendId, filters.tag].filter(Boolean).length;

  function resetFilters() {
    // Clears the filters in the panel; the date and the search box stay as they are.
    userChanged();
    setFilters((prev) => ({ ...prev, type: "", accountId: "", categoryId: "", friendId: "", tag: "" }));
    setPage(1);
  }

  function groupTitle(key: string, fallback: string): string {
    if (groupBy === "date") return formatDate(key, "long");
    if (groupBy === "month") return monthLabel(key);
    if (groupBy === "type") return TXN_TYPE_META[key as TransactionType]?.label ?? fallback;
    return fallback;
  }

  /** Phone rows have one line for both: "Food · HDFC Bank". */
  function rowSubtext(t: Transaction): string {
    return [cellCategoryText(t, lookups), cellAccountText(t, lookups)].filter((x) => x && x !== "\u2014").join(" \u00b7 ");
  }

  // The column layout (which columns, their order and widths) is saved per screen. Phones keep their list.
  const columns = usePersistedState(columnsKey(viewKey), COLUMN_LAYOUT);
  const layout = columns.value;
  const visible = visibleColumns(layout);
  const thRefs = useRef(new Map<ColumnId, HTMLTableCellElement>());
  /** Widths while a column is being dragged; saved when the drag ends. */
  const [liveWidths, setLiveWidths] = useState<Partial<Record<ColumnId, number>> | null>(null);
  const liveWidthsRef = useRef<Partial<Record<ColumnId, number>> | null>(null);
  const sized = isSized(layout) || liveWidths !== null;
  const widthOf = (id: ColumnId) => liveWidths?.[id] ?? layout.widths[id] ?? columnDef(id).defaultWidth;
  const colCount = visible.length + (sized ? 1 : 0);

  /** The width a column has on screen right now (its standard width where it cannot be measured). */
  function renderedWidth(id: ColumnId): number {
    const measured = thRefs.current.get(id)?.getBoundingClientRect().width ?? 0;
    return measured > 0 ? measured : widthOf(id);
  }
  /** The first resize freezes every column at the width it has now, so nothing jumps; later ones start from the saved widths. */
  function beginResize() {
    const base: Partial<Record<ColumnId, number>> = {};
    for (const c of visible) {
      base[c.id] = isSized(layout) ? widthOf(c.id) : clampWidth(c.id, renderedWidth(c.id));
    }
    liveWidthsRef.current = base;
    setLiveWidths(base);
  }
  function resizeTo(id: ColumnId, width: number) {
    const next = { ...(liveWidthsRef.current ?? {}), [id]: clampWidth(id, width) };
    liveWidthsRef.current = next;
    setLiveWidths(next);
  }
  /** Saves the widths of the drag in progress (plus any explicit change) and returns the table to the saved layout. */
  function commitResize(extra?: Partial<Record<ColumnId, number>>) {
    columns.set({ ...layout, widths: { ...layout.widths, ...(liveWidthsRef.current ?? {}), ...(extra ?? {}) } });
    liveWidthsRef.current = null;
    setLiveWidths(null);
  }
  const setLayout = (next: ColumnLayout) => columns.set(next);


  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-3">
        <h1 className="mr-auto text-2xl font-semibold">{title}</h1>
        <p className="sr-only">{description}</p>

        <ControlStrip className="order-last w-full sm:order-none sm:w-auto">
          <StripSearch value={filters.search} onChange={(v) => updateFilter("search", v)} placeholder="Search description or memo" />
          <StripDate value={filters.range} onChange={(r) => updateFilter("range", r)} />
          <StripFilters count={filterCount} resultCount={query.data ? total : undefined} onReset={resetFilters}>
            {showTypeFilter && (
              <FilterField label="Type">
                <Select aria-label="Type" className={selectLook} value={filters.type} onChange={(e) => updateFilter("type", e.target.value)}>
                  <option value="">All types</option>
                  {allowedTypes.map((t) => (
                    <option key={t} value={t}>
                      {TXN_TYPE_META[t].label}
                    </option>
                  ))}
                </Select>
              </FilterField>
            )}
            {showAccountFilter && (
              <FilterField label="Account">
                <Select aria-label="Account" className={selectLook} value={filters.accountId} onChange={(e) => updateFilter("accountId", e.target.value)}>
                  <option value="">All accounts</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </FilterField>
            )}
            {showCategoryFilter && (
              <FilterField label="Category">
                <Select aria-label="Category" className={selectLook} value={filters.categoryId} onChange={(e) => updateFilter("categoryId", e.target.value)}>
                  <option value="">All categories</option>
                  {categories
                    .filter((c) => !c.parentId)
                    .map((root) => (
                      <optgroup key={root.id} label={root.name}>
                        <option value={root.id}>{root.name} (all)</option>
                        {lookups.childrenOf(root.id).map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                </Select>
              </FilterField>
            )}
            {(allTags.length > 0 || filters.tag) && (
              <FilterField label="Tag">
                <Select aria-label="Tag" className={selectLook} value={filters.tag} onChange={(e) => updateFilter("tag", e.target.value)}>
                  <option value="">All tags</option>
                  {[...new Set([...allTags.map((t) => t.name), ...(filters.tag ? [filters.tag] : [])])].map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              </FilterField>
            )}
            {showFriendFilter && (
              <FilterField label="Friend">
                <Select aria-label="Friend" className={selectLook} value={filters.friendId} onChange={(e) => updateFilter("friendId", e.target.value)}>
                  <option value="">All friends</option>
                  {friends.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </Select>
              </FilterField>
            )}
          </StripFilters>
          <StripGroup
            value={groupBy}
            options={GROUP_OPTIONS}
            onChange={(v) => {
              userChanged();
              setGroupBy(v as GroupChoice);
              setCollapsed(new Set());
              setPage(1);
            }}
          />
          {!isPhone && <ColumnsMenu layout={layout} onChange={setLayout} onReset={columns.reset} />}
        </ControlStrip>

        <Button onClick={() => setAddOpen(true)}>
          <Plus size={15} /> Add {title === "Transactions" ? "transaction" : addType === "fronted" ? "friend-paid expense" : addType}
        </Button>
      </div>

      {headerExtra}

      {restoredNote && (
        <div role="status" className="mb-4 inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-full border border-line bg-paper-raised py-1 pl-3.5 pr-1.5 text-[12.5px] text-ink-soft">
          <span>
            Filters restored{rangeLabel(filters.range) ? ` · ${rangeLabel(filters.range)}` : ""}
            {skipped ? " · some saved filters no longer exist and were skipped" : ""}
          </span>
          <button type="button" onClick={resetView} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold text-ink hover:bg-paper-sunken">
            <RotateCcw size={12} aria-hidden /> Reset
          </button>
        </div>
      )}

      {groupBy === "tag" && (
        <p className="mb-3 text-[12.5px] text-ink-faint">A transaction with several tags is listed under each of them, so group counts can add up to more than the total.</p>
      )}

      <div className="overflow-hidden rounded-2xl border border-line bg-paper-raised">
        {query.isLoading || !verified ? (
          <SkeletonRows count={5} className="p-5" />
        ) : query.isError ? (
          <div className="p-5">
            <ErrorState title="Couldn't load transactions" error={query.error} onRetry={() => void query.refetch()} />
          </div>
        ) : pageRows.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={Search}
              title={emptyTitle}
              description={emptyDescription}
              action={
                filterCount > 0
                  ? { label: "Clear filters", onClick: resetFilters }
                  : filters.search
                    ? { label: "Clear search", onClick: () => setFilters((f) => ({ ...f, search: "" })) }
                    : { label: "Add a transaction", icon: Plus, onClick: () => setAddOpen(true) }
              }
            />
          </div>
        ) : (
          <>
            {!isPhone && (
            <div className="overflow-x-auto">
              <table
                className={cn("w-full border-collapse text-[13.3px]", sized && "table-fixed")}
                style={sized ? undefined : { minWidth: Math.max(704, visible.reduce((sum, c) => sum + c.minWidth, 0)) }}
              >
                {sized && (
                  <colgroup>
                    {visible.map((c) => (
                      <col key={c.id} style={{ width: widthOf(c.id) }} />
                    ))}
                    <col />
                  </colgroup>
                )}
                <thead>
                  <tr className="border-b border-line bg-paper-sunken">
                    {visible.map((c) => {
                      const resizer = (
                        <ResizeHandle
                          label={c.label}
                          width={() => renderedWidth(c.id)}
                          begin={beginResize}
                          onChange={(w) => resizeTo(c.id, w)}
                          onCommit={() => commitResize()}
                          onReset={() => isSized(layout) && commitResize({ [c.id]: c.defaultWidth })}
                        />
                      );
                      const ref = (el: HTMLTableCellElement | null) => {
                        if (el) thRefs.current.set(c.id, el);
                        else thRefs.current.delete(c.id);
                      };
                      return c.sortKey ? (
                        <SortTh key={c.id} minWidth={c.minWidth} thRef={ref} resizer={resizer} label={c.label} active={sortKey === c.sortKey} dir={sortDir} onClick={() => toggleSort(c.sortKey as SortKey)} align={c.align} />
                      ) : (
                        <Th key={c.id} minWidth={c.minWidth} thRef={ref} resizer={resizer} align={c.align} label={c.label} />
                      );
                    })}
                    {sized && <th aria-hidden className="p-0" />}
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((t, i) => {
                    const startsGroup = grouped && (i === 0 || pageRows[i - 1].groupKey !== t.groupKey);
                    const g = t.groupKey != null ? groupsByKey.get(t.groupKey) : undefined;
                    const folded = grouped && t.groupKey != null && collapsed.has(t.groupKey);
                    return (
                      <Fragment key={`${t.id}-${t.groupKey ?? ""}`}>
                        {startsGroup && (
                          <tr data-testid="group-header" className="border-b border-line bg-paper">
                            <td colSpan={colCount} className="p-0">
                              <button
                                type="button"
                                aria-expanded={!folded}
                                onClick={() => toggleGroup(t.groupKey ?? "")}
                                className="flex w-full items-center gap-2.5 px-4 py-2 text-left hover:bg-paper-sunken"
                              >
                                <ChevronDown size={14} aria-hidden className={cn("flex-none text-ink-faint transition-transform", folded && "-rotate-90")} />
                                {groupBy === "category" && t.groupKey && <span aria-hidden className="h-2 w-2 flex-none rounded-full" style={{ background: lookups.getCategory(Number(t.groupKey))?.color ?? "var(--color-ink-faint)" }} />}
                                <span className="text-[13px] font-semibold">{groupTitle(t.groupKey ?? "", g?.label ?? "")}</span>
                                {g && <span className="text-[12px] text-ink-faint">{g.count} transaction{g.count === 1 ? "" : "s"}</span>}
                              </button>
                            </td>
                          </tr>
                        )}
                        {!folded && (
                          <tr onClick={() => setSelectedTxn(t)} className="cursor-pointer border-b border-line last:border-b-0 hover:bg-paper-sunken">
                            {visible.map((c) => (
                              <td key={c.id} className={cn("px-4 py-3", c.align === "right" && "text-right", sized && "overflow-hidden", !sized && c.id === "description" && "max-w-80")}>
                                {renderCell(c.id, t, { lookups, fixed: sized, showsNotes: visible.some((v) => v.id === "notes") })}
                              </td>
                            ))}
                            {sized && <td aria-hidden className="p-0" />}
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
            {/* phones: one card-like row per transaction, so the amount is never off-screen */}
            {isPhone && (
            <ul aria-label="Transactions" className="px-4">
              {pageRows.map((t, i) => {
                const startsGroup = grouped && (i === 0 || pageRows[i - 1].groupKey !== t.groupKey);
                const g = t.groupKey != null ? groupsByKey.get(t.groupKey) : undefined;
                const folded = grouped && t.groupKey != null && collapsed.has(t.groupKey);
                return (
                  <Fragment key={`${t.id}-${t.groupKey ?? ""}`}>
                    {startsGroup && (
                      <li className="-mx-4 border-y border-line bg-paper">
                        <button type="button" aria-expanded={!folded} onClick={() => toggleGroup(t.groupKey ?? "")} className="flex w-full items-center gap-2 px-4 py-2 text-left">
                          <ChevronDown size={14} aria-hidden className={cn("flex-none text-ink-faint transition-transform", folded && "-rotate-90")} />
                          <span className="text-[13px] font-semibold">{groupTitle(t.groupKey ?? "", g?.label ?? "")}</span>
                          {g && <span className="text-[12px] text-ink-faint">{g.count}</span>}
                        </button>
                      </li>
                    )}
                    {!folded && (
                      <li className="border-b border-line last:border-b-0">
                        <button type="button" onClick={() => setSelectedTxn(t)} className="flex w-full items-start gap-3 py-3 text-left">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[14px] font-semibold">{t.description}</div>
                            <div className="truncate text-[12px] text-ink-soft">
                              {formatDate(t.date, "short")} · {rowSubtext(t)}
                            </div>
                          </div>
                          <div className="flex flex-none flex-col items-end gap-1">
                            <TxnAmount txn={t} />
                            <TxnBadge txn={t} />
                          </div>
                        </button>
                      </li>
                    )}
                  </Fragment>
                );
              })}
            </ul>
            )}
            <div className="flex items-center justify-between border-t border-line px-4 py-3">
              <span className="text-[12.5px] text-ink-soft">
                {total} transaction{total === 1 ? "" : "s"}
              </span>
              <div className="flex items-center gap-2">
                <button disabled={currentPage <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-[10px] px-3 py-1.5 text-[12.5px] font-semibold text-ink-soft hover:bg-paper-sunken disabled:opacity-40">
                  Previous
                </button>
                <span className="text-[12.5px] text-ink-soft">
                  Page {currentPage} of {totalPages}
                </span>
                <button disabled={currentPage >= totalPages} onClick={() => setPage((p) => p + 1)} className="rounded-[10px] px-3 py-1.5 text-[12.5px] font-semibold text-ink-soft hover:bg-paper-sunken disabled:opacity-40">
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <TransactionForm open={addOpen} onOpenChange={setAddOpen} initialType={addType} />
      <TxnDetailDrawer txn={selectedTxn} open={!!selectedTxn} onOpenChange={(o) => !o && setSelectedTxn(null)} />
    </div>
  );
}

const headCell = "relative h-[42px] whitespace-nowrap px-4 py-0 text-[12px] font-semibold";

/** A header cell that sorts the table: a faint up-down mark when idle, an arrow for the active column. */
function SortTh({ label, active, dir, onClick, align, thRef, resizer, minWidth }: { minWidth?: number; label: string; active: boolean; dir: "asc" | "desc"; onClick: () => void; align?: "right"; thRef?: (el: HTMLTableCellElement | null) => void; resizer?: React.ReactNode }) {
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th ref={thRef} style={{ minWidth }} aria-label={label} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"} className={cn(headCell, align === "right" ? "text-right" : "text-left")}>
      <button
        type="button"
        onClick={onClick}
        className={cn("inline-flex h-[42px] max-w-full items-center gap-1.5 hover:text-ink", active ? "text-ink" : "text-ink-soft", align === "right" && "flex-row-reverse")}
      >
        <span className="truncate">{label}</span>
        <Icon size={12} aria-hidden strokeWidth={active ? 2.6 : 2.2} className={cn("flex-none", active ? "text-ink" : "text-ink-faint/70")} />
      </button>
      {resizer}
    </th>
  );
}

function Th({ label, align, thRef, resizer, minWidth }: { minWidth?: number; label: string; align?: "right"; thRef?: (el: HTMLTableCellElement | null) => void; resizer?: React.ReactNode }) {
  return (
    <th ref={thRef} style={{ minWidth }} aria-label={label} className={cn(headCell, "text-ink-soft", align === "right" ? "text-right" : "text-left")}>
      <span className="block truncate">{label}</span>
      {resizer}
    </th>
  );
}

/**
 * The grip on a header's right edge. Drag it, or focus it and use the arrow keys (Shift for bigger steps);
 * double-click puts the column back to its standard width.
 */
function ResizeHandle({ label, width, begin, onChange, onCommit, onReset }: {
  label: string;
  width: () => number;
  begin: () => void;
  onChange: (width: number) => void;
  onCommit: () => void;
  onReset: () => void;
}) {
  function onPointerDown(e: ReactPointerEvent<HTMLSpanElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = width();
    begin();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let latest = startWidth;
    const move = (ev: PointerEvent) => {
      latest = startWidth + ev.clientX - startX;
      onChange(latest);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      onCommit();
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }
  function onKeyDown(e: ReactKeyboardEvent<HTMLSpanElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = (e.shiftKey ? 40 : 10) * (e.key === "ArrowLeft" ? -1 : 1);
    const next = width() + step;
    begin();
    onChange(next);
    onCommit();
  }
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label} column`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
      onClick={(e) => e.stopPropagation()}
      className="group absolute right-0 top-0 z-10 flex h-full w-3 cursor-col-resize touch-none select-none justify-center focus-visible:outline-none"
    >
      <span aria-hidden className="h-full w-px bg-line-strong/0 transition-colors group-hover:bg-line-strong group-focus-visible:bg-accent group-active:bg-accent" />
    </span>
  );
}
