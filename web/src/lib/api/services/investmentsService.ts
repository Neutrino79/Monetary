import type { MoneyDto } from "@/types/api";
import type { Holding, HoldingDetail, Lot, Platform, Portfolio, Returns, Sale, TradeInput, AssetType } from "@/types/investments";
import { http } from "@/lib/api/http";
import { fromMoney, toMajor } from "@/lib/api/mappers";

interface ReturnsDto {
  costHeld: MoneyDto; value: MoneyDto; invested: MoneyDto; realised: MoneyDto; unrealised: MoneyDto;
  priced: boolean; xirr: number | null;
}
type HoldingDto = ReturnsDto & Omit<Holding, keyof Returns>;
type PlatformDto = ReturnsDto & { id: number; name: string; cash: MoneyDto; holdings: HoldingDto[] };
interface PortfolioDto { currency: string; totals: ReturnsDto; cash: MoneyDto; platforms: PlatformDto[] }
interface LotDto { id: number; acquiredOn: string; units: string; cost: MoneyDto; remainingUnits: string; remainingCost: MoneyDto; buyEntryId: number }
interface SaleDto {
  id: number; soldOn: string; units: string; proceeds: MoneyDto; cost: MoneyDto; gain: MoneyDto;
  parts: { lotId: number; acquiredOn: string; units: string; cost: MoneyDto; longTerm: boolean }[];
}
interface DetailDto { holding: HoldingDto; lots: LotDto[]; sales: SaleDto[]; prices: { priceDate: string; price: string }[] }

const toReturns = (r: ReturnsDto): Returns => ({
  costHeld: fromMoney(r.costHeld), value: fromMoney(r.value), invested: fromMoney(r.invested),
  realised: fromMoney(r.realised), unrealised: fromMoney(r.unrealised), priced: r.priced, xirr: r.xirr,
});
const toHolding = (h: HoldingDto): Holding => ({ ...h, ...toReturns(h) });
const toPlatform = (p: PlatformDto): Platform => ({
  ...toReturns(p), id: p.id, name: p.name, cash: fromMoney(p.cash), holdings: p.holdings.map(toHolding),
});
const toLot = (l: LotDto): Lot => ({ ...l, cost: fromMoney(l.cost), remainingCost: fromMoney(l.remainingCost) });
const toSale = (s: SaleDto): Sale => ({
  ...s, proceeds: fromMoney(s.proceeds), cost: fromMoney(s.cost), gain: fromMoney(s.gain),
  parts: s.parts.map((p) => ({ ...p, cost: fromMoney(p.cost) })),
});

const trade = (t: TradeInput) => ({ units: t.units, amount: toMajor(t.amount), date: t.date, note: t.note || undefined });

export const investmentsService = {
  async portfolio(): Promise<Portfolio> {
    const d = await http.get<PortfolioDto>("/investments");
    return { currency: d.currency, totals: toReturns(d.totals), cash: fromMoney(d.cash), platforms: d.platforms.map(toPlatform) };
  },

  async holding(id: number): Promise<HoldingDetail> {
    const d = await http.get<DetailDto>(`/investments/holdings/${id}`);
    return { holding: toHolding(d.holding), lots: d.lots.map(toLot), sales: d.sales.map(toSale), prices: d.prices };
  },

  createPlatform: (name: string) => http.post<{ id: number; name: string }>("/investments/platforms", { name }),

  createHolding: (input: { platformId: number; name: string; assetType: AssetType; symbol?: string }) =>
    http.post<{ id: number; name: string }>("/investments/holdings", input),

  buy: (id: number, t: TradeInput) => http.post(`/investments/holdings/${id}/buy`, trade(t)),
  sell: (id: number, t: TradeInput) => http.post(`/investments/holdings/${id}/sell`, trade(t)),
  setPrice: (id: number, price: string, date?: string) => http.post(`/investments/holdings/${id}/prices`, { price, date }),
  deleteLot: (id: number) => http.delete(`/investments/lots/${id}`),
  deleteSale: (id: number) => http.delete(`/investments/sales/${id}`),
};
