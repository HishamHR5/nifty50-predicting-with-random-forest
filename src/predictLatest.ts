import { MA_PERIOD, MODEL_PATH, type Label } from './config.js';
import { computeFeatures, dailyFromCandles, toVector } from './features.js';
import { fetchNifty10Min, fetchNiftyDaily, fetchVixDaily } from './groww.js';
import { decodeLabel, loadModel, predictProbabilities } from './model.js';
import { DAY_SEC } from './time.js';

export interface Prediction {
  signal: Label;
  probabilities: Record<string, number>;
  entry: number;
  target: number | null;
  stop: number | null;
  targetPct: number;
  stopPct: number;
  horizon: number;
  /** ISO time of the bar the prediction is based on. */
  asOf: string;
}

/**
 * Fetch the most recent candles, build the feature row for the latest
 * 10-minute bar, and predict with the saved model.
 */
export async function predictLatest(modelPath: string = MODEL_PATH): Promise<Prediction> {
  const { rf, meta } = await loadModel(modelPath);
  const now = Math.floor(Date.now() / 1000);

  // Enough lead-in for the trailing MA (~80 calendar days ≈ 50+ trading days)
  // and a couple of weeks of intraday bars (holiday-safe).
  const [bars, niftyDailyCandles, vixDailyCandles] = await Promise.all([
    fetchNifty10Min(now - 15 * DAY_SEC, now),
    fetchNiftyDaily(now - (meta.params.maPeriod + 40) * DAY_SEC, now),
    fetchVixDaily(now - 15 * DAY_SEC, now),
  ]);
  if (bars.length === 0) throw new Error('No recent 10-minute candles returned by Groww.');

  const features = computeFeatures(
    bars,
    dailyFromCandles(niftyDailyCandles),
    dailyFromCandles(vixDailyCandles),
    meta.params.maPeriod ?? MA_PERIOD,
  );
  const last = features[features.length - 1];
  if (!last) {
    throw new Error(
      'Could not build features for the latest bar (insufficient daily/VIX history in the fetched window).',
    );
  }

  const [code] = rf.predict([toVector(last)]);
  const signal = decodeLabel(code as number);
  const [probs] = predictProbabilities(rf, [toVector(last)]);
  const probabilities = Object.fromEntries(
    (meta.labels as readonly string[]).map((label, i) => [label, probs?.[i] ?? 0]),
  );

  const entry = (bars[bars.length - 1] as { close: number }).close;
  const { targetPct, stopPct, horizon } = meta.params;
  let target: number | null = null;
  let stop: number | null = null;
  if (signal === 'up') {
    target = entry * (1 + targetPct);
    stop = entry * (1 - stopPct);
  } else if (signal === 'down') {
    target = entry * (1 - targetPct);
    stop = entry * (1 + stopPct);
  }

  return {
    signal,
    probabilities,
    entry,
    target,
    stop,
    targetPct,
    stopPct,
    horizon,
    asOf: new Date((bars[bars.length - 1] as { time: number }).time * 1000).toISOString(),
  };
}
