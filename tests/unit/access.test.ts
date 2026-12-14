import { beforeAll, describe, expect, it } from 'vitest';
import { roleFor, verifyAccess } from '../../src/lib/auth/access';
import { makeSigner, testEnv } from '../helpers/access';

let signer: Awaited<ReturnType<typeof makeSigner>>;
beforeAll(async () => { signer = await makeSigner(); });

function req(headers: Record<string, string> = {}, url = 'https://cinepulze.example/admin') {
  return new Request(url, { headers });
}

describe('roleFor', () => {
  it('matches case-insensitively', () => {
    expect(roleFor('Karan@Example.com', 'karan@example.com:admin,dev@example.com:developer')).toBe('admin');
    expect(roleFor('dev@example.com', ' karan@example.com : admin , dev@example.com:developer ')).toBe('developer');
  });
  it('returns null for unknown emails and bad roles', () => {
    expect(roleFor('x@example.com', 'karan@example.com:admin')).toBeNull();
    expect(roleFor('karan@example.com', 'karan@example.com:superuser')).toBeNull();
    expect(roleFor('karan@example.com', '')).toBeNull();
  });
});

describe('verifyAccess', () => {
  it('accepts a valid token for a mapped email', async () => {
    const t = await signer.sign({ email: 'karan@example.com' });
    expect(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': t }), testEnv(), signer.jwks)).toEqual({ email: 'karan@example.com', role: 'admin' });
  });
  it('accepts the CF_Authorization cookie', async () => {
    const t = await signer.sign({ email: 'dev@example.com' });
    expect(await verifyAccess(req({ Cookie: `a=b; CF_Authorization=${t}` }), testEnv(), signer.jwks)).toEqual({ email: 'dev@example.com', role: 'developer' });
  });
  it('rejects wrong audience', async () => {
    const t = await signer.sign({ email: 'karan@example.com' }, { aud: 'other' });
    expect(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': t }), testEnv(), signer.jwks)).toBeNull();
  });
  it('rejects wrong issuer', async () => {
    const t = await signer.sign({ email: 'karan@example.com' }, { iss: 'https://evil.cloudflareaccess.com' });
    expect(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': t }), testEnv(), signer.jwks)).toBeNull();
  });
  it('rejects expired token', async () => {
    const t = await signer.sign({ email: 'karan@example.com' }, { exp: Math.floor(Date.now() / 1000) - 60 });
    expect(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': t }), testEnv(), signer.jwks)).toBeNull();
  });
  it('rejects a valid token whose email is not mapped', async () => {
    const t = await signer.sign({ email: 'stranger@example.com' });
    expect(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': t }), testEnv(), signer.jwks)).toBeNull();
  });
  it('rejects garbage and missing tokens', async () => {
    expect(await verifyAccess(req({ 'Cf-Access-Jwt-Assertion': 'abc.def.ghi' }), testEnv(), signer.jwks)).toBeNull();
    expect(await verifyAccess(req(), testEnv(), signer.jwks)).toBeNull();
  });
  it('x-dev-user ignored outside local', async () => {
    expect(await verifyAccess(req({ 'x-dev-user': 'karan@example.com' }), testEnv({ ENVIRONMENT: 'production' }), signer.jwks)).toBeNull();
    expect(await verifyAccess(req({ 'x-dev-user': 'karan@example.com' }), testEnv({ ENVIRONMENT: 'test' }), signer.jwks)).toBeNull();
  });
  it('x-dev-user accepted only on local env AND localhost', async () => {
    const local = testEnv({ ENVIRONMENT: 'local' });
    expect(await verifyAccess(req({ 'x-dev-user': 'karan@example.com' }, 'http://localhost:4321/admin'), local, signer.jwks)).toEqual({ email: 'karan@example.com', role: 'admin' });
    expect(await verifyAccess(req({ 'x-dev-user': 'karan@example.com' }, 'https://cinepulze-local.x.workers.dev/admin'), local, signer.jwks)).toBeNull();
  });
});
