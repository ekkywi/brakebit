"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCreditBalance } from "@/features/credits/use-credit-balance";
import { useTokenCheck } from "../hooks/use-token-check";
import { takePendingCheck } from "../lib/pending-check";
import { FieldMessages, MintField, SearchField } from "./CheckFields";
import { CheckResults } from "./CheckResults";
import { CreditLine } from "./CreditLine";
import { ResumeCheckDialog } from "./ResumeCheckDialog";
import {
  SpendCreditDialog,
  type SpendKind,
} from "./SpendCreditDialog";

function creditsAction(code: string | null) {
  if (code !== "insufficient_credits") return null;
  return (
    <Link
      href="/dashboard"
      className="nav-link inline-flex min-h-11 items-center text-sm"
    >
      See your credits
    </Link>
  );
}

/**
 * Check workspace for signed-in users, inside the dashboard shell. It is a work
 * area, so it holds only what the job needs: the balance, the form, then the
 * reviewed list with the report beside it. No title block and no explainer
 * tiles; the header already names the page. Live checks spend credits.
 */
export function MemberCheck() {
  const consumedRef = useRef(false);
  const spendResolver = useRef<((ok: boolean) => void) | null>(null);
  const creditsTotalRef = useRef<number | null>(null);

  const [resumeMint, setResumeMint] = useState<string | null>(null);
  const [spendPrompt, setSpendPrompt] = useState<{
    mint: string;
    kind: SpendKind;
  } | null>(null);

  const { balance, status, reload } = useCreditBalance(true);
  const creditsTotal =
    balance !== null ? balance.promo.balance + balance.topup.balance : null;
  creditsTotalRef.current = creditsTotal;

  const confirmSpend = useCallback(
    (ctx: { mint: string; kind: SpendKind }) => {
      // No credits to spend: let the request run (cache hit or 402).
      if ((creditsTotalRef.current ?? 0) <= 0) {
        return Promise.resolve(true);
      }
      return new Promise<boolean>((resolve) => {
        spendResolver.current = resolve;
        setSpendPrompt(ctx);
      });
    },
    [],
  );

  // A live check spends a credit (and a system failure refunds it), so read the balance again.
  const check = useTokenCheck({
    onSettled: () => void reload(),
    confirmSpend,
  });

  // Read the guest's pending check once. The ref keeps Strict Mode's second effect run from losing it.
  useEffect(() => {
    if (consumedRef.current) return;
    consumedRef.current = true;
    setResumeMint(takePendingCheck());
  }, []);

  const closeResume = useCallback(() => setResumeMint(null), []);

  function confirmResume() {
    const mint = resumeMint;
    setResumeMint(null);
    if (mint) check.run(mint, { skipConfirm: true });
  }

  function closeSpendPrompt(ok: boolean) {
    spendResolver.current?.(ok);
    spendResolver.current = null;
    setSpendPrompt(null);
  }

  const canForce =
    check.ready && !check.loading && creditsTotal !== null && creditsTotal > 0;

  return (
    <>
      <div className="sheet sheet--flush">
        <h1 className="sr-only">Token check</h1>

        <CreditLine
          balance={balance}
          status={status}
          onRetry={() => void reload()}
        />

        <form onSubmit={check.submit} className="cell py-5 md:py-6">
          <div className="grid gap-4 md:grid-cols-2">
            <SearchField check={check} showLabel />
            <MintField check={check} showLabel />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
            <button
              type="submit"
              disabled={check.loading || !check.ready}
              className="btn btn-primary"
            >
              {check.loading ? "Checking…" : "Run check"}
            </button>
            <button
              type="button"
              onClick={check.forceRefresh}
              disabled={!canForce}
              className="btn btn-secondary"
              title={
                creditsTotal === 0
                  ? "Needs at least 1 credit"
                  : "Skip cache and spend 1 credit"
              }
            >
              Force live
            </button>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
            Run check is free when a result is still cached. Force live always
            spends 1 credit and reads the mint again.
          </p>
          <div className="mt-3">
            <FieldMessages check={check} />
          </div>
        </form>

        {check.error ? (
          <div className="cell space-y-2 border-t border-[var(--border)] py-4">
            <p role="alert" className="alert-error">
              {check.error}
            </p>
            {creditsAction(check.errorCode)}
          </div>
        ) : null}

        <CheckResults check={check} where="app" />
      </div>

      {resumeMint ? (
        <ResumeCheckDialog
          mint={resumeMint}
          onConfirm={confirmResume}
          onClose={closeResume}
        />
      ) : null}

      {spendPrompt ? (
        <SpendCreditDialog
          mint={spendPrompt.mint}
          kind={spendPrompt.kind}
          creditsTotal={creditsTotal}
          onConfirm={() => closeSpendPrompt(true)}
          onClose={() => closeSpendPrompt(false)}
        />
      ) : null}
    </>
  );
}
