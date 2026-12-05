/** Investments as the app uses them: money in major units (rupees, dollars), units and prices as the decimal text the server keeps. */

export type AssetType = "stock" | "mutual_fund" | "gold" | "fd";

export const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  mutual_fund: "Mutual fund",
  stock: "Stock",
  gold: "Gold",
  fd: "Fixed deposit",
};

/** What a holding, a platform and the whole portfolio share. `xirr` is a fraction (0.12 = 12 % a year). */
export interface Returns {
  costHeld: number;
  value: number;
  invested: number;
  realised: number;
  unrealised: number;
  /** False until a price is entered; `value` is then the cost. */
  priced: boolean;
  xirr: number | null;
}

export interface Holding extends Returns {
  id: number;
  platformId: number;
  name: string;
  assetType: AssetType;
  symbol: string | null;
  units: string;
  price: string | null;
  priceDate: string | null;
  isActive: boolean;
}

export interface Platform extends Returns {
  /** The platform's cash account id. */
  id: number;
  name: string;
  cash: number;
  holdings: Holding[];
}

export interface Portfolio {
  currency: string;
  totals: Returns;
  cash: number;
  platforms: Platform[];
}

export interface Lot {
  id: number;
  acquiredOn: string;
  units: string;
  cost: number;
  remainingUnits: string;
  remainingCost: number;
  buyEntryId: number;
}

export interface SalePart {
  lotId: number;
  acquiredOn: string;
  units: string;
  cost: number;
  longTerm: boolean;
}

export interface Sale {
  id: number;
  soldOn: string;
  units: string;
  proceeds: number;
  cost: number;
  gain: number;
  parts: SalePart[];
}

export interface PricePoint {
  priceDate: string;
  price: string;
}

export interface HoldingDetail {
  holding: Holding;
  lots: Lot[];
  sales: Sale[];
  prices: PricePoint[];
}

/** What a buy or a sell sends: units and the total paid or received. */
export interface TradeInput {
  units: string;
  amount: number;
  date?: string;
  note?: string;
}
