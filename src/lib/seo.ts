import { listPublished } from './db/movies';

export function robotsTxt(env: { ENVIRONMENT: string; SITE_URL: string }): string {
  if (env.ENVIRONMENT !== 'production') return 'User-agent: *\nDisallow: /\n';
  const site = env.SITE_URL.replace(/\/$/, '');
  return `User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /search\n\nSitemap: ${site}/sitemap.xml\n`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export async function sitemapXml(db: D1Database, siteUrl: string): Promise<string> {
  const site = siteUrl.replace(/\/$/, '');
  const movies = await listPublished(db, { limit: 500 });
  const urls = [
    `<url><loc>${esc(`${site}/`)}</loc><changefreq>daily</changefreq></url>`,
    `<url><loc>${esc(`${site}/movies`)}</loc><changefreq>daily</changefreq></url>`,
    ...movies.map((m) => `<url><loc>${esc(`${site}/movie/${m.slug}`)}</loc><lastmod>${m.updatedAt.slice(0, 10)}</lastmod></url>`),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
