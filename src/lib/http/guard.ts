import type { JWTVerifyGetKey } from 'jose';
import { verifyAccess, type AdminUser } from '../auth/access';
import { securityHeaders } from './headers';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isAdminPath(pathname: string): boolean {
  let p: string;
  try {
    p = decodeURIComponent(pathname).toLowerCase();
  } catch {
    return true; // undecodable path: treat as protected
  }
  return p.startsWith('/admin') || p.startsWith('/api/admin');
}

function forbidden(): Response {
  return new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

function withHeaders(res: Response, extra: Record<string, string>): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) {
    // Astro sets its own CSP header (script/style hashes) on on-demand pages: merge, don't replace.
    const existing = k === 'Content-Security-Policy' ? out.headers.get(k) : null;
    out.headers.set(k, existing ? `${existing.replace(/[;\s]+$/, '')}; ${v}` : v);
  }
  return out;
}

/**
 * Request gate used by the Astro middleware:
 * - admin paths require a verified Access user, and same-origin for non-GET requests;
 * - public paths pass through (with the user attached when a valid token is present, for previews);
 * - every response gets security headers.
 */
export async function guardRequest(
  request: Request,
  env: Env,
  next: (user?: AdminUser) => Promise<Response>,
  jwks?: JWTVerifyGetKey,
): Promise<Response> {
  const url = new URL(request.url);
  const admin = isAdminPath(url.pathname);
  const headers = securityHeaders(env);
  const hasToken = request.headers.has('Cf-Access-Jwt-Assertion') || /(?:^|;\s*)CF_Authorization=/.test(request.headers.get('Cookie') ?? '') || request.headers.has('x-dev-user');
  const user = admin || hasToken ? await verifyAccess(request, env, jwks) : null;

  if (admin) {
    if (!user) return withHeaders(forbidden(), headers);
    if (!SAFE_METHODS.has(request.method) && request.headers.get('Origin') !== url.origin) {
      return withHeaders(forbidden(), headers);
    }
    const res = await next(user);
    return withHeaders(res, { ...headers, 'Cache-Control': 'no-store' });
  }

  const res = await next(user ?? undefined);
  return withHeaders(res, headers);
}
