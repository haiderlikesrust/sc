// In-browser "dev server": transpiles the workspace with Sucrase, rewrites imports to esm.sh, and
// writes everything into Cache Storage, where /sw.js serves it at /preview/<projectId>/….
//
// Isolation: user code must not run on the studio's origin, where it could read every project,
// the user's OpenRouter key, or call the API as them. So the preview lives on a separate origin
// (config.previewOrigin; in dev, 127.0.0.1 vs localhost). A hidden relay page there
// (public/preview-relay.html) registers the service worker and fills *that* origin's cache from
// the builds we post it, and the preview iframe loads from that origin. Only when no preview
// origin is available does it fall back to serving from this origin.
import { transform } from 'sucrase';
import { app } from './store';
import type { FileMap, LogEntry } from './types';
import { ext, isBinary, sleep } from './util';

const CACHE = 'solcode-preview-v1';
const ASSET_EXT = new Set(['css', 'json', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'txt', 'md', 'woff', 'woff2', 'mp3', 'mp4', 'wav']);
const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg',
  jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8', woff: 'font/woff', woff2: 'font/woff2', mp3: 'audio/mpeg', mp4: 'video/mp4', wav: 'audio/wav',
  wasm: 'application/wasm',
};
const JS = 'text/javascript; charset=utf-8';
const REACT = 'https://esm.sh/react@19';
const DEFAULT_IMPORTS: Record<string, string> = {
  react: REACT,
  'react/jsx-runtime': `${REACT}/jsx-runtime`,
  'react/jsx-dev-runtime': `${REACT}/jsx-dev-runtime`,
  'react-dom': 'https://esm.sh/react-dom@19?external=react',
  'react-dom/client': 'https://esm.sh/react-dom@19/client?external=react',
};

const BRIDGE = `(function(){var P=function(m){try{parent.postMessage(Object.assign({__solcode:1},m),'*')}catch(e){}};
function f(a){if(a instanceof Error)return a.stack||a.message;if(typeof a==='object'&&a!==null){try{return JSON.stringify(a).slice(0,2000)}catch(e){return String(a)}}return String(a)}
['log','info','warn','error','debug'].forEach(function(l){var o=console[l];console[l]=function(){P({type:'log',level:l,text:[].slice.call(arguments).map(f).join(' ')});return o.apply(console,arguments)}});
addEventListener('error',function(e){var t=e.target;if(t&&t!==window&&(t.src||t.href)){P({type:'log',level:'error',text:'Failed to load '+String(t.src||t.href).replace(/^.*\\/preview\\/[^/]+\\//,'/')});return}
P({type:'log',level:'error',text:(e.message||'Error')+(e.filename?' ('+e.filename.replace(/^.*\\/preview\\/[^/]+\\//,'/')+':'+e.lineno+')':'')})},true);
addEventListener('unhandledrejection',function(e){P({type:'log',level:'error',text:'Unhandled rejection: '+f(e.reason)})});
addEventListener('load',function(){P({type:'loaded'})});
addEventListener('message',function(e){var d=e.data;if(e.source===parent&&d&&d.__solcode_q==='text'){P({type:'text',id:d.id,text:(document.body&&document.body.innerText||'').slice(0,2000)})}});})();`;

// ── where the preview runs ──────────────────────────────────
async function configLoaded() {
  if (app.get().config) return;
  await new Promise<void>((resolve) => {
    const t = setTimeout(done, 4000);
    const unsub = app.subscribe(() => app.get().config && done());
    function done() {
      clearTimeout(t);
      unsub();
      resolve();
    }
  });
}

/** The separate origin that runs user code, or null if none is set up. */
function wantedOrigin(): string | null {
  const o = app.get().config?.previewOrigin;
  if (o && o !== location.origin) return o;
  // Dev: the studio is on http://localhost:5173 and the same server answers on 127.0.0.1 — a different site.
  if (location.hostname === 'localhost') return `${location.protocol}//127.0.0.1${location.port ? ':' + location.port : ''}`;
  return null;
}

interface Relay {
  origin: string;
  win: Window;
}
let relayP: Promise<Relay | null> | null = null;
let relay: Relay | null = null;
let seq = 0;
const waiting = new Map<string, (d: any) => void>();

function ensureRelay(origin: string): Promise<Relay | null> {
  if (!relayP) {
    relayP = new Promise((resolve) => {
      const el = document.createElement('iframe');
      el.title = 'Preview relay';
      el.setAttribute('aria-hidden', 'true');
      el.tabIndex = -1;
      el.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none';
      el.src = `${origin}/preview-relay.html#app=${encodeURIComponent(location.origin)}`;
      const timer = setTimeout(() => finish(null, 'the preview origin did not answer'), 10_000);
      function finish(r: Relay | null, why?: string) {
        clearTimeout(timer);
        removeEventListener('message', onReady);
        if (!r) {
          el.remove();
          console.warn(`[preview] isolated preview unavailable (${why}) — serving it from this origin instead`);
        }
        relay = r;
        resolve(r);
      }
      function onReady(e: MessageEvent) {
        if (e.source !== el.contentWindow || e.origin !== origin || !e.data?.__sc || e.data.t !== 'ready') return;
        if (e.data.ok) finish({ origin, win: el.contentWindow! });
        else finish(null, e.data.error);
      }
      addEventListener('message', onReady);
      document.body.appendChild(el);
    });
  }
  return relayP;
}

function call(r: Relay, msg: Record<string, unknown>, timeout = 15_000, target: Window = r.win): Promise<any> {
  const req = String(msg.req ?? ++seq);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => (waiting.delete(req), reject(new Error('The preview did not respond'))), timeout);
    waiting.set(req, (d) => {
      clearTimeout(t);
      waiting.delete(req);
      d.ok ? resolve(d) : reject(new Error(d.error || 'Preview error'));
    });
    target.postMessage({ __sc: 1, ...msg, req }, r.origin);
  });
}

/** Isolated relay if one can be set up, else null (serve from this origin). */
async function target(): Promise<Relay | null> {
  await configLoaded();
  const o = wantedOrigin();
  return o ? ensureRelay(o) : null;
}

/** Full URL for a preview path, on whichever origin serves it. */
export function previewHref(path: string) {
  return (relay?.origin || '') + path;
}

/** Open the preview in its own tab. On the isolated origin the tab asks us for the build first. */
export function openPreviewTab(path: string) {
  if (!relay) return void window.open(path, '_blank');
  window.open(`${relay.origin}/preview-relay.html#app=${encodeURIComponent(location.origin)}&open=${encodeURIComponent(path)}`, '_blank');
}

/** Run a snippet in a worker on the preview origin (null if there is no isolated origin). */
export async function runSandboxed(code: string): Promise<{ ok: boolean; out: string[]; result?: string; error?: string; timeout?: boolean } | null> {
  const r = await target();
  if (!r) return null;
  const d = await call(r, { t: 'runjs', code }, 8000);
  return d.data;
}

// ── service worker (fallback: same origin) ──────────────────
let swReady: Promise<boolean> | null = null;
export function ensureServiceWorker() {
  if (!swReady) {
    swReady = (async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/preview/' });
      const sw = reg.installing || reg.waiting || reg.active;
      if (sw && sw.state !== 'activated') {
        await new Promise<void>((resolve) => {
          const done = () => sw.state === 'activated' && resolve();
          sw.addEventListener('statechange', done);
          setTimeout(resolve, 4000);
        });
      }
      return true;
    })().catch((e) => {
      console.warn('Preview service worker failed', e);
      return false;
    });
  }
  return swReady;
}

// ── compile ─────────────────────────────────────────────────
interface Ctx {
  base: string; // /preview/<id>/ (or /s/<id>/ for a published build)
  mapKeys: string[];
  bridge?: boolean; // inject the console/load bridge (live preview only)
}

function rewriteImports(code: string, ctx: Ctx) {
  return code.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(['"])([^'"\n]+)\2/g, (m, lead, q, spec) => `${lead}${q}${resolveSpec(spec, ctx)}${q}`);
}

function resolveSpec(spec: string, ctx: Ctx) {
  if (spec.startsWith('./') || spec.startsWith('../') || /^(https?:|data:|blob:)/.test(spec)) return spec;
  if (spec.startsWith('/') && !spec.startsWith('//')) return spec.startsWith('/preview/') ? spec : ctx.base + spec.slice(1);
  if (ctx.mapKeys.some((k) => k === spec || (k.endsWith('/') && spec.startsWith(k)))) return spec;
  if (spec.startsWith('node:')) return spec;
  return `https://esm.sh/${spec}${spec.includes('?') ? '&' : '?'}external=react,react-dom`;
}

const errorModule = (path: string, msg: string) =>
  `console.error(${JSON.stringify(`[build] ${path}: ${msg}`)});throw new Error(${JSON.stringify(`Build error in ${path}: ${msg}`)});`;

interface Out {
  key: string;
  body: BodyInit;
  type: string;
}

function compile(path: string, src: string, ctx: Ctx): Out[] {
  const e = ext(path);
  const key = ctx.base + path;
  if (isBinary(src)) {
    const mime = src.slice(5, src.indexOf(';'));
    const bin = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    return [
      { key, body: new Blob([bin], { type: mime }), type: mime },
      { key: key + '.__module.js', body: `export default ${JSON.stringify(key)};`, type: JS },
    ];
  }
  if (['ts', 'tsx', 'jsx', 'mts', 'cts'].includes(e)) {
    let code: string;
    try {
      const transforms: ('typescript' | 'jsx')[] = e === 'jsx' ? ['jsx'] : e === 'tsx' ? ['typescript', 'jsx'] : ['typescript'];
      code = transform(src, { transforms, jsxRuntime: 'automatic', production: true, filePath: path, disableESTransforms: true }).code;
      code = rewriteImports(code, ctx);
    } catch (err: any) {
      code = errorModule(path, err.message);
    }
    return [{ key, body: code, type: JS }];
  }
  if (e === 'js' || e === 'mjs') return [{ key, body: rewriteImports(src, ctx), type: JS }];
  if (e === 'html' || e === 'htm') return [{ key, body: injectHtml(src, ctx), type: MIME.html }];
  const outs: Out[] = [{ key, body: src, type: MIME[e] || 'text/plain; charset=utf-8' }];
  if (e === 'css') {
    outs.push({
      key: key + '.__module.js',
      body: `const css=${JSON.stringify(src)};const id=${JSON.stringify('sr:' + path)};let s=document.querySelector('style[data-sr="'+id+'"]');if(!s){s=document.createElement('style');s.dataset.sr=id;document.head.appendChild(s)}s.textContent=css;export default css;`,
      type: JS,
    });
  } else if (e === 'json') {
    let body: string;
    try {
      JSON.parse(src);
      body = `export default ${src};`;
    } catch (err: any) {
      body = errorModule(path, 'invalid JSON — ' + err.message);
    }
    outs.push({ key: key + '.__module.js', body, type: JS });
  } else if (ASSET_EXT.has(e)) {
    outs.push({ key: key + '.__module.js', body: e === 'svg' || e === 'txt' || e === 'md' ? `export default ${JSON.stringify(e === 'svg' ? key : src)};` : `export default ${JSON.stringify(key)};`, type: JS });
  }
  return outs;
}

function userImportMap(html: string | undefined): Record<string, string> | null {
  const m = html?.match(/<script[^>]*type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try {
    return JSON.parse(m[1]).imports || {};
  } catch {
    return {};
  }
}

function injectHtml(html: string, ctx: Ctx) {
  const hasMap = /type=["']importmap["']/i.test(html);
  const head = `${hasMap ? '' : `<script type="importmap">${JSON.stringify({ imports: DEFAULT_IMPORTS })}</script>`}${ctx.bridge === false ? '' : `<script>${BRIDGE}</script>`}`;
  let out = html.replace(/(\s(?:src|href)=["'])\/(?!\/)/g, `$1${ctx.base}`);
  out = out.replace(/(<script[^>]*type=["']module["'][^>]*>)([\s\S]*?)(<\/script>)/gi, (_m, a, body, c) => a + rewriteImports(body, ctx) + c);
  if (/<head[^>]*>/i.test(out)) return out.replace(/<head[^>]*>/i, (m) => m + head);
  if (/<html[^>]*>/i.test(out)) return out.replace(/<html[^>]*>/i, (m) => m + '<head>' + head + '</head>');
  return head + out;
}

// ── build ───────────────────────────────────────────────────
const lastSrc = new Map<string, string>();

let lastBuild: { base: string; outs: Out[] } | null = null;

export async function buildPreview(projectId: string, fileMap: FileMap) {
  const r = await target();
  const base = `/preview/${projectId}/`;
  if (r) return buildIsolated(r, base, fileMap);
  const ok = await ensureServiceWorker();
  if (!ok) throw new Error('Service workers are unavailable in this browser');
  const cache = await caches.open(CACHE);
  const html = fileMap['index.html'];
  const ctx: Ctx = { base, mapKeys: Object.keys(userImportMap(html) || DEFAULT_IMPORTS) };
  const mapSig = ctx.mapKeys.join(',');
  const keep = new Set<string>();
  const writes: Promise<void>[] = [];
  for (const [path, src] of Object.entries(fileMap)) {
    const sig = base + path;
    const unchanged = lastSrc.get(sig) === src + '\u0000' + mapSig;
    for (const o of compile(path, src, ctx)) {
      keep.add(new URL(o.key, location.origin).pathname);
      if (!unchanged || o.type.startsWith('text/html'))
        writes.push(cache.put(new Request(o.key), new Response(o.body, { headers: { 'Content-Type': o.type, 'Cache-Control': 'no-store' } })));
    }
    lastSrc.set(sig, src + '\u0000' + mapSig);
  }
  await Promise.all(writes);
  for (const req of await cache.keys()) {
    const p = new URL(req.url).pathname;
    if (p.startsWith(base) && !keep.has(p)) {
      cache.delete(req);
      lastSrc.delete(p);
    }
  }
  return base + entryOf(fileMap);
}

const entryOf = (fileMap: FileMap) => (fileMap['index.html'] !== undefined ? 'index.html' : Object.keys(fileMap).find((p) => /\.html?$/.test(p)) || '');

async function buildIsolated(r: Relay, base: string, fileMap: FileMap) {
  const ctx: Ctx = { base, mapKeys: Object.keys(userImportMap(fileMap['index.html']) || DEFAULT_IMPORTS) };
  const mapSig = ctx.mapKeys.join(',');
  const outs: Out[] = [];
  const changed: Out[] = [];
  for (const [path, src] of Object.entries(fileMap)) {
    const sig = r.origin + base + path;
    const unchanged = lastSrc.get(sig) === src + '\u0000' + mapSig;
    for (const o of compile(path, src, ctx)) {
      outs.push(o);
      if (!unchanged || o.type.startsWith('text/html')) changed.push(o);
    }
    lastSrc.set(sig, src + '\u0000' + mapSig);
  }
  for (const k of [...lastSrc.keys()]) if (k.startsWith(r.origin + base) && !(k.slice((r.origin + base).length) in fileMap)) lastSrc.delete(k);
  try {
    await call(r, { t: 'put', base, files: changed.map((o) => ({ key: o.key, body: o.body, type: o.type })), keep: outs.map((o) => o.key) });
  } catch (e) {
    for (const k of [...lastSrc.keys()]) if (k.startsWith(r.origin + base)) lastSrc.delete(k); // resend everything next time
    throw e;
  }
  lastBuild = { base, outs };
  return base + entryOf(fileMap);
}

/** Build the project for publishing at `base` (e.g. /s/<id>/): files with binary bodies base64-encoded. */
export async function buildForShare(fileMap: FileMap, base: string) {
  const ctx: Ctx = { base, mapKeys: Object.keys(userImportMap(fileMap['index.html']) || DEFAULT_IMPORTS), bridge: false };
  const files: { p: string; t: string; d: string; b?: 1 }[] = [];
  for (const [path, src] of Object.entries(fileMap)) {
    if (path.endsWith('/.keep') || path === '.keep') continue;
    for (const o of compile(path, src, ctx)) {
      const p = o.key.slice(base.length);
      if (o.body instanceof Blob) {
        const bytes = new Uint8Array(await o.body.arrayBuffer());
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        files.push({ p, t: o.type, d: btoa(bin), b: 1 });
      } else files.push({ p, t: o.type, d: String(o.body) });
    }
  }
  return files;
}

// ── frame control + console ─────────────────────────────────
let frame: HTMLIFrameElement | null = null;
let loadWaiters: (() => void)[] = [];

export function registerFrame(el: HTMLIFrameElement | null) {
  frame = el;
}

export function pushLog(entry: LogEntry) {
  app.set((s) => ({ logs: [...s.logs.slice(-299), entry] }));
}

const textWaiters = new Map<number, (t: string) => void>();

window.addEventListener('message', (e) => {
  // Relay replies, and preview tabs asking for the build they should show.
  if (relay && e.origin === relay.origin && e.data?.__sc) {
    if (e.data.t === 'done') waiting.get(String(e.data.req))?.(e.data);
    else if (e.data.t === 'need' && e.source && lastBuild && e.data.base === lastBuild.base) {
      const outs = lastBuild.outs;
      call(relay, { t: 'put', req: 'open', base: lastBuild.base, files: outs.map((o) => ({ key: o.key, body: o.body, type: o.type })) }, 15_000, e.source as Window).catch(() => {});
    }
    return;
  }
  if (!frame || e.source !== frame.contentWindow || !e.data?.__solcode) return;
  if (relay && e.origin !== relay.origin) return;
  if (e.data.type === 'text') textWaiters.get(e.data.id)?.(String(e.data.text || ''));
  if (e.data.type === 'log') pushLog({ level: e.data.level, text: String(e.data.text).slice(0, 4000), at: Date.now() });
  if (e.data.type === 'loaded') {
    loadWaiters.forEach((f) => f());
    loadWaiters = [];
  }
});

export async function refreshPreview() {
  const p = app.get().project;
  if (!p) return null;
  const url = await buildPreview(p.id, p.files);
  app.set((s) => ({ previewUrl: url, previewNonce: s.previewNonce + 1, logs: [] }));
  return url;
}

/** The preview page's visible text (asked over postMessage, since the frame is cross-origin). */
function pageText(): Promise<string | null> {
  const win = frame?.contentWindow;
  if (!win) return Promise.resolve(null);
  if (!relay) {
    try {
      return Promise.resolve(frame?.contentDocument?.body?.innerText ?? null);
    } catch {
      return Promise.resolve(null);
    }
  }
  const id = ++seq;
  return new Promise((resolve) => {
    const t = setTimeout(() => (textWaiters.delete(id), resolve(null)), 1500);
    textWaiters.set(id, (text) => (clearTimeout(t), textWaiters.delete(id), resolve(text)));
    win.postMessage({ __solcode_q: 'text', id }, relay!.origin);
  });
}

/** For the agent: rebuild, reload, wait for the page to settle, and report console output. */
export async function checkPreview(): Promise<{ text: string; errors: number }> {
  const p = app.get().project;
  if (!p) return { text: 'No project', errors: 0 };
  const hasHtml = Object.keys(p.files).some((f) => /\.html?$/.test(f));
  if (!hasHtml) return { text: 'No HTML entry file (index.html) — nothing to preview.', errors: 0 };
  const loaded = new Promise<void>((r) => {
    loadWaiters.push(r);
    setTimeout(r, 6000);
  });
  await refreshPreview();
  await loaded;
  await sleep(900);
  const logs = app.get().logs;
  const errors = logs.filter((l) => l.level === 'error').length;
  const warns = logs.filter((l) => l.level === 'warn').length;
  const lines = logs.slice(-40).map((l) => `[${l.level}] ${l.text.slice(0, 600)}`);
  let dom = '';
  const text = await pageText();
  if (text !== null) dom = `\nVisible text (first 400 chars): ${text.replace(/\s+/g, ' ').trim().slice(0, 400) || '(empty page)'}`;
  const head = errors ? `${errors} error(s), ${warns} warning(s).` : `Loaded with no errors${warns ? `, ${warns} warning(s)` : ''}.`;
  return { text: `${head}${lines.length ? '\n' + lines.join('\n') : ''}${dom}`, errors };
}
