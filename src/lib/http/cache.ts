export const PUBLIC_CACHE = 'public, s-maxage=60, stale-while-revalidate=300';

/** Call from a public page's frontmatter. Previews and personalised responses are never cached. */
export function cacheControl(headers: Headers, opts: { private?: boolean } = {}): void {
  headers.set('Cache-Control', opts.private ? 'no-store' : PUBLIC_CACHE);
}
