import type { ReactNode } from "react";
import { LogoMark } from "@/components/ui/LogoMark";
import { useBranding } from "@/hooks/queries";

export function AuthBrand() {
  const { name, tagline } = useBranding();
  return (
    <div className="mb-6 flex items-center justify-center gap-3">
      <LogoMark size={40} />
      <div className="text-left">
        <div className="text-title font-semibold">{name}</div>
        <div className="text-micro text-ink-faint">{tagline}</div>
      </div>
    </div>
  );
}

export function AuthShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper-sunken p-5">
      <div className={`w-full ${wide ? "max-w-110" : "max-w-100"}`}>
        <AuthBrand />
        <div className="rounded-card border border-line bg-paper-raised p-7 shadow-pop max-[480px]:p-5">{children}</div>
      </div>
    </div>
  );
}
