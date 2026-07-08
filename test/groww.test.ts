import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchCandles, fetchCandlesChunked, GrowwApiError } from '../src/groww.js';

function jsonResponse(candles: unknown[], init: { ok?: boolean; status?: number; body?: string } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    statusText: '',
    text: async () => init.body ?? '',
    json: async () => ({ status: 'SUCCESS', payload: { candles } }),
  };
}

const QUERY = {
  growwSymbol: 'NSE-NIFTY',
  interval: '10minute',
  startSec: 1_750_000_000,
  endSec: 1_750_100_000,
};

describe('fetchCandles', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.GROWW_ACCESS_TOKEN = 'test-token';
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('calls the Groww candles endpoint with the right params and headers', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));
    await fetchCandles(QUERY);

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toContain('https://api.groww.in/v1/historical/candles');
    expect(url.searchParams.get('exchange')).toBe('NSE');
    expect(url.searchParams.get('segment')).toBe('CASH');
    expect(url.searchParams.get('groww_symbol')).toBe('NSE-NIFTY');
    expect(url.searchParams.get('candle_interval')).toBe('10minute');
    expect(url.searchParams.get('start_time')).toBe(String(QUERY.startSec));
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer test-token');
    expect(headers['X-API-VERSION']).toBe('1.0');
    expect(headers['Accept']).toBe('application/json');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps rows to typed candles, parsing IST string timestamps, and sorts ascending', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse([
        ['2026-01-05T09:25:00', 2, 3, 1, 2.5, 0, null],
        [1767584700, 1, 2, 0.5, 1.5, 0, null], // 2026-01-05 09:15:00 IST as epoch
        ['garbage'],
      ]),
    );
    const candles = await fetchCandles(QUERY);
    expect(candles).toHaveLength(2);
    expect(candles[0]).toEqual({ time: 1767584700, open: 1, high: 2, low: 0.5, close: 1.5 });
    expect(candles[1]!.time).toBe(Math.floor(Date.parse('2026-01-05T09:25:00+05:30') / 1000));
    expect(candles[1]!.close).toBe(2.5);
  });

  it('retries on 429 rate-limit and succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse([], { ok: false, status: 429, body: 'rate limited' }))
      .mockResolvedValueOnce(jsonResponse([[1000, 1, 2, 0.5, 1.5, 0]]));
    const candles = await fetchCandles(QUERY);
    expect(candles).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  }, 15_000);

  it('throws GrowwApiError with status and body on non-2xx', async () => {
    fetchMock.mockResolvedValue(jsonResponse([], { ok: false, status: 401, body: 'unauthorized' }));
    const err = await fetchCandles(QUERY).catch((e) => e);
    expect(err).toBeInstanceOf(GrowwApiError);
    expect(err.status).toBe(401);
    expect(err.message).toContain('401');
    expect(err.message).toContain('unauthorized');
  });

  it('throws a clear error when no Groww credentials are set', async () => {
    delete process.env.GROWW_ACCESS_TOKEN;
    delete process.env.GROWW_API_KEY;
    delete process.env.GROWW_API_SECRET;
    await expect(fetchCandles(QUERY)).rejects.toThrow(/GROWW_ACCESS_TOKEN|GROWW_API_KEY/);
  });
});

describe('fetchCandlesChunked', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env.GROWW_ACCESS_TOKEN = 'test-token';
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('splits the range into chunks, de-dupes overlapping candles, and sorts', async () => {
    // 40-day range with 25-day chunks → 2 requests; both return an overlapping candle.
    fetchMock
      .mockResolvedValueOnce(jsonResponse([[2000, 1, 1, 1, 1, 0], [1000, 1, 1, 1, 1, 0]]))
      .mockResolvedValueOnce(jsonResponse([[2000, 1, 1, 1, 1, 0], [3000, 1, 1, 1, 1, 0]]));

    const startSec = 0;
    const endSec = 40 * 86_400;
    const candles = await fetchCandlesChunked(
      { growwSymbol: 'NSE-NIFTY', interval: '10minute', startSec, endSec },
      25,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstUrl = fetchMock.mock.calls[0]![0] as URL;
    const secondUrl = fetchMock.mock.calls[1]![0] as URL;
    expect(firstUrl.searchParams.get('end_time')).toBe(String(25 * 86_400));
    expect(secondUrl.searchParams.get('start_time')).toBe(String(25 * 86_400));
    expect(secondUrl.searchParams.get('end_time')).toBe(String(endSec));

    expect(candles.map((c) => c.time)).toEqual([1000, 2000, 3000]); // de-duped + ascending
  });
});
