import { memo, useMemo, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { FileSearch, FilePen, FilePlus2, Trash2, MoveRight, Eye, Terminal, ListChecks, FolderTree, AlertCircle, Loader2, RotateCcw, Brain, ChevronRight, Search } from 'lucide-react';
import type { ChatMessage, ToolCall, ToolUI } from '../lib/types';
import { diffLines } from '../lib/diff';
import { fmtNum, TIER_COLORS } from '../lib/util';
import { restoreCheckpoint, openFile } from '../lib/workspace';
import { useApp } from '../lib/store';
import { modelLabel } from './ModelPicker';
import { ProviderLogo } from '../lib/logos';

marked.setOptions({ gfm: true, breaks: false });

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(text, { async: false }) as string), [text]);
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />;
});

const ICONS: Record<string, any> = {
  list_files: FolderTree, read_file: FileSearch, grep: Search, write_file: FilePlus2, edit_file: FilePen,
  delete_path: Trash2, move_path: MoveRight, check_preview: Eye, run_js: Terminal, update_todos: ListChecks,
};

function pendingTitle(call: ToolCall) {
  let a: any = {};
  try {
    a = JSON.parse(call.function.arguments || '{}');
  } catch {
    const m = call.function.arguments.match(/"path"\s*:\s*"([^"]+)"/);
    if (m) a.path = m[1];
  }
  const map: Record<string, string> = {
    list_files: 'Listing files', read_file: 'Reading', grep: 'Searching', write_file: 'Writing', edit_file: 'Editing',
    delete_path: 'Deleting', move_path: 'Moving', check_preview: 'Checking preview', run_js: 'Running JS', update_todos: 'Updating plan',
  };
  return { title: map[call.function.name] || call.function.name, detail: a.path || a.pattern || a.from || '' };
}

export function DiffView({ before, after }: { before: string; after: string }) {
  const { lines } = useMemo(() => diffLines(before, after), [before, after]);
  return (
    <div className="diff">
      {lines.slice(0, 600).map((l, i) => (
        <div key={i} className={`diff-line ${l.t}`}>
          {l.t !== 'gap' && <span className="ln">{l.t === 'del' ? l.a : l.b}</span>}
          <span>{l.t === 'add' ? '+ ' : l.t === 'del' ? '- ' : l.t === 'gap' ? '' : '  '}{l.text}</span>
        </div>
      ))}
      {lines.length > 600 && <div className="diff-line gap">… diff truncated</div>}
    </div>
  );
}

function ToolItem({ call, ui, running }: { call: ToolCall; ui?: ToolUI; running: boolean }) {
  const [open, setOpen] = useState(false);
  const Icon = ICONS[call.function.name] || Terminal;
  const p = !ui ? pendingTitle(call) : null;
  const expandable = !!ui && (!!ui.diff || !!ui.output);
  return (
    <div className="tool">
      <div
        className="tool-row"
        onClick={() => {
          if (ui?.diff && !open && !expandable) openFile(ui.diff.path);
          if (expandable) setOpen((o) => !o);
        }}
      >
        <span className={`tool-ico${ui && !ui.ok ? ' err' : ''}${!ui ? ' run' : ''}`}>
          {!ui ? running ? <Loader2 size={12} className="spin" /> : <Icon size={12} /> : ui.ok ? <Icon size={12} /> : <AlertCircle size={12} />}
        </span>
        <span className="t">{ui ? ui.title : p!.title}</span>
        <span
          className="d ellipsis grow"
          onClick={(e) => {
            if (ui?.diff) {
              e.stopPropagation();
              openFile(ui.diff.path);
            }
          }}
          style={ui?.diff ? { textDecoration: 'underline dotted', textUnderlineOffset: 3 } : undefined}
        >
          {ui ? ui.detail : p!.detail}
        </span>
        {ui?.added != null && (
          <>
            <span className="plus">+{ui.added}</span>
            <span className="minus">−{ui.removed}</span>
          </>
        )}
        {expandable && <ChevronRight size={13} color="var(--ink-4)" style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />}
      </div>
      {open && ui && (
        <div className="tool-out">{ui.diff ? <DiffView before={ui.diff.before} after={ui.diff.after} /> : <pre>{ui.output}</pre>}</div>
      )}
    </div>
  );
}

export function UserMessage({ m }: { m: ChatMessage }) {
  const text = m.meta?.display ?? m.content;
  const [zoom, setZoom] = useState<string | null>(null);
  if (m.meta?.summary)
    return (
      <div className="msg-user" style={{ background: 'var(--surface-2)', border: '1px dashed var(--line-2)', color: 'var(--ink-3)', fontSize: 12.5 }}>
        <b style={{ color: 'var(--ink-2)' }}>Earlier conversation compacted.</b> {text.slice(0, 280)}
        {text.length > 280 ? '…' : ''}
      </div>
    );
  return (
    <div className="msg-user">
      {m.meta?.mentions?.length ? (
        <div className="row" style={{ flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
          {m.meta.mentions.map((p) => (
            <span key={p} className="mention">
              @{p}
            </span>
          ))}
        </div>
      ) : null}
      {m.meta?.images?.length ? (
        <div className="msg-imgs">
          {m.meta.images.map((src, i) => (
            <button key={i} className="msg-img" title="View full size" onClick={() => setZoom(src)}>
              <img src={src} alt={`Attached image ${i + 1}`} />
            </button>
          ))}
        </div>
      ) : null}
      {text}
      {zoom && (
        <div className="img-zoom" onClick={() => setZoom(null)} role="dialog" aria-label="Image">
          <img src={zoom} alt="Attached image" />
        </div>
      )}
      {m.meta?.checkpoint && (
        <button
          className="btn sm restore"
          title="Restore all files to how they were before this message"
          onClick={() => confirm('Restore all files to how they were before this message? Later changes will be replaced.') && restoreCheckpoint(m.meta!.checkpoint!)}
        >
          <RotateCcw size={12} /> Restore
        </button>
      )}
    </div>
  );
}

export function AssistantMessage({ m, results, running, last }: { m: ChatMessage; results: Map<string, ToolUI>; running: boolean; last: boolean }) {
  const flagships = useApp((s) => s.models?.flagships);
  const [showReasoning, setShowReasoning] = useState(false);
  const route = m.meta?.route;
  const u = m.meta?.usage;
  const streaming = m.meta?.streaming;
  const secs = m.meta?.finishedAt && m.meta.startedAt ? (m.meta.finishedAt - m.meta.startedAt) / 1000 : null;
  const calls = m.tool_calls || [];

  return (
    <div className="msg-ai">
      {route && (
        <span className="route" title={route.reason ? `Why: ${route.reason}${route.fallbacks?.length ? `\nFallbacks: ${route.fallbacks.join(', ')}` : ''}` : undefined}>
          <span className="tier-dot" style={{ background: TIER_COLORS[route.tier] || TIER_COLORS.manual }} />
          {route.tier !== 'manual' ? (
            <>
              Auto · {route.tierLabel} → <ProviderLogo id={u?.model || route.model} size={13} bare /> <b>{modelLabel(u?.model || route.model, flagships)}</b>
            </>
          ) : (
            <>
              <ProviderLogo id={route.model} size={13} bare /> <b>{modelLabel(route.model, flagships)}</b>
            </>
          )}
          {route.demo && <span className="pill sun" style={{ height: 18, fontSize: 10.5 }}>demo</span>}
          {route.byok && <span className="pill sky" style={{ height: 18, fontSize: 10.5 }}>your key</span>}
        </span>
      )}
      {m.reasoning && (
        <button className="thinking" style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer' }} onClick={() => setShowReasoning((s) => !s)}>
          <Brain size={13} /> {streaming && !m.content && !calls.length ? <span className="shimmer">Thinking…</span> : `Thought${secs ? ` for ${Math.max(1, Math.round(secs))}s` : ''}`}
          <ChevronRight size={12} style={{ transform: showReasoning ? 'rotate(90deg)' : 'none' }} />
        </button>
      )}
      {showReasoning && m.reasoning && <div className="reasoning">{m.reasoning}</div>}
      {streaming && !m.content && !calls.length && !m.reasoning && (
        <span className="thinking">
          <span className="sun-loader" />
          <span className="shimmer">Thinking…</span>
        </span>
      )}
      {m.content && <Markdown text={m.content} />}
      {calls.length > 0 && (
        <div className="tools">
          {calls.map((c, i) => (
            <ToolItem key={c.id || i} call={c} ui={results.get(c.id)} running={running && last} />
          ))}
        </div>
      )}
      {m.meta?.error && <div className="err-box">{m.meta.error}</div>}
      {u && !streaming && (
        <div className="usage">
          <span>{fmtNum(u.tokensIn)} in</span>
          {u.cached ? <span>{fmtNum(u.cached)} cached</span> : null}
          <span>{fmtNum(u.tokensOut)} out</span>
          {!u.byok && !u.demo && <span>{u.credits < 0.1 ? u.credits.toFixed(2) : u.credits.toFixed(1)} credits</span>}
          {u.byok && <span>${u.costUsd.toFixed(4)}</span>}
          {secs && <span>{secs.toFixed(1)}s</span>}
        </div>
      )}
    </div>
  );
}
