# CinePulze Plan 1 — Foundation & Movie Publishing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployed (Test + Prod) CinePulze site where the admin logs in via Cloudflare Access, imports a movie from Excel, drag-and-tags watermarked images, sets dated placements, and publishes; the public sees Home, Movie, Search and listing pages.

**Architecture:** One Astro app server-rendered on Cloudflare Workers. Domain logic (validation, Excel parsing, merge, slug, search) lives in plain TypeScript modules under `src/lib/` with no framework imports so it is unit-testable; D1 access lives in `src/lib/db/`; Astro pages and API routes are thin. Admin UI uses React islands.

**Tech Stack:** Astro 7 + `@astrojs/cloudflare` 15, React 19 islands, TypeScript, Cloudflare D1/R2/Access, Zod 4, SheetJS 0.20.3 (from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` — **not** npm `xlsx`, which is stale with known CVEs), `jose` 6 (Access JWT), Vitest + `@cloudflare/vitest-pool-workers` (D1 tests in workerd), `sharp` (dev-only, logo prep script), GitHub Actions + Wrangler 4.

**Spec:** `docs/superpowers/specs/2026-12-14-cinepulze-mvp-design.md`

**Follow-on plans (not in this plan):** Plan 2 — Ads (ad slots, campaigns, sponsored hero banners in carousel, AdSense, consent, ads.txt). Plan 3 — AI (Developer Settings, OpenRouter, Tavily research, public chat with usage controls). This plan leaves seams for both: the carousel accepts extra slides (Plan 2), `settings` table and `role === 'developer'` gate exist (Plan 3), FTS index exists (Plan 3 chat reuses `searchMovies`).

## Global Constraints

- Movies are for **all languages**; nothing Kannada-specific in code or copy.
- Admin routes `/admin/*` and `/api/admin/*`: Cloudflare Access in front **and** in-app Access JWT verification + role check on every request. Roles: `developer`, `admin`.
- Non-GET admin API requests must have an `Origin` header matching the request host (CSRF defence).
- Excel upload: `.xlsx` only, max **1 MB**, formulas/macros ignored (read cached values only).
- Image upload: JPEG/PNG/WebP only, max **10 MB** per file, type checked by magic bytes server-side, random R2 keys (`crypto.randomUUID()`), never user-controlled paths.
- Image roles: `hero | banner | poster | gallery`. Placement types: `promoted | featured_hero`. Placement live iff `start_at <= now < end_at`.
- Public URL for a movie: `/movie/<slug>`. Search: `/search?q=`. Listing: `/movies?lang=&genre=`.
- YouTube embeds via `https://www.youtube-nocookie.com/embed/<id>`, click-to-play (thumbnail first).
- Outbound URLs must be `http:` or `https:`; external links `rel="noopener noreferrer"` + `target="_blank"`.
- Every admin write appends to `audit_log`.
- Parameterized D1 queries only (`.prepare(...).bind(...)`).
- Test environment: `X-Robots-Tag: noindex` on every response and `robots.txt` = `Disallow: /`.
- Secrets only via `wrangler secret put` / GitHub Actions secrets; `.dev.vars` git-ignored.
- Theme: dark; black background, accents from logo (orange `#FF6A00` → red `#E3261B` → yellow `#FFD400`), white text.
- Work happens on branch `develop` (created from `main` in Task 1); `main` only receives PR merges.
- Publishing requires at least one `poster` image (plan decision so every card has artwork).
- Public page caching: `Cache-Control: public, s-maxage=60, stale-while-revalidate=300` (decision: a 60 s edge TTL stands in for explicit purge-on-publish; edits appear within ~1 minute).

## Review Focus

1. **Messy producer Excel** — merged cells, extra whitespace, dates typed as text (`"12/01/2027"`, `"1 Jan 2027"`) or as Excel serials, trailing empty rows. Expect: values trimmed, both date forms parsed, empty rows ignored, real errors reported with sheet + row. → Task 4 tests `parses excel serial and text dates`, `ignores blank trailing rows`.
2. **Non-Latin titles and slugs** — a title only in Telugu/Hindi script (`పుష్ప`). Expect: slug still generated (falls back to transliteration-free unique slug like `movie-<shortid>`), page reachable, search by alternate romanised title finds it. → Task 3 test `slugify non-latin falls back`, Task 9 test `finds by alternate title`.
3. **Re-import clobbering** — re-uploading an Excel where blank cells exist for fields filled by hand earlier. Expect: hand-filled values kept. → Task 5 test `blank cell keeps existing value`.
4. **Expired placement still showing** — a promoted placement whose `end_at` passed an hour ago. Expect: no PROMOTED ribbon, not in carousel. → Task 8 test `expired placement not live`.
5. **Huge / wrong images** — a 25 MB PNG, or a `.jpg` that is actually HTML. Expect: rejected with a clear per-file error, nothing written to R2. → Task 7 tests `rejects oversize`, `rejects spoofed type`.

---

## File Structure

```
astro.config.mjs              Astro + cloudflare adapter + react
wrangler.jsonc                Worker config; env.test and env.production bindings
vitest.config.ts              pool-workers config, D1 migrations applied in tests
migrations/0001_init.sql      full schema + FTS
scripts/make-logo.mjs         builds public/logo.png + public/logo-mark.png from docs/reference
public/                       logo assets, favicon
src/env.d.ts                  Env bindings type
src/middleware.ts             security headers, noindex on test, admin guard
src/lib/domain/types.ts       Movie, Rating, Video, WatchOption, MovieImage, Placement types
src/lib/domain/schemas.ts     Zod schemas for MovieInput etc.
src/lib/domain/slug.ts        slugify
src/lib/domain/urls.ts        safeHttpUrl, parseYouTubeId
src/lib/excel/template.ts     template layout constants + buildTemplate()
src/lib/excel/parse.ts        parseMovieWorkbook()
src/lib/excel/merge.ts        mergeImport() + diff
src/lib/auth/access.ts        verifyAccess(), roleFor()
src/lib/images/sniff.ts       sniffImageType()
src/lib/db/movies.ts          movie repository
src/lib/db/placements.ts      placement repository
src/lib/db/audit.ts           writeAudit()
src/lib/search.ts             searchMovies()
src/components/               public Astro components
src/admin-ui/                 React islands + watermark.ts
src/pages/                    routes (public, admin, api)
tests/unit/, tests/db/        Vitest suites
.github/workflows/            ci.yml, deploy.yml, backup.yml
README.md                     setup/runbook
```

---

### Task 1: Project scaffold, environments, CI

**Files:**
- Create: `package.json`, `astro.config.mjs`, `wrangler.jsonc`, `tsconfig.json`, `vitest.config.ts`, `src/env.d.ts`, `src/pages/index.astro` (placeholder), `tests/unit/smoke.test.ts`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `.dev.vars.example`, `README.md`
- Modify: `.gitignore`

**Interfaces:**
- Produces: `Env` type in `src/env.d.ts`:
  `{ DB: D1Database; IMAGES: R2Bucket; ENVIRONMENT: 'local'|'test'|'production'; ACCESS_TEAM_DOMAIN: string; ACCESS_AUD: string; ROLE_MAP: string; SITE_URL: string }`.
  Bindings read in Astro code via `import { env } from 'cloudflare:workers'` (verify against `@astrojs/cloudflare` 15 docs; if it exposes `Astro.locals.runtime.env` instead, use that consistently and note it in README).
- npm scripts: `dev`, `build`, `test`, `typecheck` (`astro check`), `db:migrate:local`, `db:migrate:test`, `db:migrate:prod`.

- [ ] **Step 1:** `npm create astro@latest . -- --template minimal --typescript strict --no-install --no-git`, then install `astro@7 @astrojs/cloudflare@15 @astrojs/react@7 react@19 react-dom@19 zod@4 jose@6 https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` and dev `wrangler@4 vitest @cloudflare/vitest-pool-workers @astrojs/check typescript sharp`.
- [ ] **Step 2:** `wrangler.jsonc`: top-level = local dev; `env.test` (worker `cinepulze-test`, D1 `cinepulze-test`, R2 `cinepulze-images-test`, `ENVIRONMENT=test`) and `env.production` (worker `cinepulze`, D1 `cinepulze-prod`, R2 `cinepulze-images-prod`, `ENVIRONMENT=production`). `compatibility_flags: ["nodejs_compat"]`. `migrations_dir: "migrations"`. Database IDs are placeholders filled in by the README setup steps.
- [ ] **Step 3: Write smoke test** `tests/unit/smoke.test.ts`: `expect(1 + 1).toBe(2)`; configure `vitest.config.ts` with `defineWorkersConfig` reading `wrangler.jsonc`, and `readD1Migrations('migrations')` applied in a setup file (`tests/apply-migrations.ts`) so DB tests start with the schema.
- [ ] **Step 4:** Run `npm test` → PASS; `npm run build` → succeeds; `npm run typecheck` → 0 errors.
- [ ] **Step 5: CI** `ci.yml` on PR and push: `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, `npm audit --audit-level=high`. `deploy.yml`: on push to `develop` → `wrangler d1 migrations apply cinepulze-test --remote --env test` then `wrangler deploy --env test`; on push to `main` → same with `prod`/`production`. Then smoke: `curl -fsS $SITE_URL/` must return 200. Uses secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; `SITE_URL` from env-scoped GitHub Environments (`test`, `production`, production requires reviewer approval).
- [ ] **Step 6:** Add `.github/dependabot.yml` (npm + github-actions, weekly).
- [ ] **Step 7: README** sections: Local setup; Create Cloudflare resources per env (D1, R2, Access app with email OTP + allow-list policy, record AUD + team domain); Secrets per env (`ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`, `ROLE_MAP`); GitHub Environments + secrets; Branching (`develop`→Test, `main`→Prod); Domain cut-over (Cloudflare Registrar, update Access app + `SITE_URL`).
- [ ] **Step 8:** Commit `chore: scaffold astro on workers with test/prod envs and CI`.

---

### Task 2: Database schema

**Files:**
- Create: `migrations/0001_init.sql`, `tests/db/schema.test.ts`

**Interfaces:**
- Produces tables (all ids `TEXT` UUIDs, timestamps ISO-8601 `TEXT` UTC, arrays as JSON `TEXT`):
  - `movies(id, slug UNIQUE, title, alternate_titles, languages, release_date, certificate, runtime_minutes INTEGER, genres, synopsis, director, cast_members, producer, music_director, production_house, status CHECK IN ('draft','published','unpublished'), display_order INTEGER DEFAULT 0, deleted_at, created_at, updated_at, published_at)`
  - `ratings(id, movie_id FK, source, score REAL, scale REAL, vote_count INTEGER, url, as_of_date, sort INTEGER)`
  - `videos(id, movie_id FK, type CHECK IN ('trailer','teaser','song','other'), label, youtube_id, sort INTEGER)`
  - `watch_options(id, movie_id FK, kind CHECK IN ('theatre_tickets','ott'), platform, url, available_from)`
  - `images(id, movie_id FK, role CHECK IN ('hero','banner','poster','gallery'), key_original, key_watermarked, width INTEGER, height INTEGER, alt_text, sort INTEGER, created_at)`
  - `field_sources(id, movie_id FK, field, value, source_url, origin CHECK IN ('excel','research','manual'), approved_by, approved_at)`
  - `placements(id, movie_id FK, type CHECK IN ('promoted','featured_hero'), start_at, end_at, notes, created_by, created_at)`, index on `(type, start_at, end_at)`
  - `settings(key PRIMARY KEY, value)`
  - `audit_log(id, actor_email, action, entity, entity_id, summary, created_at)`
  - `movies_fts` — FTS5 virtual table `(movie_id UNINDEXED, title, alternate_titles, people, genres, languages, synopsis, tokenize='unicode61 remove_diacritics 2')`
  - `titles_trgm` — FTS5 `(movie_id UNINDEXED, titles, tokenize='trigram')`
  - All child FKs `ON DELETE CASCADE`.
- FTS rows are maintained by application code (Task 9's `reindexMovie`), not triggers, because JSON columns need flattening.

- [ ] **Step 1: Failing test** `tests/db/schema.test.ts`:
  - `test('all tables exist')` — query `sqlite_master`; expect names to include each table above.
  - `test('rejects bad status')` — insert movie with `status='live'` → expect throw.
  - `test('trigram tokenizer available')` — insert `('m1','Pushpa The Rise')` into `titles_trgm`; `SELECT movie_id FROM titles_trgm WHERE titles MATCH 'shpa'` → `['m1']`.
- [ ] **Step 2:** `npm test -- tests/db/schema.test.ts` → FAIL (no tables).
- [ ] **Step 3:** Write `migrations/0001_init.sql`. If D1 rejects the trigram tokenizer, replace `titles_trgm` with a plain table and `LIKE '%q%'` search on a lowercased `titles` column, and adjust the third test to the LIKE query.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(db): initial schema with FTS`.

---

### Task 3: Domain types, schemas, slug, URL helpers

**Files:**
- Create: `src/lib/domain/types.ts`, `src/lib/domain/schemas.ts`, `src/lib/domain/slug.ts`, `src/lib/domain/urls.ts`, `tests/unit/domain.test.ts`

**Interfaces:**
- Produces:
  - `type RatingInput = { source: string; score: number; scale: number; voteCount?: number; url?: string; asOfDate?: string }`
  - `type VideoInput = { type: 'trailer'|'teaser'|'song'|'other'; label: string; youtubeUrl: string }`
  - `type WatchOptionInput = { kind: 'theatre_tickets'|'ott'; platform: string; url: string; availableFrom?: string }`
  - `type MovieInput = { title: string; alternateTitles: string[]; languages: string[]; releaseDate?: string /*YYYY-MM-DD*/; certificate?: string; runtimeMinutes?: number; genres: string[]; synopsis?: string; director?: string; cast: {name: string; role?: string}[]; producer?: string; musicDirector?: string; productionHouse?: string; ratings: RatingInput[]; videos: VideoInput[]; watchOptions: WatchOptionInput[] }`
  - `type Movie = MovieInput & { id; slug; status; displayOrder; createdAt; updatedAt; publishedAt?; images: MovieImage[] }` with videos carrying `youtubeId`.
  - `MovieInputSchema: z.ZodType<MovieInput>` — required: `title` non-empty, `languages` length ≥ 1; URLs via `safeHttpUrl`; youtube via `parseYouTubeId` not null.
  - `slugify(title: string, year?: string): string`
  - `safeHttpUrl(s: string): string | null`
  - `parseYouTubeId(url: string): string | null` (accepts `youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `/embed/`; id must match `/^[A-Za-z0-9_-]{11}$/`)

- [ ] **Step 1: Failing tests** in `tests/unit/domain.test.ts`:
  - `slugify('Hubballi Hunters','2026')` → `'hubballi-hunters-2026'`; `slugify('  Dune: Part Three ')` → `'dune-part-three'`
  - `test('slugify non-latin falls back')`: `slugify('పుష్ప')` matches `/^movie-[a-z0-9]{6}$/`
  - `safeHttpUrl('javascript:alert(1)')` → `null`; `safeHttpUrl('https://in.bookmyshow.com/x')` → same string
  - `parseYouTubeId('https://youtu.be/dQw4w9WgXcQ?t=3')` → `'dQw4w9WgXcQ'`; `parseYouTubeId('https://evil.com/watch?v=dQw4w9WgXcQ')` → `null`
  - `MovieInputSchema.safeParse({title:'', languages:[] ...}).success` → `false`, with issues at paths `['title']` and `['languages']`
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. `slugify`: NFKD, strip diacritics, lowercase, non-`[a-z0-9]` → `-`, collapse/trim dashes, append year; if result empty → `movie-` + 6 random base36 chars.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(domain): movie types, schemas, slug and url helpers`.

---

### Task 4: Excel template + parser

**Files:**
- Create: `src/lib/excel/template.ts`, `src/lib/excel/parse.ts`, `tests/unit/excel.test.ts`, `tests/fixtures/` (fixtures generated inside tests with SheetJS, no binary files committed)
- Create: `src/pages/api/admin/template.ts` (GET → downloads `cinepulze-movie-template.xlsx`)

**Interfaces:**
- Template layout (fixed, in `template.ts` as constants):
  - Sheet `Movie`: two columns `Field | Value`, rows: Title*, Alternate titles (comma-separated), Languages* (comma-separated), Release date (YYYY-MM-DD), Certificate, Runtime (minutes), Genres (comma-separated), Synopsis, Director, Cast (one per line: `Name - Role`), Producer, Music director, Production house.
  - Sheet `Ratings`: header `Source | Score | Out of | Votes | Link | As of date`
  - Sheet `Videos`: header `Type | Label | YouTube link` (Type dropdown: trailer/teaser/song/other)
  - Sheet `Watch`: header `Kind | Platform | Link | Available from` (Kind dropdown: theatre_tickets/ott)
  - Sheet `Instructions`: plain-language help. Example rows filled in each sheet with a "(delete example)" marker the parser ignores when Title = `EXAMPLE MOVIE`.
- Produces:
  - `buildTemplate(): Uint8Array`
  - `type ParseIssue = { sheet: string; row?: number; field: string; message: string }`
  - `type ParsedMovie = { input: Partial<MovieInput>; presentFields: Set<keyof MovieInput>; sectionsWithRows: Set<'ratings'|'videos'|'watchOptions'> }`
  - `parseMovieWorkbook(data: ArrayBuffer): { ok: true; parsed: ParsedMovie } | { ok: false; issues: ParseIssue[] }`
  - `presentFields` = fields whose cell was non-blank (consumed by Task 5 merge).

- [ ] **Step 1: Failing tests** (`tests/unit/excel.test.ts`; helper `makeWorkbook(sheets)` builds an xlsx in memory via SheetJS):
  - `test('template example is ignored')`: `parseMovieWorkbook(buildTemplate())` → `ok:false` with issue `{sheet:'Movie', field:'title', message:'Title is required'}` (the `EXAMPLE MOVIE` rows are skipped, so the untouched template has no title).
  - `test('parses a full movie')`: workbook with Title `Eetha`, Languages `Kannada, Hindi`, two ratings, one video `https://youtu.be/dQw4w9WgXcQ`, one ott watch row → `input.languages` = `['Kannada','Hindi']`, `videos[0].youtubeUrl` set, `sectionsWithRows` has `ratings, videos, watchOptions`.
  - `test('parses excel serial and text dates')`: Release date cell as serial `46388` and as text `"1 Jan 2027"` → both `'2027-01-01'`.
  - `test('ignores blank trailing rows')`: Ratings sheet with 2 real rows + 5 empty → `ratings.length === 2`.
  - `test('reports row-level errors')`: Videos row 3 with link `https://vimeo.com/1` → issue `{sheet:'Videos', row:3, field:'youtubeUrl'}`.
  - `test('blank cells are not present')`: Director blank → `presentFields.has('director') === false`.
  - `test('rejects non-xlsx bytes')`: random bytes → `ok:false`, message `'Not a valid .xlsx file'`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement with SheetJS `read(data, { type: 'array', cellFormula: false, cellHTML: false })`; trim all strings; validate rows with Task 3 schemas; collect all issues (don't stop at first). Date parsing: number → Excel serial (1900 system); string → accept `YYYY-MM-DD`, `D Mon YYYY`, `DD/MM/YYYY` (day-first, Indian convention); else issue.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Implement `GET /api/admin/template` returning `buildTemplate()` with `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` and `Content-Disposition: attachment`.
- [ ] **Step 6:** Commit `feat(excel): movie template and validating parser`.

---

### Task 5: Import merge + diff

**Files:**
- Create: `src/lib/excel/merge.ts`, `tests/unit/merge.test.ts`

**Interfaces:**
- Consumes: `ParsedMovie` (Task 4), `MovieInput` (Task 3).
- Produces:
  - `type FieldChange = { field: string; before: unknown; after: unknown }`
  - `mergeImport(existing: MovieInput | null, parsed: ParsedMovie): { next: MovieInput; changes: FieldChange[] }`
- Rules (spec 5.5): blank cell (`!presentFields.has(f)`) → keep existing; filled → overwrite; row sections replace wholesale iff in `sectionsWithRows`, else keep existing rows. `existing === null` → next is parsed input with defaults (`[]` for arrays).

- [ ] **Step 1: Failing tests:**
  - `test('blank cell keeps existing value')`: existing director `'A'`, parsed without director → `next.director === 'A'`, no change entry for director.
  - `test('filled cell overwrites')`: synopsis `'old'` → `'new'` → `changes` contains `{field:'synopsis', before:'old', after:'new'}`.
  - `test('rows replace only when section present')`: existing 3 ratings, parsed `sectionsWithRows` = `{videos}` → ratings kept (3), videos replaced.
  - `test('new movie has no changes list noise')`: `existing=null` → `changes` lists every non-empty field with `before: undefined`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(excel): merge re-imports without clobbering`.

---

### Task 6: Admin auth, middleware, security headers, audit

**Files:**
- Create: `src/lib/auth/access.ts`, `src/lib/db/audit.ts`, `src/middleware.ts`, `tests/unit/access.test.ts`, `tests/unit/middleware.test.ts`

**Interfaces:**
- Produces:
  - `type Role = 'developer' | 'admin'`
  - `roleFor(email: string, roleMap: string): Role | null` — `ROLE_MAP` format `"a@x.com:developer,b@y.com:admin"`, case-insensitive email match.
  - `verifyAccess(request: Request, env: Env): Promise<{ email: string; role: Role } | null>` — reads `Cf-Access-Jwt-Assertion` header (fallback `CF_Authorization` cookie), verifies with `jose.jwtVerify` against `createRemoteJWKSet(new URL(\`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs\`))`, `audience: env.ACCESS_AUD`, `issuer: \`https://${env.ACCESS_TEAM_DOMAIN}\``. When `env.ENVIRONMENT === 'local'` only, accepts header `x-dev-user: <email>` instead.
  - `Astro.locals.user: { email: string; role: Role } | undefined` set by middleware.
  - `writeAudit(db: D1Database, e: { actor: string; action: string; entity: string; entityId: string; summary: string }): Promise<void>`
  - `securityHeaders(env: Env): Record<string,string>` exported from `src/middleware.ts`.
- Middleware behaviour:
  - Paths starting `/admin` or `/api/admin`: no/invalid user → 403 (`text/plain: Forbidden`). Non-GET with `Origin` ≠ `new URL(request.url).origin` → 403.
  - All responses: `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Content-Security-Policy` with `default-src 'self'; img-src 'self' data: https://i.ytimg.com; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'` (Plans 2/3 extend it — keep CSP built from an array in one function).
  - `ENVIRONMENT === 'test'` → `X-Robots-Tag: noindex, nofollow`.
  - Admin responses: `Cache-Control: no-store`.

- [ ] **Step 1: Failing tests:**
  - `roleFor('Karan@X.com', 'karan@x.com:admin,dev@y.com:developer')` → `'admin'`; unknown → `null`.
  - `verifyAccess` with a JWT signed by a locally generated key (mock JWKS via `createLocalJWKSet` injected through an optional 3rd param `jwks?`) → returns user; wrong `aud` → `null`; expired → `null`; valid token but email not in map → `null`.
  - `test('x-dev-user ignored outside local')`: `ENVIRONMENT='production'`, header set → `null`.
  - middleware: `GET /admin` without token → 403; `POST /api/admin/x` with valid user but `Origin: https://evil.com` → 403; `GET /` on test env → has `X-Robots-Tag`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(auth): access jwt verification, roles, security headers`.

---

### Task 7: Movie repository + admin import/edit API

**Files:**
- Create: `src/lib/db/movies.ts`, `src/pages/api/admin/import.ts`, `src/pages/api/admin/movies/[id].ts`, `src/pages/api/admin/movies/[id]/status.ts`, `tests/db/movies.test.ts`, `tests/db/import-api.test.ts`

**Interfaces:**
- Consumes: Tasks 3–6.
- Produces (`src/lib/db/movies.ts`):
  - `createMovie(db, input: MovieInput, actor: string): Promise<Movie>` (status `draft`, unique slug — on collision append `-2`, `-3`…)
  - `updateMovie(db, id: string, input: MovieInput, actor: string): Promise<Movie>`
  - `getMovieById(db, id): Promise<Movie | null>`; `getMovieBySlug(db, slug, opts: { publishedOnly: boolean }): Promise<Movie | null>`
  - `findMovieForImport(db, title: string): Promise<Movie | null>` (case-insensitive title match, not deleted)
  - `setStatus(db, id, status: 'draft'|'published'|'unpublished', actor): Promise<void>` (sets `published_at` first time; publish requires ≥1 poster image → else throws `PublishError('A poster image is required')`)
  - `softDelete(db, id, actor)`
  - `listMoviesAdmin(db): Promise<Array<Pick<Movie,'id'|'title'|'slug'|'status'|'updatedAt'>>>`
  - `listPublished(db, opts: { lang?: string; genre?: string; limit?: number; offset?: number }): Promise<Movie[]>`
  - Each write: D1 `batch` for movie + child rows; calls `reindexMovie` (Task 9 — define a stub export in `src/lib/search.ts` now that Task 9 fills in); writes audit; records `field_sources` with `origin` `'excel'` or `'manual'` for changed fields.
- API:
  - `POST /api/admin/import?mode=preview|commit` multipart `file` (+ `movieId` optional to target an existing movie). Checks size ≤ 1 MB and `.xlsx` extension + ZIP magic `PK\x03\x04`. `preview` → `{ ok, issues?, match?: {id,title}, changes: FieldChange[], next: MovieInput }`; `commit` → creates/updates and returns `{ id, slug }`. Nothing is written on `preview` or when issues exist.
  - `PUT /api/admin/movies/:id` JSON `MovieInput` (manual edit, validated with `MovieInputSchema`).
  - `POST /api/admin/movies/:id/status` `{ status }`; `DELETE /api/admin/movies/:id` → soft delete.

- [ ] **Step 1: Failing tests** (`tests/db/*`, run in workerd with real D1):
  - `createMovie` twice with title `Eetha` → slugs `eetha`, `eetha-2`.
  - `getMovieBySlug(..., {publishedOnly:true})` on draft → `null`.
  - `setStatus(published)` without poster → throws `'A poster image is required'`.
  - `updateMovie` writes an `audit_log` row with `actor_email`.
  - import API: `preview` of valid file → 200, DB row count unchanged; `commit` → movie exists; 2 MB file → 413 `{error:'File too large (max 1 MB)'}`; PNG renamed `.xlsx` → 400 `{error:'Not a valid .xlsx file'}`; re-import commit against existing keeps manual `director` (integration of Task 5 rule).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(admin): movie repository and import/edit api`.

---

### Task 8: Placements

**Files:**
- Create: `src/lib/db/placements.ts`, `src/pages/api/admin/placements.ts`, `tests/db/placements.test.ts`

**Interfaces:**
- Produces:
  - `type Placement = { id; movieId; type: 'promoted'|'featured_hero'; startAt: string; endAt: string; notes?: string }`
  - `isLive(p: Placement, now: Date): boolean` — `startAt <= now < endAt`
  - `createPlacement(db, p: Omit<Placement,'id'>, actor): Promise<Placement>` — validates `endAt > startAt`; `featured_hero` requires movie has a `hero` image → else `PlacementError('A hero image is required for the carousel')`
  - `deletePlacement(db, id, actor)`
  - `livePlacements(db, now: Date): Promise<Placement[]>`
  - `expiringSoon(db, now: Date, days = 7): Promise<Array<Placement & { movieTitle: string }>>`
  - `listPlacementsForMovie(db, movieId)`
- API: `GET/POST/DELETE /api/admin/placements`.

- [ ] **Step 1: Failing tests:**
  - `test('expired placement not live')`: end 1 h ago → `isLive` false; `livePlacements` excludes it.
  - future placement (starts tomorrow) → not live.
  - `endAt <= startAt` → throws.
  - `featured_hero` on movie without hero image → throws `'A hero image is required for the carousel'`.
  - `expiringSoon` returns one ending in 3 days, not one ending in 10 days.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(placements): dated promoted and featured placements`.

---

### Task 9: Search index

**Files:**
- Modify: `src/lib/search.ts` (replace Task 7 stub)
- Create: `tests/db/search.test.ts`

**Interfaces:**
- Produces:
  - `reindexMovie(db, movie: Movie): D1PreparedStatement[]` — returns delete+insert statements for `movies_fts` and `titles_trgm` (caller includes them in its batch). Only `status='published'` and not deleted movies are indexed; otherwise only deletes.
  - `searchMovies(db, q: string, limit = 20): Promise<Movie[]>` — sanitize `q` (strip FTS operators/quotes, max 100 chars; empty → `[]`), query `movies_fts` with prefix terms and `titles_trgm` (if `q.length >= 3`), union by `movie_id`, order by bm25 then title. Plan 3's chat reuses this.

- [ ] **Step 1: Failing tests:**
  - `test('finds by alternate title')`: published movie title `పుష్ప`, alternate `Pushpa` → `searchMovies('pushpa')` returns it.
  - partial: `searchMovies('hubbal')` finds `Hubballi Hunters`.
  - cast: `searchMovies('Rashmika')` finds movie with that cast member.
  - draft movies never returned.
  - `searchMovies('"; DROP TABLE movies; --')` → `[]` and no throw.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(search): fts + trigram movie search`.

---

### Task 10: Logo assets + image upload API + watermarking

**Files:**
- Create: `scripts/make-logo.mjs`, `public/logo.png`, `public/logo-mark.png`, `src/lib/images/sniff.ts`, `src/admin-ui/watermark.ts`, `src/pages/api/admin/movies/[id]/images.ts`, `src/pages/img/[...key].ts`, `tests/unit/sniff.test.ts`, `tests/db/images-api.test.ts`

**Interfaces:**
- `scripts/make-logo.mjs` (run once, outputs committed): from `docs/reference/cinepulze-logo.jpg`, use sharp to key out near-black to alpha (alpha = max channel, scaled), trim, write `public/logo.png` (full wordmark, ≤ 600 px wide) and `public/logo-mark.png` (wordmark used for watermark; same as logo.png is acceptable).
- `sniffImageType(bytes: Uint8Array): 'image/jpeg'|'image/png'|'image/webp'|null` (magic bytes: `FF D8 FF`; `89 50 4E 47 0D 0A 1A 0A`; `RIFF....WEBP`).
- `applyWatermark(file: File, logo: HTMLImageElement, opts?: { maxDim?: number; quality?: number }): Promise<{ original: Blob; watermarked: Blob; width: number; height: number }>` — browser canvas; resize so longest side ≤ `maxDim` (default 2400); logo width = 12% of image width (min 60 px), 2.5% margin from top-left, opacity 0.9; output WebP quality 0.85 (original also re-encoded at the same max size to save storage).
- API `POST /api/admin/movies/:id/images` multipart, per image: `original`, `watermarked`, `role`, `alt`, `sort`, `width`, `height`. Validates each part ≤ 10 MB and sniffed type; keys `movies/<movieId>/<uuid>-orig.webp` and `-wm.webp`. Returns created `MovieImage[]`. `PATCH` same path with `[{id, role, alt, sort}]` for retag/reorder; `DELETE ?imageId=` removes row + R2 objects.
- Route `GET /img/<key>` serves **only** keys matching `^movies/[0-9a-f-]{36}/[0-9a-f-]{36}-wm\.webp$` from R2 with `Cache-Control: public, max-age=31536000, immutable`; originals are never publicly served.

- [ ] **Step 1: Failing tests:**
  - sniff: JPEG/PNG/WebP headers → types; `<html>` bytes → `null`.
  - `test('rejects oversize')`: 11 MB part → 413, R2 empty.
  - `test('rejects spoofed type')`: HTML bytes named `a.jpg` → 400 `{error:'a.jpg: not a JPEG, PNG or WebP image'}`, R2 empty.
  - valid upload → 2 R2 objects, 1 `images` row with role.
  - `GET /img/movies/<id>/<id>-orig.webp` → 404; `-wm.webp` → 200 with immutable cache header.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (`watermark.ts` is browser-only; verified manually in Task 11). **Step 4:** Run → PASS.
- [ ] **Step 5:** `node scripts/make-logo.mjs`; open `public/logo.png` and confirm transparent background.
- [ ] **Step 6:** Commit `feat(images): upload api, watermark, transparent logo`.

---

### Task 11: Admin UI

**Files:**
- Create: `src/layouts/AdminLayout.astro`, `src/pages/admin/index.astro` (dashboard), `src/pages/admin/movies/new.astro`, `src/pages/admin/movies/[id].astro`, `src/pages/admin/placements.astro`, `src/admin-ui/ImportWizard.tsx`, `src/admin-ui/MovieForm.tsx`, `src/admin-ui/ImageTagger.tsx`, `src/admin-ui/DiffView.tsx`, `src/admin-ui/PlacementForm.tsx`, `src/admin-ui/api.ts`

**Interfaces:**
- Consumes all admin APIs above.
- Screens:
  - **Dashboard** `/admin`: movie table (title, status, updated), buttons New movie / Download template; panels "Live placements" and "Expiring within 7 days". If `role === 'developer'`, a "Settings" nav item (page added in Plan 3; link hidden until then is fine).
  - **New movie** `/admin/movies/new`: `ImportWizard` — step 1 drop `.xlsx` → preview call → shows issues list (sheet/row/message) or `DiffView` (+ "This updates existing movie X" banner when `match`) → step 2 editable `MovieForm` prefilled with `next`, missing fields highlighted (empty optional fields get an amber "missing" chip — the "Find missing info" button is added in Plan 3) → Save draft (commit).
  - **Edit movie** `/admin/movies/:id`: tabs Details (`MovieForm`), Images (`ImageTagger`), Placements (`PlacementForm` list/add/delete), Preview (iframe of `/movie/<slug>?preview=1`, allowed for logged-in admins on drafts), status buttons Publish / Unpublish / Delete (confirm dialog).
  - **ImageTagger**: large drop zone (multi-file), per-file progress bar, client-side reject >10 MB or wrong type with inline message, thumbnail grid of watermarked previews, tag chips Hero/Banner/Poster/Gallery (one required per image), alt text input, drag to reorder (HTML5 DnD + up/down buttons for accessibility), remove with 5-second Undo toast, "Save images" uploads new ones and PATCHes order/tags. Shows aspect hint: Hero/Banner 16:9 or wider, Poster 2:3 — warning only.
- Movie page preview: `getMovieBySlug` with `publishedOnly: false` only when `Astro.locals.user` exists and `?preview=1`.

- [ ] **Step 1:** Build screens. Run `npm run dev` with `.dev.vars` `ENVIRONMENT=local` and a browser extension/`curl` header `x-dev-user`; (README documents using ModHeader or similar for local).
- [ ] **Step 2: Manual verification checklist** (record results in the PR description):
  1. Download template, fill Eetha example, upload → preview shows no issues → save draft.
  2. Upload a broken file (bad YouTube link) → row-level error shown, nothing saved.
  3. Drop 5 images incl. one 12 MB → 12 MB rejected inline; others show watermark top-left; tag, reorder, save; reload keeps order.
  4. Publish without poster → error message shown; tag poster → publish succeeds.
  5. Add promoted placement ending in 3 days → appears in dashboard "Expiring".
  6. Re-upload Excel with blank Director after manually setting Director → diff does not list Director; value kept.
- [ ] **Step 3:** `npm run typecheck` → 0 errors; `npm test` → PASS.
- [ ] **Step 4:** Commit `feat(admin): import wizard, movie editor, image tagger, placements`.

---

### Task 12: Public pages

**Files:**
- Create: `src/layouts/PublicLayout.astro`, `src/components/Header.astro`, `src/components/Footer.astro`, `src/components/MovieCard.astro`, `src/components/MovieRow.astro`, `src/components/HeroCarousel.astro` (+ small inline script), `src/components/RatingBadge.astro`, `src/components/YouTubeLite.astro`, `src/components/Gallery.astro`, `src/lib/home.ts`, `src/pages/index.astro`, `src/pages/movie/[slug].astro`, `src/pages/movies.astro`, `src/pages/search.astro`, `src/pages/privacy.astro`, `src/pages/404.astro`, `tests/unit/home.test.ts`, `tests/db/pages.test.ts`

**Interfaces:**
- Consumes: `listPublished`, `getMovieBySlug`, `livePlacements`, `searchMovies`.
- Produces:
  - `type CarouselSlide = { imageUrl: string; href: string; alt: string; kind: 'featured'|'sponsored' }` — `HeroCarousel` takes `slides: CarouselSlide[]` (Plan 2 appends `sponsored` slides).
  - `buildHomeRows(movies: Movie[], live: Placement[], today: string): { carousel: CarouselSlide[]; rows: { title: string; movies: (Movie & { promoted: boolean })[] }[] }` — rows: **Promoted** (live promoted), **Now Showing** (release ≤ today and has `theatre_tickets` option, no OTT available yet), **Streaming Now** (has OTT with `availableFrom` ≤ today or empty), **Coming Soon** (release > today); empty rows omitted; promoted movies sort first within every row; then `display_order`, then release date desc.
  - `primaryRating(movie): RatingInput | undefined` — prefer source order `BookMyShow, IMDb, Rotten Tomatoes, Critics`, else first.
- Page content per spec 5.10: Home (header logo + search, carousel, rows of `MovieCard` with `RatingBadge` "★ 9.4/10 · 53.9K votes" and PROMOTED ribbon, "See All ›" → `/movies`); Movie page (banner/hero, poster, meta line, Ratings cards linking out, Book tickets button, Where to watch tiles, Videos via `YouTubeLite`, Synopsis, Cast & crew, Gallery lightbox); `/movies` with language/genre `<select>` filters (GET form); `/search?q=` results grid with "No movies found" state; privacy policy page (placeholder text covering cookies/analytics/ads, to be finalised by Karan).
- SEO: `<title>`, meta description, canonical (`SITE_URL`), Open Graph (watermarked hero or poster), JSON-LD `Movie` (`name`, `image`, `datePublished`, `director`, `actor`, `genre`, `aggregateRating` only if a rating has `voteCount`).
- Caching header per Global Constraints on all public pages; `?preview=1` → `no-store`.
- Vote count format: `53900 → '53.9K'`, `1500000 → '1.5M'` (`formatCount(n: number): string` in `src/lib/home.ts`).
- Responsive: cards 2 per row-view on phones (horizontal scroll), ≥5 on desktop; carousel swipeable; no horizontal page scroll at 360 px.

- [ ] **Step 1: Failing tests** `tests/unit/home.test.ts`:
  - movie with live `featured_hero` placement → in `carousel` with its hero image URL `/img/...-wm.webp`.
  - movie with expired promoted placement → `promoted:false`, no Promoted row.
  - release tomorrow → only in Coming Soon.
  - `formatCount(53900)` → `'53.9K'`; `formatCount(1500000)` → `'1.5M'`; `formatCount(999)` → `'999'`.
  - `primaryRating` picks BookMyShow over IMDb.
- [ ] **Step 2: Failing tests** `tests/db/pages.test.ts` (fetch via the worker in vitest-pool-workers `SELF`):
  - `GET /movie/<published-slug>` → 200, body contains title and `youtube-nocookie.com` not loaded until click (contains `data-yt-id`, not an `<iframe>`).
  - `GET /movie/<draft-slug>` → 404.
  - `GET /search?q=eetha` → contains `Eetha`.
  - `GET /movies?lang=Kannada` → only Kannada movies.
  - external rating link has `rel="noopener noreferrer"`.
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implement. **Step 5:** Run → PASS.
- [ ] **Step 6: Manual check** in browser at 360 px and 1440 px against `docs/reference/ui-reference-bookmyshow.png`: dark theme, logo in header, carousel dots, PROMOTED ribbon, rating strip at card bottom.
- [ ] **Step 7:** Commit `feat(public): home, movie, listing, search pages`.

---

### Task 13: SEO plumbing + backups + release

**Files:**
- Create: `src/pages/robots.txt.ts`, `src/pages/sitemap.xml.ts`, `.github/workflows/backup.yml`, `tests/db/seo.test.ts`
- Modify: `README.md`

**Interfaces:**
- `robots.txt`: test → `User-agent: *\nDisallow: /`; production → `User-agent: *\nDisallow: /admin\nDisallow: /api\nSitemap: ${SITE_URL}/sitemap.xml`.
- `sitemap.xml`: home, `/movies`, every published movie URL with `lastmod = updated_at`.
- `backup.yml`: weekly cron (`0 20 * * 0` = Monday 01:30 IST) + manual dispatch: `wrangler d1 export cinepulze-prod --remote --output backup.sql`, upload as workflow artifact (retention 90 days). README notes D1 Time Travel for point-in-time restore (`wrangler d1 time-travel restore`).

- [ ] **Step 1: Failing tests:** robots on test env disallows all; sitemap lists published slug, omits draft.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** README: enabling Cloudflare WAF free managed ruleset on the zone once the domain exists; restore procedure, how to rotate secrets, how to add/remove an admin email (Access policy + `ROLE_MAP`).
- [ ] **Step 6:** Commit `feat(ops): robots, sitemap, weekly d1 backup`.
- [ ] **Step 7: Deploy to Test** — push `develop`; confirm CI green, deploy job green, smoke curl 200; log in through Access as each of the two emails; run the Task 11 manual checklist on Test.
- [ ] **Step 8:** Open PR `develop → main`; production deploy after approval.
