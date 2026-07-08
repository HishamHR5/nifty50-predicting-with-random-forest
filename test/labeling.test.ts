import { describe, expect, it } from 'vitest';
import type { Candle } from '../src/groww.js';
import { tripleBarrierLabel } from '../src/labeling.js';

/** Epoch seconds for an IST wall-clock time. */
const ist = (s: string) => Math.floor(Date.parse(s + '+05:30') / 1000);

const T0 = ist('2026-01-05T10:00:00');
const TEN_MIN = 600;

/** Bar i minutes*10 after T0; flat OHLC at `px` unless high/low overridden. */
function bar(i: number, px: number, opts: { high?: number; low?: number; time?: number } = {}): Candle {
  return {
    time: opts.time ?? T0 + i * TEN_MIN,
    open: px,
    high: opts.high ?? px,
    low: opts.low ?? px,
    close: px,
  };
}

const OPTS = { targetPct: 0.005, stopPct: 0.005, horizon: 6 };
const ENTRY = 100;
const UP = ENTRY * 1.005; // 100.5
const DOWN = ENTRY * 0.995; // 99.5

describe('tripleBarrierLabel', () => {
  it("labels 'up' when the +0.5% barrier is touched first", () => {
    const bars = [bar(0, ENTRY), bar(1, 100.1), bar(2, 100.2, { high: UP })];
    // pad to a full horizon so the row would not be dropped either way
    for (let i = 3; i <= 6; i++) bars.push(bar(i, 100.2));
    expect(tripleBarrierLabel(bars, 0, OPTS)).toBe('up');
  });

  it("labels 'down' when the -0.5% barrier is touched first", () => {
    const bars = [bar(0, ENTRY), bar(1, 99.8, { low: DOWN }), bar(2, 101, { high: 101 })];
    expect(tripleBarrierLabel(bars, 0, OPTS)).toBe('down');
  });

  it("labels 'down' (conservative) when both barriers are touched in the same bar", () => {
    const bars = [bar(0, ENTRY), bar(1, 100, { high: UP, low: DOWN })];
    expect(tripleBarrierLabel(bars, 0, OPTS)).toBe('down');
  });

  it('first touch wins across bars', () => {
    // down barrier in bar 1, up barrier in bar 2 → down
    const bars = [bar(0, ENTRY), bar(1, 99.6, { low: DOWN }), bar(2, 100.6, { high: UP })];
    expect(tripleBarrierLabel(bars, 0, OPTS)).toBe('down');
  });

  it("labels 'flat' when neither barrier is touched within the full horizon", () => {
    const bars = [bar(0, ENTRY)];
    for (let i = 1; i <= 6; i++) bars.push(bar(i, 100.1, { high: 100.3, low: 99.8 }));
    expect(tripleBarrierLabel(bars, 0, OPTS)).toBe('flat');
  });

  it('barriers respect a custom reward:risk (target ≠ stop)', () => {
    const opts = { targetPct: 0.01, stopPct: 0.005, horizon: 6 };
    const bars = [bar(0, ENTRY)];
    // +0.6% high would hit a 0.5% target but NOT the 1% target; -0.5% low hits the stop
    for (let i = 1; i <= 6; i++) bars.push(bar(i, 100, { high: 100.6, low: 100 }));
    expect(tripleBarrierLabel(bars, 0, opts)).toBe('flat');
    bars[1] = bar(1, 100, { high: 101.0 });
    expect(tripleBarrierLabel(bars, 0, opts)).toBe('up');
  });

  it('drops the row (null) when the session ends before the horizon with no hit', () => {
    const bars = [bar(0, ENTRY), bar(1, 100.1), bar(2, 100.2)];
    // next bars belong to the following day
    const nextDay = ist('2026-01-06T09:15:00');
    for (let i = 0; i < 4; i++) bars.push(bar(i, 100.2, { time: nextDay + i * TEN_MIN }));
    expect(tripleBarrierLabel(bars, 0, OPTS)).toBeNull();
  });

  it('drops the row (null) at the end of the data with no hit', () => {
    const bars = [bar(0, ENTRY), bar(1, 100.1)];
    expect(tripleBarrierLabel(bars, 0, OPTS)).toBeNull();
  });

  it('still labels a barrier hit even if the session ends early', () => {
    const bars = [bar(0, ENTRY), bar(1, 100.6, { high: UP })]; // hit, then session ends
    expect(tripleBarrierLabel(bars, 0, OPTS)).toBe('up');
  });
});
