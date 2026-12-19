// Provider marks from @lobehub/icons-static-svg (MIT). Inlined as raw SVG so the
// monochrome ones (OpenAI, xAI, Z.ai…) follow the theme via currentColor.
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg?raw';
import openai from '@lobehub/icons-static-svg/icons/openai.svg?raw';
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg?raw';
import grok from '@lobehub/icons-static-svg/icons/grok.svg?raw';
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg?raw';
import kimi from '@lobehub/icons-static-svg/icons/kimi-color.svg?raw';
import qwen from '@lobehub/icons-static-svg/icons/qwen-color.svg?raw';
import zai from '@lobehub/icons-static-svg/icons/zai.svg?raw';
import minimax from '@lobehub/icons-static-svg/icons/minimax-color.svg?raw';
import mistral from '@lobehub/icons-static-svg/icons/mistral-color.svg?raw';
import meta from '@lobehub/icons-static-svg/icons/meta-color.svg?raw';
import cohere from '@lobehub/icons-static-svg/icons/cohere-color.svg?raw';
import perplexity from '@lobehub/icons-static-svg/icons/perplexity-color.svg?raw';
import nvidia from '@lobehub/icons-static-svg/icons/nvidia-color.svg?raw';
import microsoft from '@lobehub/icons-static-svg/icons/microsoft-color.svg?raw';
import nova from '@lobehub/icons-static-svg/icons/nova-color.svg?raw';
import openrouter from '@lobehub/icons-static-svg/icons/openrouter.svg?raw';
import baidu from '@lobehub/icons-static-svg/icons/baidu-color.svg?raw';
import doubao from '@lobehub/icons-static-svg/icons/doubao-color.svg?raw';
import hunyuan from '@lobehub/icons-static-svg/icons/hunyuan-color.svg?raw';
import stepfun from '@lobehub/icons-static-svg/icons/stepfun-color.svg?raw';
import ai21 from '@lobehub/icons-static-svg/icons/ai21.svg?raw';
import inception from '@lobehub/icons-static-svg/icons/inception.svg?raw';
import liquid from '@lobehub/icons-static-svg/icons/liquid.svg?raw';
import { providerColor } from './util';

// Keys are lowercased with non-alphanumerics removed; matched as prefixes so
// "MoonshotAI", "moonshotai", "Z.AI", "z-ai", "meta-llama", "ByteDance Seed" all resolve.
const LOGOS: [string, string][] = [
  ['anthropic', claude], ['claude', claude],
  ['openai', openai],
  ['google', gemini], ['gemini', gemini],
  ['xai', grok], ['grok', grok],
  ['deepseek', deepseek],
  ['moonshot', kimi], ['kimi', kimi],
  ['alibaba', qwen], ['qwen', qwen],
  ['zai', zai], ['zhipu', zai], ['thudm', zai],
  ['minimax', minimax],
  ['mistral', mistral],
  ['meta', meta],
  ['cohere', cohere],
  ['perplexity', perplexity],
  ['nvidia', nvidia],
  ['microsoft', microsoft],
  ['amazon', nova],
  ['openrouter', openrouter],
  ['baidu', baidu],
  ['bytedance', doubao],
  ['tencent', hunyuan],
  ['stepfun', stepfun],
  ['ai21', ai21],
  ['inception', inception],
  ['liquid', liquid],
];

const norm = (s = '') => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function logoFor(provider?: string, id?: string): string | undefined {
  for (const key of [norm(provider), norm(id?.split('/')[0])]) {
    if (!key) continue;
    const hit = LOGOS.find(([k]) => key.startsWith(k));
    if (hit) return hit[1];
  }
  return undefined;
}

/** A soft tile with the provider's mark; falls back to a coloured initial. */
export function ProviderLogo({ provider, id, size = 22, bare }: { provider?: string; id?: string; size?: number; bare?: boolean }) {
  const svg = logoFor(provider, id);
  if (!svg)
    return (
      <span className="prov-badge" style={{ width: size, height: size, background: providerColor(provider || '') }}>
        {(provider || id || '?')[0].toUpperCase()}
      </span>
    );
  return (
    <span
      className={bare ? 'prov-logo bare' : 'prov-logo'}
      style={{ width: size, height: size, ['--logo' as string]: `${Math.round(size * (bare ? 1 : 0.64))}px` }}
      title={provider}
      aria-hidden
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
