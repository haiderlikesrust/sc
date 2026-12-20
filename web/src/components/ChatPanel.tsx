import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Square, Plus, History, ChevronDown, Bot, MessageCircleQuestion, ListTodo, Check, Trash2, AtSign, X, Play, ImagePlus } from 'lucide-react';
import { toast, updateSettings, useApp } from '../lib/store';
import { compactThread, contextTokens, sendMessage, stopAgent } from '../lib/agent';
import { deleteThread, selectThread, startThread } from '../lib/workspace';
import type { ChatMessage, Mode, ToolUI } from '../lib/types';
import { fmtNum, timeAgo } from '../lib/util';
import { imageFiles, imageToDataUrl, MAX_IMAGES } from '../lib/images';
import { AssistantMessage, UserMessage } from './Message';
import { ModelPicker } from './ModelPicker';
import { Logo, Popover } from './ui';

const MODES: { id: Mode; label: string; icon: any; desc: string }[] = [
  { id: 'agent', label: 'Agent', icon: Bot, desc: 'Plans, edits files and checks its work' },
  { id: 'ask', label: 'Ask', icon: MessageCircleQuestion, desc: 'Read-only answers about your code' },
  { id: 'plan', label: 'Plan', icon: ListTodo, desc: 'Investigates and writes a plan first' },
];

const SLASH = [
  { cmd: '/new', desc: 'Start a fresh chat' },
  { cmd: '/compact', desc: 'Summarize this chat to save tokens' },
  { cmd: '/init', desc: 'Write AGENTS.md describing this project' },
  { cmd: '/clear', desc: 'Same as /new' },
];

const SUGGESTIONS = [
  'Build a pomodoro timer with a soft, minimal UI',
  'Make a landing page for my Solana token with a live price ticker',
  'Explain how this project is structured',
  'Add a dark mode toggle that remembers the choice',
];

export function ChatPanel() {
  const project = useApp((s) => s.project!);
  const running = useApp((s) => s.running);
  const mode = useApp((s) => s.settings.mode);
  const model = useApp((s) => s.settings.model);
  const thread = project.threads.find((t) => t.id === project.activeThreadId) || project.threads[0];
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const results = useMemo(() => {
    const m = new Map<string, ToolUI>();
    for (const msg of thread.messages) if (msg.role === 'tool' && msg.tool_call_id && msg.meta?.ui) m.set(msg.tool_call_id, msg.meta.ui);
    return m;
  }, [thread.messages]);

  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [thread.messages, running]);

  const visible = thread.messages.filter((m) => m.role !== 'tool');
  const lastAi = [...visible].reverse().find((m) => m.role === 'assistant');
  const lastUser = [...visible].reverse().find((m) => m.role === 'user');
  const showPlanCta = !running && lastAi && lastUser?.meta?.mode === 'plan' && !lastAi.meta?.error && lastAi.content;

  return (
    <>
      <div className="panel-head">
        <Popover
          width={300}
          trigger={(_o, toggle) => (
            <button className="proj-btn grow" style={{ justifyContent: 'flex-start', minWidth: 0, height: 30, padding: '0 6px' }} onClick={toggle}>
              <span className="ellipsis" style={{ fontSize: 13 }}>
                {thread.title}
              </span>
              <ChevronDown size={13} color="var(--ink-3)" />
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="menu-label">Chats in this project</div>
              <div style={{ maxHeight: 300, overflow: 'auto' }}>
                {project.threads.map((t) => (
                  <div key={t.id} className="row" style={{ gap: 2 }}>
                    <button className={`menu-item${t.id === thread.id ? ' hl' : ''}`} onClick={() => (selectThread(t.id), close())}>
                      {t.id === thread.id ? <Check size={13} /> : <History size={13} color="var(--ink-3)" />}
                      <span className="ellipsis grow">{t.title}</span>
                      <span className="muted">{timeAgo(new Date(t.createdAt).toISOString())}</span>
                    </button>
                    <button className="icon-btn sm" title="Delete chat" onClick={() => deleteThread(t.id)}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </Popover>
        {thread.usage.credits > 0 && (
          <span className="pill" title={`${fmtNum(thread.usage.tokensIn)} in · ${fmtNum(thread.usage.tokensOut)} out`}>
            {thread.usage.credits.toFixed(1)} cr
          </span>
        )}
        <button className="icon-btn" title="New chat" onClick={startThread} disabled={running}>
          <Plus size={16} />
        </button>
      </div>

      <div
        className="chat-scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {visible.length === 0 ? (
          <EmptyChat />
        ) : (
          visible.map((m: ChatMessage) =>
            m.role === 'user' ? <UserMessage key={m.id} m={m} /> : <AssistantMessage key={m.id} m={m} results={results} running={running} last={m.id === lastAi?.id} />,
          )
        )}
        {showPlanCta && (
          <div className="plan-cta">
            <ListTodo size={15} />
            <span className="grow">Happy with the plan?</span>
            <button
              className="btn sm sun"
              onClick={() => {
                updateSettings({ mode: 'agent' });
                sendMessage('Implement the plan above. Keep the todo list updated as you go.', { mode: 'agent', model, mentions: [] });
              }}
            >
              <Play size={12} /> Build it
            </button>
          </div>
        )}
      </div>

      {thread.todos.length > 0 && (
        <div className="todos">
          <div className="row" style={{ marginBottom: 4 }}>
            <span className="panel-title grow">Plan</span>
            <span className="muted" style={{ fontSize: 11.5 }}>
              {thread.todos.filter((t) => t.status === 'done').length}/{thread.todos.length}
            </span>
          </div>
          {thread.todos.map((t, i) => (
            <div key={i} className={`todo ${t.status}`}>
              <span className="box">{t.status === 'done' && <Check size={10} strokeWidth={3} />}</span>
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      )}

      <Composer mode={mode} model={model} running={running} />
    </>
  );
}

function EmptyChat() {
  const model = useApp((s) => s.settings.model);
  const mode = useApp((s) => s.settings.mode);
  const demo = useApp((s) => s.config?.demo);
  return (
    <div className="chat-empty">
      <Logo size={38} text={false} />
      <h3>What are we building today?</h3>
      <p>{demo ? 'Demo mode — add an OpenRouter key on the server for real models.' : 'Describe it plainly. Auto picks the right model for each step.'}</p>
      <div className="suggests">
        {SUGGESTIONS.map((s) => (
          <button key={s} className="suggest" onClick={() => sendMessage(s, { mode: s.startsWith('Explain') ? 'ask' : mode, model, mentions: [] })}>
            <span style={{ color: 'var(--sun)' }}>☀︎</span>
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function ContextRing({ tokens }: { tokens: number }) {
  const max = 200_000;
  const pct = Math.min(1, tokens / max);
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <svg className="ctx-ring" viewBox="0 0 18 18" aria-label="context">
      <title>{`~${fmtNum(tokens)} tokens of context`}</title>
      <circle cx="9" cy="9" r={r} fill="none" stroke="var(--line)" strokeWidth="2.2" />
      <circle cx="9" cy="9" r={r} fill="none" stroke={pct > 0.7 ? 'var(--rose)' : 'var(--sun)'} strokeWidth="2.2" strokeDasharray={`${c * pct} ${c}`} strokeLinecap="round" transform="rotate(-90 9 9)" />
    </svg>
  );
}

function Composer({ mode, model, running }: { mode: Mode; model: string; running: boolean }) {
  const project = useApp((s) => s.project!);
  const [text, setText] = useState('');
  const [mentions, setMentions] = useState<string[]>([]);
  const [images, setImages] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [pop, setPop] = useState<null | { kind: 'at' | 'slash'; q: string; start: number }>(null);
  const [hl, setHl] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const thread = project.threads.find((t) => t.id === project.activeThreadId) || project.threads[0];
  const tokens = useMemo(() => contextTokens(thread, mode), [thread, mode]);
  const ModeIcon = MODES.find((m) => m.id === mode)!.icon;

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(220, el.scrollHeight) + 'px';
  }, [text]);

  const options = useMemo(() => {
    if (!pop) return [];
    if (pop.kind === 'slash') return SLASH.filter((s) => s.cmd.startsWith('/' + pop.q)).map((s) => ({ key: s.cmd, label: s.cmd, sub: s.desc }));
    const q = pop.q.toLowerCase();
    return Object.keys(project.files)
      .filter((p) => !p.endsWith('/.keep') && p.toLowerCase().includes(q))
      .sort((a, b) => a.length - b.length)
      .slice(0, 8)
      .map((p) => ({ key: p, label: p, sub: '' }));
  }, [pop, project.files]);

  const onInput = (v: string, caret: number) => {
    setText(v);
    const before = v.slice(0, caret);
    const at = before.match(/(?:^|\s)@([\w./-]*)$/);
    const sl = before.match(/^\/(\w*)$/);
    if (at) setPop({ kind: 'at', q: at[1], start: caret - at[1].length - 1 });
    else if (sl) setPop({ kind: 'slash', q: sl[1], start: 0 });
    else setPop(null);
    setHl(0);
  };

  const pick = (key: string) => {
    if (!pop) return;
    if (pop.kind === 'slash') {
      setPop(null);
      setText('');
      runSlash(key);
      return;
    }
    const caret = ta.current?.selectionStart ?? text.length;
    const next = text.slice(0, pop.start) + text.slice(caret);
    setText(next);
    if (!mentions.includes(key)) setMentions((m) => [...m, key]);
    setPop(null);
    requestAnimationFrame(() => ta.current?.focus());
  };

  const addImages = async (files: File[]) => {
    if (!files.length) return;
    const room = MAX_IMAGES - images.length;
    if (room <= 0) return toast(`Up to ${MAX_IMAGES} images per message`);
    if (files.length > room) toast(`Up to ${MAX_IMAGES} images per message — added the first ${room}`);
    const added: string[] = [];
    for (const f of files.slice(0, room)) {
      try {
        added.push(await imageToDataUrl(f));
      } catch (e: any) {
        toast(e?.message || 'Could not add that image', 'error');
      }
    }
    if (added.length) setImages((cur) => [...cur, ...added].slice(0, MAX_IMAGES));
    ta.current?.focus();
  };

  const runSlash = (cmd: string) => {
    if (cmd === '/new' || cmd === '/clear') startThread();
    else if (cmd === '/compact') compactThread();
    else if (cmd === '/init')
      sendMessage('Create or update AGENTS.md at the project root: a concise guide for future agents covering what this project is, its structure, how the preview runs, conventions and gotchas. Keep it under 60 lines.', { mode: 'agent', model, mentions: [] });
  };

  const submit = () => {
    const t = text.trim();
    if ((!t && !images.length) || running) return;
    if (/^\/\w+$/.test(t) && SLASH.some((s) => s.cmd === t)) {
      setText('');
      return runSlash(t);
    }
    sendMessage(t, { mode, model, mentions, images });
    setText('');
    setMentions([]);
    setImages([]);
  };

  return (
    <div className="composer-wrap">
      {pop && options.length > 0 && (
        <div className="menu mention-pop">
          <div className="menu-label">{pop.kind === 'at' ? 'Attach a file' : 'Commands'}</div>
          {options.map((o, i) => (
            <button key={o.key} className={`menu-item${i === hl ? ' hl' : ''}`} onMouseDown={(e) => (e.preventDefault(), pick(o.key))}>
              <span className={pop.kind === 'at' ? 'mono' : ''} style={{ fontSize: 12.5 }}>
                {o.label}
              </span>
              {o.sub && <span className="muted">{o.sub}</span>}
            </button>
          ))}
        </div>
      )}
      <div
        className={`composer${dragging ? ' dropping' : ''}`}
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes('Files')) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
        onDrop={(e) => {
          const files = imageFiles(e.dataTransfer);
          setDragging(false);
          if (!files.length) return;
          e.preventDefault();
          addImages(files);
        }}
      >
        {images.length > 0 && (
          <div className="attach-row">
            {images.map((src, i) => (
              <span key={i} className="attach-img">
                <img src={src} alt={`Attached image ${i + 1}`} />
                <button className="icon-btn sm" title="Remove image" onClick={() => setImages((x) => x.filter((_, j) => j !== i))}>
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        {mentions.length > 0 && (
          <div className="attach-row">
            {mentions.map((m) => (
              <span key={m} className="attach">
                @{m}
                <button className="icon-btn sm" style={{ width: 16, height: 16 }} onClick={() => setMentions((x) => x.filter((y) => y !== m))}>
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={ta}
          rows={1}
          value={text}
          placeholder={mode === 'ask' ? 'Ask anything about your code…' : mode === 'plan' ? 'Describe what to plan…' : 'Build, fix or change anything…  @ to attach files, / for commands'}
          onChange={(e) => onInput(e.target.value, e.target.selectionStart)}
          onPaste={(e) => {
            const files = imageFiles(e.clipboardData);
            if (!files.length) return;
            // A copied screenshot is only an image; copied web content may also carry text — keep that.
            if (!e.clipboardData.getData('text/plain')) e.preventDefault();
            addImages(files);
          }}
          onKeyDown={(e) => {
            if (pop && options.length) {
              if (e.key === 'ArrowDown') return e.preventDefault(), setHl((h) => (h + 1) % options.length);
              if (e.key === 'ArrowUp') return e.preventDefault(), setHl((h) => (h - 1 + options.length) % options.length);
              if (e.key === 'Enter' || e.key === 'Tab') return e.preventDefault(), pick(options[hl].key);
              if (e.key === 'Escape') return setPop(null);
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-bar">
          <Popover
            up
            width={260}
            trigger={(_o, toggle) => (
              <button className="chip-btn" onClick={toggle} title="Mode">
                <ModeIcon size={13} /> {MODES.find((m) => m.id === mode)!.label}
                <ChevronDown size={12} color="var(--ink-3)" />
              </button>
            )}
          >
            {(close) => (
              <>
                {MODES.map((m) => (
                  <button key={m.id} className={`menu-item${m.id === mode ? ' hl' : ''}`} onClick={() => (updateSettings({ mode: m.id }), close())}>
                    <m.icon size={14} />
                    <div className="grow">
                      <div style={{ fontWeight: 500 }}>{m.label}</div>
                      <div className="muted" style={{ fontSize: 11.5, marginLeft: 0 }}>
                        {m.desc}
                      </div>
                    </div>
                  </button>
                ))}
              </>
            )}
          </Popover>
          <ModelPicker />
          <button
            className="chip-btn"
            title="Attach file (@)"
            onClick={() => {
              setText((t) => (t && !t.endsWith(' ') ? t + ' @' : t + '@'));
              setPop({ kind: 'at', q: '', start: text.length + (text && !text.endsWith(' ') ? 1 : 0) });
              ta.current?.focus();
            }}
          >
            <AtSign size={13} />
          </button>
          <button className="chip-btn" title="Add an image (or paste / drop one)" onClick={() => fileInput.current?.click()} disabled={images.length >= MAX_IMAGES}>
            <ImagePlus size={13} />
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={(e) => {
              addImages(Array.from(e.target.files || []));
              e.target.value = '';
            }}
          />
          <div className="grow" />
          <span title={`~${fmtNum(tokens)} tokens of context — /compact to shrink`} onClick={() => tokens > 4000 && compactThread()} style={{ cursor: 'pointer', display: 'inline-flex' }}>
            <ContextRing tokens={tokens} />
          </span>
          {running ? (
            <button className="send-btn stop" onClick={() => (stopAgent(), toast('Stopped'))} title="Stop">
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button className="send-btn" onClick={submit} disabled={!text.trim() && !images.length} title="Send (Enter)">
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

