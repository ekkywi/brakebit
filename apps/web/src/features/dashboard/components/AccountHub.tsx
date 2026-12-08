import Link from "next/link";
import { AccountBackLink } from "./AccountBackLink";

type AccountLink = {
  href: string;
  label: string;
  detail: string;
};

/** Account area index. Add a row here when a `/dashboard/user/*` page ships. */
const ACCOUNT_LINKS: readonly AccountLink[] = [
  {
    href: "/dashboard/user/history",
    label: "Your history",
    detail: "Checks you ran while signed in.",
  },
  {
    href: "/dashboard/user/sessions",
    label: "Sessions",
    detail: "Devices signed in to this wallet.",
  },
];

/**
 * Hub for account pages under `/dashboard/user`. Reached from AccountMenu;
 * not listed in the sidebar.
 */
export function AccountHub() {
  return (
    <div className="sheet sheet--flush">
      <h1 className="sr-only">Account</h1>

      <section className="cell space-y-3 py-5 md:py-6">
        <AccountBackLink href="/dashboard" label="Back to Overview" />
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
          Account tools for this wallet. Work pages stay in the sidebar.
        </p>
      </section>

      <nav aria-label="Account pages" className="border-t border-[var(--border)]">
        <ul className="divide-y divide-[var(--border)]">
          {ACCOUNT_LINKS.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="cell flex min-h-11 flex-col gap-1 py-4 transition-colors hover:bg-[var(--subtle)]"
              >
                <span className="text-sm font-medium text-[var(--fg)]">
                  {item.label}
                </span>
                <span className="text-xs text-[var(--muted)]">{item.detail}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
