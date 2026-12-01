import { Fragment, useEffect, useMemo, useRef, useState } from "react";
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
import { cn } from "@/lib/utils/cn";
import { usePersistedState } from "@/lib/preferences/usePersistedState";
import { TransactionForm } from "./TransactionForm";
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

  function categoryText(t: Transaction): string {
    if (t.type === "transfer") return "Transfer";
    if (t.type === "settlement") return "Settlement";
    return t.categoryId ? lookups.getCategory(t.categoryId)?.name ?? "\u2014" : "\u2014";
  }
  function accountText(t: Transaction): string {
    if (t.type === "transfer") return `${lookups.getAccount(t.accountId)?.name} \u2192 ${lookups.getAccount(t.toAccountId)?.name}`;
    if (t.type === "fronted") return `${lookups.getFriend(t.friendId)?.name ?? "A friend"} paid`;
    return lookups.getAccount(t.accountId)?.name ?? "\u2014";
  }
  /** Phone rows have one line for both: "Food · HDFC Bank". */
  function rowSubtext(t: Transaction): string {
    return [categoryText(t), accountText(t)].filter((x) => x && x !== "\u2014").join(" \u00b7 ");
  }

  /** The category as its colour dot and name; transfers and settlements are neutral. */
  function categoryPill(t: Transaction) {
    const name = categoryText(t);
    if (name === "\u2014") return <span className="text-ink-faint">{name}</span>;
    const color = t.categoryId ? lookups.getCategory(t.categoryId)?.color : undefined;
    const valid = !!color && /^#[0-9a-f]{6}$/i.test(color);
    return (
      <span className="inline-flex items-center gap-2">
        <span aria-hidden className="h-2 w-2 flex-none rounded-full" style={{ background: valid ? color : "var(--color-ink-faint)" }} />
        {name}
      </span>
    );
  }

  const colCount = 7;
  const sortHead = (label: string, key: SortKey, align?: "right") => (
    <SortTh label={label} active={sortKey === key} dir={sortDir} onClick={() => toggleSort(key)} align={align} />
  );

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
              <table className="w-full min-w-176 border-collapse text-[13.3px]">
                <thead>
                  <tr className="border-b border-line bg-paper-sunken">
                    {sortHead("Date", "date")}
                    {sortHead("Description", "description")}
                    <Th>Type</Th>
                    {sortHead("Category", "category")}
                    {sortHead("Account", "account")}
                    <Th>Tags</Th>
                    {sortHead("Amount", "amount", "right")}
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
                            <td className="whitespace-nowrap px-4 py-3 text-ink-soft">{formatDate(t.date)}</td>
                            <td className="max-w-80 px-4 py-3">
                              <div className="font-semibold">{t.description}</div>
                              {t.memo && <div title={t.memo} className="truncate text-[12px] text-ink-soft">{t.memo.split(/\r?\n/)[0]}</div>}
                            </td>
                            <td className="px-4 py-3"><TxnBadge txn={t} /></td>
                            <td className="px-4 py-3">{categoryPill(t)}</td>
                            <td className="px-4 py-3 text-ink-soft">{accountText(t)}</td>
                            <td className="px-4 py-3">
                              {t.tags.length > 0 ? (
                                <div className="flex flex-wrap gap-1" aria-label="Tags">
                                  {t.tags.map((tag) => (
                                    <span key={tag} className="rounded-full bg-paper-sunken px-2 py-px text-[11.5px] text-ink-soft">{tag}</span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-ink-faint">{"—"}</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <TxnAmount txn={t} />
                            </td>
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

/** A header cell that sorts the table: a faint up-down mark when idle, an arrow for the active column. */
function SortTh({ label, active, dir, onClick, align }: { label: string; active: boolean; dir: "asc" | "desc"; onClick: () => void; align?: "right" }) {
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"} className={cn("whitespace-nowrap px-4 py-0 text-[12px] font-semibold", align === "right" ? "text-right" : "text-left")}>
      <button
        type="button"
        onClick={onClick}
        className={cn("inline-flex h-[42px] items-center gap-1.5 hover:text-ink", active ? "text-ink" : "text-ink-soft", align === "right" && "flex-row-reverse")}
      >
        {label}
        <Icon size={12} aria-hidden strokeWidth={active ? 2.6 : 2.2} className={active ? "text-ink" : "text-ink-faint/70"} />
      </button>
    </th>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="h-[42px] whitespace-nowrap px-4 text-left text-[12px] font-semibold text-ink-soft">{children}</th>;
}
