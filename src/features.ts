/**
 * Feature engineering: one row per 10-minute bar, using only information
 * available at or before that bar. The absolute index level is never a feature.
 */
import { MA_PERIOD } from './config.js';
import type { Candle } from './groww.js';
import { istDateKey } from './time.js';

export interface DailyPoint {
  /** IST calendar date, YYYY-MM-DD. */
  date: string;
  close: number;
}

export interface FeatureRow {
  /** Fractional distance of close from the trailing 50-day MA (close/ma - 1). */
  distFrom50ma: number;
  /** Where close sits in the day's running high–low range (0 = low, 1 = high). */
  rangePosition: number;
  /** India VIX daily close for the bar's day (latest available at/before it). */
  vixLevel: number;
  /** Fractional VIX change vs the prior trading day. */
  vixChange: number;
  /** Bar volume relative to the rolling 20-bar average (1.0 = average). */
  relVolume: number;
}

/** Collapse daily candles into (date, close) points, last value per date, sorted. */
export function dailyFromCandles(candles: Candle[]): DailyPoint[] {
  const byDate = new Map<string, number>();
  for (const c of candles) byDate.set(istDateKey(c.time), c.close); // sorted input → last write wins
  return [...byDate.entries()]
    .map(([date, close]) => ({ date, close }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** First index i with dates[i] >= key. */
function lowerBound(dates: string[], key: string): number {
  let lo = 0;
  let hi = dates.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((dates[mid] as string) < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index i with dates[i] > key. */
function upperBound(dates: string[], key: string): number {
  let lo = 0;
  let hi = dates.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((dates[mid] as string) <= key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Compute the feature row for every bar (aligned by index).
 * Returns null where history is insufficient (e.g. fewer than `maPeriod`
 * completed trading days before the bar, or no prior VIX day).
 */
export function computeFeatures(
  bars: Candle[],
  niftyDaily: DailyPoint[],
  vixDaily: DailyPoint[],
  maPeriod: number = MA_PERIOD,
): (FeatureRow | null)[] {
  const niftyDates = niftyDaily.map((d) => d.date);
  const vixDates = vixDaily.map((d) => d.date);
  const maCache = new Map<string, number | null>();
  const vixCache = new Map<string, { level: number; change: number } | null>();

  /** Trailing MA of the last `maPeriod` daily closes strictly BEFORE `date` (no lookahead). */
  function maFor(date: string): number | null {
    let cached = maCache.get(date);
    if (cached === undefined) {
      const idx = lowerBound(niftyDates, date);
      if (idx < maPeriod) {
        cached = null;
      } else {
        let sum = 0;
        for (let i = idx - maPeriod; i < idx; i++) sum += (niftyDaily[i] as DailyPoint).close;
        cached = sum / maPeriod;
      }
      maCache.set(date, cached);
    }
    return cached;
  }

  /** Latest VIX close at/before `date`, plus its change vs the prior trading day. */
  function vixFor(date: string): { level: number; change: number } | null {
    let cached = vixCache.get(date);
    if (cached === undefined) {
      const idx = upperBound(vixDates, date) - 1;
      if (idx < 1) {
        cached = null;
      } else {
        const level = (vixDaily[idx] as DailyPoint).close;
        const prev = (vixDaily[idx - 1] as DailyPoint).close;
        cached = prev > 0 ? { level, change: level / prev - 1 } : null;
      }
      vixCache.set(date, cached);
    }
    return cached;
  }

  const REL_VOL_WINDOW = 20;

  const out: (FeatureRow | null)[] = [];
  let currentDay = '';
  let runHigh = -Infinity;
  let runLow = Infinity;

  for (let idx = 0; idx < bars.length; idx++) {
    const bar = bars[idx] as Candle;
    const day = istDateKey(bar.time);
    if (day !== currentDay) {
      currentDay = day;
      runHigh = -Infinity;
      runLow = Infinity;
    }
    runHigh = Math.max(runHigh, bar.high);
    runLow = Math.min(runLow, bar.low);

    const ma = maFor(day);
    const vix = vixFor(day);
    if (ma === null || ma <= 0 || vix === null) {
      out.push(null);
      continue;
    }

    const rangePosition =
      runHigh === runLow ? 0.5 : Math.min(1, Math.max(0, (bar.close - runLow) / (runHigh - runLow)));

    // Relative volume: bar volume / avg volume of prior REL_VOL_WINDOW bars.
    // Falls back to 1.0 if volume data is absent or history is too short.
    let relVolume = 1.0;
    if (bar.volume > 0 && idx >= REL_VOL_WINDOW) {
      let volSum = 0;
      let volCount = 0;
      for (let k = idx - REL_VOL_WINDOW; k < idx; k++) {
        const v = (bars[k] as Candle).volume;
        if (v > 0) { volSum += v; volCount++; }
      }
      if (volCount > 0) relVolume = bar.volume / (volSum / volCount);
    }

    out.push({
      distFrom50ma: bar.close / ma - 1,
      rangePosition,
      vixLevel: vix.level,
      vixChange: vix.change,
      relVolume,
    });
  }
  return out;
}

/** Feature vector in the fixed order matching FEATURE_NAMES. */
export function toVector(row: FeatureRow): number[] {
  return [row.distFrom50ma, row.rangePosition, row.vixLevel, row.vixChange, row.relVolume];
}
