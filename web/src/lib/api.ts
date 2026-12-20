import { app, toast } from './store';
import type { AppConfig, Me, ModelsResp, RouteInfo, ToolCall, Treasury, UsageInfo } from './types';

async function getJSON<T>(url: string): Promise<T> {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.json();
}

export async function loadConfig() {
  const [config, models] = await Promise.all([getJSON<AppConfig>('/api/config'), getJSON<ModelsResp>('/api/models')]);
  app.set({ config, models });
  return config;
}

export async function loadAllModels() {
  const m = await getJSON<ModelsResp>('/api/models?all=1');
  app.set({ models: m });
  return m;
}

export async function refreshMe() {
  try {
    const me = await getJSON<Me>('/api/me');
    app.set({ me });
    return me;
  } catch {
    return null;
  }
}

export async function refreshTreasury() {
  try {
    const t = await getJSON<Treasury>('/api/treasury');
    app.set({ treasury: t });
    return t;
  } catch {
    return null;
  }
}

export async function postJSON<T = any>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}

// ── streaming chat ───────────────────────────────────────────
export interface ChatRequest {
  messages: unknown[];
  tools?: unknown[];
  model: string;
  mode: string;
  hints?: Record<string, unknown>;
}

export interface StreamHandlers {
  onRoute?: (r: RouteInfo) => void;
  onText?: (delta: string) => void;
  onReasoning?: (delta: string) => void;
  onToolCalls?: (calls: ToolCall[]) => void;
  onUsage?: (u: UsageInfo) => void;
}

export interface StreamResult {
  text: string;
  reasoning: string;
  reasoningDetails: any[];
  toolCalls: ToolCall[];
  usage: UsageInfo | null;
  route: RouteInfo | null;
  error: string | null;
  finishReason: string | null;
}

function mergeReasoningDetails(acc: any[], deltas: any[]) {
  for (const d of deltas) {
    const idx = typeof d.index === 'number' ? d.index : acc.length;
    const cur = acc[idx];
    if (!cur) {
      acc[idx] = { ...d };
      continue;
    }
    for (const k of ['text', 'summary', 'data']) if (typeof d[k] === 'string') cur[k] = (cur[k] || '') + d[k];
    for (const k of Object.keys(d)) if (!['text', 'summary', 'data'].includes(k) && d[k] != null) cur[k] = d[k];
  }
}

export async function streamChat(req: ChatRequest, h: StreamHandlers, signal?: AbortSignal): Promise<StreamResult> {
  const out: StreamResult = { text: '', reasoning: '', reasoningDetails: [], toolCalls: [], usage: null, route: null, error: null, finishReason: null };
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = app.get().settings.byokKey.trim();
  if (key) headers['x-openrouter-key'] = key;

  let r: Response;
  try {
    r = await fetch('/api/chat', { method: 'POST', credentials: 'same-origin', headers, body: JSON.stringify(req), signal });
  } catch (e: any) {
    out.error = e?.name === 'AbortError' ? 'Stopped' : `Network error: ${e?.message || e}`;
    return out;
  }
  if (!r.ok || !r.body) {
    const j = await r.json().catch(() => ({}));
    out.error = j.error || `Request failed (${r.status})`;
    if (r.status === 402) {
      if (j.credits) app.set({ me: j.credits });
      app.set({ modal: 'credits' });
    }
    return out;
  }

  const calls: ToolCall[] = [];
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let j: any;
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (j.solcode) {
          const s = j.solcode;
          if (s.type === 'route') {
            out.route = s;
            h.onRoute?.(s);
          } else if (s.type === 'usage') {
            out.usage = s;
            h.onUsage?.(s);
          } else if (s.type === 'error') out.error = s.message;
          continue;
        }
        if (j.error) {
          out.error = j.error.message || String(j.error);
          continue;
        }
        const ch = j.choices?.[0];
        if (!ch) continue;
        if (ch.finish_reason) out.finishReason = ch.finish_reason;
        const d = ch.delta || {};
        if (d.content) {
          out.text += d.content;
          h.onText?.(d.content);
        }
        if (d.reasoning) {
          out.reasoning += d.reasoning;
          h.onReasoning?.(d.reasoning);
        }
        if (Array.isArray(d.reasoning_details)) mergeReasoningDetails(out.reasoningDetails, d.reasoning_details);
        if (Array.isArray(d.tool_calls)) {
          for (const tc of d.tool_calls) {
            // Some providers omit `index`: match by id, else continue the last call (or start the first).
            let idx = typeof tc.index === 'number' ? tc.index : -1;
            if (idx < 0) {
              const byId = tc.id ? calls.findIndex((c) => c?.id === tc.id) : -1;
              idx = byId >= 0 ? byId : tc.id || !calls.length ? calls.length : calls.length - 1;
            }
            const cur = (calls[idx] ||= { id: '', type: 'function', function: { name: '', arguments: '' } });
            if (tc.id) cur.id = tc.id;
            // …and some resend the full name in every chunk; only append genuinely new pieces.
            const nm = tc.function?.name;
            if (nm && cur.function.name !== nm) cur.function.name += nm;
            if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
          }
          h.onToolCalls?.(calls.filter(Boolean).map((c) => ({ ...c, function: { ...c.function } })));
        }
      }
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') out.error = 'Stopped';
    else out.error = `Stream interrupted: ${e?.message || e}`;
  }
  out.toolCalls = calls.filter((c) => c && c.function.name).map((c, n) => ({ ...c, id: c.id || `call_${Date.now().toString(36)}_${n}` }));
  out.reasoningDetails = out.reasoningDetails.filter(Boolean);
  if (out.error && out.error !== 'Stopped' && !out.text && !out.toolCalls.length) toast(out.error, 'error', 5000);
  return out;
}
