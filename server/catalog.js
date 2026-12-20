// Curated flagship lineup + live OpenRouter metadata (pricing, context, availability).
// Edit FLAGSHIPS / AUTO_TIERS to change the lineup. IDs are OpenRouter model slugs.
import { config } from './config.js';

export const FLAGSHIPS = [
  // Anthropic
  { id: 'anthropic/claude-fable-5.2', name: 'Claude Fable 5.2', provider: 'Anthropic', badge: 'Frontier', blurb: 'Most capable Claude for the hardest engineering work.' },
  { id: 'anthropic/claude-opus-5.5', name: 'Claude Opus 5.5', provider: 'Anthropic', badge: 'Agentic', blurb: 'Long-horizon, multi-file changes in large codebases.' },
  { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', provider: 'Anthropic', badge: 'Balanced', blurb: 'Everyday features and bug fixes. Fast and precise.' },
  { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5', provider: 'Anthropic', badge: 'Fast', blurb: 'Small, quick and very cheap. Great for edits.' },
  // OpenAI
  { id: 'openai/gpt-6.3-astra', name: 'GPT-6.3 Astra', provider: 'OpenAI', badge: 'Frontier', blurb: 'OpenAI flagship for agentic coding and frontend.' },
  { id: 'openai/gpt-6.2-sol', name: 'GPT-6.2 Sol', provider: 'OpenAI', badge: 'Balanced', blurb: 'Efficient, versatile everyday model.' },
  { id: 'openai/gpt-6.1-terra', name: 'GPT-6.1 Terra', provider: 'OpenAI', badge: 'Value', blurb: 'Mid-tier agentic + coding, strong on screenshots.' },
  { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', provider: 'OpenAI', badge: 'Fast', blurb: 'Low-latency, high-volume work.' },
  // Google
  { id: 'google/gemini-4-argon', name: 'Gemini 4 Argon', provider: 'Google', badge: 'Reasoning', blurb: 'Flagship reasoning for complex software engineering.' },
  { id: 'google/gemini-4-carbon', name: 'Gemini 4 Carbon', provider: 'Google', badge: 'Frontier', blurb: 'Frontier coding, agentic and reasoning model.' },
  { id: 'google/gemini-4-neon', name: 'Gemini 4 Neon', provider: 'Google', badge: 'Coding', blurb: 'Fast mid-priced model built for repo coding.' },
  { id: 'google/gemini-helium', name: 'Gemini Helium', provider: 'Google', badge: 'New', blurb: 'High-efficiency workhorse, 1M context.' },
  // Others
  { id: 'x-ai/grok-4.7', name: 'Grok 4.7', provider: 'xAI', badge: 'Agentic', blurb: 'Long-running SWE tasks that verify their own work.' },
  { id: 'deepseek/deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash', provider: 'DeepSeek', badge: 'Value', blurb: 'Coding-agent tuned, parallel tool calls, tiny price.' },
  { id: 'moonshotai/kimi-k3.1-pro', name: 'Kimi K3.1 Pro', provider: 'Moonshot', badge: 'Open', blurb: 'Open-weight, long-horizon coding.' },
  { id: 'qwen/qwen4-max', name: 'Qwen4 Max', provider: 'Alibaba', badge: 'Open', blurb: 'Qwen flagship, 1M context, reasoning on.' },
  { id: 'z-ai/glm-5.4', name: 'GLM-5.4', provider: 'Z.ai', badge: 'Open', blurb: 'Loop-transformer flagship with vision.' },
  { id: 'minimax/minimax-m4', name: 'MiniMax M4', provider: 'MiniMax', badge: 'Open', blurb: 'Open-weight agentic SWE workhorse.' },
  { id: 'mistralai/mistral-large-4-0', name: 'Mistral Large 4', provider: 'Mistral', badge: 'Value', blurb: 'Frontier multimodal at a low price.' },
];

// Solcode Auto — cascade tiers. First model is primary, the rest are OpenRouter fallbacks.
export const AUTO_TIERS = {
  lite: {
    label: 'Lite',
    models: ['anthropic/claude-haiku-5.5', 'deepseek/deepseek-v4.1-flash-1214', 'openai/gpt-6-luna'],
    maxTokens: 8000,
    effort: 'low',
  },
  pro: {
    label: 'Pro',
    models: ['anthropic/claude-sonnet-5.5', 'openai/gpt-6.2-sol', 'google/gemini-4-neon'],
    maxTokens: 16000,
    effort: 'medium',
  },
  max: {
    label: 'Max',
    models: ['anthropic/claude-opus-5.5', 'openai/gpt-6.3-astra', 'google/gemini-4-argon'],
    maxTokens: 24000,
    effort: 'high',
  },
  frontier: {
    label: 'Frontier',
    models: ['anthropic/claude-fable-5.2', 'openai/gpt-6.3-astra', 'anthropic/claude-opus-5.5'],
    maxTokens: 32000,
    effort: 'high',
  },
};
export const TIER_ORDER = ['lite', 'pro', 'max', 'frontier'];

// ── live metadata ────────────────────────────────────────────
let live = new Map(); // id -> openrouter model object
let liveAt = 0;
let inflight = null;

export async function refreshLive(force = false) {
  if (!force && Date.now() - liveAt < 60 * 60 * 1000 && live.size) return live;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const r = await fetch(`${config.openrouter.base}/models`, { headers: { 'User-Agent': 'solcode-studio' }, signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`models ${r.status}`);
      const j = await r.json();
      live = new Map((j.data || []).map((m) => [m.id, m]));
      liveAt = Date.now();
    } catch (e) {
      console.warn('[catalog] live refresh failed:', e.message);
    } finally {
      inflight = null;
    }
    return live;
  })();
  return inflight;
}

const perM = (v) => (v === undefined || v === null ? null : Math.round(Number(v) * 1e6 * 1000) / 1000);

function decorate(m) {
  const l = live.get(m.id);
  return {
    ...m,
    available: live.size ? Boolean(l) : true,
    context: l?.context_length ?? null,
    priceIn: perM(l?.pricing?.prompt),
    priceOut: perM(l?.pricing?.completion),
    priceCacheRead: perM(l?.pricing?.input_cache_read),
    tools: l ? (l.supported_parameters || []).includes('tools') : true,
  };
}

export function flagships() {
  return FLAGSHIPS.map(decorate);
}

export function autoTiers() {
  const tiers = Object.fromEntries(
    TIER_ORDER.map((k) => [k, { ...AUTO_TIERS[k], models: AUTO_TIERS[k].models.filter((id) => !live.size || live.has(id)) }]),
  );
  // If OpenRouter retired every model in the lineup, keep the configured IDs rather than routing to nothing.
  if (TIER_ORDER.every((k) => !tiers[k].models.length)) for (const k of TIER_ORDER) tiers[k].models = [...AUTO_TIERS[k].models];
  return tiers;
}

/** All tool-capable OpenRouter text models, compact. */
export function allModels() {
  return [...live.values()]
    .filter((m) => (m.supported_parameters || []).includes('tools') && !m.id.includes(':'))
    .map((m) => ({
      id: m.id,
      name: (m.name || m.id).replace(/^[^:]+:\s*/, ''),
      provider: (m.name || '').split(':')[0] || m.id.split('/')[0],
      context: m.context_length,
      priceIn: perM(m.pricing?.prompt),
      priceOut: perM(m.pricing?.completion),
      created: m.created,
    }))
    .sort((a, b) => b.created - a.created);
}

/** Can this model read images? Unknown models (no live data yet) are assumed able to. */
export function supportsImages(id) {
  const l = live.get(id);
  if (!l) return true;
  const mods = l.architecture?.input_modalities || [];
  return mods.includes('image') || /\bimage\b/.test(l.architecture?.modality || '');
}

export function modelMeta(id) {
  return live.get(id) || null;
}

export function isKnownModel(id) {
  if (FLAGSHIPS.some((m) => m.id === id)) return true;
  if (!config.credits.allowAnyModel) return false;
  return live.size ? live.has(id) : /^[a-z0-9-]+\/[a-z0-9._:-]+$/i.test(id);
}

/** Fallback cost estimate in USD when the provider doesn't return usage.cost. */
export function estimateCost(id, promptTokens = 0, completionTokens = 0, cachedTokens = 0) {
  const p = live.get(id)?.pricing;
  if (!p) return (promptTokens * 3 + completionTokens * 15) / 1e6; // conservative default
  const inP = Number(p.prompt || 0);
  const outP = Number(p.completion || 0);
  const cacheP = p.input_cache_read !== undefined ? Number(p.input_cache_read) : inP;
  return (promptTokens - cachedTokens) * inP + cachedTokens * cacheP + completionTokens * outP;
}

refreshLive().catch(() => {});
setInterval(() => refreshLive(true).catch(() => {}), 60 * 60 * 1000).unref();
