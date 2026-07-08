/**
 * All Groww API access and field mapping lives here.
 * The rest of the code only ever sees clean, typed `Candle`s
 * (epoch-seconds time, OHLC numbers, sorted ascending, de-duped).
 */
import { getAccessToken } from './auth.js';
import {
  DAILY_CHUNK_DAYS,
  DAILY_INTERVAL,
  GROWW_BASE_URL,
  INTRADAY_CHUNK_DAYS,
  INTRADAY_INTERVAL,
  NIFTY_SYMBOL,
  REQUEST_TIMEOUT_MS,
  VIX_SYMBOL,
} from './config.js';
import { DAY_SEC } from './time.js';

export interface Candle {
  /** Bar start time, epoch seconds (UTC). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Trade volume for the bar (shares/units). 0 if not returned by API. */
  volume: number;
}

export class GrowwApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
  ) {
    super(`Groww API error ${status}: ${body}`);
    this.name = 'GrowwApiError';
  }
}

export interface CandleQuery {
  growwSymbol: string;
  /** Groww candle_interval, e.g. "10minute" | "1day". */
  interval: string;
  startSec: number;
  endSec: number;
  exchange?: string;
  segment?: string;
}

/** Groww returns timestamps either as epoch seconds or as IST "yyyy-MM-dd(T| )HH:mm:ss" strings. */
function parseTimestamp(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.floor(raw);
  if (typeof raw === 'string') {
    const ms = Date.parse(raw.replace(' ', 'T') + '+05:30');
    if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  }
  return null;
}

function mapCandles(rows: unknown): Candle[] {
  if (!Array.isArray(rows)) return [];
  const out: Candle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const time = parseTimestamp(row[0]);
    const [, open, high, low, close, vol] = row as [unknown, number, number, number, number, number];
    const ohlc = [open, high, low, close];
    if (time === null || !ohlc.every((v) => typeof v === 'number' && Number.isFinite(v))) continue;
    const volume = typeof vol === 'number' && Number.isFinite(vol) ? vol : 0;
    out.push({ time, open, high, low, close, volume });
  }
  out.sort((a, b) => a.time - b.time);
  return out;
}

/**
 * Rate limiting: all Groww requests in this process run one at a time with a
 * minimum gap, and 429s are retried with exponential backoff. The trainer
 * fires many chunked requests at once, which otherwise breaches the limit.
 */
const MIN_REQUEST_GAP_MS = 350;
const MAX_RETRIES_ON_429 = 3;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let requestQueue: Promise<void> = Promise.resolve();

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = requestQueue.then(async () => {
    const result = await fn();
    await sleep(MIN_REQUEST_GAP_MS);
    return result;
  });
  requestQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Single request to GET /historical/candles (throttled, with 429 retry).
 * Throws GrowwApiError on non-2xx.
 */
export async function fetchCandles(q: CandleQuery): Promise<Candle[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await throttled(() => requestCandles(q));
    } catch (err) {
      if (err instanceof GrowwApiError && err.status === 429 && attempt < MAX_RETRIES_ON_429) {
        await sleep(1000 * 2 ** attempt); // 1s, 2s, 4s
        continue;
      }
      throw err;
    }
  }
}

async function requestCandles(q: CandleQuery): Promise<Candle[]> {
  const url = new URL(`${GROWW_BASE_URL}/historical/candles`);
  url.searchParams.set('exchange', q.exchange ?? 'NSE');
  url.searchParams.set('segment', q.segment ?? 'CASH');
  url.searchParams.set('groww_symbol', q.growwSymbol);
  url.searchParams.set('start_time', String(q.startSec));
  url.searchParams.set('end_time', String(q.endSec));
  url.searchParams.set('candle_interval', q.interval);

  const token = await getAccessToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-API-VERSION': '1.0',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '<unreadable body>');
    throw new GrowwApiError(res.status, body);
  }

  const json = (await res.json()) as { payload?: { candles?: unknown } };
  return mapCandles(json?.payload?.candles);
}

/**
 * Groww caps the range per request, so fetch in `chunkDays` spans,
 * then de-dupe by timestamp and sort ascending.
 */
export async function fetchCandlesChunked(q: CandleQuery, chunkDays: number): Promise<Candle[]> {
  const byTime = new Map<number, Candle>();
  const span = chunkDays * DAY_SEC;
  for (let start = q.startSec; start < q.endSec; start += span) {
    const end = Math.min(start + span, q.endSec);
    const candles = await fetchCandles({ ...q, startSec: start, endSec: end });
    for (const c of candles) byTime.set(c.time, c);
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

export function fetchNifty10Min(startSec: number, endSec: number): Promise<Candle[]> {
  return fetchCandlesChunked(
    { growwSymbol: NIFTY_SYMBOL, interval: INTRADAY_INTERVAL, startSec, endSec },
    INTRADAY_CHUNK_DAYS,
  );
}

export function fetchNiftyDaily(startSec: number, endSec: number): Promise<Candle[]> {
  return fetchCandlesChunked(
    { growwSymbol: NIFTY_SYMBOL, interval: DAILY_INTERVAL, startSec, endSec },
    DAILY_CHUNK_DAYS,
  );
}

export function fetchVixDaily(startSec: number, endSec: number): Promise<Candle[]> {
  return fetchCandlesChunked(
    { growwSymbol: VIX_SYMBOL, interval: DAILY_INTERVAL, startSec, endSec },
    DAILY_CHUNK_DAYS,
  );
}
