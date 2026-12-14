import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { sitemapXml } from '../lib/seo';

export const GET: APIRoute = async () =>
  new Response(await sitemapXml(env.DB, env.SITE_URL), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
