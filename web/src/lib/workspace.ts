// Projects, files, tabs, threads, checkpoints and local-folder sync. Everything persists to IndexedDB.
import { idb } from './idb';
import { app, toast } from './store';
import { TEMPLATES } from './templates';
import type { FileMap, Project, ProjectMeta, Thread } from './types';
import { basename, debounce, ext, normPath, uid } from './util';

const LAST_KEY = 'solcode:lastProject';

export const newThread = (): Thread => ({
  id: uid(),
  title: 'New chat',
  createdAt: Date.now(),
  messages: [],
  todos: [],
  usage: { credits: 0, costUsd: 0, tokensIn: 0, tokensOut: 0 },
});

export const project = () => app.get().project!;
export const files = () => app.get().project?.files || {};
export const thread = () => {
  const p = app.get().project;
  return p?.threads.find((t) => t.id === p.activeThreadId) || p?.threads[0] || null;
};

// ── persistence ─────────────────────────────────────────────
// Unsaved project snapshots by id. Keyed so that switching projects inside the debounce window
// still saves the one you just left (the old version only saved whichever project was open).
const dirty = new Map<string, Project>();

async function flushPersist() {
  if (!dirty.size) return;
  const batch = [...dirty.values()];
  dirty.clear();
  for (const p of batch) await idb.set('project:' + p.id, p);
  const byId = new Map(batch.map((p) => [p.id, p]));
  const metas = app.get().projects.map((m) => {
    const p = byId.get(m.id);
    return p ? { ...m, name: p.name, updatedAt: p.updatedAt, linked: p.linked } : m;
  });
  app.set({ projects: metas });
  await idb.set('projects', metas);
}
const persist = debounce(() => void flushPersist().catch((e) => toast(`Could not save: ${e?.message || e}`, 'error')), 500);
window.addEventListener('pagehide', () => void flushPersist());

export function mutate(fn: (p: Project) => Project, opts: { touch?: boolean } = {}) {
  const cur = app.get().project;
  if (!cur) return;
  const next = fn(cur);
  if (opts.touch !== false) next.updatedAt = Date.now();
  app.set({ project: next });
  dirty.set(next.id, next);
  persist();
}

export function mutateThread(fn: (t: Thread) => Thread, threadId?: string) {
  mutate((p) => {
    const id = threadId || p.activeThreadId;
    return { ...p, threads: p.threads.map((t) => (t.id === id ? fn(t) : t)) };
  });
}

// ── lifecycle ───────────────────────────────────────────────
export async function initWorkspace() {
  const metas = ((await idb.get<ProjectMeta[]>('projects')) || []).sort((a, b) => b.updatedAt - a.updatedAt);
  app.set({ projects: metas });
  const last = localStorage.getItem(LAST_KEY);
  const pick = metas.find((m) => m.id === last) || metas[0];
  if (pick) {
    const ok = await openProject(pick.id);
    if (ok) return;
  }
  const t = TEMPLATES[0];
  await createProject('my-app', t.files);
}

export async function createProject(name: string, fileMap: FileMap, opts: { linked?: boolean } = {}) {
  const th = newThread();
  const p: Project = {
    id: uid(8),
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    files: { ...fileMap },
    threads: [th],
    activeThreadId: th.id,
    openTabs: [],
    activeFile: null,
    linked: opts.linked,
    changed: [],
  };
  const first = pickEntryFile(p.files);
  if (first) {
    p.openTabs = [first];
    p.activeFile = first;
  }
  await idb.set('project:' + p.id, p);
  const metas = [{ id: p.id, name, updatedAt: p.updatedAt, linked: opts.linked }, ...app.get().projects];
  app.set({ projects: metas, project: p, logs: [] });
  await idb.set('projects', metas);
  localStorage.setItem(LAST_KEY, p.id);
  return p;
}

function pickEntryFile(f: FileMap) {
  for (const c of ['src/App.tsx', 'src/App.jsx', 'src/main.tsx', 'index.html', 'README.md']) if (c in f) return c;
  return Object.keys(f).sort()[0] || null;
}

export async function openProject(id: string) {
  const p = await idb.get<Project>('project:' + id);
  if (!p) return false;
  p.changed = [];
  if (!p.threads?.length) {
    const th = newThread();
    p.threads = [th];
    p.activeThreadId = th.id;
  }
  app.set({ project: p, logs: [], running: false });
  localStorage.setItem(LAST_KEY, id);
  if (p.linked) restoreHandle(id);
  return true;
}

export function renameProject(name: string) {
  mutate((p) => ({ ...p, name }));
}

export async function deleteProject(id: string) {
  const p = await idb.get<Project>('project:' + id);
  if (p) for (const t of p.threads) for (const m of t.messages) if (m.meta?.checkpoint) idb.del('cp:' + m.meta.checkpoint);
  await idb.del('project:' + id);
  await idb.del('handle:' + id);
  handles.delete(id);
  const metas = app.get().projects.filter((m) => m.id !== id);
  app.set({ projects: metas });
  await idb.set('projects', metas);
  if (app.get().project?.id === id) {
    if (metas[0]) await openProject(metas[0].id);
    else await createProject('my-app', TEMPLATES[0].files);
  }
}

// ── files ───────────────────────────────────────────────────
export function writeFile(path: string, content: string, source: 'agent' | 'user' = 'user') {
  const p = normPath(path);
  mutate((pr) => ({
    ...pr,
    files: { ...pr.files, [p]: content },
    changed: source === 'agent' && !pr.changed?.includes(p) ? [...(pr.changed || []), p] : pr.changed,
  }));
  queueDisk(p);
  return p;
}

export function deletePath(path: string) {
  const p = normPath(path);
  const removed: string[] = [];
  mutate((pr) => {
    const f: FileMap = {};
    for (const [k, v] of Object.entries(pr.files)) {
      if (k === p || k.startsWith(p + '/')) removed.push(k);
      else f[k] = v;
    }
    const tabs = pr.openTabs.filter((t) => !removed.includes(t));
    return { ...pr, files: f, openTabs: tabs, activeFile: removed.includes(pr.activeFile || '') ? tabs[tabs.length - 1] || null : pr.activeFile };
  });
  diskDelete(p);
  return removed;
}

export function movePath(from: string, to: string) {
  const a = normPath(from);
  const b = normPath(to);
  const moved: [string, string][] = [];
  mutate((pr) => {
    const f: FileMap = {};
    for (const [k, v] of Object.entries(pr.files)) {
      if (k === a || k.startsWith(a + '/')) {
        const nk = b + k.slice(a.length);
        f[nk] = v;
        moved.push([k, nk]);
      } else f[k] = v;
    }
    const remap = (t: string) => moved.find(([o]) => o === t)?.[1] || t;
    return { ...pr, files: f, openTabs: pr.openTabs.map(remap), activeFile: pr.activeFile ? remap(pr.activeFile) : null };
  });
  for (const [, nk] of moved) queueDisk(nk);
  diskDelete(a);
  return moved;
}

export function openFile(path: string) {
  mutate(
    (p) => ({ ...p, openTabs: p.openTabs.includes(path) ? p.openTabs : [...p.openTabs, path], activeFile: path }),
    { touch: false },
  );
  if (app.get().view === 'preview') app.set({ view: 'split' });
}

export function closeTab(path: string) {
  mutate(
    (p) => {
      const i = p.openTabs.indexOf(path);
      const tabs = p.openTabs.filter((t) => t !== path);
      const active = p.activeFile === path ? tabs[Math.min(i, tabs.length - 1)] || null : p.activeFile;
      return { ...p, openTabs: tabs, activeFile: active };
    },
    { touch: false },
  );
}

// ── threads ─────────────────────────────────────────────────
export function startThread() {
  const t = newThread();
  mutate((p) => ({ ...p, threads: [t, ...p.threads], activeThreadId: t.id }));
}
export function selectThread(id: string) {
  mutate((p) => ({ ...p, activeThreadId: id }), { touch: false });
}
export function deleteThread(id: string) {
  mutate((p) => {
    const rest = p.threads.filter((t) => t.id !== id);
    const threads = rest.length ? rest : [newThread()];
    return { ...p, threads, activeThreadId: p.activeThreadId === id ? threads[0].id : p.activeThreadId };
  });
}

// ── checkpoints ─────────────────────────────────────────────
export async function saveCheckpoint() {
  const id = uid(12);
  await idb.set('cp:' + id, { ...files() });
  return id;
}

export async function restoreCheckpoint(id: string) {
  const snap = await idb.get<FileMap>('cp:' + id);
  if (!snap) return toast('That checkpoint is no longer available', 'error');
  const before = files();
  mutate((p) => ({
    ...p,
    files: { ...snap },
    openTabs: p.openTabs.filter((t) => t in snap),
    activeFile: p.activeFile && p.activeFile in snap ? p.activeFile : null,
  }));
  for (const k of Object.keys(before)) if (!(k in snap)) diskDelete(k);
  for (const k of Object.keys(snap)) if (snap[k] !== before[k]) queueDisk(k);
  toast('Files restored to that checkpoint');
}

// ── local folders (File System Access API) ─────────────────
const handles = new Map<string, any>();
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', 'coverage', 'target', '__pycache__', '.venv', 'venv', '.idea', '.vscode']);
const TEXT_EXT = new Set(
  'ts tsx js jsx mjs cjs json html htm css scss sass less md mdx txt py rs go java rb php c h cpp hpp cs sh bash zsh yml yaml toml ini env sql svg xml vue svelte astro sol swift kt kts lua gradle graphql gql prisma lock cfg conf gitignore npmrc editorconfig dockerfile makefile'.split(' '),
);
const IMG_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'avif']);

export const isTextName = (name: string) => {
  const e = ext(name);
  const b = name.toLowerCase();
  return TEXT_EXT.has(e) || ['dockerfile', 'makefile', 'license', 'readme', '.gitignore', '.env.example', '.cursorrules'].includes(b) || (!e && !b.includes('.'));
};

function toDataURL(f: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(f);
  });
}

async function readDir(dir: any, prefix = '', out: FileMap = {}, count = { n: 0 }) {
  for await (const [name, h] of dir.entries()) {
    if (count.n >= 1500) break;
    if (h.kind === 'directory') {
      if (SKIP_DIRS.has(name)) continue;
      await readDir(h, prefix + name + '/', out, count);
      continue;
    }
    if (name === '.DS_Store' || name === '.env') continue; // never pull secrets into the workspace
    const f = await h.getFile();
    if (f.size > 800_000) continue;
    if (isTextName(name)) {
      const text = await f.text();
      if (text.includes('\u0000')) continue;
      out[prefix + name] = text;
      count.n++;
    } else if (IMG_EXT.has(ext(name)) && f.size < 500_000) {
      out[prefix + name] = await toDataURL(f);
      count.n++;
    }
  }
  return out;
}

export const canOpenFolders = () => 'showDirectoryPicker' in window;

export async function openLocalFolder() {
  if (!canOpenFolders()) return toast('Opening local folders needs Chrome, Edge or Arc', 'error');
  let dir: any;
  try {
    dir = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
  } catch {
    return;
  }
  toast(`Reading ${dir.name}…`);
  const map = await readDir(dir);
  const p = await createProject(dir.name, map, { linked: true });
  handles.set(p.id, dir);
  await idb.set('handle:' + p.id, dir);
  toast(`Opened ${dir.name} · ${Object.keys(map).length} files · edits save to disk`);
}

async function restoreHandle(id: string) {
  const h = await idb.get<any>('handle:' + id);
  if (h) handles.set(id, h);
}

export async function folderPermission(request = false): Promise<boolean> {
  const p = app.get().project;
  const h = p && handles.get(p.id);
  if (!h) return false;
  const opts = { mode: 'readwrite' };
  if ((await h.queryPermission(opts)) === 'granted') return true;
  if (!request) return false;
  return (await h.requestPermission(opts)) === 'granted';
}

export async function reloadFromDisk() {
  const p = app.get().project;
  const h = p && handles.get(p.id);
  if (!h || !(await folderPermission(true))) return toast('Folder access was not granted', 'error');
  const map = await readDir(h);
  mutate((pr) => ({ ...pr, files: map, openTabs: pr.openTabs.filter((t) => t in map), activeFile: pr.activeFile && pr.activeFile in map ? pr.activeFile : null }));
  toast('Reloaded from disk');
}

async function dirFor(root: any, path: string, create: boolean) {
  const parts = path.split('/');
  parts.pop();
  let d = root;
  for (const seg of parts) d = await d.getDirectoryHandle(seg, { create });
  return d;
}

const diskQueue = new Map<string, string>(); // projectId:path
const flushDisk = debounce(async () => {
  const jobs = [...diskQueue.entries()];
  diskQueue.clear();
  for (const [key] of jobs) {
    const [pid, ...rest] = key.split(':');
    const path = rest.join(':');
    const h = handles.get(pid);
    const pr = app.get().project;
    if (!h || !pr || pr.id !== pid) continue;
    if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      // Keep this and the remaining writes queued; they go out on the next save after reconnecting.
      for (const [k, v] of jobs.slice(jobs.findIndex(([j]) => j === key))) diskQueue.set(k, v);
      toast('Click “Reconnect folder” to keep saving to disk', 'error');
      return;
    }
    const content = pr.files[path];
    if (content === undefined) continue;
    try {
      const d = await dirFor(h, path, true);
      const fh = await d.getFileHandle(basename(path), { create: true });
      const w = await fh.createWritable();
      if (content.startsWith('data:') && content.includes(';base64,')) {
        await w.write(await (await fetch(content)).blob());
      } else await w.write(content);
      await w.close();
    } catch (e: any) {
      toast(`Disk write failed for ${path}: ${e.message}`, 'error');
    }
  }
}, 300);

/** After the user re-grants folder access, push out anything that queued up meanwhile. */
export function resumeDiskSync() {
  if (diskQueue.size) flushDisk();
}

function queueDisk(path: string) {
  const p = app.get().project;
  if (!p?.linked || !handles.has(p.id)) return;
  diskQueue.set(`${p.id}:${path}`, path);
  flushDisk();
}

async function diskDelete(path: string) {
  const p = app.get().project;
  const h = p?.linked && handles.get(p.id);
  if (!h || (await h.queryPermission({ mode: 'readwrite' })) !== 'granted') return;
  try {
    const d = await dirFor(h, path, false);
    await d.removeEntry(basename(path), { recursive: true });
  } catch {}
}
