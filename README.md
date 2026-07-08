# Nifty10 — Nifty 50 near-term signal research MVP

> ⚠ **Research tool only — NOT investment advice. Paper-trade first. No orders are ever placed.**

Trains a random forest on Groww historical data to predict whether Nifty 50 will move **±0.5% within the next ~hour** (6 × 10-minute bars), and emits a signal — `up`, `down`, or `flat` — with a concrete entry, target, and stop-loss on every non-flat signal.

## Setup

Requires Node 20+ and an active [Groww trading API](https://groww.in/trade-api/docs) subscription.

```bash
npm install
cp .env.example .env   # then fill in your Groww credentials
```

Auth, three options (fill in one in `.env`): **1)** `GROWW_API_KEY` + `GROWW_TOTP_SECRET` — generate a TOTP-type key on the [API key dashboard](https://groww.in/trade-api/api-keys) and paste the base32 seed; a 6-digit code and fresh access token are derived automatically each run. **2)** `GROWW_API_KEY` + `GROWW_API_SECRET` — checksum ("approval") flow, same dashboard. **3)** `GROWW_ACCESS_TOKEN` — paste a token directly (expires daily at 6 AM IST). Options 1–2 need the key "Approved" for the day on the dashboard; all options need an active Trading API subscription, or every data call returns 403. There is no logout endpoint — tokens live only in process memory and expire at 6 AM IST (revocable manually on the dashboard).

## Run

```bash
npm run train     # fetch ~9 months of data, train, evaluate honestly, save model.json
npm run predict   # load model.json, fetch latest candles, print signal + entry/target/stop
npm test          # unit tests (labeling, features, Groww client — fetch mocked)
npm run typecheck
```

## How it works

Data (all via Groww `GET /v1/historical/candles`, chunked to respect per-request range caps, de-duped, sorted): Nifty 50 10-minute OHLC over `WINDOW_DAYS` (default 270), Nifty 50 daily candles with ~80 days lead-in for the 50-day MA, and India VIX daily candles. All Groww field mapping lives in `src/groww.ts`.

Features per 10-min bar (never the absolute index level): `dist_from_50ma` (fractional distance of close from the trailing 50-day MA, computed from days strictly before the bar), `range_position` (close within the day's running high–low range, 0–1), `vix_level` (that day's India VIX), and `vix_change` (vs the prior trading day). Note: `vix_level` uses the bar day's daily VIX close per spec, which carries mild lookahead intraday during historical training.

Labels use a triple-barrier scheme: enter at a bar's close, scan the next `HORIZON` bars' highs/lows in the same session — `up` if +`TARGET_PCT` is touched before −`STOP_PCT`, `down` if the stop is hit first (both in one bar counts as `down`, conservative), `flat` if neither within the horizon, dropped if the session ends first. `TARGET_PCT:STOP_PCT` is the reward:risk ratio; all three are configurable in `src/config.ts` or via env.

Validation is walk-forward: the split is chronological, with the most recent ~30% held out. `npm run train` reports accuracy, up/down precision and recall, a confusion matrix, and a majority-class baseline — and prints an honest verdict. **"No edge" is a valid result**; if the model doesn't clearly beat the baseline, do not trust its signals.

`predictLatest()` (in `src/predictLatest.ts`) returns `{ signal, probabilities, entry, target, stop, targetPct, stopPct, horizon }` — `target`/`stop` are `entry × (1 ± pct)` mirrored by direction, and `null` for `flat`.

## Caveats

This is a deliberately minimal research scaffold. It ignores transaction costs, slippage, and regime changes; 0.5% intraday moves are rare in calm markets, so classes are imbalanced; and a model that looked fine on one 9-month window can stop working at any time. Use it to test whether price + VIX features have *any* edge — not to trade real money.
