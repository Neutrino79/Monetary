from __future__ import annotations

from pydantic import AliasChoices, Field

from monetary.presentation.api.schemas.common import ApiModel, MoneyOut


class PostingOut(ApiModel):
    account_id: int
    account_name: str
    account_type: str
    side: str  # DEBIT | CREDIT
    amount: MoneyOut


class EntryOut(ApiModel):
    id: int
    description: str
    memo: str | None
    entry_type: str
    currency_code: str
    entry_date: str
    status: str
    category_id: int | None
    refund_of_id: int | None
    reversal_of_id: int | None
    reversed_by_id: int | None
    amount: MoneyOut  # the "headline" amount -- largest leg, for list views


class EntryDetailOut(EntryOut):
    postings: list[PostingOut]


class ExpenseCreate(ApiModel):
    account_id: int
    category_id: int
    amount: str = Field(description="Major units, e.g. '249.99'")
    title: str = Field(min_length=1, max_length=500)
    date: str | None = Field(default=None, description="'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM', local time")
    note: str | None = Field(default=None, max_length=2000)


class IncomeCreate(ExpenseCreate):
    pass


class RefundCreate(ApiModel):
    for_entry_id: int
    amount: str
    account_id: int | None = None
    category_id: int | None = None
    title: str | None = Field(default=None, max_length=500)
    date: str | None = None
    note: str | None = Field(default=None, max_length=2000)


class AdjustmentCreate(ApiModel):
    account_id: int
    amount: str
    side: str = Field(pattern="^(DEBIT|CREDIT)$")
    title: str = Field(min_length=1, max_length=500)
    date: str | None = None
    note: str | None = Field(default=None, max_length=2000)


class TransactionEdit(ApiModel):
    account_id: int | None = None
    category_id: int | None = None
    amount: str | None = None
    title: str | None = Field(default=None, max_length=500)
    date: str | None = None
    note: str | None = Field(default=None, max_length=2000)


class ShareIn(ApiModel):
    friend_id: int
    amount: str


class SplitCreate(ApiModel):
    account_id: int
    category_id: int
    owner_share: str = Field(description="Your own share, major units -- can be '0'")
    friend_shares: list[ShareIn] = Field(min_length=1)
    title: str = Field(min_length=1, max_length=500)
    date: str | None = None
    note: str | None = Field(default=None, max_length=2000)


class FrontedCreate(ApiModel):
    category_id: int
    friend_id: int
    amount: str
    title: str = Field(min_length=1, max_length=500)
    date: str | None = None
    note: str | None = Field(default=None, max_length=2000)


class SplitEdit(ApiModel):
    account_id: int | None = None
    category_id: int | None = None
    owner_share: str | None = None
    friend_shares: list[ShareIn] | None = None
    friend_id: int | None = None
    amount: str | None = None
    title: str | None = Field(default=None, max_length=500)
    date: str | None = None
    note: str | None = Field(default=None, max_length=2000)
    remove_linked: bool = Field(default=False, description="Also remove the payments and matches tied to this bill")


class SplitDeleteRequest(ApiModel):
    remove_linked: bool = False


class SplitParticipantOut(ApiModel):
    friend_id: int | None
    friend_name: str
    share: MoneyOut
    is_owner: bool = False


class SplitCompositionOut(ApiModel):
    entry: EntryOut
    participants: list[SplitParticipantOut]


class TransferCreate(ApiModel):
    from_account_id: int
    to_account_id: int
    amount: str
    description: str | None = Field(default=None, max_length=500)
    date: str | None = None


class TransferEdit(ApiModel):
    from_account_id: int | None = None
    to_account_id: int | None = None
    amount: str | None = None
    description: str | None = Field(default=None, max_length=500)
    date: str | None = None


class AllocationIn(ApiModel):
    bill_id: int = Field(description="The split or friend-paid entry this part of the payment is for")
    amount: str = Field(description="Major units, at most what is left on that bill")


class PairIn(ApiModel):
    owed_to_me_id: int = Field(description="A split: the friend owes you")
    owed_by_me_id: int = Field(description="A friend-paid expense: you owe the friend")
    amount: str


class SettlementCreate(ApiModel):
    friend_id: int
    account_id: int = Field(description="The account the money goes into (they pay you) or comes out of (you pay them)")
    allocations: list[AllocationIn] = Field(
        default_factory=list, description="The bills this payment settles, one direction only; may be empty when "
                                          "`matches` already cover everything")
    matches: list[PairIn] = Field(default_factory=list, description="Bills set against each other first, in the "
                                                                    "same transaction as the payment")
    date: str | None = None
    note: str | None = Field(default=None, max_length=2000)


class SettlementPlanItem(ApiModel):
    bill_id: int
    amount: str | None = Field(default=None, description="Major units; omit for everything left on the bill")


class SettlementPlanRequest(ApiModel):
    friend_id: int
    items: list[SettlementPlanItem] = Field(min_length=1)
    pairs: list[PairIn] | None = Field(default=None, description="Omit for oldest-first pairing")


class PlanPairOut(ApiModel):
    owed_to_me_id: int
    owed_by_me_id: int
    amount_points: int


class PlanAllocationOut(ApiModel):
    bill_id: int
    amount_points: int


class SettlementPlanOut(ApiModel):
    direction: str = Field(description="receive (they pay you), pay (you pay them) or none (pairs only)")
    currency: str
    amount_points: int
    owed_to_me_points: int
    owed_by_me_points: int
    pairs: list[PlanPairOut]
    allocations: list[PlanAllocationOut]


class SettlementEdit(ApiModel):
    note: str | None = Field(default=None, max_length=2000)


class SettlementAssign(ApiModel):
    allocations: list[AllocationIn] = Field(min_length=1, description="Must add up to the payment's amount")


class MatchCreate(ApiModel):
    friend_id: int
    owed_to_me_id: int = Field(description="A split: the friend owes you")
    owed_by_me_id: int = Field(description="A friend-paid expense: you owe the friend")
    amount: str


class MatchEdit(ApiModel):
    amount: str
    remove_linked: bool = Field(default=False, description="Also delete the payments tied to either bill")


# --------------------------------------------------------------------------- #
# Flat transaction API (what the web app uses)
# --------------------------------------------------------------------------- #
class SplitShareIn(ApiModel):
    friend_id: int
    share: str = Field(description="Major units, e.g. '350.00'")


class SplitShareOut(ApiModel):
    friend_id: int
    share: MoneyOut


class TransactionCreate(ApiModel):
    type: str = Field(description="income | expense | transfer | split | fronted | refund | adjustment "
                                  "(a payment between you and a friend is recorded with POST /settlements)")
    description: str | None = Field(default=None, min_length=1, max_length=500,
                                    validation_alias=AliasChoices("description", "title"))
    amount: str = Field(description="Major units. For a split this is the TOTAL bill.")
    date: str | None = Field(default=None, description="'YYYY-MM-DD' (owner's local date); defaults to now")
    memo: str | None = Field(default=None, max_length=2000, validation_alias=AliasChoices("memo", "note"))
    account_id: int | None = Field(default=None, description="Paying/receiving account; the FROM account of a transfer")
    to_account_id: int | None = None
    category_id: int | None = None
    friend_id: int | None = None
    direction: str | None = Field(default=None, description="adjustment: increase|decrease")
    your_share: str | None = Field(default=None, description="split: your own share (can be '0')")
    splits: list[SplitShareIn] | None = None
    refund_of_id: int | None = None
    tags: list[str] | None = Field(default=None, description="Free-form labels, lowercased and de-duplicated; at most 10")


class TransactionPatch(ApiModel):
    """Partial update: only the keys you send change. An explicit null `memo`
    clears it. Type can't change."""
    description: str | None = Field(default=None, min_length=1, max_length=500,
                                    validation_alias=AliasChoices("description", "title"))
    amount: str | None = None
    date: str | None = None
    memo: str | None = Field(default=None, max_length=2000, validation_alias=AliasChoices("memo", "note"))
    account_id: int | None = None
    to_account_id: int | None = None
    category_id: int | None = None
    friend_id: int | None = None
    direction: str | None = None
    your_share: str | None = None
    splits: list[SplitShareIn] | None = None
    tags: list[str] | None = Field(default=None, description="The complete new tag set; [] clears the tags, absent leaves them")
    remove_linked: bool = Field(default=False, description="Also remove the payments and matches tied to this bill")


class BillStatusOut(ApiModel):
    friend_id: int
    amount: MoneyOut = Field(description="The friend's share of this bill")
    paid: MoneyOut = Field(description="Payments tied to this bill")
    matched: MoneyOut = Field(description="Covered by matching against a bill in the other direction")
    remaining: MoneyOut
    status: str = Field(description="unpaid | partial | paid")


class TransactionOut(ApiModel):
    id: int
    type: str
    description: str
    memo: str | None
    date: str = Field(description="'YYYY-MM-DD' in the owner's timezone")
    currency: str
    status: str = Field(description="posted | reversed")
    amount: MoneyOut
    account_id: int | None
    to_account_id: int | None
    category_id: int | None
    friend_id: int | None
    direction: str | None
    your_share: MoneyOut | None
    splits: list[SplitShareOut] | None
    refund_of_id: int | None
    tags: list[str] = Field(default_factory=list, description="Sorted tag names")
    correction_of: int | None = Field(description="STRICT mode: the entry this one replaced")
    replaced_by: int | None = Field(description="STRICT mode: the entry that replaced this one")
    created_at: str
    updated_at: str
    unpaid: MoneyOut | None = Field(default=None, description="Friend-fronted only: the part not repaid to the friend yet")
    group_key: str | None = Field(default=None, description="Only when listed with `groupBy`: the group this row is in")
    bill: list[BillStatusOut] | None = Field(
        default=None, description="Split / friend-paid only: per friend, how much is paid, matched and left")
    settles_entry_id: int | None = Field(default=None, description="Settlement only: the bill this payment is for")
    payment_group: str | None = Field(default=None, description="Settlement only: entries of one payment share this")


class PaymentOut(ApiModel):
    payment_group: str | None
    transactions: list[TransactionOut]


class BillOut(ApiModel):
    entry_id: int
    friend_id: int
    type: str = Field(description="split | fronted")
    direction: str = Field(description="they_owe_you | you_owe_them")
    description: str
    date: str
    currency: str
    category_id: int | None
    paid_from_account_id: int | None = Field(default=None, description="The account you paid a split from; null for a friend-paid expense")
    paid_from_account_name: str | None = None
    amount: MoneyOut
    paid: MoneyOut
    matched: MoneyOut
    remaining: MoneyOut
    status: str = Field(description="unpaid | partial | paid")


class MatchBillOut(ApiModel):
    entry_id: int
    description: str
    date: str


class MatchOut(ApiModel):
    id: int
    friend_id: int
    amount: MoneyOut
    owed_to_me: MatchBillOut
    owed_by_me: MatchBillOut
    locked: bool = Field(description="A payment is tied to one of the bills, so the match can't change until it goes")
    created_at: str
    updated_at: str


class GroupTotalOut(ApiModel):
    currency: str
    money_in: MoneyOut = Field(description="Income and refunds in the group")
    money_out: MoneyOut = Field(description="Expenses in the group")


class TransactionGroupOut(ApiModel):
    key: str = Field(description="Matches `groupKey` on the rows. date: YYYY-MM-DD, month: YYYY-MM, "
                                 "type: the flat type, category/account: the id ('' = none)")
    label: str = Field(description="Display name; for date/month/type the key itself")
    count: int
    totals: list[GroupTotalOut] = Field(description="One entry per currency")


class TransactionGroupsOut(ApiModel):
    group_by: str
    groups: list[TransactionGroupOut]
