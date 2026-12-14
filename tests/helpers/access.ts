import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey } from 'jose';

export const TEAM = 'test.cloudflareaccess.com';
export const AUD = 'test-aud';

export async function makeSigner(): Promise<{ jwks: JWTVerifyGetKey; sign: (claims: Record<string, unknown>, opts?: { aud?: string; exp?: string | number; iss?: string }) => Promise<string> }> {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  const jwks = createLocalJWKSet({ keys: [jwk] });
  const sign = (claims: Record<string, unknown>, opts: { aud?: string; exp?: string | number; iss?: string } = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(opts.iss ?? `https://${TEAM}`)
      .setAudience(opts.aud ?? AUD)
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? '1h')
      .sign(privateKey);
  return { jwks, sign };
}

export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    ENVIRONMENT: 'production',
    SITE_URL: 'https://cinepulze.example',
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    ROLE_MAP: 'dev@example.com:developer,karan@example.com:admin',
    ...overrides,
  } as Env;
}
