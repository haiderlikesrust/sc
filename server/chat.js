// /api/chat — streaming OpenRouter proxy with Solcode Auto routing, prompt caching and metering.
import { config } from './config.js';
import { identify, clientIp } from './auth.js';
import { gate, charge, status, toCredits } from './credits.js';
import { route } from './router.js';
import { isKnownModel, estimateCost } from './catalog.js';
import { mockStream } from './mock.js';

const MODES = new Set(['agent', 'ask', 'plan', 'inline', 'compact']);
const ROLES = new Set(['system', 'user', 'assistant', 'tool']);
const hits = new Map(); // ip -> [timestamps]

function rateLimited(ip, perMinute = 40) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > perMinute;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k);
}, 120_000).unref();

const sse = (res, obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

/** Anthropic / Gemini need explicit cache breakpoints: system prompt + latest user message. */
function withCacheBreakpoints(messages, model) {
  if (!/^(anthropic|google)\//.test(model)) return messages;
  const out = messages.map((m) => ({ ...m }));
  const mark = (m) => {
    if (typeof m.content === 'string' && m.content.length > 0) {
      m.content = [{ type: 'text', text: m.content, cache_control: { type: 'ephemeral' } }];
    } else if (Array.isArray(m.content) && m.content.length) {
      const parts = m.content.map((p) => ({ ...p }));
      const lastText = [...parts].reverse().find((p) => p.type === 'text');
      if (lastText) lastText.cache_control = { type: 'ephemeral' };
      m.content = parts;
    }
  };
  const sys = out.find((m) => m.role === 'system');
  if (sys) mark(sys);
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].role === 'user') {
      mark(out[i]);
      break;
    }
  }
  return out;
}

function sanitize(body) {
  const messages = Array.isArray(body.messages) ? body.messages.slice(-400) : [];
  for (const m of messages) {
    if (!m || !ROLES.has(m.role)) throw new Error('Invalid message role');
  }
  if (!messages.length) throw new Error('No messages');
  const tools = Array.isArray(body.tools) ? body.tools.slice(0, 32) : undefined;
  const mode = MODES.has(body.mode) ? body.mode : 'agent';
  return { messages, tools, mode, model: String(body.model || 'auto'), hints: body.hints || {} };
}

export function mountChat(app) {
  app.post('/api/chat', async (req, res) => {
    try {
      await handleChat(req, res);
    } catch (e) {
      console.error('[chat]', e);
      if (!res.headersSent) res.status(500).json({ error: 'Something went wrong — please retry.' });
      else if (!res.writableEnded) {
        sse(res, { solcode: { type: 'error', message: 'Something went wrong — please retry.' } });
        res.end('data: [DONE]\n\n');
      }
    }
  });
}

async function handleChat(req, res) {
  {
    const ip = clientIp(req);
    if (rateLimited(ip)) return res.status(429).json({ error: 'Slow down a little — too many requests this minute.' });

    let input;
    try {
      input = sanitize(req.body || {});
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }

    const who = identify(req);
    const userKey = String(req.headers['x-openrouter-key'] || '').trim();
    const byok = userKey.startsWith('sk-or-');
    const key = byok ? userKey : config.openrouter.key;

    if (!byok && key) {
      const blocked = await gate(who);
      if (blocked) return res.status(402).json({ error: blocked.reason, credits: blocked.status });
    }

    // Routing
    let decision;
    if (input.model === 'auto') {
      decision = route(input);
    } else {
      if (!isKnownModel(input.model)) return res.status(400).json({ error: `Unknown model: ${input.model}` });
      decision = { tier: 'manual', tierLabel: 'Manual', model: input.model, fallbacks: [], maxTokens: 16000, effort: input.mode === 'inline' ? 'low' : 'medium', reason: 'chosen by you' };
    }
    if (input.mode === 'inline') decision.maxTokens = Math.min(decision.maxTokens, 8000);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    sse(res, { solcode: { type: 'route', ...decision, byok, demo: !key } });

    // Demo mode: no platform key and no user key.
    if (!key) {
      await mockStream(res, input);
      sse(res, { solcode: { type: 'usage', costUsd: 0, credits: 0, demo: true } });
      res.write('data: [DONE]\n\n');
      return res.end();
    }

    const ac = new AbortController();
    let finished = false;
    res.on('close', () => {
      if (!finished) ac.abort();
    });

    const payload = {
      model: decision.model,
      models: decision.fallbacks.length ? [decision.model, ...decision.fallbacks] : undefined,
      messages: withCacheBreakpoints(input.messages, decision.model),
      tools: input.tools?.length ? input.tools : undefined,
      tool_choice: input.tools?.length ? 'auto' : undefined,
      stream: true,
      max_tokens: decision.maxTokens,
      reasoning: { effort: decision.effort },
      usage: { include: true },
    };

    let usage = null;
    let servedModel = decision.model;
    let outChars = 0;
    let streamed = false; // did a model actually start answering? (no charge for failed connects)
    const inChars = JSON.stringify(input.messages).length;

    try {
      const upstream = await fetch(`${config.openrouter.base}/chat/completions`, {
        method: 'POST',
        signal: ac.signal,
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': config.publicUrl,
          'X-Title': config.brand.name,
        },
        body: JSON.stringify(payload),
      });

      if (!upstream.ok || !upstream.body) {
        let msg = `Model provider error (${upstream.status})`;
        try {
          const j = await upstream.json();
          msg = j?.error?.message || msg;
        } catch {}
        sse(res, { solcode: { type: 'error', message: msg, status: upstream.status } });
        finished = true;
        res.write('data: [DONE]\n\n');
        return res.end();
      }

      streamed = true;
      const reader = upstream.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trimEnd();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue; // drop keep-alive comments
          const data = line.slice(5).trim();
          if (data === '[DONE]') continue;
          try {
            const j = JSON.parse(data);
            if (j.usage) usage = j.usage;
            if (j.model) servedModel = j.model;
            const d = j.choices?.[0]?.delta;
            if (d) outChars += (d.content?.length || 0) + (d.reasoning?.length || 0) + JSON.stringify(d.tool_calls || '').length;
          } catch {}
          res.write(`data: ${data}\n\n`);
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') sse(res, { solcode: { type: 'error', message: `Stream failed: ${e.message}` } });
    }

    // Metering
    const tokensIn = usage?.prompt_tokens ?? Math.round(inChars / 3.6);
    const tokensOut = usage?.completion_tokens ?? Math.round(outChars / 3.6);
    const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
    const rawCost = typeof usage?.cost === 'number' ? usage.cost : estimateCost(servedModel, tokensIn, tokensOut, cached);
    let charged = 0;
    if (!byok && (streamed || usage)) charged = charge(who, rawCost, { model: servedModel, tokensIn, tokensOut, cached });

    finished = true;
    if (!res.writableEnded) {
      const s = byok ? null : await status(who).catch(() => null);
      sse(res, {
        solcode: {
          type: 'usage',
          model: servedModel,
          tokensIn,
          tokensOut,
          cached,
          reasoningTokens: usage?.completion_tokens_details?.reasoning_tokens ?? 0,
          costUsd: byok ? rawCost : charged,
          credits: byok ? 0 : toCredits(charged),
          remainingCredits: s?.remainingCredits ?? null,
          byok,
        },
      });
      res.write('data: [DONE]\n\n');
      res.end();
    }
  }
}
