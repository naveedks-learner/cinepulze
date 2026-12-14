/// <reference types="astro/client" />
/// <reference path="../worker-configuration.d.ts" />

// Bindings and vars come from `wrangler types` (worker-configuration.d.ts).
// Secrets are set with `wrangler secret put` and declared here.
interface CinePulzeSecrets {
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  ROLE_MAP: string;
}

interface Env extends CinePulzeSecrets {
  ENVIRONMENT: 'local' | 'test' | 'production';
}

declare namespace Cloudflare {
  interface Env extends CinePulzeSecrets {
    ENVIRONMENT: 'local' | 'test' | 'production';
  }
}

declare namespace App {
  interface Locals {
    user?: import('./lib/auth/access').AdminUser;
  }
}
