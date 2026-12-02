"use client";

import { useRef } from "react";
import { Dialog } from "@/shared/ui/Dialog";

export type SpendKind = "live" | "force";

type Props = {
  mint: string;
  kind: SpendKind;
  creditsTotal: number | null;
  onConfirm: () => void;
  onClose: () => void;
};

/** Confirms before a member check that is expected to spend a credit. */
export function SpendCreditDialog({
  mint,
  kind,
  creditsTotal,
  onConfirm,
  onClose,
}: Props) {
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  const title = kind === "force" ? "Force a live check?" : "Run a live check?";
  const description =
    kind === "force"
      ? "This skips the cache and uses 1 credit."
      : "This uses 1 credit if the mint is not already cached.";

  return (
    <Dialog
      title={title}
      description={description}
      onClose={onClose}
      initialFocusRef={confirmRef}
    >
      <p className="font-mono-ui mt-4 break-all bg-[var(--subtle)] p-3 text-xs text-[var(--fg)]">
        {mint}
      </p>

      {creditsTotal !== null ? (
        <p className="mt-3 text-sm text-[var(--muted)]">
          You have {creditsTotal}{" "}
          {creditsTotal === 1 ? "credit" : "credits"}.
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          ref={confirmRef}
          type="button"
          className="btn btn-primary btn-sm min-h-11"
          onClick={onConfirm}
        >
          {kind === "force" ? "Force live" : "Run check"}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm min-h-11"
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </Dialog>
  );
}
