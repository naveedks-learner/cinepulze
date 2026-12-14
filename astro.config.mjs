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
  security: { checkOrigin: true },
});
