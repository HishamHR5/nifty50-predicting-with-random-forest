/**
 * BTST pattern scanner: backtests "condition today → buy at close, sell
 * tomorrow" rules on Nifty 50 daily data since 2020, including the user's
 * rule (fall ≥ 2.25% → buy, sell tomorrow) and a grid of similar ideas.
 *
 * Honest by design: every pattern reports its sample size, win rate, average
 * and worst outcome. Win rates on tiny samples are flagged as unreliable.
 * Run: npm run patterns
 */
import { cachedCandles } from './cache.js';
import { DISCLAIMER } from './config.js';
import { fetchNiftyDaily, fetchVixDaily } from './groww.js';
import { istDateKey } from './time.js';

interface Day {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

interface PatternStat {
  name: string;
  exit: string;
  n: number;
  winRate: number;
  avg: number;
  median: number;
  worst: number;
  best: number;
}

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

function stats(name: string, exit: string, rets: number[]): PatternStat {
  const sorted = [...rets].sort((a, b) => a - b);
  const wins = rets.filter((r) => r > 0).length;
  return {
    name,
    exit,
    n: rets.length,
    winRate: rets.length ? wins / rets.length : 0,
    avg: rets.length ? rets.reduce((s, r) => s + r, 0) / rets.length : 0,
    median: sorted.length ? (sorted[sorted.length >> 1] as number) : 0,
    worst: sorted[0] ?? 0,
    best: sorted[sorted.length - 1] ?? 0,
  };
}

async function main(): Promise<void> {
  console.log(DISCLAIMER + '\n');

  const now = Math.floor(Date.now() / 1000);
  const start = Math.floor(Date.parse('2020-01-01T00:00:00+05:30') / 1000); // Groww data starts 2020

  const [niftyCandles, vixCandles] = await Promise.all([
    cachedCandles('nifty_daily_full', start, now, () => fetchNiftyDaily(start, now)),
    cachedCandles('vix_daily_full', start, now, () => fetchVixDaily(start, now)),
  ]);

  const days: Day[] = niftyCandles.map((c) => ({ date: istDateKey(c.time), ...c }));
  const vixByDate = new Map(vixCandles.map((c) => [istDateKey(c.time), c.close]));
  console.log(`Loaded ${days.length} trading days (${days[0]?.date} → ${days[days.length - 1]?.date})\n`);

  // Per-day context (index i refers to "today"; entry is today's close).
  const ccRet = (i: number) => (days[i] as Day).close / (days[i - 1] as Day).close - 1; // close vs prev close
  const ocRet = (i: number) => (days[i] as Day).close / (days[i] as Day).open - 1; // intraday open→close
  const vixChg = (i: number): number | null => {
    const v0 = vixByDate.get((days[i - 1] as Day).date);
    const v1 = vixByDate.get((days[i] as Day).date);
    return v0 && v1 ? v1 / v0 - 1 : null;
  };
  const ma50 = (i: number): number | null => {
    if (i < 50) return null;
    let s = 0;
    for (let j = i - 50; j < i; j++) s += (days[j] as Day).close;
    return s / 50;
  };

  // Conditions: "should I buy at today's close?"
  const conditions: Array<{ name: string; test: (i: number) => boolean }> = [
    ...[0.01, 0.015, 0.02, 0.0225, 0.03].map((t) => ({
      name: `Fall ≥ ${(t * 100).toFixed(2)}% (vs prev close)`,
      test: (i: number) => ccRet(i) <= -t,
    })),
    ...[0.0225].map((t) => ({
      name: `Intraday fall ≥ ${(t * 100).toFixed(2)}% (open→close)`,
      test: (i: number) => ocRet(i) <= -t,
    })),
    { name: 'Two consecutive down days', test: (i) => i >= 2 && ccRet(i) < 0 && ccRet(i - 1) < 0 },
    { name: 'VIX jumps ≥ 10%', test: (i) => (vixChg(i) ?? 0) >= 0.1 },
    {
      name: 'Fall ≥ 1.5% AND VIX jumps ≥ 10%',
      test: (i) => ccRet(i) <= -0.015 && (vixChg(i) ?? 0) >= 0.1,
    },
    {
      name: 'Close ≥ 3% below 50-day MA',
      test: (i) => {
        const m = ma50(i);
        return m !== null && (days[i] as Day).close <= m * 0.97;
      },
    },
    ...[0.01, 0.02].map((t) => ({
      name: `Rise ≥ ${(t * 100).toFixed(2)}% (momentum)`,
      test: (i: number) => ccRet(i) >= t,
    })),
  ];

  // Exits for a long entered at today's close.
  const exits: Array<{ name: string; ret: (i: number) => number }> = [
    { name: 'sell next OPEN (BTST gap)', ret: (i) => (days[i + 1] as Day).open / (days[i] as Day).close - 1 },
    { name: 'sell next CLOSE', ret: (i) => (days[i + 1] as Day).close / (days[i] as Day).close - 1 },
  ];

  const results: PatternStat[] = [];
  for (const cond of conditions) {
    for (const exit of exits) {
      const rets: number[] = [];
      for (let i = 1; i < days.length - 1; i++) if (cond.test(i)) rets.push(exit.ret(i));
      if (rets.length > 0) results.push(stats(cond.name, exit.name, rets));
    }
  }

  results.sort((a, b) => b.winRate - a.winRate);

  console.log('=== Pattern scan: long Nifty at close → exit tomorrow ===');
  console.log('(index returns, BEFORE costs; option P&L differs — see notes)\n');
  for (const r of results) {
    const flag = r.n < 30 ? '  ⚠ TOO FEW SAMPLES — unreliable' : '';
    console.log(`${r.name}  →  ${r.exit}`);
    console.log(
      `   n=${r.n}  win ${(r.winRate * 100).toFixed(1)}%  avg ${pct(r.avg)}  median ${pct(r.median)}  worst ${pct(r.worst)}  best ${pct(r.best)}${flag}`,
    );
  }

  const robust90 = results.filter((r) => r.winRate >= 0.9 && r.n >= 30);
  console.log('\n=== Verdict ===');
  if (robust90.length === 0) {
    console.log('No pattern reaches a 90% win rate with a meaningful sample (n ≥ 30).');
    console.log('Win rates above ~60% with decent samples are already notable for index BTST.');
    console.log('Anything showing 90%+ on a handful of instances is luck, not an edge.');
  } else {
    for (const r of robust90) {
      console.log(`${r.name} → ${r.exit}: ${(r.winRate * 100).toFixed(1)}% over n=${r.n}.`);
    }
    console.log('Treat even these with suspicion: scanning many patterns inflates win rates');
    console.log('(multiple-testing bias). Validate on fresh data before believing any of it.');
  }

  console.log('\nNotes for the call-buying version of this idea:');
  console.log('- After a big fall, VIX spikes → calls are EXPENSIVE. Even if Nifty bounces,');
  console.log('  IV crush + theta can make the call lose. Index return here is an optimistic ceiling.');
  console.log('- Costs (brokerage, STT, slippage, option spreads) eat thin overnight edges.');
  console.log('\n' + DISCLAIMER);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
