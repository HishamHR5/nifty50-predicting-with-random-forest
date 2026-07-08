/**
 * Load model.json, fetch the latest candles, and print a tradeable signal
 * with entry / target / stop-loss. Run: npm run predict
 */
import { DISCLAIMER } from './config.js';
import { predictLatest } from './predictLatest.js';

const fmt = (v: number) => v.toFixed(2);

async function main(): Promise<void> {
  console.log(DISCLAIMER + '\n');

  const p = await predictLatest();

  console.log(`As of bar:  ${p.asOf}`);
  console.log(`Signal:     ${p.signal.toUpperCase()}`);
  console.log(
    'Probabilities: ' +
      Object.entries(p.probabilities)
        .map(([label, prob]) => `${label}=${(prob * 100).toFixed(1)}%`)
        .join('  '),
  );
  console.log(`Entry:      ${fmt(p.entry)}`);
  if (p.signal === 'flat' || p.target === null || p.stop === null) {
    console.log('Target:     — (flat: no trade)');
    console.log('Stop-loss:  — (flat: no trade)');
  } else {
    console.log(`Target:     ${fmt(p.target)}  (${p.signal === 'up' ? '+' : '-'}${(p.targetPct * 100).toFixed(2)}%)`);
    console.log(`Stop-loss:  ${fmt(p.stop)}  (${p.signal === 'up' ? '-' : '+'}${(p.stopPct * 100).toFixed(2)}%)`);
    console.log(`Horizon:    next ${p.horizon} × 10-min bars (~${p.horizon * 10} minutes)`);
  }

  console.log('\n' + DISCLAIMER);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
