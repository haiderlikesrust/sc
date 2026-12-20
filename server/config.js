import 'dotenv/config';
import crypto from 'node:crypto';

const str = (v, d = '') => (v === undefined || v === null || String(v).trim() === '' ? d : String(v).trim());
const num = (v, d) => {
  const n = Number(v);
  return v === undefined || v === '' || !Number.isFinite(n) ? d : n;
};
const bool = (v, d = false) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(String(v)));

function parseTiers(raw) {
  const fallback = 'Visitor:0:0.10,Sprout:100000:0.75,Bloom:1000000:3,Sunlit:10000000:12';
  const src = str(raw, fallback);
  const tiers = src
    .split(',')
    .map((t) => t.trim().split(':'))
    .filter((p) => p.length === 3)
    .map(([name, min, usd]) => ({ name: name.trim(), minTokens: Number(min), dailyUsd: Number(usd) }))
    .filter((t) => t.name && Number.isFinite(t.minTokens) && Number.isFinite(t.dailyUsd))
    .sort((a, b) => a.minTokens - b.minTokens);
  return tiers.length ? tiers : parseTiers(fallback);
}

/** Express "trust proxy": a hop count, true/false, or names/CIDRs like "loopback, 10.0.0.0/8". */
function parseTrustProxy(raw, isProd) {
  const v = str(raw);
  if (!v) return isProd ? 1 : 'loopback'; // prod sits behind one reverse proxy (Dokploy/Traefik)
  if (/^\d+$/.test(v)) return Number(v);
  if (/^(true|false)$/i.test(v)) return /^true$/i.test(v);
  return v;
}

function originOf(raw) {
  const v = str(raw);
  if (!v) return '';
  try {
    return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).origin;
  } catch {
    console.warn(`[config] PREVIEW_ORIGIN "${v}" is not a valid URL — ignoring it.`);
    return '';
  }
}

const isProd = process.env.NODE_ENV === 'production';
const mint = str(process.env.TOKEN_MINT);
let sessionSecret = str(process.env.SESSION_SECRET);
if (!sessionSecret) {
  sessionSecret = crypto.randomBytes(32).toString('hex');
  console.warn('[config] SESSION_SECRET not set — using a random one (sessions reset on restart).');
}

export const config = {
  // In dev (`--dev`) always use API_PORT/8787 so a host-injected PORT can't collide with Vite.
  port: process.argv.includes('--dev') ? num(process.env.API_PORT, 8787) : num(process.env.PORT, 8787),
  isProd,
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY, isProd),
  publicUrl: str(process.env.PUBLIC_URL, 'http://localhost:5173'),
  sessionSecret,
  adminToken: str(process.env.ADMIN_TOKEN),

  brand: {
    name: str(process.env.BRAND_NAME, 'Solcode'),
    symbol: str(process.env.TOKEN_SYMBOL, 'SOLCODE'),
  },

  // Origin that runs user code (the live preview). It must be a different site from the app, so
  // code in a preview can't read the studio's storage or call the API as the user.
  // e.g. https://preview.solcode.pro — point its DNS at this server and add it as a domain.
  previewOrigin: originOf(process.env.PREVIEW_ORIGIN),

  shares: {
    maxBytes: num(process.env.SHARE_MAX_MB, 6) * 1024 * 1024,
    perHour: num(process.env.SHARES_PER_HOUR, 20),
  },

  social: {
    // X (Twitter) handle shown on the site, without the @.
    x: str(process.env.X_HANDLE, 'solcodepf').replace(/^@/, ''),
  },

  token: {
    mint,
    buyUrl: str(process.env.TOKEN_BUY_URL, mint ? `https://pump.fun/coin/${mint}` : 'https://pump.fun'),
  },

  openrouter: {
    key: str(process.env.OPENROUTER_API_KEY),
    base: 'https://openrouter.ai/api/v1',
  },

  credits: {
    usdPerCredit: 0.001, // 1 credit = $0.001 → $1 = 1,000 credits
    markup: num(process.env.CREDIT_MARKUP, 1.0),
    guestDailyUsd: num(process.env.GUEST_DAILY_USD, 0.05),
    globalDailyBudgetUsd: num(process.env.GLOBAL_DAILY_BUDGET_USD, 25),
    tiers: parseTiers(process.env.HOLDER_TIERS),
    allowAnyModel: bool(process.env.ALLOW_ANY_MODEL, true),
  },

  solana: {
    rpcUrl: str(process.env.SOLANA_RPC_URL, 'https://api.mainnet-beta.solana.com'),
  },

  treasury: {
    creatorKey: str(process.env.CREATOR_PRIVATE_KEY),
    topupAddress: str(process.env.TOPUP_ADDRESS),
    enabled: bool(process.env.CLAIM_ENABLED, false),
    intervalMinutes: Math.max(1, num(process.env.CLAIM_INTERVAL_MINUTES, 30)),
    minClaimSol: num(process.env.MIN_CLAIM_SOL, 0.01),
    minSendSol: num(process.env.MIN_SEND_SOL, 0.01),
    reserveSol: num(process.env.RESERVE_SOL, 0.01),
    sweepMode: str(process.env.SWEEP_MODE, 'claimed') === 'all' ? 'all' : 'claimed',
    method: str(process.env.CLAIM_METHOD, 'sdk') === 'pumpportal' ? 'pumpportal' : 'sdk',
    fallbackPumpPortal: bool(process.env.CLAIM_FALLBACK_PUMPPORTAL, true),
    priorityMicroLamports: num(process.env.PRIORITY_MICROLAMPORTS, 50000),
  },
};
