/**
 * Triple-barrier labeling. For each bar, simulate entering at its close and
 * scan the next `horizon` bars of the SAME session:
 *  - 'up'   if high touches entry*(1+targetPct) before low touches entry*(1-stopPct)
 *  - 'down' if the stop is touched first (or both touch within one bar — conservative)
 *  - 'flat' if neither barrier is touched within the full horizon
 *  - null   (drop) if the session ends / data runs out before the horizon completes
 *           without a barrier hit.
 */
import { HORIZON, STOP_PCT, TARGET_PCT, type Label } from './config.js';
import type { Candle } from './groww.js';
import { istDateKey } from './time.js';

export interface BarrierOptions {
  targetPct: number;
  stopPct: number;
  horizon: number;
}

export const DEFAULT_BARRIERS: BarrierOptions = {
  targetPct: TARGET_PCT,
  stopPct: STOP_PCT,
  horizon: HORIZON,
};

export function tripleBarrierLabel(
  bars: Candle[],
  index: number,
  opts: BarrierOptions = DEFAULT_BARRIERS,
): Label | null {
  const bar = bars[index];
  if (!bar) return null;
  const entry = bar.close;
  const day = istDateKey(bar.time);
  const upLevel = entry * (1 + opts.targetPct);
  const downLevel = entry * (1 - opts.stopPct);

  let scanned = 0;
  for (let j = index + 1; j <= index + opts.horizon; j++) {
    const fwd = bars[j];
    if (!fwd || istDateKey(fwd.time) !== day) break; // end of session / data
    scanned++;
    const hitUp = fwd.high >= upLevel;
    const hitDown = fwd.low <= downLevel;
    if (hitDown) return 'down'; // both-in-one-bar also resolves 'down' (conservative)
    if (hitUp) return 'up';
  }
  // No barrier hit: 'flat' only if we saw the full horizon, else drop the row.
  return scanned === opts.horizon ? 'flat' : null;
}

/** Label every bar (aligned by index; null = drop). */
export function labelAll(bars: Candle[], opts: BarrierOptions = DEFAULT_BARRIERS): (Label | null)[] {
  return bars.map((_, i) => tripleBarrierLabel(bars, i, opts));
}
