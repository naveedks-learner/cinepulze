import { useMemo, useState } from 'react';
import type { MovieInput, RatingInput, VideoInput, WatchOptionInput } from '../lib/domain/types';
import { api, errorMessage, type ApiError } from './api';

type Text = { [K in 'title' | 'alternateTitles' | 'languages' | 'releaseDate' | 'certificate' | 'runtimeMinutes' | 'genres' | 'synopsis' | 'director' | 'cast' | 'producer' | 'musicDirector' | 'productionHouse']: string };
type RatingRow = { source: string; score: string; scale: string; voteCount: string; url: string; asOfDate: string };
type VideoRow = { type: VideoInput['type']; label: string; youtubeUrl: string };
type WatchRow = { kind: WatchOptionInput['kind']; platform: string; url: string; availableFrom: string };

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const optStr = (s: string) => (s.trim() ? s.trim() : undefined);
const optNum = (s: string) => (s.trim() === '' ? undefined : Number(s));

function toText(m: MovieInput): Text {
  return {
    title: m.title, alternateTitles: m.alternateTitles.join(', '), languages: m.languages.join(', '), releaseDate: m.releaseDate ?? '',
    certificate: m.certificate ?? '', runtimeMinutes: m.runtimeMinutes?.toString() ?? '', genres: m.genres.join(', '), synopsis: m.synopsis ?? '',
    director: m.director ?? '', cast: m.cast.map((c) => (c.role ? `${c.name} - ${c.role}` : c.name)).join('\n'), producer: m.producer ?? '',
    musicDirector: m.musicDirector ?? '', productionHouse: m.productionHouse ?? '',
  };
}

function toInput(t: Text, ratings: RatingRow[], videos: VideoRow[], watch: WatchRow[]): MovieInput {
  const input: MovieInput = {
    title: t.title.trim(),
    alternateTitles: list(t.alternateTitles),
    languages: list(t.languages),
    releaseDate: optStr(t.releaseDate),
    certificate: optStr(t.certificate),
    runtimeMinutes: optNum(t.runtimeMinutes),
    genres: list(t.genres),
    synopsis: optStr(t.synopsis),
    director: optStr(t.director),
    cast: t.cast.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^(.*?)\s+[-–—]\s+(.*)$/);
      return m ? { name: m[1]!.trim(), role: m[2]!.trim() } : { name: l };
    }),
    producer: optStr(t.producer),
    musicDirector: optStr(t.musicDirector),
    productionHouse: optStr(t.productionHouse),
    ratings: ratings.filter((r) => r.source.trim() || r.score.trim()).map((r): RatingInput => ({
      source: r.source.trim(), score: Number(r.score), scale: r.scale.trim() ? Number(r.scale) : 10,
      voteCount: optNum(r.voteCount), url: optStr(r.url), asOfDate: optStr(r.asOfDate),
    })),
    videos: videos.filter((v) => v.youtubeUrl.trim()).map((v) => ({ type: v.type, label: v.label.trim() || v.type, youtubeUrl: v.youtubeUrl.trim() })),
    watchOptions: watch.filter((w) => w.url.trim() || w.platform.trim()).map((w) => ({
      kind: w.kind, platform: w.platform.trim(), url: w.url.trim(), availableFrom: optStr(w.availableFrom),
    })),
  };
  return JSON.parse(JSON.stringify(input)) as MovieInput; // drop undefined keys
}

const FIELDS: { key: keyof Text; label: string; required?: boolean; type?: 'textarea' | 'date' | 'number'; hint?: string }[] = [
  { key: 'title', label: 'Title', required: true },
  { key: 'alternateTitles', label: 'Alternate titles', hint: 'Comma-separated. Add the English/romanised name for non-English titles so search finds it.' },
  { key: 'languages', label: 'Languages', required: true, hint: 'Comma-separated, e.g. Kannada, Hindi' },
  { key: 'releaseDate', label: 'Release date', type: 'date' },
  { key: 'certificate', label: 'Certificate', hint: 'U, UA, A…' },
  { key: 'runtimeMinutes', label: 'Runtime (minutes)', type: 'number' },
  { key: 'genres', label: 'Genres', hint: 'Comma-separated' },
  { key: 'synopsis', label: 'Synopsis', type: 'textarea' },
  { key: 'director', label: 'Director' },
  { key: 'cast', label: 'Cast', type: 'textarea', hint: 'One per line: Actor Name - Character' },
  { key: 'producer', label: 'Producer' },
  { key: 'musicDirector', label: 'Music director' },
  { key: 'productionHouse', label: 'Production house' },
];

export default function MovieForm({ movieId, initial, onSaved }: { movieId: string; initial: MovieInput; onSaved?: (m: MovieInput) => void }) {
  const [text, setText] = useState<Text>(() => toText(initial));
  const [ratings, setRatings] = useState<RatingRow[]>(() => initial.ratings.map((r) => ({
    source: r.source, score: String(r.score), scale: String(r.scale), voteCount: r.voteCount?.toString() ?? '', url: r.url ?? '', asOfDate: r.asOfDate ?? '',
  })));
  const [videos, setVideos] = useState<VideoRow[]>(() => initial.videos.map((v) => ({ ...v })));
  const [watch, setWatch] = useState<WatchRow[]>(() => initial.watchOptions.map((w) => ({ ...w, availableFrom: w.availableFrom ?? '' })));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [issues, setIssues] = useState<Record<string, string>>({});

  const missing = useMemo(() => {
    const m = new Set<string>();
    for (const f of FIELDS) if (!text[f.key].trim()) m.add(f.key);
    if (ratings.length === 0) m.add('ratings');
    if (videos.length === 0) m.add('videos');
    if (watch.length === 0) m.add('watch');
    return m;
  }, [text, ratings, videos, watch]);

  async function save() {
    setSaving(true);
    setMessage(null);
    setIssues({});
    try {
      const input = toInput(text, ratings, videos, watch);
      await api.saveMovie(movieId, input);
      setMessage({ kind: 'ok', text: 'Saved.' });
      onSaved?.(input);
    } catch (e) {
      const err = e as ApiError;
      const map: Record<string, string> = {};
      for (const i of err.issues ?? []) if (i.path) map[i.path] = i.message;
      setIssues(map);
      setMessage({ kind: 'error', text: err.issues?.length ? `Please fix ${err.issues.length} field${err.issues.length === 1 ? '' : 's'} highlighted below.` : errorMessage(e) });
    } finally {
      setSaving(false);
    }
  }

  const issueFor = (prefix: string) => Object.entries(issues).filter(([p]) => p === prefix || p.startsWith(`${prefix}.`)).map(([p, m]) => `${p}: ${m}`);
  const missingBadge = (k: string) => (missing.has(k) ? <span className="badge missing">missing</span> : null);

  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
      {message && <div className={`alert ${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</div>}
      <div className="grid-2">
        {FIELDS.map((f) => {
          const id = `f-${f.key}`;
          const err = issues[f.key];
          const props = {
            id, value: text[f.key], 'aria-invalid': err ? true : undefined, 'aria-describedby': err || f.hint ? `${id}-d` : undefined,
            onChange: (e: { target: { value: string } }) => setText((t) => ({ ...t, [f.key]: e.target.value })),
          };
          return (
            <div className="field" key={f.key}>
              <label htmlFor={id}>{f.label}{f.required && ' *'}{missingBadge(f.key)}</label>
              {f.type === 'textarea' ? <textarea {...props} /> : <input type={f.type ?? 'text'} {...props} />}
              {(err || f.hint) && <span id={`${id}-d`} className={err ? 'error-text' : 'hint'}>{err ?? f.hint}</span>}
            </div>
          );
        })}
      </div>

      <h2>Ratings {missingBadge('ratings')}</h2>
      <table className="rows-table">
        <thead><tr><th>Source</th><th>Score</th><th>Out of</th><th>Votes</th><th>Link</th><th>As of</th><th></th></tr></thead>
        <tbody>
          {ratings.map((r, i) => (
            <tr key={i}>
              {(['source', 'score', 'scale', 'voteCount', 'url', 'asOfDate'] as const).map((k) => (
                <td key={k}><input aria-label={`Rating ${i + 1} ${k}`} type={k === 'asOfDate' ? 'date' : k === 'url' ? 'url' : 'text'} value={r[k]}
                  onChange={(e) => setRatings((rs) => rs.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} /></td>
              ))}
              <td><button type="button" className="btn small danger" onClick={() => setRatings((rs) => rs.filter((_, j) => j !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {issueFor('ratings').map((m) => <p className="error-text" key={m}>{m}</p>)}
      <button type="button" className="btn small" onClick={() => setRatings((rs) => [...rs, { source: '', score: '', scale: '10', voteCount: '', url: '', asOfDate: '' }])}>+ Add rating</button>

      <h2>Videos {missingBadge('videos')}</h2>
      <table className="rows-table">
        <thead><tr><th>Type</th><th>Label</th><th>YouTube link</th><th></th></tr></thead>
        <tbody>
          {videos.map((v, i) => (
            <tr key={i}>
              <td><select aria-label={`Video ${i + 1} type`} value={v.type} onChange={(e) => setVideos((vs) => vs.map((x, j) => (j === i ? { ...x, type: e.target.value as VideoRow['type'] } : x)))}>
                {['trailer', 'teaser', 'song', 'other'].map((t) => <option key={t} value={t}>{t}</option>)}
              </select></td>
              <td><input aria-label={`Video ${i + 1} label`} value={v.label} onChange={(e) => setVideos((vs) => vs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /></td>
              <td><input aria-label={`Video ${i + 1} link`} type="url" value={v.youtubeUrl} onChange={(e) => setVideos((vs) => vs.map((x, j) => (j === i ? { ...x, youtubeUrl: e.target.value } : x)))} /></td>
              <td><button type="button" className="btn small danger" onClick={() => setVideos((vs) => vs.filter((_, j) => j !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {issueFor('videos').map((m) => <p className="error-text" key={m}>{m}</p>)}
      <button type="button" className="btn small" onClick={() => setVideos((vs) => [...vs, { type: 'trailer', label: '', youtubeUrl: '' }])}>+ Add video</button>

      <h2>Where to watch {missingBadge('watch')}</h2>
      <table className="rows-table">
        <thead><tr><th>Kind</th><th>Platform</th><th>Link</th><th>Available from</th><th></th></tr></thead>
        <tbody>
          {watch.map((w, i) => (
            <tr key={i}>
              <td><select aria-label={`Watch ${i + 1} kind`} value={w.kind} onChange={(e) => setWatch((ws) => ws.map((x, j) => (j === i ? { ...x, kind: e.target.value as WatchRow['kind'] } : x)))}>
                <option value="theatre_tickets">Theatre tickets</option><option value="ott">OTT / streaming</option>
              </select></td>
              <td><input aria-label={`Watch ${i + 1} platform`} value={w.platform} onChange={(e) => setWatch((ws) => ws.map((x, j) => (j === i ? { ...x, platform: e.target.value } : x)))} /></td>
              <td><input aria-label={`Watch ${i + 1} link`} type="url" value={w.url} onChange={(e) => setWatch((ws) => ws.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} /></td>
              <td><input aria-label={`Watch ${i + 1} available from`} type="date" value={w.availableFrom} onChange={(e) => setWatch((ws) => ws.map((x, j) => (j === i ? { ...x, availableFrom: e.target.value } : x)))} /></td>
              <td><button type="button" className="btn small danger" onClick={() => setWatch((ws) => ws.filter((_, j) => j !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {issueFor('watchOptions').map((m) => <p className="error-text" key={m}>{m}</p>)}
      <button type="button" className="btn small" onClick={() => setWatch((ws) => [...ws, { kind: 'ott', platform: '', url: '', availableFrom: '' }])}>+ Add option</button>

      <div className="actions sticky-save">
        <button type="submit" className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save details'}</button>
      </div>
    </form>
  );
}
