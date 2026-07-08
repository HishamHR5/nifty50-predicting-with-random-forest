import 'dotenv/config';

function envNum(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const v = Number(raw);
  return Number.isFinite(v) ? v : fallback;
}

/** Profit barrier as a fraction of entry. Grid search winner: 1.00% target / 0.20% stop (5:1 R:R). */
export const TARGET_PCT = envNum('TARGET_PCT', 0.01);
/** Loss barrier as a fraction of entry. */
export const STOP_PCT = envNum('STOP_PCT', 0.002);
/** Forward bars scanned by the triple-barrier label (6 x 10min ≈ 1 hour). */
export const HORIZON = envNum('HORIZON', 6);
/** Intraday training window in calendar days (~9 months). */
export const WINDOW_DAYS = envNum('WINDOW_DAYS', 270);

/** Extra daily-candle lead-in so the 50-day MA exists for the earliest bars. */
export const DAILY_LEAD_IN_DAYS = 80;
/** Trailing moving-average period in trading days. */
export const MA_PERIOD = 50;
/** Most recent fraction of rows held out as the walk-forward test set. */
export const TEST_FRACTION = 0.3;

/** Groww API */
export const GROWW_BASE_URL = process.env.GROWW_BASE_URL ?? 'https://api.groww.in/v1';
export const REQUEST_TIMEOUT_MS = 10_000;
export const NIFTY_SYMBOL = 'NSE-NIFTY';
export const VIX_SYMBOL = process.env.VIX_SYMBOL ?? 'NSE-INDIAVIX';
export const INTRADAY_INTERVAL = '10minute';
export const DAILY_INTERVAL = '1day';
/** Chunk spans under Groww's per-request caps (10-min: 90 days, daily: 180). */
export const INTRADAY_CHUNK_DAYS = 80;
export const DAILY_CHUNK_DAYS = 150;

/** Random forest size (trade training time vs quality). */
export const N_ESTIMATORS = envNum('N_ESTIMATORS', 200);

export const MODEL_PATH = 'model.json';

export const LABELS = ['down', 'flat', 'up'] as const;
export type Label = (typeof LABELS)[number];

export const FEATURE_NAMES = [
  'dist_from_50ma',
  'range_position',
  'vix_level',
  'vix_change',
  'rel_volume',
] as const;

export const DISCLAIMER =
  '⚠ Research tool only — NOT investment advice. Signals are experimental; paper-trade first. No orders are placed.';
