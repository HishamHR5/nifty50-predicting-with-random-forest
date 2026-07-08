/**
 * Diagnostic: verify auth, then probe each Groww data endpoint with the
 * same token to see exactly what this account/subscription can access.
 * Run: npm run check
 */
import { getAccessToken } from './auth.js';
import { GROWW_BASE_URL } from './config.js';
import { DAY_SEC } from './time.js';

async function probe(name: string, url: string, token: string): Promise<void> {
  try {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-API-VERSION': '1.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.text()).slice(0, 160).replace(/\s+/g, ' ');
    console.log(`${res.ok ? '  ✔' : '  ✘'} ${name}: HTTP ${res.status} ${body}`);
  } catch (err) {
    console.log(`  ✘ ${name}: ${err instanceof Error ? err.message : err}`);
  }
}

async function main(): Promise<void> {
  console.log('1) Resolving Groww access token…');
  const token = await getAccessToken();
  console.log(`   OK — token in hand (${token.slice(0, 10)}…, length ${token.length})\n`);

  const now = Math.floor(Date.now() / 1000);
  const start = now - 5 * DAY_SEC;

  console.log('2) Probing data endpoints with that token:');
  await probe(
    'Live LTP            ',
    `${GROWW_BASE_URL}/live-data/ltp?segment=CASH&exchange_symbols=NSE_NIFTY`,
    token,
  );
  await probe(
    'Historical (new)    ',
    `${GROWW_BASE_URL}/historical/candles?exchange=NSE&segment=CASH&groww_symbol=NSE-NIFTY&start_time=${start}&end_time=${now}&candle_interval=1day`,
    token,
  );
  await probe(
    'Historical (legacy) ',
    `${GROWW_BASE_URL}/historical/candle/range?exchange=NSE&segment=CASH&trading_symbol=NIFTY&start_time=${start}&end_time=${now}&interval_in_minutes=1440`,
    token,
  );

  console.log(
    '\nInterpretation: if Live works but Historical endpoints fail with 403, your',
  );
  console.log(
    'API subscription tier does not include historical/backtesting data access.',
  );
}

main().catch((err) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
