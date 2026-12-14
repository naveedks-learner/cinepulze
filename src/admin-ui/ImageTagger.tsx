import { useEffect, useRef, useState } from 'react';
import type { ImageRole, MovieImage } from '../lib/domain/types';
import { api, errorMessage, uploadImage } from './api';
import { applyWatermark, loadLogo } from './watermark';

const ROLES: { role: ImageRole; label: string; hint: string }[] = [
  { role: 'hero', label: 'Hero', hint: 'Wide image for the home carousel (16:9 or wider)' },
  { role: 'banner', label: 'Banner', hint: 'Wide banner at the top of the movie page (16:9 or wider)' },
  { role: 'poster', label: 'Poster', hint: 'Portrait poster used on cards (2:3)' },
  { role: 'gallery', label: 'Gallery', hint: 'Extra stills shown on the movie page' },
];
const MAX_FILE = 10 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
const UNDO_MS = 5000;

type Item = {
  key: string;
  existingId?: string;
  previewUrl: string;
  role: ImageRole | null;
  alt: string;
  width: number;
  height: number;
  name: string;
  pending?: { original: Blob; watermarked: Blob };
  progress?: number;
  error?: string;
};

function aspectWarning(i: Item): string | null {
  if (!i.role) return null;
  const r = i.width / i.height;
  if ((i.role === 'hero' || i.role === 'banner') && r < 1.6) return 'This looks too tall for a wide slot — it may be cropped.';
  if (i.role === 'poster' && (r < 0.55 || r > 0.8)) return 'Posters look best in portrait (2:3).';
  return null;
}

const pct = (f: number) => `p${Math.min(100, Math.max(0, Math.round(f * 10) * 10))}`;

export default function ImageTagger({ movieId, initial }: { movieId: string; initial: MovieImage[] }) {
  const [items, setItems] = useState<Item[]>(() =>
    initial.map((img) => ({
      key: img.id, existingId: img.id, previewUrl: `/img/${img.keyWatermarked}`, role: img.role, alt: img.altText,
      width: img.width, height: img.height, name: img.keyWatermarked.split('/').pop() ?? img.id,
    })),
  );
  const [rejected, setRejected] = useState<string[]>([]);
  const [processing, setProcessing] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [undo, setUndo] = useState<{ item: Item; index: number; timer: number } | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function addFiles(files: FileList | File[]) {
    setMessage(null);
    const bad: string[] = [];
    const good: File[] = [];
    for (const f of Array.from(files)) {
      if (!ACCEPTED.includes(f.type)) bad.push(`${f.name}: only JPEG, PNG or WebP images are allowed`);
      else if (f.size > MAX_FILE) bad.push(`${f.name}: larger than 10 MB (${(f.size / 1048576).toFixed(1)} MB)`);
      else good.push(f);
    }
    setRejected(bad);
    if (!good.length) return;
    setProcessing((n) => n + good.length);
    const logo = await loadLogo();
    for (const f of good) {
      try {
        const out = await applyWatermark(f, logo);
        const item: Item = {
          key: crypto.randomUUID(), previewUrl: URL.createObjectURL(out.watermarked), role: null, alt: '',
          width: out.width, height: out.height, name: f.name.replace(/\.[^.]+$/, '') + '.webp', pending: { original: out.original, watermarked: out.watermarked },
        };
        setItems((xs) => [...xs, item]);
        setDirty(true);
      } catch (e) {
        setRejected((r) => [...r, `${f.name}: ${errorMessage(e)}`]);
      } finally {
        setProcessing((n) => n - 1);
      }
    }
  }

  const update = (key: string, patch: Partial<Item>) => { setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x))); setDirty(true); };

  function move(key: string, delta: number) {
    setItems((xs) => {
      const i = xs.findIndex((x) => x.key === key);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= xs.length) return xs;
      const copy = [...xs];
      [copy[i], copy[j]] = [copy[j]!, copy[i]!];
      return copy;
    });
    setDirty(true);
  }

  function dropOn(targetKey: string) {
    if (!dragKey || dragKey === targetKey) return;
    setItems((xs) => {
      const from = xs.findIndex((x) => x.key === dragKey);
      const to = xs.findIndex((x) => x.key === targetKey);
      const copy = [...xs];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved!);
      return copy;
    });
    setDragKey(null);
    setDirty(true);
  }

  async function finalizeRemoval(item: Item) {
    if (!item.existingId) return;
    try {
      await api.deleteImage(movieId, item.existingId);
    } catch (e) {
      setMessage({ kind: 'error', text: `Could not delete ${item.name}: ${errorMessage(e)}` });
    }
  }

  function remove(item: Item) {
    if (undo) { window.clearTimeout(undo.timer); void finalizeRemoval(undo.item); }
    const index = items.findIndex((x) => x.key === item.key);
    setItems((xs) => xs.filter((x) => x.key !== item.key));
    const timer = window.setTimeout(() => { void finalizeRemoval(item); setUndo(null); }, UNDO_MS);
    setUndo({ item, index, timer });
  }

  function undoRemove() {
    if (!undo) return;
    window.clearTimeout(undo.timer);
    setItems((xs) => { const copy = [...xs]; copy.splice(Math.min(undo.index, copy.length), 0, undo.item); return copy; });
    setUndo(null);
  }

  async function save() {
    setMessage(null);
    const untagged = items.filter((i) => !i.role);
    if (untagged.length) {
      setMessage({ kind: 'error', text: `Choose a tag (Hero, Banner, Poster or Gallery) for ${untagged.length} image${untagged.length === 1 ? '' : 's'}.` });
      return;
    }
    setSaving(true);
    let failed = 0;
    const ids = new Map<string, string>();
    for (const [index, item] of items.entries()) {
      if (item.existingId) { ids.set(item.key, item.existingId); continue; }
      if (!item.pending) continue;
      try {
        update(item.key, { progress: 0, error: undefined });
        const { id } = await uploadImage(movieId, { ...item.pending, role: item.role!, alt: item.alt, sort: index, width: item.width, height: item.height, name: item.name },
          (f) => update(item.key, { progress: f }));
        ids.set(item.key, id);
        update(item.key, { existingId: id, pending: undefined, progress: 1 });
      } catch (e) {
        failed++;
        update(item.key, { error: errorMessage(e), progress: undefined });
      }
    }
    try {
      const order = items.flatMap((i, sort) => (ids.get(i.key) ? [{ id: ids.get(i.key)!, role: i.role!, alt: i.alt, sort }] : []));
      if (order.length) await api.patchImages(movieId, order);
      setDirty(failed > 0);
      setMessage(failed ? { kind: 'error', text: `${failed} image${failed === 1 ? '' : 's'} failed to upload — see the red messages and try Save again.` } : { kind: 'ok', text: 'Images saved.' });
    } catch (e) {
      setMessage({ kind: 'error', text: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      {message && <div className={`alert ${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</div>}
      <div
        className={`dropzone${dropActive ? ' active' : ''}`} role="button" tabIndex={0}
        onClick={() => fileInput.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInput.current?.click()}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropActive(true); } }}
        onDragLeave={() => setDropActive(false)}
        onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setDropActive(false); void addFiles(e.dataTransfer.files); } }}
      >
        <p><strong>Drop images here</strong> or click to choose</p>
        <p className="muted">JPEG, PNG or WebP · up to 10 MB each · the CinePulze logo is added to the top-left corner automatically</p>
        {processing > 0 && <p>Preparing {processing} image{processing === 1 ? '' : 's'}…</p>}
        <input ref={fileInput} type="file" multiple accept="image/jpeg,image/png,image/webp" className="visually-hidden"
          onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ''; }} />
      </div>
      {rejected.length > 0 && <div className="alert error" role="alert"><strong>Not added:</strong><ul>{rejected.map((r) => <li key={r}>{r}</li>)}</ul></div>}

      <div className="thumb-grid">
        {items.map((item, index) => {
          const warn = aspectWarning(item);
          return (
            <div key={item.key} className={`thumb${dragKey === item.key ? ' dragging' : ''}`} draggable
              onDragStart={() => setDragKey(item.key)} onDragEnd={() => setDragKey(null)}
              onDragOver={(e) => { if (dragKey) e.preventDefault(); }} onDrop={(e) => { if (dragKey) { e.preventDefault(); dropOn(item.key); } }}>
              <div className="img-wrap"><img src={item.previewUrl} alt={item.alt || item.name} loading="lazy" /></div>
              <div className="body">
                <div className="chips" role="group" aria-label={`Tag for image ${index + 1}`}>
                  {ROLES.map((r) => (
                    <button type="button" key={r.role} className="chip" title={r.hint} aria-pressed={item.role === r.role} onClick={() => update(item.key, { role: r.role })}>{r.label}</button>
                  ))}
                </div>
                {!item.role && <span className="warn-text">Choose a tag</span>}
                {warn && <span className="warn-text">{warn}</span>}
                <input aria-label={`Description of image ${index + 1}`} placeholder="Short description (for accessibility)" value={item.alt}
                  onChange={(e) => update(item.key, { alt: e.target.value })} />
                {item.progress !== undefined && item.progress < 1 && <div className="progress" aria-label="Upload progress"><span className={pct(item.progress)} /></div>}
                {item.error && <span className="error-text">{item.error}</span>}
                <div className="actions">
                  <button type="button" className="btn small" aria-label="Move earlier" disabled={index === 0} onClick={() => move(item.key, -1)}>←</button>
                  <button type="button" className="btn small" aria-label="Move later" disabled={index === items.length - 1} onClick={() => move(item.key, 1)}>→</button>
                  <button type="button" className="btn small danger" onClick={() => remove(item)}>Remove</button>
                  {!item.existingId && <span className="muted">new</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="actions sticky-save">
        <button type="button" className="btn primary" disabled={saving || processing > 0} onClick={() => void save()}>{saving ? 'Saving…' : 'Save images'}</button>
        {dirty && !saving && <span className="muted">Unsaved changes</span>}
      </div>

      {undo && (
        <div className="toast" role="status">
          <span>Removed {undo.item.name}</span>
          <button type="button" className="btn small" onClick={undoRemove}>Undo</button>
        </div>
      )}
    </div>
  );
}
