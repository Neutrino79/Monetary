import { TransactionTable } from "@/components/domain/TransactionTable";
import { TRANSACTION_VIEW_KEYS } from "@/components/domain/transactionView";

export function TransfersPage() {
  return (
    <TransactionTable
      viewKey={TRANSACTION_VIEW_KEYS.transfers}
      allowedTypes={["transfer"]}
      title="Transfers"
      description="Money moved between your own accounts."
      showTypeFilter={false}
      showCategoryFilter={false}
      addType="transfer"
      emptyTitle="No transfers recorded"
      emptyDescription="Try widening your date range, or move money between accounts for the first time."
    />
  );
}
