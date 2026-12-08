"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog } from "@/shared/ui/Dialog";
import { AccountBackLink } from "@/features/dashboard/components/AccountBackLink";
import {
  fetchAuthSessions,
  revokeAuthSession,
  revokeOtherAuthSessions,
  type AuthSessionItem,
} from "../sessions-api";
import {
  formatSessionWhen,
  sessionDeviceLabel,
  sessionLocationLabel,
} from "../session-display";

type LoadState = "loading" | "ready" | "error";

/**
 * Active sessions for the signed-in wallet. Plain work page: list, revoke one,
 * or sign out every other device. Reached from the account menu, not the sidebar.
 */
export function SessionsView() {
  const [sessions, setSessions] = useState<AuthSessionItem[]>([]);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    setError(null);
    try {
      const rows = await fetchAuthSessions();
      setSessions(rows);
      setState("ready");
    } catch (err) {
      setSessions([]);
      setState("error");
      setError(err instanceof Error ? err.message : "Failed to load sessions");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const others = sessions.filter((row) => !row.current).length;

  async function onRevokeOne(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await revokeAuthSession(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke session");
    } finally {
      setBusyId(null);
    }
  }

  async function onRevokeOthers() {
    setConfirmOthers(false);
    setRevokingOthers(true);
    setError(null);
    try {
      await revokeOtherAuthSessions();
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to sign out other devices",
      );
    } finally {
      setRevokingOthers(false);
    }
  }

  return (
    <>
      <div className="sheet sheet--flush">
        <h1 className="sr-only">Sessions</h1>

        <section className="cell space-y-3 py-5 md:py-6">
          <AccountBackLink href="/dashboard/user" label="Back to Account" />
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
            Sessions last up to 24 hours, and end after 30 minutes without API
            activity. Sign out a device you do not recognize.
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={others === 0 || revokingOthers || state === "loading"}
            onClick={() => setConfirmOthers(true)}
          >
            {revokingOthers ? "Signing out…" : "Sign out other devices"}
          </button>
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
          aria-labelledby="sessions-list-heading"
          className="border-t border-[var(--border)]"
        >
          <h2 id="sessions-list-heading" className="sr-only">
            Active sessions
          </h2>

          {state === "loading" && sessions.length === 0 ? (
            <div className="cell py-6" aria-busy="true">
              <p role="status" className="sr-only">
                Loading sessions…
              </p>
              <div
                className="h-24 animate-pulse bg-[var(--subtle)]"
                aria-hidden
              />
            </div>
          ) : null}

          {state === "ready" && sessions.length === 0 ? (
            <p className="cell py-6 text-sm text-[var(--muted)]">
              No active sessions.
            </p>
          ) : null}

          <ul className="divide-y divide-[var(--border)]">
            {sessions.map((row) => (
              <li key={row.id} className="cell flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium text-[var(--fg)]">
                    {sessionDeviceLabel(row.userAgent)}
                    {row.current ? (
                      <span className="ml-2 text-xs font-normal text-[var(--accent)]">
                        This device
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    {sessionLocationLabel(row.approxCity, row.approxCountry)}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    Last active {formatSessionWhen(row.lastSeenAt)}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    Signed in {formatSessionWhen(row.createdAt)}
                  </p>
                </div>
                {row.current ? null : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm min-h-11 shrink-0"
                    disabled={busyId === row.id || revokingOthers}
                    onClick={() => void onRevokeOne(row.id)}
                  >
                    {busyId === row.id ? "Signing out…" : "Sign out"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {confirmOthers ? (
        <Dialog
          title="Sign out other devices?"
          description="Every session except this one will end. You stay signed in here."
          onClose={() => setConfirmOthers(false)}
          initialFocusRef={confirmRef}
        >
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              ref={confirmRef}
              type="button"
              className="btn btn-primary btn-sm min-h-11"
              onClick={() => void onRevokeOthers()}
            >
              Sign out others
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm min-h-11"
              onClick={() => setConfirmOthers(false)}
            >
              Cancel
            </button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
