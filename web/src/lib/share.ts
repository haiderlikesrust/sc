// Publish the current project to a public link (/s/<id>/), update it, or take it down.
import { buildForShare } from './preview';
import type { ShareInfo } from './types';
import { mutate, project } from './workspace';

async function api(method: string, url: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['x-share-token'] = token;
  const r = await fetch(url, { method, credentials: 'same-origin', headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Request failed (${r.status})`), { status: r.status });
  return j;
}

/** Publish (first time) or update the project's share link. */
export async function publishProject(): Promise<ShareInfo> {
  const p = project();
  if (!Object.keys(p.files).some((f) => /\.html?$/i.test(f))) throw new Error('Add an index.html before publishing');
  let share = p.share;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!share) {
      const j = await api('POST', '/api/shares', { title: p.name });
      share = { id: j.id, token: j.token, url: j.url, publishedAt: 0 };
    }
    const files = await buildForShare(p.files, `/s/${share.id}/`);
    try {
      const j = await api('PUT', `/api/shares/${share.id}`, { title: p.name, files }, share.token);
      const done: ShareInfo = { ...share, url: j.url, publishedAt: Date.now() };
      mutate((x) => (x.id === p.id ? { ...x, share: done } : x), { touch: false });
      return done;
    } catch (e: any) {
      if (e.status !== 404 && e.status !== 403) throw e;
      share = undefined; // the link was removed on the server (or isn't ours) — make a new one
    }
  }
  throw new Error('Could not publish — please retry');
}

export async function unpublishProject() {
  const p = project();
  if (!p.share) return;
  await api('DELETE', `/api/shares/${p.share.id}`, undefined, p.share.token);
  mutate((x) => (x.id === p.id ? { ...x, share: undefined } : x), { touch: false });
}
