import type { z } from 'zod';
import type { AdminUser } from '../auth/access';

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

export function errorJson(error: string, status: number, extra: Record<string, unknown> = {}): Response {
  return json({ error, ...extra }, status);
}

/** Admin routes run behind the middleware guard; this re-checks (defence in depth). */
export function requireUser(locals: App.Locals): AdminUser | Response {
  return locals.user ?? errorJson('Forbidden', 403);
}

export function issuesJson(err: z.ZodError): { path: string; message: string }[] {
  return err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

const MAX_JSON_BYTES = 256 * 1024;

export async function readJson(request: Request, maxBytes = MAX_JSON_BYTES): Promise<{ ok: true; data: unknown } | { ok: false; res: Response }> {
  const len = Number(request.headers.get('Content-Length') ?? '0');
  if (len > maxBytes) return { ok: false, res: errorJson('Request too large', 413) };
  const text = await request.text();
  if (text.length > maxBytes) return { ok: false, res: errorJson('Request too large', 413) };
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, res: errorJson('Invalid JSON', 400) };
  }
}
