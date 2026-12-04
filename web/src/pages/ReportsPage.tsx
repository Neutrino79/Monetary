import { useSearchParams } from "react-router-dom";
import { Tabs, TabPanel } from "@/components/ui/Tabs";
import { RangePicker } from "@/components/reports/RangePicker";
import { OverviewTab } from "@/components/reports/OverviewTab";
import { CategoriesTab } from "@/components/reports/CategoriesTab";
import { CompareTab } from "@/components/reports/CompareTab";
import { BudgetsTab } from "@/components/reports/BudgetsTab";
import { OutlookTab } from "@/components/reports/OutlookTab";
import { DEFAULT_RANGE, parseRange, rangeMonths, type ReportRange } from "@/lib/utils/reportRange";
import { usePersistedState, type PersistedSpec } from "@/lib/preferences/usePersistedState";

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "categories", label: "Categories" },
  { value: "compare", label: "Compare" },
  { value: "budgets", label: "Budgets" },
  { value: "outlook", label: "Outlook" },
];

const isTab = (value: unknown): value is string => TABS.some((t) => t.value === value);

/** The tab and range the page reopens on (`view.reports`). A link with `?tab=` or `?range=` still wins. */
const REPORTS_VIEW: PersistedSpec<{ tab: string; range: ReportRange }> = {
  version: 1,
  defaults: { tab: "overview", range: DEFAULT_RANGE },
  parse: (d) => {
    const { tab, range } = (d ?? {}) as { tab?: unknown; range?: unknown };
    return { tab: isTab(tab) ? tab : "overview", range: parseRange(typeof range === "string" ? range : null) };
  },
};

/** One page, one range: every tab reads the same stretch of months. All figures and judgements come from the API. */
export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const saved = usePersistedState("view.reports", REPORTS_VIEW);
  const range = params.has("range") ? parseRange(params.get("range")) : saved.value.range;
  const requested = params.get("tab");
  const tab = isTab(requested) ? requested : params.has("tab") ? "overview" : saved.value.tab;
  const months = rangeMonths(range);
  const set = (key: "tab" | "range", value: string) => {
    setParams((p) => { const n = new URLSearchParams(p); n.set(key, value); return n; }, { replace: true });
    saved.set({ tab: key === "tab" && isTab(value) ? value : tab, range: key === "range" ? parseRange(value) : range });
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-display font-semibold">Reports & Trends</h1>
          <p className="mt-1 text-callout text-ink-soft">What your money is doing, why, and where it is heading.</p>
        </div>
        <RangePicker value={range} onChange={(r) => set("range", r)} />
      </div>
      <Tabs tabs={TABS} value={tab} onValueChange={(t) => set("tab", t)}>
        <TabPanel value="overview"><OverviewTab months={months} /></TabPanel>
        <TabPanel value="categories"><CategoriesTab months={months} /></TabPanel>
        <TabPanel value="compare"><CompareTab range={range} /></TabPanel>
        <TabPanel value="budgets"><BudgetsTab months={months} /></TabPanel>
        <TabPanel value="outlook"><OutlookTab months={months} /></TabPanel>
      </Tabs>
    </div>
  );
}
