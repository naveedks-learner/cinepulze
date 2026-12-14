import { beforeAll, describe, expect, it } from 'vitest';
import { guardRequest } from '../../src/lib/http/guard';
import { makeSigner, testEnv } from '../helpers/access';

let signer: Awaited<ReturnType<typeof makeSigner>>;
beforeAll(async () => { signer = await makeSigner(); });

const ok = async () => new Response('page', { status: 200 });

async function run(url: string, init: RequestInit = {}, env = testEnv()) {
  let seenUser: unknown;
  const res = await guardRequest(new Request(url, init), env, async (user) => { seenUser = user; return ok(); }, signer.jwks);
  return { res, seenUser };
}

describe('guardRequest', () => {
  it('blocks admin pages without a token', async () => {
    const { res } = await run('https://cinepulze.example/admin');
    expect(res.status).toBe(403);
    expect(await res.text()).toBe('Forbidden');
  });
  it('blocks admin api without a token, including look-alike paths', async () => {
    expect((await run('https://cinepulze.example/api/admin/template')).res.status).toBe(403);
    expect((await run('https://cinepulze.example/ADMIN/')).res.status).toBe(403);
    expect((await run('https://cinepulze.example/admin%2F..')).res.status).toBe(403);
  });
  it('blocks path-normalisation bypasses the router would resolve to admin', async () => {
    for (const p of ['//admin', '/%2561dmin', '/%252561dmin', '//admin/movies/x', '/api//admin/template', '/./admin', '/x/../admin', '/%5Cadmin', '\\admin']) {
      expect((await run(`https://cinepulze.example${p}`)).res.status, p).toBe(403);
    }
  });
  it('blocks when the matched route is an admin route even if the URL looks public', async () => {
    const res = await guardRequest(new Request('https://cinepulze.example/innocent'), testEnv(), ok, signer.jwks, '/admin/movies/[id]');
    expect(res.status).toBe(403);
  });
  it('allows admin with valid token and passes the user through', async () => {
    const t = await signer.sign({ email: 'karan@example.com' });
    const { res, seenUser } = await run('https://cinepulze.example/admin', { headers: { 'Cf-Access-Jwt-Assertion': t } });
    expect(res.status).toBe(200);
    expect(seenUser).toEqual({ email: 'karan@example.com', role: 'admin' });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
  it('rejects cross-origin writes even with a valid user', async () => {
    const t = await signer.sign({ email: 'karan@example.com' });
    const { res } = await run('https://cinepulze.example/api/admin/x', { method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': t, Origin: 'https://evil.com' } });
    expect(res.status).toBe(403);
  });
  it('rejects writes with no Origin header', async () => {
    const t = await signer.sign({ email: 'karan@example.com' });
    const { res } = await run('https://cinepulze.example/api/admin/x', { method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': t } });
    expect(res.status).toBe(403);
  });
  it('allows same-origin writes', async () => {
    const t = await signer.sign({ email: 'karan@example.com' });
    const { res } = await run('https://cinepulze.example/api/admin/x', { method: 'POST', headers: { 'Cf-Access-Jwt-Assertion': t, Origin: 'https://cinepulze.example' } });
    expect(res.status).toBe(200);
  });
  it('public pages pass without a user and get security headers', async () => {
    const { res, seenUser } = await run('https://cinepulze.example/');
    expect(res.status).toBe(200);
    expect(seenUser).toBeUndefined();
    expect(res.headers.get('Strict-Transport-Security')).toBe('max-age=31536000; includeSubDomains');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('X-Robots-Tag')).toBeNull();
  });
  it('public pages see the admin user when a valid token is present (for previews)', async () => {
    const t = await signer.sign({ email: 'karan@example.com' });
    const { seenUser } = await run('https://cinepulze.example/movie/x?preview=1', { headers: { 'Cf-Access-Jwt-Assertion': t } });
    expect(seenUser).toEqual({ email: 'karan@example.com', role: 'admin' });
  });
  it('test environment is noindex', async () => {
    const { res } = await run('https://cinepulze.example/', {}, testEnv({ ENVIRONMENT: 'test' }));
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });
});

describe('guardRequest CSP merge', () => {
  it("keeps Astro's CSP header and appends header-only directives", async () => {
    const res = await guardRequest(
      new Request('https://cinepulze.example/'),
      testEnv(),
      async () => new Response('x', { headers: { 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'sha256-abc'" } }),
    );
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("script-src 'self' 'sha256-abc'");
    expect(csp).toContain("frame-ancestors 'none'");
  });
});
