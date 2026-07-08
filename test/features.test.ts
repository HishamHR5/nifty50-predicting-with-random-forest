import { describe, expect, it } from 'vitest';
import { computeFeatures, dailyFromCandles, toVector, type DailyPoint } from '../src/features.js';
import type { Candle } from '../src/groww.js';

const ist = (s: string) => Math.floor(Date.parse(s + '+05:30') / 1000);

function dailySeries(startDay: number, closes: number[]): DailyPoint[] {
  return closes.map((close, i) => {
    const d = new Date(Date.UTC(2026, 0, startDay + i));
    return { date: d.toISOString().slice(0, 10), close };
  });
}

describe('dailyFromCandles', () => {
  it('keeps the last close per IST date, sorted ascending', () => {
    const candles: Candle[] = [
      { time: ist('2026-01-05T09:15:00'), open: 1, high: 1, low: 1, close: 10 },
      { time: ist('2026-01-05T15:30:00'), open: 1, high: 1, low: 1, close: 11 },
      { time: ist('2026-01-06T09:15:00'), open: 1, high: 1, low: 1, close: 12 },
    ];
    expect(dailyFromCandles(candles)).toEqual([
      { date: '2026-01-05', close: 11 },
      { date: '2026-01-06', close: 12 },
    ]);
  });
});

describe('computeFeatures', () => {
  // 3 trading days of daily history before the bar day, MA period 3 for easy math.
  const niftyDaily = dailySeries(1, [100, 102, 104]); // Jan 1-3, MA = 102
  const vixDaily: DailyPoint[] = [
    { date: '2026-01-02', close: 12 },
    { date: '2026-01-05', close: 15 }, // bar day; prior trading day = Jan 2
  ];

  const bars: Candle[] = [
    { time: ist('2026-01-05T09:15:00'), open: 100, high: 106, low: 102, close: 105 },
    { time: ist('2026-01-05T09:25:00'), open: 105, high: 105, low: 101, close: 104 },
  ];

  it('computes dist_from_50ma from the trailing MA of days strictly before the bar', () => {
    const rows = computeFeatures(bars, niftyDaily, vixDaily, 3);
    expect(rows[0]).not.toBeNull();
    expect(rows[0]!.distFrom50ma).toBeCloseTo(105 / 102 - 1, 10);
  });

  it("computes range_position within the day's RUNNING high-low range", () => {
    const rows = computeFeatures(bars, niftyDaily, vixDaily, 3);
    // bar 0: range 102..106 → close 105 → 0.75
    expect(rows[0]!.rangePosition).toBeCloseTo(0.75, 10);
    // bar 1: running range widens to 101..106 → close 104 → 3/5
    expect(rows[1]!.rangePosition).toBeCloseTo(0.6, 10);
  });

  it("uses the bar day's VIX and its change vs the prior trading day", () => {
    const rows = computeFeatures(bars, niftyDaily, vixDaily, 3);
    expect(rows[0]!.vixLevel).toBe(15);
    expect(rows[0]!.vixChange).toBeCloseTo(15 / 12 - 1, 10);
  });

  it('falls back to the most recent prior VIX day when the bar day is missing', () => {
    const vix: DailyPoint[] = [
      { date: '2026-01-01', close: 10 },
      { date: '2026-01-02', close: 12 },
    ];
    const rows = computeFeatures(bars, niftyDaily, vix, 3);
    expect(rows[0]!.vixLevel).toBe(12);
    expect(rows[0]!.vixChange).toBeCloseTo(0.2, 10);
  });

  it('returns null when there are not enough daily closes for the MA', () => {
    const rows = computeFeatures(bars, dailySeries(1, [100, 102]), vixDaily, 3);
    expect(rows[0]).toBeNull();
  });

  it('returns null when there is no prior VIX day to compute the change', () => {
    const rows = computeFeatures(bars, niftyDaily, [{ date: '2026-01-05', close: 15 }], 3);
    expect(rows[0]).toBeNull();
  });

  it('never uses the absolute index level: vector is [dist, rangePos, vix, vixChange]', () => {
    const rows = computeFeatures(bars, niftyDaily, vixDaily, 3);
    const v = toVector(rows[0]!);
    expect(v).toHaveLength(4);
    expect(v[0]).toBeCloseTo(105 / 102 - 1, 10);
    expect(v).not.toContain(105); // raw close never appears
  });
});
