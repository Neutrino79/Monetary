import { useState } from "react";
import { Plus, PiggyBank, LineChart } from "lucide-react";
import type { Holding, Platform, Returns } from "@/types/investments";
import { ASSET_TYPE_LABELS } from "@/types/investments";
import { usePortfolio } from "@/hooks/queries";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState, ErrorState, SkeletonCards } from "@/components/ui/primitives";
import { HoldingDetail } from "@/components/investments/HoldingDetail";
import { HoldingForm, PlatformForm, PriceForm, TradeForm } from "@/components/investments/InvestmentForms";
import { gainClass, gainShare, percent, signedMoney } from "@/components/investments/format";
import { formatCurrency } from "@/lib/utils/format";

type Trade = { kind: "buy" | "sell"; holding: Holding; cash: number };

export function InvestmentsPage() {
  const { data, isLoading, isError, error, refetch } = usePortfolio();
  const [platformOpen, setPlatformOpen] = useState(false);
  const [addingTo, setAddingTo] = useState<Platform | null>(null);
  const [trade, setTrade] = useState<Trade | null>(null);
  const [pricing, setPricing] = useState<Holding | null>(null);
  const [detail, setDetail] = useState<Holding | null>(null);

  if (isLoading) return <SkeletonCards />;
  if (isError || !data) return <Card><ErrorState title="Couldn't load your investments" error={error} onRetry={() => void refetch()} /></Card>;

  const totals = data.totals;
  const anyHolding = data.platforms.some((p) => p.holdings.length > 0);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-display font-semibold">Investments</h1>
          <p className="mt-1 text-callout text-ink-soft">Mutual funds, stocks, gold and FDs, with what they are worth and what they have earned.</p>
        </div>
        <Button onClick={() => setPlatformOpen(true)}><Plus size={15} /> Add platform</Button>
      </div>

      {data.platforms.length === 0 ? (
        <Card>
          <EmptyState icon={PiggyBank} title="No investments yet"
            description="Add the place you invest through, such as Zerodha or a fund app. Move money into it with a transfer, then record what you buy."
            action={{ label: "Add a platform", icon: Plus, onClick: () => setPlatformOpen(true) }} />
        </Card>
      ) : (
        <>
          {anyHolding && <Summary totals={totals} cash={data.cash} />}
          <div className="mt-6 flex flex-col gap-5">
            {data.platforms.map((p) => (
              <PlatformCard key={p.id} platform={p}
                onAddHolding={() => setAddingTo(p)}
                onBuy={(h) => setTrade({ kind: "buy", holding: h, cash: p.cash })}
                onSell={(h) => setTrade({ kind: "sell", holding: h, cash: p.cash })}
                onPrice={setPricing} onOpen={setDetail} />
            ))}
          </div>
        </>
      )}

      <PlatformForm open={platformOpen} onOpenChange={setPlatformOpen} />
      <HoldingForm open={!!addingTo} onOpenChange={(o) => !o && setAddingTo(null)} platform={addingTo} />
      <TradeForm open={!!trade} onOpenChange={(o) => !o && setTrade(null)} kind={trade?.kind ?? "buy"} holding={trade?.holding ?? null} cash={trade?.cash ?? 0} />
      <PriceForm open={!!pricing} onOpenChange={(o) => !o && setPricing(null)} holding={pricing} />
      <HoldingDetail holding={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

function Summary({ totals, cash }: { totals: Returns; cash: number }) {
  const share = gainShare(totals.unrealised, totals.costHeld);
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Tile label="Current value" value={formatCurrency(totals.value, true)} note={totals.priced ? undefined : "some at cost, no price yet"} />
      <Tile label="Invested" value={formatCurrency(totals.costHeld, true)} note="cost of what you hold" />
      <Tile label="Unrealised" value={signedMoney(totals.unrealised)} note={share == null ? undefined : percent(share)} className={gainClass(totals.unrealised)} />
      <Tile label="Realised" value={signedMoney(totals.realised)} note="from sales" className={gainClass(totals.realised)} />
      <Tile label="Return a year" value={percent(totals.xirr)} note={totals.xirr == null ? "needs 30+ days and a price" : `XIRR · ${formatCurrency(cash)} cash waiting`} className={totals.xirr == null ? "" : gainClass(totals.xirr)} />
    </div>
  );
}

function Tile({ label, value, note, className = "" }: { label: string; value: string; note?: string; className?: string }) {
  return (
    <Card className="flex flex-col gap-0.5 p-4">
      <div className="text-micro text-ink-faint">{label}</div>
      <div className={`ledger-figure text-title ${className}`}>{value}</div>
      {note && <div className="text-micro text-ink-faint">{note}</div>}
    </Card>
  );
}

function PlatformCard({ platform: p, onAddHolding, onBuy, onSell, onPrice, onOpen }: {
  platform: Platform; onAddHolding: () => void; onBuy: (h: Holding) => void; onSell: (h: Holding) => void; onPrice: (h: Holding) => void; onOpen: (h: Holding) => void;
}) {
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className="truncate text-body font-semibold">{p.name}</h2>
          <div className="text-micro text-ink-faint">
            {formatCurrency(p.cash, true)} cash · {p.holdings.length} {p.holdings.length === 1 ? "holding" : "holdings"}
            {p.holdings.length > 0 && <> · value {formatCurrency(p.value, true)} · <span className={gainClass(p.unrealised)}>{signedMoney(p.unrealised)}</span> · {percent(p.xirr)} a year</>}
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={onAddHolding}><Plus size={13} /> Add holding</Button>
      </div>
      {p.holdings.length === 0 ? (
        <EmptyState icon={LineChart} title="Nothing held here yet"
          description={p.cash > 0 ? "Add a fund, stock, gold or FD, then record what you bought." : "Transfer money to this platform from the Transfers page, then add what you buy."}
          action={{ label: "Add a holding", icon: Plus, onClick: onAddHolding }} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-callout">
            <thead>
              <tr className="text-micro text-ink-faint">
                <th className="px-5 py-2 font-medium">Holding</th>
                <th className="px-3 py-2 text-right font-medium">Units</th>
                <th className="px-3 py-2 text-right font-medium">Price</th>
                <th className="px-3 py-2 text-right font-medium">Value</th>
                <th className="px-3 py-2 text-right font-medium">Gain</th>
                <th className="px-3 py-2 text-right font-medium">A year</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody>
              {p.holdings.map((h) => {
                const share = gainShare(h.unrealised, h.costHeld);
                return (
                  <tr key={h.id} className="border-t border-line">
                    <td className="px-5 py-3">
                      <button type="button" onClick={() => onOpen(h)} className="block max-w-[16rem] truncate text-left font-semibold hover:underline">{h.name}</button>
                      <Badge className="mt-1 bg-paper-sunken text-ink-soft">{ASSET_TYPE_LABELS[h.assetType]}</Badge>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{h.units}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {h.price ?? "—"}
                      {!h.priced && <div className="text-micro text-ink-faint">avg cost</div>}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatCurrency(h.value, true)}</td>
                    <td className={`px-3 py-3 text-right tabular-nums ${gainClass(h.unrealised)}`}>
                      {h.costHeld === 0 ? "—" : signedMoney(h.unrealised)}
                      {share != null && <div className="text-micro">{percent(share)}</div>}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{percent(h.xirr)}</td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1.5">
                        <Button variant="secondary" size="sm" onClick={() => onBuy(h)}>Buy</Button>
                        <Button variant="secondary" size="sm" onClick={() => onSell(h)} disabled={h.units === "0"}>Sell</Button>
                        <Button variant="ghost" size="sm" onClick={() => onPrice(h)}>Price</Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
