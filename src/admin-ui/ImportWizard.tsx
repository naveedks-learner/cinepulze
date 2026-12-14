import { useRef, useState } from 'react';
import { api, errorMessage, type ImportPreview } from './api';
import { DiffView } from './DiffView';

type State =
  | { step: 'pick' }
  | { step: 'checking'; file: File }
  | { step: 'issues'; file: File; issues: { sheet: string; row?: number; field: string; message: string }[] }
  | { step: 'review'; file: File; preview: Extract<ImportPreview, { ok: true }> }
  | { step: 'saving'; file: File; preview: Extract<ImportPreview, { ok: true }> };

const MAX = 1024 * 1024;

export default function ImportWizard({ movieId }: { movieId?: string }) {
  const [state, setState] = useState<State>({ step: 'pick' });
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function check(file: File) {
    setError(null);
    if (!file.name.toLowerCase().endsWith('.xlsx')) return setError('Please choose an Excel .xlsx file (use the CinePulze template).');
    if (file.size > MAX) return setError('That file is larger than 1 MB. Remove images or extra sheets from the Excel and try again.');
    setState({ step: 'checking', file });
    try {
      const preview = await api.importPreview(file, movieId);
      if (preview.ok) setState({ step: 'review', file, preview });
      else setState({ step: 'issues', file, issues: preview.issues });
    } catch (e) {
      setError(errorMessage(e));
      setState({ step: 'pick' });
    }
  }

  async function save(opts: { movieId?: string; createNew?: boolean }) {
    if (state.step !== 'review') return;
    setError(null);
    setState({ ...state, step: 'saving' });
    try {
      const { id } = await api.importCommit(state.file, opts);
      window.location.href = `/admin/movies/${id}?imported=1`;
    } catch (e) {
      setError(errorMessage(e));
      setState({ ...state, step: 'review' });
    }
  }

  const reset = () => { setState({ step: 'pick' }); setError(null); if (input.current) input.current.value = ''; };

  return (
    <div>
      {error && <div className="alert error" role="alert">{error}</div>}

      {(state.step === 'pick' || state.step === 'checking') && (
        <div
          className={`dropzone${dragOver ? ' active' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f) void check(f); }}
        >
          {state.step === 'checking' ? <p>Checking <strong>{state.file.name}</strong>…</p> : (
            <>
              <p><strong>Drop the movie's Excel file here</strong></p>
              <p className="muted">or click to choose · .xlsx up to 1 MB · <a href="/api/admin/template" onClick={(e) => e.stopPropagation()}>download the template</a></p>
            </>
          )}
          <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="visually-hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void check(f); }} />
        </div>
      )}

      {state.step === 'issues' && (
        <div className="panel">
          <div className="alert error" role="alert">
            <strong>{state.file.name}</strong> has {state.issues.length} problem{state.issues.length === 1 ? '' : 's'}. Nothing was saved. Fix these in Excel and upload again.
          </div>
          <table className="list">
            <thead><tr><th>Sheet</th><th>Row</th><th>Problem</th></tr></thead>
            <tbody>{state.issues.map((i, k) => <tr key={k}><td>{i.sheet}</td><td>{i.row ?? '—'}</td><td>{i.message}</td></tr>)}</tbody>
          </table>
          <div className="actions"><button className="btn primary" onClick={reset}>Upload a corrected file</button></div>
        </div>
      )}

      {(state.step === 'review' || state.step === 'saving') && (
        <div className="panel">
          {state.preview.match ? (
            <div className="alert info">
              A movie called <strong>{state.preview.match.title}</strong> already exists. Below is what this file would change. Empty cells keep the current values.
            </div>
          ) : (
            <div className="alert ok">The file looks good. This will create a new <strong>draft</strong> — nothing is public until you publish.</div>
          )}
          <DiffView changes={state.preview.changes} isNew={!state.preview.match} />
          <div className="actions">
            {state.preview.match ? (
              <>
                <button className="btn primary" disabled={state.step === 'saving'} onClick={() => save({ movieId: state.preview.match!.id })}>
                  Update “{state.preview.match.title}”
                </button>
                {!movieId && <button className="btn" disabled={state.step === 'saving'} onClick={() => save({ createNew: true })}>Create as a separate new movie</button>}
              </>
            ) : (
              <button className="btn primary" disabled={state.step === 'saving'} onClick={() => save({ createNew: true })}>Create draft</button>
            )}
            <button className="btn" disabled={state.step === 'saving'} onClick={reset}>Choose a different file</button>
            {state.step === 'saving' && <span className="muted">Saving…</span>}
          </div>
        </div>
      )}
    </div>
  );
}
