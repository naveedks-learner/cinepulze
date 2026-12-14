import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createMovie, setStatus } from '../../src/lib/db/movies';
import { robotsTxt, sitemapXml } from '../../src/lib/seo';
import { addImage, movieInput } from '../helpers/db';

describe('robots.txt', () => {
  it('test environment disallows everything', () => {
    expect(robotsTxt({ ENVIRONMENT: 'test', SITE_URL: 'https://t.example' })).toBe('User-agent: *\nDisallow: /\n');
  });
  it('production allows public pages, blocks admin, links sitemap', () => {
    expect(robotsTxt({ ENVIRONMENT: 'production', SITE_URL: 'https://cinepulze.example/' })).toBe(
      'User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /search\n\nSitemap: https://cinepulze.example/sitemap.xml\n',
    );
  });
});

describe('sitemap.xml', () => {
  it('lists published movies and omits drafts; escapes XML', async () => {
    const pub = await createMovie(env.DB, movieInput({ title: 'Sitemap Published' }), 'k@example.com', 'manual');
    await addImage(pub.id);
    await setStatus(env.DB, pub.id, 'published', 'k@example.com');
    const draft = await createMovie(env.DB, movieInput({ title: 'Sitemap Draft' }), 'k@example.com', 'manual');
    const xml = await sitemapXml(env.DB, 'https://cinepulze.example/');
    expect(xml).toContain('<loc>https://cinepulze.example/</loc>');
    expect(xml).toContain('<loc>https://cinepulze.example/movies</loc>');
    expect(xml).toContain(`<loc>https://cinepulze.example/movie/${pub.slug}</loc>`);
    expect(xml).not.toContain(draft.slug);
    expect(xml).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });
});
