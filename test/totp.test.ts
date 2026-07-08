import { describe, expect, it } from 'vitest';
import { base32Decode, generateTotp, normalizeTotpSecret } from '../src/totp.js';

// RFC 6238 test secret: ASCII "12345678901234567890" in base32.
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('base32Decode', () => {
  it('decodes the RFC 6238 secret', () => {
    expect(base32Decode(RFC_SECRET).toString('ascii')).toBe('12345678901234567890');
  });

  it('tolerates lowercase, spaces and padding', () => {
    expect(base32Decode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq===').toString('ascii')).toBe(
      '12345678901234567890',
    );
  });

  it('rejects invalid characters', () => {
    expect(() => base32Decode('ABC1')).toThrow(/Invalid base32/); // '1' is not in the alphabet
  });
});

describe('normalizeTotpSecret', () => {
  it('passes a bare seed through (trimming quotes/whitespace)', () => {
    expect(normalizeTotpSecret(`  "${RFC_SECRET}" `)).toBe(RFC_SECRET);
  });

  it('extracts the secret from a pasted otpauth:// QR link', () => {
    const url = `otpauth://totp/Groww:user?secret=${RFC_SECRET}&issuer=Groww&period=30`;
    expect(normalizeTotpSecret(url)).toBe(RFC_SECRET);
    expect(generateTotp(url, 59_000)).toBe('287082'); // works end-to-end too
  });
});

describe('generateTotp', () => {
  // Truncated 6-digit versions of the RFC 6238 SHA-1 test vectors.
  it.each([
    [59_000, '287082'],
    [1_111_111_109_000, '081804'],
    [1_234_567_890_000, '005924'],
  ])('matches RFC 6238 at t=%dms → %s', (epochMs, expected) => {
    expect(generateTotp(RFC_SECRET, epochMs)).toBe(expected);
  });

  it('always returns 6 digits (preserves leading zeros)', () => {
    expect(generateTotp(RFC_SECRET, 1_234_567_890_000)).toMatch(/^\d{6}$/);
  });
});
