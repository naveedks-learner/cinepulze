// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';

export default defineConfig({
  output: 'server',
  // No Astro sessions: admin auth is Cloudflare Access, so no SESSION KV is provisioned.
  session: false,
  adapter: cloudflare({ imageService: 'passthrough' }),
  integrations: [react()],
  security: {
    checkOrigin: true,
    // Astro emits a CSP <meta> with hashes for its scripts/styles. Header-only directives
    // (frame-ancestors, object-src, base-uri, form-action) are set in src/lib/http/headers.ts.
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data: blob: https://i.ytimg.com",
        'frame-src https://www.youtube-nocookie.com',
        "connect-src 'self'",
      ],
    },
  },
});
