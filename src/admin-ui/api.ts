import type { Movie, MovieInput } from '../lib/domain/types';
import type { FieldChange } from '../lib/excel/merge';
import type { ParseIssue } from '../lib/excel/parse';
import type { Placement } from '../lib/db/placements';

export type ApiError = { status: number; error: string; issues?: { path?: string; field?: string; sheet?: string; row?: number; message: string }[]; match?: Match };
export type Match = { id: string; title: string; slug: string };
export type ImportPreview = { ok: true; match: Match | null; changes: FieldChange[]; next: MovieInput } | { ok: false; issues: ParseIssue[] };

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, { credentials: 'same-origin', ...init });
  if (res.status === 204) return undefined as T;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok && !(res.status === 422 && body && (body as { ok?: boolean }).ok === false)) {
    const b = (body ?? {}) as Partial<ApiError>;
    throw { status: res.status, error: b.error ?? (res.status === 403 ? 'Your session has expired — reload the page to sign in again.' : `Request failed (${res.status})`), issues: b.issues, match: b.match } satisfies ApiError;
  }
  return body as T;
}

function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export const api = {
  importPreview(file: File, movieId?: string) {
    const fd = new FormData();
    fd.append('file', file);
    if (movieId) fd.append('movieId', movieId);
    return request<ImportPreview>('/api/admin/import?mode=preview', { method: 'POST', body: fd });
  },
  importCommit(file: File, opts: { movieId?: string; createNew?: boolean }) {
    const fd = new FormData();
    fd.append('file', file);
    if (opts.movieId) fd.append('movieId', opts.movieId);
    if (opts.createNew) fd.append('createNew', '1');
    return request<{ id: string; slug: string }>('/api/admin/import?mode=commit', { method: 'POST', body: fd });
  },
  getMovie: (id: string) => request<Movie>(`/api/admin/movies/${encodeURIComponent(id)}`),
  saveMovie: (id: string, input: MovieInput) => request<Movie>(`/api/admin/movies/${encodeURIComponent(id)}`, jsonInit('PUT', input)),
  setStatus: (id: string, status: Movie['status']) => request<{ id: string; status: Movie['status'] }>(`/api/admin/movies/${encodeURIComponent(id)}/status`, jsonInit('POST', { status })),
  deleteMovie: (id: string) => request<void>(`/api/admin/movies/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  patchImages: (id: string, items: { id: string; role: string; alt: string; sort: number }[]) =>
    request<{ ok: true }>(`/api/admin/movies/${encodeURIComponent(id)}/images`, jsonInit('PATCH', items)),
  deleteImage: (id: string, imageId: string) =>
    request<void>(`/api/admin/movies/${encodeURIComponent(id)}/images?imageId=${encodeURIComponent(imageId)}`, { method: 'DELETE' }),
  listPlacements: (movieId: string) => request<Placement[]>(`/api/admin/placements?movieId=${encodeURIComponent(movieId)}`),
  createPlacement: (p: Omit<Placement, 'id'>) => request<Placement>('/api/admin/placements', jsonInit('POST', p)),
  deletePlacement: (id: string) => request<void>(`/api/admin/placements?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

/** Uploads one image (original + watermarked) with progress via XHR. */
export function uploadImage(
  movieId: string,
  item: { original: Blob; watermarked: Blob; role: string; alt: string; sort: number; width: number; height: number; name: string },
  onProgress: (fraction: number) => void,
): Promise<{ id: string }> {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append('meta', JSON.stringify([{ role: item.role, alt: item.alt, sort: item.sort, width: item.width, height: item.height }]));
    fd.append('original_0', item.original, item.name);
    fd.append('watermarked_0', item.watermarked, item.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/admin/movies/${encodeURIComponent(movieId)}/images`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let body: unknown = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status === 201 && Array.isArray(body) && body[0]) resolve(body[0] as { id: string });
      else reject({ status: xhr.status, error: (body as { error?: string } | null)?.error ?? `Upload failed (${xhr.status})` } satisfies ApiError);
    };
    xhr.onerror = () => reject({ status: 0, error: 'Network error during upload' } satisfies ApiError);
    xhr.send(fd);
  });
}

export function errorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'error' in e) return String((e as ApiError).error);
  return e instanceof Error ? e.message : 'Something went wrong';
}
