import type { APIContext, APIRoute } from 'astro';
import type { AdminUser } from '../../src/lib/auth/access';

export const ADMIN: AdminUser = { email: 'karan@example.com', role: 'admin' };

/** Calls an Astro API route handler with a minimal context. */
export async function callRoute(
  handler: APIRoute,
  opts: { url: string; method?: string; body?: BodyInit; headers?: Record<string, string>; params?: Record<string, string>; user?: AdminUser | null },
): Promise<Response> {
  const request = new Request(opts.url, { method: opts.method ?? 'GET', body: opts.body, headers: opts.headers });
  const ctx = {
    request,
    url: new URL(opts.url),
    params: opts.params ?? {},
    locals: { user: opts.user === null ? undefined : (opts.user ?? ADMIN) },
  } as unknown as APIContext;
  return handler(ctx);
}

export function fileForm(name: string, data: ArrayBuffer | Uint8Array, extra: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.append('file', new File([data as BlobPart], name));
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return fd;
}
