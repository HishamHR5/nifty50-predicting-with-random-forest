/**
 * Grid search: test multiple TARGET_PCT values (0.25% → 1%) with a fixed
 * 0.2% stop-loss, training a separate RandomForest for each combination.
 * Volume is included as a feature (rel_volume = bar vol / 20-bar avg vol).
 *
 * For each configuration reports:
 *  - up / down signal counts and precision on the held-out test set
 *  - Expected value per signal: precision×target − (1−precision)×stop
 *  - Total simulated P&L if every signal were traded with 1 unit
 *
 * Run: npm run grid
 *
 * NOT investment advice — paper-trade before trusting any of this.
 */
import { cachedCandles } from './cache.js';
import {
  DAILY_LEAD_IN_DAYS,
  DISCLAIMER,
  HORIZON,
  LABELS,
  MA_PERIOD,
  TEST_FRACTION,
  WINDOW_DAYS,
} from './config.js';
import { buildDataset } from './dataset.js';
import { fetchNifty10Min, fetchNiftyDaily, fetchVixDaily } from './groww.js';
import { evaluate } from './metrics.js';
import { trainModel } from './model.js';
import { DAY_SEC } from './time.js';

// ── Configuration grid ──────────────────────────────────────────────────────
const TARGET_PCTS = [0.0025, 0.005, 0.0075, 0.01]; // 0.25 / 0.5 / 0.75 / 1.0 %
const FIXED_STOP = 0.002; // 0.2 % stop-loss (fixed across all runs)
// ────────────────────────────────────────────────────────────────────────────

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

interface RunResult {
  targetPct: number;
  stopPct: number;
  nTrain: number;
  nTest: number;
  accuracy: number;
  upN: number;
  upPrec: number | null;
  downN: number;
  downPrec: number | null;
  /** Expected value per trade (signed %) assuming each signal is traded. */
  evUp: number | null;
  evDown: number | null;
  /** Sum of all per-trade EVs across the test set. */
  totalEV: number;
}

function expectedValue(precision: number | null, target: number, stop: number): number | null {
  if (precision === null) return null;
  return precision * target - (1 - precision) * stop;
}

async function main(): Promise<void> {
  console.log(DISCLAIMER + '\n');

  // Fetch data once — shared across all grid runs via disk cache.
  const now = Math.floor(Date.now() / 1000);
  const intradayStart = now - WINDOW_DAYS * DAY_SEC;
  const dailyStart = intradayStart - DAILY_LEAD_IN_DAYS * DAY_SEC;

  console.log(`Fetching ~${WINDOW_DAYS} days of data (cached after first run)…`);
  const [bars, niftyDaily, vixDaily] = await Promise.all([
    cachedCandles('nifty_10min', intradayStart, now, () => fetchNifty10Min(intradayStart, now)),
    cachedCandles('nifty_daily', dailyStart, now, () => fetchNiftyDaily(dailyStart, now)),
    cachedCandles('vix_daily', dailyStart, now, () => fetchVixDaily(dailyStart, now)),
  ]);
  console.log(`  ${bars.length} intraday bars  |  ${niftyDaily.length} daily  |  ${vixDaily.length} VIX days\n`);

  if (bars.length < 500) throw new Error('Too few bars. Increase WINDOW_DAYS.');

  const results: RunResult[] = [];

  for (const targetPct of TARGET_PCTS) {
    process.stdout.write(`Running TARGET=${pct(targetPct)} STOP=${pct(FIXED_STOP)} … `);

    const barriers = { targetPct, stopPct: FIXED_STOP, horizon: HORIZON };
    const { X, y, dropped } = buildDataset(bars, niftyDaily, vixDaily, MA_PERIOD, barriers);

    const cut = Math.floor(X.length * (1 - TEST_FRACTION));
    const trainX = X.slice(0, cut);
    const trainY = y.slice(0, cut);
    const testX = X.slice(cut);
    const testY = y.slice(cut);

    const rf = trainModel(trainX, trainY);
    const preds = rf.predict(testX) as number[];
    const ev = evaluate(testY, preds);

    // Label codes: 0=down, 1=flat, 2=up  (LABELS = ['down','flat','up'])
    const downCode = LABELS.indexOf('down');
    const upCode = LABELS.indexOf('up');

    const upPrec = ev.perClass['up']?.precision ?? null;
    const downPrec = ev.perClass['down']?.precision ?? null;
    const upN = ev.perClass['up']?.predicted ?? 0;
    const downN = ev.perClass['down']?.predicted ?? 0;

    const evUp = expectedValue(upPrec, targetPct, FIXED_STOP);
    const evDown = expectedValue(downPrec, targetPct, FIXED_STOP);

    // Total simulated P&L: for each test prediction, add the per-signal EV
    // if the model fired up/down, else 0 (flat = no trade).
    let totalEV = 0;
    for (const pred of preds) {
      if (pred === upCode && evUp !== null) totalEV += evUp;
      else if (pred === downCode && evDown !== null) totalEV += evDown;
    }

    results.push({
      targetPct,
      stopPct: FIXED_STOP,
      nTrain: trainX.length,
      nTest: testX.length,
      accuracy: ev.accuracy,
      upN,
      upPrec,
      downN,
      downPrec,
      evUp,
      evDown,
      totalEV,
    });

    const distStr = LABELS.map((l, c) => `${l}=${testY.filter((v) => v === c).length}`).join(' ');
    console.log(`done  (rows: ${X.length}, dropped: ${dropped}, test dist: ${distStr})`);
  }

  // ── Results table ─────────────────────────────────────────────────────────
  console.log('\n' + '═'.repeat(90));
  console.log('  Grid search results  —  features: dist_from_50ma, range_position, vix_level, vix_change, rel_volume');
  console.log('  Stop-loss fixed at 0.20% on all runs');
  console.log('═'.repeat(90));
  console.log(
    `${'Target'.padEnd(8)} ${'Stop'.padEnd(6)} ${'Test n'.padEnd(8)} ${'Acc'.padEnd(7)}` +
      ` ${'UP n'.padEnd(7)} ${'UP prec'.padEnd(9)} ${'EV/up'.padEnd(9)}` +
      ` ${'DN n'.padEnd(7)} ${'DN prec'.padEnd(9)} ${'EV/dn'.padEnd(9)} Total EV`,
  );
  console.log('─'.repeat(90));

  for (const r of results) {
    const fmt = (v: number | null) => (v === null ? '  n/a  ' : (v >= 0 ? '+' : '') + pct(v));
    console.log(
      `${pct(r.targetPct).padEnd(8)} ${pct(r.stopPct).padEnd(6)} ${String(r.nTest).padEnd(8)} ${(r.accuracy * 100).toFixed(1).padStart(5)}%  ` +
        `${String(r.upN).padEnd(7)} ${String(r.upPrec !== null ? (r.upPrec * 100).toFixed(1) + '%' : 'n/a').padEnd(9)} ${fmt(r.evUp).padEnd(9)} ` +
        `${String(r.downN).padEnd(7)} ${String(r.downPrec !== null ? (r.downPrec * 100).toFixed(1) + '%' : 'n/a').padEnd(9)} ${fmt(r.evDown).padEnd(9)} ${(r.totalEV >= 0 ? '+' : '') + pct(r.totalEV)}`,
    );
  }
  console.log('─'.repeat(90));

  // Best by total EV
  const best = results.reduce((a, b) => (b.totalEV > a.totalEV ? b : a));
  console.log(`\nBest total EV: TARGET=${pct(best.targetPct)}, STOP=0.20%`);
  console.log(`  → UP signals: ${best.upN} trades, precision ${best.upPrec !== null ? (best.upPrec * 100).toFixed(1) + '%' : 'n/a'}, EV/trade ${best.evUp !== null ? pct(best.evUp) : 'n/a'}`);
  console.log(`  → DN signals: ${best.downN} trades, precision ${best.downPrec !== null ? (best.downPrec * 100).toFixed(1) + '%' : 'n/a'}, EV/trade ${best.evDown !== null ? pct(best.evDown) : 'n/a'}`);
  console.log(`  → Simulated total EV over test period: ${(best.totalEV >= 0 ? '+' : '') + pct(best.totalEV)}`);

  console.log('\nNotes:');
  console.log('  • EV = precision×target − (1−precision)×stop. Positive means edge over random.');
  console.log('  • Total EV sums EV for every signal the model fired in the test set.');
  console.log('  • These are INDEX POINT returns — option P&L differs (IV crush, time decay, spreads).');
  console.log('  • Multiple testing: 4 configs scanned → some "edge" is noise. Paper-trade first.');
  console.log('  • Volume (rel_volume) is included but may be noisy on index instruments.');
  console.log('\n' + DISCLAIMER);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
