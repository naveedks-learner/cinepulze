/**
 * Header-level security policy. Script/style/img/frame sources are enforced by Astro's
 * generated CSP <meta> tag (astro.config.mjs `security.csp`); directives that a <meta>
 * CSP cannot carry live here.
 */
export function securityHeaders(env: Pick<Env, 'ENVIRONMENT'>): Record<string, string> {
  const headers: Record<string, string> = {
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join('; '),
  };
  if (env.ENVIRONMENT === 'test') headers['X-Robots-Tag'] = 'noindex, nofollow';
  return headers;
}
