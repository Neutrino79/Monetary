import { useState } from "react";
import { Archive, Pencil, Plus } from "lucide-react";
import type { Category } from "@/types";
import { useCategories, useIncomeSources } from "@/hooks/queries";
import { useArchiveCategory } from "@/hooks/mutations";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Card, ErrorState, InlineEmpty, Skeleton } from "@/components/ui/primitives";
import { IncomeSourceChip } from "@/components/domain/chips";
import { CategoryForm } from "@/components/domain/CategoryForm";

/** Where money comes from: the sources you can file income under. */
export function IncomePanel() {
  const { data: sources = [], isLoading, isError, error, refetch } = useIncomeSources();
  const { data: categories = [] } = useCategories();
  const archive = useArchiveCategory();
  const toast = useToast();
  const [form, setForm] = useState<{ edit: Category | null } | null>(null);
  const [archiving, setArchiving] = useState<Category | null>(null);

  async function confirmArchive() {
    if (!archiving) return;
    try {
      await archive.mutateAsync(archiving.id);
      toast.show("Income source archived.", { variant: "success" });
    } catch (e) {
      toast.show(e instanceof Error ? e.message : "Something went wrong.", { variant: "error" });
    }
  }

  if (isLoading) return <div role="status" aria-label="Loading"><Skeleton className="h-40 w-full" /></div>;
  if (isError) return <Card><ErrorState title="Couldn't load your income sources" error={error} onRetry={() => void refetch()} /></Card>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-callout text-ink-soft">Income sources group what you earn. They have no budgets.</p>
        <Button onClick={() => setForm({ edit: null })}><Plus size={15} /> Add income source</Button>
      </div>
      <Card className="flex flex-wrap gap-3">
        {sources.length === 0 && <InlineEmpty className="w-full">No income sources yet. Add one to start recording income.</InlineEmpty>}
        {sources.map((s) => (
          <span key={s.id} className="flex items-center gap-2 rounded-full border border-line bg-paper-sunken px-3 py-1.5 text-caption">
            <IncomeSourceChip source={s} size={22} /> {s.name}
            <button type="button" aria-label={`Edit ${s.name}`} onClick={() => setForm({ edit: s })} className="text-ink-faint hover:text-ink"><Pencil size={11} /></button>
            <button type="button" aria-label={`Archive ${s.name}`} onClick={() => setArchiving(s)} className="text-ink-faint hover:text-ink"><Archive size={11} /></button>
          </span>
        ))}
      </Card>
      <CategoryForm open={form !== null} onOpenChange={(o) => !o && setForm(null)} type="INCOME" categories={categories} editingCategory={form?.edit ?? null} />
      <ConfirmDialog
        open={!!archiving}
        onOpenChange={(o) => !o && setArchiving(null)}
        title="Archive this income source?"
        message="Archived items stop showing up when adding transactions. Past transactions keep their source and history."
        confirmLabel="Archive"
        variant="primary"
        onConfirm={confirmArchive}
      />
    </div>
  );
}
