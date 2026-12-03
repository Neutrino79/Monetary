import { Popover } from "radix-ui";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronUp, Columns3, GripVertical } from "lucide-react";
import { Checkbox } from "@/components/ui/Checkbox";
import { cn } from "@/lib/utils/cn";
import { columnDef, isDefaultLayout, isSized, menuGroups, moveShown, type ColumnId, type ColumnLayout } from "@/components/domain/transactionColumns";
import { segment } from "./ControlStrip";

const iconButton =
  "flex h-7 w-7 flex-none items-center justify-center rounded-control text-ink-soft hover:bg-paper-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-ink-soft";

/**
 * "Columns": choose which columns a list shows and in what order (drag the grip, or use the arrow buttons),
 * and put the layout back to standard. Widths are changed by dragging a column's edge in the table itself.
 */
export function ColumnsMenu({ layout, available, onChange, onReset }: { layout: ColumnLayout; available: ColumnId[]; onChange: (next: ColumnLayout) => void; onReset: () => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const { shown, off } = menuGroups(layout, available);
  const changed = !isDefaultLayout(layout, available);

  const move = (id: ColumnId, to: number) => onChange(moveShown(layout, available, id, to));
  function toggle(id: ColumnId, show: boolean) {
    if (columnDef(id).required) return;
    onChange({ ...layout, hidden: show ? layout.hidden.filter((h) => h !== id) : [...layout.hidden.filter((h) => h !== id), id] });
  }
  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    move(active.id as ColumnId, shown.indexOf(over.id as ColumnId));
  }

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" aria-label={changed ? `Columns, ${shown.length} shown` : "Columns"} className={cn(segment, changed && "text-accent")}>
          <Columns3 size={16} aria-hidden className={changed ? "text-accent" : "text-ink-soft"} />
          <span className="hidden lg:inline">Columns</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} className="z-50 w-[min(22rem,calc(100vw-1.5rem))] rounded-panel border border-line-strong bg-paper-raised p-4 shadow-pop">
          <div className="text-body font-semibold">Columns</div>
          <p className="mt-0.5 text-caption text-ink-faint">Ticked columns come first; drag them to reorder. Description and Amount are always shown. Drag a column&apos;s edge in the table to resize it.</p>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={shown} strategy={verticalListSortingStrategy}>
              <ul className="mt-3 flex max-h-[min(24rem,60vh)] flex-col gap-0.5 overflow-y-auto" aria-label="Columns">
                {shown.map((id, index) => (
                  <ShownRow key={id} id={id} index={index} last={shown.length - 1} onToggle={(show) => toggle(id, show)} onMove={(to) => move(id, to)} />
                ))}
                {off.map((id) => (
                  <li key={id} className="flex items-center gap-1.5 rounded-control py-1 pl-1 pr-1.5 hover:bg-paper-sunken">
                    <span aria-hidden className="h-7 w-7 flex-none" />
                    <RowLabel id={id} shown={false} onToggle={(show) => toggle(id, show)} />
                  </li>
                ))}
              </ul>
            </SortableContext>
          </DndContext>
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
            <div className="flex items-center gap-1">
              <button type="button" disabled={!isSized(layout)} onClick={() => onChange({ ...layout, widths: {} })} className="rounded-control px-2 py-1 text-callout font-semibold text-ink-soft hover:bg-paper-sunken disabled:opacity-40 disabled:hover:bg-transparent">
                Reset widths
              </button>
              <button type="button" disabled={!changed} onClick={onReset} className="rounded-control px-2 py-1 text-callout font-semibold text-ink-soft hover:bg-paper-sunken disabled:opacity-40 disabled:hover:bg-transparent">
                Reset all
              </button>
            </div>
            <Popover.Close className="rounded-control bg-ink px-4 py-2 text-callout font-semibold text-paper dark:bg-accent dark:text-accent-ink">Done</Popover.Close>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function RowLabel({ id, shown, onToggle }: { id: ColumnId; shown: boolean; onToggle: (show: boolean) => void }) {
  const def = columnDef(id);
  return (
    <label className={cn("flex min-w-0 flex-1 items-center gap-2.5 py-1", def.required ? "cursor-default" : "cursor-pointer")} title={def.hint}>
      <Checkbox checked={shown} disabled={def.required} onChange={(e) => onToggle(e.target.checked)} aria-label={def.label} />
      <span className="min-w-0">
        <span className="block truncate text-callout">{def.label}</span>
        <span className="block truncate text-micro text-ink-faint">{def.required ? "Always shown" : def.hint}</span>
      </span>
    </label>
  );
}

/** A shown column: draggable, with arrows. Hidden columns sit below, ticked off, and cannot be moved. */
function ShownRow({ id, index, last, onToggle, onMove }: { id: ColumnId; index: number; last: number; onToggle: (show: boolean) => void; onMove: (to: number) => void }) {
  const def = columnDef(id);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("flex items-center gap-1.5 rounded-control py-1 pl-1 pr-1.5", isDragging ? "relative z-10 bg-paper-sunken shadow-lift" : "hover:bg-paper-sunken")}>
      <button type="button" aria-label={`Drag ${def.label} to reorder`} className={cn(iconButton, "cursor-grab touch-none active:cursor-grabbing")} {...attributes} {...listeners}>
        <GripVertical size={15} aria-hidden />
      </button>
      <RowLabel id={id} shown onToggle={onToggle} />
      <button type="button" aria-label={`Move ${def.label} up`} disabled={index === 0} onClick={() => onMove(index - 1)} className={iconButton}>
        <ChevronUp size={15} aria-hidden />
      </button>
      <button type="button" aria-label={`Move ${def.label} down`} disabled={index === last} onClick={() => onMove(index + 1)} className={iconButton}>
        <ChevronDown size={15} aria-hidden />
      </button>
    </li>
  );
}
