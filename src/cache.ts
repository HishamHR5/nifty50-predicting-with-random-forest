/**
 * Simple on-disk candle cache (data/ folder) so retraining doesn't
 * re-download years of candles. Keyed by series name + date range, so it
 * auto-refreshes when the window moves to a new day. Delete the data/
 * folder to force a full re-download.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Candle } from './groww.js';
import { istDateKey } from './time.js';

const CACHE_DIR = 'data';

export async function cachedCandles(
  name: string,
  startSec: number,
  endSec: number,
  fetcher: () => Promise<Candle[]>,
): Promise<Candle[]> {
  const file = path.join(CACHE_DIR, `${name}_${istDateKey(startSec)}_${istDateKey(endSec)}.json`);
  try {
    const candles = JSON.parse(await readFile(file, 'utf8')) as Candle[];
    console.log(`  (from cache: ${file} — ${candles.length} candles)`);
    return candles;
  } catch {
    // cache miss — fetch and store
  }
  const candles = await fetcher();
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, JSON.stringify(candles), 'utf8');
  return candles;
}
