# CinePulze

One-stop movie information site (all languages): ratings, trailers, BookMyShow and OTT links. Admin-curated.

- Spec: `docs/superpowers/specs/2026-12-14-cinepulze-mvp-design.md`
- Stack: Astro 7 (SSR) on Cloudflare Workers, D1 (database), R2 (images), Cloudflare Access (admin login).

## Local development

Requirements: Node 24+.

```bash
npm ci
cp .dev.vars.example .dev.vars      # never commit .dev.vars
npm run db:migrate:local
npm run dev                          # http://localhost:4321
npm test                             # unit + DB tests (run inside workerd)
npm run typecheck
```

Admin locally: with `ENVIRONMENT=local` (the default in `wrangler.jsonc`), the app accepts an `x-dev-user: <email>` request header in place of a Cloudflare Access token. Use a header-injecting browser extension (e.g. ModHeader) with an email listed in `ROLE_MAP`. This bypass is **disabled** in `test` and `production`.

After changing bindings in `wrangler.jsonc`, run `npm run types:gen` and commit `worker-configuration.d.ts`.

## Environments

| | Branch | Worker | D1 | R2 |
|---|---|---|---|---|
| Test | `develop` | `cinepulze-test` | `cinepulze-test` | `cinepulze-media-test` |
| Prod | `main` | `cinepulze` | `cinepulze-prod` | `cinepulze-media-prod` |

Work on feature branches → PR into `develop` (auto-deploys Test) → PR `develop` → `main` (deploys Prod after approval).

## One-time Cloudflare setup (per environment)

1. **D1**: `npx wrangler d1 create cinepulze-test` (and `cinepulze-prod`). Copy each `database_id` into `wrangler.jsonc` (`REPLACE_WITH_*`).
2. **R2**: `npx wrangler r2 bucket create cinepulze-media-test` (and `-prod`).
3. **workers.dev subdomain**: replace `REPLACE_WITH_SUBDOMAIN` in `SITE_URL` values.
4. **Cloudflare Access** (Zero Trust → Access → Applications → Self-hosted):
   - Before a custom domain exists: protect the **Test** worker entirely (Worker → Settings → Domains & Routes → workers.dev → enable Cloudflare Access). Test is private anyway.
   - Production needs a custom domain so that only `/admin*` and `/api/admin*` are behind Access while the public site stays open. Create an application with those two paths on the production hostname.
   - Policy: Allow → Emails → the developer's and Karan's emails. Login method: One-time PIN.
   - Record the application **AUD tag** and the **team domain** (`<team>.cloudflareaccess.com`).
5. **Secrets** (per env):
   ```bash
   npx wrangler secret put ACCESS_TEAM_DOMAIN --env test   # e.g. myteam.cloudflareaccess.com
   npx wrangler secret put ACCESS_AUD --env test
   npx wrangler secret put ROLE_MAP --env test             # dev@x.com:developer,karan@y.com:admin
   ```
   Repeat with `--env production`.

## GitHub setup

- Repository secrets: `CLOUDFLARE_API_TOKEN` (token with Workers Scripts:Edit, D1:Edit, Workers R2 Storage:Edit, Account Settings:Read), `CLOUDFLARE_ACCOUNT_ID`.
- GitHub Environments `test` and `production`, each with variable `SITE_URL`. Add required reviewers to `production`.
- Branch protection on `main` and `develop`: require the CI check to pass.

## Domain cut-over (later)

1. Buy the domain via Cloudflare Registrar (at-cost pricing).
2. Add custom domains to the workers: `test.<domain>` → `cinepulze-test`, `<domain>` → `cinepulze`.
3. Update `SITE_URL` in `wrangler.jsonc` and the GitHub Environment variables.
4. Move the Access applications to the new hostnames (production: paths `/admin*`, `/api/admin*`).

## Testing

| Command | What it runs |
|---|---|
| `npm test` | Unit + database tests inside the Workers runtime (Vitest). Runs in CI. |
| `npm run typecheck` | `astro check` (TypeScript + Astro). Runs in CI. |
| `npm run e2e` | Playwright browser tests of the admin flow and public pages against a local `wrangler dev` (builds first). Run before every release. First time: `npx playwright install chromium`. |

## Operations runbook

### Admin access
- **Add/remove an admin:** update the Access application policy (Zero Trust → Access → Applications → policy emails) **and** the `ROLE_MAP` secret for that environment (`npx wrangler secret put ROLE_MAP --env production`). Both are required: Access lets the person reach the site; `ROLE_MAP` grants a role inside the app.
- Roles: `developer` (everything, incl. future Settings page) and `admin` (Karan: movies, images, placements).

### Rotating secrets
`npx wrangler secret put <NAME> --env <test|production>` then redeploy (or wait for the next deploy). If the Access application is recreated, its **AUD** changes: update `ACCESS_AUD`.

### Backups and restore
- **Point-in-time (preferred):** D1 Time Travel keeps 30 days of history.
  `npx wrangler d1 time-travel info DB --env production` then `npx wrangler d1 time-travel restore DB --env production --timestamp <ISO time>`.
- **Weekly export:** `.github/workflows/backup.yml` exports production D1 every Monday 01:30 IST as a workflow artifact (kept 90 days; also runnable manually from the Actions tab). Restore into a fresh database with `npx wrangler d1 execute <db> --remote --file <backup.sql>`.
- **Images:** originals are kept in R2 (`*-orig.*`), so watermarked copies can be regenerated if the logo changes.

### Security hardening once the domain is live
- Zone → Security → WAF: enable the free **Cloudflare Managed Ruleset**.
- Zone → SSL/TLS: Full (strict); enable **Always Use HTTPS**.
- Add a rate-limiting rule for `/api/*` (free plan allows one rule), e.g. 60 requests/minute per IP.

### Caching note
Public pages send `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`. Worker responses are not stored by Cloudflare's CDN automatically; if traffic grows, add Cache API edge caching for public pages in `src/lib/http/guard.ts`.
