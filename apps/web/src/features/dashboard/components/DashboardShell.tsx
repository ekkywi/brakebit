"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { SIGNED_OUT_URL } from "@/features/auth/routes";
import { useSession } from "@/features/auth/session";
import { dashboardTitle } from "../nav";
import { saveSidebarCollapsed } from "../sidebar-cookie";
import { DashboardHeader } from "./DashboardHeader";
import { DashboardSidebar } from "./DashboardSidebar";
import { DashboardSkeleton } from "./DashboardSkeleton";
import { MobileNavDrawer } from "./MobileNavDrawer";
import { SessionIdleGuard } from "@/features/auth/components/SessionIdleGuard";

type Props = {
  children: ReactNode;
  /** Saved sidebar width, read from the cookie on the server. */
  initialCollapsed?: boolean;
};

/**
 * App shell for `/dashboard`: sidebar, own header, and content. No marketing chrome.
 * Sidebar and header render at once; only the content area waits for the session.
 * Without a valid session (logout, expiry, revoked) it sends the visitor to `/?signedout=1`.
 */
export function DashboardShell({ children, initialCollapsed = false }: Props) {
  const router = useRouter();
  const { user, loading } = useSession();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (!loading && !user) router.replace(SIGNED_OUT_URL);
  }, [loading, user, router]);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    saveSidebarCollapsed(next);
  }

  // Session is gone: render nothing while the redirect runs.
  if (!loading && !user) return null;

  return (
    <div
      className={`min-h-dvh md:grid ${
        collapsed
          ? "md:grid-cols-[4.5rem_minmax(0,1fr)]"
          : "md:grid-cols-[15rem_minmax(0,1fr)]"
      }`}
    >
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-[var(--border)] bg-[var(--subtle)] md:block">
        <DashboardSidebar pathname={pathname} collapsed={collapsed} />
      </aside>

      {menuOpen ? (
        <MobileNavDrawer onClose={closeMenu}>
          <DashboardSidebar pathname={pathname} onNavigate={closeMenu} />
        </MobileNavDrawer>
      ) : null}

      <div className="flex min-w-0 flex-col">
        <DashboardHeader
          title={dashboardTitle(pathname)}
          collapsed={collapsed}
          onOpenMenu={() => setMenuOpen(true)}
          onToggleSidebar={toggleCollapsed}
        />
        <SessionIdleGuard />
        <main className="min-w-0 flex-1">
          {loading ? <DashboardSkeleton /> : children}
        </main>
      </div>
    </div>
  );
}
