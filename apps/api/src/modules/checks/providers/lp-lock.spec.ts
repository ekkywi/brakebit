import {
  lpLockedSharePct,
  lpLockState,
  lpLockUnknownReason,
  lockerOwnerSet,
  isPartialShare,
  KNOWN_LOCKER_PROGRAM_IDS,
} from './lp-lock';

const LP = 'LpMint1111111111111111111111111111111111111';
const LP2 = 'LpMint2222222222222222222222222222222222222';
const SYSTEM = '11111111111111111111111111111111';

describe('lpLockState', () => {
  it('returns null when no pool has an LP token', () => {
    expect(
      lpLockState([{ lp: { lpMint: SYSTEM, lpLockedPct: 0, quoteUSD: 5000 } }]),
    ).toBeNull();
  });

  it('weights by USD: a large locked pool outweighs a small open one', () => {
    const markets = [
      { lp: { lpMint: LP, lpLockedPct: 100, quoteUSD: 1000 } },
      { lp: { lpMint: LP, lpLockedPct: 0, quoteUSD: 10 } },
    ];
    expect(lpLockedSharePct(markets)).toBeCloseTo((1000 * 100) / 1010, 5);
    expect(lpLockState(markets)).toBe(true);
  });

  it('is false when the USD-weighted share is below 95', () => {
    const markets = [
      { lp: { lpMint: LP, lpLockedPct: 0, quoteUSD: 1000 } },
      { lp: { lpMint: LP, lpLockedPct: 100, quoteUSD: 500 } },
    ];
    expect(lpLockState(markets)).toBe(false);
  });

  it('is null when any pool has an unresolved partial locked share', () => {
    const markets = [
      { lp: { lpMint: LP, lpLockedPct: 100, quoteUSD: 1000 } },
      { lp: { lpMint: LP2, lpLockedPct: 57.94, quoteUSD: 10 } },
    ];
    expect(lpLockedSharePct(markets)).toBeNull();
    expect(lpLockState(markets)).toBeNull();
  });

  it('uses on-chain resolved pct for partial pools', () => {
    const markets = [
      { lp: { lpMint: LP, lpLockedPct: 100, quoteUSD: 1000 } },
      { lp: { lpMint: LP2, lpLockedPct: 57.94, quoteUSD: 10 } },
    ];
    const resolved = new Map([[LP2, 0]]);
    expect(lpLockedSharePct(markets, resolved)).toBeCloseTo((1000 * 100) / 1010, 5);
    expect(lpLockState(markets, resolved)).toBe(true);
  });

  it('omits dust mints from the weight', () => {
    const markets = [
      { lp: { lpMint: LP, lpLockedPct: 100, quoteUSD: 1000 } },
      { lp: { lpMint: LP2, lpLockedPct: 40, quoteUSD: 10 } },
    ];
    const omit = new Set([LP2]);
    expect(lpLockedSharePct(markets, undefined, omit)).toBe(100);
    expect(lpLockState(markets, undefined, omit)).toBe(true);
  });

  it('is null when a pool has no locked share or no USD value', () => {
    expect(
      lpLockState([{ lp: { lpMint: LP, lpLockedPct: null, quoteUSD: 100 } }]),
    ).toBeNull();
    expect(
      lpLockState([{ lp: { lpMint: LP, lpLockedPct: 100, quoteUSD: null } }]),
    ).toBeNull();
  });

  it('gives a fixed reason for each unknown case', () => {
    expect(lpLockUnknownReason([])).toMatch(/No pool with an LP token/);
    expect(
      lpLockUnknownReason([{ lp: { lpMint: LP, lpLockedPct: 57.94, quoteUSD: 10 } }]),
    ).toMatch(/could not be verified/);
  });

  it('is null when the total USD weight is zero', () => {
    expect(
      lpLockState([{ lp: { lpMint: LP, lpLockedPct: 100, quoteUSD: 0 } }]),
    ).toBeNull();
  });
});

describe('lockerOwnerSet', () => {
  it('includes known programs and report lockers', () => {
    const set = lockerOwnerSet({
      a: { programID: 'CustomProgram11111111111111111111111111111', owner: 'Owner1111111111111111111111111111111111111' },
    });
    expect(set.has([...KNOWN_LOCKER_PROGRAM_IDS][0])).toBe(true);
    expect(set.has('CustomProgram11111111111111111111111111111')).toBe(true);
    expect(set.has('Owner1111111111111111111111111111111111111')).toBe(true);
  });
});

describe('isPartialShare', () => {
  it('detects open interval (0, 100)', () => {
    expect(isPartialShare(0)).toBe(false);
    expect(isPartialShare(100)).toBe(false);
    expect(isPartialShare(57.94)).toBe(true);
  });
});
