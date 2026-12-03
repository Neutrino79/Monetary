import { useEffect, useRef } from "react";
import type { InputHTMLAttributes } from "react";
import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils/cn";

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  /** A "some of them" state for a select-all box: drawn as a dash until everything is ticked. */
  indeterminate?: boolean;
}

/**
 * The one checkbox: same size, curve and colours wherever a list lets you pick rows or a form asks yes/no.
 * It is still a real `<input type="checkbox">` (keyboard, labels and screen readers work as usual); only its look
 * is drawn: a soft squircle that fills with the accent colour and pops in a check mark. `className` goes on the
 * outer box, so spacing classes such as `mt-1` position it.
 */
export function Checkbox({ className, indeterminate = false, ...props }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <span className={cn("relative inline-flex h-[18px] w-[18px] flex-none", className)}>
      <input
        ref={ref}
        type="checkbox"
        {...props}
        className={cn(
          "peer m-0 h-full w-full cursor-pointer appearance-none rounded-chip border-[1.5px] border-line-strong bg-paper-raised",
          "transition-[background-color,border-color,box-shadow] duration-150 ease-out-soft",
          "hover:border-ink-faint",
          "checked:border-accent checked:bg-accent indeterminate:border-accent indeterminate:bg-accent",
          "disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-line-strong",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
        )}
      />
      <Check
        aria-hidden="true"
        strokeWidth={3.2}
        className="pointer-events-none absolute inset-0 m-auto h-[11px] w-[11px] scale-50 text-accent-ink opacity-0 transition-[opacity,transform] duration-150 ease-out-soft peer-checked:scale-100 peer-checked:opacity-100 peer-indeterminate:hidden"
      />
      <Minus
        aria-hidden="true"
        strokeWidth={3.2}
        className="pointer-events-none absolute inset-0 m-auto hidden h-[11px] w-[11px] text-accent-ink peer-indeterminate:block"
      />
    </span>
  );
}
