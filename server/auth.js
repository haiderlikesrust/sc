// Sign-in with a Solana wallet: the wallet signs a one-time message, we verify ed25519 and
// issue an HMAC-signed session in an HttpOnly cookie. No passwords, no on-chain transaction.
import crypto from 'node:crypto';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { config } from './config.js';
import { parsePubkey } from './solana.js';

const COOKIE = 'sr_session';
const SESSION_DAYS = 14;
const nonces = new Map(); // nonce -> { wallet, message, exp }
const MAX_NONCES = 10_000; // bounds memory if someone spams /api/auth/nonce

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of nonces) if (v.exp < now) nonces.delete(k);
}, 60_000).unref();

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const hmac = (data) => crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');

function sign(payload) {
  const body = b64u(JSON.stringify(payload));
  return `${body}.${hmac(body)}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac = ''] = token.split('.');
  // Compare bytes, not string lengths: a multi-byte char would make timingSafeEqual throw.
  const a = Buffer.from(mac);
  const b = Buffer.from(hmac(body));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p.w || !p.exp || p.exp < Date.now()) return null;
    return p;
  } catch {
    return null;
  }
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    const raw = part.slice(i + 1).trim();
    try {
      out[name] = decodeURIComponent(raw);
    } catch {
      out[name] = raw; // malformed %-escape (any cookie on the domain): keep it raw instead of throwing
    }
  }
  return out;
}

/**
 * The caller's IP. Uses Express's `req.ip`, which only believes X-Forwarded-For hops added by
 * proxies we trust (see TRUST_PROXY), so visitors can't spoof a new IP to reset guest limits.
 */
export function clientIp(req) {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/** Who is calling? A signed-in wallet, or a guest keyed by IP. */
export function identify(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  const p = verifyToken(token);
  if (p) return { kind: 'wallet', id: p.w, key: `w:${p.w}` };
  return { kind: 'guest', id: null, key: `g:${clientIp(req)}` };
}

export function mountAuth(app) {
  app.post('/api/auth/nonce', (req, res) => {
    const pk = parsePubkey(req.body?.wallet);
    if (!pk) return res.status(400).json({ error: 'Invalid wallet address' });
    const wallet = pk.toBase58();
    const nonce = crypto.randomBytes(16).toString('hex');
    const host = new URL(config.publicUrl).host;
    const message = [
      `${host} wants you to sign in with your Solana account:`,
      wallet,
      '',
      `Sign in to ${config.brand.name}. This does not send a transaction or cost any fees.`,
      '',
      `URI: ${config.publicUrl}`,
      `Nonce: ${nonce}`,
      `Issued At: ${new Date().toISOString()}`,
    ].join('\n');
    if (nonces.size >= MAX_NONCES) nonces.delete(nonces.keys().next().value); // drop the oldest
    nonces.set(nonce, { wallet, message, exp: Date.now() + 5 * 60_000 });
    res.json({ nonce, message });
  });

  app.post('/api/auth/verify', (req, res) => {
    const { nonce, signature, wallet } = req.body || {};
    const entry = nonces.get(nonce);
    if (!entry || entry.exp < Date.now() || entry.wallet !== wallet) return res.status(400).json({ error: 'Sign-in expired — try again' });
    nonces.delete(nonce);
    let ok = false;
    try {
      ok = nacl.sign.detached.verify(
        new TextEncoder().encode(entry.message),
        bs58.decode(String(signature)),
        bs58.decode(wallet),
      );
    } catch {
      ok = false;
    }
    if (!ok) return res.status(401).json({ error: 'Signature did not verify' });
    const token = sign({ w: wallet, exp: Date.now() + SESSION_DAYS * 86400_000 });
    res.setHeader(
      'Set-Cookie',
      `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${config.isProd ? '; Secure' : ''}`,
    );
    res.json({ ok: true, wallet });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  });
}
