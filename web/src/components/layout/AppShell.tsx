import { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Plus } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { MobileTabbar } from "./MobileTabbar";
import { CommandPalette } from "./CommandPalette";
import { TransactionForm } from "@/components/domain/TransactionForm";
import { useUiStore } from "@/store/uiStore";
import { useBranding } from "@/hooks/queries";
import { useScrollingDown } from "@/hooks/useScrollingDown";
import { isAdminPath } from "@/config/nav";
import { cn } from "@/lib/utils/cn";
import { useRecordLastVisited } from "@/lib/preferences/navigation";

export function AppShell() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const theme = useUiStore((s) => s.theme);
  const demo = useBranding().demo;
  const location = useLocation();
  const admin = isAdminPath(location.pathname);
  const scrollingDown = useScrollingDown();
  useRecordLastVisited();

  return (
    <div data-theme={theme} className="min-h-screen bg-paper text-ink">
      <div className="flex">
        <Sidebar mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />
        <div className="flex min-w-0 flex-1 flex-col">
          {demo && (
            <div role="status" className="bg-info-soft px-4 py-1.5 text-center text-caption font-medium text-info">
              Demo mode: sample data for trying things out. Don&apos;t enter anything real.
            </div>
          )}
          <Topbar
            onOpenMobileNav={() => setMobileNavOpen(true)}
            onOpenCommandPalette={() => setPaletteOpen(true)}
          />
          <main className="mx-auto w-full max-w-330 min-w-0 flex-1 p-6 max-[980px]:p-4 max-[980px]:pb-24">
            {/* Keyed by path so each page arrives with a short rise-and-fade rather than snapping in. */}
            <div key={location.pathname} className="enter">
              <Outlet />
            </div>
          </main>
        </div>
      </div>

      <MobileTabbar />

      {!admin && (
        <button
          onClick={() => setQuickAddOpen(true)}
          aria-label="Add transaction"
          className={cn(
            "fixed bottom-20 right-5 z-30 hidden h-14 w-14 items-center justify-center rounded-full bg-ink text-paper shadow-sheet transition-[transform,opacity] duration-200 max-[980px]:flex",
            scrollingDown && "pointer-events-none translate-y-24 opacity-0 focus-visible:pointer-events-auto focus-visible:translate-y-0 focus-visible:opacity-100",
          )}
        >
          <Plus size={22} />
        </button>
      )}

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onAddTransaction={() => setQuickAddOpen(true)} />
      {!admin && <TransactionForm open={quickAddOpen} onOpenChange={setQuickAddOpen} initialType="expense" />}
    </div>
  );
}
