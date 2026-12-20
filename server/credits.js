// Daily AI allowance, sized by how much of the token a wallet holds. Resets at 00:00 UTC.
import { config } from './config.js';
import { store, today } from './store.js';
import { tokenHoldings } from './solana.js';

const C = config.credits;
export const toCredits = (usd) => Math.round((usd / C.usdPerCredit) * 10) / 10;

export function tierFor(holdings) {
  let t = C.tiers[0];
  for (const tier of C.tiers) if (holdings >= tier.minTokens) t = tier;
  return t;
}

function bucket(key) {
  const d = today();
  const u = store.data.usage[key];
  if (!u || u.day !== d) store.data.usage[key] = { day: d, usd: 0, requests: 0 };
  return store.data.usage[key];
}

function globalBucket() {
  const d = today();
  if (store.data.global.day !== d) {
    store.data.global = { day: d, usd: 0, requests: 0 };
    // New UTC day: drop yesterday's per-IP/per-wallet buckets so db.json doesn't grow forever.
    for (const [k, u] of Object.entries(store.data.usage)) if (u.day !== d) delete store.data.usage[k];
    store.save();
  }
  return store.data.global;
}

function resetsAt() {
  const t = new Date();
  t.setUTCHours(24, 0, 0, 0);
  return t.toISOString();
}

export async function status(who) {
  let holdings = 0;
  let tier;
  let limitUsd;
  if (who.kind === 'wallet') {
    holdings = await tokenHoldings(who.id);
    tier = tierFor(holdings);
    limitUsd = tier.dailyUsd;
  } else {
    tier = { name: 'Guest', minTokens: 0, dailyUsd: C.guestDailyUsd };
    limitUsd = C.guestDailyUsd;
  }
  const b = bucket(who.key);
  const g = globalBucket();
  const remainingUsd = Math.max(0, limitUsd - b.usd);
  const next = C.tiers.find((t) => t.minTokens > holdings) || null;
  return {
    kind: who.kind,
    wallet: who.id,
    holdings,
    tier: tier.name,
    nextTier: next ? { name: next.name, minTokens: next.minTokens, dailyUsd: next.dailyUsd } : null,
    limitUsd,
    usedUsd: b.usd,
    remainingUsd,
    limitCredits: toCredits(limitUsd),
    usedCredits: toCredits(b.usd),
    remainingCredits: toCredits(remainingUsd),
    requestsToday: b.requests,
    resetsAt: resetsAt(),
    platformPaused: g.usd >= C.globalDailyBudgetUsd,
  };
}

/** Returns null if the caller may spend, or a human-readable reason if not. */
export async function gate(who) {
  const s = await status(who);
  if (s.platformPaused) return { reason: 'The shared treasury hit today’s safety cap. It resets at 00:00 UTC — or add your own OpenRouter key in Settings.', status: s };
  if (s.limitUsd <= 0) return { reason: 'Guest access is off. Connect a wallet to get daily credits.', status: s };
  if (s.remainingUsd <= 0.00005) {
    const hint = s.nextTier ? ` Hold ${s.nextTier.minTokens.toLocaleString()} $${config.brand.symbol} for ${toCredits(s.nextTier.dailyUsd).toLocaleString()} credits/day.` : '';
    return { reason: `You’ve used today’s credits. They refill at 00:00 UTC.${hint}`, status: s };
  }
  return null;
}

export function charge(who, usd, { model, tokensIn = 0, tokensOut = 0, cached = 0 } = {}) {
  const cost = Math.max(0, usd) * C.markup;
  const b = bucket(who.key);
  b.usd += cost;
  b.requests += 1;
  const g = globalBucket();
  g.usd += cost;
  g.requests += 1;
  const t = store.data.totals;
  t.requests += 1;
  t.usd += cost;
  t.tokensIn += tokensIn;
  t.tokensOut += tokensOut;
  t.cachedTokens += cached;
  if (model) store.data.models[model] = (store.data.models[model] || 0) + 1;
  store.save();
  return cost;
}

export function publicTiers() {
  return {
    guest: { name: 'Guest', dailyUsd: C.guestDailyUsd, dailyCredits: toCredits(C.guestDailyUsd) },
    tiers: C.tiers.map((t) => ({ ...t, dailyCredits: toCredits(t.dailyUsd) })),
    usdPerCredit: C.usdPerCredit,
  };
}
