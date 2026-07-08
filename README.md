# Nifty10 — Nifty 50 near-term signal research MVP

> ⚠ **Research tool only — NOT investment advice. Paper-trade first. No orders are ever placed.**

Trains a random forest on Groww historical data to predict whether Nifty 50 will move **±0.5% within the next ~hour** (6 × 10-minute bars). Emits `up`, `down`, or `flat` with an entry, target, and stop-loss.

## What it does

- Pulls Nifty 50 + India VIX historical candles from the Groww API
- Trains a random forest on price/VIX features (never the raw index level)
- Validates walk-forward (most recent ~30% held out, never trained on)
- Prints an honest verdict — **"no edge" is a valid result**

## Requirements

- Node.js 20+
- An active [Groww Trading API](https://groww.in/trade-api/docs) subscription (without it, every data call returns 403)

## Required API keys

All go in a `.env` file (copy from `.env.example`). Pick **one** of these three auth options:

| Option | Variables needed | Notes |
|---|---|---|
| 1. TOTP (recommended) | `GROWW_API_KEY` + `GROWW_TOTP_SECRET` | Generate a **TOTP-type** key at [groww.in/trade-api/api-keys](https://groww.in/trade-api/api-keys); paste the base32 seed. Token is derived fresh on every run. |
| 2. Checksum | `GROWW_API_KEY` + `GROWW_API_SECRET` | "Approval" flow, same dashboard. |
| 3. Direct token | `GROWW_ACCESS_TOKEN` | Paste an access token directly. Expires daily at 6 AM IST. |

Options 1–2 need the key marked **"Approved"** for the day on the Groww dashboard.

Optional overrides (defaults shown): `TARGET_PCT=0.005`, `STOP_PCT=0.005`, `HORIZON=6`, `WINDOW_DAYS=270`, `VIX_SYMBOL=NSE-INDIAVIX`.

## Setup

```bash
npm install
cp .env.example .env   # then fill in your Groww credentials
```

## Run

```bash
npm run check     # verify auth + API access
npm run train      # fetch ~9 months of data, train, evaluate, save model.json
npm run predict    # load model.json, fetch latest candles, print signal + entry/target/stop
npm run signals     # replay the model over the held-out test period
npm test           # unit tests (fetch mocked)
npm run typecheck
```

## How it works

- **Features** per 10-min bar: `dist_from_50ma` (distance from trailing 50-day MA), `range_position` (position within the day's range), `vix_level`, `vix_change`.
- **Labels**: triple-barrier — `up` if the target % is hit before the stop %, `down` if stop hits first, `flat` if neither within the horizon.
- **Validation**: chronological walk-forward split, no lookahead into the test set.

Full field mapping lives in [`src/groww.ts`](src/groww.ts); label logic in [`src/labeling.ts`](src/labeling.ts).

## Caveats

Minimal research scaffold — ignores transaction costs, slippage, and regime changes. 0.5% intraday moves are rare in calm markets (imbalanced classes), and a model that looks fine on one 9-month window can stop working at any time. Use it to test whether price + VIX features have *any* edge — not to trade real money.
