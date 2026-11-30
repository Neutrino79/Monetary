import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/Toast";
import { invalidateLedger } from "@/hooks/mutations";

/**
 * Shows a success toast with an Undo button. `undo` puts the change back; the ledger is refreshed afterwards and
 * the person is told whether it worked. It does not depend on the screen that made the change still being open.
 */
export function useUndo() {
  const toast = useToast();
  const qc = useQueryClient();
  return useCallback(
    (message: string, undo: () => Promise<unknown>) => {
      toast.show(message, {
        variant: "success",
        action: {
          label: "Undo",
          onClick: () => {
            void (async () => {
              try {
                await undo();
                await invalidateLedger(qc);
                toast.show("Undone.", { variant: "success" });
              } catch (e) {
                await invalidateLedger(qc);
                toast.show(`Couldn't undo: ${e instanceof Error ? e.message : "something went wrong."}`, { variant: "error" });
              }
            })();
          },
        },
      });
    },
    [toast, qc],
  );
}
