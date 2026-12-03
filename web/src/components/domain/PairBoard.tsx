import { useState } from "react";
import { InlineEmpty } from "@/components/ui/primitives";
import { Lock, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { AmountInput } from "@/components/ui/form";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils/cn";
import { formatCurrency, formatDate } from "@/lib/utils/format";

export interface BoardBill {
  id: number;
  description: string;
  date: string;
  /** How much of this bill can still be connected to something else. */
  capacity: number;
}

export interface BoardPair {
  key: string | number;
  owedToMeId: number;
  owedByMeId: number;
  amount: number;
  /** A payment rests on it; shown but can't change. */
  locked?: boolean;
}

interface Props {
  friendName: string;
  /** Bills you owe the friend (left) and bills the friend owes you (right). */
  youOwe: BoardBill[];
  theyOwe: BoardBill[];
  pairs: BoardPair[];
  /** Connect `amount` of a bill you owe against one they owe. */
  onAdd: (owedToMeId: number, owedByMeId: number, amount: number) => void;
  onChange: (pair: BoardPair, amount: number) => void;
  onRemove: (pair: BoardPair) => void;
  /** Largest amount a pair may be raised to (its own amount plus what is free on both bills). */
  maxFor: (pair: BoardPair) => number;
  disabled?: boolean;
}

const LOCKED = "A payment rests on this connection, so it can't be changed. Delete the payment first.";
const ROW = 64; // card height, px
const GAP = 10; // space between cards, px
const centre = (i: number) => i * (ROW + GAP) + ROW / 2;

/**
 * The "line picture": what you owe on the left, what they owe on the right, a line between two bills that are
 * connected (cancel each other, no money moves). Click a bill, then the one on the other side to connect them
 * for as much as both have free. On a phone the same two taps happen as two steps. Amounts are edited in the
 * list underneath; locked connections are explained there.
 */
export function PairBoard({ friendName, youOwe, theyOwe, pairs, onAdd, onChange, onRemove, maxFor, disabled }: Props) {
  const phone = useMediaQuery("(max-width: 640px)");
  const [picked, setPicked] = useState<{ side: "left" | "right"; id: number } | null>(null);
  const byId = new Map([...youOwe, ...theyOwe].map((b) => [b.id, b]));
  const name = (id: number) => byId.get(id)?.description ?? "bill";

  function tap(side: "left" | "right", bill: BoardBill) {
    if (disabled) return;
    if (picked && picked.side !== side) {
      const [toMe, byMe] = side === "right" ? [bill, byId.get(picked.id)!] : [byId.get(picked.id)!, bill];
      const amount = Math.min(toMe.capacity, byMe.capacity);
      setPicked(null);
      if (amount > 0) onAdd(toMe.id, byMe.id, amount);
      return;
    }
    setPicked(picked?.side === side && picked.id === bill.id ? null : { side, id: bill.id });
  }

  const card = (side: "left" | "right", b: BoardBill, small = false) => {
    const selected = picked?.side === side && picked.id === b.id;
    const target = picked != null && picked.side !== side && b.capacity > 0 && (byId.get(picked.id)?.capacity ?? 0) > 0;
    const tone = side === "left" ? "warn" : "accent";
    return (
      <button
        key={b.id}
        type="button"
        aria-pressed={selected}
        aria-label={`${side === "left" ? "You owe" : `${friendName} owes you`}: ${b.description}, ${formatCurrency(b.capacity, true)} free`}
        disabled={disabled || (b.capacity <= 0 && !selected)}
        onClick={() => tap(side, b)}
        style={small ? undefined : { height: ROW }}
        className={cn(
          "flex w-full min-h-11 flex-col justify-between rounded-panel border-[1.5px] bg-paper-raised px-3 py-2 text-left transition-colors disabled:opacity-55",
          selected && (tone === "warn" ? "border-warn bg-warn-soft" : "border-accent bg-accent-soft"),
          !selected && target && "border-accent border-dashed bg-accent-soft/50",
          !selected && !target && "border-line hover:bg-paper-sunken",
        )}
      >
        <span className="flex justify-between gap-2 text-callout font-semibold">
          <span className="truncate">{b.description}</span>
          <span className="ledger-figure shrink-0">{formatCurrency(b.capacity, true)}</span>
        </span>
        <span className="truncate text-caption text-ink-faint">
          {formatDate(b.date)} · {b.capacity > 0 ? "free to connect" : "fully connected"}
        </span>
      </button>
    );
  };

  const heading = (text: string, tone: "warn" | "accent") => (
    <div className={cn("mb-2 text-micro font-bold uppercase tracking-wide", tone === "warn" ? "text-warn" : "text-accent")}>{text}</div>
  );

  const empty = youOwe.length === 0 || theyOwe.length === 0;

  let picture;
  if (empty) {
    picture = <p className="text-callout text-ink-faint">Connecting needs a bill each way: something you owe {friendName} and something {friendName} owes you.</p>;
  } else if (phone) {
    const first = picked == null;
    const showSide = first ? "left" : picked.side === "left" ? "right" : "left";
    const list = showSide === "left" ? youOwe : theyOwe;
    const chosen = picked ? byId.get(picked.id) : null;
    picture = (
      <div>
        <p className="mb-2 text-callout text-ink-soft">
          {first ? "1. Pick a bill you owe." : `2. ${chosen?.description} cancels which bill?`}
          {!first && (
            <button type="button" className="ml-2 min-h-11 font-semibold text-accent underline" onClick={() => setPicked(null)}>
              Start over
            </button>
          )}
        </p>
        {heading(showSide === "left" ? `You owe ${friendName}` : `${friendName} owes you`, showSide === "left" ? "warn" : "accent")}
        <div className="flex flex-col gap-2">{list.map((b) => card(showSide, b, true))}</div>
      </div>
    );
  } else {
    const height = Math.max(youOwe.length, theyOwe.length) * (ROW + GAP) - GAP;
    const rows = (list: BoardBill[], side: "left" | "right") => <div className="flex flex-col" style={{ gap: GAP }}>{list.map((b) => card(side, b))}</div>;
    picture = (
      <div className="grid grid-cols-[minmax(0,1fr)_88px_minmax(0,1fr)]">
        <div>
          {heading(`You owe ${friendName}`, "warn")}
          {rows(youOwe, "left")}
        </div>
        <div className="relative pt-[26px]" aria-hidden="true">
          <svg className="absolute left-0 top-[26px] w-full" height={height} viewBox={`0 0 88 ${height}`} preserveAspectRatio="none">
            {pairs.map((p) => {
              const y1 = centre(youOwe.findIndex((b) => b.id === p.owedByMeId));
              const y2 = centre(theyOwe.findIndex((b) => b.id === p.owedToMeId));
              if (y1 < 0 || y2 < 0) return null;
              return <path key={p.key} d={`M0 ${y1} C44 ${y1} 44 ${y2} 88 ${y2}`} fill="none" strokeWidth={2.5} className="stroke-accent" />;
            })}
          </svg>
          {pairs.map((p) => {
            const y1 = centre(youOwe.findIndex((b) => b.id === p.owedByMeId));
            const y2 = centre(theyOwe.findIndex((b) => b.id === p.owedToMeId));
            if (y1 < 0 || y2 < 0) return null;
            return (
              <span key={p.key} className="ledger-figure absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-paper-raised px-2 py-0.5 text-micro font-bold text-accent" style={{ top: 26 + (y1 + y2) / 2 }}>
                {formatCurrency(p.amount, true)}
              </span>
            );
          })}
        </div>
        <div>
          {heading(`${friendName} owes you`, "accent")}
          {rows(theyOwe, "right")}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {!empty && !phone && <p className="text-caption text-ink-soft">Click a bill on the left, then the bill on the right it should cancel. No money moves.</p>}
      {picture}
      <div>
        <div className="mb-1 text-micro font-bold uppercase tracking-wide text-ink-faint">Connections</div>
        {pairs.length === 0 ? (
          <InlineEmpty>Nothing connected yet.</InlineEmpty>
        ) : (
          <ul className="divide-y divide-dashed divide-line rounded-panel border border-line">
            {pairs.map((p) => (
              <PairRow key={p.key} pair={p} youOweName={name(p.owedByMeId)} theyOweName={name(p.owedToMeId)} max={maxFor(p)} disabled={disabled} onChange={onChange} onRemove={onRemove} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function PairRow({ pair, youOweName, theyOweName, max, disabled, onChange, onRemove }: {
  pair: BoardPair; youOweName: string; theyOweName: string; max: number; disabled?: boolean;
  onChange: (p: BoardPair, amount: number) => void; onRemove: (p: BoardPair) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const value = Number(draft);
    setDraft(null);
    if (draft != null && value > 0 && Math.round(value * 100) !== Math.round(pair.amount * 100) && Math.round(value * 100) <= Math.round(max * 100)) onChange(pair, value);
  };
  return (
    <li className="flex flex-wrap items-center gap-3 p-3">
      <div className="min-w-0 flex-1 basis-40 text-callout">
        <span className="font-semibold">{youOweName}</span> cancels <span className="font-semibold">{theyOweName}</span>
        {pair.locked && (
          <div className="mt-0.5 flex items-center gap-1 text-caption text-ink-faint">
            <Lock size={12} aria-hidden="true" /> A payment rests on this. Delete the payment to change it.
          </div>
        )}
      </div>
      <>
        <div className="w-28">
          <AmountInput
            value={draft ?? pair.amount.toFixed(2)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === "Enter" && commit()}
            disabled={disabled || pair.locked}
            title={pair.locked ? LOCKED : undefined}
            aria-label={`Amount connected: ${youOweName} to ${theyOweName}`}
          />
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="min-h-11 min-w-11"
          disabledReason={pair.locked ? LOCKED : disabled ? "Saving…" : null}
          onClick={() => onRemove(pair)}
          aria-label={`Remove connection ${youOweName} to ${theyOweName}`}
        >
          <X size={16} aria-hidden="true" />
        </Button>
      </>
    </li>
  );
}
