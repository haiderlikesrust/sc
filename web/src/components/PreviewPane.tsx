import { useEffect, useRef } from 'react';
import { RotateCw, ExternalLink, Terminal, Trash2, Globe } from 'lucide-react';
import { app, useApp } from '../lib/store';
import { refreshPreview, registerFrame } from '../lib/preview';

export function PreviewPane() {
  const url = useApp((s) => s.previewUrl);
  const nonce = useApp((s) => s.previewNonce);
  const logs = useApp((s) => s.logs);
  const show = useApp((s) => s.showConsole);
  const frame = useRef<HTMLIFrameElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const errors = logs.filter((l) => l.level === 'error').length;

  useEffect(() => {
    registerFrame(frame.current);
    return () => registerFrame(null);
  }, [nonce]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [logs.length, show]);

  const display = url ? url.replace(/^\/preview\/[^/]+\//, '/') : '/';

  return (
    <>
      <div className="preview-bar">
        <button className="icon-btn sm" title="Reload preview" onClick={() => refreshPreview()}>
          <RotateCw size={13} />
        </button>
        <div className="url-pill">
          <Globe size={12} />
          <span className="ellipsis">localhost{display}</span>
        </div>
        <button className={`icon-btn sm${show ? ' active' : ''}`} title="Console" onClick={() => app.set((s) => ({ showConsole: !s.showConsole }))} style={{ width: 'auto', padding: '0 6px', gap: 4, display: 'inline-flex' }}>
          <Terminal size={13} />
          {errors > 0 && <span className="badge-count">{errors}</span>}
        </button>
        <button className="icon-btn sm" title="Open in new tab" onClick={() => url && window.open(url, '_blank')}>
          <ExternalLink size={13} />
        </button>
      </div>
      <div className="preview-frame">{url && <iframe key={nonce} ref={frame} src={url} title="Preview" allow="clipboard-read; clipboard-write; fullscreen" />}</div>
      {show && (
        <div className="console">
          <div className="row" style={{ padding: '6px 8px 6px 12px', borderBottom: '1px solid var(--line)' }}>
            <span className="panel-title grow">Console</span>
            <button className="icon-btn sm" title="Clear" onClick={() => app.set({ logs: [] })}>
              <Trash2 size={12} />
            </button>
          </div>
          <div className="console-body">
            {logs.length === 0 && <div className="log muted">No output yet.</div>}
            {logs.map((l, i) => (
              <div key={i} className={`log ${l.level}`}>
                {l.text}
              </div>
            ))}
            <div ref={bottom} />
          </div>
        </div>
      )}
    </>
  );
}
