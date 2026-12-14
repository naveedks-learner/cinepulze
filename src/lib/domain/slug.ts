function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

/** URL slug from a title (+ optional year). Titles with no Latin characters fall back to `movie-xxxxxx`. */
export function slugify(title: string, year?: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!base) return `movie-${randomSuffix()}`;
  return year ? `${base}-${year}` : base;
}
