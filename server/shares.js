// Share links: publish a built project to /s/<id>/ so anyone can open it.
//
// Shared pages are user code, so they are served sandboxed (CSP `sandbox` without allow-same-origin):
// they run in an opaque origin and can't read this site's cookies, storage or caches, or call the
// API as the visitor. When PREVIEW_ORIGIN is set they are also served from that host, so a share can
// never pose as the studio itself. Storage APIs that throw in a sandbox get an in-memory stand-in.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { identify, clientIp } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, '..', 'data', 'shares');
fs.mkdirSync(DIR, { recursive: true });

const ID = /^[A-Za-z0-9]{8,16}$/;
const MAX_FILES = 400;
const ASSET_MODULE_EXT = new Set(['css', 'json', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'txt', 'md', 'woff', 'woff2', 'mp3', 'mp4', 'wav']);
const KNOWN_EXT = /^(tsx?|jsx?|mjs|cjs|json|html?|css|svg|png|jpe?g|gif|webp|avif|ico|txt|md|woff2?|mp3|mp4|wav|wasm)$/i;
const TRY_EXT = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.json', '.html'];
const TRY_INDEX = ['/index.tsx', '/index.ts', '/index.jsx', '/index.js', '/index.html'];

const SANDBOX =
  'sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock allow-presentation';

// In a sandboxed (opaque-origin) page localStorage, sessionStorage and document.cookie throw.
// Most generated apps use localStorage, so give them a per-page in-memory version instead.
const SHIM = `<script>(function(){function M(){var d=Object.create(null);return{getItem:function(k){k=String(k);return k in d?d[k]:null},setItem:function(k,v){d[String(k)]=String(v)},removeItem:function(k){delete d[String(k)]},clear:function(){d=Object.create(null)},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}
['localStorage','sessionStorage'].forEach(function(n){try{window[n].length}catch(e){try{Object.defineProperty(window,n,{value:M(),configurable:true})}catch(_){}}});
try{document.cookie}catch(e){try{var c='';Object.defineProperty(document,'cookie',{get:function(){return c},set:function(v){c=String(v).split(';')[0]},configurable:true})}catch(_){}}})();</script>`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** A small, always-visible disclosure that this is a user-made page, not the studio. */
function badge() {
  const home = new URL(config.publicUrl).origin;
  return `<solcode-badge style="position:fixed!important;right:12px!important;bottom:12px!important;z-index:2147483647!important;display:block!important"><template shadowrootmode="open"><style>a{display:inline-flex;align-items:center;gap:6px;padding:6px 11px 6px 9px;border-radius:999px;background:rgba(29,26,23,.86);color:#fff;font:500 12px/1 system-ui,-apple-system,Segoe UI,sans-serif;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.18);backdrop-filter:blur(6px)}a:hover{background:#1d1a17}i{width:8px;height:8px;border-radius:50%;background:#f7934c;display:block}</style><a href="${esc(home)}" target="_blank" rel="noopener" title="This page was made by a ${esc(config.brand.name)} user">
<i></i>Made with ${esc(config.brand.name)}</a></template></solcode-badge>`;
}

function injectHtml(html) {
  let out = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + SHIM) : SHIM + html;
  out = /<\/body>/i.test(out) ? out.replace(/<\/body>(?![\s\S]*<\/body>)/i, badge() + '</body>') : out + badge();
  return out;
}

// ── storage ─────────────────────────────────────────────────
const file = (id) => path.join(DIR, `${id}.json`);
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const lru = new Map(); // id -> share (most recent last)

function load(id) {
  if (!ID.test(id)) return null;
  if (lru.has(id)) {
    const s = lru.get(id);
    lru.delete(id);
    lru.set(id, s);
    return s;
  }
  try {
    const s = JSON.parse(fs.readFileSync(file(id), 'utf8'));
    lru.set(id, s);
    if (lru.size > 40) lru.delete(lru.keys().next().value);
    return s;
  } catch {
    return null;
  }
}

function save(s) {
  const tmp = file(s.id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, file(s.id));
  lru.delete(s.id);
}

function newId() {
  const abc = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    const bytes = crypto.randomBytes(10);
    const id = [...bytes].map((b) => abc[b % abc.length]).join('');
    if (!fs.existsSync(file(id))) return id;
  }
}

const shareOrigin = () => config.previewOrigin || new URL(config.publicUrl).origin;
export const shareUrl = (id) => `${shareOrigin()}/s/${id}/`;

// ── limits ──────────────────────────────────────────────────
const hits = new Map();
function limited(key) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < 3_600_000);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > config.shares.perHour;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (!v.some((t) => now - t < 3_600_000)) hits.delete(k);
}, 600_000).unref();

/** Validate an upload: [{ p: path, t: content type, d: data, b?: 1 when d is base64 }]. */
function parseFiles(raw) {
  if (!Array.isArray(raw) || !raw.length) throw new Error('Nothing to publish');
  if (raw.length > MAX_FILES) throw new Error(`Too many files (max ${MAX_FILES})`);
  const out = {};
  let bytes = 0;
  for (const f of raw) {
    const p = String(f?.p || '').replace(/^\/+/, '');
    if (!p || p.length > 300 || p.split('/').some((seg) => seg === '..' || seg === '.' || seg === '')) throw new Error(`Bad path: ${p || '(empty)'}`);
    const d = String(f.d ?? '');
    bytes += d.length;
    out[p] = { t: String(f.t || 'application/octet-stream').slice(0, 100), d, b: f.b ? 1 : 0 };
  }
  if (bytes > config.shares.maxBytes) throw new Error(`Project is too big to publish (${(bytes / 1048576).toFixed(1)} MB, max ${config.shares.maxBytes / 1048576} MB)`);
  if (!Object.keys(out).some((p) => /\.html?$/i.test(p))) throw new Error('Add an index.html before publishing');
  return out;
}

function owns(s, req) {
  const t = String(req.headers['x-share-token'] || '');
  if (!t || !s?.tokenHash) return false;
  const a = Buffer.from(hash(t));
  const b = Buffer.from(s.tokenHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── routes ──────────────────────────────────────────────────
export function mountShares(app) {
  // Reserve an id first: the client builds the project for /s/<id>/ and then uploads it.
  app.post('/api/shares', (req, res) => {
    const who = identify(req);
    if (limited(who.key) || limited(`ip:${clientIp(req)}`)) return res.status(429).json({ error: 'You have published a lot this hour — try again later.' });
    const id = newId();
    const token = crypto.randomBytes(24).toString('hex');
    const now = new Date().toISOString();
    save({ id, tokenHash: hash(token), owner: who.key, title: String(req.body?.title || 'Untitled').slice(0, 80), createdAt: now, updatedAt: now, files: {} });
    res.json({ id, token, url: shareUrl(id) });
  });

  app.put('/api/shares/:id', (req, res) => {
    const s = load(req.params.id);
    if (!s) return res.status(404).json({ error: 'That share no longer exists' });
    if (!owns(s, req)) return res.status(403).json({ error: 'Not your share' });
    if (limited(identify(req).key)) return res.status(429).json({ error: 'You have published a lot this hour — try again later.' });
    let files;
    try {
      files = parseFiles(req.body?.files);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    save({ ...s, title: String(req.body?.title || s.title).slice(0, 80), updatedAt: new Date().toISOString(), files });
    res.json({ id: s.id, url: shareUrl(s.id), updatedAt: new Date().toISOString() });
  });

  app.delete('/api/shares/:id', (req, res) => {
    const s = load(req.params.id);
    if (!s) return res.json({ ok: true });
    if (!owns(s, req)) return res.status(403).json({ error: 'Not your share' });
    try {
      fs.unlinkSync(file(s.id));
    } catch {}
    lru.delete(s.id);
    res.json({ ok: true });
  });
}

/** Serve /s/<id>/… — same resolution rules as the preview service worker. */
export function serveShare(req, res) {
  const m = req.path.match(/^\/s\/([A-Za-z0-9]+)(\/.*)?$/);
  if (!m) return res.status(404).end();
  const [, id, rest] = m;

  // Keep share links on the share host (the preview origin, when there is one).
  if (config.previewOrigin && req.hostname !== new URL(config.previewOrigin).hostname) {
    return res.redirect(302, `${config.previewOrigin}${req.originalUrl}`);
  }
  if (!rest) return res.redirect(301, `/s/${id}/${req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''}`);

  res.setHeader('Content-Security-Policy', SANDBOX); // every response: an SVG or HTML opened directly is sandboxed too
  res.setHeader('Access-Control-Allow-Origin', '*'); // the sandboxed page is an opaque origin; its module imports are CORS requests
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex');

  const s = load(id);
  if (!s || !Object.keys(s.files).length) {
    return res
      .status(404)
      .type('html')
      .send('<!doctype html><meta charset="utf-8"><title>Not found</title><body style="font:15px system-ui;color:#6e675e;display:grid;place-items:center;height:100vh;margin:0;background:#f7f5f2">This shared app doesn’t exist or was unpublished.</body>');
  }

  let p = rest.slice(1);
  try {
    p = decodeURIComponent(p);
  } catch {}
  const ext = (p.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const dest = req.headers['sec-fetch-dest'];
  const navigate = req.headers['sec-fetch-mode'] === 'navigate' || (dest === 'document' || (!dest && /text\/html/.test(req.headers.accept || '')));

  const candidates = [];
  if (dest === 'script' && ASSET_MODULE_EXT.has(ext)) candidates.push(p + '.__module.js'); // import './x.css' from JS
  candidates.push(p);
  if (p === '' || p.endsWith('/')) candidates.push(p + 'index.html');
  else if (!ext || !KNOWN_EXT.test(ext)) {
    for (const e of TRY_EXT) candidates.push(p + e);
    for (const e of TRY_INDEX) candidates.push(p + e);
  }
  let hit = candidates.map((c) => [c, s.files[c]]).find(([, f]) => f);
  if (!hit && navigate && (!ext || /^html?$/.test(ext))) hit = ['index.html', s.files['index.html']];
  if (!hit?.[1]) return res.status(404).type('text/plain').send(`Not found: /${p}`);

  const [, f] = hit;
  res.setHeader('Cache-Control', 'public, max-age=30');
  res.type(f.t);
  if (f.b) return res.send(Buffer.from(f.d, 'base64'));
  return res.send(/^text\/html/.test(f.t) ? injectHtml(f.d) : f.d);
}
