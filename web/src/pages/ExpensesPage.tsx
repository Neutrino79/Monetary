import { TransactionTable } from "@/components/domain/TransactionTable";
import { TRANSACTION_VIEW_KEYS } from "@/components/domain/transactionView";

export function ExpensesPage() {
  return (
    <TransactionTable
      viewKey={TRANSACTION_VIEW_KEYS.expenses}
      allowedTypes={["expense"]}
      title="Expenses"
      description="Everything you've spent. Refunds you receive are on the Income page."
      showTypeFilter={false}
      addType="expense"
      emptyTitle="No expenses recorded"
      emptyDescription="Try widening your date range, or record your first expense."
    />
  );
}
