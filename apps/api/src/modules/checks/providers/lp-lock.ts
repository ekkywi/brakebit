/** Locked share (USD-weighted) at or above which the LP counts as locked or burned. */
export const LP_LOCKED_MIN_PCT = 95;

/**
 * Max unique partial LP mints to verify via largest-accounts when supply > 0.
 * Remaining partial USD must stay under LP_PARTIAL_DUST_PCT of total weight or the
 * signal stays Unknown.
 */
export const LP_LOCK_VERIFY_MAX_DEFAULT = 25;

/** If unverified partial pools are at most this % of total LP USD weight, omit them. */
export const LP_PARTIAL_DUST_PCT = 5;

const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';

/** Known LP / token locker programs (plus any owners listed on the Rugcheck report). */
export const KNOWN_LOCKER_PROGRAM_IDS = new Set<string>([
  'LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn', // Jupiter locker
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8', // Raydium AMM / locker
  'strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m', // Streamflow
]);

export type RugcheckLp = {
  lpMint?: string | null;
  lpLockedPct?: number | null;
  quoteUSD?: number | null;
  baseUSD?: number | null;
  lpLockedUSD?: number | null;
  lpCurrentSupply?: number | null;
};

export type RugcheckMarket = {
  lp?: RugcheckLp | null;
};

export type RugcheckLocker = {
  programID?: string | null;
  owner?: string | null;
  tokenAccount?: string | null;
};

export type LpLockLookup = {
  /** true: USD-weighted locked share is at least LP_LOCKED_MIN_PCT. false: below it. null: unknown. */
  locked: boolean | null;
  source?: string;
  note?: string;
  /** Fixed, user-facing reason when locked is null. */
  reason?: string;
};

export const NO_LP_POOL_REASON = 'No pool with an LP token was found on Rugcheck.';
export const PARTIAL_SHARE_REASON =
  'A pool shows a partial locked share that could not be verified on-chain.';
export const NO_USD_REASON =
  'Rugcheck has no USD value or locked share for the LP pools.';
export const SOURCE_REASON = 'Rugcheck did not return LP data for this mint.';

export function lpTokenPools(markets: RugcheckMarket[]): RugcheckLp[] {
  return markets
    .map((m) => m.lp)
    .filter(
      (lp): lp is RugcheckLp =>
        Boolean(lp?.lpMint) && lp?.lpMint !== SYSTEM_PROGRAM_ID,
    );
}

export function isPartialShare(pct: number | null | undefined): boolean {
  return typeof pct === 'number' && pct > 0 && pct < 100;
}

/** Fixed reason for an Unknown LP lock. Checks the cases in the order a reader would ask. */
export function lpLockUnknownReason(
  markets: RugcheckMarket[],
  resolved?: ReadonlyMap<string, number>,
): string {
  const pools = lpTokenPools(markets);
  if (pools.length === 0) return NO_LP_POOL_REASON;
  if (
    pools.some((p) => {
      if (!isPartialShare(p.lpLockedPct)) return false;
      const mint = p.lpMint!;
      return !resolved?.has(mint);
    })
  ) {
    return PARTIAL_SHARE_REASON;
  }
  return NO_USD_REASON;
}

export function lockerOwnerSet(
  lockers: Record<string, RugcheckLocker> | null | undefined,
): Set<string> {
  const owners = new Set(KNOWN_LOCKER_PROGRAM_IDS);
  if (!lockers) return owners;
  for (const locker of Object.values(lockers)) {
    if (locker.programID) owners.add(locker.programID);
    if (locker.owner) owners.add(locker.owner);
  }
  return owners;
}

/**
 * USD-weighted locked share (0 to 100) across pools that issue an LP token.
 * Partial shares only count when `resolved` has an on-chain-verified pct for that
 * lpMint; otherwise the whole signal is null.
 */
export function lpLockedSharePct(
  markets: RugcheckMarket[],
  resolved?: ReadonlyMap<string, number>,
  omitMints?: ReadonlySet<string>,
): number | null {
  const pools = lpTokenPools(markets).filter(
    (p) => !omitMints?.has(p.lpMint!),
  );
  if (pools.length === 0) return null;

  let weight = 0;
  let locked = 0;
  for (const pool of pools) {
    const usd = pool.quoteUSD;
    const mint = pool.lpMint!;
    let pct = pool.lpLockedPct;
    if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return null;
    if (typeof pct !== 'number' || !Number.isFinite(pct)) return null;
    if (isPartialShare(pct)) {
      const verified = resolved?.get(mint);
      if (verified === undefined) return null;
      pct = verified;
    }
    weight += usd;
    locked += usd * pct;
  }
  if (weight <= 0) return null;
  return locked / weight;
}

/** true when the USD-weighted locked share reaches LP_LOCKED_MIN_PCT. */
export function lpLockState(
  markets: RugcheckMarket[],
  resolved?: ReadonlyMap<string, number>,
  omitMints?: ReadonlySet<string>,
): boolean | null {
  const share = lpLockedSharePct(markets, resolved, omitMints);
  if (share === null) return null;
  return share >= LP_LOCKED_MIN_PCT;
}
