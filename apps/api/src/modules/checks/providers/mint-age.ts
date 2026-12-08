import type { Connection, PublicKey } from '@solana/web3.js';

export type MintAgeLookup = {
  ageHours: number | null;
  source?: string;
  note?: string;
  /** Fixed, user-facing reason when ageHours is null. */
  reason?: string;
};

const NO_HISTORY_REASON = 'No transaction history was found for this mint.';
const LONG_HISTORY_REASON =
  'The mint history is longer than the pages we read, so the exact age is not available.';
const RPC_REASON = 'Mint age could not be read from RPC for this mint.';

/** Signatures per getSignaturesForAddress page (Solana RPC max). */
export const MINT_AGE_PAGE_SIZE = 1000;

/** Default max pages when MINT_AGE_MAX_PAGES is unset. */
export const MINT_AGE_DEFAULT_MAX_PAGES = 5;

export function resolveMintAgeMaxPages(
  raw: string | undefined = process.env.MINT_AGE_MAX_PAGES,
): number {
  if (raw == null || raw.trim() === '') return MINT_AGE_DEFAULT_MAX_PAGES;
  const n = Number(raw);
  if (!Number.isFinite(n)) return MINT_AGE_DEFAULT_MAX_PAGES;
  return Math.min(20, Math.max(1, Math.floor(n)));
}

type SigPageRow = {
  signature: string;
  blockTime: number | null | undefined;
};

/**
 * Estimate mint age from the oldest signature for the mint account.
 * Paginates getSignaturesForAddress until a short page or max pages.
 * If the last page is still full, age stays unknown (history may be older).
 */
export async function fetchMintAgeHours(
  connection: Connection,
  mintPubkey: PublicKey,
  maxPages: number = resolveMintAgeMaxPages(),
): Promise<MintAgeLookup> {
  try {
    let before: string | undefined;
    let oldest: SigPageRow | null = null;
    let pages = 0;
    let lastPageFull = false;

    while (pages < maxPages) {
      const sigs = await connection.getSignaturesForAddress(mintPubkey, {
        limit: MINT_AGE_PAGE_SIZE,
        before,
      });
      pages += 1;

      if (sigs.length === 0) {
        if (pages === 1) {
          return {
            ageHours: null,
            note: 'Mint age unavailable: no signatures for this mint.',
            reason: NO_HISTORY_REASON,
          };
        }
        lastPageFull = false;
        break;
      }

      const last = sigs[sigs.length - 1];
      oldest = {
        signature: String(last.signature),
        blockTime:
          last.blockTime == null ? null : Number(last.blockTime),
      };
      lastPageFull = sigs.length === MINT_AGE_PAGE_SIZE;
      if (!lastPageFull) break;
      before = oldest.signature;
    }

    if (!oldest) {
      return {
        ageHours: null,
        note: 'Mint age unavailable: no signatures for this mint.',
        reason: NO_HISTORY_REASON,
      };
    }

    if (lastPageFull) {
      return {
        ageHours: null,
        note: `Mint age unavailable: history still full after ${pages} RPC page(s).`,
        reason: LONG_HISTORY_REASON,
      };
    }

    if (oldest.blockTime == null) {
      return {
        ageHours: null,
        note: 'Mint age unavailable: oldest signature has no blockTime.',
        reason: RPC_REASON,
      };
    }

    const blockTimeSec = Number(oldest.blockTime);
    if (!Number.isFinite(blockTimeSec)) {
      return {
        ageHours: null,
        note: 'Mint age unavailable: oldest signature has invalid blockTime.',
        reason: RPC_REASON,
      };
    }

    const ageMs = Date.now() - blockTimeSec * 1000;
    const ageHours = Math.max(0, ageMs / (1000 * 60 * 60));

    return {
      ageHours: Number(ageHours.toFixed(1)),
      source: `solana-rpc:getSignaturesForAddress:${pages}p`,
    };
  } catch (error) {
    return {
      ageHours: null,
      note: `Mint age unavailable: ${
        error instanceof Error ? error.message : String(error)
      }`,
      reason: RPC_REASON,
    };
  }
}
