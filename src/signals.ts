/**
 * Replay the trained model over the held-out test period and list every
 * non-flat signal it would have fired — when, with what confidence, and
 * whether the call was right. Run: npm run signals
 */
import {
  DAILY_LEAD_IN_DAYS,
  DISCLAIMER,
  MODEL_PATH,
  TEST_FRACTION,
  WINDOW_DAYS,
  type Label,
} from './config.js';
import { cachedCandles } from './cache.js';
import { buildDataset } from './dataset.js';
import { fetchNifty10Min, fetchNiftyDaily, fetchVixDaily } from './groww.js';
import { decodeLabel, loadModel, predictProbabilities } from './model.js';
import { DAY_SEC } from './time.js';

const istTime = (epochSec: number) =>
  new Date((epochSec + 5.5 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' IST';

async function main(): Promise<void> {
  console.log(DISCLAIMER + '\n');

  const { rf, meta } = await loadModel(MODEL_PATH);
  const now = Math.floor(Date.now() / 1000);
  const intradayStart = now - WINDOW_DAYS * DAY_SEC;
  const dailyStart = intradayStart - DAILY_LEAD_IN_DAYS * DAY_SEC;

  const [bars, niftyDailyCandles, vixDailyCandles] = await Promise.all([
    cachedCandles('nifty_10min', intradayStart, now, () => fetchNifty10Min(intradayStart, now)),
    cachedCandles('nifty_daily', dailyStart, now, () => fetchNiftyDaily(dailyStart, now)),
    cachedCandles('vix_daily', dailyStart, now, () => fetchVixDaily(dailyStart, now)),
  ]);

  const { X, y, times } = buildDataset(bars, niftyDailyCandles, vixDailyCandles, meta.params.maPeriod, {
    targetPct: meta.params.targetPct,
    stopPct: meta.params.stopPct,
    horizon: meta.params.horizon,
  });

  // Same walk-forward split as training: review only the unseen test portion.
  const cut = Math.floor(X.length * (1 - TEST_FRACTION));
  const testX = X.slice(cut);
  const testY = y.slice(cut);
  const testT = times.slice(cut);

  const preds = rf.predict(testX);
  const probs = predictProbabilities(rf, testX);

  const counts: Record<string, number> = { up: 0, down: 0, flat: 0 };
  interface Hit { time: number; signal: Label; prob: number; actual: Label; correct: boolean }
  const fired: Hit[] = [];
  for (let i = 0; i < preds.length; i++) {
    const signal = decodeLabel(preds[i] as number);
    counts[signal] = (counts[signal] ?? 0) + 1;
    if (signal === 'flat') continue;
    fired.push({
      time: testT[i] as number,
      signal,
      prob: probs[i]?.[preds[i] as number] ?? 0,
      actual: decodeLabel(testY[i] as number),
      correct: preds[i] === testY[i],
    });
  }

  console.log('=== Historical signal review (held-out test period) ===');
  console.log(`Test period: ${istTime(testT[0] as number)} → ${istTime(testT[testT.length - 1] as number)}`);
  console.log(`Bars: ${testX.length}  |  model said: up ${counts.up}×, down ${counts.down}×, flat ${counts.flat}×\n`);

  if (fired.length === 0) {
    console.log('The model NEVER said up or down in the test period — it always predicts flat.');
    console.log('That usually means ±0.5% moves are too rare/unpredictable for these features.');
    return;
  }

  for (const dir of ['up', 'down'] as const) {
    const sigs = fired.filter((f) => f.signal === dir);
    const correct = sigs.filter((f) => f.correct).length;
    if (sigs.length > 0) {
      console.log(
        `'${dir}' signals: ${sigs.length}, correct: ${correct} → precision ${((correct / sigs.length) * 100).toFixed(1)}%`,
      );
    } else {
      console.log(`'${dir}' signals: none fired in the test period.`);
    }
  }

  const recent = fired.slice(-20);
  console.log(`\nMost recent ${recent.length} non-flat signals:`);
  for (const f of recent) {
    console.log(
      `  ${istTime(f.time)}  ${f.signal.toUpperCase().padEnd(4)} conf ${(f.prob * 100).toFixed(0).padStart(3)}%  actual: ${f.actual.padEnd(4)}  ${f.correct ? 'HIT' : 'miss'}`,
    );
  }

  console.log('\n' + DISCLAIMER);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
