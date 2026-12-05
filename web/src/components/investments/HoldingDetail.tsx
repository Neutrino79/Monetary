import { useState } from "react";
import { Trash2 } from "lucide-react";
import type { Holding } from "@/types/investments";
import { ASSET_TYPE_LABELS } from "@/types/investments";
import { useHolding } from "@/hooks/queries";
import { useDeleteLot, useDeleteSale } from "@/hooks/mutations";
import { Modal, ConfirmDialog } from "@/components/ui/Dialog";
import { Badge, InlineEmpty, SkeletonRows } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { formatCurrency, formatDate } from "@/lib/utils/format";
import { gainClass, percent, signedMoney } from "./format";

type Undo = { kind: "buy" | "sale"; id: number } | null;

/** One holding: its buys (lots), sales with the lots they used, and the price history. */
export function HoldingDetail({ holding, onClose }: { holding: Holding | null; onClose: () => void }) {
  const { data, isLoading } = useHolding(holding?.id);
  const deleteLot = useDeleteLot();
  const deleteSale = useDeleteSale();
  const toast = useToast();
  const [undo, setUndo] = useState<Undo>(null);

  async function confirmUndo() {
    if (!undo) return;
    try {
      await (undo.kind === "buy" ? deleteLot : deleteSale).mutateAsync(undo.id);
      toast.show(undo.kind === "buy" ? "Buy deleted." : "Sale deleted.", { variant: "success" });
    } catch (e) {
      toast.show(e instanceof Error ? e.message : "Something went wrong.", { variant: "error" });
    }
  }

  const h = data?.holding ?? holding;
  return (
    <>
      <Modal open={!!holding} onOpenChange={(o) => !o && onClose()} size="lg" title={holding?.name ?? ""}
        subtitle={h ? `${ASSET_TYPE_LABELS[h.assetType]}${h.symbol ? ` · ${h.symbol}` : ""}` : undefined}>
        {isLoading || !data ? <SkeletonRows count={4} /> : (
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Fact label="Units held" value={data.holding.units} />
              <Fact label="Value" value={formatCurrency(data.holding.value, true)} note={data.holding.priced ? undefined : "at cost, no price yet"} />
              <Fact label="Unrealised" value={signedMoney(data.holding.unrealised)} className={gainClass(data.holding.unrealised)} />
              <Fact label="Return a year" value={percent(data.holding.xirr)} note="XIRR" />
            </div>

            <Section title="Buys">
              {data.lots.length === 0 ? <InlineEmpty>No buys yet.</InlineEmpty> : (
                <Table head={["Date", "Units", "Paid", "Left", ""]}>
                  {data.lots.map((l) => (
                    <tr key={l.id} className="border-t border-line">
                      <td className="py-2 pr-3">{formatDate(l.acquiredOn)}</td>
                      <td className="py-2 pr-3 tabular-nums">{l.units}</td>
                      <td className="py-2 pr-3 tabular-nums">{formatCurrency(l.cost, true)}</td>
                      <td className="py-2 pr-3 tabular-nums">{l.remainingUnits}</td>
                      <td className="py-2 text-right">
                        <button type="button" aria-label={`Delete buy of ${l.units} units`} onClick={() => setUndo({ kind: "buy", id: l.id })} className="rounded-control p-1.5 text-ink-faint hover:bg-paper-sunken hover:text-ink">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>

            <Section title="Sales">
              {data.sales.length === 0 ? <InlineEmpty>Nothing sold yet.</InlineEmpty> : (
                <Table head={["Date", "Units", "Received", "Gain", "Held", ""]}>
                  {data.sales.map((s) => {
                    const longTerm = s.parts.every((p) => p.longTerm);
                    const shortTerm = s.parts.every((p) => !p.longTerm);
                    return (
                      <tr key={s.id} className="border-t border-line">
                        <td className="py-2 pr-3">{formatDate(s.soldOn)}</td>
                        <td className="py-2 pr-3 tabular-nums">{s.units}</td>
                        <td className="py-2 pr-3 tabular-nums">{formatCurrency(s.proceeds, true)}</td>
                        <td className={`py-2 pr-3 tabular-nums ${gainClass(s.gain)}`}>{signedMoney(s.gain)}</td>
                        <td className="py-2 pr-3"><Badge className="bg-paper-sunken text-ink-soft">{longTerm ? "Long-term" : shortTerm ? "Short-term" : "Mixed"}</Badge></td>
                        <td className="py-2 text-right">
                          <button type="button" aria-label={`Delete sale of ${s.units} units`} onClick={() => setUndo({ kind: "sale", id: s.id })} className="rounded-control p-1.5 text-ink-faint hover:bg-paper-sunken hover:text-ink">
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </Table>
              )}
            </Section>

            <Section title="Price history">
              {data.prices.length === 0 ? <InlineEmpty>No prices yet. Add one to see the current value.</InlineEmpty> : (
                <Table head={["Date", "Price per unit"]}>
                  {data.prices.map((p) => (
                    <tr key={p.priceDate} className="border-t border-line">
                      <td className="py-2 pr-3">{formatDate(p.priceDate)}</td>
                      <td className="py-2 tabular-nums">{p.price}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={!!undo}
        onOpenChange={(o) => !o && setUndo(null)}
        title={undo?.kind === "buy" ? "Delete this buy?" : "Delete this sale?"}
        message={undo?.kind === "buy"
          ? "The money goes back to the platform's cash. A buy that was partly sold can't be deleted until its sale is."
          : "The units go back to the buys they came from, and the gain or loss it booked is removed."}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={confirmUndo}
      />
    </>
  );
}

function Fact({ label, value, note, className = "" }: { label: string; value: string; note?: string; className?: string }) {
  return (
    <div className="rounded-control bg-paper-sunken p-3">
      <div className="text-micro text-ink-faint">{label}</div>
      <div className={`ledger-figure text-body font-semibold ${className}`}>{value}</div>
      {note && <div className="text-micro text-ink-faint">{note}</div>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-caption font-bold uppercase tracking-wide text-ink-faint">{title}</h3>
      {children}
    </section>
  );
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-callout">
        <thead>
          <tr className="text-micro text-ink-faint">{head.map((h, i) => <th key={i} className="pb-1.5 pr-3 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
