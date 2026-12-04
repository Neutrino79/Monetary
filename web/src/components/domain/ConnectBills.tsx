import { useMemo, useState } from "react";
import { Checkbox } from "@/components/ui/Checkbox";
import type { BillMatch, Friend } from "@/types";
import { useFriendBills, useFriendMatches } from "@/hooks/queries";
import { useCreateMatch, useDeleteMatch, useUpdateMatch } from "@/hooks/mutations";
import { ApiError } from "@/lib/api/errors";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Modal } from "@/components/ui/Dialog";
import { PairBoard, type BoardBill, type BoardPair } from "@/components/domain/PairBoard";

const cents = (n: number) => Math.round(n * 100);

/**
 * The Connect screen: what you owe a friend on the left, what they owe you on the right, and a line between two
 * bills that cancel each other. Nothing is paid and their balance does not change; each bill just shows that much
 * less left. Connections can be changed or removed here, unless a payment already rests on them (then removing
 * one also deletes those payments, after a confirmation). Fully connected bills are hidden unless asked for.
 */
export function ConnectBills({ friend, open, onOpenChange }: { friend: Friend | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data: allBills = [] } = useFriendBills(open ? friend?.id : undefined, false);
  const { data: matches = [] } = useFriendMatches(open ? friend?.id : undefined);
  const create = useCreateMatch();
  const update = useUpdateMatch();
  const remove = useDeleteMatch();
  const toast = useToast();
  const [showAll, setShowAll] = useState(false);
  /** A change the server refused because payments rest on the connection; asks before deleting them. */
  const [locked, setLocked] = useState<{ message: string; retry: () => Promise<void> } | null>(null);

  const board = useMemo(() => {
    const sorted = [...allBills].sort((a, b) => a.date.localeCompare(b.date) || a.entryId - b.entryId);
    const visible = sorted.filter((b) => b.remaining > 0 || (showAll && b.matched > 0));
    const toBoard = (b: (typeof sorted)[number]): BoardBill => ({ id: b.entryId, description: b.description, date: b.date, capacity: b.remaining });
    return {
      youOwe: visible.filter((b) => b.direction === "you_owe_them").map(toBoard),
      theyOwe: visible.filter((b) => b.direction === "they_owe_you").map(toBoard),
      open: sorted.filter((b) => b.remaining > 0),
      hidden: sorted.filter((b) => b.remaining <= 0 && b.matched > 0).length,
    };
  }, [allBills, showAll]);

  if (!friend) return null;

  const shownIds = new Set([...board.youOwe, ...board.theyOwe].map((b) => b.id));
  const pairs: BoardPair[] = matches
    .filter((m) => shownIds.has(m.owedToMe.entryId) && shownIds.has(m.owedByMe.entryId))
    .map((m) => ({ key: m.id, owedToMeId: m.owedToMe.entryId, owedByMeId: m.owedByMe.entryId, amount: m.amount, locked: m.locked }));
  const matchOf = (p: BoardPair): BillMatch => matches.find((m) => m.id === p.key)!;
  const free = (id: number) => cents([...board.youOwe, ...board.theyOwe].find((b) => b.id === id)?.capacity ?? 0);

  async function guard(run: (removeLinked: boolean) => Promise<unknown>, okMessage: string) {
    try {
      await run(false);
      toast.show(okMessage, { variant: "success" });
    } catch (e) {
      if (ApiError.isApiError(e) && e.isBillDependency) {
        setLocked({ message: e.message, retry: async () => { await run(true); toast.show(okMessage, { variant: "success" }); } });
      } else toast.show(e instanceof Error ? e.message : "Something went wrong.", { variant: "error" });
    }
  }

  /** Connect the oldest bills of each side until one side runs out. */
  async function connectOldestFirst() {
    const a = board.open.filter((b) => b.direction === "they_owe_you").map((b) => ({ id: b.entryId, left: cents(b.remaining) }));
    const b = board.open.filter((x) => x.direction === "you_owe_them").map((x) => ({ id: x.entryId, left: cents(x.remaining) }));
    let i = 0;
    let j = 0;
    try {
      while (i < a.length && j < b.length) {
        const take = Math.min(a[i].left, b[j].left);
        await create.mutateAsync({ friendId: friend!.id, owedToMeId: a[i].id, owedByMeId: b[j].id, amount: take / 100 });
        a[i].left -= take;
        b[j].left -= take;
        if (a[i].left === 0) i++;
        if (b[j].left === 0) j++;
      }
      toast.show("Connected oldest first.", { variant: "success" });
    } catch (e) {
      toast.show(e instanceof Error ? e.message : "Something went wrong.", { variant: "error" });
    }
  }

  const canConnect = board.open.some((b) => b.direction === "they_owe_you") && board.open.some((b) => b.direction === "you_owe_them");

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title={`Connect bills with ${friend.name}`}
        subtitle="Set what you owe them against what they owe you. No money moves."
        size="xl"
        fullOnMobile
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Done
            </Button>
            {canConnect && (
              <Button variant="secondary" onClick={connectOldestFirst}>
                Connect everything oldest first
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {board.hidden > 0 || showAll ? (
            <label className="flex min-h-11 items-center gap-2 text-callout">
              <Checkbox checked={!showAll} onChange={(e) => setShowAll(!e.target.checked)} />
              Hide fully connected bills{board.hidden > 0 ? ` (${board.hidden})` : ""}
            </label>
          ) : null}
          <PairBoard
            friendName={friend.name}
            youOwe={board.youOwe}
            theyOwe={board.theyOwe}
            pairs={pairs}
            maxFor={(p) => p.amount + Math.min(free(p.owedToMeId), free(p.owedByMeId)) / 100}
            onAdd={(toMe, byMe, amount) => void guard(() => create.mutateAsync({ friendId: friend.id, owedToMeId: toMe, owedByMeId: byMe, amount }), "Connected.")}
            onChange={(p, amount) => void guard((rl) => update.mutateAsync({ id: matchOf(p).id, amount, removeLinked: rl }), "Connection updated.")}
            onRemove={(p) => void guard((rl) => remove.mutateAsync({ id: matchOf(p).id, removeLinked: rl }), "Connection removed.")}
          />
        </div>
      </Modal>
      <ConfirmDialog
        open={locked !== null}
        onOpenChange={(o) => !o && setLocked(null)}
        title="Payments rest on this connection"
        message={`${locked?.message ?? ""} Continue to delete those payments together with this change?`}
        confirmLabel="Delete payments and continue"
        onConfirm={() => {
          const retry = locked?.retry;
          setLocked(null);
          void retry?.().catch((e) => toast.show(e instanceof Error ? e.message : "Something went wrong.", { variant: "error" }));
        }}
      />
    </>
  );
}
