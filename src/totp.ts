/**
 * Minimal RFC 6238 TOTP (SHA-1, 30s period, 6 digits) — what Groww's
 * authenticator-style API keys use. No external dependency.
 */
import { createHmac } from 'node:crypto';

const B32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Accept a seed pasted in any common shape: bare base32, quoted, or a full
 * otpauth://totp/...?secret=XXX&... URL decoded from a QR code.
 */
export function normalizeTotpSecret(raw: string): string {
  let s = raw.trim().replace(/^["']+|["']+$/g, '');
  if (s.toLowerCase().startsWith('otpauth://')) {
    const match = /[?&]secret=([^&]+)/i.exec(s);
    if (!match) throw new Error('otpauth:// URL has no secret= parameter.');
    s = decodeURIComponent(match[1] as string);
  }
  return s;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error(`Invalid base32 character in TOTP secret: "${ch}"`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Current 6-digit TOTP code for a base32 secret. */
export function generateTotp(
  secretBase32: string,
  epochMs: number = Date.now(),
  periodSec = 30,
  digits = 6,
): string {
  const counter = Math.floor(epochMs / 1000 / periodSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', base32Decode(normalizeTotpSecret(secretBase32)))
    .update(counterBuf)
    .digest();
  const offset = (hmac[hmac.length - 1] as number) & 0x0f;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(code).padStart(digits, '0');
}
