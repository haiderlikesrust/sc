/* Solcode preview service worker.
 * Serves the in-browser workspace at /preview/<projectId>/… from Cache Storage, which the studio
 * fills with transpiled files. Resolves extensionless imports, index files, CSS/JSON/asset module
 * imports, and falls back to index.html for SPA navigations. */
const CACHE = 'solcode-preview-v1';
const ASSET_MODULE_EXT = new Set(['css', 'json', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'txt', 'md', 'woff', 'woff2', 'mp3', 'mp4', 'wav']);
const TRY_EXT = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.json', '.html'];
const TRY_INDEX = ['/index.tsx', '/index.ts', '/index.jsx', '/index.js', '/index.html'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/preview/')) return;
  event.respondWith(serve(event.request, url));
});

async function serve(request, url) {
  const cache = await caches.open(CACHE);
  const path = decodeURIComponent(url.pathname);
  const m = path.match(/^\/preview\/([^/]+)(\/.*)?$/);
  if (!m) return new Response('Bad preview path', { status: 400 });
  const root = `/preview/${m[1]}/`;
  const ext = (path.match(/\.([a-z0-9]+)$/i) || [])[1];
  const lower = ext ? ext.toLowerCase() : '';

  const find = async (p) => cache.match(new Request(self.location.origin + p), { ignoreSearch: true });

  // Asset imported from JS (import './styles.css') → JS module wrapper.
  if (request.destination === 'script' && lower && ASSET_MODULE_EXT.has(lower)) {
    const mod = await find(path + '.__module.js');
    if (mod) return mod;
  }

  const candidates = [path];
  if (path.endsWith('/')) candidates.push(path + 'index.html');
  else if (!ext || !/^(tsx?|jsx?|mjs|cjs|json|html?|css|svg|png|jpe?g|gif|webp|avif|ico|txt|md|woff2?|mp3|mp4|wav)$/i.test(lower)) {
    for (const e of TRY_EXT) candidates.push(path + e);
    for (const e of TRY_INDEX) candidates.push(path + e);
  }
  for (const c of candidates) {
    const hit = await find(c);
    if (hit) return hit;
  }

  if (request.mode === 'navigate') {
    const index = await find(root + 'index.html');
    if (index) return index;
    return new Response(
      '<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;color:#6e675e;display:grid;place-items:center;height:100vh;margin:0;background:#f7f5f2">No index.html yet — ask the agent to build something ☀︎</body>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
  return new Response(`Not found in workspace: ${path.replace(root, '/')}`, { status: 404, headers: { 'Content-Type': 'text/plain' } });
}
