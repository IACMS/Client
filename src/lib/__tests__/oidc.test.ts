import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  __resetOidcForTests,
  getAccessToken,
  handleOidcCallback,
  hasSession,
  onSessionChange,
  refreshTokens,
} from '../oidc';

const discovery = { authorization_endpoint: 'http://iam/auth', token_endpoint: 'http://iam/token', end_session_endpoint: 'http://iam/end' };
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
const idToken = (claims: object) => `${b64({ alg: 'none' })}.${b64(claims)}.sig`;

function mockFetch(token: (body: URLSearchParams) => { status?: number; json: object }) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/.well-known/openid-configuration')) return new Response(JSON.stringify(discovery), { status: 200 });
    const r = token(init?.body as URLSearchParams);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  });
}

function prepareLogin({ state = 's1', nonce = 'n1' } = {}) {
  sessionStorage.setItem('iacms.oidc.state', state);
  sessionStorage.setItem('iacms.oidc.verifier', 'v1');
  sessionStorage.setItem('iacms.oidc.nonce', nonce);
  sessionStorage.setItem('iacms.oidc.return_to', '/cases');
}

describe('IAM sign-in (oidc.ts)', () => {
  beforeEach(() => {
    __resetOidcForTests();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('exchanges the code for the IACMS API and keeps the access token in memory only', async () => {
    let sent: URLSearchParams | undefined;
    vi.stubGlobal('fetch', mockFetch((body) => {
      sent = body;
      return { json: { access_token: 'at1', refresh_token: 'rt1', id_token: idToken({ nonce: 'n1' }), expires_in: 600 } };
    }));
    prepareLogin();
    const result = await handleOidcCallback('code-1', 's1');
    expect(result.returnTo).toBe('/cases');
    expect(sent?.get('grant_type')).toBe('authorization_code');
    expect(sent?.get('resource')).toBe('https://api.iacms.local');
    expect(sent?.get('code_verifier')).toBe('v1');
    expect(getAccessToken()).toBe('at1');
    expect(sessionStorage.getItem('iacms.oidc.refresh_token')).toBe('rt1');
    expect(JSON.stringify({ ...localStorage })).not.toContain('at1');
    expect(sessionStorage.getItem('iacms.oidc.state')).toBeNull();
  });

  it('refuses a callback whose state or nonce does not match', async () => {
    vi.stubGlobal('fetch', mockFetch(() => ({ json: { access_token: 'x', id_token: idToken({ nonce: 'other' }) } })));
    prepareLogin();
    await expect(handleOidcCallback('code-2', 'wrong-state')).rejects.toThrow(/state/);
    prepareLogin();
    await expect(handleOidcCallback('code-3', 's1')).rejects.toThrow(/nonce/);
    expect(getAccessToken()).toBeNull();
  });

  it('refreshes with the refresh token, and ends the session when IAM refuses', async () => {
    sessionStorage.setItem('iacms.oidc.refresh_token', 'rt1');
    vi.stubGlobal('fetch', mockFetch((body) => {
      expect(body.get('grant_type')).toBe('refresh_token');
      return { json: { access_token: 'at2', refresh_token: 'rt2', expires_in: 600 } };
    }));
    expect(await refreshTokens()).toBe(true);
    expect(getAccessToken()).toBe('at2');

    const ended = vi.fn();
    onSessionChange(ended);
    vi.stubGlobal('fetch', mockFetch(() => ({ status: 400, json: { error: 'invalid_grant' } })));
    expect(await refreshTokens()).toBe(false);
    expect(ended).toHaveBeenCalledWith(false);
    expect(hasSession()).toBe(false);
  });
});
