import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccessToken, resetTokenCache } from '../src/auth.js';

function clearAuthEnv() {
  delete process.env.GROWW_ACCESS_TOKEN;
  delete process.env.GROWW_API_KEY;
  delete process.env.GROWW_API_SECRET;
  delete process.env.GROWW_TOTP_SECRET;
}

describe('getAccessToken', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    clearAuthEnv();
    resetTokenCache();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    clearAuthEnv();
  });

  it('uses GROWW_ACCESS_TOKEN directly without any network call', async () => {
    process.env.GROWW_ACCESS_TOKEN = 'direct-token';
    await expect(getAccessToken()).resolves.toBe('direct-token');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exchanges API key + secret via the checksum flow', async () => {
    process.env.GROWW_API_KEY = 'my-key';
    process.env.GROWW_API_SECRET = 'my-secret';
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '',
      json: async () => ({ token: 'exchanged-token' }),
    });

    await expect(getAccessToken()).resolves.toBe('exchanged-token');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toBe('https://api.groww.in/v1/token/api/access');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer my-key');

    const body = JSON.parse(init.body as string) as {
      key_type: string;
      checksum: string;
      timestamp: string;
    };
    expect(body.key_type).toBe('approval');
    expect(body.checksum).toBe(
      createHash('sha256').update('my-secret' + body.timestamp).digest('hex'),
    );
  });

  it('uses the TOTP flow when GROWW_TOTP_SECRET is set (takes priority over secret)', async () => {
    process.env.GROWW_API_KEY = 'my-key';
    process.env.GROWW_API_SECRET = 'my-secret';
    process.env.GROWW_TOTP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '',
      json: async () => ({ token: 'totp-token' }),
    });

    await expect(getAccessToken()).resolves.toBe('totp-token');

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as { key_type: string; totp: string };
    expect(body.key_type).toBe('totp');
    expect(body.totp).toMatch(/^\d{6}$/);
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer my-key');
  });

  it('shares one exchange across CONCURRENT callers (single-flight)', async () => {
    process.env.GROWW_API_KEY = 'my-key';
    process.env.GROWW_API_SECRET = 'my-secret';
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '',
      json: async () => ({ token: 'exchanged-token' }),
    });

    const [a, b, c] = await Promise.all([getAccessToken(), getAccessToken(), getAccessToken()]);
    expect([a, b, c]).toEqual(['exchanged-token', 'exchanged-token', 'exchanged-token']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caches the exchanged token for the rest of the run', async () => {
    process.env.GROWW_API_KEY = 'my-key';
    process.env.GROWW_API_SECRET = 'my-secret';
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '',
      json: async () => ({ token: 'exchanged-token' }),
    });

    await getAccessToken();
    await getAccessToken();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws with status and body when the exchange fails', async () => {
    process.env.GROWW_API_KEY = 'my-key';
    process.env.GROWW_API_SECRET = 'my-secret';
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'key not approved',
      json: async () => ({}),
    });

    const err = await getAccessToken().catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('401');
    expect((err as Error).message).toContain('key not approved');
  });

  it('throws a clear error when no credentials are set at all', async () => {
    await expect(getAccessToken()).rejects.toThrow(/GROWW_ACCESS_TOKEN|GROWW_API_KEY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
