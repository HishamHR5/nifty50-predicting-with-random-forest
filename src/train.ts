/**
 * Train pipeline: fetch Groww data → features → triple-barrier labels →
 * walk-forward split → RandomForest → evaluation vs baseline → model.json.
 *
 * Run: npm run train
 */
import {
  DAILY_LEAD_IN_DAYS,
  DISCLAIMER,
  HORIZON,
  LABELS,
  MA_PERIOD,
  MODEL_PATH,
  STOP_PCT,
  TARGET_PCT,
  TEST_FRACTION,
  WINDOW_DAYS,
  type Label,
} from './config.js';
import { cachedCandles } from './cache.js';
import { buildDataset } from './dataset.js';
import { fetchNifty10Min, fetchNiftyDaily, fetchVixDaily } from './groww.js';
import { saveModel, trainModel } from './model.js';
import { evaluate, formatEvaluation, majorityClass } from './metrics.js';
import { DAY_SEC, istDateKey } from './time.js';

async function main(): Promise<void> {
  console.log(DISCLAIMER + '\n');

  const now = Math.floor(Date.now() / 1000);
  const intradayStart = now - WINDOW_DAYS * DAY_SEC;
  const dailyStart = intradayStart - DAILY_LEAD_IN_DAYS * DAY_SEC;

  console.log(`Fetching ~${WINDOW_DAYS} days of Nifty 50 10-min candles, daily candles and India VIX…`);
  const [bars, niftyDailyCandles, vixDailyCandles] = await Promise.all([
    cachedCandles('nifty_10min', intradayStart, now, () => fetchNifty10Min(intradayStart, now)),
    cachedCandles('nifty_daily', dailyStart, now, () => fetchNiftyDaily(dailyStart, now)),
    cachedCandles('vix_daily', dailyStart, now, () => fetchVixDaily(dailyStart, now)),
  ]);
  console.log(
    `  ${bars.length} intraday bars, ${niftyDailyCandles.length} daily bars, ${vixDailyCandles.length} VIX days\n`,
  );
  if (bars.length < 500) throw new Error('Too few intraday bars to train on. Widen WINDOW_DAYS.');

  const { X, y, times, dropped } = buildDataset(bars, niftyDailyCandles, vixDailyCandles);
  console.log(`Dataset: ${X.length} rows (dropped ${dropped})`);
  const dist = (ys: number[]) =>
    LABELS.map((l, c) => `${l}=${ys.filter((v) => v === c).length}`).join('  ');
  console.log(`Class distribution: ${dist(y)}\n`);

  // Walk-forward split: train on the older portion, test on the most recent ~30%.
  const cut = Math.floor(X.length * (1 - TEST_FRACTION));
  const trainX = X.slice(0, cut);
  const trainY = y.slice(0, cut);
  const testX = X.slice(cut);
  const testY = y.slice(cut);
  console.log(
    `Split by date — train: ${trainX.length} rows (… ${istDateKey(times[cut - 1] as number)}), ` +
      `test: ${testX.length} rows (${istDateKey(times[cut] as number)} …)\n`,
  );

  console.log('Training RandomForestClassifier…');
  const rf = trainModel(trainX, trainY);

  const predicted = rf.predict(testX);
  const ev = evaluate(testY, predicted);

  const majority = majorityClass(trainY); // chosen from TRAIN data only
  const baseline = evaluate(
    testY,
    testY.map(() => majority),
  );

  console.log('\n=== Test-set results (unseen, most recent ~30%) ===');
  console.log(formatEvaluation(ev));
  console.log(
    `\nBaseline (always predict '${LABELS[majority]}'): accuracy ${(baseline.accuracy * 100).toFixed(1)}%`,
  );

  // Honest verdict.
  const up = ev.perClass['up']!;
  const down = ev.perClass['down']!;
  const beatsBaseline = ev.accuracy > baseline.accuracy + 0.02;
  const upUseful = up.precision !== null && up.precision >= 0.5 && up.predicted >= 20;
  const downUseful = down.precision !== null && down.precision >= 0.5 && down.predicted >= 20;

  console.log('\n=== Verdict ===');
  if (beatsBaseline && (upUseful || downUseful)) {
    console.log(
      'The model beats the majority-class baseline and shows some precision on directional calls.',
    );
    if (!upUseful) console.log("  Caveat: 'up' precision/coverage is weak — treat up signals with suspicion.");
    if (!downUseful) console.log("  Caveat: 'down' precision/coverage is weak — treat down signals with suspicion.");
    console.log('This is a weak statistical edge at best. Paper-trade before trusting any of it.');
  } else {
    console.log('NO CLEAR EDGE: the model does not convincingly beat the majority-class baseline,');
    console.log('or its up/down precision is too weak to act on. Do NOT trust these signals.');
    console.log('That is an honest result — price + VIX features may simply not predict ±0.5% moves.');
  }

  await saveModel(MODEL_PATH, rf, {
    targetPct: TARGET_PCT,
    stopPct: STOP_PCT,
    horizon: HORIZON,
    maPeriod: MA_PERIOD,
  });
  console.log(`\nModel saved to ${MODEL_PATH}`);
  console.log('\n' + DISCLAIMER);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
