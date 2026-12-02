import { Tabs as TabsPrimitive } from "radix-ui";
import { cn } from "@/lib/utils/cn";

export interface TabDef {
  value: string;
  label: string;
}

export function Tabs({
  tabs,
  value,
  onValueChange,
  children,
}: {
  tabs: TabDef[];
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <TabsPrimitive.Root value={value} onValueChange={onValueChange}>
      <TabsPrimitive.List className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <TabsPrimitive.Trigger
            key={t.value}
            value={t.value}
            className={cn(
              "whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-[13.3px] font-semibold text-ink-faint transition-colors",
              // Arrow keys move the active tab (underlined), so no focus box is needed; the browser's box was clipped into a stray line by the scrolling row.
              "outline-none focus-visible:outline-none",
              "hover:text-ink-soft data-[state=active]:border-ink data-[state=active]:text-ink",
            )}
          >
            {t.label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {children}
    </TabsPrimitive.Root>
  );
}

export const TabPanel = TabsPrimitive.Content;
