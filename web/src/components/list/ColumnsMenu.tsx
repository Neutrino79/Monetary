import { Popover } from "radix-ui";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronUp, Columns3, GripVertical } from "lucide-react";
import { Checkbox } from "@/components/ui/Checkbox";
import { cn } from "@/lib/utils/cn";
import { COLUMNS, columnDef, isDefaultLayout, isSized, type ColumnId, type ColumnLayout } from "@/components/domain/transactionColumns";
import { segment } from "./ControlStrip";

const iconButton =
  "flex h-7 w-7 flex-none items-center justify-center rounded-[8px] text-ink-soft hover:bg-paper-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-ink-soft";

/**
 * "Columns": choose which columns a list shows and in what order (drag the grip, or use the arrow buttons),
 * and put the layout back to standard. Widths are changed by dragging a column's edge in the table itself.
 */
export function ColumnsMenu({ layout, onChange, onReset }: { layout: ColumnLayout; onChange: (next: ColumnLayout) => void; onReset: () => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const hidden = new Set(layout.hidden);
  const shown = COLUMNS.length - layout.hidden.length;
  const changed = !isDefaultLayout(layout);

  function move(id: ColumnId, to: number) {
    const from = layout.order.indexOf(id);
    if (to < 0 || to >= layout.order.length || from < 0) return;
    onChange({ ...layout, order: arrayMove(layout.order, from, to) });
  }
  function toggle(id: ColumnId, show: boolean) {
    if (columnDef(id).required) return;
    onChange({ ...layout, hidden: show ? layout.hidden.filter((h) => h !== id) : layout.order.filter((o) => hidden.has(o) || o === id) });
  }
  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const to = layout.order.indexOf(over.id as ColumnId);
    move(active.id as ColumnId, to);
  }

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" aria-label={changed ? `Columns, ${shown} shown` : "Columns"} className={cn(segment, changed && "text-accent")}>
          <Columns3 size={16} aria-hidden className={changed ? "text-accent" : "text-ink-soft"} />
          <span className="hidden lg:inline">Columns</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} className="z-50 w-[min(22rem,calc(100vw-1.5rem))] rounded-[14px] border border-line-strong bg-paper-raised p-4 shadow-xl">
          <div className="text-[14px] font-semibold">Columns</div>
          <p className="mt-0.5 text-[12px] text-ink-faint">Tick the ones to show and drag to reorder. Description and Amount are always shown. Drag a column&apos;s edge in the table to resize it.</p>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={layout.order} strategy={verticalListSortingStrategy}>
              <ul className="mt-3 flex max-h-[min(24rem,60vh)] flex-col gap-0.5 overflow-y-auto" aria-label="Columns">
                {layout.order.map((id, index) => (
                  <ColumnRow key={id} id={id} index={index} last={layout.order.length - 1} shown={!hidden.has(id)} onToggle={(show) => toggle(id, show)} onMove={(to) => move(id, to)} />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
            <div className="flex items-center gap-1">
              <button type="button" disabled={!isSized(layout)} onClick={() => onChange({ ...layout, widths: {} })} className="rounded-[8px] px-2 py-1 text-[13px] font-semibold text-ink-soft hover:bg-paper-sunken disabled:opacity-40 disabled:hover:bg-transparent">
                Reset widths
              </button>
              <button type="button" disabled={!changed} onClick={onReset} className="rounded-[8px] px-2 py-1 text-[13px] font-semibold text-ink-soft hover:bg-paper-sunken disabled:opacity-40 disabled:hover:bg-transparent">
                Reset all
              </button>
            </div>
            <Popover.Close className="rounded-[10px] bg-ink px-4 py-2 text-[13px] font-semibold text-paper dark:bg-accent dark:text-accent-ink">Done</Popover.Close>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ColumnRow({ id, index, last, shown, onToggle, onMove }: { id: ColumnId; index: number; last: number; shown: boolean; onToggle: (show: boolean) => void; onMove: (to: number) => void }) {
  const def = columnDef(id);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("flex items-center gap-1.5 rounded-[10px] py-1 pl-1 pr-1.5", isDragging ? "relative z-10 bg-paper-sunken shadow-md" : "hover:bg-paper-sunken")}>
      <button type="button" aria-label={`Drag ${def.label} to reorder`} className={cn(iconButton, "cursor-grab touch-none active:cursor-grabbing")} {...attributes} {...listeners}>
        <GripVertical size={15} aria-hidden />
      </button>
      <label className={cn("flex min-w-0 flex-1 items-center gap-2.5 py-1", def.required ? "cursor-default" : "cursor-pointer")} title={def.hint}>
        <Checkbox checked={shown} disabled={def.required} onChange={(e) => onToggle(e.target.checked)} aria-label={def.label} />
        <span className="min-w-0">
          <span className="block truncate text-[13.3px]">{def.label}</span>
          <span className="block truncate text-[11.5px] text-ink-faint">{def.required ? "Always shown" : def.hint}</span>
        </span>
      </label>
      <button type="button" aria-label={`Move ${def.label} up`} disabled={index === 0} onClick={() => onMove(index - 1)} className={iconButton}>
        <ChevronUp size={15} aria-hidden />
      </button>
      <button type="button" aria-label={`Move ${def.label} down`} disabled={index === last} onClick={() => onMove(index + 1)} className={iconButton}>
        <ChevronDown size={15} aria-hidden />
      </button>
    </li>
  );
}
