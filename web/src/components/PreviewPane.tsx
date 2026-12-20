import { useEffect, useRef, useState } from 'react';
import { RotateCw, ExternalLink, Terminal, Trash2, Globe, Share2, Copy, Check, Loader2 } from 'lucide-react';
import { app, toast, useApp } from '../lib/store';
import { publishProject, unpublishProject } from '../lib/share';
import { timeAgo } from '../lib/util';
import { Popover, XLogo } from './ui';
import { openPreviewTab, previewHref, refreshPreview, registerFrame } from '../lib/preview';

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
        <button className="icon-btn sm" title="Open in new tab" onClick={() => url && openPreviewTab(url)}>
          <ExternalLink size={13} />
        </button>
        <Popover
          align="right"
          width={330}
          trigger={(open, toggle) => (
            <button className={`chip-btn share-btn${open ? ' on' : ''}`} title="Publish a link anyone can open" onClick={toggle}>
              <Share2 size={13} /> Share
            </button>
          )}
        >
          {() => <SharePanel />}
        </Popover>
      </div>
      <div className="preview-frame">{url && <iframe key={nonce} ref={frame} src={previewHref(url)} title="Preview" allow="clipboard-read; clipboard-write; fullscreen" />}</div>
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

function SharePanel() {
  const project = useApp((s) => s.project!);
  const brand = useApp((s) => s.config?.brand);
  const xHandle = useApp((s) => s.config?.social?.x);
  const [busy, setBusy] = useState<'' | 'publish' | 'unpublish'>('');
  const [copied, setCopied] = useState(false);
  const share = project.share;
  const stale = share && project.updatedAt > share.publishedAt;

  const publish = async () => {
    setBusy('publish');
    try {
      const s = await publishProject();
      await navigator.clipboard?.writeText(s.url).then(() => setCopied(true), () => {});
      toast(share ? 'Link updated with your latest changes' : 'Published — link copied');
    } catch (e: any) {
      toast(e?.message || 'Publishing failed', 'error');
    } finally {
      setBusy('');
    }
  };
  const unpublish = async () => {
    if (!confirm('Unpublish this app? The link will stop working for everyone.')) return;
    setBusy('unpublish');
    try {
      await unpublishProject();
      toast('Unpublished');
    } catch (e: any) {
      toast(e?.message || 'Could not unpublish', 'error');
    } finally {
      setBusy('');
    }
  };
  const copy = () =>
    share &&
    navigator.clipboard.writeText(share.url).then(
      () => (setCopied(true), setTimeout(() => setCopied(false), 1500)),
      () => toast('Copy failed — select the link instead', 'error'),
    );
  const tweet = share
    ? `https://x.com/intent/post?text=${encodeURIComponent(`I built this with ${brand?.name || 'Solcode'}${xHandle ? ' @' + xHandle : ''} ☀︎`)}&url=${encodeURIComponent(share.url)}`
    : '';

  return (
    <div className="share-panel">
      <div className="share-title">{share ? 'Your app is live' : 'Share this app'}</div>
      {!share ? (
        <p className="muted">Publish a link anyone can open — no sign-in needed. You can update or unpublish it any time.</p>
      ) : (
        <>
          <div className="share-link">
            <input className="input" readOnly value={share.url} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />
            <button className="icon-btn" title="Copy link" onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
            <a className="icon-btn" title="Open" href={share.url} target="_blank" rel="noreferrer">
              <ExternalLink size={14} />
            </a>
          </div>
          <p className="muted">
            {stale ? 'You have changes since you published — update to include them.' : `Published ${timeAgo(new Date(share.publishedAt).toISOString())}.`}
          </p>
        </>
      )}
      <div className="row" style={{ gap: 6 }}>
        <button className="btn sm sun grow" onClick={publish} disabled={!!busy}>
          {busy === 'publish' ? <Loader2 size={13} className="spin" /> : <Share2 size={13} />}
          {share ? (stale ? 'Update link' : 'Republish') : 'Publish'}
        </button>
        {share && (
          <>
            <a className="btn sm" href={tweet} target="_blank" rel="noreferrer" title="Post it on X">
              <XLogo size={12} /> Post
            </a>
            <button className="btn sm" onClick={unpublish} disabled={!!busy}>
              {busy === 'unpublish' ? <Loader2 size={13} className="spin" /> : null}
              Unpublish
            </button>
          </>
        )}
      </div>
    </div>
  );
}
