from __future__ import annotations

from pydantic import Field

from monetary.presentation.api.schemas.common import ApiModel, MoneyOut


class PlatformCreate(ApiModel):
    name: str = Field(description="Where the money is held, e.g. 'Zerodha'. A cash account of this name is created.")


class HoldingCreate(ApiModel):
    platform_id: int = Field(description="The platform's account id")
    name: str
    asset_type: str = Field(pattern="^(stock|mutual_fund|gold|fd)$")
    symbol: str | None = None


class TradeIn(ApiModel):
    units: str = Field(description="Up to 6 decimals, e.g. '12.345'")
    amount: str = Field(description="Total paid (buy) or received (sell), major units, e.g. '5000.00'")
    date: str | None = Field(default=None, description="'YYYY-MM-DD', local time; defaults to now")
    note: str | None = None


class PriceIn(ApiModel):
    price: str = Field(description="Price per unit, up to 6 decimals, e.g. '101.2345'")
    date: str | None = Field(default=None, description="'YYYY-MM-DD'; defaults to today")


class Returns(ApiModel):
    """Numbers shared by a holding, a platform and the whole portfolio. `value` is the market value, or the
    remaining cost while `priced` is false (no price entered yet). `xirr` is a fraction (0.12 = 12 % a year),
    or null when it cannot be worked out."""
    cost_held: MoneyOut
    value: MoneyOut
    invested: MoneyOut = Field(description="Everything ever bought, including what was sold")
    realised: MoneyOut = Field(description="Gain or loss already booked by sales")
    unrealised: MoneyOut = Field(description="value - cost_held")
    priced: bool
    xirr: float | None


class HoldingOut(Returns):
    id: int
    platform_id: int
    name: str
    asset_type: str
    symbol: str | None
    units: str
    price: str | None = Field(description="Latest price per unit, or the average cost while unpriced")
    price_date: str | None
    is_active: bool


class PlatformOut(Returns):
    id: int = Field(description="The platform's cash account id")
    name: str
    cash: MoneyOut
    holdings: list[HoldingOut]


class InvestmentsOut(ApiModel):
    currency: str
    totals: Returns
    cash: MoneyOut
    platforms: list[PlatformOut]


class LotOut(ApiModel):
    id: int
    acquired_on: str
    units: str
    cost: MoneyOut
    remaining_units: str
    remaining_cost: MoneyOut
    buy_entry_id: int


class SalePartOut(ApiModel):
    lot_id: int
    acquired_on: str
    units: str
    cost: MoneyOut
    long_term: bool


class SaleOut(ApiModel):
    id: int
    sold_on: str
    units: str
    proceeds: MoneyOut
    cost: MoneyOut
    gain: MoneyOut = Field(description="Signed: proceeds - cost")
    parts: list[SalePartOut]


class PriceOut(ApiModel):
    price_date: str
    price: str


class HoldingDetailOut(ApiModel):
    holding: HoldingOut
    lots: list[LotOut]
    sales: list[SaleOut]
    prices: list[PriceOut]
