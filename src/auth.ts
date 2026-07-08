/**
 * Auth: resolve a Groww access token ("login").
 *
 * Priority:
 *  1. GROWW_ACCESS_TOKEN — paste a token directly (expires daily at 6 AM IST)
 *  2. GROWW_API_KEY + GROWW_TOTP_SECRET — TOTP flow: a fresh 6-digit code is
 *     computed from the seed and exchanged for an access token
 *  3. GROWW_API_KEY + GROWW_API_SECRET — checksum ("approval") flow
 *
 * Flows 2 and 3 both require the key to be "Approved" for the day on
 * https://groww.in/trade-api/api-keys.
 *
 * "Logout": Groww exposes no revoke endpoint — tokens simply expire at 6 AM
 * IST, and this process only ever holds the token in memory (never on disk),
 * so ending the run forgets it. Tokens can be revoked manually on the
 * dashboard above.
 */
import { createHash } from 'node:crypto';
import { GROWW_BASE_URL, REQUEST_TIMEOUT_MS } from './config.js';
import { generateTotp } from './totp.js';

/**
 * Single-flight: concurrent callers share ONE exchange. Groww invalidates
 * older tokens when a new one is generated, so minting several tokens in
 * parallel (e.g. three simultaneous data fetches) causes random 401s.
 */
let inflight: Promise<string> | null = null;

/** Test hook. */
export function resetTokenCache(): void {
  inflight = null;
}

export function getAccessToken(): Promise<string> {
  const direct = process.env.GROWW_ACCESS_TOKEN;
  if (direct) return Promise.resolve(direct);
  if (!inflight) {
    inflight = exchangeToken().catch((err: unknown) => {
      inflight = null; // allow retry after a failure
      throw err;
    });
  }
  return inflight;
}

async function exchangeToken(): Promise<string> {
  const apiKey = process.env.GROWW_API_KEY;
  const totpSecret = process.env.GROWW_TOTP_SECRET;
  const apiSecret = process.env.GROWW_API_SECRET;

  let body: Record<string, string>;
  if (apiKey && totpSecret) {
    body = { key_type: 'totp', totp: generateTotp(totpSecret) };
  } else if (apiKey && apiSecret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const checksum = createHash('sha256').update(apiSecret + timestamp).digest('hex');
    body = { key_type: 'approval', checksum, timestamp };
  } else {
    throw new Error(
      'No Groww credentials. Set GROWW_ACCESS_TOKEN, or GROWW_API_KEY plus either ' +
        'GROWW_TOTP_SECRET (TOTP flow) or GROWW_API_SECRET (approval flow), in .env (see .env.example).',
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${GROWW_BASE_URL}/token/api/access`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '<unreadable body>');
    throw new Error(
      `Groww token exchange failed (${res.status}): ${body}\n` +
        'Check that your API key is "Approved" for today on https://groww.in/trade-api/api-keys ' +
        'and that GROWW_API_SECRET is correct.',
    );
  }

  const json = (await res.json()) as { token?: string };
  if (!json.token) throw new Error('Groww token exchange succeeded but returned no token.');
  return json.token;
}
