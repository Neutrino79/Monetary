import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { RotateCw, TriangleAlert, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { Button } from "./Button";

export function IconButton({ className, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center w-8.5 h-8.5 rounded-control text-ink-soft hover:bg-paper-sunken hover:text-ink transition-colors",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Badge({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 align-middle text-micro font-semibold leading-none", className)}>
      {children}
    </span>
  );
}

export function Chip({
  active,
  onRemove,
  className,
  children,
}: {
  active?: boolean;
  onRemove?: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-caption font-medium",
        active ? "bg-ink text-paper border-ink" : "bg-paper-raised text-ink-soft",
        className,
      )}
    >
      {children}
      {onRemove && (
        <button aria-label="Remove" onClick={onRemove} className="flex">
          <span className="text-micro">✕</span>
        </button>
      )}
    </span>
  );
}

export function Card({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("min-w-0 rounded-card border border-line bg-paper-raised p-5", className)} {...props}>
      {children}
    </div>
  );
}

export function ProgressBar({ pct, color = "var(--accent)" }: { pct: number; color?: string }) {
  const clamped = Math.min(100, Math.max(0, pct));
  return (
    <div className="h-2 rounded-full bg-paper-sunken overflow-hidden">
      <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${clamped}%`, background: color }} />
    </div>
  );
}

export function Avatar({ name, color, size = 34 }: { name: string; color: string; size?: number }) {
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  return (
    <span
      className="inline-flex flex-none items-center justify-center rounded-full font-bold text-white"
      style={{ width: size, height: size, background: color, fontSize: Math.round(size * 0.36) }}
    >
      {initials}
    </span>
  );
}

export function IconChip({ icon: Icon, color, size = 38 }: { icon: LucideIcon; color: string; size?: number }) {
  return (
    <span
      className="inline-flex flex-none items-center justify-center rounded-control text-white"
      style={{ width: size, height: size, background: color }}
    >
      <Icon size={Math.round(size * 0.46)} />
    </span>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  /** The next step, as a button: "Add a friend", "Clear filters". */
  action?: { label: string; onClick: () => void; icon?: LucideIcon };
  compact?: boolean;
}) {
  const ActionIcon = action?.icon;
  return (
    <div className={cn("enter flex flex-col items-center gap-3 px-5 text-center text-ink-soft", compact ? "py-8" : "py-14")}>
      <span className="flex h-14 w-14 items-center justify-center rounded-panel bg-paper-sunken text-ink-faint">
        <Icon size={24} />
      </span>
      <div className="text-subhead font-semibold text-ink">{title}</div>
      <div className="max-w-80 text-callout">{description}</div>
      {action && (
        <Button variant="secondary" size="sm" className="mt-1" onClick={action.onClick}>
          {ActionIcon && <ActionIcon size={14} aria-hidden="true" />}
          {action.label}
        </Button>
      )}
    </div>
  );
}

/**
 * The one "it did not load" block, used everywhere a query can fail. It says what failed, shows the server's own
 * message when there is one, and offers Try again, so a failure is never a blank area or a bare red line.
 */
export function ErrorState({
  title = "Couldn't load this",
  error,
  description,
  onRetry,
  compact = false,
}: {
  title?: string;
  error?: unknown;
  description?: string;
  onRetry?: () => void;
  compact?: boolean;
}) {
  const detail = description ?? (error instanceof Error && error.message ? error.message : "Check your connection and try again.");
  return (
    <div role="alert" className={cn("enter flex flex-col items-center gap-3 px-5 text-center text-ink-soft", compact ? "py-8" : "py-14")}>
      <span className="flex h-14 w-14 items-center justify-center rounded-panel bg-negative-soft text-negative">
        <TriangleAlert size={22} aria-hidden="true" />
      </span>
      <div className="text-subhead font-semibold text-ink">{title}</div>
      <div className="max-w-80 text-callout">{detail}</div>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-1" onClick={onRetry}>
          <RotateCw size={14} aria-hidden="true" /> Try again
        </Button>
      )}
    </div>
  );
}

/**
 * The small "nothing here yet" line for a list or panel inside a card (a card of its own uses EmptyState):
 * a dashed, softly rounded box with one sentence, so every small empty spot looks the same.
 */
export function InlineEmpty({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-panel border border-dashed border-line px-4 py-4 text-center text-caption text-ink-faint", className)}>{children}</div>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("skeleton rounded-control", className)} />;
}

/** A column of list-row placeholders. Announces "Loading" once for screen readers. */
export function SkeletonRows({ count = 5, className, rowClassName = "h-11" }: { count?: number; className?: string; rowClassName?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cn("flex flex-col gap-2", className)}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={rowClassName} />
      ))}
    </div>
  );
}

/** A heading bar and a grid of card placeholders, for the Friends / Accounts style pages. */
export function SkeletonCards({ count = 3, cardClassName = "h-36 rounded-card" }: { count?: number; cardClassName?: string }) {
  return (
    <div role="status" aria-label="Loading">
      <Skeleton className="mb-6 h-7 w-40" />
      <div className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-2 max-[640px]:grid-cols-1">
        {Array.from({ length: count }, (_, i) => (
          <Skeleton key={i} className={cardClassName} />
        ))}
      </div>
    </div>
  );
}

/** A card-shaped placeholder for a chart or report: a title line, a few key figures and a tall plot area. */
export function SkeletonChart({ className }: { className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cn("rounded-card border border-line bg-paper-raised p-5", className)}>
      <Skeleton className="h-5 w-44" />
      <Skeleton className="mt-2 h-3.5 w-64 max-w-full" />
      <div className="mt-5 grid grid-cols-3 gap-3 max-[640px]:grid-cols-1">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-16 rounded-panel" />
        ))}
      </div>
      <Skeleton className="mt-5 h-60 rounded-panel" />
    </div>
  );
}

/** A table-shaped placeholder: a header bar and `rows` lines, inside the same bordered card a table sits in. */
export function SkeletonTable({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cn("overflow-hidden rounded-card border border-line bg-paper-raised", className)}>
      <div className="border-b border-line bg-paper-sunken px-4 py-3">
        <Skeleton className="h-3.5 w-1/3" />
      </div>
      <div className="divide-y divide-line">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-3.5">
            <Skeleton className="h-4 w-20 flex-none" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-4 w-16 flex-none max-[640px]:hidden" />
            <Skeleton className="h-4 w-20 flex-none" />
          </div>
        ))}
      </div>
    </div>
  );
}
