"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { RiskLevel } from "@brakebit/shared";
import { formatSessionWhen } from "@/features/auth/session-display";
import { AccountBackLink } from "@/features/dashboard/components/AccountBackLink";
import { fetchMyCheckHistory, type RecentCheckItem } from "../api";
import { levelLabel } from "../lib/format";

type LoadState = "loading" | "ready" | "error";

function shortMint(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function displayName(item: RecentCheckItem): string {
  const name = item.token?.name?.trim();
  const symbol = item.token?.symbol?.trim();
  if (name && symbol) return `${name} (${symbol})`;
  if (name) return name;
  if (symbol) return symbol;
  return shortMint(item.address);
}

function levelTone(level: string): string {
  switch (level as RiskLevel) {
    case "low":
      return "var(--ok)";
    case "medium":
      return "var(--warn)";
    case "high":
    case "critical":
      return "var(--bad)";
    default:
      return "var(--muted)";
  }
}

/**
 * This wallet's check runs (every insert). Reached from the account menu.
 * Global recently-reviewed stays on the check pages.
 */
export function CheckHistoryView() {
  const [items, setItems] = useState<RecentCheckItem[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    setError(null);
    try {
      const rows = await fetchMyCheckHistory(20);
      setItems(rows);
      setState("ready");
    } catch (err) {
      setItems([]);
      setState("error");
      setError(
        err instanceof Error ? err.message : "Failed to load your check history",
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="sheet sheet--flush">
      <h1 className="sr-only">Your history</h1>

      <section className="cell space-y-3 py-5 md:py-6">
        <AccountBackLink href="/dashboard/user" label="Back to Account" />
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
          Checks you ran while signed in. The same mint can appear more than
          once. Open a row to load that address on Check.
        </p>
        <p className="text-xs text-[var(--muted)]">
          Global recently reviewed stays on the Check page.
        </p>
      </section>

      {error ? (
        <div className="cell border-t border-[var(--border)] py-4">
          <p role="alert" className="alert-error">
            {error}
          </p>
          {state === "error" ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm mt-3 min-h-11"
              onClick={() => void load()}
            >
              Try again
            </button>
          ) : null}
        </div>
      ) : null}

      <section
        aria-labelledby="history-list-heading"
        className="border-t border-[var(--border)]"
      >
        <h2 id="history-list-heading" className="sr-only">
          Your check runs
        </h2>

        {state === "loading" && items.length === 0 ? (
          <div className="cell py-6" aria-busy="true">
            <p role="status" className="sr-only">
              Loading your history…
            </p>
            <div
              className="h-24 animate-pulse bg-[var(--subtle)]"
              aria-hidden
            />
          </div>
        ) : null}

        {state === "ready" && items.length === 0 ? (
          <p className="cell py-6 text-sm text-[var(--muted)]">
            No checks yet. Run a token check to build this list.
          </p>
        ) : null}

        <ul className="divide-y divide-[var(--border)]">
          {items.map((item) => {
            const label = displayName(item);
            const tone = levelTone(item.level);
            const href = `/dashboard/check?address=${encodeURIComponent(item.address)}`;

            return (
              <li key={item.id} className="cell py-4">
                <Link
                  href={href}
                  className="flex min-h-11 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
                  aria-label={`Open ${label} on Check, score ${item.score}`}
                >
                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-sm font-medium text-[var(--fg)]">
                      {label}
                    </p>
                    <p className="font-mono-ui text-xs text-[var(--muted)]">
                      {shortMint(item.address)}
                    </p>
                    <p className="text-xs text-[var(--muted)]">
                      {formatSessionWhen(item.createdAt)}
                    </p>
                  </div>
                  <div className="shrink-0 text-left sm:text-right">
                    <p
                      className="text-sm font-semibold tabular-nums tracking-tight"
                      style={{ color: tone }}
                    >
                      {item.score}
                    </p>
                    <p className="text-xs" style={{ color: tone }}>
                      {levelLabel(item.level as RiskLevel)}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
