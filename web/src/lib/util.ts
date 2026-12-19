export const uid = (n = 10) => {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function debounce<T extends (...a: any[]) => void>(fn: T, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...args: Parameters<T>) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export const ext = (p: string) => (p.match(/\.([^./]+)$/)?.[1] || '').toLowerCase();
export const basename = (p: string) => p.split('/').pop() || p;
export const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

export function normPath(p: string) {
  const parts: string[] = [];
  for (const seg of String(p || '').replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

export const isBinary = (content: string) => content.startsWith('data:') && /;base64,/.test(content.slice(0, 100));

export function estimateTokens(s: string) {
  return Math.ceil(s.length / 3.6);
}

export function fmtNum(n: number, digits = 0) {
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (Math.abs(n) >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}

export function shortAddr(a?: string | null, n = 4) {
  return a ? `${a.slice(0, n)}…${a.slice(-n)}` : '';
}

export function timeAgo(iso?: string | null) {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 0) {
    const f = -s;
    if (f < 60) return `in ${Math.round(f)}s`;
    if (f < 3600) return `in ${Math.round(f / 60)}m`;
    return `in ${Math.round(f / 3600)}h`;
  }
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

const LANGS: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  json: 'json', html: 'html', htm: 'html', css: 'css', scss: 'scss', less: 'less', md: 'markdown', py: 'python',
  rs: 'rust', go: 'go', java: 'java', rb: 'ruby', php: 'php', c: 'c', h: 'c', cpp: 'cpp', cs: 'csharp', sh: 'shell',
  yml: 'yaml', yaml: 'yaml', toml: 'ini', sql: 'sql', svg: 'xml', xml: 'xml', vue: 'html', svelte: 'html', sol: 'sol',
  swift: 'swift', kt: 'kotlin', lua: 'lua', dockerfile: 'dockerfile', graphql: 'graphql',
};
export const languageOf = (p: string) => LANGS[ext(p)] || (basename(p).toLowerCase() === 'dockerfile' ? 'dockerfile' : 'plaintext');

const PROVIDER_COLORS: Record<string, string> = {
  Anthropic: '#d4906b', OpenAI: '#5f8f7b', Google: '#7b97c4', xAI: '#6b6b6b', DeepSeek: '#6f86d6', Moonshot: '#8a7bc4',
  Alibaba: '#d98a4b', 'Z.ai': '#4f9aa3', MiniMax: '#d46a7e', Mistral: '#e09a4d', Meta: '#5b8def',
};
export const providerColor = (p: string) => PROVIDER_COLORS[p] || '#a39b90';

export const TIER_COLORS: Record<string, string> = { lite: '#7fa58b', pro: '#7b97c4', max: '#c48a6b', frontier: '#9d8ac7', manual: '#a39b90' };

export function copy(text: string) {
  return navigator.clipboard?.writeText(text).catch(() => {});
}
