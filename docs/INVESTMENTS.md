# Investments (design)

Status: in development on `feat/investments`. This is the design the code follows; keep it in sync with the code.

## Goal

Track mutual funds, stocks, gold and FDs next to the everyday ledger: what you put in, what it is worth now,
what you made, and the annualised return (XIRR). Everything stays in the ledger's **home currency** (no exchange
rates); a foreign holding is recorded at what it cost in home currency, so its gain includes currency movement.

## Model

| Thing | What it is | Stored as |
|-------|------------|-----------|
| **Platform** | Zerodha, Groww, a gold app, a bank holding an FD. Holds cash. | An ordinary `ASSET` account (the cash) plus a hidden `ASSET` account "`<name>` holdings" that carries the cost of what is held. A row in `investment_platform` links the two. |
| **Holding** | One investment inside a platform: a fund, a stock, gold, an FD. | `holding` row (`asset_type`: `stock`, `mutual_fund`, `gold`, `fd`). |
| **Lot** | One buy. Remembers units, cost and what is left of it. | `lot` row, linked to the buy's journal entry. |
| **Sale** | One sell, split over the lots it used. | `sale` + `sale_lot` rows, linked to its journal entries. |
| **Price** | A unit price on a date. History is kept, never overwritten. | `holding_price` row. |

Money flow, all with existing entry types, so reports, the transaction lists and net worth keep working:

- **Fund the platform**: a normal transfer from your bank to the platform's cash account.
- **Buy**: a `TRANSFER` from the platform cash account to its holdings account for the amount paid, and a new lot.
- **Sell**: a `TRANSFER` from the holdings account back to cash for the **cost** of the units sold (FIFO), plus, when
  proceeds differ from cost, an income entry ("Investment gains") or an expense entry ("Investment losses") in the
  cash account for the difference. The two categories are created on first use.
- The ledger therefore carries investments **at cost**. Market value and unrealised gain are computed from prices
  and shown on the Investments page; they are not posted as transactions.

Entries created by an investment are locked: they cannot be edited or deleted from the transaction screens. They
are undone from the Investments page (delete the buy or the sale), which is available in DIRECT ledger mode only.

## Numbers

- Units are stored as integers in millionths (`units_micro`), prices per unit in millionths of a major unit
  (`price_micro`); money is the ledger's usual integer points. No floats anywhere in stored values.
- **Cost method: FIFO.** A sell uses the oldest lots first. The cost taken from a partly used lot is
  `remaining_cost * units_sold / remaining_units` rounded half up, and the last units of a lot take whatever
  cost is left, so costs always add up exactly.
- **Value**: `units * latest price`. Without any price the holding is valued at its remaining cost, and the page
  says so.
- **Gain**: unrealised = value - remaining cost; realised = proceeds - cost taken, kept on each sale.
- **Long-term / short-term**: each `sale_lot` keeps the lot's buy date, so the holding period of every sold unit is known.
- **XIRR**: the annualised rate that makes the dated cash flows net to zero. Flows are `-cost` on each buy date,
  `+proceeds` on each sale date and `+current value` today. It is computed per holding, per platform and for the
  portfolio from the holdings' flows. It is shown as "not enough data" with less than two flows of opposite sign
  or a holding period under 30 days (an annualised rate over a few days is noise).

## API (under `/api/v0.5/investments`)

| Method and path | Purpose |
|-----------------|---------|
| `GET /investments` | Portfolio summary: totals, XIRR, and every platform with its holdings. |
| `POST /investments/platforms` | Create a platform (cash account + hidden holdings account). |
| `POST /investments/holdings` | Add a holding to a platform. |
| `GET /investments/holdings/{id}` | One holding with its lots, sales and price history. |
| `POST /investments/holdings/{id}/buy` | Record a buy (`units`, `amount`, `date`). |
| `POST /investments/holdings/{id}/sell` | Record a sell (`units`, `amount` = proceeds, `date`). |
| `POST /investments/holdings/{id}/prices` | Record a unit price for a date. |
| `DELETE /investments/lots/{id}` | Undo a buy that has not been sold from. |
| `DELETE /investments/sales/{id}` | Undo a sale and give the lots their units back. |

Schema change: migration 5 adds the tables above (no change to existing tables).

## Web

`/investments` (sidebar group "Wealth"): summary tiles for the whole portfolio, then one card per platform with its
cash, returns and a table of holdings (buy, sell and price actions). Opening a holding shows its buys, its sales
with short/long-term and the price history, and lets you delete a buy or a sale. Code: `pages/InvestmentsPage.tsx`,
`components/investments/`, `lib/api/services/investmentsService.ts`. Every ledger mutation also refreshes the
`investments` queries, so a transfer into a platform shows up in its cash straight away.

## Later steps on this branch

1. **FDs**: create from a normal account with rate, start date, maturity date and payout type; accrued value; a
   "Mature FD" action that returns principal plus interest and posts the interest as income.
2. **Dividends and interest** as income on a holding, included in XIRR.
3. **SIPs**: a plan (fund, amount, day of month, source account) that raises a monthly reminder to confirm the
   real units and price; needs a small recurring-reminder mechanism.
4. Net worth on market value instead of cost.

## Not in scope

Live price feeds, tax reports, multiple currencies, brokerage charges as separate lines (enter the all-in amount).
