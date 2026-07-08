/** Shared dataset assembly: bars + daily series → aligned (X, y, times). */
import { MA_PERIOD } from './config.js';
import { computeFeatures, dailyFromCandles, toVector } from './features.js';
import type { Candle } from './groww.js';
import { DEFAULT_BARRIERS, labelAll, type BarrierOptions } from './labeling.js';
import { encodeLabel } from './model.js';

export interface Dataset {
  X: number[][];
  y: number[];
  /** Bar time (epoch seconds) per row. */
  times: number[];
  /** Rows dropped (insufficient history or incomplete forward window). */
  dropped: number;
}

export function buildDataset(
  bars: Candle[],
  niftyDailyCandles: Candle[],
  vixDailyCandles: Candle[],
  maPeriod: number = MA_PERIOD,
  barriers: BarrierOptions = DEFAULT_BARRIERS,
): Dataset {
  const features = computeFeatures(
    bars,
    dailyFromCandles(niftyDailyCandles),
    dailyFromCandles(vixDailyCandles),
    maPeriod,
  );
  const labels = labelAll(bars, barriers);

  const X: number[][] = [];
  const y: number[] = [];
  const times: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const f = features[i];
    const l = labels[i];
    if (!f || !l) continue;
    X.push(toVector(f));
    y.push(encodeLabel(l));
    times.push((bars[i] as { time: number }).time);
  }
  return { X, y, times, dropped: bars.length - X.length };
}
