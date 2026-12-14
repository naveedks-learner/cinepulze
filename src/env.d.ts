/// <reference types="astro/client" />
/// <reference path="../worker-configuration.d.ts" />

// Bindings and vars come from `wrangler types` (worker-configuration.d.ts).
// Secrets are set with `wrangler secret put` and declared here.
declare namespace Cloudflare {
  interface Env {
    ACCESS_TEAM_DOMAIN: string;
    ACCESS_AUD: string;
    ROLE_MAP: string;
  }
}

declare namespace App {
  interface Locals {
    user?: { email: string; role: import('./lib/auth/access').Role };
  }
}
