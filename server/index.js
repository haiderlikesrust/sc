import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { mountAuth, identify } from './auth.js';
import { mountChat } from './chat.js';
import { status, publicTiers } from './credits.js';
import { flagships, autoTiers, allModels, refreshLive } from './catalog.js';
import { publicStatus, runCycle, startTreasury } from './treasury.js';
import { mountShares, serveShare } from './shares.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
// The preview host runs user code. It serves only what the preview needs (the service worker, the
// relay page and share links) and nothing of the studio or the API.
const previewHost = config.previewOrigin ? new URL(config.previewOrigin).hostname : '';
const appOrigin = new URL(config.publicUrl).origin;
if (previewHost) {
  app.use((req, res, next) => {
    if (req.hostname !== previewHost) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
    if (req.path === '/sw.js' || req.path === '/preview-relay.html' || req.path.startsWith('/s/')) return next();
    if (req.path.startsWith('/preview/'))
      return res.status(503).type('html').send('<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;color:#6e675e;display:grid;place-items:center;height:100vh;margin:0;background:#f7f5f2">Preview is starting — reload in a moment.</body>');
    res.status(404).type('text/plain').send('Not found');
  });
}

// The studio only ever calls its API from its own origin. Refuse writes sent from anywhere else:
// a preview on preview.<domain> is same-site, so the browser would still attach the session cookie.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const origin = req.headers.origin;
  if (!origin) return next(); // same-origin fetches from older browsers, curl, server-to-server
  let host = '';
  try {
    host = new URL(origin).host;
  } catch {}
  if (host && host === req.headers.host) return next();
  res.status(403).json({ error: 'Cross-origin request refused' });
});

// 20 MB: chat requests can carry pasted images, and publishing sends a whole built project.
app.use(express.json({ limit: '20mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/config', (_req, res) => {
  res.json({
    brand: config.brand,
    token: config.token,
    social: config.social,
    previewOrigin: config.previewOrigin || null,
    demo: !config.openrouter.key,
    credits: publicTiers(),
    allowAnyModel: config.credits.allowAnyModel,
  });
});

app.get('/api/models', async (req, res) => {
  try {
    await refreshLive();
    res.json({
      auto: { id: 'auto', name: `${config.brand.name} Auto`, tiers: autoTiers() },
      flagships: flagships(),
      all: req.query.all ? allModels() : undefined,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/me', async (req, res) => {
  try {
    res.json(await status(identify(req)));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/treasury', async (_req, res) => {
  try {
    res.json(await publicStatus());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const sameSecret = (given, expected) => {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

app.post('/api/treasury/run', async (req, res) => {
  if (!config.adminToken || !sameSecret(req.headers['x-admin-token'], config.adminToken)) return res.status(401).json({ error: 'unauthorized' });
  try {
    res.json(await runCycle({ dryRun: Boolean(req.body?.dryRun), force: Boolean(req.body?.force) }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

mountAuth(app);
mountChat(app);
mountShares(app);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Published apps (sandboxed; see shares.js).
app.get(/^\/s\/[A-Za-z0-9]+(\/.*)?$/, serveShare);

// Production: serve the built web app.
const dist = path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(
    express.static(dist, {
      index: false,
      maxAge: '1h',
      setHeaders: (res, p) => {
        if (p.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
        // Only the studio may embed the relay that fills the preview cache.
        if (p.endsWith('preview-relay.html')) {
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Content-Security-Policy', `frame-ancestors ${appOrigin}`);
        }
      },
    }),
  );
  app.get(/^\/(?!api\/|preview\/|s\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// Last-resort error handler (bad JSON bodies, thrown sync errors): JSON for the API, never a stack trace.
app.use((err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('[http]', req.method, req.path, err);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: status >= 500 ? 'Internal error' : err.message });
});

// Express 4 does not catch rejected async handlers; log them instead of letting Node exit.
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));

app.listen(config.port, () => {
  console.log(`\n  ☀  ${config.brand.name} API on http://localhost:${config.port}`);
  console.log(`     AI: ${config.openrouter.key ? 'OpenRouter connected' : 'DEMO MODE (set OPENROUTER_API_KEY)'}`);
  console.log(`     Token: ${config.token.mint || '(TOKEN_MINT not set)'}\n`);
  startTreasury();
});
