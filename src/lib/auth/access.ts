import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type Role = 'developer' | 'admin';
export type AdminUser = { email: string; role: Role };

const ROLES: readonly Role[] = ['developer', 'admin'];

/** ROLE_MAP format: "a@x.com:developer,b@y.com:admin". Email match is case-insensitive. */
export function roleFor(email: string, roleMap: string): Role | null {
  const target = email.trim().toLowerCase();
  for (const entry of roleMap.split(',')) {
    const idx = entry.lastIndexOf(':');
    if (idx < 0) continue;
    const e = entry.slice(0, idx).trim().toLowerCase();
    const r = entry.slice(idx + 1).trim().toLowerCase();
    if (e === target && (ROLES as readonly string[]).includes(r)) return r as Role;
  }
  return null;
}

const jwksCache = new Map<string, JWTVerifyGetKey>();
function remoteJwks(teamDomain: string): JWTVerifyGetKey {
  let jwks = jwksCache.get(teamDomain);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    jwksCache.set(teamDomain, jwks);
  }
  return jwks;
}

function readToken(request: Request): string | null {
  const header = request.headers.get('Cf-Access-Jwt-Assertion');
  if (header) return header;
  const cookie = request.headers.get('Cookie') ?? '';
  const m = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m?.[1] ?? null;
}

function isLocalhost(request: Request): boolean {
  const host = new URL(request.url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

/**
 * Verifies the Cloudflare Access JWT and maps the email to a role.
 * Local development only (ENVIRONMENT=local AND localhost): accepts `x-dev-user: <email>`.
 */
export async function verifyAccess(request: Request, env: Env, jwks?: JWTVerifyGetKey): Promise<AdminUser | null> {
  if (env.ENVIRONMENT === 'local' && isLocalhost(request)) {
    const devUser = request.headers.get('x-dev-user');
    if (devUser) {
      const role = roleFor(devUser, env.ROLE_MAP ?? '');
      return role ? { email: devUser.trim().toLowerCase(), role } : null;
    }
  }

  const token = readToken(request);
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  try {
    const { payload } = await jwtVerify(token, jwks ?? remoteJwks(env.ACCESS_TEAM_DOMAIN), {
      issuer: `https://${env.ACCESS_TEAM_DOMAIN}`,
      audience: env.ACCESS_AUD,
      algorithms: ['RS256'],
    });
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : null;
    if (!email) return null;
    const role = roleFor(email, env.ROLE_MAP ?? '');
    return role ? { email, role } : null;
  } catch {
    return null;
  }
}
