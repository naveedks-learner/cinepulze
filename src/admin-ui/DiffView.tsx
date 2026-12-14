import type { FieldChange } from '../lib/excel/merge';

const LABELS: Record<string, string> = {
  title: 'Title', alternateTitles: 'Alternate titles', languages: 'Languages', releaseDate: 'Release date', certificate: 'Certificate',
  runtimeMinutes: 'Runtime (min)', genres: 'Genres', synopsis: 'Synopsis', director: 'Director', cast: 'Cast', producer: 'Producer',
  musicDirector: 'Music director', productionHouse: 'Production house', ratings: 'Ratings', videos: 'Videos', watchOptions: 'Where to watch',
};

export function fieldLabel(f: string): string {
  return LABELS[f] ?? f;
}

function show(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (Array.isArray(v)) {
    if (v.length === 0) return '—';
    if (typeof v[0] !== 'object') return v.join(', ');
    return `${v.length} item${v.length === 1 ? '' : 's'}: ` + v.map((x) => {
      const o = x as Record<string, unknown>;
      return String(o.name ?? o.source ?? o.label ?? o.platform ?? '');
    }).join(', ');
  }
  const s = String(v);
  return s.length > 160 ? `${s.slice(0, 160)}…` : s;
}

export function DiffView({ changes, isNew }: { changes: FieldChange[]; isNew: boolean }) {
  if (changes.length === 0) return <p className="muted">No changes — the file matches what is already saved.</p>;
  return (
    <table className="list diff">
      <thead><tr><th>Field</th>{!isNew && <th>Current</th>}<th>{isNew ? 'Value' : 'New'}</th></tr></thead>
      <tbody>
        {changes.map((c) => (
          <tr key={c.field}>
            <td>{fieldLabel(c.field)}</td>
            {!isNew && <td>{show(c.before)}</td>}
            <td>{show(c.after)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
