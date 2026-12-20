// The agent loop: context building (token-lean), streaming, tool execution, compaction.
import { refreshMe, streamChat } from './api';
import { refreshPreview } from './preview';
import { app, toast } from './store';
import { runTool, toolsFor } from './tools';
import type { ChatMessage, Mode, Thread } from './types';
import { estimateTokens, isBinary, uid } from './util';
import { files, mutate, mutateThread, project, saveCheckpoint, thread } from './workspace';

const MAX_STEPS = 40;
const COMPACT_AT_TOKENS = 70_000;
const IMAGE_TOKENS = 1600; // what a ~1568px image costs a vision model, roughly
const KEEP_IMAGE_TURNS = 2; // send images from the last 2 messages that have them; older ones become a note
let controller: AbortController | null = null;

// ── prompts ─────────────────────────────────────────────────
function systemPrompt(mode: Mode) {
  const brand = app.get().config?.brand.name || 'Solcode';
  const f = files();
  const rulesFile = ['AGENTS.md', 'CLAUDE.md', '.cursorrules'].find((k) => f[k]);
  const rules = rulesFile ? f[rulesFile].slice(0, 4000) : '';
  const custom = app.get().settings.instructions.trim().slice(0, 2000);
  const modeText = {
    agent: 'Mode: AGENT. Make the requested changes with tools, verify, then summarize.',
    ask: 'Mode: ASK. Answer questions about the project. You are read-only: do not attempt to modify files. Quote only the few lines that matter.',
    plan: 'Mode: PLAN. Investigate read-only, then reply with a concise numbered implementation plan (files to touch, approach, risks) and mirror the steps with update_todos. Do not modify files.',
  }[mode];
  return `You are ${brand}, a senior software engineer pair-programming inside a browser IDE. The user's project lives in a virtual workspace that you can only change through tools.

How to work
- Locate before you read: grep / list_files, then read_file with line ranges for big files.
- Edit surgically with edit_file (exact find → replace, with enough context to be unique). Use write_file for new files or small full rewrites.
- Batch independent tool calls in one step.
- For web projects, call check_preview after changes and fix any errors it reports.
- For work with 3+ steps, keep update_todos current.
- Never paste whole files into chat — the user sees your edits as diffs.
- End with a short summary (1–4 bullets). No preamble, no filler.

Preview runtime
- index.html at the root is served in an iframe. Native ES modules; .ts/.tsx/.jsx are transpiled on the fly (React automatic JSX runtime).
- Bare imports ("react", "three", "zod", …) resolve from the esm.sh CDN automatically. CSS, JSON and images can be imported from JS.
- There is no Node.js, npm, bundler or terminal. Don't rely on node_modules, package scripts or build steps.
- Use "/src/main.tsx"-style root paths or relative paths.

${modeText}${rules ? `\n\nProject rules (${rulesFile}):\n${rules}` : ''}${custom ? `\n\nUser preferences:\n${custom}` : ''}`;
}

function workspaceSnapshot() {
  const p = project();
  const entries = Object.entries(p.files).sort(([a], [b]) => a.localeCompare(b));
  const shown = entries.slice(0, 120).map(([k, v]) => `${k}${isBinary(v) ? ' (binary)' : ` (${v === '' ? 0 : v.split('\n').length})`}`);
  const more = entries.length > 120 ? `\n… ${entries.length - 120} more (use list_files)` : '';
  const active = p.activeFile ? `\nOpen in editor: ${p.activeFile}` : '';
  return `<workspace files="${entries.length}">\n${shown.join('\n') || '(empty)'}${more}${active}\n</workspace>`;
}

function mentionBlock(paths: string[]) {
  const f = files();
  const parts: string[] = [];
  let budget = 40_000;
  for (const p of paths) {
    const c = f[p];
    if (c === undefined || isBinary(c)) continue;
    const body = c.length > budget ? c.slice(0, budget) + '\n…[truncated]' : c;
    budget -= body.length;
    parts.push(`<file path="${p}">\n${body}\n</file>`);
    if (budget <= 0) break;
  }
  return parts.join('\n');
}

// ── context (token-lean) ────────────────────────────────────
export function buildContext(t: Thread, mode: Mode, opts: { stripImages?: boolean } = {}) {
  let msgs = t.messages;
  const sIdx = msgs.map((m) => !!m.meta?.summary).lastIndexOf(true);
  if (sIdx > 0) msgs = msgs.slice(sIdx);
  const lastUser = msgs.map((m) => m.role).lastIndexOf('user');
  const userTurns = msgs.reduce<number[]>((a, m, i) => (m.role === 'user' ? [...a, i] : a), []);
  const recentFrom = userTurns.length >= 2 ? userTurns[userTurns.length - 2] : 0; // keep last 2 turns verbatim

  const out: any[] = [{ role: 'system', content: systemPrompt(mode) }];
  const answered = new Set(msgs.filter((m) => m.role === 'tool').map((m) => m.tool_call_id));
  const withImages = msgs.filter((m) => m.role === 'user' && m.meta?.images?.length).slice(-KEEP_IMAGE_TURNS);

  msgs.forEach((m, i) => {
    const old = i < recentFrom;
    if (m.role === 'user') {
      const imgs = m.meta?.images || [];
      if (!imgs.length) out.push({ role: 'user', content: m.content });
      else if (!withImages.includes(m)) out.push({ role: 'user', content: `${m.content}\n\n[${imgs.length} image${imgs.length > 1 ? 's were' : ' was'} attached here earlier — no longer shown]` });
      else
        out.push({
          role: 'user',
          content: [{ type: 'text', text: m.content }, ...imgs.map((url) => ({ type: 'image_url', image_url: { url: opts.stripImages ? '' : url } }))],
        });
    } else if (m.role === 'assistant') {
      if (!m.content && !m.tool_calls?.length) return;
      const calls = m.tool_calls?.map((c) => (old ? { ...c, function: { ...c.function, arguments: shrinkArgs(c.function.name, c.function.arguments) } } : c));
      const msg: any = { role: 'assistant', content: m.content || null };
      if (calls?.length) msg.tool_calls = calls;
      if (i > lastUser && m.reasoning_details?.length) msg.reasoning_details = m.reasoning_details;
      out.push(msg);
      // Close any tool calls that never got a result (stopped mid-run).
      for (const c of m.tool_calls || []) if (!answered.has(c.id)) out.push({ role: 'tool', tool_call_id: c.id, content: '[cancelled by user]' });
    } else if (m.role === 'tool') {
      let content = m.content;
      if (old && content.length > 900) content = `${content.slice(0, 450)}\n…[${content.length - 450} chars elided from an earlier step — re-read if needed]`;
      out.push({ role: 'tool', tool_call_id: m.tool_call_id, content });
    }
  });
  return out;
}

function shrinkArgs(name: string, raw: string) {
  if (raw.length < 600) return raw;
  try {
    const a = JSON.parse(raw);
    if (name === 'write_file') return JSON.stringify({ path: a.path, content: `[${String(a.content || '').split('\n').length} lines written — omitted]` });
    if (name === 'edit_file')
      return JSON.stringify({ path: a.path, edits: (a.edits || []).map((e: any) => ({ find: clip(e.find), replace: clip(e.replace) })) });
    if (name === 'run_js') return JSON.stringify({ code: clip(a.code, 300) });
  } catch {}
  return raw.slice(0, 600);
}
const clip = (s: string, n = 200) => (s && s.length > n ? s.slice(0, n) + '…' : s);

export function contextTokens(t: Thread | null, mode: Mode) {
  if (!t) return 0;
  const ctx = buildContext(t, mode, { stripImages: true });
  const images = ctx.reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((p: any) => p.type === 'image_url').length : 0), 0);
  return estimateTokens(JSON.stringify(ctx)) + images * IMAGE_TOKENS + 900; // + tool schemas
}

// ── run ─────────────────────────────────────────────────────
export function stopAgent() {
  controller?.abort();
}

export async function sendMessage(text: string, opts: { mode: Mode; model: string; mentions: string[]; images?: string[] }) {
  if (app.get().running) return;
  const t0 = thread();
  if (!t0) return;

  if (contextTokens(t0, opts.mode) > COMPACT_AT_TOKENS) await compactThread();

  const checkpoint = await saveCheckpoint();
  const mentions = opts.mentions.filter((p) => p in files());
  const images = (opts.images || []).slice(0, 4);
  const ask = text || (images.length ? 'See the attached image.' : '');
  const content = `${workspaceSnapshot()}\n\n${mentions.length ? mentionBlock(mentions) + '\n\n' : ''}${ask}`;
  const user: ChatMessage = { id: uid(), role: 'user', content, meta: { display: text, mentions, images: images.length ? images : undefined, checkpoint, mode: opts.mode } };
  mutateThread((t) => ({
    ...t,
    title: t.messages.length ? t.title : text.replace(/\s+/g, ' ').slice(0, 60) || (images.length ? 'Image' : 'New chat'),
    messages: [...t.messages, user],
  }));
  mutate((p) => ({ ...p, changed: [] }), { touch: false });
  await runLoop(opts.mode, opts.model);
}

async function runLoop(mode: Mode, model: string) {
  const projectId = project().id;
  const threadId = project().activeThreadId;
  const ac = new AbortController();
  controller = ac;
  const signal = ac.signal;
  // The run belongs to this project + chat. If the user opens another project or deletes the chat
  // mid-run, stop: otherwise tool calls would write files into whatever project is open now.
  const here = () => {
    const p = app.get().project;
    return p?.id === projectId && p.threads.some((x) => x.id === threadId);
  };
  let left = false;
  const unsub = app.subscribe(() => {
    if (!left && !here()) {
      left = true;
      ac.abort();
    }
  });
  app.set({ running: true });
  let toolErrors = 0;
  let turnTier: string | undefined;
  let wrote = false;

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const t = here() ? project().threads.find((x) => x.id === threadId) : undefined;
      if (!t) break;
      const ctx = buildContext(t, mode);
      const aid = uid();
      const assistant: ChatMessage = { id: aid, role: 'assistant', content: '', meta: { streaming: true, startedAt: Date.now(), mode } };
      mutateThread((x) => ({ ...x, messages: [...x.messages, assistant] }), threadId);

      let pending = false;
      let closed = false; // set once the final message is written; late frames must not overwrite it
      let live: Partial<ChatMessage> = {};
      const patch = (p: Partial<ChatMessage>) => {
        live = { ...live, ...p };
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          if (closed) return;
          const snap = live;
          mutateThread((x) => ({ ...x, messages: x.messages.map((m) => (m.id === aid ? { ...m, ...snap, meta: { ...m.meta, ...snap.meta } } : m)) }), threadId);
        });
      };

      let text = '';
      let reasoning = '';
      const res = await streamChat(
        { messages: ctx, tools: toolsFor(mode), model, mode, hints: { step, toolErrors, turnTier, fileCount: Object.keys(files()).length } },
        {
          onRoute: (r) => {
            if (r.tier !== 'manual') turnTier = r.tier;
            patch({ meta: { route: r } });
          },
          onText: (d) => {
            text += d;
            patch({ content: text });
          },
          onReasoning: (d) => {
            reasoning += d;
            patch({ reasoning });
          },
          onToolCalls: (calls) => patch({ tool_calls: calls }),
        },
        signal,
      );

      const final: ChatMessage = {
        ...assistant,
        content: res.text,
        reasoning: res.reasoning || undefined,
        reasoning_details: res.reasoningDetails.length ? res.reasoningDetails : undefined,
        tool_calls: res.toolCalls.length ? res.toolCalls : undefined,
        meta: { ...assistant.meta, streaming: false, finishedAt: Date.now(), route: res.route || undefined, usage: res.usage || undefined, error: res.error && res.error !== 'Stopped' ? res.error : undefined },
      };
      // No waiting on requestAnimationFrame here: it never fires in a background tab, which froze
      // the agent whenever the user switched tabs.
      closed = true;
      mutateThread(
        (x) => ({
          ...x,
          messages: x.messages.map((m) => (m.id === aid ? final : m)),
          usage: res.usage
            ? { credits: x.usage.credits + (res.usage.credits || 0), costUsd: x.usage.costUsd + (res.usage.costUsd || 0), tokensIn: x.usage.tokensIn + res.usage.tokensIn, tokensOut: x.usage.tokensOut + res.usage.tokensOut }
            : x.usage,
        }),
        threadId,
      );
      if (res.usage?.remainingCredits != null) {
        const me = app.get().me;
        if (me) app.set({ me: { ...me, remainingCredits: res.usage.remainingCredits, usedCredits: me.limitCredits - res.usage.remainingCredits } });
      }

      if (res.error || signal.aborted || !res.toolCalls.length) break;

      for (const call of res.toolCalls) {
        if (signal.aborted || !here()) break;
        const r = await runTool(call.function.name, call.function.arguments, mode);
        if (['write_file', 'edit_file', 'delete_path', 'move_path'].includes(call.function.name) && r.ui.ok) wrote = true;
        toolErrors = r.ui.ok ? 0 : toolErrors + 1;
        const tm: ChatMessage = { id: uid(), role: 'tool', tool_call_id: call.id, name: call.function.name, content: r.content, meta: { ui: r.ui } };
        mutateThread((x) => ({ ...x, messages: [...x.messages, tm] }), threadId);
      }
      if (signal.aborted) break;
      if (step === MAX_STEPS - 1) toast(`Paused after ${MAX_STEPS} steps — say “continue” to keep going`);
    }
  } finally {
    unsub();
    if (left) toast('Agent stopped — you switched project or deleted its chat');
    app.set({ running: false });
    if (controller === ac) controller = null;
    if (wrote && app.get().settings.autoPreview) refreshPreview().catch(() => {});
    refreshMe();
  }
}

// ── compaction ──────────────────────────────────────────────
export async function compactThread() {
  if (app.get().running) return toast('Wait for the agent to finish, then compact');
  const t = thread();
  if (!t || t.messages.length < 4) return toast('Nothing to compact yet');
  const transcript = t.messages
    .filter((m) => !m.meta?.summary || true)
    .map((m) => {
      if (m.role === 'user') return `USER: ${m.meta?.display ?? m.content}${m.meta?.images?.length ? ` [${m.meta.images.length} image(s) attached]` : ''}`;
      if (m.role === 'assistant') return `ASSISTANT: ${m.content}${m.tool_calls?.length ? ` [tools: ${m.tool_calls.map((c) => c.function.name + ' ' + clip(c.function.arguments, 120)).join('; ')}]` : ''}`;
      return `TOOL ${m.name}: ${clip(m.content, 300)}`;
    })
    .join('\n')
    .slice(-60_000);
  toast('Compacting conversation…');
  const res = await streamChat(
    {
      model: 'auto',
      mode: 'compact',
      messages: [
        { role: 'system', content: 'Summarize this coding session so work can continue in a fresh context. Include: the goal, decisions made, files created/changed and their purpose, current state, and open issues or next steps. Be dense and factual, under 250 words.' },
        { role: 'user', content: transcript },
      ],
    },
    {},
  );
  if (res.error || !res.text) return toast('Compaction failed: ' + (res.error || 'empty'), 'error');
  const summary: ChatMessage = { id: uid(), role: 'user', content: `[Summary of the earlier conversation]\n${res.text}`, meta: { summary: true, display: res.text } };
  const ack: ChatMessage = { id: uid(), role: 'assistant', content: 'Got it — continuing from the summary.', meta: {} };
  mutateThread((x) => ({ ...x, messages: [...x.messages, summary, ack] }));
  toast('Conversation compacted ☀︎');
}

// ── inline edit (Ctrl/Cmd+K) ───────────────────────────────
export async function inlineEdit(path: string, full: string, selStart: number, selEnd: number, instruction: string, model: string) {
  const sel = full.slice(selStart, selEnd);
  const before = full.slice(0, selStart).split('\n').slice(-60).join('\n');
  const after = full.slice(selEnd).split('\n').slice(0, 40).join('\n');
  const res = await streamChat(
    {
      model,
      mode: 'inline',
      messages: [
        { role: 'system', content: 'You edit code in place. Reply with ONLY the replacement for the <selection> — no markdown fences, no commentary. Keep the surrounding indentation and style. If the selection is empty, reply with the code to insert at the cursor.' },
        { role: 'user', content: `File: ${path}\n<before>\n${before}\n</before>\n<selection>\n${sel}\n</selection>\n<after>\n${after}\n</after>\n\nInstruction: ${instruction}` },
      ],
    },
    {},
  );
  if (res.error) throw new Error(res.error);
  let out = res.text;
  const fence = out.match(/^\s*```[\w-]*\n([\s\S]*?)\n```\s*$/);
  if (fence) out = fence[1];
  refreshMe();
  return { text: out, route: res.route };
}
