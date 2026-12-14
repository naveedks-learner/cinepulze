import { useEffect, useState } from 'react';
import type { Placement, PlacementType } from '../lib/db/placements';
import { api, errorMessage } from './api';

const LABEL: Record<PlacementType, string> = { promoted: 'Promoted (ribbon + top of rows)', featured_hero: 'Featured in home carousel' };
const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

function status(p: Placement, now = Date.now()): { text: string; cls: string } {
  const s = Date.parse(p.startAt);
  const e = Date.parse(p.endAt);
  if (now < s) return { text: 'Scheduled', cls: 'draft' };
  if (now >= e) return { text: 'Ended', cls: 'unpublished' };
  return { text: 'Live', cls: 'published' };
}

/** `<input type=date>` gives YYYY-MM-DD; start at 00:00 and end at 23:59:59.999 in the admin's local time zone. */
function dayStart(d: string): string { return new Date(`${d}T00:00:00`).toISOString(); }
function dayEnd(d: string): string { return new Date(`${d}T23:59:59.999`).toISOString(); }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export default function PlacementForm({ movieId, hasHero }: { movieId: string; hasHero: boolean }) {
  const [list, setList] = useState<Placement[] | null>(null);
  const [type, setType] = useState<PlacementType>('promoted');
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => api.listPlacements(movieId).then(setList).catch((e) => setError(errorMessage(e)));
  useEffect(() => { void load(); }, [movieId]);

  async function add() {
    setError(null);
    if (!start || !end) return setError('Choose both a start and an end date.');
    if (end < start) return setError('The end date must be on or after the start date.');
    setBusy(true);
    try {
      await api.createPlacement({ movieId, type, startAt: dayStart(start), endAt: dayEnd(end), notes: notes.trim() || undefined });
      setNotes('');
      setEnd('');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: Placement) {
    if (!window.confirm(`Remove this ${LABEL[p.type].toLowerCase()} placement?`)) return;
    try { await api.deletePlacement(p.id); await load(); } catch (e) { setError(errorMessage(e)); }
  }

  return (
    <div>
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="panel">
        <h2>Add a paid placement</h2>
        <p className="muted">Placements switch on and off automatically on these dates (inclusive).</p>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="p-type">Type</label>
            <select id="p-type" value={type} onChange={(e) => setType(e.target.value as PlacementType)}>
              <option value="promoted">{LABEL.promoted}</option>
              <option value="featured_hero">{LABEL.featured_hero}</option>
            </select>
            {type === 'featured_hero' && !hasHero && <span className="warn-text">Add and save a Hero image first (Images tab).</span>}
          </div>
          <div className="field"><label htmlFor="p-notes">Notes (e.g. invoice / package)</label><input id="p-notes" value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} /></div>
          <div className="field"><label htmlFor="p-start">Start date</label><input id="p-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div className="field"><label htmlFor="p-end">End date</label><input id="p-end" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></div>
        </div>
        <button type="button" className="btn primary" disabled={busy} onClick={() => void add()}>{busy ? 'Adding…' : 'Add placement'}</button>
      </div>

      <h2>Placements</h2>
      {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? <p className="muted">No placements yet.</p> : (
        <table className="list">
          <thead><tr><th>Type</th><th>From</th><th>Until</th><th>Status</th><th>Notes</th><th></th></tr></thead>
          <tbody>
            {list.map((p) => {
              const s = status(p);
              return (
                <tr key={p.id}>
                  <td>{LABEL[p.type]}</td><td>{fmt(p.startAt)}</td><td>{fmt(p.endAt)}</td>
                  <td><span className={`badge ${s.cls}`}>{s.text}</span></td><td>{p.notes ?? ''}</td>
                  <td><button type="button" className="btn small danger" onClick={() => void remove(p)}>Remove</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
