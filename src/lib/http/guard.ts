import type { JWTVerifyGetKey } from 'jose';
import { verifyAccess, type AdminUser } from '../auth/access';
import { securityHeaders } from './headers';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Normalise a pathname at least as aggressively as the router does: decode
 * repeatedly (Astro re-decodes on a failed match, so %2561 -> %61 -> a),
 * treat backslashes as slashes, collapse duplicate slashes, resolve dot
 * segments, lowercase. Returns null when the path cannot be decoded.
 */
export function normalisePath(pathname: string): string | null {
  let p = pathname;
  for (let i = 0; i < 5; i++) {
    let next: string;
    try {
      next = decodeURIComponent(p);
    } catch {
      return null;
    }
    if (next === p) break;
    p = next;
  }
  if (/%[0-9a-f]{2}/i.test(p)) return null; // still encoded after 5 rounds: refuse to guess
  const out: string[] = [];
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return `/${out.join('/')}`.toLowerCase();
}

export function isAdminPath(pathname: string): boolean {
  const p = normalisePath(pathname);
  if (p === null) return true; // undecodable path: treat as protected
  const looksAdmin = (s: string) => s.startsWith('/admin') || s.startsWith('/api/admin');
  // Admin if the fully normalised OR the once-decoded form says so (fail closed either way).
  return looksAdmin(p) || looksAdmin(decodeURIComponent(pathname).toLowerCase());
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
  routePattern?: string,
): Promise<Response> {
  const url = new URL(request.url);
  // Check both the raw URL and the route the router actually matched.
  const admin = isAdminPath(url.pathname) || (routePattern !== undefined && isAdminPath(routePattern));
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
