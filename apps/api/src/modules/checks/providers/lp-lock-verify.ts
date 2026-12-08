import { PublicKey, type Connection } from '@solana/web3.js';
import { unpackMint } from '@solana/spl-token';
import {
  LP_LOCK_VERIFY_MAX_DEFAULT,
  LP_PARTIAL_DUST_PCT,
  PARTIAL_SHARE_REASON,
  SOURCE_REASON,
  isPartialShare,
  lockerOwnerSet,
  lpLockState,
  lpLockUnknownReason,
  lpTokenPools,
  type LpLockLookup,
  type RugcheckLocker,
  type RugcheckMarket,
} from './lp-lock';

export type VerifyPartialResult = {
  resolved: Map<string, number>;
  omitMints: Set<string>;
  /** true when every material partial mint was verified (or omitted as dust). */
  ok: boolean;
};

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function readLpSupplies(
  connection: Connection,
  lpMints: string[],
): Promise<Map<string, bigint>> {
  const supplies = new Map<string, bigint>();
  for (const group of chunk(lpMints, 100)) {
    const keys = group.map((m) => new PublicKey(m));
    const infos = await connection.getMultipleAccountsInfo(keys, 'confirmed');
    for (let i = 0; i < group.length; i++) {
      const info = infos[i];
      if (!info) continue;
      try {
        const data = Buffer.isBuffer(info.data)
          ? info.data
          : Buffer.from(info.data);
        const mint = unpackMint(
          keys[i],
          { ...info, data } as Parameters<typeof unpackMint>[1],
          info.owner,
        );
        supplies.set(group[i], mint.supply);
      } catch {
        // skip unreadable mint
      }
    }
  }
  return supplies;
}

async function lockedShareFromLargestAccounts(
  connection: Connection,
  lpMint: string,
  lockerOwners: ReadonlySet<string>,
): Promise<number | null> {
  try {
    const mintKey = new PublicKey(lpMint);
    const largest = await connection.getTokenLargestAccounts(mintKey, 'confirmed');
    const accounts = largest.value;
    if (accounts.length === 0) return 0;

    const infos = await connection.getMultipleAccountsInfo(
      accounts.map((a) => a.address),
      'confirmed',
    );

    let supply = 0n;
    let locked = 0n;
    for (let i = 0; i < accounts.length; i++) {
      const amount = BigInt(accounts[i].amount);
      supply += amount;
      const info = infos[i];
      if (!info?.data) continue;
      const raw = Buffer.isBuffer(info.data)
        ? info.data
        : Buffer.from(info.data);
      // SPL token account: owner pubkey at bytes 32..64
      const owner = new PublicKey(raw.subarray(32, 64)).toBase58();
      if (lockerOwners.has(owner)) locked += amount;
    }
    if (supply <= 0n) return 0;
    return Number((locked * 10000n) / supply) / 100;
  } catch {
    return null;
  }
}

/**
 * Verify Rugcheck mid-range LP locks on-chain:
 * - LP mint supply 0 → burned → 100%
 * - supply > 0 → share of largest accounts owned by known locker programs
 * Unverified leftovers above LP_PARTIAL_DUST_PCT of total LP USD → not ok.
 */
export async function verifyPartialLpLocks(
  connection: Connection,
  markets: RugcheckMarket[],
  lockerOwners: ReadonlySet<string>,
  verifyMax: number = LP_LOCK_VERIFY_MAX_DEFAULT,
): Promise<VerifyPartialResult> {
  const pools = lpTokenPools(markets);
  const partialByMint = new Map<string, number>();
  let totalUsd = 0;

  for (const pool of pools) {
    const usd =
      typeof pool.quoteUSD === 'number' && Number.isFinite(pool.quoteUSD)
        ? pool.quoteUSD
        : 0;
    totalUsd += usd;
    if (!isPartialShare(pool.lpLockedPct)) continue;
    partialByMint.set(
      pool.lpMint!,
      (partialByMint.get(pool.lpMint!) ?? 0) + usd,
    );
  }

  const resolved = new Map<string, number>();
  const omitMints = new Set<string>();
  if (partialByMint.size === 0) return { resolved, omitMints, ok: true };

  const mintList = [...partialByMint.keys()];
  const supplies = await readLpSupplies(connection, mintList);

  const needLockerCheck: { mint: string; usd: number }[] = [];
  for (const mint of mintList) {
    const supply = supplies.get(mint);
    if (supply === undefined) continue;
    if (supply === 0n) {
      resolved.set(mint, 100);
      continue;
    }
    needLockerCheck.push({ mint, usd: partialByMint.get(mint) ?? 0 });
  }

  needLockerCheck.sort((a, b) => b.usd - a.usd);
  const toVerify = needLockerCheck.slice(0, Math.max(0, verifyMax));
  const deferred = needLockerCheck.slice(Math.max(0, verifyMax));

  for (const { mint } of toVerify) {
    const pct = await lockedShareFromLargestAccounts(
      connection,
      mint,
      lockerOwners,
    );
    if (pct === null) continue;
    resolved.set(mint, pct);
  }

  let unresolvedUsd = 0;
  for (const { mint, usd } of deferred) {
    if (resolved.has(mint)) continue;
    omitMints.add(mint);
    unresolvedUsd += usd;
  }
  for (const mint of mintList) {
    if (resolved.has(mint) || omitMints.has(mint)) continue;
    unresolvedUsd += partialByMint.get(mint) ?? 0;
  }

  const dustLimit = totalUsd * (LP_PARTIAL_DUST_PCT / 100);
  const unresolvedBeyondOmit = mintList.filter(
    (m) => !resolved.has(m) && !omitMints.has(m),
  );
  if (unresolvedBeyondOmit.length > 0) {
    return { resolved, omitMints, ok: false };
  }
  if (unresolvedUsd > dustLimit) {
    for (const m of [...omitMints]) omitMints.delete(m);
    return { resolved, omitMints, ok: false };
  }
  return { resolved, omitMints, ok: true };
}

export async function fetchLpLockFromRugcheck(
  mint: string,
  connection?: Connection,
): Promise<LpLockLookup> {
  try {
    const res = await fetch(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      return {
        locked: null,
        note: `LP lock source (rugcheck) HTTP ${res.status}.`,
        reason: SOURCE_REASON,
      };
    }

    const data = (await res.json()) as {
      markets?: RugcheckMarket[] | null;
      lockers?: Record<string, RugcheckLocker> | null;
    };
    const markets = data.markets ?? [];
    const owners = lockerOwnerSet(data.lockers);

    let resolved: Map<string, number> | undefined;
    let omitMints: Set<string> | undefined;

    const hasPartial = lpTokenPools(markets).some((p) =>
      isPartialShare(p.lpLockedPct),
    );

    if (hasPartial) {
      if (!connection) {
        return {
          locked: null,
          note: 'LP lock unknown: partial locked share needs on-chain verification.',
          reason: PARTIAL_SHARE_REASON,
        };
      }
      const verified = await verifyPartialLpLocks(connection, markets, owners);
      if (!verified.ok) {
        return {
          locked: null,
          note: 'LP lock unknown: partial locked share could not be verified on-chain.',
          reason: lpLockUnknownReason(markets, verified.resolved),
        };
      }
      resolved = verified.resolved;
      omitMints = verified.omitMints;
    }

    const locked = lpLockState(markets, resolved, omitMints);
    if (locked === null) {
      return {
        locked: null,
        note: 'LP lock unknown: no pool with an LP token and a verified USD-weighted locked share from Rugcheck.',
        reason: lpLockUnknownReason(markets, resolved),
      };
    }
    return {
      locked,
      source: resolved?.size
        ? 'rugcheck.xyz:markets.lp+on-chain-verify'
        : 'rugcheck.xyz:markets.lp',
    };
  } catch (error) {
    return {
      locked: null,
      note: `LP lock source (rugcheck) failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
      reason: SOURCE_REASON,
    };
  }
}
