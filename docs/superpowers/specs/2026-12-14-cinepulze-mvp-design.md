# CinePulze MVP — Design

Date: 2026-12-14
Status: Draft, awaiting approval

## 1. Intent

CinePulze is a one-stop public website for movie information across **all languages**: ratings from multiple sources, trailers/YouTube links, BookMyShow rating and ticket link, and OTT availability.

**Business model (owner: Karan):**
- Producers pay Karan to have their movie listed. They send content (images, trailer links, details) by whatever means (WhatsApp, Drive). Karan, as admin, enters it and publishes. **Producers never log in.**
- Paid placements for producers, each bought for a date range and expiring automatically: "Promoted" tag, featured hero carousel slot.
- Sponsored hero banners, sold to any advertiser (not only listed movies).
- Display ads on the Home and Movie pages are a second revenue stream.

**Success:** a producer's movie looks polished and correct, is always available in one place, and ranks well in search. Karan can publish a movie in minutes from a filled Excel + a batch of images.

## 2. Goals, non-goals, anti-goals

**Goals (MVP / Phase 1)**
1. Admin area (login-protected) for: Excel upload per movie, drag-and-tag images, AI-assisted research for missing fields, ad slot management, chat controls, settings.
2. Public Home page modelled on the BookMyShow layout (reference: `docs/reference/ui-reference-bookmyshow.png`).
3. Public Movie detail page showing everything about one movie.
4. Public AI chat that answers **only from CinePulze's own database**, with strict usage controls.
5. Ad slots on Home and Movie pages that serve Karan's direct-sold ads when scheduled, otherwise Google AdSense.
6. Two environments (Test, Prod), GitHub repo, Cloudflare hosting, mostly free tier.
7. Production-grade security and reliability.

**Non-goals (Phase 1)**
- Producer self-service accounts or producer logins.
- Live/automatic syncing of ratings from third-party sites.
- Ticket booking on-site (we link out to BookMyShow).
- User accounts, reviews, comments for the public.
- Payments/invoicing to producers.
- Mobile apps.

**Anti-goals (failure even if it "works")**
- Unreviewed AI or scraped data appearing on a paying producer's listing.
- Chat answering from outside the database (hallucinated release dates, OTT platforms) or being abusable to run up model costs.
- Scraping sites whose terms forbid it (BookMyShow, IMDb). We store **links and admin-approved values**, not bulk-copied data.
- Admin area reachable/attackable from the public internet without authentication.

## 3. Constraints

- Hosting: Cloudflare. Repo: GitHub. Domain to be bought later (recommend Cloudflare Registrar).
- Cost: free tiers wherever possible. Known paid items: OpenRouter model usage (small, capped), optional Workers Paid ($5/mo) when traffic grows.
- Commercial use must be permitted by every free tier used (rules out Vercel Hobby).
- Two environments with fully separate data, storage, and secrets.

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | All-Cloudflare: Astro SSR on Workers, D1, R2, KV, Access, Turnstile, Rate Limiting | Single vendor; D1 younger than Postgres. Free, commercial-OK, no sleeping DB, admin auth for free. |
| B | Cloudflare frontend + Supabase backend | Two vendors; Supabase free projects pause after ~1 week inactivity (Test env would keep sleeping). |
| C | Next.js on Vercel + Supabase | Vercel Hobby forbids commercial use → $20/mo from day one; same Supabase pause issue. |

Chosen: **A**, picked by the developer.

## 5. Decided parts of the how

### 5.1 Stack
- **Framework:** Astro with the Cloudflare adapter, server-rendered on **Cloudflare Workers** (static assets served by Workers). Public pages are SSR for SEO. Admin UI uses React islands.
- **Language:** TypeScript throughout.
- **Database:** Cloudflare **D1** (SQLite), with FTS5 full-text index for chat retrieval and search.
- **Images:** Cloudflare **R2** (zero egress fees).
- **Cache / counters:** Cloudflare **KV** (chat answer cache, settings cache); Cloudflare **Rate Limiting** binding (per-visitor limits); a D1 or Durable Object counter for the global daily budget (builder's choice, must be accurate under concurrency — Durable Object preferred).
- **Admin auth:** **Cloudflare Access** (Zero Trust free tier) in front of `/admin/*` and `/api/admin/*`, email one-time-PIN login, allow-list of two emails. The app additionally verifies the Access JWT (`Cf-Access-Jwt-Assertion`) on every admin request (defense in depth) and maps the email to a role.
- **Bot protection:** Cloudflare **Turnstile** before a chat session starts.
- **AI:** **OpenRouter** as the single LLM gateway. Allowed models: Claude Haiku and GPT-4o mini (exact OpenRouter model IDs kept in a config allow-list). Model is selectable **separately for "research" and "chat"** by the Developer role.
- **Web search for research:** **Tavily** API (free tier ~1,000 searches/month).
- **Excel parsing:** done server-side (e.g. SheetJS) — builder's choice of library.
- **CI/CD:** GitHub Actions + Wrangler. `develop` branch → Test, `main` branch → Prod. PRs run lint, type-check, tests.

### 5.2 Roles
| Role | Who | Can |
|---|---|---|
| Developer | the developer | Everything Admin can, plus **Settings**: AI model per feature, view secret status (set/not set, never values), chat limit defaults, feature flags |
| Admin | Karan | Movies (create/edit/publish/unpublish/delete), images, research, ads, chat on/off + limits, view usage |
| Public | everyone | Read published movies, use chat |

Role mapping (email → role) is stored per environment (config or D1 table). Only emails on the Access allow-list ever reach the app's admin routes.

### 5.3 Environments
- **Test** and **Prod** each have their own: Worker, D1 database, R2 bucket, KV namespace, Access application, Turnstile site key, OpenRouter key, Tavily key, AdSense config (Test uses AdSense test mode / placeholders).
- Secrets are Wrangler secrets, never in the repo. `.dev.vars` for local dev, git-ignored.
- DB schema changes via D1 migrations checked into the repo, applied by CI to Test on merge to `develop` and to Prod on merge to `main`.
- Until the domain is bought, environments run on `*.workers.dev` subdomains; Access and Turnstile configured for those, then moved to the custom domain (e.g. `test.<domain>` and `<domain>`).
- Test environment should be `noindex` so search engines don't index it.

### 5.4 Data model (logical)
- **movie**: id, slug (unique, URL), title, alternate_titles[] (romanised / other-script / short names, e.g. "Pushpa"), languages[], release_date, certificate, runtime_minutes, genres[], synopsis, director, cast[] (name + role), producer, music_director, production_house, status (draft | published | unpublished), display_order, created_at, updated_at, published_at.
- **placement** (paid placements for a movie, **date-bounded**): movie_id, type (promoted | featured_hero), start_at, end_at, notes. A placement is live only when `start_at <= now < end_at`; it expires automatically with no admin action. Admin dashboard shows "active" and "expiring within 7 days" lists. A movie may have many placements over time (history kept).
- **rating**: movie_id, source (IMDb | BookMyShow | Rotten Tomatoes | Critics | other), score, scale (e.g. 10, 100, %), vote_count, url, as_of_date.
- **video**: movie_id, type (trailer | teaser | song | other), label, youtube_url (validated YouTube URL, store video ID), display_order.
- **watch_option**: movie_id, kind (theatre_tickets | ott), platform (BookMyShow, Netflix, Prime Video, Hotstar, ZEE5, Sun NXT, Aha, etc. — free text with suggested list), url, available_from.
- **image**: movie_id, role (hero | banner | poster | gallery), r2_key_original, r2_key_watermarked, width, height, alt_text, display_order.
- **field_source**: movie_id, field, value, source_url, origin (excel | research | manual), approved_by, approved_at — provenance for researched values.
- **ad_slot**: id, placement (see 5.8), enabled.
- **ad_campaign**: id, advertiser, slot_ids[], creative image (R2; image + link only, no HTML), click_url (external URL **or** an internal CinePulze movie page), start_at, end_at, priority, active; counters: impressions, clicks (daily rollups). **Sponsored hero banners are ad campaigns** targeting the `home_hero_carousel` slot — any advertiser (an event, an OTT platform, an unlisted film, or a listed movie) can buy one.
- **settings**: key/value (model choices, chat limits, chat enabled, global daily budget).
- **audit_log**: who, action, entity, before/after summary, timestamp — every admin write.
- **chat_usage**: daily rollups (requests, blocked, model calls, cache hits, tokens).

Exact SQL schema is left to the builder.

### 5.5 Admin: movie creation flow
1. **Download template**: admin page offers the CinePulze Excel template (builder designs it: one movie per file, clearly labelled cells/sheets for Basics, People, Ratings rows, Videos rows, Watch options rows, with an example filled in and data validation dropdowns where possible).
2. **Upload Excel** (template includes an "Alternate titles" field; placements are **not** in Excel — Karan sets them with dates in the admin after the deal is agreed) → server parses and **validates strictly** (required: title, at least one language; dates parse; URLs well-formed; YouTube URLs valid; enums valid). Errors are shown per field/row; nothing saved until valid. File size limit (e.g. 1 MB); only `.xlsx` accepted; formulas/macros ignored.
3. **Review screen**: parsed values shown in an editable form. Missing fields highlighted.
4. **Find missing info (AI research)** button — see 5.6.
5. **Drag-and-tag images** — see 5.7.
6. **Preview** the movie page as the public will see it.
7. **Save as draft** or **Publish**. Re-uploading an Excel for an existing movie (matched by slug/title, with a confirm) updates it, showing a before/after diff before saving. *(Builder-check call)* Merge rules: a **blank cell leaves the existing value unchanged** (so researched/manual values and their `field_source` provenance survive); a filled cell overwrites. For row sections (ratings, videos, watch options): if the Excel has **any** rows in that section, they **replace** that section; if the section is empty, existing rows are kept. Clearing a field or deleting rows is done in the edit form.

Also: manual edit of any movie without Excel; unpublish; delete (soft delete with confirm).

### 5.6 AI research (admin only)
- Triggered per movie by the admin; operates only on **empty** fields unless admin chooses specific fields.
- Server runs a few Tavily searches (movie title + year + language + field intent), passes results to the selected research model via OpenRouter with a strict JSON output schema: `{field, value, source_url, confidence}`.
- UI shows each suggestion beside its source link with **Accept / Edit / Reject**. Nothing is written to the movie until accepted. Accepted values are recorded in `field_source`.
- Research never copies bulk content (e.g. full reviews); it extracts facts and links.
- Guardrails: per-admin research rate limit, Tavily call count tracked in usage; model output validated against schema and URL format; invalid suggestions dropped.

### 5.7 Images: drag-and-tag + watermark
- Admin drops multiple images (JPEG/PNG/WebP; per-file limit e.g. 10 MB; type checked by magic bytes server-side).
- Thumbnails appear in a grid; each has tag chips **Hero / Banner / Poster / Gallery**, alt text field, drag to reorder. Must be genuinely user-friendly for a non-technical admin: large drop zone, progress per file, undo, clear inline errors. Validation: a movie cannot get a `featured_hero` placement without a Hero image; recommended aspect ratios shown with a warning if off. (Sponsored banner creatives are uploaded on the ad campaign, not here.)
- **Watermark**: in the admin's browser (canvas), the CinePulze logo (`docs/reference/cinepulze-logo.jpg`, builder should produce a transparent-background PNG version of the logo for this) is composited small in the **top-left corner** of each movie image. Both original and watermarked versions are uploaded to R2. The public site serves the watermarked version. Logo size/opacity scaled relative to image width so it stays small and consistent.
- Builder decides whether to also resize/compress client-side to sensible max dimensions (recommended) to stay within free tiers and keep pages fast.
- Images served from R2 via the Worker or an R2 custom domain with long cache headers.

### 5.8 Ads
- **Slots:** Home — `home_hero_carousel` (sponsored banners, direct-sold only, no AdSense), below hero carousel, between movie rows; Movie page — sidebar/below details, between sections. Exact positions are builder's design call, must not break layout on mobile.
- **Serving logic per slot:** if an active `ad_campaign` targets that slot within its date window → show it (highest priority, rotate among equals); otherwise → render the Google AdSense unit for that slot; if AdSense not configured → render nothing (no empty box).
- Direct ads are **image + click URL only** (no arbitrary HTML/JS from advertisers — security). Clicks go through a `/go/ad/:id` redirect that counts the click; impressions counted (deduplicated, approximate is fine).
- Admin: create/edit campaigns, assign slots, schedule, see impressions/clicks.
- Movies with a live `promoted` placement get the "PROMOTED" ribbon on cards (as in the reference screenshot) and sort first in rows.
- A privacy policy page and an `ads.txt` are required for AdSense.
- *(Builder-check call)* Audience assumed primarily India. Enable Google's own consent message (AdSense "Privacy & messaging", free, Google-certified CMP) so EEA/UK visitors see a consent prompt before personalised ads; CSP allows its domains; privacy policy mentions it.

### 5.9 Public chat
- Floating chat button on Home and Movie pages. Chat can be disabled globally by Admin (button hidden).
- **Languages** *(builder-check call)*: users may ask in any language/script or romanised (Hinglish etc.). Retrieval matches on title **and alternate_titles**; FTS tokenizer should handle Unicode scripts (e.g. `unicode61 remove_diacritics`, plus trigram index on titles for partial/romanised matches — builder's choice). The model replies in the user's language; the no-model canned "I don't have that" reply is in English plus a short multilingual hint.
- **Grounding:** each question → D1 FTS5 search over published movies (title, alternate titles, cast, crew, genres, languages, synopsis, watch options, ratings, release date) → top N movie records serialized as context → model answers **only from that context**. System prompt instructs: answer only from provided records, link the movie page, otherwise say it doesn't have that information; refuse off-topic requests. If retrieval returns nothing relevant, reply with a canned "I don't have that" **without calling the model**.
- **No web search, no tools** in chat.
- **Usage controls (all required):**
  1. Turnstile verification to start a chat session → short-lived signed session token (HttpOnly cookie or header).
  2. Per-session and per-IP rate limits (defaults: 10 messages / 10 min, 30 / day; editable by Admin).
  3. Global daily budget of model calls (default editable); when reached, chat shows "busy, try later" and stops calling the model.
  4. Input max ~300 chars; output max tokens capped; only the last few turns sent as context.
  5. KV cache of normalized question → answer (short TTL, invalidated when the relevant movie changes or on publish).
  6. OpenRouter key has a monthly spend cap set in OpenRouter's dashboard (operational step, documented in README).
  7. Usage dashboard in admin (requests, blocked, model calls, cache hits, tokens/day) and kill switch.
- Prompt-injection posture: movie data is admin-authored so trusted-ish, but user input is never placed in the system prompt and the model has no tools, so injection can at worst produce an odd answer; output rendered as plain text + safe links only (no HTML).

### 5.10 Public pages (UI)
- **Theme:** dark, matching the logo (black background, orange→red→yellow accents, white text). Logo in the header on every public page.
- **Search** *(builder-check call)*: header search box → `/search?q=` results page using the same FTS index as chat (titles, alternate titles, cast, crew). No typeahead in MVP. **See All** → `/movies` listing with filters by language and genre (query-string based, server-rendered).
- **Home** (modelled on the reference screenshot): header with logo + search box; full-width **hero carousel** (movies with a live `featured_hero` placement using their Hero image + linking to the movie page, interleaved with live sponsored-banner ad campaigns linking to their click URL; auto-rotating, dots, swipe on mobile); rows such as "Now Showing", "Coming Soon", "Streaming Now", "Promoted" — horizontally scrollable poster cards with rating badge (e.g. ★ 9.4/10 · 53.9K votes) and PROMOTED ribbon; "See All" → listing page with filters by language/genre. Ad slots as in 5.8. Builder decides exact row set from available data (release date vs today, OTT presence).
- **Movie page:** hero/banner image, poster, title, languages, certificate, runtime, genres, release date; **Ratings** panel (one card per source, each linking out); **Book tickets** button (BookMyShow link) when applicable; **Where to watch** (OTT platform tiles with links and dates); **Videos** (YouTube embeds, lazy-loaded via click-to-play thumbnail to keep pages fast and privacy-friendly — use youtube-nocookie); **Synopsis**; **Cast & crew**; **Gallery** (lightbox). Ad slots. Share buttons (builder's call).
- **SEO:** clean slugs (`/movie/<slug>`), per-page title/description, Open Graph tags with the movie image, JSON-LD `Movie` schema, sitemap.xml, robots.txt (Test: disallow all).
- **Performance:** responsive images, lazy loading, cached SSR responses for public pages (purged on publish).
- Mobile-first responsive.

### 5.11 Security
- Admin protected by Cloudflare Access + in-app JWT verification + role check on every admin API.
- All admin writes audit-logged.
- Strict input validation on every endpoint (schema validation library, builder's choice e.g. Zod).
- Parameterized queries only.
- Security headers: CSP (allow-list YouTube, AdSense, Turnstile, own domains), HSTS, X-Content-Type-Options, Referrer-Policy, frame-ancestors.
- Uploads: type by magic bytes, size limits, random R2 keys, no user-controlled paths, served with correct content-type.
- Outbound links validated as http(s); external links `rel="noopener noreferrer"`.
- Secrets only in Wrangler secrets; never logged; Settings page shows only "set / not set".
- Dependabot (or Renovate) enabled; CI fails on high-severity advisories.
- Cloudflare WAF free managed rules + basic rate limiting on public APIs.

### 5.12 Reliability & operations
- Errors logged with Workers Logs/observability; admin-visible error states rather than silent failures.
- Graceful degradation: if OpenRouter/Tavily fail → research shows error, chat shows "temporarily unavailable"; public pages unaffected. If AdSense fails → slot collapses.
- Backups: scheduled D1 export (D1 Time Travel gives point-in-time restore; additionally a scheduled Worker or GitHub Action exporting to R2 weekly). R2 originals are kept so images can be regenerated.
- Tests: unit tests for Excel parsing/validation, ad selection, rate limiting/budget logic, chat retrieval; integration tests for admin APIs; a smoke test after each deploy.
- README documents: setup of Cloudflare resources per env, secrets, Access policy, Turnstile, OpenRouter spend cap, AdSense, domain cut-over.

## 6. Left to the builder
- Exact SQL schema, file/folder structure, component breakdown.
- Excel template layout (within 5.5's requirements).
- Exact ad slot positions and home page row set.
- Choice of libraries (Excel parsing, validation, carousel, testing).
- Durable Object vs other mechanism for the global chat budget (must be concurrency-safe).
- Client-side image resize/compression parameters.
- Default numeric limits beyond those stated.

## 7. Phase 2 candidates (not in MVP)
Producer self-service portal, live rating syncs where APIs permit, search typeahead/advanced browse, analytics reports for producers, multi-language UI, newsletter/notifications.
