import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';

// Only watermarked movie images are public; originals are never served.
const PUBLIC_KEY = /^movies\/[0-9a-f-]{36}\/[0-9a-f-]{36}-wm\.(webp|jpg|png)$/;

export const GET: APIRoute = async ({ params }) => {
  const key = params.key ?? '';
  if (!PUBLIC_KEY.test(key)) return new Response('Not found', { status: 404 });
  const obj = await env.MEDIA.get(key);
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: obj.httpEtag,
    },
  });
};
