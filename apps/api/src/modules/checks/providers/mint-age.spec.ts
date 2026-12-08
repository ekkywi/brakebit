import {
  MINT_AGE_PAGE_SIZE,
  resolveMintAgeMaxPages,
  fetchMintAgeHours,
} from './mint-age';

describe('resolveMintAgeMaxPages', () => {
  it('defaults to 5 and clamps', () => {
    expect(resolveMintAgeMaxPages(undefined)).toBe(5);
    expect(resolveMintAgeMaxPages('')).toBe(5);
    expect(resolveMintAgeMaxPages('3')).toBe(3);
    expect(resolveMintAgeMaxPages('0')).toBe(1);
    expect(resolveMintAgeMaxPages('99')).toBe(20);
  });
});

describe('fetchMintAgeHours', () => {
  const mint = { toBase58: () => 'Mint111111111111111111111111111111111111111' };

  it('returns age when the first page is short', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const connection = {
      getSignaturesForAddress: jest.fn().mockResolvedValue([
        { signature: 'sig-new', blockTime: nowSec },
        { signature: 'sig-old', blockTime: nowSec - 3600 },
      ]),
    };

    const result = await fetchMintAgeHours(connection as never, mint as never, 3);
    expect(result.ageHours).toBe(1);
    expect(result.reason).toBeUndefined();
    expect(result.source).toContain('1p');
    expect(connection.getSignaturesForAddress).toHaveBeenCalledTimes(1);
  });

  it('paginates until a short page and uses the oldest blockTime', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const fullPage = Array.from({ length: MINT_AGE_PAGE_SIZE }, (_, i) => ({
      signature: `sig-${i}`,
      blockTime: nowSec - i,
    }));
    const shortPage = [
      { signature: 'older-a', blockTime: nowSec - 10_000 },
      { signature: 'oldest', blockTime: nowSec - 7200 },
    ];
    const connection = {
      getSignaturesForAddress: jest
        .fn()
        .mockResolvedValueOnce(fullPage)
        .mockResolvedValueOnce(shortPage),
    };

    const result = await fetchMintAgeHours(connection as never, mint as never, 5);
    expect(result.ageHours).toBe(2);
    expect(connection.getSignaturesForAddress).toHaveBeenCalledTimes(2);
    expect(connection.getSignaturesForAddress.mock.calls[1][1].before).toBe(
      fullPage[MINT_AGE_PAGE_SIZE - 1].signature,
    );
  });

  it('stays unknown when every page is full up to the max', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const fullPage = Array.from({ length: MINT_AGE_PAGE_SIZE }, (_, i) => ({
      signature: `sig-${i}`,
      blockTime: nowSec - i,
    }));
    const connection = {
      getSignaturesForAddress: jest.fn().mockResolvedValue(fullPage),
    };

    const result = await fetchMintAgeHours(connection as never, mint as never, 2);
    expect(result.ageHours).toBeNull();
    expect(result.reason).toMatch(/longer than the pages/);
    expect(connection.getSignaturesForAddress).toHaveBeenCalledTimes(2);
  });
});
