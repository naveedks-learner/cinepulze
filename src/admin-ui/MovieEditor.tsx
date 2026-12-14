import { useState } from 'react';
import type { Movie, MovieInput } from '../lib/domain/types';
import { api, errorMessage } from './api';
import ImageTagger from './ImageTagger';
import ImportWizard from './ImportWizard';
import MovieForm from './MovieForm';
import PlacementForm from './PlacementForm';

type Tab = 'details' | 'images' | 'placements' | 'reimport';
const TABS: { id: Tab; label: string }[] = [
  { id: 'details', label: 'Details' },
  { id: 'images', label: 'Images' },
  { id: 'placements', label: 'Paid placements' },
  { id: 'reimport', label: 'Re-import Excel' },
];

export default function MovieEditor({ movie, input, imported }: { movie: Movie; input: MovieInput; imported: boolean }) {
  const [tab, setTab] = useState<Tab>(imported ? 'images' : 'details');
  const [status, setStatus] = useState(movie.status);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(
    imported ? { kind: 'ok', text: 'Draft created from Excel. Next: add and tag images, fill any missing details, then publish.' } : null,
  );

  async function changeStatus(next: Movie['status']) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.setStatus(movie.id, next);
      setStatus(res.status);
      setMessage({ kind: 'ok', text: next === 'published' ? 'Published — the movie is now live.' : 'Unpublished — the movie is hidden from the public site.' });
    } catch (e) {
      setMessage({ kind: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete “${movie.title}”? It will disappear from the site and the admin list.`)) return;
    setBusy(true);
    try {
      await api.deleteMovie(movie.id);
      window.location.href = '/admin';
    } catch (e) {
      setMessage({ kind: 'error', text: errorMessage(e) });
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="actions spread">
        <h1>{movie.title} <span className={`badge ${status}`}>{status}</span></h1>
        <div className="actions">
          <a className="btn" href={`/movie/${movie.slug}?preview=1`} target="_blank" rel="noopener">Preview ↗</a>
          {status === 'published'
            ? <button type="button" className="btn" disabled={busy} onClick={() => void changeStatus('unpublished')}>Unpublish</button>
            : <button type="button" className="btn primary" disabled={busy} onClick={() => void changeStatus('published')}>Publish</button>}
          <button type="button" className="btn danger" disabled={busy} onClick={() => void remove()}>Delete</button>
        </div>
      </div>
      {message && <div className={`alert ${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</div>}

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} id={`tab-${t.id}`} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'details' && <MovieForm movieId={movie.id} initial={input} />}
        {tab === 'images' && <ImageTagger movieId={movie.id} initial={movie.images} />}
        {tab === 'placements' && <PlacementForm movieId={movie.id} hasHero={movie.images.some((i) => i.role === 'hero')} />}
        {tab === 'reimport' && (
          <>
            <p className="muted">Upload an updated Excel for this movie. Empty cells keep current values; sheets with rows replace those rows. You'll see the changes before saving.</p>
            <ImportWizard movieId={movie.id} />
          </>
        )}
      </div>
    </div>
  );
}
