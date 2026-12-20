// Solcode Auto — a cascade router that picks the cheapest model likely to nail the task.
//
// Signals: mode, the latest user request (intent keywords, size, stack traces), conversation depth,
// how far into an agent loop we are, and consecutive tool failures (escalation).
// Within one agent turn the tier is "sticky": it never drops mid-turn, so prompt caches stay warm
// and the model doesn't change personality halfway through a refactor.
import { autoTiers, supportsImages, TIER_ORDER } from './catalog.js';

const HARD = [
  /\barchitect(ure)?\b/i, /\brefactor/i, /\bmigrat/i, /\bredesign/i, /\bfrom scratch\b/i, /\bfull[- ]?(app|stack|site)\b/i,
  /\bconcurren/i, /\brace condition/i, /\bdeadlock/i, /\bsecurity\b/i, /\bauth(entication|orization)?\b/i,
  /\balgorithm/i, /\boptimi[sz]e/i, /\bperformance\b/i, /\bmemory leak/i, /\bcompiler\b/i, /\bparser\b/i,
  /\bstate machine/i, /\bmultiplayer\b/i, /\bphysics\b/i, /\b3d\b/i, /\bwebgl\b/i, /\bshader/i, /\bgame\b/i,
  /\bdatabase schema/i, /\bdesign system\b/i, /\bwhy (does|is|doesn'?t|isn'?t)\b/i, /\broot cause\b/i,
];
const EASY = [
  /\brename\b/i, /\btypo\b/i, /\bcomment(s)?\b/i, /\bformat(ting)?\b/i, /\bcolou?r\b/i, /\bpadding\b/i, /\bmargin\b/i,
  /\bfont\b/i, /\btext\b/i, /\bcopy\b/i, /\bsmall\b/i, /\bquick\b/i, /\bsimple\b/i, /\bbump\b/i, /\btweak\b/i, /\bexplain\b/i,
];
const FRUSTRATION = [/\bstill\b/i, /\bnot working\b/i, /\bdoesn'?t work\b/i, /\bbroken\b/i, /\bagain\b/i, /\bwrong\b/i, /\bsame (error|issue|problem)\b/i];
const STACK = /(\bat\s+\S+\s+\(|Traceback|Error:|Exception|TypeError|ReferenceError|SyntaxError|Uncaught)/;

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('\n');
  return '';
}

export function route({ messages = [], mode = 'agent', hints = {} }, { vision = false } = {}) {
  let tiers = autoTiers();
  // Pasted images: only models that can see them, in every tier (and as fallbacks).
  if (vision) tiers = Object.fromEntries(Object.entries(tiers).map(([k, t]) => [k, { ...t, models: t.models.filter(supportsImages) }]));
  const users = messages.filter((m) => m.role === 'user');
  const last = textOf(users[users.length - 1]?.content || '');
  const reasons = [];
  let score = { agent: 30, ask: 12, plan: 42, inline: 14, compact: 0, title: 0 }[mode] ?? 30;

  if (mode === 'compact' || mode === 'title') {
    return pick('lite', tiers, ['housekeeping'], hints, 0);
  }

  const len = last.length;
  if (len > 400) { score += Math.min(18, Math.round(len / 250)); reasons.push('detailed request'); }
  if (len < 80) score -= 6;

  const hard = HARD.filter((r) => r.test(last)).length;
  if (hard) { score += Math.min(30, hard * 12); reasons.push('complex intent'); }
  const easy = EASY.filter((r) => r.test(last)).length;
  if (easy && !hard) { score -= Math.min(18, easy * 8); reasons.push('small change'); }

  if (STACK.test(last)) { score += 10; reasons.push('debugging'); }
  if (FRUSTRATION.some((r) => r.test(last)) && users.length > 1) { score += 18; reasons.push('retry after a miss'); }

  const files = Number(hints.fileCount || 0);
  if (files > 40) { score += 6; reasons.push('large workspace'); }
  if (users.length > 6) score += 4;

  const errs = Number(hints.toolErrors || 0);
  if (errs >= 2) { score += 22; reasons.push(`${errs} failed tool calls`); }
  if (errs >= 4) score += 20;
  if (hints.escalate) { score += 30; reasons.push('manual escalate'); }
  if (vision) reasons.push('reads your image');

  let tier = score >= 82 ? 'frontier' : score >= 62 ? 'max' : score >= 36 ? 'pro' : 'lite';
  // Frontier is reserved for escalation — never the first pick.
  if (tier === 'frontier' && errs < 3 && !hints.escalate) tier = 'max';

  return pick(tier, tiers, reasons, hints, score);
}

function pick(tier, tiers, reasons, hints, score) {
  // Sticky within a turn: never downgrade mid-loop (keeps the prompt cache warm).
  const prev = hints.turnTier && TIER_ORDER.includes(hints.turnTier) ? hints.turnTier : null;
  if (prev && TIER_ORDER.indexOf(prev) > TIER_ORDER.indexOf(tier)) tier = prev;

  // If a tier has no available models, climb to the next one that does.
  let i = TIER_ORDER.indexOf(tier);
  while (i < TIER_ORDER.length - 1 && !tiers[TIER_ORDER[i]].models.length) i++;
  while (i > 0 && !tiers[TIER_ORDER[i]].models.length) i--;
  tier = TIER_ORDER[i];
  const t = tiers[tier];

  // Think hard on the first step, act fast on follow-up tool steps.
  const step = Number(hints.step || 0);
  const efforts = ['low', 'medium', 'high'];
  let effort = t.effort;
  if (step > 0 && effort !== 'low') effort = efforts[Math.max(0, efforts.indexOf(effort) - 1)];

  return {
    tier,
    tierLabel: t.label,
    model: t.models[0],
    fallbacks: t.models.slice(1),
    maxTokens: t.maxTokens,
    effort,
    score,
    reason: reasons.length ? reasons.slice(0, 3).join(' · ') : 'routine task',
  };
}
